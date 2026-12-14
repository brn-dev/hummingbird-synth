import { describe, expect, it } from 'vitest';
import { DrumMixer, type DrumOnset, type DrumPlayback } from '../web/src/audio/worklet/drums';

function drumSetup(length = 16) {
  const mixer = new DrumMixer(48000);
  const settings: DrumPlayback = {
    enabled: true, steps: length, volume: 0.65,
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
});
