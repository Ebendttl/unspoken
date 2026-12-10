/**
 * Turns raw SmartSpectra signals into a few coarse states an AI assistant can
 * act on: away, on a call, strain, fatigue, focus.
 *
 * Everything is relative to the person's own baseline, learned during the
 * first minute and a half and then updated slowly while they're settled.
 * Raw vitals never leave this module's caller; `snapshot()` only returns labels.
 */

const SECOND = 1000;
const MINUTE = 60 * SECOND;

export const BASELINE_MS = 90 * SECOND;
const AWAY_AFTER_MS = 8 * SECOND;
const TALK_WINDOW_MS = 15 * SECOND;
const TALK_SHARE = 0.35;
const PULSE_WINDOW_MS = 20 * SECOND;
const EXPRESSION_WINDOW_MS = 30 * SECOND;
const BLINK_WINDOW_MS = 2 * MINUTE;
const BASELINE_DRIFT = 0.02; // how fast the baseline follows a settled person

// presage.smartspectra.ExpressionType
const NEGATIVE_EXPRESSIONS = new Set([1, 2, 3, 4, 7]); // angry, contempt, disgust, fear, sad

const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

const within = (samples, now, windowMs) => samples.filter((s) => now - s.t <= windowMs);

export class StateEngine {
  constructor(now = Date.now()) {
    this.startedAt = now;
    this.pulses = [];
    this.stress = [];
    this.blinks = [];
    this.talking = [];
    this.expressions = [];
    this.facePresent = true;
    this.lastFaceAt = now;
    this.baseline = { pulse: null, stress: null, blinkRate: null };
    this.override = {};
  }

  pulse(value, t = Date.now()) {
    this.pulses.push({ t, value });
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

  expression(type, confidence, t = Date.now()) {
    this.expressions.push({ t, type, confidence });
  }

  /** SmartSpectra reports face presence when it changes, so this is a status, not a heartbeat. */
  face(present, t = Date.now()) {
    if (present || this.facePresent) this.lastFaceAt = t;
    this.facePresent = present;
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
    this.talking = keep(this.talking, TALK_WINDOW_MS);
    this.expressions = keep(this.expressions, EXPRESSION_WINDOW_MS);
  }

  /** Recompute and return the current state. Call about once a second. */
  snapshot(now = Date.now()) {
    this.prune(now);
    const learning = now - this.startedAt < BASELINE_MS;

    const pulseNow = median(within(this.pulses, now, PULSE_WINDOW_MS).map((s) => s.value));
    const stressNow = median(within(this.stress, now, PULSE_WINDOW_MS).map((s) => s.value));
    const blinkMinutes = Math.min(BLINK_WINDOW_MS, now - this.startedAt) / MINUTE;
    const blinkRate = blinkMinutes > 0.25 ? within(this.blinks, now, BLINK_WINDOW_MS).length / blinkMinutes : null;

    if (learning) {
      this.baseline.pulse = median(this.pulses.map((s) => s.value));
      this.baseline.stress = median(this.stress.map((s) => s.value));
      this.baseline.blinkRate = blinkRate;
    }

    const away = !this.facePresent && now - this.lastFaceAt >= AWAY_AFTER_MS;

    const talk = this.talking;
    const onCall = !away && talk.length >= 5 && talk.filter((s) => s.value).length / talk.length >= TALK_SHARE;

    const negative = this.expressions.filter((e) => NEGATIVE_EXPRESSIONS.has(e.type) && e.confidence >= 0.5);
    const frowning = this.expressions.length >= 5 && negative.length / this.expressions.length >= 0.3;

    const pulseDelta = pulseNow != null && this.baseline.pulse != null ? pulseNow - this.baseline.pulse : 0;
    const stressRatio = stressNow != null && this.baseline.stress ? stressNow / this.baseline.stress : 1;
    let strain = 'low';
    if (!learning && !away) {
      if (pulseDelta >= 18 || (pulseDelta >= 12 && frowning)) strain = 'high';
      else if (pulseDelta >= 8 || stressRatio >= 1.5 || frowning) strain = 'elevated';
    }

    let fatigue = 'low';
    if (!learning && !away && blinkRate != null && this.baseline.blinkRate != null) {
      const threshold = Math.max(this.baseline.blinkRate * 1.5, this.baseline.blinkRate + 8);
      if (blinkRate >= 20 && blinkRate >= threshold) fatigue = 'elevated';
    }

    // Let the baseline follow a settled person, so a long session doesn't drift into "strained".
    if (!learning && !away && strain === 'low' && pulseNow != null) {
      this.baseline.pulse += (pulseNow - this.baseline.pulse) * BASELINE_DRIFT;
    }

    const state = { away, onCall, strain, fatigue, learning, ...this.override };
    state.present = !state.away;
    state.focused = state.present && !state.onCall && state.strain === 'low' && state.fatigue === 'low';

    return {
      state,
      overridden: Object.keys(this.override).length > 0,
      learningProgress: Math.min(1, (now - this.startedAt) / BASELINE_MS),
      // Local-only readout for the app's own screen. Never shared with assistants.
      local: { pulse: pulseNow, baselinePulse: this.baseline.pulse, blinkRate, baselineBlinkRate: this.baseline.blinkRate },
    };
  }
}

/** One-line, label-only summary for an AI assistant. */
export function describe(state) {
  if (state.learning) return 'Unspoken is still learning this person\'s baseline; treat their state as unknown.';
  if (state.away) return 'The user has stepped away from their screen.';
  const parts = [];
  if (state.onCall) parts.push('is on a call');
  if (state.strain !== 'low') parts.push(`shows ${state.strain} strain compared with their usual`);
  if (state.fatigue !== 'low') parts.push('looks tired (blinking more than usual)');
  if (!parts.length) return 'The user looks settled and focused.';
  return `The user ${parts.join(', and ')}.`;
}

/** What an assistant could do about it. Suggestions, not instructions about the person. */
export function guidance(state) {
  if (state.learning) return 'Work as normal.';
  const tips = [];
  if (state.away) tips.push('Keep working on anything that doesn\'t need them, and have a short summary ready for when they return.');
  if (state.onCall) tips.push('Hold questions until they\'re off the call; keep going on work that doesn\'t need their input.');
  if (state.strain === 'high') tips.push('Lead with the answer in a sentence or two, skip the extras, and offer to slow down. Ask how they\'re doing rather than assuming.');
  else if (state.strain === 'elevated') tips.push('Be brief and concrete, and check whether your approach is helping.');
  if (state.fatigue !== 'low') tips.push('If there\'s a natural stopping point, suggest one and offer a handoff note for later.');
  if (!tips.length) tips.push('Work as normal.');
  return tips.join(' ');
}
