/** The sound and vibration at the end of a rest. */

let audio: AudioContext | undefined;

/** Creating the context takes long, so it is done apart from any tap. */
export function prepareSound() {
  if (audio || typeof AudioContext === 'undefined') return;
  try {
    // Where the browser has it, this keeps the user's music playing under the alarm.
    const { audioSession } = navigator as { audioSession?: { type: string } };
    if (audioSession) audioSession.type = 'ambient';
    audio = new AudioContext();
  } catch {
    // Without sound the rest still shows.
  }
}

/** Wakes the context if the browser has put it to sleep. */
export function resumeSound() {
  if (audio && audio.state !== 'running') void audio.resume().catch(() => {});
}

/** A browser only lets a page sound after a tap: call this from one. It costs that tap next to nothing. */
export function unlockSound() {
  if (audio) resumeSound();
  else setTimeout(prepareSound);
}

/**
 * Two short, soft notes. A sleeping context that does not wake by `until` (ms) gets none: queued, they would
 * sound at whatever tap wakes it.
 */
export function soundAlarm(until: number) {
  navigator.vibrate?.([200, 100, 200]);
  const context = audio;
  if (!context) return;
  if (context.state === 'running') return play(context);
  void context
    .resume()
    .then(() => {
      if (context.state === 'running' && Date.now() <= until) play(context);
    })
    .catch(() => {});
}

function play(context: AudioContext) {
  try {
    for (const [note, after] of [
      [660, 0],
      [880, 0.2],
    ] as const) {
      const start = context.currentTime + after;
      const tone = context.createOscillator();
      const volume = context.createGain();
      tone.type = 'sine';
      tone.frequency.value = note;
      volume.gain.setValueAtTime(0.0001, start);
      volume.gain.linearRampToValueAtTime(0.25, start + 0.02);
      volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.35);
      tone.connect(volume).connect(context.destination);
      tone.start(start);
      tone.stop(start + 0.4);
    }
  } catch {
    // As above.
  }
}
