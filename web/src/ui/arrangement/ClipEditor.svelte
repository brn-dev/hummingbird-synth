<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { Timeline } from '../../arrangement/timeline';
  import { BEATS_PER_BAR, MAX_CLIP_BARS, nameFor, type Placement } from '../../arrangement/project';
  import { ClipStore, emptyClip } from '../../state/seq';
  import PianoRoll from '../seq/PianoRoll.svelte';

  let { timeline, trackId, clip, close }: {
    timeline: Timeline; trackId: string; clip: Placement; close: () => void;
  } = $props();
  const store = new ClipStore();
  let bar = $state(0);
  let synced = untrack(() => clip);
  let reloading = false;
  store.load(0, { ...emptyClip(), notes: synced.notes, length: synced.bars * BEATS_PER_BAR });

  $effect(() => {
    const next = clip;
    if (next.bars !== synced.bars || next.notes !== synced.notes) {
      reloading = true;
      store.load(0, { ...emptyClip(), notes: next.notes, length: next.bars * BEATS_PER_BAR });
      reloading = false;
    }
    synced = next;
    if (bar >= next.bars) bar = next.bars - 1;
  });

  onMount(() => store.subscribe(() => {
    if (reloading) return;
    const next = { ...clip, notes: store.clips[0].notes.map((n) => ({ ...n })) };
    synced = next;
    timeline.editClip(trackId, next);
  }));

  function resize(bars: number) {
    if (!timeline.editClip(trackId, { ...clip, bars })) timeline.report('Another clip is in the way.');
  }

  function position(): number {
    const beat = timeline.beat() - clip.start * BEATS_PER_BAR;
    return beat >= 0 && beat < clip.bars * BEATS_PER_BAR ? beat : -1;
  }
</script>

<section class="clip-editor" aria-label="Arrangement clip editor">
  <div class="hb-row heading">
    <button onclick={close}>Timeline</button>
    <input aria-label="Clip name" value={clip.name} maxlength="40"
      onchange={(e) => timeline.editClip(trackId, { ...clip, name: nameFor(e.currentTarget.value, clip.name) })} />
    <label>Length
      <select aria-label="Clip length" value={clip.bars} onchange={(e) => resize(Number(e.currentTarget.value))}>
        {#each Array.from({ length: MAX_CLIP_BARS }, (_, i) => i + 1) as bars (bars)}
          <option value={bars}>{bars} {bars === 1 ? 'bar' : 'bars'}</option>
        {/each}
      </select>
    </label>
  </div>
  {#if clip.bars > 1}
    <div class="hb-row clip-bars">
      <button aria-label="Previous clip bar" disabled={bar === 0} onclick={() => bar--}>‹</button>
      <span>Bar {bar + 1} of {clip.bars}</span>
      <button aria-label="Next clip bar" disabled={bar + 1 === clip.bars} onclick={() => bar++}>›</button>
    </div>
  {/if}
  <div class="roll">
    <PianoRoll slot={0} source={store} {position}
      beatWindow={{ start: bar * BEATS_PER_BAR, length: BEATS_PER_BAR }}
      preview={(note, velocity) => void timeline.audition(trackId, note, velocity).catch((e) => timeline.report(e.message))} />
  </div>
</section>

<style>
  .clip-editor { display: grid; gap: 7px; }
  .heading { flex-wrap: wrap; }
  .heading input { width: min(100%, 170px); flex: 1 1 100px; }
  .heading label { display: flex; align-items: center; gap: 5px; font-size: 11px; }
  .clip-bars { font-size: 11px; }
  .roll { height: clamp(350px, 51dvh, 500px); position: relative; }
</style>
