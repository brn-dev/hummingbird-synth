#!/usr/bin/env node
// Use the local production build or point HB_SITE at a deployed build.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { preview } from 'vite';

const storageKey = 'hummingbird.arrangement';
const base = process.env.HB_BASE_PATH ?? '/';
const server = process.env.HB_SITE ? null : await preview({ base, preview: { host: '127.0.0.1', port: 0 } });
const url = process.env.HB_SITE ?? `http://127.0.0.1:${server.httpServer.address().port}${base}`;
const button = (page, name) => page.getByRole('button', { name, exact: true });

async function open(page, viaKeyboard = false) {
  await page.goto(url);
  await button(page, 'Playback').tap();
  const trigger = button(page, 'Arrangement');
  if (viaKeyboard) await trigger.press('Enter');
  else await trigger.tap();
  await page.getByRole('region', { name: 'Arrangement', exact: true }).waitFor();
}

async function renameTrack(page, name) {
  const control = page.getByRole('textbox', { name: 'Track name', exact: true });
  await control.fill(name);
  await control.press('Tab');
}

let browser;
try {
  browser = await chromium.launch({ channel: 'chrome' });
  const context = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });
  const errors = [];
  context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.stack)));

  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await open(page, true);
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Arrangement');
  await button(page, 'Synth 1, empty bar 1').tap();
  await button(page, 'New clip').press('Enter');
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Arrangement clip editor');

  const roll = page.getByRole('application', { name: /^Clip 1:/ });
  const draw = roll.getByRole('button', { name: 'Draw', exact: true });
  await draw.press('Enter');
  assert.equal(await draw.getAttribute('aria-pressed'), 'true');
  await page.getByRole('application', { name: /^Clip 1: 0 notes/ }).waitFor();
  const velocity = roll.getByRole('slider', { name: 'Velocity', exact: true });
  const startVelocity = Number(await velocity.inputValue());
  await velocity.press('ArrowRight');
  assert.ok(Number(await velocity.inputValue()) > startVelocity);

  const canvas = roll.locator('canvas');
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  const y = box.y + box.height * 0.55;
  await page.mouse.move(box.x + 10, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.53, y, { steps: 12 });
  await page.mouse.up();
  await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key))?.tracks[0].clips[0].notes[0]?.length > 1, storageKey);
  await button(page, 'Undo').tap();
  await page.getByRole('application', { name: /^Clip 1: 0 notes/ }).waitFor();
  await button(page, 'Timeline').press('Enter');
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Synth 1, Clip 1, bar 1');

  await button(page, 'Synth 1, empty bar 2').tap();
  await button(page, 'New clip').tap();
  await button(page, 'Timeline').tap();
  await button(page, 'Synth 1, Clip 1, bar 1').tap();
  await button(page, 'Edit notes').tap();
  const length = page.getByLabel('Clip length', { exact: true });
  await length.selectOption('2');
  assert.equal(await length.inputValue(), '1');
  await page.getByRole('application', { name: /^Clip 1: 0 notes over 4 beats/ }).waitFor();
  const clipName = page.getByRole('textbox', { name: 'Clip name', exact: true });
  await clipName.fill('   ');
  await clipName.press('Tab');
  assert.equal(await clipName.inputValue(), 'Clip 1');

  await button(page, 'Timeline').tap();
  await renameTrack(page, '   ');
  assert.equal(await page.getByRole('textbox', { name: 'Track name', exact: true }).inputValue(), 'Synth 1');
  const missingPreset = await page.evaluate(async () => {
    const synth = window.__synth.synth;
    const { patch } = await synth.savePatch();
    patch.meta.name = 'Preset with missing asset';
    patch.tables[0] = { name: 'Missing table', source: 'file', count: 1, hash: 'test-missing-asset' };
    return (await (await synth.openLibrary()).save(patch, new Map())).id;
  });
  const sound = page.getByLabel('Track sound', { exact: true });
  await sound.selectOption(missingPreset);
  await page.getByRole('status').filter({ hasText: 'An audio asset for that sound is missing.' }).waitFor();
  assert.equal(await sound.inputValue(), 'factory:Init');
  const tempo = page.getByRole('spinbutton', { name: 'Arrangement tempo', exact: true });
  await tempo.fill('20');
  await tempo.press('Tab');
  await tempo.fill('5');
  await tempo.press('Tab');
  assert.equal(await tempo.inputValue(), '20');
  await tempo.fill('');
  await tempo.press('Tab');
  assert.equal(await tempo.inputValue(), '20');

  await button(page, 'Select Synth 2').tap();
  await button(page, 'Keys').tap();
  await page.getByRole('region', { name: 'Performance keyboard', exact: true }).waitFor();
  await button(page, 'Remove track').tap();
  await button(page, 'Select Synth 2').waitFor({ state: 'detached' });
  assert.equal(await button(page, 'Select Synth 1').getAttribute('aria-pressed'), 'true');
  await page.getByRole('region', { name: 'Performance keyboard', exact: true }).waitFor();
  console.log('PASS native piano-roll controls, keyboard focus, gesture Undo, validated fields and fallback keyboard');

  await page.evaluate(() => {
    window.__synth.setPlain('clip.slot', 1);
    window.__synth.synth.clips.edit(0, (clip) => {
      clip.length = 5;
      clip.notes = [4.75, 5.25].map((start) => ({ start, key: 60, length: 1.75, velocity: 0.8, chance: 1, bend: 0 }));
    });
  });
  await button(page, 'Synth 1, empty bar 3').tap();
  await button(page, 'Copy synth notes').tap();
  await page.getByRole('application', { name: /^Clip 1: 1 notes over 8 beats/ }).waitFor();
  await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key))?.tracks[0].clips
    .some((clip) => clip.start === 2 && clip.notes.length === 1 && clip.notes[0].length === 0.25), storageKey);
  await button(page, 'Timeline').tap();
  await page.evaluate(() => {
    window.__synth.synth.clips.edit(0, (clip) => {
      clip.length = 4;
      clip.notes = Array.from({ length: 512 }, (_, i) => ({
        start: (i % 16) / 4, key: 36 + Math.floor(i / 16), length: 0.25, velocity: 0.8, chance: 1, bend: 0,
      }));
    });
  });
  await button(page, 'Next timeline bars').tap();
  await button(page, 'Synth 1, empty bar 5').tap();
  await button(page, 'Copy synth notes').tap();
  await page.getByRole('status').filter({ hasText: '512 notes' }).waitFor();
  assert.equal(await button(page, 'Synth 1, empty bar 5').getAttribute('aria-pressed'), 'true');
  console.log('PASS synth-note copy respects the source boundary and rejects a track over the note limit');
  await context.close();

  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  desktop.on('page', (tab) => tab.on('pageerror', (error) => errors.push(error.stack)));
  const mouse = await desktop.newPage();
  mouse.setDefaultTimeout(10000);
  await mouse.goto(url);
  const playback = button(mouse, 'Playback');
  if (await playback.isVisible()) await playback.click();
  await button(mouse, 'Arrangement').click();
  await button(mouse, 'Synth 1, empty bar 1').dblclick();

  const desktopRoll = mouse.getByRole('application', { name: /^Clip 1:/ });
  const arrangement = mouse.getByRole('region', { name: 'Arrangement', exact: true });
  const noteGrid = desktopRoll.locator('canvas');
  await desktopRoll.getByRole('button', { name: 'Select', exact: true }).waitFor();
  assert.equal(await desktopRoll.getByRole('button', { name: 'Select', exact: true }).getAttribute('aria-pressed'), 'true');
  const notePoint = async (beat, key) => {
    const box = await noteGrid.boundingBox();
    const rows = Number(await noteGrid.getAttribute('data-rows'));
    const low = Number(await noteGrid.getAttribute('data-low'));
    return { x: box.x + box.width * beat / 4, y: box.y + box.height * (low + rows - key - 0.5) / rows };
  };
  const drag = async (from, to, end = true) => {
    await mouse.mouse.move(from.x, from.y);
    await mouse.mouse.down();
    await mouse.mouse.move(to.x, to.y, { steps: 10 });
    if (end) await mouse.mouse.up();
  };
  const expectNote = (start, length, pitch) => mouse.waitForFunction(({ key, start, length, pitch }) => {
    const n = JSON.parse(localStorage.getItem(key))?.tracks[0].clips[0].notes[0];
    return n?.start === start && n.length === length && n.key === pitch;
  }, { key: storageKey, start, length, pitch });
  await noteGrid.scrollIntoViewIfNeeded();
  const firstNote = await notePoint(0.125, 60);
  await mouse.mouse.click(firstNote.x, firstNote.y);
  assert.match(await desktopRoll.getAttribute('aria-label'), /0 notes/);
  await mouse.mouse.dblclick(firstNote.x, firstNote.y);
  await expectNote(0, 0.25, 60);
  await drag(firstNote, await notePoint(0.625, 62));
  await expectNote(0.5, 0.25, 62);

  const rightEdge = await notePoint(0.737, 62);
  await drag(rightEdge, await notePoint(1.237, 62));
  await expectNote(0.5, 0.75, 62);
  const leftEdge = await notePoint(0.513, 62);
  await drag(leftEdge, await notePoint(0.263, 62));
  await expectNote(0.25, 1, 62);

  await drag(await notePoint(0.7, 62), await notePoint(1.7, 65), false);
  await mouse.keyboard.press('Escape');
  await mouse.mouse.up();
  await expectNote(0.25, 1, 62);
  await button(arrangement, 'Undo').click();
  await expectNote(0.5, 0.75, 62);

  const secondNote = await notePoint(2.1, 64);
  await mouse.mouse.dblclick(secondNote.x, secondNote.y);
  await drag(await notePoint(0.2, 65), await notePoint(2.4, 61));
  assert.match(await desktopRoll.getAttribute('aria-label'), /2 selected/);
  await mouse.keyboard.press('Delete');
  await mouse.getByRole('application', { name: /^Clip 1: 0 notes/ }).waitFor();
  await button(arrangement, 'Undo').click();
  await mouse.getByRole('application', { name: /^Clip 1: 2 notes/ }).waitFor();

  await button(mouse, 'Timeline').click();
  const one = button(mouse, 'Synth 1, Clip 1, bar 1');
  const onto = button(mouse, 'Synth 2, empty bar 2');
  const center = async (item) => {
    const box = await item.boundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  await drag(await center(one), await center(onto), false);
  await arrangement.locator('.clip-drop').waitFor();
  await one.waitFor();
  await mouse.mouse.up();
  const moved = button(mouse, 'Synth 2, Clip 1, bar 2');
  await moved.waitFor();
  const grip = await center(moved.locator('.clip-grip'));
  const width = (await button(mouse, 'Synth 2, empty bar 3').boundingBox()).width;
  await drag(grip, { ...grip, x: grip.x + width });
  await moved.dblclick();
  assert.equal(await mouse.getByLabel('Clip length', { exact: true }).inputValue(), '2');
  await mouse.getByRole('application', { name: /^Clip 1: 2 notes/ }).waitFor();
  console.log('PASS mouse note creation, body and edge dragging, cancellation, marquee, clip dragging and resizing');
  await desktop.close();

  const tabs = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });
  tabs.on('page', (tab) => tab.on('pageerror', (error) => errors.push(error.stack)));
  await tabs.addInitScript((key) => {
    window.addEventListener('storage', (event) => {
      if (event.key === key && window.pauseArrangementStorage) event.stopImmediatePropagation();
    }, true);
  }, storageKey);
  const first = await tabs.newPage();
  const second = await tabs.newPage();
  first.setDefaultTimeout(10000);
  second.setDefaultTimeout(10000);
  await open(first);
  await open(second);
  await button(first, 'Add track').tap();
  await button(second, 'Select Synth 3').waitFor();
  await renameTrack(second, 'Remote edit');
  await button(first, 'Select Remote edit').waitFor();

  await second.evaluate(() => { window.pauseArrangementStorage = true; });
  await button(first, 'Add track').tap();
  await first.waitForFunction((key) => JSON.parse(localStorage.getItem(key))?.tracks.length === 4, storageKey);
  await renameTrack(second, 'Local draft');
  await button(second, 'Select Local draft').waitFor();
  await second.getByRole('button', { name: /load saved/i }).waitFor();
  const saved = await first.evaluate((key) => JSON.parse(localStorage.getItem(key)), storageKey);
  assert.equal(saved.tracks.length, 4);
  assert.ok(saved.tracks.some((track) => track.name === 'Remote edit'));
  assert.ok(saved.tracks.every((track) => track.name !== 'Local draft'));
  await second.getByRole('button', { name: /load saved/i }).tap();
  await button(second, 'Select Synth 4').waitFor();
  assert.equal(await button(second, 'Select Local draft').count(), 0);
  console.log('PASS cross-tab adoption and stale-draft conflict protection');
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server?.close();
}
