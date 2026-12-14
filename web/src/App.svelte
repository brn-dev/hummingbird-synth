<script lang="ts">
  import Adaptive from './ui/adaptive/Adaptive.svelte';
  import { getContext, onMount, setContext } from 'svelte';
  import type { Synth } from './synth';
  import { AdaptiveState } from './ui/adaptive/instrument.svelte';
  import PanelLoadError from './ui/primitives/PanelLoadError.svelte';

  const instrument = new AdaptiveState(getContext<Synth>('synth'));
  setContext(AdaptiveState, instrument);
  onMount(() => instrument.connect());
  function readInterface() {
    try { return localStorage.getItem('hummingbird.interface') === 'classic'; } catch { return false; }
  }
  let classic = $state(readInterface());
  function changeInterface(value: boolean) {
    classic = value;
    try { localStorage.setItem('hummingbird.interface', value ? 'classic' : 'adaptive'); } catch { /* private storage */ }
  }
</script>

{#if classic}
  {#await import('./Classic.svelte') then { default: Classic }}
    <Classic onadaptive={() => changeInterface(false)} />
  {:catch}
    <PanelLoadError />
  {/await}
{:else}
  <Adaptive onclassic={() => changeInterface(true)} />
{/if}
