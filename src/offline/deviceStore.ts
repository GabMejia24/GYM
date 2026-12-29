/**
 * localStorage for what has to survive without a connection. It never throws: a value the
 * device refuses to save stays in memory, and `set` says so.
 */
const memory = new Map<string, string | null>();

const PROBE_KEY = 'entreno:probe';

export const deviceStore = {
  get(key: string): string | null {
    if (memory.has(key)) return memory.get(key) ?? null;
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  /** False when it was only kept in memory, so closing the app would lose it. */
  set(key: string, value: string): boolean {
    try {
      localStorage.setItem(key, value);
      memory.delete(key);
      return true;
    } catch {
      memory.set(key, value);
      return false;
    }
  },
  /** Whether what `get` gives for this key would be lost with the page. */
  inMemory: (key: string) => typeof memory.get(key) === 'string',
  /** Whether the device itself holds something under this key, maybe older than what is in memory. */
  onDisk(key: string): boolean {
    try {
      return localStorage.getItem(key) !== null;
    } catch {
      return false;
    }
  },
  /** What the device itself holds, whatever memory has since; null when there is none or it is damaged. */
  readDisk(key: string): unknown {
    try {
      return JSON.parse(localStorage.getItem(key) ?? 'null');
    } catch {
      return null;
    }
  },
  /** Only for a key held in memory too, which keeps its value. Removing works on a full device. */
  removeFromDisk(key: string) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Then it stays as it was.
    }
  },
  /**
   * Notes what the device and memory hold under a key, and answers how to put exactly that back after
   * it was removed. What the device no longer takes back is kept in memory.
   */
  snapshot(key: string): () => void {
    const held = memory.get(key);
    let disk: string | null = null;
    try {
      disk = localStorage.getItem(key);
    } catch {
      // Then only memory has anything to put back.
    }
    return () => {
      let written = disk === null;
      if (disk !== null) {
        try {
          // Not written over itself: a full device would refuse even that.
          if (localStorage.getItem(key) !== disk) localStorage.setItem(key, disk);
          written = true;
        } catch {
          // Stays in memory, below.
        }
      }
      if (held !== undefined) memory.set(key, held);
      else if (written) memory.delete(key);
      else memory.set(key, disk!);
    };
  },
  /** Whether the device takes writes at all. A full one may still take a small one. */
  canWrite(): boolean {
    try {
      localStorage.setItem(PROBE_KEY, '1');
      localStorage.removeItem(PROBE_KEY);
      return true;
    } catch {
      return false;
    }
  },
  remove(key: string) {
    try {
      localStorage.removeItem(key);
      memory.delete(key);
    } catch {
      memory.set(key, null);
    }
  },
  keys(prefix: string): string[] {
    const found = new Set<string>();
    try {
      for (let i = 0; i < localStorage.length; i++) found.add(localStorage.key(i)!);
    } catch {
      // Only what is in memory can be listed.
    }
    for (const [key, value] of memory) if (value === null) found.delete(key);
    else found.add(key);
    return [...found].filter((key) => key.startsWith(prefix));
  },
  /** A stored object, or null when there is none or it is damaged. */
  read(key: string): unknown {
    try {
      return JSON.parse(deviceStore.get(key) ?? 'null');
    } catch {
      return null;
    }
  },
};

const DEVICE_KEY = 'entreno:device';

/** Tells this phone from the others; an open workout belongs to one. */
export function deviceId(): string {
  const found = deviceStore.get(DEVICE_KEY);
  if (found) return found;
  const id = crypto.randomUUID();
  deviceStore.set(DEVICE_KEY, id);
  return id;
}
