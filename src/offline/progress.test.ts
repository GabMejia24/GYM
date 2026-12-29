import { expect, it } from 'vitest';
import { clearAccount, loadProgress, saveProgress } from './dataCache';
import { createGymApi } from '@/gym/api';
import { createFakeRest } from '@/test/fakeRest';

it('keeps progress per account, clears it on exit and ignores damage',()=>{
  saveProgress('a',{history:[]});
  saveProgress('a',{visits:[]});
  expect(loadProgress('a')).toEqual({history:[],visits:[]});
  expect(loadProgress('b')).toEqual({});
  clearAccount('a');
  expect(loadProgress('a')).toEqual({});
  localStorage.setItem('entreno:progress:a','{"visits":[{}]}');
  expect(loadProgress('a')).toEqual({});
});

it('keeps the original cursor and maps history reads',async()=>{
  const server=createFakeRest();
  const api=createGymApi(server.client);
  const startedAt='2026-02-01T12:00:00.123456Z';
  expect(await api.history({id:'a',startedAt})).toEqual([]);
  expect(server.calls[0]?.args).toMatchObject({p_before:startedAt,p_before_id:'a'});
  expect(await api.exerciseHistory('x')).toEqual([]);
  expect(await api.consistency()).toEqual([]);
  expect(await api.cardioHistory()).toEqual([]);
  expect(await api.stepsHistory()).toEqual([]);
});
