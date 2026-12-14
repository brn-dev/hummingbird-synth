#!/usr/bin/env node
// Render the original Hummingbird one-shots. The only inputs are synth parameters and seeds.
import { writeFileSync } from 'node:fs';

const sampleRate = 44_100;
const rate = sampleRate * 2;
const tau = 2 * Math.PI;
const frames = (ms) => Math.round(ms * rate / 1000);
const clamp = (x) => Math.max(0, Math.min(1, x));
const decay = (ms, time) => Math.exp(-ms / time);
const osc = (hz) => {
  let phase = 0;
  return (frequency = hz) => {
    phase = (phase + tau * frequency / rate) % tau;
    return phase;
  };
};

function noise(seed) {
  return () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 0x80000000 - 1;
  };
}

function filter(kind, hz, q = Math.SQRT1_2) {
  const c = Math.cos(tau * hz / rate);
  const alpha = Math.sin(tau * hz / rate) / (2 * q);
  const a0 = 1 + alpha;
  const a1 = -2 * c / a0;
  const a2 = (1 - alpha) / a0;
  const low = (1 - c) / (2 * a0);
  const high = (1 + c) / (2 * a0);
  const coefficients = { low: [low, 2 * low, low], high: [high, -2 * high, high], band: [alpha / a0, 0, -alpha / a0] };
  const [b0, b1, b2] = coefficients[kind];
  let z1 = 0;
  let z2 = 0;
  return (x) => {
    const y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2;
    z2 = b2 * x - a2 * y;
    return y;
  };
}

function render(length, signal) {
  return Float64Array.from({ length: frames(length) }, (_, i) => signal(i * 1000 / rate, i));
}

function kick(seed, { length, base, sweep, drop, tail, knock, knockMs, click, top, drive, harmonics, headLevel = 0.36 }) {
  const next = noise(seed);
  const body = osc(base);
  const head = osc(knock);
  const beater = filter('band', Math.min(3100, top * 0.53), 0.68);
  const clickColor = filter('low', top);
  return [render(length, (t) => {
    const phase = body(base + sweep * (0.78 * decay(t, drop) + 0.22 * decay(t, drop * 3)));
    const skin = Math.sin(phase) + harmonics * decay(t, tail * 0.68)
      * (0.62 * Math.sin(2 * phase + 0.37) + 0.38 * Math.sin(3 * phase - 0.32));
    const thump = skin * decay(t, tail) * clamp(t / 1.45);
    const attack = Math.sin(head(knock + 156 * decay(t, 6))) * decay(t, knockMs) * clamp(t / 0.65);
    const tick = clickColor(beater(next())) * decay(t, 4.1) * clamp(t / 0.42);
    return Math.tanh(drive * (thump + headLevel * attack + click * tick));
  })];
}

function wires(seed, color, grit) {
  const next = noise(seed);
  const wireBand = filter('band', color, 0.57);
  const wireTop = filter('high', color * 1.65);
  const wireLow = filter('band', 640, 0.84);
  const limitTop = filter('low', color * 3.8);
  return () => {
    const n = next();
    return limitTop(0.85 * wireBand(n) + grit * wireTop(n) + 0.34 * wireLow(n));
  };
}

// Four recirculating delays with shared feedback produce a dense room and a stereo return.
function room(channels, { mix, gate, predelay = 12, damping = 5600 }) {
  const lines = [13.3, 17.9, 23.1, 29.7].map((ms) => new Float64Array(frames(ms)));
  const damp = lines.map(() => filter('low', damping));
  const dry = channels[0].map((value, i) => (value + channels[1][i]) * 0.5);
  const start = frames(predelay);
  for (let i = start; i < channels[0].length; i++) {
    const input = dry[i - start];
    const a = damp[0](lines[0][i % lines[0].length]);
    const b = damp[1](lines[1][i % lines[1].length]);
    const c = damp[2](lines[2][i % lines[2].length]);
    const d = damp[3](lines[3][i % lines[3].length]);
    const shared = (a + b + c + d) * 0.5;
    lines[0][i % lines[0].length] = input * 0.42 + 0.77 * (a - shared);
    lines[1][i % lines[1].length] = input * 0.36 + 0.77 * (b - shared);
    lines[2][i % lines[2].length] = input * 0.31 + 0.77 * (c - shared);
    lines[3][i % lines[3].length] = input * 0.28 + 0.77 * (d - shared);
    const wet = mix * clamp((gate - i * 1000 / rate) / 19);
    channels[0][i] += wet * (a + 0.7 * c + 0.45 * d);
    channels[1][i] += wet * (b + 0.7 * d + 0.45 * c);
  }
}

function snare(seed, { length, base, bend, bodyMs, ring, rattle, color, grit, width, drive, ambience, clap = 0, headLevel = 1 }) {
  const main = osc(base);
  const lower = osc(base * 1.57);
  const rim = osc(ring);
  const center = wires(seed, color, grit);
  const sides = [wires(seed + 13, color, grit), wires(seed + 79, color, grit)];
  const stereo = [new Float64Array(frames(length)), new Float64Array(frames(length))];
  for (let i = 0; i < stereo[0].length; i++) {
    const t = i * 1000 / rate;
    const drop = bend * decay(t, 4.1);
    const head = 0.48 * Math.sin(main(base + drop)) * decay(t, bodyMs)
      + 0.18 * Math.sin(lower(base * 1.57 + drop * 0.56)) * decay(t, bodyMs * 0.62)
      + 0.19 * Math.sin(rim()) * decay(t, 7.8);
    const burst = 1.18 * decay(t, rattle) + 0.48 * decay(t, 8);
    const mono = center();
    const clapBurst = clap * (pulse(t, 6, 5) + 0.83 * pulse(t, 14, 7) + 0.5 * pulse(t, 21, 21));
    for (let c = 0; c < stereo.length; c++) {
      const side = sides[c]();
      const noiseBurst = (mono + width * side) * burst + clapBurst * (0.48 * mono + 1.2 * side);
      stereo[c][i] = Math.tanh((headLevel * head + noiseBurst) * drive * clamp(t / 0.77));
    }
  }
  if (ambience) room(stereo, ambience);
  return stereo;
}

function pulse(t, start, tail) {
  const dt = t - start;
  return dt < 0 ? 0 : clamp(dt / 1.1) * decay(dt, tail);
}

function clap(seed, length, color, width, ambience) {
  const mid = wires(seed, color, 0.42);
  const stereo = [wires(seed + 31, color * 0.94, 0.5), wires(seed + 97, color * 1.06, 0.5)];
  const center = render(length, (t) => mid() * (pulse(t, 0, 6) + 0.88 * pulse(t, 8, 6)
    + 0.83 * pulse(t, 15, 7) + 0.62 * pulse(t, 23, 36)));
  const channels = stereo.map((side, c) => render(length, (t, i) => Math.tanh(2.2 * (center[i]
    + width * side() * (pulse(t, 3 + c * 2, 8) + pulse(t, 17 + c * 3, 28))))));
  if (ambience) room(channels, ambience);
  return channels;
}

function hat(seed, length, tail, top, metal) {
  const next = noise(seed);
  const air = filter('high', 5300);
  const lowerMetal = filter('band', 4150, 1.3);
  const topFilter = filter('low', top);
  const cymbal = [4281, 5167, 6437, 7489, 9103].map(osc);
  return [render(length, (t) => {
    const white = next();
    let modes = 0;
    for (let m = 0; m < cymbal.length; m++) {
      modes += Math.sin(cymbal[m]()) * decay(t, tail * (0.42 + 0.12 * m)) / cymbal.length;
    }
    const airTail = (0.68 * air(white) + 0.33 * lowerMetal(white)) * decay(t, tail);
    return topFilter(airTail + metal * modes) * clamp(t / 0.78);
  })];
}

function tom(length) {
  const phase = osc(124);
  const shell = osc(341);
  return [render(length, (t) => {
    const p = phase(124 + 102 * decay(t, 13));
    return Math.tanh(1.38 * (Math.sin(p + 0.35 * Math.sin(2.37 * p)) * decay(t, 52)
      + 0.21 * Math.sin(shell()) * decay(t, 14))) * clamp(t / 1.2);
  })];
}

function writeWav(id, channels, cutoff, peakDb = -1.6) {
  let peak = 0;
  const samples = channels.map((channel) => {
    const dc = filter('high', 22);
    const alias1 = filter('low', cutoff, 0.5412);
    const alias2 = filter('low', cutoff, 1.3066);
    const output = new Float64Array(Math.ceil(channel.length / 2));
    for (let i = 0; i < channel.length; i++) {
      const value = alias2(alias1(dc(channel[i])));
      if (i % 2 !== 0) continue;
      const frame = i >> 1;
      const fade = clamp(frame / 20) * clamp((output.length - 1 - frame) / 700);
      output[frame] = value * fade;
      peak = Math.max(peak, Math.abs(output[frame]));
    }
    return output;
  });
  if (!(peak > 0) || !Number.isFinite(peak)) throw new Error('Invalid drum signal for ' + id);
  const size = samples[0].length * samples.length * 2;
  const file = Buffer.alloc(44 + size);
  file.write('RIFF', 0);
  file.writeUInt32LE(file.length - 8, 4);
  file.write('WAVEfmt ', 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(samples.length, 22);
  file.writeUInt32LE(sampleRate, 24);
  file.writeUInt32LE(sampleRate * samples.length * 2, 28);
  file.writeUInt16LE(samples.length * 2, 32);
  file.writeUInt16LE(16, 34);
  file.write('data', 36);
  file.writeUInt32LE(size, 40);
  const scale = 32767 * 10 ** (peakDb / 20) / peak;
  for (let i = 0; i < samples[0].length; i++) {
    for (let c = 0; c < samples.length; c++) {
      file.writeInt16LE(Math.round(samples[c][i] * scale), 44 + (i * samples.length + c) * 2);
    }
  }
  writeFileSync(new URL('../web/public/drums/' + id + '.wav', import.meta.url), file);
}

const kicks = {
  'synth-impact-kick': { length: 292, base: 53.8, sweep: 179, drop: 8.6, tail: 59, knock: 137, knockMs: 16, click: 0.39, top: 7400, drive: 2.45, harmonics: 0.55 },
  'synth-cut-kick': { length: 195, base: 58, sweep: 207, drop: 6.9, tail: 38, knock: 168, knockMs: 13, click: 0.62, top: 9200, drive: 2.65, harmonics: 0.48 },
  'synth-break-kick': { length: 177, base: 72, sweep: 141, drop: 8, tail: 34.5, knock: 149, knockMs: 12, click: 0.4, top: 7700, drive: 1.92, harmonics: 0.33 },
  'synth-neon-kick': { length: 244, base: 61, sweep: 121, drop: 11, tail: 47, knock: 115, knockMs: 21, click: 0.3, top: 5200, drive: 1.88, harmonics: 0.25 },
  'synth-bloom-kick': { length: 264, base: 49, sweep: 134, drop: 8, tail: 50, knock: 113, knockMs: 14, click: 0.32, top: 8300, drive: 1.62, harmonics: 0.38 },
  'synth-crate-kick': { length: 258, base: 55, sweep: 80, drop: 16, tail: 52.5, knock: 137, knockMs: 38, click: 0.38, top: 3900, drive: 1.65, harmonics: 0.3, headLevel: 0.73 },
};

const snares = {
  'synth-impact-snare': { length: 350, base: 190, bend: 56, bodyMs: 33, ring: 638, rattle: 55, color: 2020, grit: 0.72, width: 0.44, drive: 2.35, headLevel: 0.76, ambience: { mix: 0.29, gate: 214 } },
  'synth-cut-snare': { length: 248, base: 209, bend: 77, bodyMs: 20, ring: 846, rattle: 34, color: 2370, grit: 1, width: 0.27, drive: 2.3 },
  'synth-break-snare': { length: 262, base: 202, bend: 51, bodyMs: 22, ring: 733, rattle: 39, color: 2040, grit: 0.71, width: 0.31, drive: 2.13, ambience: { mix: 0.22, gate: 151, predelay: 8 } },
  'synth-neon-snare': { length: 352, base: 166, bend: 39, bodyMs: 34, ring: 608, rattle: 49, color: 1750, grit: 0.56, width: 0.54, drive: 1.91, ambience: { mix: 0.87, gate: 321, damping: 4050 } },
  'synth-bloom-snare': { length: 328, base: 216, bend: 51, bodyMs: 23, ring: 780, rattle: 39, color: 2460, grit: 0.68, width: 0.53, drive: 2.02, clap: 0.94, ambience: { mix: 0.41, gate: 224 } },
  'synth-crate-snare': { length: 252, base: 176, bend: 29, bodyMs: 24, ring: 557, rattle: 44, color: 1470, grit: 0.34, width: 0.2, drive: 1.93, ambience: { mix: 0.1, gate: 152, damping: 3400 } },
};

Object.entries(kicks).forEach(([id, parameters], i) => writeWav(id, kick(60613 + i * 503, parameters), parameters.top * 1.22));
Object.entries(snares).forEach(([id, parameters], i) => writeWav(id, snare(27329 + i * 839, parameters), parameters.color * 4.2));
writeWav('synth-wide-clap', clap(35151, 237, 2380, 0.66), 12_500, -2.7);
writeWav('synth-room-clap', clap(90327, 316, 1830, 0.51, { mix: 0.63, gate: 243, damping: 4800 }), 9600, -2.7);
writeWav('synth-closed-hat', hat(71201, 131, 25, 14_500, 0.43), 17_000, -3.4);
writeWav('synth-open-hat', hat(71203, 404, 96, 14_500, 0.57), 17_000, -3.4);
writeWav('synth-dry-hat', hat(71207, 124, 22, 8130, 0.27), 9500, -3.4);
writeWav('synth-shell-tom', tom(238), 9100, -2.6);
