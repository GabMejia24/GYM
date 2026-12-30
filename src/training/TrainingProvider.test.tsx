import { createGymApi } from '@/gym/api';
import { loadProgress } from '@/offline/dataCache';
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deviceId } from '@/offline/deviceStore';
import { createOutbox } from '@/offline/outbox';
import { emptyDevice, refuseToSave } from '@/offline/testData';
import { createFakeRest, exerciseRow } from '@/test/fakeRest';
import { comeBack, openApp, setOnline } from '@/test/phone';
import type { DoneSet, Workout } from '@/training/types';
import { addSet, changeSet } from '@/training/workout';

// The fake server applies the database's rule for what it takes, so every sequence is a real one.

const account = (extra: Parameters<typeof createFakeRest>[0] = {}) =>
  createFakeRest({
    ent_settings: [{ unit: 'lb', rest_seconds: 90 }],
    ent_exercises: [exerciseRow('press', 'Press de banca'), exerciseRow('row', 'Remo')],
    ent_sessions: [{ id: 'push', name: 'Empuje', optional: false, archived_at: null }],
    ent_session_items: [
      { id: 'i1', session_id: 'push', exercise_id: 'press', position: 1, sets: 3, reps_min: 8, reps_max: 12, rest_seconds: null },
    ],
    ent_week: [{ weekday: 1, session_id: 'push' }],
    ...extra,
  });

const aSet = (id: string, weight = 100, minute = 0): DoneSet => ({
  id,
  weight,
  unit: 'lb',
  reps: 10,
  rir: null,
  doneAt: `2027-01-11T10:${String(minute).padStart(2, '0')}:00.000Z`,
});
const note = (id: string, weight?: number, minute?: number) => (w: Workout) =>
  addSet(w, w.exercises[0]!.id, aSet(id, weight, minute));

type Rest = ReturnType<typeof createFakeRest>;
type App = ReturnType<typeof openApp>;

/** A change of the workout that is open. */
const change = (app: App, how: (w: Workout) => Workout) => app.do((t) => void t.update(t.open!.id, how));

const stored = (rest: Rest) => rest.tables.ent_workouts;
const setsOf = (row: Record<string, unknown> | undefined) =>
  ((row?.exercises ?? []) as { done: { id: string }[] }[]).flatMap((e) => e.done.map((s) => s.id));
const openSets = (app: App) => app.training.open?.exercises.flatMap((e) => e.done.map((s) => s.id)) ?? [];
const kept = (kind = 'workout') =>
  Object.keys(localStorage).filter((key) => key.startsWith(`entreno:out:user-a:${kind}:`));

/** What another phone does on the server: it replaces the copy with its own. */
function otherPhone(rest: Rest, change: (row: Record<string, unknown>) => Record<string, unknown>, device = 'other-phone') {
  const [row] = stored(rest);
  rest.tables.ent_workouts = [{ ...change(structuredClone(row!)), device, op: crypto.randomUUID() }];
}
const withSet = (id: string, minute = 30) => (row: Record<string, unknown>) => {
  const exercises = row.exercises as { done: unknown[] }[];
  exercises[0]!.done.push({ id, weight: 90, unit: 'lb', reps: 8, rir: null, done_at: aSet(id, 90, minute).doneAt });
  return row;
};

const serverWorkout = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  device: 'other-phone',
  op: crypto.randomUUID(),
  session_id: 'push',
  session_name: 'Empuje',
  date: '2027-01-11',
  started_at: '2027-01-11T09:00:00+00:00',
  finished_at: null,
  discarded: false,
  week_plan: ['push'],
  feeling: null,
  note: '',
  exercises: [
    {
      id: `${id}-e`,
      exercise_id: 'press',
      measure: 'reps',
      per_side: false,
      sets: 3,
      reps_min: 8,
      reps_max: 12,
      rest_seconds: 90,
      skipped: false,
      note: '',
      done: [{ id: `${id}-s`, weight: 80, unit: 'lb', reps: 8, rir: null, done_at: '2027-01-11T09:05:00+00:00' }],
    },
  ],
  ...extra,
});

async function start(rest = account()) {
  const app = openApp(rest);
  await app.ready();
  return { rest, app };
}

/** Started and with one set, both already on the server. */
async function training() {
  const { rest, app } = await start();
  await app.do((t) => void t.start('push'));
  await change(app, note('s1'));
  await vi.waitFor(() => expect(setsOf(stored(rest)[0])).toEqual(['s1']));
  return { rest, app };
}

beforeEach(() => {
  emptyDevice();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-01-11T10:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a workout', () => {
  it('starts from the session, is kept on the phone and reaches the server', async () => {
    const { rest, app } = await start();
    await app.do((t) => void t.start('push'));
    expect(app.training.open).toMatchObject({ sessionName: 'Empuje', weekPlan: ['push'], finishedAt: null });
    expect(app.training.open!.exercises[0]).toMatchObject({ exerciseId: 'press', restSeconds: 90, done: [] });
    expect(kept()).toHaveLength(1);
    await vi.waitFor(() => expect(stored(rest)).toHaveLength(1));
  });

  it('is not started twice, not even by two taps in one frame', async () => {
    const { rest, app } = await start();
    await app.do((t) => {
      t.start('push');
      t.start('push');
    });
    await app.do((t) => void t.start('push'));
    expect(kept()).toHaveLength(1);
    await vi.waitFor(() => expect(stored(rest)).toHaveLength(1));
  });

  it('does not start a session that is not there', async () => {
    const { app } = await start();
    await app.do((t) => void t.start('gone'));
    expect(app.training.open).toBeNull();
    expect(kept()).toEqual([]);
  });

  it('goes on after closing without a connection, and is sent once when it returns', async () => {
    const { rest, app: first } = await start();
    await setOnline(rest, false);
    await first.do((t) => void t.start('push'));
    await change(first, note('s1'));
    expect(first.training.pending).toBe(1);
    first.close();

    const app = openApp(rest);
    await app.ready();
    expect(openSets(app)).toEqual(['s1']);
    await change(app, note('s2'));
    expect(rest.names()).not.toContain('ent_save_workout');
    await setOnline(rest, true);
    await vi.waitFor(() => expect(app.training.pending).toBe(0));
    expect(rest.names().filter((name) => name === 'ent_save_workout')).toHaveLength(1);
    expect(setsOf(stored(rest)[0])).toEqual(['s1', 's2']);
  });

  it('is finished, and discarded, and no longer open', async () => {
    const { rest, app } = await training();
    await app.do((t) => t.finish(t.open!.id));
    expect(app.training.open).toBeNull();
    await vi.waitFor(() => expect(stored(rest)[0]!.finished_at).toContain('2027-01-11T10:00'));
    await app.do((t) => void t.start('push'));
    await app.do((t) => t.discard(t.open!.id));
    expect(app.training.open).toBeNull();
    await vi.waitFor(() => expect(stored(rest).map((w) => w.discarded).sort()).toEqual([false, true]));
  });

  it('keeps a set noted when the answer to the last send was lost', async () => {
    const { rest, app } = await training();
    rest.lose('ent_save_workout');
    await change(app, note('s2'));
    await vi.waitFor(() => expect(setsOf(stored(rest)[0])).toEqual(['s1', 's2']));
    await change(app, note('s3'));
    await vi.waitFor(() => expect(app.training.pending).toBe(0));
    expect(setsOf(stored(rest)[0])).toEqual(['s1', 's2', 's3']);
    expect(app.training.conflict).toEqual([]);
  });
});

describe('the workout a change is meant for', () => {
  const answers = <T,>(app: App, call: (t: App['training']) => T) => {
    let answer: T | undefined;
    return app.do((t) => void (answer = call(t))).then(() => answer);
  };

  /** Two open ones of this phone; the one started last is the open one. */
  async function two() {
    const device = deviceId();
    const rest = account({
      ent_workouts: [
        serverWorkout('older', { device, started_at: '2027-01-11T08:00:00+00:00' }),
        serverWorkout('newer', { device }),
      ],
    });
    const { app } = await start(rest);
    return { rest, app };
  }

  it('is named: start answers its id, and a change can follow in the same tap', async () => {
    const { rest, app } = await start();
    const ids = await answers(app, (t) => {
      const id = t.start('push')!;
      const changed = t.update(id, note('s1'));
      return { id, again: t.start('push'), changed };
    });
    expect(ids).toEqual({ id: app.training.open!.id, again: app.training.open!.id, changed: true });
    expect(openSets(app)).toEqual(['s1']);
    await vi.waitFor(() => expect(setsOf(stored(rest)[0])).toEqual(['s1']));
  });

  it('answers null when there is nothing to start', async () => {
    const { app } = await start();
    expect(await answers(app, (t) => t.start('gone'))).toBeNull();
  });

  it('is left alone when it is not the open one', async () => {
    const { app } = await two();
    expect(app.training.open!.id).toBe('newer');
    expect(await answers(app, (t) => [t.update('older', note('s1')), t.finish('older'), t.discard('older')])).toEqual([
      false,
      false,
      false,
    ]);
    expect(kept()).toEqual([]);
  });

  it('is not followed by the next one on a second tap', async () => {
    const { rest, app } = await two();
    expect(await answers(app, (t) => [t.discard('newer'), t.discard('newer')])).toEqual([true, false]);
    expect(app.training.open!.id).toBe('older');
    await vi.waitFor(() => expect(stored(rest).find((w) => w.id === 'newer')!.discarded).toBe(true));
    expect(stored(rest).find((w) => w.id === 'older')!.discarded).toBe(false);
    expect(await answers(app, (t) => [t.finish('older'), t.finish('older')])).toEqual([true, false]);
  });

  it('cannot be taken over while another is open here', async () => {
    const { rest, app } = await start(account({ ent_workouts: [serverWorkout('w-other')] }));
    await app.do((t) => void t.start('push'));
    expect(await answers(app, (t) => t.takeOver())).toBe(false);
    expect(app.training.elsewhere).toMatchObject({ id: 'w-other' });
    expect(stored(rest).find((w) => w.id === 'w-other')!.device).toBe('other-phone');
    await app.do((t) => void t.finish(t.open!.id));
    expect(await answers(app, (t) => [t.takeOver(), t.takeOver()])).toEqual([true, true]);
    expect(app.training.open!.id).toBe('w-other');
  });
});

describe('two tabs', () => {
  it('builds every change on what is on the phone, not on what the tab last showed', async () => {
    const { rest, app: first } = await training();
    const second = openApp(rest);
    await second.ready();
    await change(second, note('s2'));
    // The first tab has heard of nothing: in a test there is no storage event.
    expect(openSets(first)).toEqual(['s1']);
    await change(first, note('s3'));
    expect(openSets(first)).toEqual(['s1', 's2', 's3']);
    await vi.waitFor(() => expect(setsOf(stored(rest)[0])).toEqual(['s1', 's2', 's3']));
  });

  it('shows what another tab writes', async () => {
    const { rest, app: first } = await training();
    const second = openApp(rest);
    await second.ready();
    await change(second, note('s2'));
    await act(async () => void window.dispatchEvent(new StorageEvent('storage', { key: kept()[0]!, newValue: '{}' })));
    expect(openSets(first)).toEqual(['s1', 's2']);
  });
});

describe('what the phone keeps', () => {
  it('forgets a sent workout only once it is finished and read back', async () => {
    const { app } = await training();
    await comeBack();
    // Still open, so it stays.
    expect(kept()).toHaveLength(1);
    await app.do((t) => t.finish(t.open!.id));
    await vi.waitFor(() => expect(app.training.pending).toBe(0));
    expect(kept()).toHaveLength(1);
    await comeBack();
    await vi.waitFor(() => expect(kept()).toEqual([]));
  });

  it('keeps cardio and steps on screen from the send until the next reading', async () => {
    const { rest, app } = await start();
    const entry = {
      id: 'c1',
      activity: 'run' as const,
      date: '2027-01-11',
      startedAt: '2027-01-11T08:00:00.000Z',
      seconds: 600,
      manual: false,
      deleted: false,
    };
    await app.do((t) => t.saveCardio(entry));
    await app.do((t) => t.saveSteps('2027-01-11', 5000));
    await vi.waitFor(() => expect(app.training.pending).toBe(0));
    expect(app.training.cardio).toEqual([entry]);
    expect(app.training.stepsOf('2027-01-11')).toBe(5000);
    await comeBack();
    await vi.waitFor(() => expect(kept('cardio')).toEqual([]));
    expect(kept('steps')).toEqual([]);
    expect(app.training.cardio).toEqual([entry]);
    expect(app.training.stepsOf('2027-01-11')).toBe(5000);
    expect(app.training.stepsOf('2027-01-10')).toBeNull();

    // Changed and removed from what was read.
    await app.do((t) => t.saveCardio({ ...entry, seconds: 900 }));
    await vi.waitFor(() => expect(rest.tables.ent_cardio[0]!.seconds).toBe(900));
    await app.do((t) => t.saveSteps('2027-01-11', 6000));
    await vi.waitFor(() => expect(rest.tables.ent_steps[0]!.steps).toBe(6000));
    await app.do((t) => t.saveCardio({ ...entry, deleted: true }));
    expect(app.training.cardio).toEqual([]);
    await vi.waitFor(() => expect(rest.tables.ent_cardio[0]!.deleted).toBe(true));
    expect(app.training.conflict).toEqual([]);
  });

  it('says when the device cannot save, and has the browser ask before the page goes', async () => {
    const { rest, app } = await start();
    const asks = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    rest.network(false);
    expect(app.training.persisted).toBe(true);
    const full = refuseToSave();
    await app.do((t) => void t.start('push'));
    expect(app.training.persisted).toBe(false);
    expect(app.training.open).not.toBeNull();
    expect(asks()).toBe(true);
    full.mockRestore();
    await change(app, note('s1'));
    expect(app.training.persisted).toBe(true);
    expect(asks()).toBe(false);
  });
});

describe('the last time', () => {
  const finished = (id: string, date: string, extra: Record<string, unknown> = {}) =>
    serverWorkout(id, { date, started_at: `${date}T09:00:00+00:00`, finished_at: `${date}T10:00:00+00:00`, ...extra });

  it('counts a workout that is finished and not sent yet', async () => {
    const { rest, app } = await start(account({ ent_workouts: [finished('old', '2027-01-04')] }));
    expect(app.training.lastTime('press')).toMatchObject({ date: '2027-01-04', repsMax: 12, done: [{ weight: 80 }] });
    await setOnline(rest, false);
    await app.do((t) => void t.start('push'));
    await change(app, note('s1', 100));
    // Not until it is finished.
    expect(app.training.lastTime('press')!.date).toBe('2027-01-04');
    await app.do((t) => t.finish(t.open!.id));
    expect(app.training.lastTime('press')).toEqual({
      exerciseId: 'press',
      date: '2027-01-11',
      measure: 'reps',
      sets: 3,
      repsMax: 12,
      done: [{ weight: 100, unit: 'lb', reps: 10 }],
    });
    expect(app.training.lastTime('row')).toBeUndefined();
  });

  it('takes the occurrence with most sets when an exercise appears twice', async () => {
    const { rest, app } = await start();
    await setOnline(rest, false);
    await app.do((t) => void t.start('push'));
    await change(app, (w) => {
      const [first] = w.exercises;
      const twice = { ...w, exercises: [first!, { ...first!, id: 'again' }] };
      return addSet(addSet(addSet(twice, first!.id, aSet('a', 50)), 'again', aSet('b', 60)), 'again', aSet('c', 70));
    });
    await app.do((t) => t.finish(t.open!.id));
    expect(app.training.lastTime('press')!.done.map((s) => s.weight)).toEqual([60, 70]);
  });

  it('prefers a later one of the server', async () => {
    const { rest, app } = await start(account({ ent_workouts: [finished('later', '2027-01-20')] }));
    await setOnline(rest, false);
    await app.do((t) => void t.start('push'));
    await change(app, note('s1'));
    await app.do((t) => t.finish(t.open!.id));
    expect(app.training.lastTime('press')!.date).toBe('2027-01-20');
  });
});

describe('open on another phone', () => {
  it('is shown apart, and continued here when asked', async () => {
    const { rest, app } = await start(account({ ent_workouts: [serverWorkout('w-other')] }));
    expect(app.training.open).toBeNull();
    expect(app.training.elsewhere).toMatchObject({ id: 'w-other' });
    // Twice in one frame, as two taps would.
    await app.do((t) => {
      t.takeOver();
      t.takeOver();
    });
    expect(app.training.elsewhere).toBeNull();
    expect(app.training.open).toMatchObject({ id: 'w-other' });
    expect(app.training.refused).toEqual([]);
    await vi.waitFor(() => expect(stored(rest)[0]!.device).not.toBe('other-phone'));
    expect(setsOf(stored(rest)[0])).toEqual(['w-other-s']);
  });

  it('keeps the sets only this phone has when it is taken back', async () => {
    const { rest, app } = await training();
    await setOnline(rest, false);
    await change(app, note('mine', 100, 20));
    otherPhone(rest, withSet('theirs'));
    await setOnline(rest, true);
    await vi.waitFor(() => expect(app.training.elsewhere).not.toBeNull());
    // Nothing is taken without asking, and nothing is lost meanwhile.
    expect(app.training.open).toBeNull();
    expect(app.training.conflict).toMatchObject([{ doc: { refused: 'other_device' }, ways: ['takeOver', 'discard'] }]);
    expect(setsOf(stored(rest)[0])).toEqual(['s1', 'theirs']);
    await app.do((t) => t.takeOver());
    await vi.waitFor(() => expect(setsOf(stored(rest)[0])).toEqual(['s1', 'mine', 'theirs']));
    expect(openSets(app)).toEqual(['s1', 'mine', 'theirs']);
    expect(app.training.elsewhere).toBeNull();
  });

  it('leaves it open when it is taken back, though it was finished here', async () => {
    const { rest, app } = await training();
    await setOnline(rest, false);
    await app.do((t) => t.finish(t.open!.id));
    otherPhone(rest, withSet('theirs'));
    await setOnline(rest, true);
    await vi.waitFor(() => expect(app.training.elsewhere).not.toBeNull());
    await app.do((t) => t.takeOver());
    expect(app.training.open).toMatchObject({ finishedAt: null, discarded: false });
    await vi.waitFor(() => expect(setsOf(stored(rest)[0])).toEqual(['s1', 'theirs']));
    expect(stored(rest)[0]!.finished_at).toBeNull();
  });

  it('is forgotten here when this phone had nothing more to send', async () => {
    const { rest, app } = await training();
    otherPhone(rest, withSet('theirs'));
    await comeBack();
    await vi.waitFor(() => expect(app.training.elsewhere).not.toBeNull());
    expect(app.training.open).toBeNull();
    expect(app.training.conflict).toEqual([]);
  });
});

describe('a server ahead of this phone', () => {
  it('is merged with the sets noted here', async () => {
    const { rest, app } = await training();
    await setOnline(rest, false);
    await change(app, note('mine', 100, 20));
    otherPhone(rest, withSet('server'), String(stored(rest)[0]!.device));
    await setOnline(rest, true);
    await vi.waitFor(() => expect(setsOf(stored(rest)[0])).toEqual(['s1', 'mine', 'server']));
    expect(openSets(app)).toEqual(['s1', 'mine', 'server']);
    expect(app.training.conflict).toEqual([]);
    expect(app.training.pending).toBe(0);
  });

  it('is what changes are made on when there was nothing to send', async () => {
    const { rest, app } = await training();
    otherPhone(rest, withSet('server'), String(stored(rest)[0]!.device));
    await comeBack();
    await vi.waitFor(() => expect(openSets(app)).toEqual(['s1', 'server']));
    await change(app, note('next', 100, 40));
    await vi.waitFor(() => expect(setsOf(stored(rest)[0])).toEqual(['s1', 'server', 'next']));
    expect(app.training.conflict).toEqual([]);
  });
});

describe('closed on another phone', () => {
  async function closed(also: (app: App) => Promise<void> = async () => {}) {
    const { rest, app } = await training();
    await setOnline(rest, false);
    await change(app, note('mine', 100, 20));
    await also(app);
    otherPhone(rest, (row) => ({ ...row, finished_at: '2027-01-11T11:00:00+00:00' }));
    await setOnline(rest, true);
    await vi.waitFor(() => expect(app.training.conflict).toHaveLength(1));
    return { rest, app };
  }
  const keepApart = (app: App) => app.do((t) => t.keepApart(t.conflict[0]!.doc));
  const copyOf = (rest: Rest) => stored(rest).find((row) => row.device !== 'other-phone')!;

  it('keeps the sets and says which ways there are out', async () => {
    const { app } = await closed();
    expect(app.training.conflict).toMatchObject([
      { doc: { kind: 'workout', refused: 'other_device' }, ways: ['keepApart', 'discard'] },
    ]);
    expect(app.training.elsewhere).toBeNull();
    expect(app.training.open).toBeNull();
    expect(kept()).toHaveLength(1);
    await app.do((t) => t.discardRefused(t.conflict[0]!.doc));
    expect(app.training.conflict).toEqual([]);
    expect(kept()).toEqual([]);
  });

  it('can be kept apart, as another workout that is still open', async () => {
    const { rest, app } = await closed();
    const [{ doc }] = app.training.conflict as [(typeof app.training.conflict)[number]];
    // Twice in one frame, as two taps would.
    await app.do((t) => {
      t.keepApart(doc);
      t.keepApart(doc);
    });
    expect(app.training.conflict).toEqual([]);
    expect(app.training.open!.id).not.toBe(doc.id);
    expect(openSets(app)).toHaveLength(2);
    expect(kept()).toHaveLength(1);
    await vi.waitFor(() => expect(stored(rest)).toHaveLength(2));
    const copy = copyOf(rest);
    expect(copy.finished_at).toBeNull();
    expect(setsOf(copy)).toHaveLength(2);
    expect(setsOf(copy)).not.toContain('s1');
    expect(setsOf(copy)).not.toContain('mine');
  });

  it('is kept finished at its last set when another workout is open here', async () => {
    const { rest, app } = await closed();
    await app.do((t) => void t.start('push'));
    const other = app.training.open!.id;
    await keepApart(app);
    expect(app.training.open!.id).toBe(other);
    await vi.waitFor(() => expect(stored(rest)).toHaveLength(3));
    const copy = stored(rest).find((row) => setsOf(row).length === 2)!;
    expect(copy.finished_at).toBe('2027-01-11T10:20:00.000Z');
  });

  it('stays finished when it was finished here', async () => {
    const { rest, app } = await closed((app) => app.do((t) => t.finish(t.open!.id)));
    await keepApart(app);
    await vi.waitFor(() => expect(stored(rest)).toHaveLength(2));
    expect(copyOf(rest).finished_at).toContain('2027-01-11T10:00');
  });

  it('offers only to discard what was discarded here', async () => {
    const { app } = await closed((app) => app.do((t) => t.discard(t.open!.id)));
    expect(app.training.conflict).toMatchObject([{ ways: ['discard'] }]);
  });

  it('uses the room of the refused one when the device is full', async () => {
    const { app } = await closed();
    const save = Storage.prototype.setItem;
    // Room for one workout only.
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key.includes(':workout:') && kept().some((other) => other !== key)) {
        throw new DOMException('full', 'QuotaExceededError');
      }
      save.call(this, key, value);
    });
    await keepApart(app);
    expect(app.training.persisted).toBe(true);
    expect(kept()).toHaveLength(1);
    expect(openSets(app)).toHaveLength(2);
  });

  const onDisk = () => Object.fromEntries(kept().map((key) => [key, localStorage.getItem(key)]));

  it('leaves the refused one where it is when the device refuses every write', async () => {
    const { rest, app } = await closed();
    const before = onDisk();
    refuseToSave();
    let answer: boolean | undefined;
    await app.do((t) => void (answer = t.keepApart(t.conflict[0]!.doc)));
    expect(answer).toBe(false);
    expect(onDisk()).toEqual(before);
    expect(app.training.conflict).toHaveLength(1);
    expect(app.training.open).toBeNull();
    expect(stored(rest)).toHaveLength(1);
  });

  it('puts the refused one back when the new one does not fit in its room', async () => {
    const { app } = await closed();
    const before = onDisk();
    const save = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key.includes(':workout:') && !(key in before)) throw new DOMException('full', 'QuotaExceededError');
      save.call(this, key, value);
    });
    await keepApart(app);
    expect(onDisk()).toEqual(before);
    expect(app.training.conflict).toHaveLength(1);
    expect(app.training.open).toBeNull();
    expect(app.training.persisted).toBe(true);
  });
});

describe('a device that saves nothing', () => {
  it('can still keep apart what never reached its disk, and send it', async () => {
    refuseToSave();
    const { rest, app } = await training();
    otherPhone(rest, (row) => ({ ...row, finished_at: '2027-01-11T11:00:00+00:00' }));
    await setOnline(rest, false);
    await change(app, note('mine', 100, 20));
    await setOnline(rest, true);
    await vi.waitFor(() => expect(app.training.conflict).toHaveLength(1));
    await app.do((t) => void t.keepApart(t.conflict[0]!.doc));
    await vi.waitFor(() => expect(stored(rest)).toHaveLength(2));
  });

  it('says so only until the server has confirmed it', async () => {
    const { rest, app } = await start();
    await setOnline(rest, false);
    refuseToSave();
    await app.do((t) => void t.start('push'));
    expect(app.training.persisted).toBe(false);
    await setOnline(rest, true);
    await vi.waitFor(() => expect(app.training.pending).toBe(0));
    expect(app.training.persisted).toBe(true);
  });

  it('still says so, and asks before the page goes, after the providers are gone', async () => {
    const asks = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    const { rest, app: first } = await start();
    await setOnline(rest, false);
    refuseToSave();
    await first.do((t) => void t.start('push'));
    first.close();
    // As when signed out.
    expect(asks()).toBe(true);
    const app = openApp(rest);
    await app.ready();
    expect(app.training.persisted).toBe(false);
    await setOnline(rest, true);
    await vi.waitFor(() => expect(app.training.persisted).toBe(true));
    expect(asks()).toBe(false);
  });
});

describe('a copy that is behind', () => {
  /** Used once, so there is a copy, and then changed on the server. */
  async function behind(signedIn: () => Promise<boolean>) {
    const rest = account();
    const first = openApp(rest);
    await first.ready();
    first.close();
    rest.tables.ent_sessions[0]!.name = 'Empuje fuerte';
    const app = openApp(rest, { signedIn });
    await app.ready();
    return { rest, app };
  }

  it('is read again every minute until a reading arrives', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    let signedIn = false;
    const { rest, app } = await behind(async () => signedIn);
    const reads = () => rest.names().filter((name) => name === 'ent_load').length;
    const before = reads();
    signedIn = true;
    await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
    await vi.waitFor(() => expect(app.gym.sessions[0]!.name).toBe('Empuje fuerte'));
    await act(async () => void (await vi.advanceTimersByTimeAsync(180_000)));
    expect(reads()).toBe(before + 1);
  });

  it('is read again after something is sent', async () => {
    let signedIn = false;
    const { app } = await behind(async () => signedIn);
    signedIn = true;
    expect(app.gym.sessions[0]!.name).toBe('Empuje');
    await app.do((t) => t.saveSteps('2027-01-11', 100));
    await vi.waitFor(() => expect(app.gym.sessions[0]!.name).toBe('Empuje fuerte'));
  });
});

describe('reading after sending, while behind', () => {
  const reads = (rest: Rest) => rest.names().filter((name) => name === 'ent_load').length;
  const sent = (rest: Rest) => rest.names().filter((name) => name === 'ent_save_steps').length;

  /** Opened again with a copy, steps waiting, and no reading answered yet. */
  async function opening(days: number) {
    const rest = account();
    const first = openApp(rest);
    await first.ready();
    first.close();
    const outbox = createOutbox('user-a', () => {});
    for (let day = 1; day <= days; day++) {
      const date = `2027-01-0${day}`;
      outbox.put({ kind: 'steps', id: date, body: { date, steps: day } });
    }
    const before = reads(rest);
    const held = rest.hold('ent_load');
    return { rest, held, more: () => reads(rest) - before };
  }

  it('asks once for all that one pass sends', async () => {
    const { rest, held, more } = await opening(5);
    const app = openApp(rest);
    await vi.waitFor(() => expect(sent(rest)).toBe(5));
    await vi.waitFor(() => expect(app.training.pending).toBe(0));
    await act(async () => {});
    // The one of opening, and one for what was sent.
    expect(more()).toBe(2);
    await act(async () => held.release());
  });

  it('does not ask when a reading that began after the last one sent is on its way', async () => {
    const { rest, held, more } = await opening(2);
    const sending = rest.hold('ent_save_steps');
    const app = openApp(rest);
    await vi.waitFor(() => expect(sending.waiting()).toBe(1));
    // The first day is confirmed; the second is on its way and will fail.
    let second!: ReturnType<Rest['hold']>;
    await act(async () => {
      sending.release();
      second = rest.hold('ent_save_steps');
    });
    await vi.waitFor(() => expect(second.waiting()).toBe(1));
    await act(async () => void app.gym.reload());
    rest.fail('ent_save_steps');
    await act(async () => second.release());
    await act(async () => {});
    expect(more()).toBe(2);
    await act(async () => held.release());
  });
});

describe('a change that changes nothing', () => {
  it('answers false and saves nothing', async () => {
    const { app } = await training();
    const before = localStorage.getItem(kept()[0]!);
    let answer: boolean | undefined;
    await app.do((t) => void (answer = t.update(t.open!.id, (w) => w)));
    expect(answer).toBe(false);
    expect(localStorage.getItem(kept()[0]!)).toBe(before);
  });
});

describe('what did not change', () => {
  it('stays the same object, so that rows need not be drawn again', async () => {
    const { app } = await training();
    const before = app.training.open;
    await app.do((t) => t.saveSteps('2027-01-11', 100));
    await vi.waitFor(() => expect(app.training.pending).toBe(0));
    expect(app.training.open).toBe(before);
  });
});

describe('a finish made only here', () => {
  it('holds when the server copy is merged by itself', async () => {
    const { rest, app } = await training();
    await setOnline(rest, false);
    await app.do((t) => t.finish(t.open!.id));
    otherPhone(rest, withSet('server'), String(stored(rest)[0]!.device));
    await setOnline(rest, true);
    await vi.waitFor(() => expect(setsOf(stored(rest)[0])).toEqual(['s1', 'server']));
    expect(stored(rest)[0]!.finished_at).toContain('2027-01-11T10:00');
    expect(app.training.open).toBeNull();
  });
});

describe('refused cardio', () => {
  const entry = {
    id: 'c1',
    activity: 'walk' as const,
    date: '2027-01-11',
    startedAt: '2027-01-11T08:00:00.000Z',
    seconds: 600,
    manual: true,
    deleted: false,
  };

  async function changedOnBoth(deleted: boolean) {
    const { rest, app } = await start();
    await app.do((t) => t.saveCardio(entry));
    await vi.waitFor(() => expect(rest.tables.ent_cardio).toHaveLength(1));
    await setOnline(rest, false);
    await app.do((t) => t.saveCardio({ ...entry, seconds: 900 }));
    rest.tables.ent_cardio = [{ ...rest.tables.ent_cardio[0]!, seconds: 1200, deleted, op: crypto.randomUUID() }];
    await setOnline(rest, true);
    return { rest, app };
  }

  it('is sent again with this phone’s entry', async () => {
    const { rest, app } = await changedOnBoth(false);
    await vi.waitFor(() => expect(rest.tables.ent_cardio[0]!.seconds).toBe(900));
    expect(app.training.conflict).toEqual([]);
  });

  it('is forgotten when it was deleted on both', async () => {
    const { rest, app } = await start();
    await app.do((t) => t.saveCardio(entry));
    await vi.waitFor(() => expect(rest.tables.ent_cardio).toHaveLength(1));
    await setOnline(rest, false);
    await app.do((t) => t.saveCardio({ ...entry, deleted: true }));
    rest.tables.ent_cardio = [{ ...rest.tables.ent_cardio[0]!, deleted: true, op: crypto.randomUUID() }];
    await setOnline(rest, true);
    await vi.waitFor(() => expect(kept('cardio')).toEqual([]));
    expect(app.training.refused).toEqual([]);
    expect(app.training.cardio).toEqual([]);
  });

  it('is kept and said when it was deleted elsewhere', async () => {
    const { rest, app } = await changedOnBoth(true);
    await vi.waitFor(() => expect(app.training.conflict).toHaveLength(1));
    expect(app.training.conflict[0]).toMatchObject({ doc: { kind: 'cardio', refused: 'out_of_date' }, ways: ['discard'] });
    expect(app.training.cardio).toEqual([{ ...entry, seconds: 900 }]);
    expect(rest.tables.ent_cardio[0]!.deleted).toBe(true);
    expect(app.training.refused).toHaveLength(1);
  });
});

describe('sending', () => {
  it('keeps what is refused, with the reason, until it is retried', async () => {
    const { rest, app } = await start();
    rest.fail('ent_save_workout', { code: 'P0001', message: 'not_found' });
    await app.do((t) => void t.start('push'));
    await vi.waitFor(() =>
      expect(app.training.conflict).toMatchObject([
        { doc: { kind: 'workout', refused: 'not_found' }, ways: ['retry', 'discard'] },
      ]),
    );
    // Still the open workout: training goes on.
    expect(app.training.open).not.toBeNull();
    expect(app.training.pending).toBe(0);
    await app.do((t) => t.retry(t.conflict[0]!.doc));
    await vi.waitFor(() => expect(stored(rest)).toHaveLength(1));
    expect(app.training.conflict).toEqual([]);
  });

  it('counts what is pending and since when, and tries again when the app is shown', async () => {
    const { rest, app } = await start();
    rest.network(false);
    await app.do((t) => void t.start('push'));
    const since = Date.now();
    vi.setSystemTime(since + 5000);
    await app.do((t) => t.saveSteps('2027-01-11', 100));
    expect(app.training).toMatchObject({ pending: 2, pendingSince: since });
    rest.network(true);
    await comeBack();
    await vi.waitFor(() => expect(app.training).toMatchObject({ pending: 0, pendingSince: null }));
  });

  it('tries again every minute while something is pending', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    const { rest, app } = await start();
    rest.network(false);
    await app.do((t) => void t.start('push'));
    rest.network(true);
    await act(async () => void (await vi.advanceTimersByTimeAsync(59_000)));
    expect(stored(rest)).toHaveLength(0);
    await act(async () => void (await vi.advanceTimersByTimeAsync(1_000)));
    await vi.waitFor(() => expect(stored(rest)).toHaveLength(1));
  });

  it('sends nothing unless the account is signed in', async () => {
    const rest = account();
    let signedIn = true;
    const app = openApp(rest, { signedIn: async () => signedIn });
    await app.ready();
    signedIn = false;
    await app.do((t) => void t.start('push'));
    expect(rest.names()).not.toContain('ent_save_workout');
    expect(app.training.pending).toBe(1);
  });
});

describe('correcting a finished workout',()=>{
  const finishedAt='2027-01-11T09:10:00Z';
  async function setup(){
    const {rest,app}=await start(account({ent_workouts:[serverWorkout('w',{finished_at:finishedAt})]}));
    const api=createGymApi(rest.client);
    const read=(await api.history())[0]!;
    return {rest,app,api,read};
  }
  it('keeps corrections across an offline restart, retaining the original finish and identity',async()=>{
    const {rest,app,read}=await setup();
    await setOnline(rest,false);
    await app.do(t=>{
      expect(t.correct('w',{...read,workout:{...read.workout,finishedAt:null}},note('x'))).toBe(false);
      expect(t.update('w',note('x'))).toBe(false);
      expect(t.correct('w',read,note('a'))).toBe(true);
      expect(t.correct('w',read,w=>({...w,finishedAt:null,note:'local'}))).toBe(true);
    });
    app.close();
    const second=openApp(rest);
    await second.ready();
    expect(second.training.local[0]).toMatchObject({correction:true,known:[read.op]});
    await setOnline(rest,true);
    await vi.waitFor(()=>expect(kept()).toHaveLength(0));
    expect(stored(rest)).toMatchObject([{id:'w',note:'local',finished_at:finishedAt}]);
    expect(setsOf(stored(rest)[0])).toEqual(['w-s','a']);
    expect(loadProgress('user-a').history?.[0]?.workout.note).toBe('local');
    expect(rest.names().filter(n=>n==='ent_save_workout')).toHaveLength(1);
  });
  it.each([true,false])('resolves a changed op on the same id, keep local = %s',async keep=>{
    const {rest,app,api,read}=await setup();
    otherPhone(rest,row=>({...row,note:'remote'}));
    await app.do(t=>t.correct('w',read,w=>({...w,note:'local'})));
    await vi.waitFor(()=>expect(app.training.conflict[0]?.ways).toEqual(['useLocal','useRemote']));
    const doc=app.training.conflict[0]!.doc;
    const remote=(await api.history())[0]!;
    await app.do(t=>{
      expect(t.keepApart(doc)).toBe(false);
      t.resolve(doc,remote,keep);
    });
    await vi.waitFor(()=>expect(kept()).toHaveLength(0));
    expect(stored(rest)).toMatchObject([{id:'w',note:keep?'local':'remote'}]);
  });
});

it('rechecks an outdated deletion beyond the latest twenty before forgetting it',async()=>{
  const rows=Array.from({length:55},(_,i)=>({id:String(i),activity:'walk',date:'2027-01-11',
    started_at:new Date(1800000000000+i*1000).toISOString(),seconds:80,manual:true,deleted:false,op:'new'}));
  const {rest,app}=await start(account({ent_cardio:rows}));
  await app.do(t=>t.saveCardio({id:'0',activity:'walk',date:'2027-01-11',startedAt:rows[0]!.started_at,
    seconds:80,manual:true,deleted:true},'old'));
  await vi.waitFor(()=>expect(rest.tables.ent_cardio.find(r=>r.id==='0')?.deleted).toBe(true));
  expect(rest.names().filter(n=>n==='ent_cardio_history').length).toBeGreaterThanOrEqual(2);
});

it('merges a corrected offline finish with an open workout continued on another phone', async () => {
  const { rest, app } = await training();
  const id = app.training.open!.id;
  await setOnline(rest, false);
  await change(app, note('offline'));
  await app.do(t => t.finish(id));
  const pending = app.training.local.find(d => d.id === id);
  if (pending?.kind !== 'workout') throw Error('missing local finish');
  const read = { workout: pending.body, op: pending.op, device: deviceId() };
  await app.do(t => {
    expect(t.correct(id, read, w => changeSet(w, 'offline', { reps: 12 }))).toBe(true);
  });
  otherPhone(rest, withSet('other'));
  await setOnline(rest, true);
  await vi.waitFor(() => expect(app.training.conflict[0]?.ways).toContain('merge'));
  const doc = app.training.conflict[0]!.doc;
  const remote = app.gym.open.find(row => row.workout.id === id)!;
  await app.do(t => { expect(t.resolve(doc, remote, 'merge')).toBe(true); });
  await vi.waitFor(() => expect(stored(rest)[0]!.finished_at).not.toBeNull());
  expect(stored(rest)).toHaveLength(1);
  expect(setsOf(stored(rest)[0]).sort()).toEqual(['offline', 'other', 's1']);
  const done = (stored(rest)[0]!.exercises as { done: { id: string; reps: number }[] }[]).flatMap(e => e.done);
  expect(done.find(s => s.id === 'offline')?.reps).toBe(12);
  await vi.waitFor(() => expect(app.training.conflict).toEqual([]));
});
