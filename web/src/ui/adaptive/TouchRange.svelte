<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements';
  import { ScrollGesture } from '../touch-gesture';
  import { adaptiveControls } from './instrument.svelte';

  let { value = $bindable(0), ...attributes }: Omit<HTMLInputAttributes, 'type' | 'value'> & { value?: number } = $props();
  const adaptive = adaptiveControls();
  const gesture = new ScrollGesture();
  let input: HTMLInputElement;
  let pointer: number | null = null;
  let drag = false;
  let initial = '';

  function set(e: PointerEvent) {
    const r = input.getBoundingClientRect();
    const inset = Math.min(8, r.width / 4);
    const fraction = Math.max(0, Math.min(1, (e.clientX - r.left - inset) / (r.width - 2 * inset)));
    const min = input.min ? Number(input.min) : 0;
    const max = input.max ? Number(input.max) : 100;
    const previous = input.value;
    input.value = String(min + fraction * (max - min));
    if (input.value !== previous) input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function start(e: PointerEvent) {
    if (e.button !== 0 || attributes.disabled || pointer !== null) return;
    pointer = e.pointerId;
    initial = input.value;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag = !gesture.defer(e);
    if (drag) {
      input.focus({ preventScroll: true });
      set(e);
    }
  }
  function move(e: PointerEvent) {
    if (pointer !== e.pointerId || attributes.disabled) return;
    if (gesture.drag(e)) drag = true;
    if (drag) set(e);
  }
  function end(e: PointerEvent) {
    if (pointer !== e.pointerId) return;
    const tap = gesture.finish(e);
    pointer = null;
    drag = false;
    if (tap && !attributes.disabled) set(tap);
    if (input.value !== initial) input.dispatchEvent(new Event('change', { bubbles: true }));
  }
</script>

{#snippet nativeRange()}
  <input {...attributes} type="range" bind:this={input} bind:value />
{/snippet}

{#if adaptive}
  <span class="hb-touch-range">
    {@render nativeRange()}
    <span class="hit-area" aria-hidden="true" role="presentation" onpointerdown={start} onpointermove={move}
      onpointerup={end} onpointercancel={end} onlostpointercapture={end}></span>
  </span>
{:else}
  {@render nativeRange()}
{/if}

<style>
  .hb-touch-range { position: relative; display: grid; min-width: 0; align-items: center; }
  .hb-touch-range input { width: 100%; margin: 0; }
  .hit-area { display: none; }
  @media (pointer: coarse) {
    .hb-touch-range { min-height: 28px; }
    .hb-touch-range input { pointer-events: none; }
    .hit-area { display: block; position: absolute; inset: 0; touch-action: pan-y pinch-zoom; }
  }
</style>
