<script lang="ts">
  import { getContext } from 'svelte';
  import type { ParamKey } from '../../gen/params';
  import type { Synth } from '../../synth';
  import OscPanel from '../panels/OscPanel.svelte';
  import FilterPanel from '../panels/FilterPanel.svelte';
  import SubPanel from '../panels/SubPanel.svelte';
  import NoisePanel from '../panels/NoisePanel.svelte';
  import EnvPanel from '../panels/EnvPanel.svelte';
  import LfoPanel from '../panels/LfoPanel.svelte';
  import MacroPanel from '../panels/MacroPanel.svelte';
  import VoicingPanel from '../panels/VoicingPanel.svelte';
  import { editorView } from '../../editor/editor.svelte';
  import XYPad from '../panels/osc/XYPad.svelte';
  import Select from '../primitives/Select.svelte';
  import PanelLoadError from '../primitives/PanelLoadError.svelte';
  import Pins from './Pins.svelte';
  import Routings from './Routings.svelte';
  import { type Panel } from './workspaces';

  const { id, handheld, onmodule, onsource, oscillator, onreference }: {
    id: Panel; onmodule: (key: ParamKey) => void; onsource: (source: number) => void;
    handheld: boolean; oscillator: number; onreference: (osc: number) => void;
  } = $props();
  const synth = getContext<Synth>('synth');
  const pages = {
    effects: () => import('../pages/FxPage.svelte'),
    mix: () => import('../pages/MixPage.svelte'),
    flow: () => import('../pages/FlowPage.svelte'),
    arp: () => import('../pages/ArpPage.svelte'),
    clip: () => import('../pages/ClipPage.svelte'),
    drums: () => import('../pages/DrumPage.svelte'),
    arrangement: () => import('../pages/ArrangementPage.svelte'),
    global: () => import('../pages/GlobalPage.svelte'),
  };
  const macros = Array.from({ length: 8 }, (_, i) => `macro.${i + 1}.value` as ParamKey);
  let x = $state<ParamKey>('macro.1.value');
  let y = $state<ParamKey>('macro.2.value');
</script>

{#if id === 'a' || id === 'b' || id === 'c'}
  <OscPanel osc={'abc'.indexOf(id)} {handheld} {onreference} />
{:else if id === 'filter1' || id === 'filter2'}
  <FilterPanel n={id === 'filter1' ? 1 : 2} />
  <div class="hb-row filter-routing">
    <Select param="mix.filter_routing" wide />
  </div>
{:else if id === 'sub'}
  <SubPanel />
{:else if id === 'noise'}
  <NoisePanel />
{:else if id === 'env'}
  <EnvPanel />
{:else if id === 'lfo'}
  <LfoPanel />
{:else if id === 'macro'}
  <MacroPanel />
{:else if id === 'voice'}
  <VoicingPanel />
{:else if id === 'pins'}
  <Pins />
{:else if id === 'effects' || id === 'mix' || id === 'flow' || id === 'clip' || id === 'drums' || id === 'arrangement' || id === 'arp' || id === 'global'}
  {#await pages[id]() then { default: Page }}
    <Page />
  {:catch}
    <PanelLoadError />
  {/await}
{:else if id === 'matrix'}
  <Routings {onmodule} {onsource} />
{:else if id === 'wavetable'}
  {#if editorView.osc !== null}
    {#await import('../../editor/EditorView.svelte') then { default: EditorView }}
      <EditorView />
    {:catch}
      <PanelLoadError />
    {/await}
  {:else}
    <div class="panel choose-table">
      <label>Oscillator <select aria-label="Wavetable oscillator" value={oscillator} onchange={(e) => editorView.open(synth.tables, Number(e.currentTarget.value))}>
        {#each ['A', 'B', 'C'] as label, i (label)}<option value={i}>{label}</option>{/each}
      </select></label>
      <button onclick={() => editorView.open(synth.tables, oscillator)}>Open wavetable</button>
    </div>
  {/if}
{:else if id === 'xy'}
  <div class="panel xy">
    <div class="hb-row">
      <label>X <select bind:value={x}>{#each macros as key, i (key)}<option value={key}>Macro {i + 1}</option>{/each}</select></label>
      <label>Y <select bind:value={y}>{#each macros as key, i (key)}<option value={key}>Macro {i + 1}</option>{/each}</select></label>
    </div>
    <XYPad {x} {y} color="var(--macro)" />
  </div>
{/if}

<style>
  .filter-routing { padding: 0 12px 12px; }
  .xy, .choose-table { display: grid; gap: 12px; align-content: start; }
  .xy :global([role='application']) { min-height: 180px; }
</style>
