#!/usr/bin/env node
// Run against the Pages or local production build, or pass HB_SITE for the deployed app.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { TEL, TEL_COUNT } from '../web/src/gen/protocol.ts';

// Float offsets in the worklet telemetry block (web/src/audio/block.ts).
const cpuAt = 4;
const telemetryAt = 8;

const base = process.env.HB_BASE_PATH ?? '/';
const server = process.env.HB_SITE ? null : await preview({ base, preview: { host: '127.0.0.1', port: 0 } });
const url = process.env.HB_SITE ?? `http://127.0.0.1:${server.httpServer.address().port}${base}`;
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome' });
  const context = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });
  await context.addInitScript(({ notesAt, levelsAt, voicesAt, cpuAt, count }) => {
    const Worklet = window.AudioWorkletNode;
    window.trackNodes = [];
    window.testUnderrunEvents = 0;
    Object.defineProperty(AudioContext.prototype, 'playbackStats', {
      configurable: true,
      get: () => ({ underrunEvents: window.testUnderrunEvents }),
    });
    window.AudioWorkletNode = class extends Worklet {
      constructor(ctx, ...args) {
        super(ctx, ...args);
        const primary = window.trackNodes.length === 0;
        const info = { ctx, notes: {}, voices: 0 };
        window.trackNodes.push(info);
        this.port.addEventListener('message', ({ data }) => {
          if (!(data instanceof ArrayBuffer) || !data.byteLength) return;
          const block = new Float32Array(data);
          if (window.testTrackCpu !== undefined) block[cpuAt] = primary ? 3 : window.testTrackCpu;
          info.voices = block[voicesAt];
          const frame = new Float64Array(data, 0, 1)[0];
          for (let i = 0; i < count; i++) {
            const note = block[notesAt + i];
            if (note >= 0 && block[levelsAt + i] > 0) info.notes[note] ??= frame;
          }
        });
      }
    };
  }, {
    notesAt: telemetryAt + TEL.voiceNote, levelsAt: telemetryAt + TEL.voiceLevel,
    voicesAt: telemetryAt + TEL.voicesActive, cpuAt, count: TEL_COUNT.voiceNote,
  });
  const p = await context.newPage();
  p.setDefaultTimeout(12000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.stack));
  const button = (name) => p.getByRole('button', { name, exact: true });
  const open = async () => {
    if (!await button('Arrangement').isVisible()) await button('Playback').tap();
    await button('Arrangement').tap();
    await p.getByRole('region', { name: 'Arrangement', exact: true }).waitFor();
  };
  const addNote = async (track, key) => {
    await button(`${track}, empty bar 1`).tap();
    await button('New clip').tap();
    await button('Draw').tap();
    const roll = p.getByRole('application', { name: /^Clip 1:/ }).locator('canvas');
    await roll.scrollIntoViewIfNeeded();
    const point = await roll.evaluate((canvas, note) => {
      const { height } = canvas.getBoundingClientRect();
      const rows = Number(canvas.dataset.rows);
      return { x: 8, y: (Number(canvas.dataset.low) + rows - note - 0.5) * height / rows };
    }, key);
    await roll.tap({ position: point });
    await p.getByRole('application', { name: /^Clip 1: 1 notes/ }).waitFor();
    await button('Timeline').tap();
  };

  await p.goto(url);
  await open();
  assert.equal(await button('Play from bar 5').count(), 0);
  await addNote('Synth 1', 60);
  await addNote('Synth 2', 67);
  assert.equal(await p.evaluate(async () => {
    const api = window.__synth;
    api.synth.clips.edit(0, (clip) => {
      clip.notes = [{ key: 72, start: 0, length: 1, velocity: 0.8, chance: 1, bend: 0 }];
    });
    api.setPlain('clip.enable', 1);
    api.synth.drums.enable(true);
    return api.synth.drums.prepare();
  }), true);
  await p.waitForFunction(() => window.trackNodes.every((node) => !node.voices));
  await p.evaluate(() => window.trackNodes.forEach((node) => { node.notes = {}; }));
  await button('Play arrangement').tap();
  await p.waitForFunction(() => window.trackNodes.some((node) => node.notes[60] !== undefined) &&
    window.trackNodes.some((node) => node.notes[67] !== undefined));
  const sameClock = await p.evaluate(() => {
    const a = window.trackNodes.find((node) => node.notes[60] !== undefined);
    const b = window.trackNodes.find((node) => node.notes[67] !== undefined);
    return a !== b && a.ctx === b.ctx && Math.abs(a.notes[60] - b.notes[67]) <= 1024;
  });
  assert.ok(sameClock);
  assert.equal(await p.evaluate(() => window.trackNodes[0].notes[72]), undefined);
  assert.equal(await p.evaluate(() => window.__synth.getPlain('clip.enable')), 1);
  await button('Stop arrangement').tap();
  await p.waitForFunction(() => !window.__synth.synth.playing);
  console.log('PASS two independent synth nodes play different clips on the same audio clock');

  await button('Duplicate').tap();
  await button('Synth 2, Clip 1, bar 2').waitFor();
  await button('Move clip').tap();
  await button('Synth 1, empty bar 3').tap();
  await button('Synth 1, Clip 1, bar 3').waitFor();
  await button('Mute').tap();
  assert.equal(await button('Mute').getAttribute('aria-pressed'), 'true');
  await p.setViewportSize({ width: 700, height: 800 });
  await button('Play from bar 8').waitFor();
  await button('Add track').tap();
  await p.getByLabel('Track name', { exact: true }).fill('Pads');
  await p.getByLabel('Track name', { exact: true }).press('Tab');
  await button('Select Pads').waitFor();
  await button('Use current sound').tap();
  await p.waitForFunction(() => JSON.parse(localStorage.getItem('hummingbird.arrangement')).tracks
    .some((track) => track.name === 'Pads' && track.sound.patch));
  await button('Remove track').tap();
  assert.equal(await button('Select Pads').count(), 0);
  await button('Undo').tap();
  await button('Select Pads').waitFor();
  for (let i = 4; i <= 8; i++) {
    await button('Add track').tap();
    await button(`Select Synth ${i}`).waitFor();
  }
  assert.equal(await button('Add track').isDisabled(), true);
  const extraNotes = [['Pads', 61], ['Synth 4', 62], ['Synth 5', 63], ['Synth 6', 64], ['Synth 7', 65], ['Synth 8', 66]];
  for (const [track, key] of extraNotes) await addNote(track, key);
  await button('Exit full screen').tap();
  await p.evaluate(() => navigator.serviceWorker.ready);
  await p.reload();
  await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await p.reload();
  await open();
  await button('Synth 1, Clip 1, bar 3').waitFor();
  await button('Synth 2, Clip 1, bar 1').waitFor();
  await button('Select Pads').waitFor();
  await button('Synth 8, Clip 1, bar 1').waitFor();
  assert.equal(await button('Add track').isDisabled(), true);
  await button('Play arrangement').tap();
  const notes = [60, 67, ...extraNotes.map(([, key]) => key)];
  await p.waitForFunction((keys) => {
    const sources = keys.map((key) => window.trackNodes.find((node) => node.notes[key] !== undefined));
    if (sources.some((node) => !node)) return false;
    const frames = keys.map((key, index) => sources[index].notes[key]);
    return new Set(sources).size === keys.length && sources.every((node) => node.ctx === sources[0].ctx)
      && Math.max(...frames) - Math.min(...frames) <= 1024;
  }, notes);
  const meter = p.getByRole('meter', { name: 'Arrangement audio load' });
  await p.evaluate(() => { window.testTrackCpu = 12; });
  await meter.and(p.locator('[data-warning="high"]')).waitFor();
  await p.waitForFunction(() => document.querySelector('.hb-audio-load')?.getAttribute('aria-valuenow') === '99');
  await button('Exit full screen').tap();
  assert.equal(await p.evaluate(() => window.__synth.synth.playing), true);
  await meter.and(p.locator('[data-warning="high"]')).waitFor();
  await open();
  await p.evaluate(() => { window.testTrackCpu = 1; });
  await meter.and(p.locator(':not([data-warning])')).waitFor();
  assert.equal(await meter.getAttribute('aria-valuenow'), '11');
  await p.evaluate(() => { window.testUnderrunEvents++; });
  await meter.and(p.locator('[data-warning="dropout"]')).waitFor();
  await button('Stop arrangement').tap();
  await meter.waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
  console.log('PASS phone and foldable editing, eight synchronized tracks after offline reload, and aggregate load and dropout warnings');
} finally {
  await browser?.close();
  await server?.close();
}
