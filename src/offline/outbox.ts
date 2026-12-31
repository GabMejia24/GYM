import { deviceStore } from '@/offline/deviceStore';
import type { BodyWeight } from '@/gym/types';
import type { Cardio, Workout } from '@/training/types';

type WorkoutDoc = { correction?: boolean; kind: 'workout'; id: string; body: Workout };
type CardioDoc = { kind: 'cardio'; id: string; body: Cardio };
type StepsDoc = { kind: 'steps'; id: string; body: { date: string; steps: number } }; // id = date
type WeightDoc = { kind: 'weight'; id: string; body: BodyWeight }; // id = date

/**
 * A whole document to be sent; only its newest contents matter. `base` says which copy of the
 * server they were made from: for a workout or cardio its `op`, needed to edit what was read from
 * the server or to continue another phone's workout; for a number of the day the version read.
 */
export type Doc = ((WorkoutDoc | CardioDoc) & { base?: string }) | ((StepsDoc | WeightDoc) & { base?: number });

/**
 * `version` counts the puts and `sent` is the last one the server confirmed: what is between them
 * is pending. `refused` is the server's reason for not taking it.
 *
 * Every put of a workout or cardio gets its own `op`. `known` holds the copies the server may have
 * that these contents follow from: the one confirmed or given as base, and each one sent since.
 * The server takes a send only over one of them. A number of the day is told apart by its `version` instead.
 */
export type Kept = { version: number; sent: number; refused?: string } & (
  | ((WorkoutDoc | CardioDoc) & { op: string; known: string[] })
  | StepsDoc
  | WeightDoc
);

/** The steps or the body weight of a day: one number, where the highest version wins. */
export const isDaily = <T extends { kind: string }>(doc: T): doc is Extract<T, { kind: 'steps' | 'weight' }> =>
  doc.kind === 'steps' || doc.kind === 'weight';

export type Sending = {
  send(doc: Kept): Promise<'saved' | 'older'>;
  /** Whether this account is still the one signed in, with a usable session. */
  ready(): Promise<boolean>;
};

/** A request with no answer must not hold the others for ever; the same version is sent again. */
const SEND_TIMEOUT_MS = 30_000;

/** The app's own rules (P0001), bad data (22) and broken constraints (23). Sending again cannot help. */
const REFUSAL = /^(P0001$|22|23)/;

function inTime<T>(request: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    request,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('network timeout')), SEND_TIMEOUT_MS);
    }),
  ]).finally(() => clearTimeout(timer));
}

/** Enough of the body for the screens and the server not to fail on it. */
function isBody(kind: unknown, body: unknown): boolean {
  const value = body as
    | { exercises?: unknown; date?: unknown; seconds?: unknown; steps?: unknown; weight?: unknown; unit?: unknown }
    | null
    | undefined;
  if (kind === 'workout') {
    const exercises = value?.exercises;
    return (
      Array.isArray(exercises) &&
      exercises.every((exercise: { done?: unknown } | null) => Array.isArray(exercise?.done) && exercise.done.every(isSet))
    );
  }
  if (typeof value?.date !== 'string') return false;
  if (kind === 'cardio') return typeof value.seconds === 'number';
  if (kind === 'weight') {
    return (value.weight === null || typeof value.weight === 'number') && (value.unit === 'lb' || value.unit === 'kg');
  }
  return kind === 'steps' && typeof value.steps === 'number';
}

const isSet = (set: unknown) => typeof set === 'object' && set !== null && !Array.isArray(set);

const isOps = (doc: { op?: unknown; known?: unknown }) =>
  typeof doc.op === 'string' && Array.isArray(doc.known) && doc.known.every((op) => typeof op === 'string');

const isPending = (doc: Kept) => doc.refused === undefined && doc.version > doc.sent;

/** On this phone only: waiting to be sent, or refused. */
export const isUnsent = (doc: Kept) => doc.refused !== undefined || doc.version > doc.sent;

/** Whether the device holds something of any account that the server has not taken. */
export const holdsUnsent = () =>
  deviceStore.keys('entreno:out:').some((key) => {
    const doc = !deviceStore.inMemory(key) && (deviceStore.read(key) as Kept | null);
    return !!doc && isUnsent(doc);
  });

// What is only in memory goes with the page, so the browser asks first. Here and not in a component: it
// still applies once the account is signed out.
globalThis.window?.addEventListener('beforeunload', (event) => {
  const atRisk =
    deviceStore.keys('entreno:out:').some((key) => {
      const doc = deviceStore.inMemory(key) && (deviceStore.read(key) as Kept | null);
      return !!doc && isUnsent(doc);
    }) ||
    // A cardio stopwatch still going, or paused, is nowhere else.
    deviceStore.keys('entreno:cardio:').some(deviceStore.inMemory);
  if (!atRisk) return;
  event.preventDefault();
  // Older browsers.
  event.returnValue = '';
});

/** Sending order: the training first. */
const RANK: Record<Doc['kind'], number> = { workout: 0, cardio: 1, steps: 2, weight: 3 };

/**
 * What one account has written on this phone, one key per document so writing one never rewrites
 * another. Everything is read from the device each time, as another tab may have written it, and
 * parsed only when it has changed: the same object comes back until then, never to be modified.
 */
export function createOutbox(userId: string, onChange: () => void) {
  const prefix = `entreno:out:${userId}:`;
  const keyOf = (kind: Doc['kind'], id: string) => `${prefix}${kind}:${id}`;

  /** By key: the text last seen there and what it says. */
  const known = new Map<string, { text: string; doc: Kept | undefined }>();

  /** Undefined when there is none or it is damaged. A damaged one is left where it is. */
  function read(key: string): Kept | undefined {
    const text = deviceStore.get(key);
    if (text === null) return undefined;
    const seen = known.get(key);
    if (seen?.text === text) return seen.doc;
    const doc = parse(key);
    known.set(key, { text, doc });
    return doc;
  }

  function parse(key: string): Kept | undefined {
    const doc = deviceStore.read(key) as Kept | null;
    const sound =
      typeof doc?.id === 'string' &&
      typeof doc.version === 'number' &&
      typeof doc.sent === 'number' &&
      key === keyOf(doc.kind, doc.id) &&
      isBody(doc.kind, doc.body) &&
      (isDaily(doc) || isOps(doc));
    return sound ? doc : undefined;
  }

  function store(doc: Kept): boolean {
    const key = keyOf(doc.kind, doc.id);
    const text = JSON.stringify(doc);
    known.set(key, { text, doc });
    return deviceStore.set(key, text);
  }

  /** False when it was only kept in memory. */
  function write(doc: Kept): boolean {
    const persisted = store(doc);
    onChange();
    return persisted;
  }

  const list = (): Kept[] =>
    deviceStore
      .keys(prefix)
      .map(read)
      .filter((doc) => doc !== undefined)
      .sort((a, b) => RANK[a.kind] - RANK[b.kind] || a.id.localeCompare(b.id));

  const get = (kind: Doc['kind'], id: string) => read(keyOf(kind, id));

  /** Records the confirmation of `doc` as it was sent, on whatever is kept by now. */
  function confirm(doc: Kept) {
    const kept = get(doc.kind, doc.id);
    // Discarded meanwhile, so nothing is written back.
    if (!kept) return;
    const next: Kept = { ...kept };
    if (!isDaily(next) && !isDaily(doc)) {
      const at = next.known.indexOf(doc.op);
      // Started over since it left, or a later one is already confirmed.
      if (at < 0) return;
      // The server has this one, or one sent after it.
      next.known = next.known.slice(at);
      // Only the very contents that were sent count as sent.
      const sent = next.op === doc.op ? next.version : Math.min(doc.version, next.version - 1);
      next.sent = Math.max(next.sent, sent);
    } else {
      if (next.version < doc.version) return;
      next.sent = Math.max(next.sent, doc.version);
    }
    if (next.version <= next.sent) delete next.refused;
    if (write(next)) return;
    // Only in memory: an older copy left on the device would come back, pending, once the app is closed.
    const key = keyOf(doc.kind, doc.id);
    const disk = deviceStore.readDisk(key) as { version?: unknown } | null;
    if (typeof disk?.version === 'number' && disk.version < doc.version) deviceStore.removeFromDisk(key);
  }

  /** Records why `doc` will not go. Newer contents have not been refused; they go next. */
  function refuse(doc: Kept, reason: string) {
    const kept = get(doc.kind, doc.id);
    if (!kept) return;
    const same = !isDaily(kept) && !isDaily(doc) ? kept.op === doc.op : kept.version === doc.version;
    if (same) write({ ...kept, refused: reason });
  }

  async function drainNow({ send, ready }: Sending): Promise<void> {
    for (;;) {
      const waiting = list().find(isPending);
      if (!waiting || !(await inTime(ready()))) return;
      // Read again: it may have changed or gone while asking.
      const doc = get(waiting.kind, waiting.id);
      if (!doc || !isPending(doc)) continue;
      let leaving = doc;
      if (!isDaily(doc) && !doc.known.includes(doc.op)) {
        // Before it leaves: if the answer is lost, the server may have it all the same.
        leaving = { ...doc, known: [...doc.known, doc.op] };
        store(leaving);
      }
      try {
        // Only a number of the day is answered 'older': the server has that day's number or a later one.
        await inTime(send(leaving));
        confirm(leaving);
      } catch (error) {
        const { code, message } = (error ?? {}) as { code?: string; message?: string };
        // Anything but a refusal leaves everything pending for the next drain.
        if (!code || !REFUSAL.test(code) || !(await inTime(ready()))) return;
        refuse(doc, message ?? code);
      }
    }
  }

  /** At most one pass running and one waiting, however many calls pile up behind a dead connection. */
  let running: Promise<void> | undefined;
  let waiting: { sending: Sending; done: Promise<void> } | undefined;

  /** One tab at a time. It never rejects. */
  function pass(sending: Sending): Promise<void> {
    const work = () => drainNow(sending);
    const done: Promise<void> = Promise.resolve()
      .then(() => (navigator.locks ? navigator.locks.request(`entreno:send:${userId}`, work) : work()))
      .catch(() => {})
      .then(() => {
        if (running === done) running = undefined;
      });
    running = done;
    return done;
  }

  /** Saved on the device before it returns; sending is up to `drain`. */
  function put(doc: Doc): { persisted: boolean } {
    const kept = get(doc.kind, doc.id);
    // A damaged entry still tells how far the versions went.
    const found = kept?.version ?? (deviceStore.read(keyOf(doc.kind, doc.id)) as { version?: unknown } | null)?.version;
    const count = typeof found === 'number' ? found : 0;
    const sent = kept?.sent ?? 0;
    // Field by field: `doc` may be a kept one spread into a change, with its old state.
    if (isDaily(doc)) {
      const { kind, id, body, base = 0 } = doc;
      // There is no version to read before writing over a day, so the clock stands in for one.
      const version = Math.max(Date.now(), count + 1, base + 1);
      return { persisted: write({ kind, id, body, version, sent } as Kept) };
    }
    const { kind, id, body, base } = doc;
    const before = kept && !isDaily(kept) ? kept.known : [];
    const known = base === undefined || before.includes(base) ? before : [...before, base];
    const correction = doc.kind==='workout' && doc.correction ? {correction:true} : {};
    const next = { ...correction, kind, id, body, version: count + 1, sent, op: crypto.randomUUID(), known } as Kept;
    return { persisted: write(next) };
  }

  return {
    list,
    get,
    put,

    /**
     * As `put`, for what the user is told was not saved when the device will not take it: then what was
     * kept under that id stays as it was, and nothing of `doc` is left to be sent.
     */
    putIfStored(doc: Doc): boolean {
      const putBack = deviceStore.snapshot(keyOf(doc.kind, doc.id));
      if (put(doc).persisted) return true;
      putBack();
      onChange();
      return false;
    },

    /**
     * Sends what is pending, one document at a time. It resolves once what was put before the
     * call has had its attempt, and never rejects; what was not sent stays pending.
     */
    drain(sending: Sending): Promise<void> {
      if (waiting) {
        waiting.sending = sending;
        return waiting.done;
      }
      if (!running) return pass(sending);
      const next = { sending, done: Promise.resolve() };
      next.done = running.then(() => {
        waiting = undefined;
        return pass(next.sending);
      });
      waiting = next;
      return next.done;
    },

    retry(kind: Doc['kind'], id: string) {
      const kept = get(kind, id);
      if (kept?.refused === undefined) return;
      const next = { ...kept };
      delete next.refused;
      write(next);
    },

    /**
     * Puts `doc` in the place of `old`. False, with `old` left exactly as it was on the disk and in memory,
     * when the disk holds `old` and will not take `doc`: it only leaves the disk for something stored.
     */
    replace(old: Kept, doc: Doc): boolean {
      const key = keyOf(old.kind, old.id);
      // The new one first, so that what it holds is never off the phone.
      if (!put(doc).persisted && deviceStore.onDisk(key)) {
        // A full device: removing the old one may leave room for the new one. One that takes no writes
        // at all is left alone.
        const putBack = deviceStore.canWrite() ? deviceStore.snapshot(key) : undefined;
        if (putBack) deviceStore.remove(key);
        if (!putBack || !put(doc).persisted) {
          deviceStore.remove(keyOf(doc.kind, doc.id));
          putBack?.();
          onChange();
          return false;
        }
      }
      deviceStore.remove(key);
      onChange();
      return true;
    },

    onlyInMemory: (doc: Kept) => deviceStore.inMemory(keyOf(doc.kind, doc.id)),

    /** Only for what is sent, or what the user discards. */
    forget(kind: Doc['kind'], id: string) {
      deviceStore.remove(keyOf(kind, id));
      onChange();
    },
  };
}

export type Outbox = ReturnType<typeof createOutbox>;
