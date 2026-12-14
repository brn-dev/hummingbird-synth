<script lang="ts">
  import { getContext, onMount } from 'svelte';
  import { DRUM_PITCH_LIMIT, DRUM_ROWS, KITS, STEPS_PER_BAR, drumNoteName, drumSoundGroups, drumSoundNotes, type DrumBars } from '../../drums/catalog';
  import { PARAMS, PARAM_ID } from '../../gen/params';
  import { toNorm, toPlain } from '../../state/param-math';
  import type { Synth } from '../../synth';
  import TouchRange from '../adaptive/TouchRange.svelte';
  import { onFrame } from '../frame';

  const synth = getContext<Synth>('synth');
  const drums = synth.drums;
  const tempo = PARAMS[PARAM_ID['global.bpm']];
  const pitchSteps = Array.from({ length: 2 * DRUM_PITCH_LIMIT + 1 }, (_, step) => step - DRUM_PITCH_LIMIT);
  let bpm = $state(toPlain(tempo, synth.bank.get(tempo.id)));
  let width = $state(0);
  let bar = $state(0);
  let half = $state(0);
  let accent = $state(false);
  let playing = $state(synth.playing);
  let starting = $state(false);
  let playStep = $state(-1);
  let focus = $state({ row: 0, col: 0 });
  let grid: HTMLDivElement;
  const count = $derived(width < 565 ? 8 : 16);
  const first = $derived(bar * STEPS_PER_BAR + (count === 8 ? half * 8 : 0));
  const steps = $derived(Array.from({ length: count }, (_, column) => first + column));

  $effect(() => { if (bar >= $drums.bars) bar = $drums.bars - 1; });

  onMount(() => {
    if (synth.host) void drums.prepare();
    return onFrame(() => {
      playing = synth.playing;
      bpm = Math.round(toPlain(tempo, synth.bank.get(tempo.id)));
      const step = Math.floor(synth.beatNow() * 4);
      playStep = drums.enabled && playing ? Math.max(0, step) % (drums.bars * STEPS_PER_BAR) : -1;
    });
  });

  async function play() {
    if (playing) {
      synth.transport(false);
      return;
    }
    if (starting) return;
    starting = true;
    try {
      if (!synth.host) await synth.start();
      if (synth.host?.ctx.state === 'suspended') await synth.host.ctx.resume();
      drums.enable(true);
      if (await drums.prepare()) synth.transport(true);
    } finally {
      starting = false;
    }
  }

  async function audition(row: number) {
    if (!synth.host) await synth.start();
    await drums.preview(row);
  }

  function setTempo(value: number) {
    if (Number.isFinite(value)) synth.setParam('global.bpm', toNorm(tempo, Math.max(tempo.min, Math.min(tempo.max, value))));
  }

  function selectKit(id: string) {
    const kit = KITS.find((entry) => entry.id === id);
    if (kit) drums.setKit(kit);
  }

  function loadGroove() {
    setTempo(drums.kit.bpm);
    drums.loadGroove();
    bar = 0;
    half = 0;
  }

  function keyStep(event: KeyboardEvent, row: number, col: number) {
    const direction = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[event.key];
    if (!direction) return;
    event.preventDefault();
    const r = Math.min(DRUM_ROWS.length - 1, Math.max(0, row + direction[0]));
    const c = Math.min(count - 1, Math.max(0, col + direction[1]));
    grid.querySelector<HTMLButtonElement>(`[data-cell="${r}:${c}"]`)?.focus();
  }
</script>

<section class="panel drum-page" aria-label="Drum sequencer" bind:clientWidth={width}>
  <div class="drum-toolbar">
    <button class="play" aria-label={playing ? 'Stop drum playback' : 'Play drums'} disabled={starting} onclick={() => void play().catch(() => {})}>
      {playing ? 'Stop' : starting ? 'Starting…' : 'Play'}
    </button>
    <button aria-pressed={$drums.enabled} onclick={() => drums.enable(!drums.enabled)}>
      {$drums.enabled ? 'Drums on' : 'Drums off'}
    </button>
    <label class="inline">BPM
      <input type="number" aria-label="Drum tempo" value={bpm} min={tempo.min} max={tempo.max} step="1"
        onchange={(e) => setTempo(e.currentTarget.valueAsNumber)} />
    </label>
    <label class="volume">Volume
      <TouchRange aria-label="Drum volume" min="0" max="1" step="0.01" value={$drums.volume}
        oninput={(e) => drums.setVolume(e.currentTarget.valueAsNumber)} />
    </label>
  </div>

  <div class="drum-toolbar kit-row">
    <label class="inline">Kit
      <select aria-label="Drum kit" value={$drums.kit.id} onchange={(e) => selectKit(e.currentTarget.value)}>
        {#each KITS as kit (kit.id)}<option value={kit.id}>{kit.name}</option>{/each}
      </select>
    </label>
    <button aria-label={`Load ${$drums.kit.name} groove at ${$drums.kit.bpm} BPM`} onclick={loadGroove}>Load groove</button>
  </div>

  {#if $drums.status === 'error'}
    <div class="drum-toolbar" role="status">Kit samples could not load.
      <button onclick={() => void drums.prepare()}>Retry</button>
    </div>
  {/if}

  <div class="pattern-tools">
    <label class="inline">Length
      <select aria-label="Drum loop length" value={$drums.bars} onchange={(e) => drums.setBars(Number(e.currentTarget.value) as DrumBars)}>
        {#each [1, 2, 4] as n (n)}<option value={n}>{n} {n === 1 ? 'bar' : 'bars'}</option>{/each}
      </select>
    </label>
    {#if $drums.bars > 1}
      <div class="bar-buttons" role="group" aria-label="Bar to edit">
        <span aria-hidden="true">Bar</span>
        {#each Array.from({ length: $drums.bars }, (_, i) => i) as i (i)}
          <button aria-label={`Bar ${i + 1}`} aria-pressed={bar === i} class:playing-bar={playStep >= 0 && Math.floor(playStep / STEPS_PER_BAR) === i}
            onclick={() => { bar = i; half = 0; }}>{i + 1}</button>
        {/each}
      </div>
    {/if}
    <button aria-pressed={accent} onclick={() => accent = !accent}>Accent</button>
  </div>

  {#if count === 8}
    <div class="beat-pages" role="group" aria-label="Beats to edit">
      <button aria-pressed={half === 0} onclick={() => half = 0}>Beats 1–2</button>
      <button aria-pressed={half === 1} onclick={() => half = 1}>Beats 3–4</button>
    </div>
  {/if}

  <div class="step-grid" bind:this={grid} role="group" aria-label="Drum pattern" style:--columns={count}>
    <span aria-hidden="true"></span>
    {#each steps as step (step)}
      <span class="beat-marker" class:current={step === playStep} aria-hidden="true">
        {step % 4 === 0 ? Math.floor((step % STEPS_PER_BAR) / 4) + 1 : '·'}
      </span>
    {/each}
    {#each DRUM_ROWS as track, row (track.name)}
      <button class="lane" aria-label={`Preview ${track.name}`} onclick={() => void audition(row).catch(() => {})}>{track.short}</button>
      {#each steps as step, col (step)}
        {@const value = $drums.pattern[row][step]}
        <button class="step" class:downbeat={step % 4 === 0} class:current={step === playStep} class:accented={value >= 1}
          aria-label={`${track.name}, step ${step + 1}`} aria-pressed={value > 0} data-cell={`${row}:${col}`}
          tabindex={focus.row === row && (focus.col % count) === col ? 0 : -1}
          onfocus={() => focus = { row, col }}
          onkeydown={(e) => keyStep(e, row, col)}
          onclick={() => {
            if (drums.toggleStep(row, step, accent) && !playing) void audition(row).catch(() => {});
          }}></button>
      {/each}
    {/each}
  </div>

  <div class="drum-toolbar pattern-actions">
    <button disabled={!$drums.canUndo} onclick={() => drums.undoPattern()}>Undo pattern</button>
    <button disabled={!$drums.pattern.some((row) => row.some(Boolean))} onclick={() => drums.clear()}>Clear pattern</button>
  </div>

  <details class="sounds">
    <summary>Kit sounds and levels</summary>
    {#if $drums.kit.synthesizedSounds}
      {@const synthesized = $drums.kit.synthesizedSounds.every((id, row) => $drums.sounds[row] === id)}
      <button onclick={() => drums.setKit($drums.kit, !synthesized)}>
        {synthesized ? 'Use kit defaults' : 'Use synthesized sounds'}
      </button>
    {/if}
    {#each DRUM_ROWS as track, row (track.name)}
      {@const percent = `${Math.round($drums.laneVolumes[row] * 100)}%`}
      {@const note = drumSoundNotes[$drums.sounds[row]]}
      <div class="sound">
        <label>{track.name}
          <select aria-label={`${track.name} sound`} value={$drums.sounds[row]} onchange={(e) => {
            drums.setSound(row, e.currentTarget.value);
            void audition(row).catch(() => {});
          }}>
            {#each drumSoundGroups[row] as group (group.label)}
              <optgroup label={group.label}>
                {#each group.sounds as [id, name] (id)}<option value={id}>{name}</option>{/each}
              </optgroup>
            {/each}
          </select>
        </label>
        <button aria-label={`Audition ${track.name}`} onclick={() => void audition(row).catch(() => {})}>Preview</button>
        <div class="lane-mix">
          <label class="lane-volume">
            <span>Volume</span>
            <TouchRange aria-label={`${track.name} volume`} aria-valuetext={percent} min="0" max="1" step="0.01"
              value={$drums.laneVolumes[row]} oninput={(e) => drums.setLaneVolume(row, e.currentTarget.valueAsNumber)} />
            <span class="level" aria-hidden="true">{percent}</span>
          </label>
          <label class="lane-pitch">
            <span>Pitch</span>
            <select aria-label={`${track.name} pitch`} value={String($drums.lanePitches[row])} onchange={(e) => {
              drums.setLanePitch(row, Number(e.currentTarget.value));
              if (!playing) void audition(row).catch(() => {});
            }}>
              {#each pitchSteps as step (step)}
                <option value={String(step)}>{step > 0 ? '+' : ''}{step} st{note === undefined ? '' : ` · ${drumNoteName(note + step)}`}</option>
              {/each}
            </select>
          </label>
        </div>
      </div>
    {/each}
    <a class="credits" href={`${import.meta.env.BASE_URL}drums/credits.html`} target="_blank" rel="noreferrer">Sample credits and license</a>
  </details>
</section>

<style>
  .drum-page { display: grid; align-content: start; gap: 9px; min-width: 0; }
  .drum-toolbar, .pattern-tools, .beat-pages, .bar-buttons { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .play { color: var(--accent); min-width: 50px; }
  .inline, .volume { display: flex; gap: 5px; align-items: center; font-size: 11px; }
  input[type='number'] { width: 61px; }
  .volume :global(.hb-touch-range) { width: 78px; }
  .kit-row select { max-width: 155px; }
  .pattern-tools { justify-content: space-between; }
  .bar-buttons { gap: 3px; }
  .bar-buttons span { font-size: 11px; margin-inline-end: 2px; }
  .bar-buttons button { min-width: 27px; padding-inline: 5px; }
  .bar-buttons .playing-bar { box-shadow: inset 0 -2px var(--accent); }
  .beat-pages { display: grid; grid-template-columns: repeat(2, 1fr); gap: 5px; }
  .step-grid {
    display: grid;
    grid-template-columns: minmax(48px, 0.9fr) repeat(var(--columns), minmax(0, 0.49fr));
    gap: 3px;
  }
  .beat-marker {
    text-align: center;
    color: var(--text-faint);
    font: 11px/1.5 var(--font-num);
  }
  .beat-marker.current { color: var(--accent); }
  .drum-page .lane { padding-inline: 4px; font-size: 10px; text-align: start; }
  .drum-page .step {
    padding: 0;
    border-radius: 3px;
    background: var(--glass);
    touch-action: pan-y pinch-zoom;
  }
  .drum-page .step.downbeat { background: var(--panel-2); border-color: color-mix(in srgb, var(--line), var(--text-faint) 26%); }
  .drum-page .step[aria-pressed='true'] { background: color-mix(in srgb, var(--accent) 54%, var(--glass)); }
  .drum-page .step.accented { background: color-mix(in srgb, var(--accent) 86%, var(--glass)); }
  .drum-page .step.current { box-shadow: inset 0 -3px var(--text); }
  .pattern-actions button { min-height: 31px; font-size: 11px; }
  .sounds { padding-inline: 5px; }
  .sounds summary { cursor: pointer; }
  .sounds summary + button { margin-block: 6px 0; }
  .sound { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; gap: 5px 7px; max-width: 390px; padding-block: 7px; }
  .sound + .sound { border-block-start: 1px solid var(--line); }
  .sound label { display: grid; min-width: 0; gap: 3px; font-size: 11px; }
  .lane-mix { grid-column: 1 / -1; display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 9px; }
  .sound .lane-volume { grid-template-columns: auto minmax(0, 1fr) 4ch; align-items: center; gap: 5px; }
  .sound .lane-pitch { grid-template-columns: auto auto; align-items: center; gap: 5px; }
  .level { text-align: end; font-family: var(--font-num); }
  .credits { display: inline-block; margin-block: 6px 2px; color: var(--accent); font-size: 11px; }
</style>
