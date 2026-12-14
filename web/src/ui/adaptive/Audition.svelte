<script lang="ts">
  import { onMount } from 'svelte';
  import { PARAMS, PARAM_ID } from '../../gen/params';
  import type { Synth } from '../../synth';
  import { toPlain } from '../../state/param-math';
  import { adaptiveControls } from './instrument.svelte';

  const { synth }: { synth: Synth } = $props();
  const adaptive = adaptiveControls();
  const MODES = { note: 'Sustained note', chord: 'Sustained chord', repeat: 'Repeating note', progression: 'Chord progression', clip: 'Selected clip' };
  let mode = $state<keyof typeof MODES>('note');
  let playing = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ids: number[] = [];
  function release() {
    for (const id of ids) synth.releaseNote(id);
    ids = [];
  }
  function stop() {
    clearTimeout(timer);
    release();
    if (mode === 'clip' && synth.previewing) synth.stopPreview();
    playing = false;
  }
  $effect(() => { if (adaptive?.panicCount) stop(); });
  function play() {
    if (playing) { stop(); return; }
    playing = true;
    if (mode === 'clip') {
      const slot = PARAM_ID['clip.slot'];
      synth.preview(toPlain(PARAMS[slot], synth.bank.get(slot)) - 1);
      playing = synth.previewing;
      return;
    }
    const cycle = [[48, 55, 60, 63], [44, 51, 56, 60], [51, 58, 63, 67], [46, 53, 58, 62]];
    let step = 0;
    const strike = (notes: number[]) => { release(); ids = notes.map((n) => synth.noteOn(n, 0.72)); };
    if (mode === 'note' || mode === 'chord') { strike(mode === 'note' ? [60] : cycle[0]); return; }
    const bpm = PARAM_ID['global.bpm'];
    const pulse = () => {
      const duration = 60_000 / toPlain(PARAMS[bpm], synth.bank.get(bpm)) * (mode === 'repeat' ? 1 : 4);
      strike(mode === 'repeat' ? [60] : cycle[step++ % cycle.length]);
      timer = setTimeout(() => { release(); timer = setTimeout(pulse, duration * 0.17); }, duration * 0.83);
    };
    pulse();
  }
  onMount(() => {
    const onVisibility = () => { if (document.hidden && mode !== 'clip') stop(); };
    const off = synth.onPatch(stop);
    const previewOff = synth.onPreview(() => { if (mode === 'clip') playing = synth.previewing; });
    document.addEventListener('visibilitychange', onVisibility);
    return () => { off(); previewOff(); stop(); document.removeEventListener('visibilitychange', onVisibility); };
  });
</script>

<div class="hb-row audition">
  <button aria-pressed={playing} onclick={play}>{playing ? 'Stop audition' : 'Audition'}</button>
  <select title="Audition mode" aria-label="Audition mode" value={mode} onchange={(e) => { stop(); mode = e.currentTarget.value as keyof typeof MODES; }}>
    {#each Object.entries(MODES) as [id, label] (id)}<option value={id}>{label}</option>{/each}
  </select>
</div>

<style>
  .audition { gap: 3px; white-space: nowrap; }
  select { width: min(112px, 30vw); }
</style>
