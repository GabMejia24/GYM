import { expect, it } from 'vitest';
import { milestones, compareWeight, consistency, records, summary, type Best } from './progress';
import type { Workout } from './types';

function set(weight: number | null, reps = 10, unit: Best['unit'] = 'lb', measure: Best['measure'] = 'reps'): Best {
  return { exerciseId: 'x', weight, reps, unit, measure };
}

it.each([
  [set(100), set(45.5, 10, 'kg'), 0],
  [set(100), set(46, 10, 'kg'), 1],
  [set(45.5, 10, 'kg'), set(100), 0],
  [set(100), set(102.5), 1],
  [set(1), set(1.01), 1],
] as const)('compares %o with %o', (before, after, sign) => {
  expect(compareWeight(after, before)).toBe(sign);
});

it('never compares two sets from the same first visit', () => {
  expect(records([], [set(10), set(20)])).toEqual([]);
});
it('keeps the best of each kind across repeated slots', () => {
  expect(records([set(100)], [set(100,11), set(100,12), set(120,10), set(130,1)]))
    .toEqual([{kind:'weight',set:set(130,1)}, {kind:'reps',set:set(100,12)}, {kind:'estimate',set:set(120)}]);
});
it('ignores conversion noise in both weight and estimate', () => {
  expect(records([set(100)], [set(45.5,10,'kg')])).toEqual([]);
  expect(records([set(100)], [set(45.5,11,'kg')]).map(r=>r.kind)).toEqual(['reps','estimate']);
});
it('compares bodyweight and timed work only within the same measure', () => {
  expect(records([set(null)], [set(0,11)]).map(r=>r.kind)).toEqual(['reps']);
  expect(records([set(1)], [set(2,12,'kg','seconds')])).toEqual([]);
  expect(records([set(1,1,'kg','meters')], [set(2,12,'kg','meters')]).map(r=>r.kind)).toEqual(['weight']);
});
function visit(date: string, weekPlan = ['a'], hour = 10): Workout {
  const startedAt = new Date(date+'T'+hour+':00').toISOString();
  return { id:startedAt, sessionId:'a', date, startedAt, weekPlan, sessionName:'A',
    finishedAt:startedAt, discarded:false, note:'', feeling:null, exercises:[] };
}
it('counts repeated appointments, ignores a retrospective plan and crosses New Year', () => {
  const visits = [visit('2026-12-28',['a','a']),visit('2027-01-03',['b'],12)];
  expect(consistency(visits,'2027-01-04').streak).toBe(1);
  expect(consistency(visits.slice(0,1),'2027-01-04').streak).toBe(0);
  expect(summary(visits[1]!).seconds).toBeNull();
});
it('skips neutral weeks but a missing week breaks the streak', () => {
  const visits = [visit('2027-01-04'),visit('2027-01-11',[])];
  expect(consistency(visits,'2027-01-18').streak).toBe(1);
  expect(consistency(visits,'2027-01-25').streak).toBe(0);
});

it('recomputes achievements when a stronger visit is added between two others',()=>{
  const visit = (id:string,weight:number) => ({
    id, date:'2027-01-01', startedAt:'2027-01-01T12:00:00Z',
    measure:'reps' as const, done:[set(weight)],
  });
  const first=visit('a',30), last=visit('c',40);
  expect(milestones([last,first]).map(r=>r.id)).toEqual(['c']);
  expect(milestones([last,visit('b',50),first]).map(r=>r.id)).toEqual(['b']);
});
