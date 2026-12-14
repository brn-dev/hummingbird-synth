import { describe, expect, it } from 'vitest';
import { DrumMixer, type DrumOnset, type DrumPlayback } from '../web/src/audio/worklet/drums';

function drumSetup(length = 16) {
  const mixer = new DrumMixer(48000);
  const settings: DrumPlayback = {
    enabled: true, steps: length, volume: 0.65,
    laneVolumes: [1, 1, 1, 1, 1, 1],
    lanePitches: [0, 0, 0, 0, 0, 0],
    hits: new Float32Array(6 * length), sounds: ['hit', '', '', '', '', ''],
  };
  settings.hits[0] = 1;
  settings.hits[1] = 1;
  mixer.load('hit', Float32Array.of(1, 0), Float32Array.of(0.5, 0));
  mixer.configure(settings);
  return { mixer, settings };
}

function block(mixer: DrumMixer, endBeat: number, playing = true, onset?: DrumOnset) {
  const left = new Float32Array(128);
  const right = new Float32Array(128);
  mixer.mix(left, right, playing, endBeat, onset);
  return { left, right };
}

describe('drum transport', () => {
  it('plays the downbeat at the exact offset when launching in a later bar', () => {
    const { mixer } = drumSetup();
    const { left } = block(mixer, 4 + 96 / 48000 * 2, true, { beat: 4, offset: 32 });
    expect(left.findIndex((v) => v > 0)).toBe(32);
  });

  it('starts on beat zero, places later hits within the audio quantum and repeats the loop', () => {
    const { mixer } = drumSetup();
    const delta = 128 / 48000 * 2;
    for (let i = 0; i <= 750; i++) {
      const { left, right } = block(mixer, (i + 1) * delta);
      if (i === 0 || i === 46 || i === 750) {
        const onset = i === 46 ? 112 : 0;
        expect(left.findIndex((v) => v > 0)).toEqual(onset);
        expect(right[onset]).toBeCloseTo(left[onset] * 0.5);
      } else {
        expect(left.some(Boolean)).toBe(false);
      }
    }
  });

  it('uses the new tempo without restarting the pattern or replaying elapsed hits on a clock seek', () => {
    const { mixer } = drumSetup();
    const delta = 128 / 48000 * 2;
    for (let i = 1; i <= 46; i++) block(mixer, i * delta);
    const faster = 128 / 48000 * 3;
    const played = block(mixer, 46 * delta + faster).left;
    expect(played.findIndex((v) => v > 0)).toEqual(75);
    expect(block(mixer, 13.123).left.some(Boolean)).toBe(false);
  });

  it('stops sequenced hits, previews while stopped and restarts the loop', () => {
    const { mixer, settings } = drumSetup();
    expect(block(mixer, 0.005).left[0]).toBeGreaterThan(0);
    expect(block(mixer, 0.005, false).left.some(Boolean)).toBe(false);
    mixer.configure({ ...settings, enabled: false });
    expect(block(mixer, 0.005).left.some(Boolean)).toBe(false);
    mixer.preview('hit', 0);
    expect(block(mixer, 0.005, false).left[0]).toBeGreaterThan(0);
    mixer.configure(settings);
    expect(block(mixer, 0.005).left[0]).toBeGreaterThan(0);
  });

  it('scales each drum lane independently in the groove and in previews', () => {
    const { mixer, settings } = drumSetup();
    settings.sounds[1] = 'hit';
    settings.hits[settings.steps] = 1;
    mixer.configure({ ...settings, laneVolumes: [1, 0.25, 1, 1, 1, 1] });
    block(mixer, 0, false);
    expect(block(mixer, 0.005).left[0]).toBeCloseTo(0.65 * (0.43 + 0.34 * 0.25));
    block(mixer, 0, false);
    mixer.preview('hit', 1);
    expect(block(mixer, 0, false).left[0]).toBeCloseTo(0.65 * 0.34 * 0.25);
  });

  it('fades a ringing hit when its lane volume reaches zero and silences new hits on that lane', () => {
    const { mixer, settings } = drumSetup();
    mixer.load('long', new Float32Array(512).fill(1));
    mixer.preview('long', 4);
    expect(block(mixer, 0, false).left[0]).toBeCloseTo(0.65 * 0.15);
    mixer.configure({ ...settings, laneVolumes: [1, 1, 1, 1, 0, 1] });
    const tail = block(mixer, 0, false).left;
    expect(tail[0]).toBeCloseTo(0.65 * 0.15);
    expect(tail.at(-1)).toBeLessThan(0.001);
    expect(block(mixer, 0, false).left.some(Boolean)).toBe(false);
    mixer.preview('hit', 4);
    expect(block(mixer, 0, false).left.some(Boolean)).toBe(false);
    mixer.preview('hit', 0);
    expect(block(mixer, 0, false).left[0]).toBeCloseTo(0.65 * 0.43);
  });

  it('pitches previews per lane while keeping stereo and shortening or lengthening the hit', () => {
    const { mixer, settings } = drumSetup();
    const sample = Float32Array.from({ length: 192 }, (_, i) => 0.5 * Math.sin(i * 2 * Math.PI / 48));
    mixer.load('tone', sample, sample.map((v) => v * 0.5));
    mixer.configure({ ...settings, lanePitches: [12, -12, 0, 0, 0, 0] });
    mixer.preview('tone', 0);
    const up = block(mixer, 0, false);
    expect(up.left[30]).toBeCloseTo(0.65 * 0.43 * 0.5, 3);
    expect(up.right[30]).toBeCloseTo(up.left[30] * 0.5, 3);
    expect(up.left.slice(96).some(Boolean)).toBe(false);
    mixer.preview('tone', 1);
    const down = block(mixer, 0, false);
    expect(down.left[24]).toBeCloseTo(0.65 * 0.34 * 0.5, 3);
    expect(block(mixer, 0, false).left[88]).toBeCloseTo(0.65 * 0.34 * 0.5, 3);
  });

  it('keeps the sequenced onset when pitched and filters frequencies that would alias', () => {
    const { mixer, settings } = drumSetup();
    mixer.load('hit', Float32Array.from({ length: 512 }, (_, i) => Math.sin(i * 0.8 * Math.PI)));
    mixer.configure({ ...settings, lanePitches: [12, 0, 0, 0, 0, 0] });
    const { left } = block(mixer, 4 + 96 / 48000 * 2, true, { beat: 4, offset: 32 });
    expect(left.slice(0, 32).some(Boolean)).toBe(false);
    expect(Math.abs(left[32])).toBeGreaterThan(0.001);
    expect(Math.max(...left.slice(44).map(Math.abs))).toBeLessThan(0.001);
  });
});
