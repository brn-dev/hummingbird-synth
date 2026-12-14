<script lang="ts">
  import TouchRange from '../adaptive/TouchRange.svelte';
  import { getContext, onMount } from 'svelte';
  import { TEL } from '../../gen/protocol';
  import type { Synth } from '../../synth';
  import type { ClipNote, ClipStore } from '../../state/seq';
  import { fitCanvas, onFrame } from '../frame';
  import { adaptiveControls } from '../adaptive/instrument.svelte';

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
  let canvas = $state<HTMLCanvasElement>();
  let surface: HTMLDivElement;
  let editor: HTMLDivElement;
  let version = $state(0);
  // the keys in view: `rows` of them from `low`, fitted to a clip's notes when it's picked
  let low = $state(51);
  let rows = $state(19);
  /** The keyboard's cursor (beat, key), drawn while the roll has focus. */
  let cursor = $state({ beat: 0, key: 60 });
  let focused = $state(false);
  type Tool = 'scroll' | 'draw' | 'select' | 'erase';
  const startsWithTouch = matchMedia('(pointer: coarse)').matches;
  let mode = $state<Tool>(adaptive ? (startsWithTouch ? 'scroll' : 'select') : 'draw');
  let selection = $state<Set<ClipNote>>(new Set());
  let clipboard = $state<ClipNote[]>([]);
  let zoomed = $state(false);
  let page = $state(0);
  let velocity = $state(0.8);
  const high = $derived(low + rows - 1);
  const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
  type Point = { beat: number; key: number };
  type Operation = 'draw' | 'move' | 'start' | 'end' | 'marquee' | 'erase';
  type Gesture = {
    pointer: number; x: number; y: number; point: Point; op: Operation;
    touch: boolean; editTouch: boolean; additive: boolean; target?: ClipNote;
    notes: ClipNote[]; started: boolean;
  };
  type Draft = {
    replace?: Map<ClipNote, ClipNote>;
    added?: ClipNote;
    bounds?: { from: Point; to: Point };
  };
  let gesture: Gesture | undefined;
  let draft = $state.raw<Draft>();
  let pointerCursor = $state('');
  let lastPointerWasTouch = startsWithTouch;
  const fit = (s: number) => {
    const keys = store.clips[s].notes.map((n) => n.key);
    const [lo, hi] = keys.length ? [Math.min(...keys), Math.max(...keys)] : [60, 60];
    rows = Math.max(19, Math.min(49, hi - lo + 7));
    low = Math.max(0, Math.min(128 - rows, Math.round((lo + hi) / 2 - (rows - 1) / 2)));
  };
  $effect(() => { fit(slot); selection = new Set(); page = 0; cancel(); });
  $effect(() => { void beatWindow?.start; void beatWindow?.length; void grid; cancel(); });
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
    void draft;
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
    const drawNote = (n: ClipNote, picked: boolean) => {
      if (n.key < low || n.key > high) return;
      const left = X(n.start) + dpr;
      const width = Math.max(2 * dpr, duration(n.length) - 2 * dpr);
      g.globalAlpha = 0.35 + 0.65 * n.velocity;
      g.fillStyle = col;
      g.fillRect(left, Y(n.key) + dpr, width, kh - 2 * dpr);
      g.globalAlpha = 1;
      if (picked) {
        g.strokeStyle = '#fff';
        g.strokeRect(left, Y(n.key) + dpr, width, kh - 2 * dpr);
        if (width > 8 * dpr) {
          g.fillStyle = 'rgba(255,255,255,0.65)';
          for (const x of [left + 3 * dpr, left + width - 4 * dpr]) {
            g.fillRect(x, Y(n.key) + kh * 0.25, dpr, kh * 0.5);
          }
        }
      }
    };
    for (const note of cl.notes) drawNote(draft?.replace?.get(note) ?? note, selection.has(note));
    if (draft?.added) drawNote(draft.added, true);
    if (draft?.bounds) {
      const { from, to } = draft.bounds;
      const x = X(Math.min(from.beat, to.beat));
      const y = Y(Math.max(from.key, to.key));
      const width = duration(Math.abs(from.beat - to.beat));
      const height = (Math.abs(from.key - to.key) + 1) * kh;
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.fillRect(x, y, width, height);
      g.strokeStyle = 'rgba(255,255,255,0.72)';
      g.strokeRect(x, y, width, height);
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

  function at(e: MouseEvent): Point {
    const r = canvas!.getBoundingClientRect();
    const cl = clip();
    const row = Math.floor(((e.clientY - r.top) / r.height) * (high - low + 1));
    return { beat: clamp(origin() + ((e.clientX - r.left) / r.width) * span(), 0, cl.length), key: clamp(high - row, low, high) };
  }
  function hit(p: Point) {
    return clip().notes.findLast((n) => n.key === p.key && p.beat >= n.start && p.beat < n.start + n.length);
  }
  const snap = (b: number, free: boolean) => (free ? b : Math.round(b / grid) * grid);

  function noteZone(note: ClipNote, point: Point, touch = false): 'move' | 'start' | 'end' {
    const pxPerBeat = canvas!.getBoundingClientRect().width / span();
    const edge = Math.min(note.length * 0.24, (touch ? 12 : 7) / pxPerBeat);
    if (note.start >= origin() && point.beat - note.start < edge) return 'start';
    if (note.start + note.length <= origin() + span() && note.start + note.length - point.beat < edge) return 'end';
    return 'move';
  }

  function select(notes: ClipNote[]) {
    selection = new Set(notes);
    if (notes.length === 1) {
      cursor = { beat: notes[0].start, key: notes[0].key };
      velocity = notes[0].velocity;
    }
  }

  function newNote(point: Point, end = point.beat): ClipNote {
    const start = Math.floor(point.beat / grid) * grid;
    const length = Math.min(clip().length - start, Math.max(grid, snap(end, false) - start));
    return { start, length, key: point.key, velocity, chance: 1, bend: 0 };
  }

  function insert(note: ClipNote) {
    if (note.length <= 0 || allowNotes?.(1) === false) return;
    store.edit(slot, (c) => c.notes.push(note));
    select([note]);
    commit();
    audition(note.key, note.velocity);
  }

  function remove(notes: ClipNote[]) {
    if (!notes.length) return;
    const removed = new Set(notes);
    store.edit(slot, (c) => c.notes = c.notes.filter((note) => !removed.has(note)));
    commit();
  }

  function onpointerdown(e: PointerEvent): void {
    if (e.button !== 0 || !e.isPrimary || gesture || mode === 'scroll') return;
    const point = at(e);
    const target = hit(point);
    const touch = e.pointerType === 'touch';
    lastPointerWasTouch = touch;
    const draw = mode === 'draw' || e.ctrlKey || e.metaKey;
    const op = mode === 'erase' || (target && e.altKey) ? 'erase'
      : target ? noteZone(target, point, touch) : draw ? 'draw' : 'marquee';
    gesture = {
      pointer: e.pointerId, x: e.clientX, y: e.clientY, point, op, touch, target,
      editTouch: e.target instanceof Element && e.target.classList.contains('touch-note'),
      additive: e.shiftKey, notes: target ? (selection.has(target) ? [...selection] : [target]) : [],
      started: false,
    };
    if (!touch) editor.focus({ preventScroll: true });
    surface.setPointerCapture(e.pointerId);
  }

  function transform(notes: ClipNote[], op: 'move' | 'start' | 'end', beat: number, key = 0) {
    const spaceBefore = Math.min(...notes.map((n) => n.start));
    const spaceAfter = Math.max(0, Math.min(...notes.map((n) => clip().length - n.start - n.length)));
    const shorten = Math.min(...notes.map((n) => Math.max(0, n.length - grid / 4)));
    const delta = op === 'start' ? clamp(beat, -spaceBefore, shorten)
      : op === 'end' ? clamp(beat, -shorten, spaceAfter) : clamp(beat, -spaceBefore, spaceAfter);
    const transpose = clamp(key, -Math.min(...notes.map((n) => n.key)), 127 - Math.max(...notes.map((n) => n.key)));
    return new Map(notes.map((n) => [n, {
      ...n,
      start: n.start + (op === 'end' ? 0 : delta),
      length: n.length + (op === 'start' ? -delta : op === 'end' ? delta : 0),
      key: n.key + transpose,
    }]));
  }

  function applyNotes(changes: Map<ClipNote, ClipNote>) {
    if (![...changes].some(([n, next]) => n.start !== next.start || n.length !== next.length || n.key !== next.key)) return;
    store.edit(slot, (c) => {
      for (const n of c.notes) {
        const next = changes.get(n);
        if (next) Object.assign(n, next);
      }
    });
    commit();
  }

  function onpointermove(e: PointerEvent): void {
    const point = at(e);
    const action = gesture;
    if (!action) {
      const target = mode !== 'scroll' && hit(point);
      pointerCursor = target && mode !== 'erase' ? noteZone(target, point) === 'move' ? 'grab' : 'ew-resize' : '';
      return;
    }
    if (action.pointer !== e.pointerId) return;
    const dx = Math.abs(e.clientX - action.x);
    const dy = Math.abs(e.clientY - action.y);
    if (!action.started) {
      if (Math.hypot(dx, dy) < (action.touch ? 8 : 4)) return;
      action.started = true;
      if (action.touch && !action.editTouch && (action.op !== 'draw' || dx < dy * 1.3)) {
        cancel();
        return;
      }
      if (action.notes.length && action.op !== 'erase' && !selection.has(action.target!)) select(action.notes);
    }
    if (action.op === 'marquee') {
      draft = { bounds: { from: action.point, to: point } };
    } else if (action.op === 'draw') {
      draft = { added: newNote(action.point, point.beat) };
    } else if (action.op !== 'erase') {
      const previous = draft?.replace?.get(action.target!) ?? action.target!;
      const time = snap(point.beat - action.point.beat, e.shiftKey);
      const pitch = action.op === 'move' ? point.key - action.point.key : 0;
      const replace = transform(action.notes, action.op, time, pitch);
      const next = replace.get(action.target!)!;
      if (next.key !== previous.key) audition(next.key, next.velocity);
      draft = { replace };
      pointerCursor = action.op === 'move' ? 'grabbing' : 'ew-resize';
    }
  }

  function cancel() {
    gesture = undefined;
    draft = undefined;
    pointerCursor = '';
  }

  function end(e: PointerEvent) {
    const action = gesture;
    if (action?.pointer !== e.pointerId) return;
    const result = draft;
    cancel();
    if (e.type !== 'pointerup') return;
    if (action.started) {
      if (result?.replace) applyNotes(result.replace);
      if (result?.added) insert(result.added);
      if (result?.bounds) {
        const { from, to } = result.bounds;
        const enclosed = clip().notes.filter((n) => n.key >= Math.min(from.key, to.key) &&
          n.key <= Math.max(from.key, to.key) && n.start < Math.max(from.beat, to.beat) &&
          n.start + n.length > Math.min(from.beat, to.beat));
        select(action.additive ? [...selection, ...enclosed] : enclosed);
      }
    } else if (action.target) {
      const note = action.target;
      if (!clip().notes.includes(note)) return;
      if (action.op === 'erase') remove([note]);
      else if (action.additive) select(selection.has(note) ? [...selection].filter((n) => n !== note) : [...selection, note]);
      else {
        select([note]);
        audition(note.key, note.velocity);
      }
    } else if (action.op === 'draw') insert(newNote(action.point));
    else if (!action.additive && action.op === 'marquee') select([]);
  }

  function ondblclick(e: MouseEvent) {
    const point = at(e);
    const note = hit(point);
    if (!adaptive && note) remove([note]);
    else if (mode === 'select' && !lastPointerWasTouch && !note) insert(newNote(point));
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
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    focused = true;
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
        if (selection.size) applyNotes(transform([...selection], e.shiftKey ? 'end' : 'move', d));
        else if (e.shiftKey && i >= 0) applyNotes(transform([clip().notes[i]], 'end', d));
        else move(cursor.beat + d, cursor.key);
        break;
      }
      case 'ArrowUp':
      case 'ArrowDown': {
        const d = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 12 : 1);
        if (selection.size) {
          applyNotes(transform([...selection], 'move', 0, d));
          const current = [...selection][0];
          move(current.start, current.key);
          audition(current.key, current.velocity);
        } else move(cursor.beat, cursor.key + d);
        break;
      }
      case 'Enter':
      case ' ':
        if (i >= 0) remove([clip().notes[i]]);
        else insert(newNote(cursor));
        break;
      case 'Delete':
      case 'Backspace':
        if (selection.size) remove([...selection]);
        else if (i >= 0) remove([clip().notes[i]]);
        break;
      case 'Escape':
        if (!gesture && !selection.size) return;
        cancel();
        select([]);
        break;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
  }

  const label = () => {
    void version;
    const c = clip();
    return `Clip ${slot + 1}: ${c.notes.length} notes over ${c.length} beats. ${selection.size} selected. Cursor at beat ${cursor.beat + 1}, ${noteName(cursor.key)}${under() >= 0 ? ', on a note' : ''}. Arrows move, Enter adds or removes a note.`;
  };

  let scrolled = 0;
  function onwheel(e: WheelEvent): void {
    if (mode === 'scroll' || e.ctrlKey || e.metaKey || gesture || !e.deltaY) return;
    const note = !adaptive && hit(at(e));
    if (note) {
      e.preventDefault();
      store.edit(slot, () => { note.velocity = clamp(note.velocity - e.deltaY / 1000, 0.05, 1); });
      return;
    }
    if ((e.deltaY < 0 && low === 128 - rows) || (e.deltaY > 0 && low === 0)) return;
    e.preventDefault();
    scrolled += e.deltaY;
    const keys = Math.trunc(scrolled / 40);
    if (!keys) return;
    scrolled -= keys * 40;
    low = Math.max(0, Math.min(128 - rows, low - keys));
  }

  const touchNotes = $derived.by(() => {
    void version;
    if (!adaptive || (mode !== 'select' && mode !== 'draw')) return [];
    const start = origin();
    const length = span();
    return [...selection].filter((n) => n.key >= low && n.key <= high &&
      n.start < start + length && n.start + n.length > start).map((note) => {
        const left = Math.max(start, note.start);
        const right = Math.min(start + length, note.start + note.length);
        return {
          note, left: (left - start) / length * 100, width: (right - left) / length * 100,
          top: (high - note.key) / rows * 100, height: 100 / rows,
        };
      });
  });
</script>

<!-- an application region: a custom keyboard-driven editor (keys in the header comment) -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  class="wrap"
  tabindex="0"
  role="application"
  aria-roledescription="piano roll"
  aria-label={label()}
  bind:this={editor}
  {onkeydown}
  onfocus={(e) => (focused = e.currentTarget.matches(':focus-visible'))}
  onblur={() => (focused = false)}
>
  {#if adaptive}
    <div class="roll-tools hb-row">
      {#each ['scroll', 'draw', 'select', 'erase'] as tool (tool)}
        <button aria-pressed={mode === tool} onclick={() => { mode = tool as Tool; cancel(); }}>{tool[0].toUpperCase() + tool.slice(1)}</button>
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
          <button disabled={!selection.size} onclick={() => remove([...selection])}>Delete</button>
        </div>
      </details>
    </div>
  {/if}
  {#if adaptive && mode === 'select'}
    <span class="roll-hint">{startsWithTouch ? 'Tap a note, then drag to move or resize' : 'Double-click to add · Drag note edges to resize'}</span>
  {/if}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="surface" class:select-tool={mode === 'select'} class:read-only={mode === 'scroll'} class:erase-tool={mode === 'erase'}
    style:cursor={pointerCursor || null} bind:this={surface} {onpointerdown} {onpointermove} onpointerup={end}
    onpointercancel={end} onlostpointercapture={end} {ondblclick} {onwheel}>
    <canvas bind:this={canvas} class="roll" class:touch-scroll={!!adaptive} style:--c={color} data-low={low} data-rows={rows}></canvas>
    {#each touchNotes as item (item.note)}
      <div class="touch-note" aria-hidden="true" style:left={item.left + '%'} style:top={item.top + '%'}
        style:width={item.width + '%'} style:height={item.height + '%'}></div>
    {/each}
  </div>
</div>

<style>
  .wrap {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
  }
  .surface { position: relative; flex: 1; min-height: 0; overflow: hidden; cursor: crosshair; }
  .surface.select-tool, .surface.read-only { cursor: default; }
  .surface.erase-tool { cursor: cell; }
  .roll-hint { color: var(--text-dim); padding-block: 0 4px; font-size: 11px; }
  .roll-tools, .note-tools { flex-wrap: wrap; }
  .roll-tools { padding: 4px 0; }
  .roll-tools label { display: flex; align-items: center; gap: 5px; }
  .roll-tools :global(.hb-touch-range) { width: 70px; }
  .roll {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    touch-action: none;
  }
  .roll.touch-scroll { touch-action: pan-y pinch-zoom; }
  .touch-note { display: none; position: absolute; touch-action: none; }
  @media (any-pointer: coarse) {
    .touch-note { display: block; }
  }
</style>
