import type { GymApi } from '@/gym/api';
import type { GymData, Week } from '@/gym/types';

/** What a saved change does to the data on screen, so it shows before the data is read again. */
export type Patch = (data: GymData) => GymData;

function upsert<T extends { id: string }>(list: T[], id: string, make: (found?: T) => T): T[] {
  return list.some((item) => item.id === id)
    ? list.map((item) => (item.id === id ? make(item) : item))
    : [...list, make()];
}

/** Puts the session in, unless a newer revision of it has been read by now. */
const putSession = (data: GymData, session: GymData['sessions'][number]): GymData => ({
  ...data,
  sessions: upsert(data.sessions, session.id, (found) =>
    found && found.revision > session.revision ? found : session,
  ),
});

/** The same calls, noting in `done` the patch of each one that succeeded. */
export function withPatches(api: GymApi, done: Patch[]): GymApi {
  return {
    ...api,
    // A read made as part of a change, such as to learn whether an earlier one arrived.
    async load() {
      const read = await api.load();
      done.push((data) => read.sessions.reduce(putSession, data));
      return read;
    },
    // Documents are not part of the routine: nothing to show ahead of the next reading.
    send: (doc) => api.send(doc),
    async saveSettings(settings) {
      await api.saveSettings(settings);
      // Not the bar and discs, which may not be saved yet.
      const { unit, restSeconds } = settings;
      done.push((data) => ({ ...data, settings: { ...data.settings, unit, restSeconds } }));
    },
    async savePlates(unit, bar, plates) {
      await api.savePlates(unit, bar, plates);
      done.push((data) => {
        const { bars, plates: all } = data.settings;
        const settings = { ...data.settings, bars: { ...bars, [unit]: bar }, plates: { ...all, [unit]: plates } };
        return { ...data, settings };
      });
    },
    async saveExercise(exercise) {
      await api.saveExercise(exercise);
      done.push((data) => ({
        ...data,
        exercises: upsert(data.exercises, exercise.id, (found) => ({
          custom: true,
          archived: false,
          ...found,
          ...exercise,
          name: exercise.name.trim(),
        })),
      }));
    },
    async archiveExercise(id, archived) {
      await api.archiveExercise(id, archived);
      done.push((data) => ({
        ...data,
        exercises: data.exercises.map((e) => (e.id === id ? { ...e, archived } : e)),
      }));
    },
    async saveSession(session) {
      const revision = await api.saveSession(session);
      done.push((data) => putSession(data, { ...session, revision, name: session.name.trim() }));
      return revision;
    },
    async archiveSession(id) {
      await api.archiveSession(id);
      done.push((data) => ({
        ...data,
        sessions: data.sessions.filter((s) => s.id !== id),
        week: Object.fromEntries(Object.entries(data.week).filter(([, session]) => session !== id)) as Week,
      }));
    },
    async setDay(weekday, sessionId) {
      await api.setDay(weekday, sessionId);
      done.push((data) => {
        const week: Record<number, string | undefined> = { ...data.week };
        if (sessionId) week[weekday] = sessionId;
        else delete week[weekday];
        return { ...data, week: week as Week };
      });
    },
  };
}
