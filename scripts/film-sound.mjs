/**
 * The film's sound, computed from nothing: a warm chord for each shot, a heartbeat at the
 * simulated person's own pulse, and a bell whenever an assistant reads their state.
 */
import { LENGTH, SHOTS, startOf } from '../web/demo/plan.js';
import { SCENES } from '../web/sim.js';

const RATE = 48000;
const TAU = Math.PI * 2;
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

const CHORDS = {
  problem: [45, 52, 60, 64],
  missing: [41, 53, 57, 64],
  learn: [48, 55, 62, 64],
  call: [45, 55, 60, 67],
  pressure: [40, 52, 55, 62],
  late: [41, 48, 57, 60],
  stall: [38, 50, 57, 65],
  words: [43, 55, 59, 62],
  end: [36, 48, 55, 64],
};

export function soundtrack() {
  const n = Math.ceil(LENGTH * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const add = (at, seconds, pan, voice) => {
    const from = Math.round(at * RATE);
    for (let i = 0; i < seconds * RATE && from + i < n; i++) {
      const s = voice(i / RATE);
      left[from + i] += s * (1 - pan);
      right[from + i] += s * (1 + pan);
    }
  };

  for (const shot of SHOTS) {
    const at = startOf(shot.id);
    const last = shot.id === 'end';
    // Chords overlap by a second and a half, so one melts into the next.
    const hold = shot.seconds + (last ? 0 : 1.5);
    CHORDS[shot.id].forEach((midi, k) => {
      const f = hz(midi);
      add(at, hold, (k - 1.5) * 0.22, (t) => {
        const swell = Math.min(1, t / 1.6) * Math.min(1, (hold - t) / (last ? 3 : 1.6));
        const drift = 1 + 0.14 * Math.sin(TAU * 0.17 * t + k);
        const tone = Math.sin(TAU * f * t) + 0.5 * Math.sin(TAU * f * 1.003 * t) + 0.16 * Math.sin(TAU * 2 * f * t) + 0.05 * Math.sin(TAU * 3 * f * t);
        return tone * swell * swell * drift * 0.045;
      });
    });
    const bpm = shot.scene && SCENES[shot.scene].pulse;
    if (bpm) {
      const beat = 60 / bpm;
      for (let t = 0.5; t < shot.seconds - 0.4; t += beat) {
        for (const [delay, gain] of [[0, 0.3], [0.2, 0.17]]) {
          add(at + t + delay, 0.3, 0, (s) => Math.sin(TAU * (46 * s + 1.4 * (1 - Math.exp(-28 * s)))) * Math.exp(-s * 15) * Math.min(1, s * 220) * gain);
        }
      }
    }
    if (shot.ask) {
      const notes = shot.id === 'stall' ? [69, 65] : [76, 83];
      notes.forEach((midi, k) => {
        const f = hz(midi);
        add(at + shot.ask + k * 0.13, 2.2, k ? 0.25 : -0.1, (t) => (Math.sin(TAU * f * t) + 0.35 * Math.sin(TAU * 2.76 * f * t) * Math.exp(-t * 6)) * Math.exp(-t * 2.6) * Math.min(1, t * 400) * 0.075);
      });
    }
  }

  const wav = Buffer.alloc(44 + n * 4);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + n * 4, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(RATE, 24);
  wav.writeUInt32LE(RATE * 4, 28);
  wav.writeUInt16LE(4, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    wav.writeInt16LE(Math.round(Math.tanh(left[i]) * 32000), 44 + i * 4);
    wav.writeInt16LE(Math.round(Math.tanh(right[i]) * 32000), 46 + i * 4);
  }
  return wav;
}
