import { describe, expect, it } from 'vitest';
import type { GymApi } from '@/gym/api';
import { type Patch, withPatches } from '@/gym/patch';
import type { GymData, Session } from '@/gym/types';

const session = (revision: number, name = `v${revision}`): Session => ({ id: 's', revision, name, optional: false, items: [] });
const data = (...sessions: Session[]): GymData => ({
  settings: { unit: 'lb', restSeconds: 90, bars: { lb: 45, kg: 20 }, plates: { lb: [], kg: [] } },
  open: [],
  lastTimes: [],
  recent: [],
  cardio: [],
  steps: [],
  exercises: [],
  sessions,
  week: {},
});
const apply = (done: Patch[], to: GymData) => done.reduce((out, patch) => patch(out), to).sessions;

describe('the patch of a saved session', () => {
  async function patched(answer: number) {
    const done: Patch[] = [];
    const api = withPatches({ saveSession: async () => answer } as unknown as GymApi, done);
    await api.saveSession(session(answer - 1, 'mine'));
    return done;
  }

  it('never replaces a newer revision already read', async () => {
    expect(apply(await patched(6), data(session(7)))).toEqual([session(7)]);
  });

  it.each([5, 6])('replaces revision %i with its answer of 6', async (revision) => {
    expect(apply(await patched(6), data(session(revision)))).toEqual([session(6, 'mine')]);
  });

  it('shows a read made while saving, by the same rule', async () => {
    const done: Patch[] = [];
    const api = withPatches({ load: async () => data(session(6)) } as unknown as GymApi, done);
    await api.load();
    expect(apply(done, data(session(5)))).toEqual([session(6)]);
    expect(apply(done, data(session(7)))).toEqual([session(7)]);
  });
});
