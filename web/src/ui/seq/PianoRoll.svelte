<!--
  A clip's notes: time across (the clip's length), keys up. Click an empty
  spot to add a note one grid step long; drag a note to move it, drag its
  right end to change its length; Alt-click (or double-click) removes it;
  scroll over a note to change its velocity, anywhere else to move up and
  down the keyboard. Notes snap to the grid (Shift: free). The playhead
  shows where the clip is playing. From the keyboard: the arrows move a
  cursor (Shift+Up/Down an octave), Enter adds or removes a note there,
  Shift+Left/Right shortens or lengthens it, Delete removes it.
-->
<script lang="ts">
  import TouchRange from '../adaptive/TouchRange.svelte';
  import { getContext, onMount } from 'svelte';
  import { TEL } from '../../gen/protocol';
  import type { Synth } from '../../synth';
  import type { ClipNote, ClipStore } from '../../state/seq';
  import { fitCanvas, onFrame } from '../frame';
  import { adaptiveControls } from '../adaptive/instrument.svelte';
  import { ScrollGesture } from '../touch-gesture';

  let { slot, grid = 0.25, color = 'var(--macro)', source, preview, position, beatWindow, allowNotes, onEditEnd }: {
    slot: number; grid?: number; color?: string; source?: ClipStore;
    preview?: (note: number, velocity: number) => void; position?: () => number;
    beatWindow?: { start: number; length: number };
    allowNotes?: (count: number) => boolean;
    onEditEnd?: () => void;
  } = $props();
  const synth = getContext<Synth>('synth');
  const store = $derived(source ?? synth.clips);
  const adaptive = adaptiveControls();
  const gesture = new ScrollGesture();
  let canvas = $state<HTMLCanvasElement>();
  let version = $state(0);
  // the keys in view: `rows` of them from `low`, fitted to a clip's notes when it's picked
  let low = $state(51);
  let rows = $state(19);
  /** The keyboard's cursor (beat, key), drawn while the roll has focus. */
  let cursor = $state({ beat: 0, key: 60 });
  let focused = $state(false);
  type Tool = 'scroll' | 'draw' | 'select' | 'erase';
  let mode = $state<Tool>(adaptive && matchMedia('(pointer: coarse)').matches ? 'scroll' : 'draw');
  let selection = $state<Set<ClipNote>>(new Set());
  let clipboard = $state<ClipNote[]>([]);
  let zoomed = $state(false);
  let page = $state(0);
  let velocity = $state(0.8);
  let wheelCommit: ReturnType<typeof setTimeout> | undefined;
  const high = $derived(low + rows - 1);
  const fit = (s: number) => {
    const keys = store.clips[s].notes.map((n) => n.key);
    const [lo, hi] = keys.length ? [Math.min(...keys), Math.max(...keys)] : [60, 60];
    rows = Math.max(19, Math.min(49, hi - lo + 7));
    low = Math.max(0, Math.min(128 - rows, Math.round((lo + hi) / 2 - (rows - 1) / 2)));
  };
  $effect(() => { fit(slot); selection = new Set(); page = 0; gesture.clear(); });
  onMount(() => {
    const resize = new ResizeObserver(draw);
    if (canvas) resize.observe(canvas);
    const off = store.subscribe((s) => {
      if (s !== slot) return;
      // notes arriving in an empty view (an import, say): go to them
      const c = store.clips[s];
      if (selection.size) selection = new Set([...selection].filter((n) => c.notes.includes(n)));
      if (c.notes.length && !c.notes.some((n) => n.key >= low && n.key <= high)) fit(s);
      version++;
    });
    let pos = -1;
    const offF = onFrame(() => {
      const p = playhead();
      if (p !== pos) {
        pos = p;
        draw();
      }
    });
    return () => {
      if (wheelCommit) clearTimeout(wheelCommit);
      off();
      offF();
      resize.disconnect();
    };
  });
  $effect(() => {
    void version;
    void slot;
    void grid;
    void low;
    void high;
    void cursor;
    void focused;
    void selection;
    void zoomed;
    void page;
    void beatWindow;
    draw();
  });

  const clip = () => store.clips[slot];
  const span = () => beatWindow?.length ?? clip().length / (zoomed ? 2 : 1);
  const origin = () => beatWindow?.start ?? (zoomed ? page : 0) * span();

  function playhead(): number {
    if (position) return position();
    const t = synth.host?.tel;
    return t && t[TEL.clipPlaying] === slot ? t[TEL.clipPos] : -1;
  }

  function audition(note: number, velocity: number) {
    if (preview) return preview(note, velocity);
    const id = synth.noteOn(note, velocity);
    setTimeout(() => synth.releaseNote(id), 150);
  }

  function commit() {
    if (source) onEditEnd?.();
    else synth.history.commit();
  }

  function draw(): void {
    const c = canvas;
    if (!c) return;
    const g = c.getContext('2d');
    if (!g) return;
    const { w, h, dpr } = fitCanvas(c);
    const cl = clip();
    g.clearRect(0, 0, w, h);
    const keys = high - low + 1;
    const kh = h / keys;
    const X = (b: number) => ((b - origin()) / span()) * w;
    const duration = (beats: number) => beats / span() * w;
    const Y = (k: number) => h - (k - low + 1) * kh;
    // rows: black keys darker, C lighter
    for (let k = low; k <= high; k++) {
      const pc = k % 12;
      g.fillStyle = [1, 3, 6, 8, 10].includes(pc) ? 'rgba(0,0,0,0.25)' : pc === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.02)';
      g.fillRect(0, Y(k), w, kh);
    }
    // grid: steps faint, beats stronger, bars strongest
    for (let b = 0; b <= cl.length + 1e-9; b += grid) {
      const bar = Math.abs(b / 4 - Math.round(b / 4)) < 1e-6;
      const beat = Math.abs(b - Math.round(b)) < 1e-6;
      g.fillStyle = bar ? 'rgba(255,255,255,0.22)' : beat ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.04)';
      g.fillRect(Math.round(X(b)), 0, dpr, h);
    }
    const col = getComputedStyle(c).getPropertyValue('--c').trim() || '#ffd166';
    for (const n of cl.notes) {
      if (n.key < low || n.key > high) continue;
      g.globalAlpha = 0.35 + 0.65 * n.velocity;
      g.fillStyle = col;
      g.fillRect(X(n.start) + dpr, Y(n.key) + dpr, Math.max(2 * dpr, duration(n.length) - 2 * dpr), kh - 2 * dpr);
      g.globalAlpha = 1;
      if (adaptive && selection.has(n)) {
        g.strokeStyle = '#fff';
        g.strokeRect(X(n.start) + dpr, Y(n.key) + dpr, Math.max(2 * dpr, X(n.start + n.length) - X(n.start) - 2 * dpr), kh - 2 * dpr);
      }
    }
    const p = playhead();
    if (p >= 0) {
      g.fillStyle = '#fff';
      g.fillRect(X(p), 0, dpr, h);
    }
    if (focused && cursor.key >= low && cursor.key <= high) {
      g.strokeStyle = '#fff';
      g.lineWidth = 1.5 * dpr;
      g.strokeRect(X(cursor.beat), Y(cursor.key), Math.max(2 * dpr, duration(grid)), kh);
    }
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.font = `${9 * dpr}px JetBrains Mono, monospace`;
    for (let k = low; k <= high; k++) if (k % 12 === 0) g.fillText(`C${k / 12 - 1}`, 2 * dpr, Y(k) + kh - 2 * dpr);
  }

  function at(e: PointerEvent | WheelEvent | MouseEvent): { beat: number; key: number } {
    const r = canvas!.getBoundingClientRect();
    const cl = clip();
    const row = Math.floor(((e.clientY - r.top) / r.height) * (high - low + 1));
    return { beat: Math.min(cl.length, origin() + ((e.clientX - r.left) / r.width) * span()), key: Math.max(low, Math.min(high, high - row)) };
  }
  function hit(p: { beat: number; key: number }): number {
    return clip().notes.findIndex((n) => n.key === p.key && p.beat >= n.start && p.beat < n.start + n.length);
  }
  const snap = (b: number, free: boolean) => (free ? b : Math.round(b / grid) * grid);

  let drag: { i: number; pointer: number; mode: 'move' | 'size'; dBeat: number; orig: ClipNote; group: { note: ClipNote; start: number; key: number }[] } | null = null;
  function onpointerdown(e: PointerEvent): void {
    if (e.button !== 0 || drag || mode === 'scroll') return;
    if (wheelCommit) {
      clearTimeout(wheelCommit);
      wheelCommit = undefined;
      commit();
    }
    if (adaptive && gesture.defer(e)) return;
    editAt(e, true);
  }
  function editAt(e: PointerEvent, capture: boolean): void {
    const p = at(e);
    const i = hit(p);
    if (mode === 'erase' || (i >= 0 && e.altKey)) {
      if (i >= 0) {
        store.edit(slot, (c) => c.notes.splice(i, 1));
        if (source) commit();
      }
      return;
    }
    if (adaptive && mode === 'select') {
      if (i < 0) { selection = new Set(); return; }
      const n = clip().notes[i];
      if (!selection.has(n)) { selection = new Set([...selection, n]); return; }
    }
    if (i >= 0) {
      if (capture) canvas!.setPointerCapture(e.pointerId);
      const n = clip().notes[i];
      const endPx = ((n.start + n.length - origin()) / span()) * canvas!.getBoundingClientRect().width;
      const r = canvas!.getBoundingClientRect();
      const nearEnd = e.clientX - r.left > endPx - (adaptive ? 10 : 6);
      const group = selection.has(n) ? [...selection] : [n];
      drag = { i, pointer: e.pointerId, mode: nearEnd ? 'size' : 'move', dBeat: p.beat - n.start,
        orig: { ...n }, group: group.map((note) => ({ note, start: note.start, key: note.key })) };
    } else {
      const start = Math.max(0, Math.floor(p.beat / grid) * grid);
      if (start >= clip().length || allowNotes?.(1) === false) return;
      if (capture) canvas!.setPointerCapture(e.pointerId);
      store.edit(slot, (c) => c.notes.push({ start, length: grid, key: p.key, velocity, chance: 1, bend: 0 }));
      drag = { i: clip().notes.length - 1, pointer: e.pointerId, mode: 'size', dBeat: 0, orig: { ...clip().notes[clip().notes.length - 1] }, group: [] };
      audition(p.key, velocity);
    }
  }
  function onpointermove(e: PointerEvent): void {
    const start = gesture.drag(e);
    if (start && (mode === 'draw' || mode === 'select')) editAt(start, true);
    if (!drag || e.pointerId !== drag.pointer || !canvas!.hasPointerCapture(e.pointerId)) return;
    const p = at(e);
    const d = drag;
    store.edit(slot, (c) => {
      const n = c.notes[d.i];
      if (!n) return;
      if (d.mode === 'move') {
        const dt = snap(p.beat - d.dBeat, e.shiftKey) - d.orig.start;
        const dk = p.key - d.orig.key;
        for (const { note, start, key } of d.group) {
          note.start = Math.max(0, Math.min(c.length - grid / 4, start + dt));
          note.key = Math.max(0, Math.min(127, key + dk));
        }
      } else {
        n.length = Math.max(grid / 4, snap(p.beat, e.shiftKey) - n.start);
      }
    });
  }
  function ondblclick(e: MouseEvent): void {
    if (adaptive) return;
    const i = hit(at(e));
    if (i >= 0) store.edit(slot, (c) => c.notes.splice(i, 1));
  }
  function end(e: PointerEvent) {
    const tap = gesture.finish(e);
    if (tap && mode !== 'scroll') editAt(tap, false);
    if (drag?.pointer !== e.pointerId) return;
    drag = null;
    commit();
  }
  function paste(notes: ClipNote[], offset: number) {
    if (!notes.length) return;
    const length = clip().length;
    const added = notes.flatMap((note) => note.start + offset >= length ? [] : [{ ...note, start: Math.max(0, note.start + offset) }]);
    if (!added.length || allowNotes?.(added.length) === false) return;
    store.edit(slot, (c) => {
      c.notes.push(...added);
      selection = new Set(added);
    });
    commit();
  }
  function updateSelection(change: (n: ClipNote) => void, finish = true) {
    store.edit(slot, (c) => c.notes.forEach((n) => { if (selection.has(n)) change(n); }));
    if (finish || !source) commit();
  }
  const under = () => clip().notes.findIndex((n) => n.key === cursor.key && cursor.beat >= n.start - 1e-9 && cursor.beat < n.start + n.length - 1e-9);
  const noteName = (k: number) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][k % 12]}${Math.floor(k / 12) - 1}`;
  function onkeydown(e: KeyboardEvent): void {
    if (e.target !== e.currentTarget) return;
    const len = clip().length;
    if (beatWindow && (cursor.beat < beatWindow.start || cursor.beat >= beatWindow.start + beatWindow.length)) {
      cursor = { ...cursor, beat: beatWindow.start };
    }
    const i = under();
    const move = (beat: number, key: number) => {
      const start = beatWindow?.start ?? 0;
      const end = beatWindow ? beatWindow.start + beatWindow.length : len;
      cursor = { beat: Math.max(start, Math.min(end - grid, beat)), key: Math.max(0, Math.min(127, key)) };
      if (cursor.key < low) low = cursor.key;
      if (cursor.key > high) low = Math.min(128 - rows, cursor.key - rows + 1);
    };
    switch (e.key) {
      case 'ArrowLeft':
      case 'ArrowRight': {
        const d = e.key === 'ArrowLeft' ? -grid : grid;
        if (e.shiftKey && i >= 0) store.edit(slot, (c) => (c.notes[i].length = Math.max(grid, Math.min(len - c.notes[i].start, c.notes[i].length + d))));
        else move(cursor.beat + d, cursor.key);
        break;
      }
      case 'ArrowUp':
      case 'ArrowDown':
        move(cursor.beat, cursor.key + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 12 : 1));
        break;
      case 'Enter':
      case ' ':
        if (i >= 0) store.edit(slot, (c) => c.notes.splice(i, 1));
        else if (allowNotes?.(1) !== false) {
          store.edit(slot, (c) => c.notes.push({ start: cursor.beat, length: grid, key: cursor.key, velocity: 0.8, chance: 1, bend: 0 }));
          audition(cursor.key, 0.8);
        }
        break;
      case 'Delete':
      case 'Backspace':
        if (i >= 0) store.edit(slot, (c) => c.notes.splice(i, 1));
        break;
      default:
        return;
    }
    if (source) commit();
    e.preventDefault();
    e.stopPropagation();
  }

  const label = () => {
    void version;
    const c = clip();
    return `Clip ${slot + 1}: ${c.notes.length} notes over ${c.length} beats. Cursor at beat ${cursor.beat + 1}, ${noteName(cursor.key)}${under() >= 0 ? ', on a note' : ''}. Arrows move, Enter adds or removes a note.`;
  };

  let scrolled = 0;
  function onwheel(e: WheelEvent): void {
    if (adaptive && (mode === 'scroll' || !focused)) return;
    e.preventDefault();
    const i = hit(at(e));
    if (i >= 0) {
      store.edit(slot, (c) => (c.notes[i].velocity = Math.min(1, Math.max(0.05, c.notes[i].velocity - e.deltaY / 1000))));
      if (source) {
        clearTimeout(wheelCommit);
        wheelCommit = setTimeout(() => { wheelCommit = undefined; commit(); }, 400);
      }
      return;
    }
    scrolled += e.deltaY;
    const keys = Math.trunc(scrolled / 40);
    if (!keys) return;
    scrolled -= keys * 40;
    low = Math.max(0, Math.min(128 - rows, low - keys));
  }
</script>

<!-- an application region: a custom keyboard-driven editor (keys in the header comment) -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  class="wrap"
  tabindex="0"
  role="application"
  aria-roledescription="piano roll"
  aria-label={label()}
  {onkeydown}
  onfocus={() => (focused = true)}
  onblur={() => (focused = false)}
>
  {#if adaptive}
    <div class="roll-tools hb-row">
      {#each ['scroll', 'draw', 'select', 'erase'] as tool (tool)}
        <button aria-pressed={mode === tool} onclick={() => { mode = tool as Tool; gesture.clear(); }}>{tool[0].toUpperCase() + tool.slice(1)}</button>
      {/each}
      <button onclick={() => low = Math.min(128 - rows, low + 12)} aria-label="Scroll piano roll up an octave">↑</button>
      <button onclick={() => low = Math.max(0, low - 12)} aria-label="Scroll piano roll down an octave">↓</button>
      {#if !beatWindow}<button aria-pressed={zoomed} onclick={() => zoomed = !zoomed}>Zoom</button>{/if}
      {#if zoomed && !beatWindow}<button onclick={() => page = 1 - page}>{page ? 'Earlier' : 'Later'}</button>{/if}
      <label>Velocity <TouchRange min="0.05" max="1" step="0.01" value={velocity} onchange={source ? commit : undefined} oninput={(e) => {
        velocity = e.currentTarget.valueAsNumber;
        if (selection.size) updateSelection((note) => note.velocity = velocity, false);
      }} /></label>
      <details>
        <summary>Edit notes</summary>
        <div class="hb-row note-tools">
          {#if !source}<button onclick={() => synth.history.undo()}>Undo</button><button onclick={() => synth.history.redo()}>Redo</button>{/if}
          <button disabled={!selection.size} onclick={() => clipboard = [...selection].map((n) => ({ ...n }))}>Copy</button>
          <button disabled={!clipboard.length} onclick={() => paste(clipboard, origin() - Math.min(...clipboard.map((n) => n.start)))}>Paste</button>
          <button disabled={!selection.size} onclick={() => paste([...selection], grid)}>Duplicate</button>
          <button disabled={!selection.size} onclick={() => updateSelection((n) => n.start = Math.min(clip().length - grid / 4, snap(n.start, false)))}>Quantize</button>
          <button disabled={!selection.size} onclick={() => {
            store.edit(slot, (c) => c.notes = c.notes.filter((n) => !selection.has(n)));
            if (source) commit();
          }}>Delete</button>
        </div>
      </details>
    </div>
  {/if}
  <div class="surface">
    <canvas bind:this={canvas} class="roll" class:touch-scroll={!!adaptive} class:read-only={mode === 'scroll'} style:--c={color} data-low={low} data-rows={rows} {onpointerdown} {onpointermove} onpointerup={end} onpointercancel={end} onlostpointercapture={end} {ondblclick} {onwheel}></canvas>
  </div>
</div>

<style>
  .wrap {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
  }
  .surface { position: relative; flex: 1; min-height: 0; }
  .roll-tools, .note-tools { flex-wrap: wrap; }
  .roll-tools { padding: 4px 0; }
  .roll-tools label { display: flex; align-items: center; gap: 5px; }
  .roll-tools :global(.hb-touch-range) { width: 70px; }
  .roll {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    cursor: crosshair;
    touch-action: none;
  }
  .roll.touch-scroll { touch-action: pan-y pinch-zoom; }
  .roll.read-only { cursor: auto; }
</style>
