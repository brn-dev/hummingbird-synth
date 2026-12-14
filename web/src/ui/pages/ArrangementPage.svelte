<script lang="ts">
  import { getContext, onMount, tick } from 'svelte';
  import { BEATS_PER_BAR, MAX_BARS, MAX_CLIP_BARS, MAX_TRACKS, canPlace, lastBar, nameFor, type Placement, type Track } from '../../arrangement/project';
  import { Timeline } from '../../arrangement/timeline';
  import type { Entry } from '../../state/library';
  import { PARAMS, PARAM_ID } from '../../gen/params';
  import { toPlain } from '../../state/param-math';
  import ClipEditor from '../arrangement/ClipEditor.svelte';
  import TouchRange from '../adaptive/TouchRange.svelte';
  import { onFrame } from '../frame';

  const timeline = getContext<Timeline>(Timeline);
  const tones = ['var(--osc-a)', 'var(--osc-b)', 'var(--osc-c)', 'var(--env)'];
  let presets = $state<Entry[]>([]);
  let width = $state(0);
  let trackId = $state('');
  let clipId = $state('');
  let bar = $state(0);
  let liveBar = $state(-1);
  let editing = $state(false);
  let moving = $state(false);
  let changingSound = $state(false);
  let linked = $state(timeline.primary.link.linked);
  let editorPanel: HTMLElement;
  type ClipDrag = {
    pointer: number; x: number; y: number; barWidth: number;
    clip: Placement; track: string; resize: boolean; touch: boolean;
  };
  let clipDrag: ClipDrag | undefined;
  let suppressClick = false;
  let drop = $state<{ track: string; start: number; bars: number; valid: boolean }>();
  const count = $derived(width >= 535 ? 8 : 4);
  const firstBar = $derived(Math.floor(bar / count) * count);
  const visible = $derived(Array.from({ length: count }, (_, i) => firstBar + i));
  const track = $derived($timeline.project.tracks.find((entry) => entry.id === trackId) ?? $timeline.project.tracks[0]);
  const clip = $derived(track.clips.find((entry) => entry.id === clipId));
  const userPresets = $derived(presets.filter((entry) => !entry.factory));
  const factoryPresets = $derived(presets.filter((entry) => entry.factory));
  const endBar = $derived(lastBar($timeline.project));

  onMount(() => {
    let active = true;
    void timeline.selectMonitor(track.id).catch((e) => timeline.report(e.message));
    const focus = document.activeElement;
    if (focus === document.body || focus?.closest('[hidden]') ||
      (focus?.matches(':focus-visible') && focus.closest('.hb-play-controls'))) {
      editorPanel.focus({ preventScroll: true });
    }
    let offLibrary: (() => void) | undefined;
    void timeline.primary.openLibrary().then((lib) => {
      if (!active) return;
      const read = () => presets = lib.entries.sort((a, b) => a.patch.meta.name.localeCompare(b.patch.meta.name));
      read();
      offLibrary = lib.subscribe(read);
    }).catch((e) => timeline.report(e.message));
    const offFrame = onFrame(() => liveBar = Math.floor(timeline.beat() / BEATS_PER_BAR));
    const offLink = timeline.primary.link.subscribe(() => linked = timeline.primary.link.linked);
    return () => {
      active = false;
      offLibrary?.();
      offFrame();
      offLink();
      timeline.clearMonitor();
      timeline.flush();
    };
  });

  $effect(() => {
    if ($timeline.project.tracks.some((entry) => entry.id === trackId)) return;
    choose($timeline.project.tracks[0]);
  });

  function choose(entry: Track) {
    trackId = entry.id;
    clipId = '';
    editing = false;
    moving = false;
    void timeline.selectMonitor(entry.id).catch((e) => timeline.report(e.message));
  }

  function chooseBar(entry: Track, at: number, found?: Placement) {
    if (moving && clip) {
      const moved = clip.id;
      if (!timeline.move(track.id, clip, entry.id, at)) return;
      if (track.id !== entry.id) choose(entry);
      clipId = moved;
      bar = at;
      moving = false;
      return;
    }
    if (track.id !== entry.id) choose(entry);
    clipId = found?.id ?? '';
    bar = at;
  }

  function addClip(fromSynth = false) {
    let length = 1;
    let notes: Placement['notes'] = [];
    if (fromSynth) {
      const param = PARAMS[PARAM_ID['clip.slot']];
      const slot = Math.round(toPlain(param, timeline.primary.bank.get(param.id))) - 1;
      const existing = timeline.primary.clips.clips[slot];
      length = Math.ceil(existing.length / BEATS_PER_BAR);
      if (length > MAX_CLIP_BARS) return timeline.report(`Choose a synth clip of up to ${MAX_CLIP_BARS} bars.`);
      notes = existing.notes.filter((note) => note.start < existing.length)
        .map((note) => ({ ...note, length: Math.min(note.length, existing.length - note.start) }));
    }
    const created = timeline.addClip(track.id, bar, length, notes);
    if (!created) return;
    clipId = created.id;
    editing = true;
  }

  function duplicate() {
    if (!clip) return;
    const added = timeline.duplicate(track.id, clip);
    if (!added) return;
    clipId = added.id;
    bar = added.start;
  }

  async function changeSound(preset?: string, select?: HTMLSelectElement) {
    const key = track.id;
    changingSound = true;
    try { await timeline.setSound(key, preset); }
    catch (e) {
      if (select?.isConnected && track.id === key) select.value = track.sound.preset;
      timeline.report(String((e as Error).message));
    }
    finally { changingSound = false; }
  }

  function slide(direction: number) {
    bar = Math.max(0, Math.min(MAX_BARS - 1, firstBar + direction * count));
    if (!moving) clipId = '';
  }

  function closeNotes(viaKeyboard: boolean) {
    if (clip) bar = clip.start;
    editing = false;
    if (viaKeyboard) void tick().then(() => editorPanel.querySelector<HTMLButtonElement>('.cell[aria-pressed=true]')?.focus({ preventScroll: true }));
  }

  function beginClipDrag(e: PointerEvent & { currentTarget: HTMLButtonElement }, entry: Track, found?: Placement) {
    if (!e.isPrimary || e.button !== 0) return;
    suppressClick = false;
    if (!found || moving) return;
    const ruler = e.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>('.ruler');
    const barWidth = ruler[1].getBoundingClientRect().left - ruler[0].getBoundingClientRect().left;
    const resize = e.target instanceof Element && e.target.classList.contains('clip-grip');
    clipDrag = {
      pointer: e.pointerId, x: e.clientX, y: e.clientY, barWidth,
      clip: found, track: entry.id, resize, touch: e.pointerType === 'touch',
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function updateClipDrag(e: PointerEvent & { currentTarget: HTMLDivElement }) {
    const drag = clipDrag;
    if (drag?.pointer !== e.pointerId) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drop) {
      if (Math.hypot(dx, dy) < (drag.touch ? 8 : 4)) return;
      if (drag.touch && Math.abs(dx) < Math.abs(dy) * 1.3) {
        clipDrag = undefined;
        suppressClick = true;
        return;
      }
      suppressClick = true;
    }
    const offset = Math.round(dx / drag.barWidth);
    const end = firstBar + count;
    if (drag.resize) {
      const max = Math.min(MAX_CLIP_BARS, MAX_BARS - drag.clip.start, end - drag.clip.start);
      const bars = Math.max(1, Math.min(max, drag.clip.bars + offset));
      const entry = timeline.track(drag.track);
      drop = { track: drag.track, start: drag.clip.start, bars,
        valid: !!entry && canPlace(entry, drag.clip.start, bars, drag.clip.id) };
      return;
    }
    const trackAtPointer = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('.track')).find((button) => {
      const bounds = button.getBoundingClientRect();
      return e.clientY >= bounds.top && e.clientY < bounds.bottom;
    })?.dataset.timelineTrack;
    const to = drag.touch ? drag.track : trackAtPointer;
    const start = Math.max(0, Math.min(end - 1, MAX_BARS - drag.clip.bars, drag.clip.start + offset));
    const entry = to && timeline.track(to);
    drop = { track: to ?? drag.track, start, bars: drag.clip.bars,
      valid: !!entry && canPlace(entry, start, drag.clip.bars, drag.clip.id) };
  }

  function finishClipDrag(e: PointerEvent) {
    const drag = clipDrag;
    if (drag?.pointer !== e.pointerId) return;
    const target = drop;
    clipDrag = undefined;
    drop = undefined;
    if (e.type !== 'pointerup' || !target || timeline.track(drag.track)?.clips.find((c) => c.id === drag.clip.id) !== drag.clip) return;
    if (!target.valid) {
      timeline.report('Choose an empty space long enough for the clip.');
      return;
    }
    if (drag.resize) {
      if (!timeline.editClip(drag.track, { ...drag.clip, bars: target.bars })) return;
    } else if (!timeline.move(drag.track, drag.clip, target.track, target.start)) return;
    const entry = timeline.track(target.track);
    if (entry && entry.id !== track.id) choose(entry);
    bar = target.start;
    clipId = drag.clip.id;
  }
</script>

<section class="panel arrangement" aria-label="Arrangement" tabindex="-1" bind:this={editorPanel} bind:clientWidth={width}>
  <div class="hb-row controls" role="group" aria-label="Arrangement playback">
    <button class="play" disabled={$timeline.status === 'stopping'} onclick={() => timeline.toggle()}>
      {$timeline.status === 'playing' ? 'Stop arrangement' : $timeline.status === 'starting' ? 'Cancel start' : $timeline.status === 'stopping' ? 'Stopping…' : 'Play arrangement'}
    </button>
    <label>BPM
      <input type="number" aria-label="Arrangement tempo" min="20" max="300" step="any" value={$timeline.project.bpm}
        onchange={(e) => { e.currentTarget.value = String(timeline.setTempo(e.currentTarget.valueAsNumber)); }} />
    </label>
    <button aria-pressed={$timeline.project.loop} onclick={() => timeline.toggleLoop()}>Loop</button>
    {#if linked}<span class="feedback">Link uses the shared play position.</span>{/if}
  </div>
  {#if $timeline.message}<p class="feedback" role="status">{$timeline.message}</p>{/if}
  {#if $timeline.storageConflict}
    <div class="hb-row controls" role="status">
      <span class="feedback">Another tab saved a different arrangement.</span>
      <button onclick={() => timeline.loadSaved()}>Load saved version</button>
      <button onclick={() => timeline.keepDraft()}>Overwrite with this version</button>
    </div>
  {/if}

  {#if editing && clip}
    {#key clip.id}
      <ClipEditor {timeline} trackId={track.id} {clip} close={closeNotes} />
    {/key}
    <button class="undo" disabled={!$timeline.canUndo} onclick={() => timeline.undoLast()}>Undo</button>
  {:else}
    <div class="timeline-tools">
      <button disabled={$timeline.project.tracks.length >= MAX_TRACKS} onclick={() => {
        const key = timeline.addTrack();
        const entry = key && timeline.track(key);
        if (entry) choose(entry);
      }}>Add track</button>
      <div class="hb-row pages" aria-label="Visible timeline bars">
        <button aria-label="Previous timeline bars" disabled={firstBar === 0} onclick={() => slide(-1)}>‹</button>
        <span>Bars {firstBar + 1}–{firstBar + count}</span>
        <button aria-label="Next timeline bars" disabled={firstBar + count >= MAX_BARS} onclick={() => slide(1)}>›</button>
      </div>
      <button disabled={!$timeline.canUndo} onclick={() => { moving = false; timeline.undoLast(); }}>Undo</button>
    </div>

    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="timeline-grid" style:--bars={count} onpointermove={updateClipDrag} onpointerup={finishClipDrag}
      onpointercancel={finishClipDrag} onlostpointercapture={finishClipDrag}>
      <span class="track-heading">Tracks</span>
      {#each visible as at (at)}
        <button class="ruler" class:live={at === liveBar} aria-label={`Play from bar ${at + 1}`}
          aria-pressed={!linked && $timeline.launchBar === at} disabled={linked || at >= endBar} onclick={() => timeline.setLaunchBar(at)}>{at + 1}</button>
      {/each}
      {#each $timeline.project.tracks as entry, index (entry.id)}
        <button class="track" data-timeline-track={entry.id} style:--track-color={tones[index % tones.length]} aria-pressed={track.id === entry.id} onclick={() => choose(entry)}
          aria-label={`Select ${entry.name}`}>
          <strong>{entry.name}</strong>
          <small>{entry.mute ? 'Muted' : entry.sound.name}</small>
        </button>
        {#each visible as at (at)}
          {@const found = entry.clips.find((c) => at >= c.start && at < c.start + c.bars)}
          {#if !found || at === Math.max(found.start, firstBar)}
            {@const span = found ? Math.min(found.start + found.bars, firstBar + count) - at : 1}
            {@const picked = track.id === entry.id && (found ? found.id === clipId : !clip && at === bar)}
            <button class="cell" class:placement={!!found} class:live={!found && at === liveBar}
              style:grid-column={`span ${span}`} style:--track-color={tones[index % tones.length]} aria-pressed={picked}
              aria-label={found ? `${entry.name}, ${found.name}, bar ${found.start + 1}` : `${entry.name}, empty bar ${at + 1}`}
              onpointerdown={(e) => beginClipDrag(e, entry, found)}
              onclick={(e) => {
                if (!suppressClick || e.detail === 0) chooseBar(entry, at, found);
              }}
              ondblclick={() => {
                if (suppressClick || moving) return;
                chooseBar(entry, at, found);
                if (found) editing = true;
                else addClip();
              }}>
              {#if found}<span>{found.name}</span>
                {#if found.start + found.bars <= firstBar + count}<span class="clip-grip" aria-hidden="true"></span>{/if}
              {:else if picked}<span>+</span>{/if}
            </button>
          {/if}
        {/each}
      {/each}
      {#if drop && drop.start + drop.bars > firstBar}
        {@const destination = drop.track}
        {@const row = $timeline.project.tracks.findIndex((entry) => entry.id === destination)}
        {@const start = Math.max(firstBar, drop.start)}
        {#if row >= 0}
          <div class="clip-drop" class:invalid={!drop.valid} aria-hidden="true" style:grid-row={row + 2}
            style:grid-column={`${start - firstBar + 2} / ${Math.min(firstBar + count, drop.start + drop.bars) - firstBar + 2}`}></div>
        {/if}
      {/if}
    </div>

    <div class="hb-row clip-actions">
      {#if moving}
        <span role="status">Tap an empty bar to move the clip.</span>
        <button onclick={() => moving = false}>Cancel move</button>
      {:else if clip}
        <button onclick={() => editing = true}>Edit notes</button>
        <button onclick={() => moving = true}>Move clip</button>
        <button onclick={duplicate}>Duplicate</button>
        <button onclick={() => { timeline.removeClip(track.id, clip!.id); clipId = ''; }}>Delete clip</button>
      {:else}
        <button disabled={!canPlace(track, bar, 1)} onclick={() => addClip()}>New clip</button>
        <button disabled={!canPlace(track, bar, 1)} onclick={() => addClip(true)}>Copy synth notes</button>
      {/if}
    </div>

    <details class="track-settings" open>
      <summary>{track.name} settings</summary>
      <div class="hb-row sound-row">
        <label>Sound
          <select aria-label="Track sound" value={track.sound.preset} disabled={changingSound} onchange={(e) => void changeSound(e.currentTarget.value, e.currentTarget)}>
            {#if !presets.some((entry) => entry.id === track.sound.preset)}
              <option value={track.sound.preset}>{track.sound.name}</option>
            {/if}
            {#if userPresets.length}<optgroup label="Your presets">
              {#each userPresets as entry (entry.id)}<option value={entry.id}>{entry.patch.meta.name}</option>{/each}
            </optgroup>{/if}
            <optgroup label="Factory presets">
              {#each factoryPresets as entry (entry.id)}<option value={entry.id}>{entry.patch.meta.name}</option>{/each}
            </optgroup>
          </select>
        </label>
        <button disabled={changingSound} onclick={() => void changeSound()}>Use current sound</button>
      </div>
      <div class="hb-row mixer">
        <button aria-pressed={track.mute} onclick={() => timeline.mix(track.id, { mute: !track.mute })}>Mute</button>
        <label>Level
          <TouchRange aria-label="Track level" min="0" max="1" step="0.01" value={track.volume}
            onchange={() => timeline.endEdit()}
            oninput={(e) => timeline.mix(track.id, { volume: e.currentTarget.valueAsNumber })} />
        </label>
        <button onclick={() => void timeline.audition(track.id, 48).catch((e) => timeline.report(e.message))}>Audition sound</button>
      </div>
      <div class="hb-row track-name">
        <label>Name <input aria-label="Track name" value={track.name} maxlength="40"
          onchange={(e) => {
            const name = nameFor(e.currentTarget.value, track.name);
            e.currentTarget.value = name;
            timeline.mix(track.id, { name });
          }} /></label>
        <button disabled={$timeline.project.tracks.length <= 1} onclick={() => timeline.removeTrack(track.id)}>Remove track</button>
      </div>
    </details>
  {/if}
</section>

<style>
  .arrangement { display: grid; gap: 10px; align-content: start; min-width: 0; }
  .controls, .clip-actions, .sound-row, .mixer, .track-name { flex-wrap: wrap; }
  .play { color: var(--accent); }
  label { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; }
  input[type='number'] { width: 61px; }
  .feedback { font-size: 12px; color: var(--filter); margin: 0; }
  .timeline-tools { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 5px; }
  .pages { flex-wrap: nowrap; gap: 3px; font-size: 11px; }
  .pages button { min-width: 24px; padding-inline: 5px; }
  .timeline-grid {
    position: relative; display: grid; gap: 3px;
    grid-template-columns: minmax(75px, 1.3fr) repeat(var(--bars), minmax(0, 1fr));
  }
  .track-heading { align-self: center; padding-inline-start: 5px; color: var(--text-dim); font-size: 11px; }
  .arrangement .ruler { padding: 2px; min-height: 28px; font: 11px var(--font-num); }
  .arrangement .live { box-shadow: inset 0 -3px var(--env); }
  .arrangement .track {
    padding: 4px 5px; text-align: left; min-height: 52px;
    border-inline-start: 3px solid var(--track-color);
  }
  .track strong, .track small, .cell span { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .track strong { font-size: 11px; }
  .track small { font-size: 10px; color: var(--text-dim); }
  .arrangement .cell { min-width: 0; padding: 3px; border-radius: 3px; background: var(--glass); touch-action: pan-y pinch-zoom; }
  .arrangement .cell.placement {
    position: relative; padding-inline-end: 14px; cursor: grab; user-select: none;
    background: color-mix(in srgb, var(--track-color) 25%, var(--panel)); text-align: left; font-size: 11px;
  }
  .cell .clip-grip {
    position: absolute; inset: 0 0 0 auto; width: min(14px, 30%); cursor: ew-resize;
    display: grid; place-items: center;
  }
  .clip-grip::after {
    content: ''; width: 3px; height: 15px; border-inline: 1px solid currentColor; opacity: 0.6;
  }
  .clip-drop {
    position: absolute; inset: 0; z-index: 1; pointer-events: none; border-radius: 3px;
    border: 2px solid var(--accent); background: color-mix(in srgb, var(--accent) 25%, transparent);
  }
  .clip-drop.invalid { border-style: dashed; border-color: var(--warn, #eab766); }
  .arrangement .cell[aria-pressed='true'] { outline: 1px solid var(--track-color); outline-offset: -2px; }
  .arrangement .placement[aria-pressed='true'] { color: var(--text); background: color-mix(in srgb, var(--track-color) 48%, var(--panel)); }
  .clip-actions span { color: var(--text-dim); font-size: 12px; }
  .track-settings { border-top: 1px solid var(--line); padding-block-start: 4px; }
  .track-settings summary { cursor: pointer; margin-block: 4px; }
  .sound-row, .mixer, .track-name { margin-block: 6px; }
  .sound-row select { width: min(41vw, 215px); }
  .mixer :global(.hb-touch-range) { width: 90px; }
  .track-name input { width: min(36vw, 155px); }
  .undo { justify-self: start; }
</style>
