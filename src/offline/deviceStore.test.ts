import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deviceId, deviceStore } from '@/offline/deviceStore';
import { emptyDevice, refuseToSave } from '@/offline/testData';

beforeEach(() => {
  vi.restoreAllMocks();
  emptyDevice();
});

describe('device store', () => {
  it('keeps a value in memory and says so when the device refuses to save', () => {
    refuseToSave();
    expect(deviceStore.set('entreno:a', '1')).toBe(false);
    expect(deviceStore.get('entreno:a')).toBe('1');
    expect(deviceStore.keys('entreno:')).toEqual(['entreno:a']);
    deviceStore.remove('entreno:a');
    expect(deviceStore.get('entreno:a')).toBeNull();
  });

  it('reads a damaged value as nothing', () => {
    localStorage.setItem('entreno:a', '{"cut');
    expect(deviceStore.read('entreno:a')).toBeNull();
  });

  it('gives this phone one id and keeps it', () => {
    const id = deviceId();
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(deviceId()).toBe(id);
    expect(localStorage.getItem('entreno:device')).toBe(id);
  });

  it('keeps the same id while the page is open even if it cannot be saved', () => {
    refuseToSave();
    expect(deviceId()).toBe(deviceId());
  });
});
