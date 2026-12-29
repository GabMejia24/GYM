import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createOutbox, type Doc, type Kept } from '@/offline/outbox';
import { cardio, emptyDevice, refuseToSave, steps, workout } from '@/offline/testData';

beforeEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  emptyDevice();
});

const box = (userId = 'user-a', onChange = () => {}) => createOutbox(userId, onChange);
const ready = async () => true;
const offline = async () => {
  throw { code: '', message: 'TypeError: Failed to fetch' };
};
const stored = (key: string) => JSON.parse(localStorage.getItem(key) ?? 'null') as Kept | null;
const note = (doc: Kept) => (doc.kind === 'workout' ? doc.body.note : undefined);

/** Another tab, or the app opened again: its own modules, so only the storage is shared. */
async function tab() {
  vi.resetModules();
  const outbox = await import('@/offline/outbox');
  return outbox.createOutbox('user-a', () => {});
}

/** A send that waits until the test answers it. */
function held() {
  const calls: { doc: Kept; answer: (result?: 'saved' | 'older') => void; fail: (error: unknown) => void }[] = [];
  const send = vi.fn(
    (doc: Kept) =>
      new Promise<'saved' | 'older'>((resolve, reject) => {
        calls.push({ doc, answer: (result = 'saved') => resolve(result), fail: reject });
      }),
  );
  const call = async (n: number) => {
    await vi.waitFor(() => expect(calls.length).toBeGreaterThan(n));
    return calls[n]!;
  };
  return { send, call, calls };
}

/**
 * The database's rule. Steps: only a higher version is stored. Workouts and cardio: a send is taken
 * only over nothing, or over a copy whose op the phone knows; the very op is a repeat.
 */
function server() {
  const rows = new Map<string, Kept>();
  const send = async (doc: Kept): Promise<'saved' | 'older'> => {
    const key = `${doc.kind}:${doc.id}`;
    const held = rows.get(key);
    if (doc.kind === 'steps') {
      if (held && held.version >= doc.version) return 'older';
    } else if (held && held.kind !== 'steps') {
      if (held.op === doc.op) return 'saved';
      if (!doc.known.includes(held.op)) throw { code: 'P0001', message: 'out_of_date' };
    }
    rows.set(key, structuredClone(doc));
    return 'saved';
  };
  /** Stored, but the answer never arrives. */
  const unanswered = async (doc: Kept) => {
    await send(doc);
    return offline();
  };
  return { rows, send, unanswered };
}

const op = (doc: Kept | undefined) => (doc && doc.kind !== 'steps' ? doc.op : undefined);
const known = (doc: Kept | undefined) => (doc && doc.kind !== 'steps' ? doc.known : undefined);

describe('keeping', () => {
  it('saved before sending', async () => {
    const outbox = box();
    expect(outbox.put(workout('w1', 'first'))).toEqual({ persisted: true });
    expect(stored('entreno:out:user-a:workout:w1')).toMatchObject({ version: 1, sent: 0, body: { note: 'first' } });
    let found: Kept | null = null;
    await outbox.drain({
      send: async () => {
        found = stored('entreno:out:user-a:workout:w1');
        return 'saved';
      },
      ready,
    });
    expect(found).toMatchObject({ version: 1, sent: 0 });
  });

  it('keeps one document per kind and id, with its dates as text', () => {
    const outbox = box();
    outbox.put(workout());
    outbox.put(cardio());
    outbox.put(steps(100));
    expect(Object.keys(localStorage).sort()).toEqual([
      'entreno:out:user-a:cardio:c1',
      'entreno:out:user-a:steps:2027-03-10',
      'entreno:out:user-a:workout:w1',
    ]);
    expect(outbox.get('workout', 'w1')).toMatchObject({ body: { startedAt: '2027-03-10T10:00:00.000Z' } });
    expect(outbox.get('workout', 'other')).toBeUndefined();
  });

  it('starts the steps of a day above the version read and the kept one', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1);
    const outbox = box();
    outbox.put({ ...steps(100), base: 7 });
    expect(outbox.get('steps', '2027-03-10')?.version).toBe(8);
    outbox.put({ ...steps(100), base: 3 });
    expect(outbox.get('steps', '2027-03-10')?.version).toBe(9);
    expect(outbox.get('steps', '2027-03-10')).not.toHaveProperty('base');
  });

  it('gives every put of a workout or cardio a new op, and none to steps', () => {
    const outbox = box();
    outbox.put(workout());
    const first = op(outbox.get('workout', 'w1'));
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    outbox.put(workout());
    expect(op(outbox.get('workout', 'w1'))).not.toBe(first);
    expect(outbox.get('workout', 'w1')).toMatchObject({ version: 2, known: [] });
    expect(outbox.get('workout', 'w1')).not.toHaveProperty('base');
    outbox.put(cardio());
    expect(outbox.get('cardio', 'c1')).toMatchObject({ op: expect.any(String), known: [] });
    outbox.put(steps(100));
    expect(outbox.get('steps', '2027-03-10')).not.toHaveProperty('op');
    expect(outbox.get('steps', '2027-03-10')).not.toHaveProperty('known');
  });

  it('versions the steps of a day by the clock, and still only upwards', () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(5000);
    const outbox = box();
    outbox.put(steps(100));
    expect(outbox.get('steps', '2027-03-10')?.version).toBe(5000);
    clock.mockReturnValue(4000);
    outbox.put(steps(200));
    expect(outbox.get('steps', '2027-03-10')?.version).toBe(5001);
    outbox.put({ ...steps(300), base: 9000 });
    expect(outbox.get('steps', '2027-03-10')?.version).toBe(9001);
  });

  it('tells of every change', async () => {
    const onChange = vi.fn();
    const outbox = box('user-a', onChange);
    outbox.put(workout());
    expect(onChange).toHaveBeenCalledTimes(1);
    await outbox.drain({ send: async () => Promise.reject({ code: 'P0001', message: 'not_found' }), ready });
    expect(onChange).toHaveBeenCalledTimes(2);
    outbox.retry('workout', 'w1');
    expect(onChange).toHaveBeenCalledTimes(3);
    await outbox.drain({ send: async () => 'saved', ready });
    expect(onChange).toHaveBeenCalledTimes(4);
    outbox.forget('workout', 'w1');
    expect(onChange).toHaveBeenCalledTimes(5);
  });

  it('keeps what is sent until it is forgotten, and drops what the user discards', async () => {
    const outbox = box();
    outbox.put(workout());
    await outbox.drain({ send: async () => 'saved', ready });
    expect(outbox.list()).toMatchObject([{ version: 1, sent: 1 }]);
    const send = vi.fn(async () => 'saved' as const);
    await outbox.drain({ send, ready });
    expect(send).not.toHaveBeenCalled();
    outbox.forget('workout', 'w1');
    outbox.put(cardio());
    outbox.forget('cardio', 'c1');
    expect(outbox.list()).toEqual([]);
    expect(Object.keys(localStorage)).toEqual([]);
  });

  it.each([
    ['cut text', '{"kind":"workout",'],
    ['not a document', '[1]'],
    ['no version', JSON.stringify({ ...workout(), sent: 0 })],
    ['no exercises', JSON.stringify({ kind: 'workout', id: 'w1', body: { id: 'w1' }, version: 1, sent: 0 })],
    ['no body', JSON.stringify({ kind: 'workout', id: 'w1', version: 1, sent: 0 })],
    ['another id', JSON.stringify({ ...workout('w2'), version: 1, sent: 0, op: 'a', known: [] })],
    ['no op', JSON.stringify({ ...workout(), version: 1, sent: 0, known: [] })],
    ['no known ops', JSON.stringify({ ...workout(), version: 1, sent: 0, op: 'a' })],
  ])('skips a damaged copy without deleting it: %s', async (_, text) => {
    localStorage.setItem('entreno:out:user-a:workout:w1', text);
    const outbox = box();
    expect(outbox.list()).toEqual([]);
    expect(outbox.get('workout', 'w1')).toBeUndefined();
    const send = vi.fn(async () => 'saved' as const);
    await outbox.drain({ send, ready });
    expect(send).not.toHaveBeenCalled();
    expect(localStorage.getItem('entreno:out:user-a:workout:w1')).toBe(text);
  });

  it('the device refuses to save', async () => {
    const outbox = box();
    refuseToSave();
    expect(outbox.put(workout('w1', 'one'))).toEqual({ persisted: false });
    expect(outbox.put(workout('w1', 'two'))).toEqual({ persisted: false });
    expect(outbox.list()).toMatchObject([{ version: 2, body: { note: 'two' } }]);
    const { rows, send } = server();
    await outbox.drain({ send, ready });
    expect(note(rows.get('workout:w1')!)).toBe('two');
    expect(outbox.list()).toMatchObject([{ version: 2, sent: 2 }]);
  });
});

describe('sending', () => {
  it('only the newest goes', async () => {
    const outbox = box();
    const { send, call } = held();
    outbox.put(workout('w1', 'one'));
    const done = outbox.drain({ send, ready });
    const first = await call(0);
    outbox.put(workout('w1', 'two'));
    outbox.put(workout('w1', 'three'));
    outbox.put(workout('w1', 'four'));
    first.answer();
    const second = await call(1);
    expect(second.doc).toMatchObject({ version: 4, sent: 1, body: { note: 'four' } });
    second.answer();
    await done;
    expect(send).toHaveBeenCalledTimes(2);
    expect(outbox.list()).toMatchObject([{ version: 4, sent: 4, body: { note: 'four' } }]);
  });

  it.each(['P0001', '22007', '23514'])('refused with %s is kept with its reason and does not hold the others', async (code) => {
    const outbox = box();
    outbox.put(cardio());
    outbox.put(workout());
    const send = vi.fn(async (doc: Kept) => {
      if (doc.kind === 'cardio') throw { code, message: 'not_found' };
      return 'saved' as const;
    });
    await outbox.drain({ send, ready });
    expect(outbox.get('cardio', 'c1')).toMatchObject({ version: 1, sent: 0, refused: 'not_found' });
    expect(outbox.get('workout', 'w1')).toMatchObject({ sent: 1 });
    send.mockClear();
    await outbox.drain({ send, ready });
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    ['network', { code: '', message: 'Failed to fetch' }],
    ['session', { code: 'PGRST301', message: 'JWT expired' }],
    ['server', { code: '57014', message: 'canceling statement' }],
    ['no code', new Error('boom')],
  ])('stops and leaves everything pending after a %s error', async (_, error) => {
    const outbox = box();
    outbox.put(cardio());
    outbox.put(workout());
    const send = vi.fn(async () => Promise.reject(error));
    await outbox.drain({ send, ready });
    expect(send).toHaveBeenCalledTimes(1);
    expect(outbox.list().map((doc) => [doc.sent, doc.refused])).toEqual([
      [0, undefined],
      [0, undefined],
    ]);
    const { rows, send: again } = server();
    await outbox.drain({ send: again, ready });
    expect(rows.size).toBe(2);
  });

  it('gives up on a send with no answer after 30 s and sends it again later', async () => {
    vi.useFakeTimers();
    const outbox = box();
    outbox.put(workout());
    let over = false;
    void outbox.drain({ send: () => new Promise(() => {}), ready }).then(() => (over = true));
    await vi.advanceTimersByTimeAsync(29_999);
    expect(over).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(over).toBe(true);
    expect(outbox.list()).toMatchObject([{ version: 1, sent: 0 }]);
  });

  it('gives up when asking whether the account is ready never ends', async () => {
    vi.useFakeTimers();
    const outbox = box();
    outbox.put(workout());
    const send = vi.fn(async () => 'saved' as const);
    let over = false;
    void outbox.drain({ send, ready: () => new Promise(() => {}) }).then(() => (over = true));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(over).toBe(true);
    expect(send).not.toHaveBeenCalled();
  });

  it('clears a refusal with a new change, and with retry without changing the contents', async () => {
    const outbox = box();
    const refuse = async () => Promise.reject({ code: 'P0001', message: 'other_device' });
    outbox.put(workout('w1', 'one'));
    await outbox.drain({ send: refuse, ready });
    outbox.put(workout('w1', 'two'));
    expect(outbox.get('workout', 'w1')).not.toHaveProperty('refused');
    await outbox.drain({ send: refuse, ready });
    outbox.retry('workout', 'w1');
    expect(outbox.get('workout', 'w1')).toMatchObject({ version: 2, sent: 0, body: { note: 'two' } });
    expect(outbox.get('workout', 'w1')).not.toHaveProperty('refused');
    const { rows, send } = server();
    await outbox.drain({ send, ready });
    expect(rows.get('workout:w1')?.version).toBe(2);
  });

  it('does not put the refusal of one version on a newer one', async () => {
    const outbox = box();
    const { send, call } = held();
    outbox.put(workout('w1', 'one'));
    const done = outbox.drain({ send, ready });
    const first = await call(0);
    outbox.put(workout('w1', 'two'));
    first.fail({ code: 'P0001', message: 'too_many_items' });
    const second = await call(1);
    expect(second.doc).toMatchObject({ version: 2 });
    expect(second.doc).not.toHaveProperty('refused');
    second.answer();
    await done;
    expect(outbox.list()).toMatchObject([{ version: 2, sent: 2 }]);
  });

  it('two tabs: the version starts from what is stored', async () => {
    const [first, second] = [await tab(), await tab()];
    first.put(workout('w1', 'one'));
    second.put(workout('w1', 'two'));
    first.put(workout('w1', 'three'));
    expect(second.get('workout', 'w1')).toMatchObject({ version: 3, body: { note: 'three' } });
  });

  it('two tabs: navigator.locks lets only one send at a time', async () => {
    const tails = new Map<string, Promise<unknown>>();
    vi.stubGlobal('navigator', {
      locks: {
        request(name: string, work: () => Promise<unknown>) {
          const next = (tails.get(name) ?? Promise.resolve()).then(work);
          tails.set(name, next.catch(() => {}));
          return next;
        },
      },
    });
    const [first, second] = [await tab(), await tab()];
    first.put(workout());
    const { send, call } = held();
    const both = Promise.all([first.drain({ send, ready }), second.drain({ send, ready })]);
    const only = await call(0);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(send).toHaveBeenCalledTimes(1);
    only.answer();
    await both;
    expect(send).toHaveBeenCalledTimes(1);
    expect([...tails.keys()]).toEqual(['entreno:send:user-a']);
  });

  it('sends one at a time within a tab', async () => {
    const outbox = box();
    outbox.put(workout());
    const { send, call } = held();
    const first = outbox.drain({ send, ready });
    const second = outbox.drain({ send, ready });
    const only = await call(0);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(send).toHaveBeenCalledTimes(1);
    only.answer();
    await Promise.all([first, second]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('other account: neither sees nor sends what the first one wrote', async () => {
    box('user-a').put(workout());
    const other = box('user-b');
    const send = vi.fn(async () => 'saved' as const);
    await other.drain({ send, ready });
    expect(other.list()).toEqual([]);
    expect(send).not.toHaveBeenCalled();
    expect(box('user-a').list()).toMatchObject([{ id: 'w1', sent: 0 }]);
  });

  it('other account: sends nothing and records no refusal once it is no longer the open one', async () => {
    const outbox = box();
    outbox.put(cardio());
    outbox.put(workout());
    const send = vi.fn(async () => 'saved' as const);
    await outbox.drain({ send, ready: async () => false });
    expect(send).not.toHaveBeenCalled();
    let open = true;
    const refuse = vi.fn(async () => {
      open = false;
      throw { code: 'P0001', message: 'not_found' };
    });
    await outbox.drain({ send: refuse, ready: async () => open });
    expect(refuse).toHaveBeenCalledTimes(1);
    expect(outbox.list().map((doc) => [doc.sent, doc.refused])).toEqual([
      [0, undefined],
      [0, undefined],
    ]);
  });

  it('asks before each send', async () => {
    const outbox = box();
    outbox.put(cardio());
    outbox.put(workout());
    let asked = 0;
    const send = vi.fn(async () => 'saved' as const);
    await outbox.drain({ send, ready: async () => ++asked < 2 });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each(['saved', 'refused'])('does not bring back what was discarded while it was %s', async (outcome) => {
    const outbox = await tab();
    outbox.put(workout());
    const { send, call } = held();
    const done = outbox.drain({ send, ready });
    const first = await call(0);
    (await tab()).forget('workout', 'w1');
    if (outcome === 'saved') first.answer();
    else first.fail({ code: 'P0001', message: 'not_found' });
    await done;
    expect(Object.keys(localStorage)).toEqual([]);
  });
});

describe.each(['the same session', 'a reopened app'])('a lost answer, in %s', (where) => {
  /** One set saved by the server, the answer lost. */
  async function lost() {
    const remote = server();
    let outbox = await tab();
    outbox.put(workout('w1', 'one'));
    await outbox.drain({ send: remote.unanswered, ready });
    const first = op(outbox.get('workout', 'w1'))!;
    if (where === 'a reopened app') outbox = await tab();
    return { ...remote, outbox, first };
  }

  it('is followed by a repeat that is confirmed', async () => {
    const { outbox, send, first } = await lost();
    expect(outbox.get('workout', 'w1')).toMatchObject({ sent: 0, op: first, known: [first] });
    await outbox.drain({ send, ready });
    expect(outbox.get('workout', 'w1')).toMatchObject({ version: 1, sent: 1, op: first, known: [first] });
  });

  it('is followed by more sets, which are accepted', async () => {
    const { outbox, send, rows, first } = await lost();
    outbox.put(workout('w1', 'two'));
    outbox.put(workout('w1', 'three'));
    const last = op(outbox.get('workout', 'w1'))!;
    expect(known(outbox.get('workout', 'w1'))).toEqual([first]);
    await outbox.drain({ send, ready });
    expect(note(rows.get('workout:w1')!)).toBe('three');
    expect(outbox.get('workout', 'w1')).toMatchObject({ sent: 3, known: [last] });
  });

  it('covers a change made while it was on its way', async () => {
    const { send, rows } = server();
    let outbox = await tab();
    const wire = held();
    outbox.put(workout('w1', 'one'));
    const done = outbox.drain({ send: wire.send, ready });
    const flying = await wire.call(0);
    outbox.put(workout('w1', 'two'));
    expect(known(outbox.get('workout', 'w1'))).toEqual([op(flying.doc)]);
    await send(flying.doc);
    flying.fail({ code: '', message: 'Failed to fetch' });
    await done;
    if (where === 'a reopened app') outbox = await tab();
    await outbox.drain({ send, ready });
    expect(note(rows.get('workout:w1')!)).toBe('two');
    expect(outbox.get('workout', 'w1')).toMatchObject({ sent: 2 });
    expect(outbox.get('workout', 'w1')).not.toHaveProperty('refused');
  });
});

describe('a server ahead of the phone', () => {
  /** The server has three sets; the phone, reopened, only the first: the rest never reached its storage. */
  async function oldCopy() {
    const remote = server();
    const before = await tab();
    before.put(workout('w1', 'one set'));
    await before.drain({ send: remote.send, ready });
    const key = 'entreno:out:user-a:workout:w1';
    const old = localStorage.getItem(key)!;
    const full = refuseToSave();
    before.put(workout('w1', 'two sets'));
    await before.drain({ send: remote.send, ready });
    before.put(workout('w1', 'three sets'));
    await before.drain({ send: remote.send, ready });
    full.mockRestore();
    // A confirmation now takes the old copy off the device; it is put back, as if that had not happened.
    localStorage.setItem(key, old);
    const reopened = await tab();
    expect(reopened.get('workout', 'w1')).toMatchObject({ sent: 1, body: { note: 'one set' } });
    return { ...remote, reopened };
  }

  /** Nothing lost: the server keeps its three sets and the phone what was written on it. */
  function expectRefused(outbox: ReturnType<typeof box>, rows: Map<string, Kept>, written: string) {
    expect(note(rows.get('workout:w1')!)).toBe('three sets');
    expect(outbox.get('workout', 'w1')).toMatchObject({ sent: 1, refused: 'out_of_date', body: { note: written } });
  }

  it('refuses a set first tried without signal', async () => {
    const { reopened, send, rows } = await oldCopy();
    reopened.put(workout('w1', 'new set'));
    await reopened.drain({ send: offline, ready });
    await reopened.drain({ send, ready });
    expectRefused(reopened, rows, 'new set');
    reopened.retry('workout', 'w1');
    await reopened.drain({ send, ready });
    expectRefused(reopened, rows, 'new set');
  });

  it('refuses several sets noted without signal, though they count higher than the server has seen', async () => {
    const { reopened, send, rows } = await oldCopy();
    for (const text of ['a', 'b', 'c', 'd']) {
      reopened.put(workout('w1', text));
      await reopened.drain({ send: offline, ready });
    }
    await reopened.drain({ send, ready });
    expectRefused(reopened, rows, 'd');
    // Another change without reading the server again is refused too.
    const before = known(reopened.get('workout', 'w1'));
    reopened.put(workout('w1', 'e'));
    expect(reopened.get('workout', 'w1')).not.toHaveProperty('refused');
    expect(known(reopened.get('workout', 'w1'))).toEqual(before);
    await reopened.drain({ send, ready });
    expectRefused(reopened, rows, 'e');
  });

  it('accepts what is made from the server copy after a refusal', async () => {
    const { reopened, send, rows } = await oldCopy();
    reopened.put(workout('w1', 'new set'));
    await reopened.drain({ send, ready });
    reopened.put({ ...workout('w1', 'three sets and the new one'), base: op(rows.get('workout:w1'))! });
    await reopened.drain({ send, ready });
    expect(note(rows.get('workout:w1')!)).toBe('three sets and the new one');
    expect(reopened.get('workout', 'w1')).toMatchObject({ known: [op(rows.get('workout:w1'))] });
    expect(reopened.get('workout', 'w1')).not.toHaveProperty('refused');
  });

  it.each([workout(), cardio()])('continues a $kind of another phone only from its copy', async (doc) => {
    const { send, rows } = server();
    await send({ ...doc, version: 9, sent: 0, op: 'op-of-another-phone', known: [] } as Kept);
    const outbox = box();
    outbox.put(doc);
    await outbox.drain({ send, ready });
    expect(outbox.get(doc.kind, doc.id)).toMatchObject({ sent: 0, refused: 'out_of_date' });
    outbox.put({ ...doc, base: 'op-of-another-phone' } as Doc);
    await outbox.drain({ send, ready });
    expect(op(rows.get(`${doc.kind}:${doc.id}`))).toBe(op(outbox.get(doc.kind, doc.id)));
    expect(outbox.get(doc.kind, doc.id)).not.toHaveProperty('refused');
  });
});

describe('known ops', () => {
  it('include the one leaving before it is sent, and each one tried until one is confirmed', async () => {
    const outbox = box();
    const tried: string[] = [];
    for (const text of ['one', 'two', 'three']) {
      outbox.put(workout('w1', text));
      tried.push(op(outbox.get('workout', 'w1'))!);
      await outbox.drain({
        send: async (doc) => {
          expect(known(doc)).toEqual(tried);
          expect(known(stored('entreno:out:user-a:workout:w1')!)).toEqual(tried);
          return offline();
        },
        ready,
      });
    }
    await outbox.drain({ send: async () => 'saved', ready });
    expect(known(outbox.get('workout', 'w1'))).toEqual([tried[2]]);
  });

  it('keep those tried after the confirmed one', async () => {
    // Without locks two tabs can be sending at once, and answers can arrive in any order.
    const [first, second] = [await tab(), await tab()];
    const wire = held();
    first.put(workout('w1', 'one'));
    const one = first.drain({ send: wire.send, ready });
    const early = await wire.call(0);
    second.put(workout('w1', 'two'));
    const two = second.drain({ send: wire.send, ready });
    const late = await wire.call(1);
    early.answer();
    await vi.waitFor(() => expect(wire.calls.length).toBe(3));
    expect(known(second.get('workout', 'w1'))).toEqual([op(early.doc), op(late.doc)]);
    expect(second.get('workout', 'w1')).toMatchObject({ version: 2, sent: 1 });
    late.answer();
    wire.calls[2]!.answer();
    await Promise.all([one, two]);
    expect(known(second.get('workout', 'w1'))).toEqual([op(late.doc)]);
  });

  it('do not count a change as sent for the answer to one it does not follow from', async () => {
    const outbox = await tab();
    const wire = held();
    outbox.put(workout('w1', 'one'));
    const done = outbox.drain({ send: wire.send, ready });
    const first = await wire.call(0);
    const other = await tab();
    other.forget('workout', 'w1');
    other.put(workout('w1', 'started over'));
    first.answer();
    const second = await wire.call(1);
    expect(second.doc).toMatchObject({ sent: 0, known: [op(second.doc)] });
    second.answer();
    await done;
  });

  it('take "older" as confirmed for the steps of a day', async () => {
    const outbox = box();
    outbox.put(steps(100));
    await outbox.drain({ send: async () => 'older', ready });
    const kept = outbox.get('steps', '2027-03-10')!;
    expect(kept.sent).toBe(kept.version);
  });
});

describe('what put stores', () => {
  it('takes nothing but the document from a kept one spread into it', async () => {
    const outbox = box();
    outbox.put(workout('w1', 'one'));
    await outbox.drain({ send: async () => Promise.reject({ code: 'P0001', message: 'not_found' }), ready });
    const kept = outbox.get('workout', 'w1')!;
    const changed = { ...kept, body: workout('w1', 'two').body, op: 'mine', known: ['made up'] };
    outbox.put(changed as Doc);
    const next = outbox.get('workout', 'w1')!;
    expect(next).toMatchObject({ version: 2, sent: 0, known: known(kept), body: { note: 'two' } });
    expect(op(next)).not.toBe('mine');
    expect(next).not.toHaveProperty('refused');
  });

  it.each([
    ['another shape', { kind: 'workout', id: 'w1', version: 7 }],
    ['a set that is not one', { ...workout(), version: 7, sent: 0, op: 'a', known: [], body: { ...workout().body, exercises: [{ done: [null] }] } }],
  ])('continues from the version of a damaged entry: %s', (_, damaged) => {
    localStorage.setItem('entreno:out:user-a:workout:w1', JSON.stringify(damaged));
    const outbox = box();
    expect(outbox.list()).toEqual([]);
    outbox.put(workout());
    expect(outbox.get('workout', 'w1')).toMatchObject({ version: 8, sent: 0 });
  });
});

describe('order and repeated calls', () => {
  it('sends workouts first, then cardio, then steps', async () => {
    const outbox = box();
    outbox.put(steps(100));
    outbox.put(cardio());
    outbox.put(workout());
    const { rows, send } = server();
    await outbox.drain({ send, ready });
    expect([...rows.keys()]).toEqual(['workout:w1', 'cardio:c1', 'steps:2027-03-10']);
  });

  it('does not pile up calls behind a dead connection', async () => {
    vi.useFakeTimers();
    const outbox = box();
    outbox.put(workout());
    const send = vi.fn((_: Kept) => new Promise<'saved'>(() => {}));
    let over = 0;
    for (let i = 0; i < 5; i++) void outbox.drain({ send, ready }).then(() => over++);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(over).toBe(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(over).toBe(5);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('sends what was put while waiting before the waiting callers hear back', async () => {
    const outbox = box();
    const { send, call } = held();
    outbox.put(workout('w1'));
    const first = outbox.drain({ send, ready });
    const only = await call(0);
    outbox.put(cardio('c1'));
    let heard = 0;
    const second = outbox.drain({ send, ready }).then(() => heard++);
    outbox.put(cardio('c2'));
    const third = outbox.drain({ send, ready }).then(() => heard++);
    only.answer();
    (await call(1)).answer();
    expect(heard).toBe(0);
    (await call(2)).answer();
    await Promise.all([first, second, third]);
    expect(outbox.list().map((doc) => doc.sent)).toEqual([1, 1, 1]);
    // Nothing is left over: the next call starts a pass of its own.
    outbox.put(steps(100));
    const last = outbox.drain({ send, ready });
    (await call(3)).answer();
    await last;
  });
});

describe('reading again', () => {
  it('gives the same objects for what has not changed, also once it is confirmed', async () => {
    const outbox = box();
    const doc = workout();
    outbox.put(doc);
    outbox.put(cardio());
    const [kept, other] = outbox.list();
    expect(kept!.body).toBe(doc.body);
    expect(outbox.list()[0]).toBe(kept);
    await outbox.drain({ send: server().send, ready });
    expect(outbox.get('workout', 'w1')!.body).toBe(doc.body);
    outbox.put(steps(100));
    expect(outbox.list()[1]!.body).toBe(other!.body);
  });

  it('reads anew what another tab wrote', async () => {
    const outbox = box();
    outbox.put(workout('w1', 'first'));
    const second = await tab();
    second.put(workout('w1', 'second'));
    expect(note(outbox.get('workout', 'w1')!)).toBe('second');
  });
});

describe('putting one document in the place of another', () => {
  const KEY = 'entreno:out:user-a:workout:w1';

  /** An older version on the disk and the newest only in memory, as on a phone that filled up. */
  function filledUp() {
    const outbox = box();
    outbox.put(workout('w1', 'older'));
    const full = refuseToSave();
    outbox.put(workout('w1', 'newest'));
    full.mockRestore();
    return { outbox, disk: localStorage.getItem(KEY)!, old: outbox.get('workout', 'w1')! };
  }

  /** No room for anything but `fits` and a few bytes. */
  function roomOnlyFor(fits: string) {
    const save = Storage.prototype.setItem;
    return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key.startsWith('entreno:out:') && value !== fits) throw new DOMException('full', 'QuotaExceededError');
      save.call(this, key, value);
    });
  }

  it('leaves disk and memory exactly as they were when the new one cannot be stored', () => {
    const { outbox, disk, old } = filledUp();
    expect(JSON.parse(disk).body.note).toBe('older');
    roomOnlyFor(disk);
    expect(outbox.replace(old, workout('w2'))).toBe(false);
    expect(localStorage.getItem(KEY)).toBe(disk);
    expect(outbox.list()).toEqual([old]);
    expect(note(outbox.get('workout', 'w1')!)).toBe('newest');
    expect(outbox.onlyInMemory(old)).toBe(true);
    expect(Object.keys(localStorage)).toEqual([KEY]);
  });

  it('does not touch the disk when the device takes no writes at all', () => {
    const { outbox, disk, old } = filledUp();
    const remove = vi.spyOn(Storage.prototype, 'removeItem');
    refuseToSave();
    expect(outbox.replace(old, workout('w2'))).toBe(false);
    expect(remove).not.toHaveBeenCalledWith(KEY);
    expect(localStorage.getItem(KEY)).toBe(disk);
    expect(outbox.list()).toEqual([old]);
  });

  it('replaces it when the new one is stored', () => {
    const { outbox, old } = filledUp();
    expect(outbox.replace(old, workout('w2'))).toBe(true);
    expect(outbox.list().map((doc) => doc.id)).toEqual(['w2']);
    expect(Object.keys(localStorage)).toEqual(['entreno:out:user-a:workout:w2']);
  });
});

describe('a confirmation that finds the phone full', () => {
  const key = 'entreno:out:user-a:workout:w1';
  const finish = (): Doc => {
    const doc = workout('w1', 'finished');
    return { ...doc, body: { ...doc.body, finishedAt: '2027-03-10T11:00:00.000Z' } };
  };

  it('does not leave an older copy to come back as open', async () => {
    const outbox = box();
    outbox.put(workout('w1', 'open'));
    refuseToSave();
    outbox.put(finish());
    await outbox.drain({ send: server().send, ready });
    // Until it is read back it is still there for this page.
    expect(outbox.get('workout', 'w1')).toMatchObject({ version: 2, sent: 2 });
    vi.restoreAllMocks();
    expect((await tab()).get('workout', 'w1')).toBeUndefined();
  });

  it('leaves a stored copy that holds more than what was confirmed', async () => {
    const outbox = box();
    outbox.put(workout('w1', 'one'));
    const { send, call } = held();
    const done = outbox.drain({ send, ready });
    const first = await call(0);
    outbox.put(workout('w1', 'two'));
    refuseToSave();
    outbox.put(workout('w1', 'three'));
    first.answer();
    (await call(1)).fail({ code: '', message: 'TypeError: Failed to fetch' });
    await done;
    expect(stored(key)).toMatchObject({ version: 2, body: { note: 'two' } });
  });
});
