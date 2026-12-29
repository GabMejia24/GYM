import { vi } from 'vitest';
import type { GymData } from '@/gym/types';
import { deviceStore } from '@/offline/deviceStore';
import type { Doc } from '@/offline/outbox';
import type { Cardio, Workout } from '@/training/types';

/** Invented data for these tests. */
export function workout(id = 'w1', note = ''): Extract<Doc, { kind: 'workout' }> {
  const body: Workout = {
    id,
    sessionId: null,
    sessionName: 'Test session',
    date: '2027-03-10',
    startedAt: '2027-03-10T10:00:00.000Z',
    finishedAt: null,
    discarded: false,
    weekPlan: [],
    feeling: null,
    note,
    exercises: [],
  };
  return { kind: 'workout', id, body };
}

export function cardio(id = 'c1'): Extract<Doc, { kind: 'cardio' }> {
  const body: Cardio = {
    id,
    activity: 'walk',
    date: '2027-03-10',
    startedAt: '2027-03-10T10:00:00.000Z',
    seconds: 600,
    manual: false,
    deleted: false,
  };
  return { kind: 'cardio', id, body };
}

export function steps(count: number, date = '2027-03-10'): Extract<Doc, { kind: 'steps' }> {
  return { kind: 'steps', id: date, body: { date, steps: count } };
}

export const gymData = (): GymData => ({
  settings: {
    unit: 'kg',
    restSeconds: 90,
    bars: { kg: 20, lb: 45 },
    plates: { kg: [20, 10, 5], lb: [45, 25, 10] },
  },
  exercises: [
    {
      id: 'e1',
      name: 'Test press',
      muscle: 'chest',
      equipment: 'machine',
      measure: 'reps',
      perSide: false,
      isBasic: false,
      note: '',
      custom: true,
      archived: false,
    },
  ],
  sessions: [
    {
      id: 's1',
      revision: 1,
      name: 'Test session',
      optional: false,
      items: [{ id: 'i1', exerciseId: 'e1', sets: 3, repsMin: 8, repsMax: 10, restSeconds: null }],
    },
  ],
  week: { 1: 's1' },
  open: [
    {
      device: 'd1',
      op: 'op1',
      workout: {
        ...workout('w-open').body,
        exercises: [
          {
            id: 'we1',
            exerciseId: 'e1',
            measure: 'reps',
            perSide: false,
            sets: 3,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 90,
            skipped: false,
            checkedAt: null,
            note: '',
            done: [{ id: 'set1', weight: null, unit: 'kg', reps: 8, rir: null, doneAt: '2027-03-10T10:05:00.000Z' }],
          },
        ],
      },
    },
  ],
  lastTimes: [{ exerciseId: 'e1', date: '2027-03-03', measure: 'reps', sets: 3, done: [{ weight: 40, unit: 'kg', reps: 10 }] }],
  recent: [{ id: 'w-done', sessionId: 's1', date: '2027-03-03' }],
  cardio: [{ op: 'op2', entry: cardio().body }],
  steps: [{ date: '2027-03-10', steps: 4000, version: 5 }],
});

export function refuseToSave() {
  return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
}

/** Also what a test left only in memory. */
export function emptyDevice() {
  localStorage.clear();
  deviceStore.keys('').forEach(deviceStore.remove);
}
