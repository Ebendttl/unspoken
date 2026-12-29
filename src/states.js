/**
 * Turns raw SmartSpectra signals into a few coarse states an AI assistant can
 * act on: away, on a call, strain, fatigue, focus.
 *
 * Everything is relative to the person's own baseline, learned during the
 * first minute and a half of clear camera time and then updated slowly while
 * they're settled. Raw vitals never leave this module's caller; `snapshot()`
 * only returns labels.
 *
 * When the camera isn't delivering usable frames, the state is reported as
 * unknown rather than guessed: a stalled camera produces no blinks and no
 * pulse, which would otherwise read as "settled and focused".
 */

const SECOND = 1000;
const MINUTE = 60 * SECOND;

export const BASELINE_MS = 90 * SECOND;
export const MIN_FPS = 10; // below this SmartSpectra's readings aren't worth trusting
const SIGNAL_STALE_MS = 3 * SECOND;
const AWAY_AFTER_MS = 8 * SECOND;
// Tuned on a recorded session: talking 45% of the time while working alone was common,
// so "on a call" needs talking for most of a longer window.
export const TALK_WINDOW_MS = 20 * SECOND;
const TALK_SHARE = 0.5;
const PULSE_WINDOW_MS = 20 * SECOND;
const PULSE_RANGE = [45, 150]; // readings outside this are camera noise, not a heart rate
const BLINK_WINDOW_MS = 2 * MINUTE;
// In the recorded session blinking went from 6.5 a minute (calm) to 24 (under pressure),
// the clearest signal the camera gave. Blinking rises with both stress and fatigue: a
// surge reads as strain, and a surge that lasts reads as tiredness.
const BLINK_SURGE_MIN = 20;
export const TIRED_AFTER_MS = 10 * MINUTE;
const BLINK_USUAL_MIN = 2; // nobody blinks less than this, so a lower count means blinks aren't being seen
const LATE_READINGS = 10; // how many it takes to call a usual, for a signal that turns up after learning
const BASELINE_DRIFT = 0.02; // how fast the baseline follows a settled person

const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

const within = (samples, now, windowMs) => samples.filter((s) => now - s.t <= windowMs);

export class StateEngine {
  /** `baselineMs` is how much clear camera time to learn from. The browser version uses less. */
  constructor(now = Date.now(), { baselineMs = BASELINE_MS } = {}) {
    this.baselineMs = baselineMs;
    this.startedAt = now;
    this.pulses = [];
    this.stress = [];
    this.blinks = [];
    this.talking = [];
    this.surgeSince = null; // when the current blink surge started
    this.goodSeconds = []; // one entry per second with a face in view and at least MIN_FPS
    this.goodMs = 0; // clear camera time so far, which is what the baseline is learned from
    this.lastGoodAt = null;
    this.fps = null;
    this.facePresent = true;
    this.reading = true;
    this.lastFaceAt = now;
    this.baseline = { pulse: null, stress: null, blinkRate: null };
    this.override = {};
  }

  pulse(value, t = Date.now()) {
    if (value >= PULSE_RANGE[0] && value <= PULSE_RANGE[1]) this.pulses.push({ t, value });
  }

  /** Baevsky stress index from the SDK's HRV output. */
  hrv(baevsky, t = Date.now()) {
    if (baevsky > 0) this.stress.push({ t, value: baevsky });
  }

  blink(t = Date.now()) {
    this.blinks.push({ t });
  }

  talk(detected, t = Date.now()) {
    this.talking.push({ t, value: detected });
  }

  /** Frames the SDK processed in the last second. Expected about once a second. */
  frames(fps, t = Date.now()) {
    this.fps = fps;
    if (fps < MIN_FPS || !this.reading) return;
    this.lastGoodAt = t;
    // An empty chair has no pulse and never blinks, so there's nothing to learn from one.
    if (!this.facePresent) return;
    this.goodSeconds.push({ t });
    this.goodMs += SECOND;
  }

  /** SmartSpectra reports face presence when it changes, so this is a status, not a heartbeat. */
  face(present, t = Date.now()) {
    if (present || this.facePresent) this.lastFaceAt = t;
    this.facePresent = present;
  }

  /** False while pictures arrive but nothing is being read from them, such as after Presage stops. */
  setReading(reading) {
    this.reading = reading;
  }

  /** Demo controls: force a state, e.g. { onCall: true }. Reported as an override. */
  setOverride(override) {
    this.override = override || {};
  }

  prune(now) {
    const keep = (list, ms) => list.filter((s) => now - s.t <= ms);
    this.pulses = keep(this.pulses, BASELINE_MS);
    this.stress = keep(this.stress, BASELINE_MS);
    this.blinks = keep(this.blinks, Math.max(BASELINE_MS, BLINK_WINDOW_MS));
    this.goodSeconds = keep(this.goodSeconds, BLINK_WINDOW_MS);
    this.talking = keep(this.talking, TALK_WINDOW_MS);
  }

  /** Recompute and return the current state. Call about once a second. */
  snapshot(now = Date.now()) {
    this.prune(now);
    const overridden = Object.keys(this.override).length > 0;
    const lost = !overridden && (this.lastGoodAt == null || now - this.lastGoodAt > SIGNAL_STALE_MS);
    const learning = this.goodMs < this.baselineMs;

    // One or two readings can jump by 40 bpm on a webcam; trust the pulse only with three or more.
    const recentPulses = within(this.pulses, now, PULSE_WINDOW_MS).map((s) => s.value);
    const pulseNow = recentPulses.length >= 3 ? median(recentPulses) : null;
    const stressNow = median(within(this.stress, now, PULSE_WINDOW_MS).map((s) => s.value));
    // Blinks per minute of clear camera time, so seconds without frames don't count as "no blinks".
    const goodMinutes = this.goodSeconds.length / 60;
    const blinkRate = !lost && goodMinutes > 0.25 ? within(this.blinks, now, BLINK_WINDOW_MS).length / goodMinutes : null;

    if (learning && !lost) {
      this.baseline.pulse = median(this.pulses.map((s) => s.value));
      this.baseline.stress = median(this.stress.map((s) => s.value));
      if (blinkRate != null) this.baseline.blinkRate = blinkRate;
    } else if (!lost) {
      // In poor light a signal can turn up late. Its usual is then learned from its own first readings.
      if (this.baseline.pulse == null && this.pulses.length >= LATE_READINGS) this.baseline.pulse = median(this.pulses.map((s) => s.value));
      if (this.baseline.stress == null && this.stress.length >= LATE_READINGS) this.baseline.stress = median(this.stress.map((s) => s.value));
      if (!(this.baseline.blinkRate >= BLINK_USUAL_MIN) && blinkRate != null) this.baseline.blinkRate = blinkRate;
    }

    const local = {
      pulse: lost ? null : pulseNow,
      baselinePulse: this.baseline.pulse,
      blinkRate,
      baselineBlinkRate: this.baseline.blinkRate,
      fps: this.fps,
      reading: this.reading,
    };
    const result = (state) => ({
      state,
      overridden,
      surgeSince: this.surgeSince,
      learningProgress: Math.min(1, this.goodMs / this.baselineMs),
      lastReadingAt: this.lastGoodAt,
      // Local-only readout for the app's own screen. Never shared with assistants.
      local,
    });

    if (lost) {
      return result({ signal: 'lost', away: null, present: null, onCall: null, strain: null, fatigue: null, focused: false, learning });
    }

    const away = !this.facePresent && now - this.lastFaceAt >= AWAY_AFTER_MS;

    const talk = this.talking;
    const onCall = !away && talk.length >= 5 && talk.filter((s) => s.value).length / talk.length >= TALK_SHARE;

    // A blink surge: at least twice the usual rate (or 10 more a minute) and over 20 a minute.
    const blinkKnown = blinkRate != null && this.baseline.blinkRate >= BLINK_USUAL_MIN;
    const surge =
      blinkKnown && blinkRate >= BLINK_SURGE_MIN && blinkRate >= Math.max(this.baseline.blinkRate * 2, this.baseline.blinkRate + 10);
    if (!surge) this.surgeSince = null;
    else if (this.surgeSince == null) this.surgeSince = now;
    const lasting = surge && now - this.surgeSince >= TIRED_AFTER_MS;

    // Strain comes from the pulse (or HRV) against the usual, and from a fresh blink surge.
    // It's unknown (null) only when none of those can be read.
    let strain = 'low';
    if (!learning && !away) {
      const pulseDelta = pulseNow != null && this.baseline.pulse != null ? pulseNow - this.baseline.pulse : null;
      const stressRatio = stressNow != null && this.baseline.stress ? stressNow / this.baseline.stress : null;
      if (pulseDelta != null && pulseDelta >= 18) strain = 'high';
      else if ((pulseDelta != null && pulseDelta >= 8) || (stressRatio != null && stressRatio >= 1.5) || (surge && !lasting)) strain = 'elevated';
      else if (pulseDelta == null && stressRatio == null && !blinkKnown) strain = null;
    }

    let fatigue = 'low';
    if (!learning && !away) {
      if (!blinkKnown) fatigue = null;
      else if (lasting) fatigue = 'elevated';
    }

    // Let the baseline follow a settled person, so a long session doesn't drift into "strained".
    if (!learning && !away && strain === 'low' && pulseNow != null && this.baseline.pulse != null) {
      this.baseline.pulse += (pulseNow - this.baseline.pulse) * BASELINE_DRIFT;
    }

    const state = { signal: 'good', away, onCall, strain, fatigue, learning, ...this.override };
    state.present = !state.away;
    state.focused = state.present && !state.onCall && state.strain === 'low' && state.fatigue === 'low';
    return result(state);
  }
}

/** One-line, label-only summary for an AI assistant. */
export function describe(state) {
  if (state.signal === 'lost') return 'Unspoken can\'t get a clear reading right now, so the user\'s state is unknown.';
  if (state.learning) return 'Unspoken is still learning this person\'s baseline; treat their state as unknown.';
  if (state.away) return 'The user has stepped away from their screen.';
  const parts = [];
  if (state.onCall) parts.push('is on a call');
  if (state.strain === 'elevated' || state.strain === 'high') parts.push(`shows ${state.strain} strain compared with their usual`);
  if (state.fatigue === 'elevated') parts.push('looks tired');
  if (parts.length) return `The user ${parts.join(', and ')}.`;
  const unknown = [state.strain == null && 'strain', state.fatigue == null && 'tiredness'].filter(Boolean);
  if (unknown.length) return `The user is at their screen; Unspoken can't read their ${unknown.join(' or ')} right now.`;
  return 'The user looks settled and focused.';
}

/** What an assistant could do about it. Suggestions, not instructions about the person. */
export function guidance(state) {
  if (state.signal === 'lost' || state.learning) return 'Work as normal.';
  const tips = [];
  if (state.away) tips.push('Keep working on anything that doesn\'t need them, and have a short summary ready for when they return.');
  if (state.onCall) tips.push('Hold questions until they\'re off the call; keep going on work that doesn\'t need their input.');
  if (state.strain === 'high') tips.push('Lead with the answer in a sentence or two, skip the extras, and offer to slow down. Ask how they\'re doing rather than assuming.');
  else if (state.strain === 'elevated') tips.push('Be brief and concrete, and check whether your approach is helping.');
  if (state.fatigue === 'elevated') tips.push('If there\'s a natural stopping point, suggest one and offer a handoff note for later.');
  if (!tips.length) tips.push('Work as normal.');
  return tips.join(' ');
}

/** The row of words under the headline, for the app's own window. Empty when nothing is known. */
export function words(state) {
  if (!state || state.learning || state.signal === 'lost') return [];
  if (state.away) return [{ text: 'away', tone: 'dusk' }];
  const strain = { low: { text: 'steady', tone: 'sage' }, elevated: { text: 'strained', tone: 'lamp' }, high: { text: 'very strained', tone: 'ember' } };
  const tired = { low: { text: 'rested' }, elevated: { text: 'tired', tone: 'dusk' } };
  return [
    { text: 'present', tone: 'sage' },
    state.onCall ? { text: 'on a call', tone: 'lamp' } : { text: 'free' },
    strain[state.strain] || { text: 'strain unclear' },
    tired[state.fatigue] || { text: 'rest unclear' },
  ];
}
