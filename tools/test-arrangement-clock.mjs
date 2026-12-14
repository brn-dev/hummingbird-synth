#!/usr/bin/env node
// Use a local production build or point HB_SITE at a deployed build.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { CmdWriter, DEBUG, TEL, TEL_COUNT } from '../web/src/gen/protocol.ts';

const base = process.env.HB_BASE_PATH ?? '/';
const server = process.env.HB_SITE ? null : await preview({ base, preview: { host: '127.0.0.1', port: 0 } });
const url = process.env.HB_SITE ?? `http://127.0.0.1:${server.httpServer.address().port}${base}`;
const fields = [TEL.playing, TEL.beat, TEL.peakL, TEL.voiceNote, TEL.voiceLevel, TEL.clipPos].map((n) => 8 + n);
const makeNote = (start, key) => ({ start, key, length: 0.2, velocity: 0.8, chance: 1, bend: 0 });
const project = {
  version: 1, bpm: 120, loop: true,
  tracks: [
    { id: 'one', name: 'Lead', volume: 0.7, mute: false, sound: { preset: 'factory:Init', name: 'Init' },
      clips: [{ id: 'notes', name: 'Notes', start: 0, bars: 2, notes: [makeNote(0, 60), makeNote(1, 64)] }] },
    { id: 'two', name: 'Bass', volume: 0.7, mute: false, sound: { preset: 'factory:Init', name: 'Init' }, clips: [] },
  ],
};

async function open(browser) {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });
  await context.addInitScript(({ project, fields, count }) => {
    localStorage.setItem('hummingbird.arrangement', JSON.stringify(project));
    const [playingAt, beatAt, peakAt, notesAt, levelAt, positionAt] = fields;
    const Worklet = window.AudioWorkletNode;
    window.clockNodes = [];
    window.AudioWorkletNode = class extends Worklet {
      constructor(ctx, ...args) {
        super(ctx, ...args);
        const info = { ctx, port: this.port, clocks: [], samples: [], notes: {}, traps: 0, disposed: false };
        const root = window.clockNodes.length === 0;
        window.clockNodes.push(info);
        const send = this.port.postMessage.bind(this.port);
        this.port.postMessage = (message, ...rest) => {
          if (message.t === 'clock') {
            info.clocks.push(message.anchor);
            if (root && message.anchor.playing && window.cancelNextClock) {
              window.cancelNextClock = false;
              queueMicrotask(() => window.__synth.synth.transport(false));
            }
          }
          send(message, ...rest);
        };
        this.port.addEventListener('message', ({ data }) => {
          if (!(data instanceof ArrayBuffer)) {
            if (data.t === 'trap') info.traps++;
            if (data.t === 'disposed') info.disposed = true;
            return;
          }
          if (!data.byteLength) return;
          const block = new Float32Array(data);
          const frame = new Float64Array(data, 0, 1)[0];
          info.samples.push({ frame, beat: block[beatAt], playing: block[playingAt] > 0.5, peak: block[peakAt], position: block[positionAt] });
          if (info.samples.length > 200) info.samples.shift();
          for (let i = 0; i < count; i++) {
            const note = block[notesAt + i];
            if (note >= 0 && block[levelAt + i] > 0) info.notes[note] ??= frame;
          }
        });
      }
    };
  }, { project, fields, count: TEL_COUNT.voiceNote });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const button = (name) => page.getByRole('button', { name, exact: true });
  await page.goto(url);
  await button('Playback').tap();
  await button('Arrangement').tap();
  await page.waitForFunction(() => window.clockNodes.length >= 2 && window.clockNodes.every((n) => n.samples.length > 0));
  return { context, page, button };
}

async function linkedDownbeat(browser) {
  const { context, page, button } = await open(browser);
  try {
    await button('Play arrangement').evaluate((play) => {
      const link = window.__synth.synth.link;
      link.setOn(true);
      if (!link.linked || link.keeping) throw new Error('Expected to start playback during Link election');
      play.click();
    });
    await page.waitForFunction(() => window.clockNodes[1].notes[64] !== undefined);
    await button('Stop arrangement').waitFor();
    const startsTogether = await page.evaluate(() => {
      const [root, track] = window.clockNodes;
      const playIndex = root.clocks.findIndex((a) => a.playing);
      return playIndex > 0 && root.clocks.slice(0, playIndex).some((a) => !a.playing) &&
        track.notes[60] < track.notes[64] && root.clocks[playIndex].frame === track.clocks.find((a) => a.playing)?.frame;
    });
    assert.ok(startsTogether, 'Link forwards its actual anchor and preserves the first note');
    await page.evaluate(() => window.__synth.synth.transport(false));
    await button('Play arrangement').waitFor();
    assert.ok(await page.evaluate(() => window.clockNodes.every((n) => !n.samples.at(-1)?.playing)));
  } finally { await context.close(); }
}

async function localTransport(browser) {
  const { context, page, button } = await open(browser);
  try {
    await page.evaluate(async () => {
      const drums = window.__synth.synth.drums;
      drums.clear();
      drums.setBars(1);
      drums.toggleStep(0, 0, false);
      drums.enable(true);
      await drums.prepare();
    });
    await button('Play from bar 2').tap();
    await button('Play arrangement').tap();
    await page.waitForFunction(() => window.clockNodes[0].samples.at(-1)?.beat > 4.3);
    assert.ok(await page.evaluate(() => window.clockNodes[0].samples
      .some((s) => s.playing && s.beat >= 4 && s.beat < 4.25 && s.peak > 0.001)), 'drum downbeat plays when seeking to bar two');

    const bpm = page.getByRole('spinbutton', { name: 'Arrangement tempo' });
    await bpm.fill('120.4');
    await bpm.press('Tab');
    await page.waitForFunction(() => window.clockNodes.every((n) => n.samples.at(-1)?.beat > 5.25));
    const rates = await page.evaluate(() => window.clockNodes.map((n) => {
      const latest = n.samples.at(-1);
      const earlier = n.samples.at(-12);
      return (latest.beat - earlier.beat) * 60 * n.ctx.sampleRate / (latest.frame - earlier.frame);
    }));
    assert.ok(rates.every((r) => Math.abs(r - 120.4) < 0.01), `fractional tempo at both engines: ${rates}`);
    await button('Undo').tap();
    assert.equal(await bpm.inputValue(), '120');
    await page.waitForFunction(() => window.clockNodes.every((n) => {
      const latest = n.samples.at(-1);
      const earlier = n.samples.at(-12);
      const rate = (latest.beat - earlier.beat) * 60 * n.ctx.sampleRate / (latest.frame - earlier.frame);
      return Math.abs(rate - 120) < 0.01;
    }), null, { timeout: 2000 });

    await page.evaluate(() => window.__synth.synth.transport(true));
    await page.waitForFunction(() => window.clockNodes.every((n) => {
      const sample = n.samples.at(-1);
      return sample?.playing && sample.beat < 0.3;
    }), null, { timeout: 1000 });

    const debug = new CmdWriter(256);
    debug.debug(0, DEBUG.Trap, 1);
    await page.evaluate((bytes) => window.clockNodes[1].port.postMessage({ t: 'cmd', b: new Uint8Array(bytes).buffer }), [...new Uint8Array(debug.take()[0])]);
    await page.waitForFunction(() => {
      const [root, track] = window.clockNodes;
      const r = root.samples.at(-1);
      const t = track.samples.at(-1);
      return track.traps > 0 && t?.playing && Math.abs(r.beat - t.beat) < 0.12;
    });

    await button('Stop arrangement').tap();
    await button('Play arrangement').waitFor();
    await page.evaluate(() => { window.cancelNextClock = true; });
    await button('Play arrangement').tap();
    await page.waitForFunction(() => !window.cancelNextClock);
    await button('Play arrangement').waitFor();
    assert.ok(await page.evaluate(() => window.clockNodes.every((n) => !n.samples.at(-1)?.playing)));

    await button('Exit full screen').tap();
    await page.waitForFunction(() => window.clockNodes.slice(1).every((n) => n.disposed));
  } finally { await context.close(); }
}

async function liveEdits(browser) {
  const { context, page, button } = await open(browser);
  try {
    await button('Play from bar 2').tap();
    await button('Play arrangement').tap();
    await page.waitForFunction(() => window.clockNodes[0].samples.at(-1)?.beat > 8.1);
    await button('Bass, empty bar 2').tap();
    await page.waitForFunction(() => window.clockNodes[2]?.samples.length >= 2);
    assert.equal(await page.evaluate(() => window.clockNodes[2].samples.at(-1).playing), false);
    await button('New clip').tap();
    await button('Draw').tap();
    await page.getByRole('application', { name: /^Clip 1:/ }).locator('canvas').tap();
    await page.waitForFunction(() => window.clockNodes[2].samples.at(-1)?.playing);
    await button('Timeline').tap();
    await button('Lead, Notes, bar 1').tap();
    await button('Duplicate').tap();
    await button('Lead, Notes, bar 3').waitFor();
    await page.waitForFunction(() => {
      const [root, lead, bass] = window.clockNodes.map((n) => n.samples.at(-1));
      // This was an eight-beat loop until the edit. The newly joined track
      // should advance its clip position across beat eight along with Lead.
      return root.beat > 8 && lead.position > 8 && bass.position > 8 && Math.abs(lead.position - bass.position) < 0.12;
    });
  } finally { await context.close(); }
}

async function retryAudio(browser) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    let first = true;
    await page.route(/\/engine(?:-[\w-]+)?\.wasm(?:\?.*)?$/, async (route) => {
      if (!first) return route.continue();
      first = false;
      await route.fulfill({
        status: 200, contentType: 'application/wasm', headers: { 'cache-control': 'no-store' },
        body: 'invalid test wasm',
      });
    });
    const button = (name) => page.getByRole('button', { name, exact: true });
    await page.goto(url);
    await button('Enable audio').click();
    await button('Retry audio').waitFor();
    await button('Retry audio').click();
    await page.waitForFunction(() => window.__synth.synth.status === 'running');
  } finally { await context.close(); }
}

let browser;
try {
  browser = await chromium.launch({ channel: 'chrome' });
  await linkedDownbeat(browser);
  console.log('PASS play during Link election, linked downbeat, and shared transport stop');
  await localTransport(browser);
  console.log('PASS bar-two drum downbeat, fractional tempo and Undo, restart, recovery, pending stop, and worklet disposal');
  await liveEdits(browser);
  console.log('PASS joining a previously idle track and retaining phase on live loop extension');
  await retryAudio(browser);
  console.log('PASS rejecting invalid WASM and retrying audio startup successfully');
} finally {
  await browser?.close();
  await server?.close();
}
