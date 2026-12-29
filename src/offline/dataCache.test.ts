import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAccount, loadData, saveData } from '@/offline/dataCache';
import { createOutbox } from '@/offline/outbox';
import { emptyDevice, gymData, refuseToSave, workout } from '@/offline/testData';

beforeEach(() => {
  vi.restoreAllMocks();
  emptyDevice();
});

describe('copy of the last reading', () => {
  it('gives back what was saved, with when, only to its account', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1234);
    saveData('user-a', gymData());
    expect(loadData('user-a')).toEqual({ data: gymData(), savedAt: 1234 });
    expect(loadData('user-b')).toBeNull();
    expect(Object.keys(localStorage)).toEqual(['entreno:data:user-a']);
  });

  it.each([
    ['cut text', '{"version":3,'],
    ['not an object', '7'],
    ['another format', JSON.stringify({ version: 1, savedAt: 1, data: gymData() })],
    ['no time', JSON.stringify({ version: 3, data: gymData() })],
    ['no settings', JSON.stringify({ version: 3, savedAt: 1, data: { ...gymData(), settings: null } })],
    ['no exercises', JSON.stringify({ version: 3, savedAt: 1, data: { ...gymData(), exercises: undefined } })],
    ['a broken session', JSON.stringify({ version: 3, savedAt: 1, data: { ...gymData(), sessions: [{ id: 's1' }] } })],
    ['no week', JSON.stringify({ version: 3, savedAt: 1, data: { ...gymData(), week: null } })],
  ])('ignores a damaged copy: %s', (_, stored) => {
    localStorage.setItem('entreno:data:user-a', stored);
    expect(loadData('user-a')).toBeNull();
    expect(localStorage.getItem('entreno:data:user-a')).toBe(stored);
  });

  type Data = ReturnType<typeof gymData>;
  const open = (data: Data) => data.open[0]!;

  it.each<[string, (data: any) => void]>([
    ['no bars', (data) => delete data.settings.bars],
    ['a bar that is no number', (data) => (data.settings.bars.kg = '20')],
    ['discs that are no list', (data) => (data.settings.plates.lb = null)],
    ['no open workouts', (data) => delete data.open],
    ['an open workout with no op', (data: Data) => delete (open(data) as Partial<ReturnType<typeof open>>).op],
    ['an open workout with no exercises', (data) => delete data.open[0].workout.exercises],
    ['a set with no reps', (data) => delete data.open[0].workout.exercises[0].done[0].reps],
    ['no last times', (data) => delete data.lastTimes],
    ['a last time with no measure', (data) => delete data.lastTimes[0].measure],
    ['a last time with no sets done', (data) => delete data.lastTimes[0].done],
    ['no finished workouts', (data) => delete data.recent],
    ['a finished workout with no date', (data) => delete data.recent[0].date],
    ['cardio with no op', (data) => delete data.cardio[0].op],
    ['cardio with no seconds', (data) => delete data.cardio[0].entry.seconds],
    ['steps with no version', (data) => delete data.steps[0].version],
  ])('ignores a copy with %s', (_, damage) => {
    const data = gymData();
    damage(data);
    saveData('user-a', data);
    expect(loadData('user-a')).toBeNull();
  });

  it('keeps a copy written before exercises could be checked off', () => {
    const data = gymData();
    delete (data.open[0]!.workout.exercises[0] as Partial<{ checkedAt: unknown }>).checkedAt;
    saveData('user-a', data);
    expect(loadData('user-a')?.data).toEqual(data);
  });

  it('keeps working in memory when the device refuses to save', () => {
    refuseToSave();
    saveData('user-a', gymData());
    expect(loadData('user-a')?.data).toEqual(gymData());
  });

  it('clears the copy of one account and never what is to be sent', () => {
    saveData('user-a', gymData());
    saveData('user-b', gymData());
    createOutbox('user-a', () => {}).put(workout());
    clearAccount('user-a');
    expect(loadData('user-a')).toBeNull();
    expect(loadData('user-b')).not.toBeNull();
    expect(createOutbox('user-a', () => {}).list()).toHaveLength(1);
  });
});
