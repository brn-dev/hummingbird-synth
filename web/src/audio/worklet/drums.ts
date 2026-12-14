import { DRUM_PITCH_LIMIT, DRUM_ROWS } from '../../drums/catalog';

export interface DrumPlayback {
  enabled: boolean;
  volume: number;
  laneVolumes: readonly number[];
  lanePitches: readonly number[];
  steps: number;
  hits: Float32Array;
  sounds: string[];
}

interface DrumSample {
  left: Float32Array;
  right: Float32Array;
}

interface Voice {
  sample: DrumSample | null;
  position: number;
  row: number;
  gain: number;
  audition: boolean;
  rate: number;
  filter: Float32Array | null;
}

// Windowed-sinc interpolation also filters out frequencies that would fold back
// when speeding up a sample. Only pitched voices use the filter.
const FILTER_HALF = 8;
const FILTER_TAPS = FILTER_HALF * 2;
const FILTER_PHASES = 64;

function pitchFilter(rate: number): Float32Array {
  const cutoff = 0.94 / Math.max(1, rate);
  const coeffs = new Float32Array((FILTER_PHASES + 1) * FILTER_TAPS);
  for (let phase = 0; phase <= FILTER_PHASES; phase++) {
    const offset = phase * FILTER_TAPS;
    let sum = 0;
    for (let tap = 0; tap < FILTER_TAPS; tap++) {
      const distance = tap - FILTER_HALF + 1 - phase / FILTER_PHASES;
      const x = Math.PI * distance / FILTER_HALF;
      const window = 0.42 + 0.5 * Math.cos(x) + 0.08 * Math.cos(2 * x);
      const sinc = distance === 0 ? cutoff : Math.sin(Math.PI * distance * cutoff) / (Math.PI * distance);
      const weight = window * sinc;
      coeffs[offset + tap] = weight;
      sum += weight;
    }
    for (let tap = 0; tap < FILTER_TAPS; tap++) coeffs[offset + tap] /= sum;
  }
  return coeffs;
}

const tunings = Array.from({ length: 2 * DRUM_PITCH_LIMIT + 1 }, (_, i) => {
  const rate = 2 ** ((i - DRUM_PITCH_LIMIT) / 12);
  return { rate, filter: rate === 1 ? null : pitchFilter(rate) };
});

const STEPS_PER_BEAT = 4;
export interface DrumOnset { beat: number; offset: number }
const limit = (v: number) => Math.abs(v) <= 0.9 ? v : Math.sign(v) * (0.9 + 0.1 * Math.tanh((Math.abs(v) - 0.9) * 10));

/** Mix one-shots directly in the synth's render callback, using the engine's beat at the end of each quantum. */
export class DrumMixer {
  private readonly samples = new Map<string, DrumSample>();
  private readonly voices: Voice[] = Array.from({ length: 32 }, () => ({
    sample: null, position: 0, row: 0, gain: 0, audition: false, rate: 1, filter: null,
  }));
  private playback: DrumPlayback | null = null;
  private previousBeat = -1;
  private nextStep = 0;
  private volume = 0.65;
  private laneVolumes: readonly number[] = DRUM_ROWS.map(() => 1);
  private steal = 0;

  constructor(private readonly sampleRate: number) {}

  configure(next: DrumPlayback): void {
    if (!this.playback) this.laneVolumes = next.laneVolumes;
    if (!next.enabled && this.playback?.enabled) this.stopSequence();
    this.playback = next;
  }

  load(id: string, left: Float32Array, right?: Float32Array): void {
    this.samples.set(id, { left, right: right ?? left });
  }

  preview(id: string, row: number): void {
    this.hit(id, row, 1, 0, true);
  }

  resetClock(): void {
    this.previousBeat = -1;
    this.nextStep = 0;
    this.stopSequence();
  }

  private stopSequence(): void {
    for (const voice of this.voices) if (!voice.audition) voice.sample = null;
  }

  private hit(id: string, row: number, strength: number, offset: number, audition: boolean): void {
    const sample = this.samples.get(id);
    if (!sample || this.playback?.laneVolumes[row] === 0) return;
    let slot = 0;
    while (slot < this.voices.length && this.voices[slot].sample) slot++;
    const voice = this.voices[slot === this.voices.length ? this.steal++ % this.voices.length : slot];
    voice.sample = sample;
    voice.position = -offset;
    voice.row = row;
    voice.gain = strength * DRUM_ROWS[row].gain;
    voice.audition = audition;
    const tuning = tunings[DRUM_PITCH_LIMIT + (this.playback?.lanePitches?.[row] ?? 0)];
    voice.rate = tuning.rate;
    voice.filter = tuning.filter;
  }

  mix(left: Float32Array, right: Float32Array, playing: boolean, endBeat: number, onset?: DrumOnset): boolean {
    const settings = this.playback;
    if (playing) {
      const maxAdvance = left.length / this.sampleRate * 8 + 0.001;
      const moved = endBeat - this.previousBeat;
      let start = this.previousBeat;
      const offsetBase = onset?.offset ?? 0;
      if (onset || start < 0 || moved < 0 || moved > maxAdvance) {
        start = onset?.beat ?? (endBeat <= maxAdvance ? 0 : endBeat);
        this.nextStep = Math.ceil(start * STEPS_PER_BEAT);
        this.stopSequence();
      }
      if (endBeat > start) {
        const n = left.length;
        const endSteps = endBeat * STEPS_PER_BEAT;
        while (this.nextStep < endSteps) {
          if (settings?.enabled) {
            const step = this.nextStep % settings.steps;
            const fraction = (this.nextStep / STEPS_PER_BEAT - start) / (endBeat - start);
            const offset = Math.max(offsetBase, Math.min(n - 1, offsetBase + Math.round(fraction * (n - offsetBase))));
            for (let row = 0; row < DRUM_ROWS.length; row++) {
              const strength = settings.hits[row * settings.steps + step];
              if (strength > 0) this.hit(settings.sounds[row], row, strength, offset, false);
            }
          }
          this.nextStep++;
        }
      }
      this.previousBeat = endBeat;
    } else if (this.previousBeat >= 0) {
      this.resetClock();
    }

    let mixed = false;
    const volume = settings?.volume ?? this.volume;
    const laneVolumes = settings?.laneVolumes ?? this.laneVolumes;
    for (const voice of this.voices) {
      const s = voice.sample;
      if (!s) continue;
      let at = Math.max(0, -voice.position);
      let pos = Math.max(0, voice.position);
      const start = this.volume * this.laneVolumes[voice.row] * voice.gain;
      const end = volume * laneVolumes[voice.row] * voice.gain;
      const slew = (end - start) / left.length;
      const { rate, filter } = voice;
      mixed = true;
      for (; at < left.length && pos < s.left.length; at++, pos += rate) {
        const gain = start + at * slew;
        let l: number;
        let r: number;
        if (filter) {
          const center = Math.floor(pos);
          const first = center - FILTER_HALF + 1;
          const phase = Math.round((pos - center) * FILTER_PHASES) * FILTER_TAPS;
          const end = Math.min(first + FILTER_TAPS, s.left.length);
          l = r = 0;
          for (let frame = Math.max(0, first); frame < end; frame++) {
            const w = filter[phase + frame - first];
            l += s.left[frame] * w;
            r += s.right[frame] * w;
          }
        } else {
          l = s.left[pos];
          r = s.right[pos];
        }
        if (right === left) left[at] += (l + r) * 0.5 * gain;
        else {
          left[at] += l * gain;
          right[at] += r * gain;
        }
      }
      voice.sample = pos < s.left.length ? s : null;
      voice.position = pos;
    }
    this.volume = volume;
    this.laneVolumes = laneVolumes;
    if (mixed) {
      for (let i = 0; i < left.length; i++) {
        left[i] = limit(left[i]);
        if (right !== left) right[i] = limit(right[i]);
      }
    }
    return mixed;
  }
}
