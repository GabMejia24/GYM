import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { BodyWeight, OpenWorkout, Unit } from '@/gym/types';
import { DUE_FROM, isDeload, readChoice, saveChoice, trainedWeeks, weeksWithoutDeload } from './deload';
import { rememberWorkout } from './corrections';
import { completed, monday } from './progress';
import { loadProgress, saveProgress } from '@/offline/dataCache';
import { useAccount, useGym } from '@/gym/GymProvider';
import { deviceId } from '@/offline/deviceStore';
import { createOutbox, type Doc, isUnsent, type Kept } from '@/offline/outbox';
import {
  bodyWeights,
  cardioList,
  isOutdated,
  isPending,
  isSettled,
  isWorkout,
  lastTimeOf,
  openElsewhere,
  openWorkout,
  stateOf,
  stepsOn,
  type WayOut,
  waysOut,
} from '@/training/documents';
import { RestWarning } from '@/training/RestWarning';
import { dropRest } from '@/training/useRest';
import type { Cardio, LastTime, Workout } from '@/training/types';
import { copyWorkout, finish as finished, localDate, mergeWorkout, startWorkout } from '@/training/workout';

export type Conflict = { doc: Kept; ways: WayOut[] };

type Training = {
  local: Kept[];
  correct: (id:string, read:OpenWorkout, change:(w:Workout)=>Workout)=>boolean;
  /**
   * Settles a refused correction against `remote`, or against nothing when it was deleted there: then keeping
   * it stores another workout. False, and nothing changes, when the phone has no room to store the result.
   */
  resolve: (doc:Kept, remote:OpenWorkout|undefined, keep:boolean|'merge')=>boolean;
  /** Pages of the history beyond what the phone stores, for as long as the app is open. */
  pages: RefObject<OpenWorkout[]>;
  /** Started on this phone, or taken over, and not finished. */
  open: Workout | null;
  /** Open on another phone, as the server has it. */
  elsewhere: Workout | null;
  /**
   * Answers the id of the open workout: the one already open, or the new one; null when there is no such
   * session. It can be changed at once, before anything renders. `past` is the local day it was done on,
   * for one noted afterwards.
   */
  start: (sessionId: string, past?: string) => string | null;
  /**
   * These three answer false, and save nothing, when that workout is not the open one, or when `change`
   * answers the same object it was given.
   */
  update: (id: string, change: (w: Workout) => Workout) => boolean;
  finish: (id: string) => boolean;
  discard: (id: string) => boolean;
  /**
   * Continues `elsewhere` on this phone, open, with the sets only this phone has of it. False while another
   * workout is open here: nobody trains two at once.
   */
  takeOver: () => boolean;
  /** Also counts what is finished and not sent yet. */
  lastTime: (exerciseId: string) => LastTime | undefined;
  /** Newest first, without the deleted ones. */
  cardio: Cardio[];
  /** The entry as it is stored now, which may be more than what is on screen; undefined once deleted. */
  cardioNow: (id: string) => Cardio | undefined;
  /** False when the phone would not store it: then nothing changes and nothing is sent. */
  saveCardio: (entry: Cardio, op?:string) => boolean;
  stepsOf: (date: string) => number | null;
  saveSteps: (date: string, steps: number, version?:number) => void;
  /** By day, the oldest first. */
  bodyWeight: BodyWeight[];
  /** Without a weight, the day is deleted. */
  saveBodyWeight: (date: string, weight: number | null, unit: Unit) => void;
  /** Whether a workout started for that day is a deload. */
  deloadOn: (date: string) => boolean;
  /** The weeks in a row without one, once there are enough to propose it and it is not put off; else 0. */
  deloadDue: (date: string) => number;
  /** For the week of that day. */
  setDeload: (date: string, on: boolean) => void;
  snoozeDeload: (date: string) => void;
  /** Tries to send everything, and answers how many documents the server still does not have. */
  sendAll: () => Promise<number>;
  /** How many documents are waiting to be sent, and since when there has been any (ms); null when none. */
  pending: number;
  pendingSince: number | null;
  /** Everything the server has not taken; `refused` in each says why. */
  refused: Kept[];
  /** Those of `refused` that will not get through by themselves, each with what can be done about it. */
  conflict: Conflict[];
  retry: (doc: Kept) => void;
  /**
   * For a workout closed on another phone: stores this phone's copy as a new one, so some sets may end up
   * in both. It is left open, unless another one is open here: then it is finished at its last set. False,
   * and nothing changes, when it is not to be kept apart or the phone has no room to store the new one.
   */
  keepApart: (doc: Kept) => boolean;
  /** Removes a refused document from this phone, for good, unless it has changed since `doc`. */
  discardRefused: (doc: Kept) => void;
  /** False while something is only in memory, so closing the app would lose it. */
  persisted: boolean;
};

const RETRY_MS = 60_000;

const TrainingContext = createContext<Training | null>(null);

export function useTraining(): Training {
  const training = useContext(TrainingContext);
  if (!training) throw new Error('useTraining needs a TrainingProvider');
  return training;
}

const keyOf = (doc: Pick<Kept, 'kind' | 'id'>) => `${doc.kind}:${doc.id}`;
/** One state of one document: another send or refusal gives another mark. */
const markOf = (doc: Kept) =>
  `${keyOf(doc)}:${stateOf(doc)}:${doc.refused === undefined ? 'sent' : 'refused'}`;

/**
 * The workout, cardio and steps of one account. Each change is saved on the phone first and sent after;
 * it belongs inside the GymProvider of that account.
 */
export function TrainingProvider({ children }: { children: ReactNode }) {
  const { userId, api, ready, readsStarted } = useAccount();
  const gym = useGym();
  const { open: serverOpen, lastTimes, cardio: serverCardio, steps: serverSteps, bodyWeight: serverWeight, weeks, readAt, reload } = gym;
  // For the changes, which have to see what there is at the moment of the tap.
  const latest = useRef(gym);
  latest.current = gym;

  const [device] = useState(deviceId);
  const [outbox] = useState(() => createOutbox(userId, () => setDocs(outbox.list())));
  const [docs, setDocs] = useState<Kept[]>(() => outbox.list());

  /** Readings started when each state of a document was first seen. */
  const [seen] = useState(() => new Map<string, number>());
  /** Refusals a new reading has been asked for. */
  const [asked] = useState(() => new Set<string>());
  const readSince = useCallback(
    (doc: Kept) => {
      const mark = markOf(doc);
      if (!seen.has(mark)) seen.set(mark, readsStarted());
      return latest.current.readAt > seen.get(mark)!;
    },
    [seen, readsStarted],
  );

  /** Readings started when the last document was confirmed; null when none is waiting to be read back. */
  const confirmedAt = useRef<number | null>(null);
  const refreshFinished = useRef(false);
  const pages = useRef<OpenWorkout[]>([]);
  const remember = useCallback((row: OpenWorkout) => {
    rememberWorkout(userId, row);
    // A page read before must not bring back the copy, or the op, that this one follows.
    pages.current = pages.current.flatMap((r) =>
      r.workout.id !== row.workout.id ? [r] : completed(row.workout) ? [row] : [],
    );
  }, [userId]);
  const send = useCallback(async () => {
    await outbox.drain({
      ready,
      async send(doc) {
        const answer = await api.send(doc);
        if (isWorkout(doc) && doc.body.finishedAt && await ready()) {
          remember({workout:doc.body,device,op:doc.op});
          if (doc.correction) {
            seen.set(markOf(doc),readsStarted());
            refreshFinished.current=true;
          }
        }
        if (doc.kind!=='workout' && answer==='saved' && await ready()) {
          const cache=loadProgress(userId);
          if (doc.kind==='cardio' && cache.cardio) {
            const cardio=cache.cardio.filter(r=>r.entry.id!==doc.id);
            if (!doc.body.deleted) cardio.push({entry:doc.body,op:doc.op});
            saveProgress(userId,{cardio});
          }
          if (doc.kind==='steps' && cache.steps) {
            const steps=cache.steps.filter(r=>r.date!==doc.id);
            steps.push({...doc.body,version:doc.version});
            saveProgress(userId,{steps});
          }
        }
        confirmedAt.current = readsStarted();
        return answer;
      },
    });
    const at = confirmedAt.current;
    confirmedAt.current = null;
    // The connection is back, and what is shown may be from before it was. One reading does for all that
    // was sent, and one begun since is enough.
    const behind = latest.current.stale || latest.current.readAt === 0;
    if (refreshFinished.current || (at !== null && behind && readsStarted() === at)) {
      refreshFinished.current=false;
      void reload();
    }
  }, [outbox, api, ready, readsStarted, reload, userId, device, seen, remember]);

  const sendAll = useCallback(async () => {
    await send();
    return outbox.list().filter(isUnsent).length;
  }, [send, outbox]);

  const put = useCallback(
    (doc: Doc) => {
      outbox.put(doc);
      void send();
    },
    [outbox, send],
  );

  const current = useCallback(
    () => openWorkout(outbox.list(), latest.current, device, readSince),
    [outbox, device, readSince],
  );

  // Read from the phone, changed and put in one step: what React holds may be older than what is stored,
  // and a put made from it would erase what was noted since.
  const update = useCallback(
    (id: string, change: (w: Workout) => Workout) => {
      const found = current();
      // Meant for another one, such as by a second tap on one just finished.
      if (found?.workout.id !== id) return false;
      const next = change(found.workout);
      if (next === found.workout) return false;
      put({ kind: 'workout', id, body: next, base: found.base });
      return true;
    },
    [current, put],
  );

  const correct = useCallback<Training['correct']>((id,read,change)=>{
    const kept=outbox.get('workout',id);
    if (read.workout.id!==id || !read.workout.finishedAt || kept?.refused!==undefined) return false;
    const w=kept?.kind==='workout' ? kept.body : read.workout;
    if (!w.finishedAt || w.discarded) return false;
    const next=change(w);
    if(next===w) return false;
    const body={...w,exercises:next.exercises,note:next.note,feeling:next.feeling,discarded:next.discarded};
    put({kind:'workout',id,body,correction:true,base:kept ? undefined : read.op});
    return true;
  },[outbox,put]);

  const resolve = useCallback<Training['resolve']>((doc,remote,keep)=>{
    const kept=outbox.get('workout',doc.id);
    if (doc.kind!=='workout' || kept?.kind!=='workout' || !kept.correction ||
        !isOutdated(kept) || kept.op!==doc.op || (remote && remote.workout.id!==doc.id)) return false;
    const deleted = {op:doc.op,device,workout:{...doc.body,discarded:true}};
    if (keep && remote) {
      const body = keep==='merge' ? mergeWorkout(remote.workout,kept.body) : kept.body;
      if (!outbox.putIfStored({kind:'workout',id:doc.id,body,base:remote.op,correction:true})) return false;
      void send();
      return true;
    }
    if (keep) {
      // The server never tells the op of a deleted one, so nothing can be written over it.
      const body=copyWorkout(kept.body);
      if (!outbox.replace(kept,{kind:'workout',id:body.id,body})) return false;
      remember(deleted);
      void send();
      return true;
    }
    remember(remote ?? deleted);
    outbox.forget('workout',doc.id);
    void reload();
    return true;
  },[device,outbox,send,reload,remember]);

  const start = useCallback(
    (sessionId: string, past?: string) => {
      const found = current();
      if (found) return found.workout.id;
      const { sessions, exercises, week, settings } = latest.current;
      const session = sessions.find((s) => s.id === sessionId);
      if (!session) return null;
      const deload = isDeload(
        readChoice(userId),
        trainedWeeks(outbox.list(), latest.current.weeks),
        past ?? localDate(new Date()),
      );
      const body = startWorkout(session, exercises, week, sessions, settings.restSeconds, new Date(), past, deload);
      put({ kind: 'workout', id: body.id, body });
      return body.id;
    },
    [current, put, outbox, userId],
  );

  const finish = useCallback((id: string) => update(id, (w) => finished(w, new Date())), [update]);
  const discard = useCallback((id: string) => update(id, (w) => ({ ...w, discarded: true })), [update]);

  const cardioNow = useCallback(
    (id: string) => cardioList(outbox.list(), latest.current, readSince).find((entry) => entry.id === id),
    [outbox, readSince],
  );

  const saveCardio = useCallback(
    (entry: Cardio, op?:string) => {
      // A kept entry knows what it follows from; one only read is changed over the copy read.
      const base = outbox.get('cardio', entry.id)
        ? undefined
        : op ?? latest.current.cardio.find((c) => c.entry.id === entry.id)?.op;
      // The stopwatch or the sheet stays for another try, which must be the only copy there is.
      if (!outbox.putIfStored({ kind: 'cardio', id: entry.id, body: entry, base })) return false;
      void send();
      return true;
    },
    [outbox, send],
  );

  const saveSteps = useCallback(
    (date: string, steps: number, version=0) => {
      const base = Math.max(version,latest.current.steps.find((day) => day.date === date)?.version ?? 0);
      put({ kind: 'steps', id: date, body: { date, steps }, base });
    },
    [put],
  );

  const saveBodyWeight = useCallback(
    (date: string, weight: number | null, unit: Unit) => {
      const base = latest.current.bodyWeight?.find((day) => day.date === date)?.version ?? 0;
      put({ kind: 'weight', id: date, body: { date, weight, unit }, base });
    },
    [put],
  );

  const [choice, setChoice] = useState(() => readChoice(userId));
  const choose = useCallback(
    (change: Parameters<typeof saveChoice>[1]) => {
      saveChoice(userId, change);
      setChoice(readChoice(userId));
    },
    [userId],
  );

  const retry = useCallback(
    (doc: Kept) => {
      // As if never refused, so that another refusal is looked into again.
      seen.delete(markOf(doc));
      asked.delete(markOf(doc));
      outbox.retry(doc.kind, doc.id);
      void send();
    },
    [outbox, seen, asked, send],
  );

  const keepApart = useCallback(
    (doc: Kept) => {
      const data = latest.current;
      const kept = outbox.list().filter(isWorkout).find((d) => d.id === doc.id);
      // Only while it is closed there: not after an earlier tap, nor once a reading has it open again.
      if (!kept || !waysOut(kept, data, device, readSince, undefined)?.includes('keepApart')) return false;
      let body = copyWorkout(kept.body);
      if (!body.finishedAt && current()) {
        const times = body.exercises.flatMap((e) => e.done.map((s) => Date.parse(s.doneAt)));
        body = finished(body, new Date(times.length ? Math.max(...times) : body.startedAt));
      }
      const copy: Doc = { kind: 'workout', id: body.id, body };
      if (!outbox.replace(kept, copy)) return false;
      void send();
      return true;
    },
    [outbox, device, readSince, current, send],
  );

  const discardRefused = useCallback(
    (doc: Kept) => {
      const kept = outbox.get(doc.kind, doc.id);
      if (kept?.refused !== undefined && stateOf(kept) === stateOf(doc)) outbox.forget(doc.kind, doc.id);
    },
    [outbox],
  );

  const [missing,setMissing] = useState<Set<string>>(()=>new Set());
  // A missing entry among the latest twenty may still be present on an older page.
  useEffect(()=>{
    let active=true;
    const check=async ()=>{
      for (const doc of docs) {
        if (doc.kind!=='cardio' || !isOutdated(doc) || !readSince(doc) ||
            serverCardio.some(c=>c.entry.id===doc.id) || missing.has(doc.op)) continue;
        let cursor:Cardio|undefined;
        while(active && await ready()){
          const page=await api.cardioHistory(cursor,50);
          const now=outbox.get('cardio',doc.id);
          if(!active || now?.kind!=='cardio' || now.op!==doc.op || !isOutdated(now)) break;
          const match=page.find(r=>r.entry.id===doc.id);
          if(match){
            put({kind:'cardio',id:doc.id,body:doc.body,base:match.op});
            break;
          }
          if(page.length<50){
            if(doc.body.deleted) outbox.forget('cardio',doc.id);
            else setMissing(old=>new Set(old).add(doc.op));
            break;
          }
          cursor=page.at(-1)!.entry;
        }
      }
    };
    const run=()=>void check().catch(()=>{ /* Keep it for the next reading. */ });
    run();
    window.addEventListener('online',run);
    const timer=docs.some(d=>d.kind==='cardio' && isOutdated(d)) ? window.setInterval(run,RETRY_MS) : undefined;
    return ()=>{active=false;window.removeEventListener('online',run);window.clearInterval(timer);};
  },[docs,serverCardio,readAt,ready,api,outbox,readSince,put,missing]);

  // After each change and reading: forget what the server now tells about, and put right what was refused
  // for being behind its copy.
  useEffect(() => {
    const openId = current()?.workout.id;
    const data = latest.current;
    for (const doc of outbox.list()) {
      if (isSettled(doc, readSince)) {
        if (doc.kind !== 'workout' || doc.id !== openId) outbox.forget(doc.kind, doc.id);
      } else if (isOutdated(doc)) {
        if (!readSince(doc)) {
          if (!asked.has(markOf(doc))) {
            asked.add(markOf(doc));
            void reload();
          }
        } else if (isWorkout(doc)) {
          if (doc.correction) continue;
          // Another phone's copy waits for the user, in `elsewhere`.
          const server = data.open.find((o) => o.workout.id === doc.id && o.device === device);
          if (server) put({ kind: 'workout', id: doc.id, body: mergeWorkout(server.workout, doc.body), base: server.op });
        } else if (doc.kind === 'cardio') {
          // This phone's entry wins, unless it is no longer there to write over.
          const server = data.cardio.find((c) => c.entry.id === doc.id && !c.entry.deleted);
          if (server) put({ kind: 'cardio', id: doc.id, body: doc.body, base: server.op });

        }
      }
    }
  }, [docs, serverOpen, serverCardio, serverSteps, serverWeight, readAt, outbox, device, asked, current, readSince, put, reload]);

  useEffect(() => {
    const shownAgain = () => {
      if (document.visibilityState === 'visible') send();
    };
    const writtenElsewhere = ({ key, newValue }: StorageEvent) => {
      if (key !== null && !key.startsWith(`entreno:out:${userId}:`)) return;
      setDocs(outbox.list());
      // Another tab forgot a document after reading it back; this tab's reading may be older than that.
      if (newValue === null) void reload();
    };
    send();
    window.addEventListener('online', send);
    window.addEventListener('storage', writtenElsewhere);
    document.addEventListener('visibilitychange', shownAgain);
    return () => {
      window.removeEventListener('online', send);
      window.removeEventListener('storage', writtenElsewhere);
      document.removeEventListener('visibilitychange', shownAgain);
    };
  }, [outbox, userId, send, reload]);

  const pending = docs.filter(isPending).length;
  const since = useRef<number | null>(null);
  since.current = pending ? (since.current ?? Date.now()) : null;
  const pendingSince = since.current;

  const waiting = pending > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(send, RETRY_MS);
    return () => window.clearInterval(timer);
  }, [waiting, send]);

  // Read from the device, so that it holds across signing out and back in.
  const persisted = !docs.some((doc) => isUnsent(doc) && outbox.onlyInMemory(doc));

  const value = useMemo((): Training => {
    const data = { open: serverOpen, lastTimes, cardio: serverCardio, steps: serverSteps, bodyWeight: serverWeight };
    const trained = trainedWeeks(docs, weeks);
    const other = openElsewhere(docs, data, device, readSince);
    const refused = docs.filter((doc) => doc.refused !== undefined);
    return {
      correct,resolve,pages,
      local: docs.filter(doc=>!isSettled(doc,readSince)),
      open: openWorkout(docs, data, device, readSince)?.workout ?? null,
      elsewhere: other?.workout ?? null,
      // Of the copy on screen, not of one read since: that is what the user was shown.
      takeOver() {
        const { id } = other?.workout ?? {};
        const here = current();
        if (!other || !id || (here && here.workout.id !== id)) return false;
        const kept = outbox.list().filter(isWorkout).find((doc) => doc.id === id);
        // Taken already, by an earlier tap.
        if (kept && kept.refused === undefined && kept.known.includes(other.op)) return true;
        const unsent = kept && (kept.refused !== undefined || isPending(kept));
        // Taking it over is to go on with it, so it is open whatever was done with it here.
        const body = unsent
          ? { ...mergeWorkout(other.workout, kept.body), finishedAt: null, discarded: false }
          : other.workout;
        put({ kind: 'workout', id, body, base: other.op });
        return true;
      },
      cardio: cardioList(docs, data, readSince),
      bodyWeight: bodyWeights(docs, data, readSince),
      saveBodyWeight,
      deloadOn: (date) => isDeload(choice, trained, date),
      deloadDue(date) {
        const count = weeksWithoutDeload(trained, date);
        return count >= DUE_FROM && choice.snoozed !== monday(date) ? count : 0;
      },
      setDeload: (date, on) => choose({ week: monday(date), on }),
      snoozeDeload: (date) => choose({ snoozed: monday(date) }),
      sendAll,
      stepsOf: (date) => stepsOn(docs, data, date, readSince),
      lastTime: (exerciseId) => lastTimeOf(docs, data, exerciseId, docs.some(d=>isWorkout(d) && d.correction) ? loadProgress(userId).history : undefined),
      start,
      update,
      finish,
      discard,
      cardioNow,
      saveCardio,
      saveSteps,
      pending,
      pendingSince,
      refused,
      conflict: refused.flatMap((doc) => {
        if(doc.kind==='cardio' && isOutdated(doc) && !missing.has(doc.op)) return [];
        const ways = waysOut(doc, data, device, readSince, other?.workout.id);
        return ways ? [{ doc, ways }] : [];
      }),
      retry,
      keepApart,
      discardRefused,
      persisted,
    };
  }, [
    missing,userId,correct,resolve,docs, serverOpen, lastTimes, serverCardio, serverSteps, serverWeight, weeks,
    saveBodyWeight, choice, choose, sendAll, readAt, device, readSince, outbox, put, current, start,
    update, finish, discard, cardioNow, saveCardio, saveSteps, pending, pendingSince, retry, keepApart, discardRefused,
    persisted,
  ]);

  // The rest of a workout that is no longer the open one, such as closed elsewhere, is not for the next.
  const openId = value.open?.id;
  const openBefore = useRef(openId);
  useEffect(() => {
    if (openBefore.current && openBefore.current !== openId) dropRest(userId);
    openBefore.current = openId;
  }, [openId, userId]);

  return (
    <TrainingContext value={value}>
      {/* Outside the screens, and first, so that it is listening before any of them. */}
      {value.open && <RestWarning />}
      {children}
    </TrainingContext>
  );
}
