<script lang="ts">
  import TouchRange from './TouchRange.svelte';
  import { onMount } from 'svelte';
  import type { Synth } from '../../synth';
  import Keyboard from '../primitives/Keyboard.svelte';
  import Wheels from '../primitives/Wheels.svelte';
  import MidiButton from '../primitives/MidiButton.svelte';
  import type { KeyboardSize } from './workspaces';
  import { adaptiveControls } from './instrument.svelte';

  const { synth, size, compact, handheld, onsize, midi = true }: {
    synth: Synth; size: KeyboardSize; compact: boolean; handheld: boolean; onsize: (size: KeyboardSize) => void; midi?: boolean;
  } = $props();
  const adaptive = adaptiveControls();
  const notes = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  let octave = $state(4);
  let octaves = $state(0);
  let velocity = $state(0.8);
  let dynamic = $state(false);
  let showWheels = $state(false);
  let sustain = $state(false);
  let latch = $state<'off' | 'note' | 'chord'>('off');
  let root = $state(0);
  let mode = $state('off');
  let constrain = $state(false);
  let reset = $state(0);
  const scale = $derived(mode === 'off' ? undefined : new Set(
    (mode === 'major' ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10]).map((n) => (n + root) % 12)));
  const low = $derived((octave + 1) * 12);
  const high = $derived(Math.min(120, low + (octaves || (compact ? 1 : handheld ? 2 : 3)) * 12));
  const height = $derived(size === 'compact' ? 51 : size === 'expanded' ? (compact ? 110 : 132) : 78);

  function panic() {
    reset++;
    if (adaptive) adaptive.panicCount++;
    synth.stopPreview();
    synth.allNotesOff();
  }
  onMount(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && e.shiftKey) panic(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
</script>

<section class="performance-keys" class:handheld aria-label="Performance keyboard" data-size={size}>
  <div class="hb-row keyboard-toolbar">
    {#if !handheld}<button class="show" aria-expanded={size !== 'hidden'} onclick={() => onsize(size === 'hidden' ? 'normal' : 'hidden')} title="Show or hide keyboard">
      <svg viewBox="0 0 20 16" width="17" height="14" aria-hidden="true"><rect x="1" y="2" width="18" height="12" rx="2" fill="none" stroke="currentColor"/><path d="M5 2v7m5-7v7m5-7v7" stroke="currentColor" stroke-width="2"/></svg>
      <span>Keys</span>
    </button>{/if}
    {#if size !== 'hidden'}
      <div class="hb-row octave">
        <button aria-label="Octave down" disabled={octave === 1} onclick={() => octave--}>−</button>
        <span>C{octave}</span>
        <button aria-label="Octave up" disabled={octave === 8} onclick={() => octave++}>+</button>
      </div>
      {#if !handheld}
        <button aria-pressed={sustain} onclick={() => sustain = !sustain}>Sustain</button>
        <button aria-pressed={latch !== 'off'} onclick={() => latch = latch === 'off' ? 'note' : 'off'}>Latch</button>
      {/if}
      <details class="keyboard-settings">
        <summary aria-label="Keyboard settings" title="Keyboard settings">{handheld ? 'Options' : '•••'}</summary>
        <div class="keyboard-options">
          <label>Keyboard size <select value={size} onchange={(e) => onsize(e.currentTarget.value as KeyboardSize)}>
            <option value="compact">Compact</option><option value="normal">Normal</option><option value="expanded">Expanded</option><option value="hidden">Hidden</option>
          </select></label>
          <label>Range <select bind:value={octaves}><option value={0}>Adaptive</option>{#each [1, 2, 3, 4] as n (n)}<option value={n}>{n} octave{n === 1 ? '' : 's'}</option>{/each}</select></label>
          <label>Velocity <TouchRange min="0.05" max="1" step="0.01" bind:value={velocity} /></label>
          <label><input type="checkbox" bind:checked={dynamic} /> Position-based velocity</label>
          <label><input type="checkbox" bind:checked={showWheels} /> Pitch and mod wheels</label>
          {#if handheld}<label><input type="checkbox" bind:checked={sustain} /> Sustain</label>{/if}
          {#if midi}<MidiButton {synth} />{/if}
          <label>Latch mode <select bind:value={latch}><option value="off">Off</option><option value="note">Note latch</option><option value="chord">Chord latch</option></select></label>
          <label>Scale <select bind:value={mode}><option value="off">Off</option><option value="major">Major</option><option value="minor">Minor</option></select></label>
          {#if scale}
            <label>Root <select bind:value={root}>{#each notes as note, n (note)}<option value={n}>{note}</option>{/each}</select></label>
            <label><input type="checkbox" bind:checked={constrain} /> Restrict to scale</label>
          {/if}
        </div>
      </details>
    {/if}
    <button class="panic" onclick={panic} title="All notes off (Shift+Esc)">Panic</button>
  </div>
  <div class="keybed" hidden={size === 'hidden'} style:--keyboard-height={`${height}px`}>
    {#if showWheels}<Wheels {synth} />{/if}
    <div class="piano"><Keyboard {synth} {low} {high} {velocity} {dynamic} {sustain} {latch} {scale} constrain={constrain && !!scale} {reset} hidden={size === 'hidden'} /></div>
  </div>
</section>

<style>
  .performance-keys { min-width: 0; display: grid; gap: 5px; }
  .keyboard-toolbar { gap: 5px; }
  .show, .octave { display: inline-flex; align-items: center; gap: 5px; }
  .octave span { min-width: 2ch; font: 11px var(--font-num); text-align: center; }
  .octave button { padding-inline: 8px; }
  .panic { margin-left: auto; color: var(--text-dim); }
  .keybed { display: flex; gap: 6px; align-items: stretch; }
  .keybed[hidden] { display: none; }
  .piano { flex: 1; min-width: 0; }
  details { position: relative; }
  details summary { list-style: none; cursor: pointer; min-width: 30px; text-align: center; }
  .keyboard-options {
    position: absolute; z-index: 5; bottom: calc(100% + 6px); right: 0;
    display: grid; gap: 4px; width: min(230px, calc(100vw - 28px));
    max-height: 55dvh; overflow: auto;
    padding: 8px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--panel);
  }
  .keyboard-options label { display: flex; justify-content: space-between; gap: 8px; align-items: center; }
  .keyboard-options :global(.hb-touch-range) { flex: 1; }
  .handheld .keyboard-toolbar { position: relative; }
  .handheld details { position: static; }
  .handheld details summary { min-height: var(--target); align-content: center; padding-inline: 9px; }
  .handheld .keyboard-options { left: 0; right: auto; }
  @media (max-width: 370px) {
    .show span { display: none; }
    .keyboard-toolbar { gap: 2px; }
    .keyboard-toolbar button { padding-inline: 5px; }
  }
</style>
