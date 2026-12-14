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

function kick(seed, { length, base, sweep, drop, tail, knock, knockMs, click, top, drive, harmonics, headLevel = 0.36, hardClip = 0 }) {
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
    const signal = drive * (thump + headLevel * attack + click * tick);
    const clipped = Math.tanh(signal);
    return clipped + hardClip * (Math.max(-1, Math.min(1, signal)) - clipped);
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

function clap(seed, length, color, width, ambience, spacing = 1) {
  const mid = wires(seed, color, 0.42);
  const stereo = [wires(seed + 31, color * 0.94, 0.5), wires(seed + 97, color * 1.06, 0.5)];
  const center = render(length, (t) => mid() * (pulse(t, 0, 6) + 0.88 * pulse(t, 8 * spacing, 6)
    + 0.83 * pulse(t, 15 * spacing, 7) + 0.62 * pulse(t, 23 * spacing, 36)));
  const channels = stereo.map((side, c) => render(length, (t, i) => Math.tanh(2.2 * (center[i]
    + width * side() * (pulse(t, (3 + c * 2) * spacing, 8) + pulse(t, (17 + c * 3) * spacing, 28))))));
  if (ambience) room(channels, ambience);
  return channels;
}

function hat(seed, length, tail, top, metal, airHz = 5300) {
  const next = noise(seed);
  const air = filter('high', airHz);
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

function tom(length, body = 124, shellPitch = 341, tail = 52) {
  const phase = osc(body);
  const shell = osc(shellPitch);
  return [render(length, (t) => {
    const p = phase(body + 102 * decay(t, 13));
    return Math.tanh(1.38 * (Math.sin(p + 0.35 * Math.sin(2.37 * p)) * decay(t, tail)
      + 0.21 * Math.sin(shell()) * decay(t, 14))) * clamp(t / 1.2);
  })];
}

function cowbell() {
  const lower = osc(559);
  const upper = osc(847);
  const shell = filter('band', 1210, 1.42);
  return [render(252, (t) => {
    const metal = Math.tanh(1.8 * (0.62 * Math.sin(lower()) + 0.45 * Math.sin(upper())));
    return (0.62 * shell(metal) + 0.38 * metal) * decay(t, 54) * clamp(t / 0.6);
  })];
}

// Independently shaped membrane, shell, stick crack, wires, and stereo clap.
function layeredSnare(seed, { length, body, shell, crack, wires: wire, clap: handclap, room: ambience, drive }) {
  const head = osc(body.hz);
  const upperHead = osc(body.hz * 1.78);
  const rim = osc(shell.hz);
  const higherRim = osc(shell.hz * 1.475);
  const shellBand = filter('band', shell.hz * 1.12, 0.79);
  const crackBand = filter('band', crack.hz, 0.61);
  const wireBand = filter('band', wire.hz, 0.58);
  const wireAir = filter('high', wire.hz * 1.27);
  const knocked = noise(seed);
  const air = noise(seed + 12);
  const sideNoise = [wires(seed + 41, wire.hz, wire.air), wires(seed + 79, wire.hz * 1.08, wire.air)];
  const claps = handclap && clap(seed + 113, length, handclap.hz, handclap.width, undefined, handclap.spacing);
  const channels = [new Float64Array(frames(length)), new Float64Array(frames(length))];
  for (let i = 0; i < channels[0].length; i++) {
    const t = i * 1000 / rate;
    const bend = body.bend * decay(t, 4.2);
    const membrane = body.level * decay(t, body.ms) * (Math.sin(head(body.hz + bend))
      + 0.24 * Math.sin(upperHead(body.hz * 1.78 + bend * 0.5)) * decay(t, body.ms));
    const strike = knocked();
    const shellHit = shell.level * decay(t, shell.ms) * (
      0.43 * Math.sin(rim()) + 0.29 * Math.sin(higherRim()) + 1.95 * shellBand(strike)
    );
    const snap = crack.level * crackBand(strike) * decay(t, crack.ms);
    const airNoise = air();
    const wireEnvelope = wire.level * clamp(t / 4.2) * decay(t, wire.ms);
    const wireTail = wireEnvelope * (wireBand(airNoise) + wire.air * wireAir(airNoise) * decay(t, wire.ms * 0.83));
    const dry = membrane + shellHit + snap + wireTail;
    for (let c = 0; c < channels.length; c++) {
      const side = sideNoise[c]() * wireEnvelope * wire.width;
      const hands = claps ? handclap.level * claps[c][i] : 0;
      channels[c][i] = Math.tanh(drive * (dry + side + hands) * clamp(t / 0.72));
    }
  }
  if (ambience) room(channels, ambience);
  return channels;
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
  'synth-clipped-kick': {
    length: 315, base: 51, sweep: 202, drop: 8, tail: 67, knock: 142, knockMs: 19,
    click: 0.55, top: 7900, drive: 2.8, harmonics: 0.52, headLevel: 0.71, hardClip: 0.35,
  },
  'synth-neuro-kick': {
    length: 128, base: 78, sweep: 145, drop: 6.8, tail: 23, knock: 184, knockMs: 13,
    click: 0.49, top: 8100, drive: 1.93, harmonics: 0.36, headLevel: 0.56,
  },
  'synth-club-kick': {
    length: 229, base: 58, sweep: 191, drop: 7.3, tail: 48, knock: 128, knockMs: 16,
    click: 0.39, top: 7600, drive: 1.79, harmonics: 0.29, headLevel: 0.29,
  },
  'synth-outrun-kick': {
    length: 290, base: 61, sweep: 96, drop: 16, tail: 53, knock: 158, knockMs: 34,
    click: 0.25, top: 4500, drive: 1.98, harmonics: 0.43, headLevel: 0.58,
  },
  'synth-808-f1-kick': {
    length: 1030, base: 43.65353, sweep: 108, drop: 9, tail: 268, knock: 116, knockMs: 13,
    click: 0.17, top: 5300, drive: 1.56, harmonics: 0.36, headLevel: 0.24,
  },
};

const snares = {
  'synth-impact-snare': { length: 350, base: 190, bend: 56, bodyMs: 33, ring: 638, rattle: 55, color: 2020, grit: 0.72, width: 0.44, drive: 2.35, headLevel: 0.76, ambience: { mix: 0.29, gate: 214 } },
  'synth-cut-snare': { length: 248, base: 209, bend: 77, bodyMs: 20, ring: 846, rattle: 34, color: 2370, grit: 1, width: 0.27, drive: 2.3 },
  'synth-break-snare': { length: 262, base: 202, bend: 51, bodyMs: 22, ring: 733, rattle: 39, color: 2040, grit: 0.71, width: 0.31, drive: 2.13, ambience: { mix: 0.22, gate: 151, predelay: 8 } },
  'synth-neon-snare': { length: 352, base: 166, bend: 39, bodyMs: 34, ring: 608, rattle: 49, color: 1750, grit: 0.56, width: 0.54, drive: 1.91, ambience: { mix: 0.87, gate: 321, damping: 4050 } },
  'synth-bloom-snare': { length: 328, base: 216, bend: 51, bodyMs: 23, ring: 780, rattle: 39, color: 2460, grit: 0.68, width: 0.53, drive: 2.02, clap: 0.94, ambience: { mix: 0.41, gate: 224 } },
  'synth-crate-snare': { length: 252, base: 176, bend: 29, bodyMs: 24, ring: 557, rattle: 44, color: 1470, grit: 0.34, width: 0.2, drive: 1.93, ambience: { mix: 0.1, gate: 152, damping: 3400 } },
};

const layeredSnares = {
  'synth-brostep-snare': {
    length: 323, drive: 2.23,
    body: { hz: 191, bend: 53, ms: 29, level: 0.48 },
    shell: { hz: 504, ms: 26, level: 0.69 },
    crack: { hz: 2420, ms: 17, level: 1.52 },
    wires: { hz: 1750, ms: 49, level: 1.08, air: 0.60, width: 0.44 },
    clap: { hz: 2130, level: 0.27, width: 0.68, spacing: 0.72 },
    room: { mix: 0.26, gate: 219 },
  },
  'synth-tearout-snare': {
    length: 262, drive: 2.73,
    body: { hz: 210, bend: 72, ms: 21, level: 0.39 },
    shell: { hz: 884, ms: 19, level: 0.58 },
    crack: { hz: 3510, ms: 13, level: 1.69 },
    wires: { hz: 2280, ms: 38, level: 1.25, air: 0.53, width: 0.57 },
    room: { mix: 0.16, gate: 172, predelay: 9 },
  },
  'synth-riddim-snare': {
    length: 164, drive: 2.32,
    body: { hz: 226, bend: 78, ms: 16, level: 0.51 },
    shell: { hz: 639, ms: 11, level: 0.58 },
    crack: { hz: 2640, ms: 9, level: 1.53 },
    wires: { hz: 2060, ms: 23, level: 0.92, air: 0.47, width: 0.19 },
  },
  'synth-aftershock-snare': {
    length: 324, drive: 2.19,
    body: { hz: 173, bend: 43, ms: 38, level: 0.71 },
    shell: { hz: 457, ms: 24, level: 0.61 },
    crack: { hz: 2010, ms: 14, level: 1.37 },
    wires: { hz: 1490, ms: 55, level: 0.96, air: 0.36, width: 0.27 },
    room: { mix: 0.31, gate: 221, damping: 4250 },
  },
  'synth-glass-snare': {
    length: 293, drive: 1.82,
    body: { hz: 231, bend: 37, ms: 22, level: 0.44 },
    shell: { hz: 1183, ms: 25, level: 0.62 },
    crack: { hz: 4050, ms: 16, level: 1.23 },
    wires: { hz: 2450, ms: 37, level: 0.97, air: 0.71, width: 0.78 },
    clap: { hz: 2790, level: 0.31, width: 0.92, spacing: 0.92 },
    room: { mix: 0.26, gate: 207 },
  },
  'synth-flare-snare': {
    length: 330, drive: 1.74,
    body: { hz: 217, bend: 45, ms: 22, level: 0.48 },
    shell: { hz: 689, ms: 16, level: 0.38 },
    crack: { hz: 2850, ms: 11, level: 1.02 },
    wires: { hz: 2120, ms: 40, level: 0.86, air: 0.49, width: 0.68 },
    clap: { hz: 2430, level: 0.84, width: 1.12, spacing: 0.92 },
    room: { mix: 0.41, gate: 236, predelay: 15 },
  },
  'synth-snap-snare': {
    length: 195, drive: 1.95,
    body: { hz: 256, bend: 49, ms: 15, level: 0.44 },
    shell: { hz: 758, ms: 12, level: 0.39 },
    crack: { hz: 3150, ms: 8, level: 1.24 },
    wires: { hz: 2340, ms: 25, level: 0.74, air: 0.55, width: 0.42 },
    clap: { hz: 2680, level: 0.66, width: 0.79, spacing: 0.54 },
  },
  'synth-halo-snare': {
    length: 385, drive: 1.65,
    body: { hz: 231, bend: 45, ms: 22, level: 0.53 },
    shell: { hz: 873, ms: 22, level: 0.34 },
    crack: { hz: 3950, ms: 12, level: 1.01 },
    wires: { hz: 2810, ms: 54, level: 0.83, air: 0.66, width: 0.96 },
    clap: { hz: 2900, level: 0.64, width: 1.19, spacing: 0.89 },
    room: { mix: 0.77, gate: 318, predelay: 19, damping: 6800 },
  },
  'synth-flam-snare': {
    length: 313, drive: 1.72,
    body: { hz: 201, bend: 39, ms: 18, level: 0.47 },
    shell: { hz: 572, ms: 17, level: 0.47 },
    crack: { hz: 2760, ms: 12, level: 0.95 },
    wires: { hz: 2190, ms: 38, level: 0.86, air: 0.48, width: 0.66 },
    clap: { hz: 2220, level: 0.97, width: 1.22, spacing: 1.45 },
    room: { mix: 0.29, gate: 224, predelay: 12 },
  },
  'synth-mainstage-snare': {
    length: 414, drive: 2.29,
    body: { hz: 201, bend: 61, ms: 26, level: 0.56 },
    shell: { hz: 648, ms: 24, level: 0.56 },
    crack: { hz: 2780, ms: 15, level: 1.42 },
    wires: { hz: 2150, ms: 53, level: 1.06, air: 0.52, width: 0.64 },
    clap: { hz: 2090, level: 0.53, width: 1.0, spacing: 0.86 },
    room: { mix: 0.75, gate: 360, predelay: 22, damping: 4850 },
  },
  'synth-neuro-snare': {
    length: 177, drive: 2.19,
    body: { hz: 212, bend: 52, ms: 14, level: 0.46 },
    shell: { hz: 735, ms: 12, level: 0.81 },
    crack: { hz: 2610, ms: 8, level: 1.28 },
    wires: { hz: 1860, ms: 24, level: 0.98, air: 0.52, width: 0.24 },
  },
  'synth-chrome-snare': {
    length: 482, drive: 1.91,
    body: { hz: 178, bend: 29, ms: 30, level: 0.54 },
    shell: { hz: 457, ms: 29, level: 0.62 },
    crack: { hz: 2060, ms: 15, level: 1.01 },
    wires: { hz: 1730, ms: 54, level: 0.96, air: 0.30, width: 0.66 },
    room: { mix: 1.14, gate: 397, damping: 3610 },
  },
};

Object.entries(kicks).forEach(([id, parameters], i) => writeWav(id, kick(60613 + i * 503, parameters), parameters.top * 1.22));
Object.entries(snares).forEach(([id, parameters], i) => writeWav(id, snare(27329 + i * 839, parameters), parameters.color * 4.2));
Object.entries(layeredSnares).forEach(([id, parameters], i) => writeWav(id, layeredSnare(92173 + i * 1759, parameters), 14_500, -1.7));
writeWav('synth-wide-clap', clap(35151, 237, 2380, 0.66), 12_500, -2.7);
writeWav('synth-room-clap', clap(90327, 316, 1830, 0.51, { mix: 0.63, gate: 243, damping: 4800 }), 9600, -2.7);
writeWav('synth-double-clap', clap(77365, 195, 2780, 0.67, undefined, 0.51), 12_300, -2.7);
writeWav('synth-arena-clap', clap(62331, 445, 2170, 1.12, { mix: 0.86, gate: 367, predelay: 19 }, 1.29), 11_400, -2.7);
writeWav('synth-closed-hat', hat(71201, 131, 25, 14_500, 0.43), 17_000, -3.4);
writeWav('synth-open-hat', hat(71203, 404, 96, 14_500, 0.57), 17_000, -3.4);
writeWav('synth-dry-hat', hat(71207, 124, 22, 8130, 0.27), 9500, -3.4);
writeWav('synth-fine-hat', hat(38501, 96, 13, 15_800, 0.25, 7500), 17_200, -3.6);
writeWav('synth-pedal-hat', hat(20153, 117, 18, 9580, 0.65, 4120), 11_000, -3.4);
writeWav('synth-sizzle-hat', hat(73171, 525, 140, 16_200, 0.32, 6950), 17_200, -4.1);
writeWav('synth-shell-tom', tom(238), 9100, -2.6);
writeWav('synth-floor-tom', tom(350, 87.5, 245, 69), 8450, -2.6);
writeWav('synth-cowbell', cowbell(), 8600, -2.6);
