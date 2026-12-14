#!/usr/bin/env node
// Run against the local build or point HB_SITE at a deployed build. Set HB_SHOTS to save the main layouts.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';

const base = process.env.HB_BASE_PATH ?? '/';
const server = process.env.HB_SITE ? null : await preview({ base, preview: { host: '127.0.0.1', port: 0 } });
const url = process.env.HB_SITE ?? `http://127.0.0.1:${server.httpServer.address().port}${base}`;
let browser;
const pageErrors = [];
const shotDir = process.env.HB_SHOTS;
const assertNear = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.001, `${actual} ≈ ${expected}`);
const button = (p, name) => p.getByRole('button', { name, exact: true });
const param = (p, key) => p.locator(`.hb-stage [data-param="${key}"]`).first();
const mod = (p) => p.getByRole('region', { name: 'Modulation dock' });
const value = (p, key) => p.evaluate((k) => window.__synth.getParam(k), key);
const held = (p) => p.evaluate(() => window.__synth.synth.heldNotes.length);
const workspaceNames = { design: 'Sound Design', effects: 'Effects', performance: 'Performance', modulation: 'Modulation', sequence: 'Sequencer' };
const workspaceMenu = (p) => p.getByRole('dialog', { name: 'Open a workspace' });
async function workspace(p, value) {
  await button(p, 'Workspace').tap();
  await workspaceMenu(p).getByRole('button', { name: workspaceNames[value], exact: true }).tap();
}
const chooseModule = (p, value) => p.getByLabel('Module', { exact: true }).selectOption(value);
const warp = (p) => p.locator('.osc summary', { hasText: /^Warp$/ });
function wavetable() {
  const frames = 2048;
  const wav = Buffer.alloc(44 + frames * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(44100, 24);
  wav.writeUInt32LE(88200, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++) wav.writeInt16LE(Math.round(18000 * Math.sin(i / frames * Math.PI * 2)), 44 + i * 2);
  return wav;
}
async function pinParam(p, key) {
  const control = param(p, key).locator('..');
  const pinned = control.getByRole('button', { name: /^Unpin / });
  if (await pinned.count()) await pinned.click();
  await control.getByRole('button', { name: /^Pin / }).click();
}

async function open(context) {
  const p = await context.newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', (error) => pageErrors.push(error.stack ?? error.message));
  await p.goto(url);
  await p.locator('.hb-cell').first().waitFor();
  return p;
}

async function enable(p) {
  const start = button(p, 'Enable audio');
  if (await start.count()) await start.click();
  await button(p, 'Audio on').waitFor();
  await p.waitForFunction(() => window.__synth.stats().state === 'running');
}

async function assertLayout(p, width, layout, count) {
  await p.waitForFunction((wanted) => document.querySelector('.hb').dataset.layout === wanted, layout);
  const metric = await p.locator('.hb').evaluate((el) => ({
    width: el.scrollWidth, pageWidth: document.documentElement.scrollWidth,
    count: el.querySelectorAll('.hb-cell').length,
  }));
  assert.ok(metric.width <= width + 1 && metric.pageWidth <= width + 1, JSON.stringify(metric));
  assert.equal(metric.count, count);
}

try {
  browser = await chromium.launch({ channel: process.env.HB_BROWSER_CHANNEL || 'chrome', headless: true });
  if (shotDir) await mkdir(shotDir, { recursive: true });
  for (const [width, height, layout, count, shot] of [
    [320, 640, 'compact', 1], [360, 800, 'compact', 1, 'compact'], [412, 915, 'compact', 1],
    [700, 800, 'expanded', 1, 'expanded'], [800, 700, 'expanded', 1], [820, 1100, 'expanded', 1],
    [1366, 768, 'desktop', 3, 'desktop'], [1920, 1080, 'desktop', 3],
  ]) {
    const touch = layout !== 'desktop';
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    const p = await open(context);
    await assertLayout(p, width, layout, count);
    if (touch) {
      assert.equal(await mod(p).isVisible(), false);
      assert.equal(await p.getByRole('group', { name: 'Keyboard', exact: true }).isVisible(), false);
      assert.equal(await p.locator('.osc [role="slider"]:visible').count(), 6);
      assert.ok((await p.locator('.hb-stage').boundingBox()).height >= height * 0.65);
    }
    if (shotDir && shot) {
      await p.waitForFunction(() => !!window.__synth.synth.tables.osc[0]);
      await p.evaluate(() => document.fonts.ready);
      await p.waitForTimeout(140);
      await p.screenshot({ path: path.join(shotDir, `hummingbird-${shot}.png`) });
    }
    await context.close();
  }
  console.log('PASS eight viewports, mobile editing space, and collapsed controls');
  if (process.env.HB_SHOTS_ONLY) process.exitCode = 0;
  else {
    const recovering = await browser.newContext({
      viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: true, serviceWorkers: 'block',
    });
    const recoveryPage = await open(recovering);
    const effectsChunk = '**/assets/FxPage-*.js';
    await recoveryPage.route(effectsChunk, (route) => route.fulfill({ status: 404 }));
    await recoveryPage.evaluate(async () => {
      await window.__synth.synth.restoreSession();
      window.__synth.setPlain('global.bpm', 137);
    });
    await chooseModule(recoveryPage, 'effects');
    await button(recoveryPage, 'Reload app').waitFor();
    await recoveryPage.unroute(effectsChunk);
    await Promise.all([
      recoveryPage.waitForRequest((request) => request.isNavigationRequest() &&
        new URL(request.url()).searchParams.get('hummingbird-reload') === '1'),
      button(recoveryPage, 'Reload app').click(),
    ]);
    await recoveryPage.waitForURL(url);
    await recoveryPage.waitForFunction(() => window.__synth?.getPlain('global.bpm') === 137);
    await chooseModule(recoveryPage, 'effects');
    await recoveryPage.getByRole('combobox', { name: 'Rack preset', exact: true }).selectOption('Lo-Fi');
    assert.deepEqual(await recoveryPage.evaluate(() => window.__synth.synth.fx.chains[0].map((effect) => effect.type)), [1, 8, 5]);
    await recovering.close();
    console.log('PASS missing Effects module shows a reload action, restores the session and opens the working rack');

    const foldable = await browser.newContext({ viewport: { width: 700, height: 800 }, hasTouch: true, isMobile: true });
    const foldPage = await open(foldable);
    await chooseModule(foldPage, 'lfo');
    await foldPage.getByRole('region', { name: 'LFO panel', exact: true }).waitFor();
    await workspace(foldPage, 'design');
    await foldPage.getByRole('region', { name: 'Oscillator A panel', exact: true }).waitFor();
    await workspace(foldPage, 'modulation');
    await foldPage.getByRole('region', { name: 'LFO panel', exact: true }).waitFor();
    await workspace(foldPage, 'sequence');
    await foldPage.getByRole('region', { name: 'Piano roll panel', exact: true }).waitFor();
    for (const name of ['Arrangement', 'Drum sequencer']) {
      await button(foldPage, 'Workspace').tap();
      await workspaceMenu(foldPage).getByRole('button', { name, exact: true }).tap();
      await foldPage.getByRole('region', { name: `${name} panel`, exact: true }).waitFor();
      await button(foldPage, 'Exit full screen').tap();
      await foldPage.getByRole('region', { name: 'Piano roll panel', exact: true }).waitFor();
    }
    // Older versions saved the last browsed panel. The default view leaves that layout intact.
    await workspace(foldPage, 'design');
    await foldPage.evaluate(() => {
      const key = 'hummingbird.workspaces';
      const data = JSON.parse(localStorage.getItem(key));
      const design = data.workspaces.find((item) => item.id === 'design');
      design.layouts.expanded.panels[0] = 'lfo';
      design.mobileSplit = true;
      localStorage.setItem(key, JSON.stringify(data));
    });
    await foldPage.reload();
    await foldPage.getByRole('region', { name: 'LFO panel', exact: true }).waitFor();
    await button(foldPage, 'Workspace').tap();
    await button(foldPage, 'Open default panels').tap();
    await foldPage.getByRole('region', { name: 'Oscillator A panel', exact: true }).waitFor();
    assert.equal(await foldPage.getByLabel('Second module', { exact: true }).inputValue(), 'filter1');
    assert.equal(await foldPage.evaluate(() => JSON.parse(localStorage.getItem('hummingbird.workspaces')).workspaces
      .find((item) => item.id === 'design').layouts.expanded.panels[0]), 'lfo');
    await button(foldPage, 'Workspace').focus();
    await foldPage.keyboard.press('Enter');
    await workspaceMenu(foldPage).waitFor();
    await foldPage.keyboard.press('Escape');
    await workspaceMenu(foldPage).waitFor({ state: 'hidden' });
    assert.equal(await button(foldPage, 'Workspace').evaluate((element) => element === document.activeElement), true);

    const oscillator = foldPage.getByRole('region', { name: 'Oscillator A panel', exact: true });
    await oscillator.locator('input[accept=".wav,audio/wav"]').setInputFiles({
      name: 'drawing-preview.wav', mimeType: 'audio/wav', buffer: wavetable(),
    });
    await foldPage.waitForFunction(() => window.__synth.synth.tables.osc[0]?.name === 'drawing-preview');
    await foldPage.evaluate(() => {
      window.__synth.setPlain('osc.a.warp1_mode', 47); // Hard Clip: the edited trace should reach full scale in 2D.
      window.__synth.setPlain('osc.a.warp1_amount', 1);
    });
    await oscillator.getByRole('button', { name: "Edit Osc A's wavetable", exact: true }).tap();
    const editor = foldPage.getByRole('region', { name: 'Wavetable editor panel', exact: true });
    await button(editor, 'Edit graph').tap();
    const frame = editor.locator('canvas.frame-view');
    await frame.scrollIntoViewIfNeeded();
    const touchDraw = await foldable.newCDPSession(foldPage);
    const drawStroke = async (y) => {
      const box = await frame.boundingBox();
      const point = (fraction) => ({ x: box.x + box.width * fraction, y: box.y + box.height * y });
      await touchDraw.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(0.15)] });
      for (const x of [0.35, 0.55, 0.75, 0.85]) {
        await touchDraw.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(x)] });
      }
      await touchDraw.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const verifyWave = (mode, expectedY) => foldPage.waitForFunction(({ mode, expectedY }) => {
      const display = document.querySelector(`button[aria-label^="Osc A wavetable display (${mode})"] canvas`);
      if (!display) return false;
      const x = Math.round(display.width * (mode === '2d' ? 0.5 : 0.39));
      const y = Math.round(display.height * (expectedY - 0.035));
      const pixels = display.getContext('2d').getImageData(x, y, 1, Math.ceil(display.height * 0.07)).data;
      // The teal trace is opaque. The grid, stacked background waves and fill are translucent.
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 1] - pixels[i] > 45 && pixels[i + 3] > 230) return true;
      }
      return false;
    }, { mode, expectedY });
    await verifyWave('2d', 0.5);
    await drawStroke(0.25);
    await foldPage.waitForFunction(() => window.__synth.synth.tables.osc[0].frames[1024] > 0.45);
    await verifyWave('2d', 0.08);
    await oscillator.getByRole('button', { name: /^Osc A wavetable display/ }).click();
    await verifyWave('3d', 0.62);
    await drawStroke(0.75);
    await foldPage.waitForFunction(() => window.__synth.synth.tables.osc[0].frames[1024] < -0.45);
    await verifyWave('3d', 0.82);
    await button(editor, 'Done').click();
    await frame.waitFor({ state: 'detached' });
    await verifyWave('3d', 0.82);
    console.log('PASS oscillator 2D and 3D redraw after touch drawing a wavetable and closing its editor');
    await foldable.close();
    console.log('PASS workspace reselection, default-panel recovery, and direct arrangement and drum links');

    const context = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });
    await context.addInitScript(() => {
      const key = 'hummingbird.drums';
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, JSON.stringify({
        kitId: 'dubstep', bars: 2, sounds: ['dist-kick', 'preview-fat-snare', 'dist-clap', 'dist-closed', 'dist-open', 'dist-tom'],
      }));
    });
    const p = await open(context);
    await enable(p);
    const stage = p.locator('.hb-stage');
    const body = stage.locator('.hb-panelbody');
    const normalTop = (await stage.boundingBox()).y;
    await button(p, 'Full screen Oscillator A').tap();
    assert.ok((await stage.boundingBox()).y < normalTop - 60);
    assert.equal(await p.locator('.hb-header').isVisible(), false);
    assert.equal(await button(p, 'Workspace').isVisible(), false);
    assert.equal(await p.locator('.hb-footer').isVisible(), false);
    await button(p, 'Keys').tap();
    await p.getByRole('group', { name: 'Keyboard', exact: true }).waitFor();
    await button(p, 'Exit full screen').tap();
    assert.equal(await p.locator('.hb-header').isVisible(), true);
    assert.equal(await p.getByRole('group', { name: 'Keyboard', exact: true }).isVisible(), true);
    await p.getByRole('navigation', { name: 'Playing and modulation' }).getByRole('button', { name: 'Keys' }).tap();
    assert.equal(await p.getByRole('group', { name: 'Keyboard', exact: true }).isVisible(), false);
    console.log('PASS phone full screen and optional keyboard, with workspace restored on exit');

    const touch = await context.newCDPSession(p);
    const dispatch = (type, points) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    const point = async (target, id, y = 0.85) => {
      await target.scrollIntoViewIfNeeded();
      const r = await target.boundingBox();
      return { x: r.x + r.width / 2, y: r.y + r.height * y, id };
    };
    const later = (key, n) => p.evaluate(({ key, n }) => window.__synth.setParam(key, n), { key, n });
    const key = 'osc.a.wt_pos';
    await later(key, 0.3);
    await warp(p).tap();
    await body.evaluate((element) => { element.scrollTop = 0; });
    const dialPoint = await point(param(p, key), 1, 0.4);
    const swipeUp = async (from) => {
      await dispatch('touchStart', [from]);
      for (const distance of [16, 36, 64, 96]) await dispatch('touchMove', [{ ...from, y: from.y - distance }]);
      await dispatch('touchEnd', []);
    };
    await swipeUp(dialPoint);
    await p.waitForFunction(() => document.querySelector('.hb-panelbody').scrollTop > 25);
    assertNear(await value(p, key), 0.3);
    const bounds = await body.boundingBox();
    // Let Chrome settle any momentum, then start the next swipe in the control-free lane.
    await p.waitForFunction(async () => {
      const element = document.querySelector('.hb-panelbody');
      const old = element.scrollTop;
      await new Promise((resolve) => setTimeout(resolve, 80));
      return old === element.scrollTop;
    });
    await body.evaluate((element) => { element.scrollTop = 0; });
    await swipeUp({ x: bounds.x + bounds.width - 9, y: bounds.y + bounds.height - 65, id: 2 });
    await p.waitForFunction(() => document.querySelector('.hb-panelbody').scrollTop > 25);
    assertNear(await value(p, key), 0.3);
    console.log('PASS vertical swipes on a knob and in the scroll lane leave the value alone');

    await pinParam(p, 'osc.a.wt_pos');
    if (!(await p.locator('.osc .disclosure[open]').count())) await warp(p).tap();
    await pinParam(p, 'osc.a.warp1_amount');
    await chooseModule(p, 'filter1');
    await pinParam(p, 'filter.1.cutoff');
    await workspace(p, 'effects');
    await p.getByLabel('Add an effect', { exact: true }).selectOption({ label: 'Distortion' });
    await button(p, 'Edit Distortion 1').click();
    const drive = p.locator('[data-param^="fx.distortion.1."][data-param$=".drive"]').first();
    const fxKey = await drive.getAttribute('data-param');
    await drive.locator('..').getByRole('button', { name: /^Pin / }).click();
    await workspace(p, 'performance');
    for (const key of ['osc.a.wt_pos', 'osc.a.warp1_amount', 'filter.1.cutoff', fxKey]) {
      const knob = param(p, key);
      const pin = p.locator(`[data-pin="${key}"]`);
      await pin.waitFor();
      await later(key, 0.3);
      assert.equal(await knob.getAttribute('aria-valuenow'), '30');
      await knob.focus();
      await p.keyboard.press('End');
      assertNear(await value(p, key), 1);
    }
    console.log('PASS wavetable position, FM warp, cutoff and effect pin round-trip');

    await workspace(p, 'design');
    await chooseModule(p, 'a');
    await warp(p).tap();
    await p.locator('[data-param="osc.a.warp1_mode"]').selectOption({ label: 'FM <- B' });
    await button(p, 'Modulation').tap();
    await p.getByLabel('Modulation source', { exact: true }).selectOption({ label: 'LFO 1' });
    await button(mod(p), 'Edit source').tap();
    await button(mod(p), 'Full screen').tap();
    await stage.getByRole('img', { name: 'LFO 1 shape' }).waitFor();
    assert.equal(await mod(p).isVisible(), false);
    await button(p, 'Exit full screen').tap();
    await button(mod(p), 'Hide editor').tap();
    await button(mod(p), 'Assign').click();
    await param(p, 'osc.a.warp1_amount').tap();
    const depth = mod(p).getByRole('slider', { name: /^Depth for / });
    await depth.fill('33');
    await button(mod(p), 'Pin depth').click();
    await chooseModule(p, 'filter1');
    await param(p, 'filter.1.cutoff').click();
    await workspace(p, 'effects');
    await button(p, 'Edit Distortion 1').click();
    await param(p, fxKey).click();
    const routes = await p.evaluate(() => window.__synth.matrix());
    assert.deepEqual(routes.map((r) => [r.dest, r.source]), [['osc.a.warp1_amount', 'LFO 1'], ['filter.1.cutoff', 'LFO 1'], [fxKey, 'LFO 1']]);
    assertNear(routes[0].amount, 0.33);
    await button(mod(p), 'Cancel').click();
    console.log('PASS persistent LFO assignment across oscillator, filter and effect');

    await workspace(p, 'performance');
    const pinnedDepth = p.locator('[data-pin="LFO 1 → osc.a.warp1_amount"] input');
    assert.equal(await pinnedDepth.inputValue(), '33');
    await pinnedDepth.fill('29');
    assertNear((await p.evaluate(() => window.__synth.matrix()))[0].amount, 0.29);
    const c = await point(p.locator('.keyboard [data-note="60"]'), 1);
    const e = await point(p.locator('.keyboard [data-note="64"]'), 2);
    const cut = p.locator('[data-pin="filter.1.cutoff"] [role="slider"]');
    await cut.scrollIntoViewIfNeeded();
    const d = await point(cut, 3, 0.45);
    await later('filter.1.cutoff', 0.4);
    await dispatch('touchStart', [c, e]);
    await p.waitForFunction(() => window.__synth.synth.heldNotes.length === 2);
    await p.waitForFunction(() => window.__synth.telemetry().voicesActive >= 2 && window.__synth.telemetry().peakL > 0);
    await dispatch('touchStart', [c, e, d]);
    await dispatch('touchMove', [c, e, { ...d, x: d.x + 22 }]);
    await p.waitForFunction(() => window.__synth.getParam('filter.1.cutoff') > 0.4);
    assert.equal(await held(p), 2);
    await dispatch('touchCancel', []);
    await p.waitForFunction(() => window.__synth.synth.heldNotes.length === 0);
    console.log('PASS two sounding notes and third-finger editing, plus touch cancellation');

    await p.evaluate(() => {
      const s = window.__synth;
      s.synth.clips.edit(0, (c) => c.notes.push({ start: 0, length: 1, key: 60, velocity: 0.75, chance: 1, bend: 0 }));
      s.setPlain('clip.enable', 1);
      s.setPlain('clip.loop', 1);
      s.seq.play(true);
      window.originalAudio = s.synth.host.ctx;
      window.originalWorklet = s.synth.host.node;
    });
    await p.waitForFunction(() => window.__synth.seq.state().playing);
    const startBeat = await p.evaluate(() => window.__synth.seq.state().beat);
    for (const [width, height, layout, panels] of [[700, 800, 'expanded', 1], [1366, 768, 'desktop', 3], [360, 800, 'compact', 1]]) {
      await p.setViewportSize({ width, height });
      await assertLayout(p, width, layout, panels);
    }
    await p.waitForFunction((before) => window.__synth.seq.state().beat > before, startBeat);
    assert.ok(await p.evaluate(() => window.originalAudio === window.__synth.synth.host.ctx && window.originalWorklet === window.__synth.synth.host.node));
    assert.equal((await p.evaluate(() => window.__synth.matrix())).length, 3);
    await p.evaluate(() => window.__synth.seq.play(false));
    console.log('PASS transport and same audio engine through fold/unfold/desktop transitions');

    await workspace(p, 'effects');
    await button(p, 'Remove Distortion 1').click();
    await p.getByLabel('Add an effect', { exact: true }).selectOption({ label: 'Distortion' });
    await workspace(p, 'performance');
    await p.locator(`[data-pin="${fxKey}"]`).getByText('Effect unavailable', { exact: true }).waitFor();
    console.log('PASS a recycled effect instance does not inherit the removed effect’s pin');

    await button(p, 'Layout').click();
    await button(p, 'New workspace').click();
    await p.getByLabel('Workspace name', { exact: true }).fill('Fold lab');
    await p.getByLabel('Workspace name', { exact: true }).press('Tab');
    await p.getByLabel('Edit layout for').selectOption({ label: 'Expanded' });
    await button(p, 'Move panel 2 earlier').click();
    await p.getByLabel('Editor panel 2').selectOption({ label: 'Quick Edit' });
    await p.getByRole('region', { name: 'Workspace editor' }).getByRole('button', { name: 'Done' }).click();
    await p.evaluate(() => window.__synth.synth.saveSession());
    await p.reload();
    await p.getByRole('main', { name: 'Fold lab' }).waitFor();
    await p.setViewportSize({ width: 700, height: 800 });
    await assertLayout(p, 700, 'expanded', 1);
    assert.equal(await p.getByLabel('Module', { exact: true }).inputValue(), 'filter1');
    await button(p, 'Split').tap();
    await assertLayout(p, 700, 'expanded', 2);
    assert.equal(await p.getByLabel('Second module', { exact: true }).inputValue(), 'pins');
    await button(p, 'Full screen Quick Edit').tap();
    await assertLayout(p, 700, 'expanded', 1);
    await p.getByRole('region', { name: 'Quick Edit panel', exact: true }).waitFor();
    await button(p, 'Exit full screen').tap();
    await assertLayout(p, 700, 'expanded', 2);
    await p.reload();
    await assertLayout(p, 700, 'expanded', 2);
    await button(p, 'Split').tap();
    await assertLayout(p, 700, 'expanded', 1);
    console.log('PASS layout creation, panel reordering and persistence');

    await enable(p);
    await p.evaluate(() => { window.originalAudio = window.__synth.synth.host.ctx; });
    await button(p, 'Layout').click();
    await button(p, 'Classic UI').click();
    await button(p, 'Classic').waitFor();
    assert.ok(await p.evaluate(() => window.originalAudio === window.__synth.synth.host.ctx));
    await button(p, 'Classic').click();
    await p.getByRole('main', { name: 'Fold lab' }).waitFor();
    console.log('PASS shared patch and audio engine with Classic UI');

    const preset = await readFile(new URL('../tests/fixtures/patches/v3-routes.json', import.meta.url), 'utf8');
    await p.evaluate((text) => window.__synth.loadPatch(text), preset);
    await later('osc.a.wt_pos', 0.72);
    const file = await p.evaluate(() => window.__synth.savePatch());
    await later('osc.a.wt_pos', 0);
    assert.deepEqual(await p.evaluate((text) => window.__synth.loadPatch(text), file), []);
    assertNear(await value(p, 'osc.a.wt_pos'), 0.72);
    console.log('PASS upstream preset import, edit and export');

    await workspace(p, 'modulation');
    await enable(p);
    const graph = p.getByRole('img', { name: 'LFO 1 shape' }).first();
    await graph.waitFor();
    await button(p, 'Edit graph').tap();
    await button(p, 'Add').first().click();
    const box = await graph.boundingBox();
    const beforePoints = await graph.locator('.pt').count();
    await graph.tap({ position: { x: box.width * 0.62, y: box.height * 0.25 } });
    assert.equal(await graph.locator('.pt').count(), beforePoints + 1);
    await button(p, 'Finish editing').tap();
    await p.locator('[data-param="lfo.1.mode"]').first().selectOption({ label: 'Env' });
    assert.equal(await p.evaluate(() => window.__synth.getPlain('lfo.1.mode')), 2);
    await p.evaluate(() => {
      const s = window.__synth;
      s.synth.lfo.set(0, 'curve', [{ x: 0, y: -0.75, c: 0 }, { x: 0.6, y: 1, c: 0.4 }, { x: 0.94, y: 0.42, c: 0 }]);
      s.setPlain('lfo.1.bpm', 0);
      s.setPlain('lfo.1.rate', 5);
      s.setPlain('lfo.1.poly', 1);
      s.setPlain('lfo.1.phase', 0);
      s.noteOn(60);
    });
    await p.waitForFunction(() => window.__synth.telemetryAll().lfoPhase?.[0] === 1);
    assertNear(await p.evaluate(() => window.__synth.telemetryAll().lfoValue[0]), 0.42);
    await p.evaluate(() => { window.__synth.noteOff(60); window.__synth.noteOn(67); });
    await p.waitForFunction(() => window.__synth.telemetryAll().lfoPhase?.[0] < 0.9);
    await p.waitForFunction(() => window.__synth.telemetryAll().lfoPhase?.[0] === 1);
    assertNear(await p.evaluate(() => window.__synth.telemetryAll().lfoValue[0]), 0.42);
    await p.evaluate(() => window.__synth.noteOff(67));
    console.log('PASS touch curve editing and one-shot LFO hold/retrigger');

    await workspace(p, 'design');
    await chooseModule(p, 'a');
    if (await p.locator('[data-param="osc.a.type"]').inputValue() !== '0') {
      await p.locator('.osc details.more summary').tap();
      await p.locator('[data-param="osc.a.type"]').selectOption({ label: 'Wavetable' });
    }
    await p.locator('section[aria-label="Osc A"] input[accept=".wav,audio/wav"]').setInputFiles({
      name: 'fold-test.wav', mimeType: 'audio/wav', buffer: wavetable(),
    });
    await p.waitForFunction(() => window.__synth.synth.tables.osc[0]?.name === 'fold-test');
    const portable = JSON.parse(await p.evaluate(() => window.__synth.savePatch()));
    assert.ok(portable.embedded[portable.tables[0].hash]);
    await p.evaluate(() => window.__synth.synth.saveSession());
    await p.reload();
    await p.waitForFunction(() => window.__synth.synth.tables.osc[0]?.name === 'fold-test');
    console.log('PASS WAV import, embedded export and restored local asset');

    await workspace(p, 'sequence');
    await enable(p);
    await p.setViewportSize({ width: 360, height: 640 });
    await button(p, 'Keys').tap();
    const roll = p.getByRole('application', { name: /^Clip 1:/ }).locator('canvas');
    await roll.waitFor();
    await p.evaluate(() => {
      window.__synth.synth.clips.edit(0, (c) => { c.notes = []; c.length = 4; });
      window.__synth.setPlain('clip.slot', 1);
      window.__synth.setPlain('clip.enable', 0);
    });
    const rollBox = await roll.boundingBox();
    const notePos = { x: rollBox.width * 0.06, y: rollBox.height * 0.52 };
    assert.equal(await button(p, 'Scroll').getAttribute('aria-pressed'), 'true');
    await roll.tap({ position: notePos });
    assert.equal(await p.evaluate(() => window.__synth.synth.clips.clips[0].notes.length), 0);
    await button(p, 'Draw').tap();
    const rollSwipe = await point(roll, 4, 0.52);
    const scrollBefore = await body.evaluate((element) => element.scrollTop);
    await swipeUp(rollSwipe);
    await p.waitForFunction((before) => document.querySelector('.hb-panelbody').scrollTop > before + 8, scrollBefore);
    assert.equal(await p.evaluate(() => window.__synth.synth.clips.clips[0].notes.length), 0);

    const velocitySlider = p.getByRole('slider', { name: 'Velocity', exact: true }).first();
    const initialVelocity = await velocitySlider.inputValue();
    const velocityPoint = await point(velocitySlider, 5, 0.5);
    await swipeUp({ ...velocityPoint, x: velocityPoint.x - 16 });
    assert.equal(await velocitySlider.inputValue(), initialVelocity);
    await velocitySlider.locator('..').locator('.hit-area').tap({ position: { x: 16, y: 12 } });
    assert.ok(Number(await velocitySlider.inputValue()) < Number(initialVelocity));

    await p.getByLabel('Automated parameter').selectOption('osc.a.level');
    const automation = p.getByRole('slider', { name: /^Automation lane 1/ });
    const getPoints = () => p.evaluate(() => window.__synth.synth.clips.clips[0].lanes[0].points);
    const priorPoints = await getPoints();
    await swipeUp(await point(automation, 6, 0.55));
    assert.deepEqual(await getPoints(), priorPoints);
    await automation.tap();
    assert.equal((await getPoints()).length, priorPoints.length + 1);
    console.log('PASS scrolling across the piano roll, sliders, and automation leaves edits untouched');

    await p.getByRole('navigation', { name: 'Playing and modulation' }).getByRole('button', { name: 'Keys' }).tap();
    await p.setViewportSize({ width: 700, height: 800 });
    await assertLayout(p, 700, 'expanded', 1);
    const unfoldedStageHeight = (await stage.boundingBox()).height;
    await button(p, 'Full screen Piano roll').tap();
    assert.ok((await stage.boundingBox()).height > unfoldedStageHeight + 60);
    await roll.tap({ position: notePos });
    await p.waitForFunction(() => window.__synth.synth.clips.clips[0].notes.length === 1);
    await p.getByRole('application', { name: /^Clip 1:/ }).getByRole('button', { name: 'Select', exact: true }).tap();
    const selectedNote = p.getByRole('application', { name: /^Clip 1:/ }).locator('.touch-note');
    const selectedBox = await selectedNote.boundingBox();
    const originalNote = await p.evaluate(() => ({ ...window.__synth.synth.clips.clips[0].notes[0] }));
    const grab = { x: selectedBox.x + selectedBox.width / 2, y: selectedBox.y + selectedBox.height / 2, id: 8 };
    await dispatch('touchStart', [grab]);
    for (const step of [1, 2, 3]) await dispatch('touchMove', [{ ...grab, y: grab.y - selectedBox.height * step }]);
    await dispatch('touchEnd', []);
    await p.waitForFunction((key) => window.__synth.synth.clips.clips[0].notes[0]?.key === key + 3, originalNote.key);
    assert.equal(await p.evaluate(() => window.__synth.synth.clips.clips[0].notes[0].length), originalNote.length);
    // Use clicks for the transport setup after the synthetic touch drag.
    await button(p, 'Exit full screen').click();
    await button(p, 'Playback').click();
    await p.getByLabel('Audition mode').selectOption({ label: 'Selected clip' });
    await button(p, 'Audition').click();
    await p.waitForFunction(() => window.__synth.synth.previewing);
    assert.equal(await p.evaluate(() => window.__synth.getPlain('clip.enable')), 0);
    await button(p, 'Stop audition').click();
    await button(p, 'Playback').click();
    await button(p, 'Erase').click();
    const noteCenter = await roll.evaluate((canvas) => {
      const { length, notes: [note] } = window.__synth.synth.clips.clips[0];
      const { width, height } = canvas.getBoundingClientRect();
      const rows = Number(canvas.dataset.rows);
      return {
        x: ((note.start + note.length / 2) / length) * width,
        y: ((Number(canvas.dataset.low) + rows - note.key - 0.5) / rows) * height,
      };
    });
    await roll.tap({ position: noteCenter });
    await p.waitForFunction(() => window.__synth.synth.clips.clips[0].notes.length === 0);
    console.log('PASS full-screen piano roll on a foldable, touch draw, transpose, erase and clip audition');

    await p.setViewportSize({ width: 360, height: 640 });
    await button(p, 'Playback').tap();
    await button(p, 'Drum sequencer').tap();
    const drummer = p.getByRole('region', { name: 'Drum sequencer', exact: true });
    await drummer.waitFor();
    assert.equal(await p.locator('.hb-header').isVisible(), false);
    const kit = drummer.getByLabel('Drum kit', { exact: true });
    assert.deepEqual(await p.evaluate(() => window.__synth.synth.drums.sounds), [
      'impact-kick', 'preview-fat-snare', 'stacked-clap', 'studio-closed', 'studio-half-open', 'dist-tom',
    ]);
    const kitDetails = drummer.getByText('Kit sounds and levels', { exact: true });
    await kitDetails.tap();
    for (const id of ['synthwave', 'future', 'preview', 'boom-bap', 'dubstep', 'dnb']) {
      await kit.selectOption(id);
      assert.equal(await p.evaluate(() => window.__synth.synth.drums.prepare()), true, id);
      if (id === 'preview') {
        assert.equal(await button(p, 'Use synthesized sounds').count(), 0);
      } else {
        await button(p, 'Use synthesized sounds').tap();
        assert.ok(await p.evaluate(async () => {
          const drums = window.__synth.synth.drums;
          return drums.sounds.every((sound) => sound.startsWith('synth-')) && await drums.prepare();
        }), id);
        const snare = drummer.getByLabel('Snare sound', { exact: true });
        if (id === 'synthwave') {
          const kick = drummer.getByLabel('Kick sound', { exact: true });
          assert.equal(await kick.inputValue(), 'synth-retro-warm-kick');
          assert.equal(await snare.inputValue(), 'synth-retro-room-snare');
          await kick.selectOption('synth-retro-gated-kick');
          await snare.selectOption('synth-retro-stadium-snare');
          assert.equal(await p.evaluate(() => window.__synth.synth.drums.prepare()), true);
          await button(p, 'Use synthesized sounds').tap();
        }
        if (id === 'dubstep') {
          assert.equal(await snare.inputValue(), 'synth-brostep-snare');
          const pitch = drummer.getByLabel('Kick pitch', { exact: true });
          assert.match(await pitch.locator('option[value="3"]').textContent(), /\+3 st.*C2/);
          await pitch.selectOption('3');
          assert.equal(await pitch.inputValue(), '3');
          await pitch.selectOption('0');
          await drummer.getByLabel('Kick sound', { exact: true }).selectOption('synth-cut-kick');
          await snare.selectOption('synth-steel-burst-snare');
          assert.equal(await p.evaluate(() => window.__synth.synth.drums.prepare()), true);
          await button(p, 'Use synthesized sounds').tap();
        }
        if (id === 'future') {
          assert.equal(await snare.inputValue(), 'synth-flare-snare');
          await snare.selectOption('synth-paper-flam-snare');
          assert.equal(await p.evaluate(() => window.__synth.synth.drums.prepare()), true);
          await button(p, 'Use synthesized sounds').tap();
        }
        await button(p, 'Use kit defaults').tap();
        assert.ok(await p.evaluate(() => window.__synth.synth.drums.sounds.every((sound) => !sound.startsWith('synth-'))));
      }
    }
    await kitDetails.tap();
    await button(p, 'Load Drum & bass groove at 174 BPM').tap();
    await p.waitForFunction(() => Math.round(window.__synth.getPlain('global.bpm')) === 174);
    await button(p, 'Keys').tap();
    await button(p, 'Clear pattern').tap();
    const firstKick = button(p, 'Kick, step 1');
    assert.equal(await firstKick.getAttribute('aria-pressed'), 'false');
    await button(p, 'Undo pattern').tap();
    assert.equal(await firstKick.getAttribute('aria-pressed'), 'true');
    await button(p, 'Clear pattern').tap();
    const original = await p.evaluate(() => JSON.stringify(window.__synth.synth.drums.pattern));
    await kitDetails.tap();
    const hatVolume = drummer.getByRole('slider', { name: 'Open hat volume', exact: true });
    const hatControl = hatVolume.locator('..').locator('.hit-area');
    assert.equal(await hatVolume.inputValue(), '1');
    const hatTrack = await point(hatControl, 9, 0.5);
    const hatLevelBefore = await hatVolume.inputValue();
    await swipeUp(hatTrack);
    assert.equal(await hatVolume.inputValue(), hatLevelBefore);
    await hatControl.tap({ position: { x: 4, y: 12 } });
    assert.equal(await hatVolume.inputValue(), '0');
    assert.equal(await drummer.getByRole('slider', { name: 'Closed hat volume', exact: true }).inputValue(), '1');
    await button(p, 'Use synthesized sounds').tap();
    assert.equal(await hatVolume.inputValue(), '0');
    assertNear(await p.evaluate(() => window.__synth.getPlain('global.bpm')), 174);
    await body.evaluate((element) => { element.scrollTop = 0; });
    const pad = await point(firstKick, 9, 0.45);
    const drumScrollTop = await body.evaluate((element) => element.scrollTop);
    await swipeUp(pad);
    await p.waitForFunction((y) => document.querySelector('.hb-panelbody').scrollTop > y + 8, drumScrollTop);
    assert.equal(await p.evaluate(() => JSON.stringify(window.__synth.synth.drums.pattern)), original);
    await firstKick.tap();
    await button(p, 'Beats 3–4').tap();
    await drummer.getByLabel('Drum loop length').selectOption('4');
    await button(p, 'Bar 4').tap();
    await button(p, 'Beats 3–4').tap();
    await button(p, 'Snare, step 57').tap();
    await button(p, 'Bar 1').tap();
    assert.equal(await firstKick.getAttribute('aria-pressed'), 'true');
    await p.waitForFunction(() => window.__synth.synth.telemetry().peakL < 0.005);
    await button(p, 'Play drums').tap();
    await p.waitForFunction(() => {
      const synth = window.__synth.synth;
      const t = synth.telemetry();
      return synth.playing && t.peakL > 0.02 && t.voicesActive === 0;
    });
    await drummer.getByLabel('Kick sound', { exact: true }).selectOption('x0x-kick');
    await drummer.getByLabel('Snare sound', { exact: true }).selectOption('synth-wire-break-snare');
    await drummer.getByLabel('Kick pitch', { exact: true }).selectOption('-3');
    await drummer.getByLabel('Snare pitch', { exact: true }).selectOption('2');
    const tempo = drummer.getByLabel('Drum tempo', { exact: true });
    await tempo.fill('140');
    await tempo.press('Tab');
    await p.evaluate(() => window.__synth.loadPreset('Reese'));
    assert.equal(await p.evaluate(() => window.__synth.preset().meta.name), 'Reese');
    assertNear(await p.evaluate(() => window.__synth.getPlain('global.bpm')), 140);
    assert.equal(await p.evaluate(() => window.__synth.synth.playing), true);
    await button(p, 'Exit full screen').tap();
    assert.equal(await p.evaluate(() => window.__synth.synth.playing && window.__synth.synth.drums.enabled), true);
    await p.getByRole('group', { name: 'Transport', exact: true }).getByRole('button', { name: 'Stop', exact: true }).tap();
    await p.waitForFunction(() => !window.__synth.synth.playing);
    console.log('PASS synthesized drum kits, mixed sounds, safe touch scrolling and preset changes during drum playback');

    await p.evaluate(() => navigator.serviceWorker.ready);
    const installed = await p.evaluate(async () => {
      const link = document.querySelector('link[rel="manifest"]');
      const manifest = await (await fetch(link.href)).json();
      const worker = await navigator.serviceWorker.ready;
      const icons = await Promise.all(manifest.icons.map(async ({ src }) => (await fetch(new URL(src, link.href))).ok));
      return {
        start: new URL(manifest.start_url, link.href).href,
        scope: worker.scope,
        logo: document.querySelector('.hb-brand img').naturalWidth,
        icons,
      };
    });
    assert.equal(installed.start, url);
    assert.equal(installed.scope, url);
    assert.ok(installed.logo > 0 && installed.icons.every(Boolean));
    await p.reload();
    await p.waitForFunction(() => !!navigator.serviceWorker.controller);
    await context.setOffline(true);
    await p.reload();
    await enable(p);
    await p.evaluate(async () => {
      const drums = window.__synth.synth.drums;
      let session;
      drums.subscribe((value) => { session = value; })();
      if (!await drums.prepare() || drums.bars !== 4 || drums.sounds[0] !== 'x0x-kick' || drums.sounds[1] !== 'synth-wire-break-snare' ||
        session.laneVolumes[4] !== 0 || session.laneVolumes[3] !== 1 ||
        session.lanePitches[0] !== -3 || session.lanePitches[1] !== 2 ||
        drums.pattern[0][0] === 0 || drums.pattern[1][56] === 0) {
        throw new Error('The saved drum loop, tuning and levels did not load offline');
      }
    });
    await workspace(p, 'design');
    await chooseModule(p, 'a');
    assert.equal(await p.getByLabel('Osc A source', { exact: true }).count(), 1);
    await button(p, 'Save preset').click();
    await p.getByRole('status').filter({ hasText: 'Saved' }).waitFor();
    assertNear(await p.evaluate(() => window.__synth.getPlain('global.bpm')), 140);
    await p.evaluate(() => window.__synth.loadPreset('Init'));
    assert.equal(await p.evaluate(() => window.__synth.preset().meta.name), 'Init');
    assertNear(await p.evaluate(() => window.__synth.getPlain('global.bpm')), 140);
    await button(p, 'Browse presets').click();
    await button(p, 'Favorite').click();
    await button(p, 'Favorites').click();
    const list = p.getByRole('listbox', { name: 'Presets' });
    await list.getByRole('option', { name: /Init/ }).waitFor();
    assert.equal(await list.getByRole('option').count(), 1);
    await button(p, 'Recently edited').click();
    await list.getByRole('option', { name: /mine/ }).first().waitFor();
    console.log('PASS offline reload, audio, local preset saving and factory loading');
    await context.close();
  }
  assert.deepEqual(pageErrors, []);
} finally {
  await browser?.close();
  await server?.close();
}
