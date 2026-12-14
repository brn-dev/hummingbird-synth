<script lang="ts">
  import TouchRange from './TouchRange.svelte';
  import { onMount } from 'svelte';
  import { FLAG, PARAMS, PARAM_ID, type ParamKey } from '../../gen/params';
  import { SOURCES } from '../../gen/protocol';
  import { SOURCE, type ModSlot, type SourceName } from '../../state/matrix';
  import { SOURCE_GROUPS, sourceColor } from '../mod/sources';
  import { adaptiveControls } from './instrument.svelte';

  let { keyFilter, sourceFilter, onmodule, onsource, compact = false }: {
    keyFilter?: ParamKey; sourceFilter?: number; compact?: boolean;
    onmodule: (key: ParamKey) => void; onsource: (source: number) => void;
  } = $props();
  const ui = adaptiveControls()!;
  const matrix = ui.synth.matrix;
  const model = PARAMS.filter((p) => p.flags & FLAG.mod);
  let rows = $state<{ index: number; slot: ModSlot }[]>([]);
  let search = $state('');
  let group = $state('');
  let bypass = $state('all');
  let more = $state<number | null>(null);
  let addSource = $state(SOURCE['LFO 1']);
  let addDest = $state<number>(PARAM_ID['osc.a.wt_pos']);
  const filtered = $derived(rows.filter(({ slot }) => {
    if (keyFilter && slot.dest !== PARAM_ID[keyFilter]) return false;
    if (sourceFilter !== undefined && slot.source !== sourceFilter) return false;
    if (bypass !== 'all' && slot.bypass !== (bypass === 'bypassed')) return false;
    return `${SOURCES[slot.source]} ${PARAMS[slot.dest].name}`.toLowerCase().includes(search.toLowerCase().trim());
  }));
  const sectionName = (slot: ModSlot) => group === 'source' ? SOURCES[slot.source] : group === 'destination' ? PARAMS[slot.dest].name : '';
  const sections = $derived([...new Set(filtered.map(({ slot }) => sectionName(slot)))]);
  const pct = (amount: number) => `${amount > 0 ? '+' : ''}${Math.round(amount * 100)}%`;
  onMount(() => {
    const read = () => rows = matrix.slots.flatMap((slot, index) => slot ? [{ index, slot: { ...slot } }] : []);
    read();
    return matrix.subscribe(read);
  });
</script>

{#snippet sourceOptions()}
  {#each SOURCE_GROUPS as section (section.name)}
    <optgroup label={section.name}>
      {#each section.sources as name (name)}<option value={SOURCE[name as SourceName]}>{name}</option>{/each}
    </optgroup>
  {/each}
{/snippet}

<section class="panel routes" aria-label={compact ? 'Modulation inspector' : 'Modulation matrix'}>
  {#if !compact}
    <header class="hb-row">
      <h2>Modulation matrix</h2>
      <span>{rows.length} / {matrix.slots.length}</span>
    </header>
    <div class="tools">
      <input type="search" aria-label="Search routings" placeholder="Search routings" bind:value={search} />
      <select aria-label="Group routings" bind:value={group}><option value="">Ungrouped</option><option value="source">By source</option><option value="destination">By destination</option></select>
      <select aria-label="Filter routings" bind:value={bypass}><option value="all">All routes</option><option value="active">Enabled</option><option value="bypassed">Bypassed</option></select>
    </div>
    <details>
      <summary>Add routing</summary>
      <div class="tools">
        <select aria-label="New routing source" bind:value={addSource}>{@render sourceOptions()}</select>
        <select aria-label="New routing destination" bind:value={addDest}>
          {#each model as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
        </select>
        <button onclick={() => { if (matrix.add(addSource, addDest) < 0) ui.status = 'All modulation slots are in use.'; }}>Add</button>
      </div>
    </details>
  {/if}

  {#if !filtered.length}<p>No matching routings.</p>{/if}
  {#each sections as heading (heading)}
    {#if heading}<h3>{heading}</h3>{/if}
    {#each filtered.filter(({ slot }) => sectionName(slot) === heading) as { index, slot } (index)}
      {@const pinned = ui.board.some((pin) => pin.route === SOURCES[slot.source] && pin.key === PARAMS[slot.dest].key && ui.available(pin))}
      <article class="route" class:bypassed={slot.bypass} style:--source={sourceColor(slot.source)}>
        <div class="hb-row endpoints">
          <button class="source" onclick={() => onsource(slot.source)}>{SOURCES[slot.source]}</button>
          <span aria-hidden="true">→</span>
            <button onclick={() => onmodule(PARAMS[slot.dest].key as ParamKey)}>{PARAMS[slot.dest].name}</button>
        </div>
        <div class="depth">
          <label for={`depth-${compact ? 'inspect' : 'matrix'}-${index}`}>Depth</label>
          <TouchRange id={`depth-${compact ? 'inspect' : 'matrix'}-${index}`} min="-100" max="100" value={slot.amount * 100}
            aria-label={`Depth for ${PARAMS[slot.dest].name}`}
            oninput={(e) => matrix.update(index, { amount: Math.fround(Number(e.currentTarget.value) / 100) })} />
          <output>{pct(slot.amount)}</output>
        </div>
        <div class="hb-row routing-actions">
          <button aria-pressed={!slot.bypass} onclick={() => matrix.update(index, { bypass: !slot.bypass })}>{slot.bypass ? 'Bypassed' : 'Enabled'}</button>
          <button aria-pressed={slot.bipolar} onclick={() => matrix.update(index, { bipolar: !slot.bipolar })}>{slot.bipolar ? 'Bipolar' : 'Unipolar'}</button>
          <button aria-expanded={more === index} onclick={() => more = more === index ? null : index}>Details</button>
          <button aria-pressed={pinned} onclick={() => ui.togglePin(PARAMS[slot.dest].key as ParamKey, slot.source)}>{pinned ? 'Unpin depth' : 'Pin depth'}</button>
          <button aria-label={`Remove routing for ${PARAMS[slot.dest].name}`} onclick={() => { matrix.remove(index); more = null; }}>×</button>
        </div>
        {#if more === index}
          <div class="details">
            <label>Curve <TouchRange min="-100" max="100" value={slot.curve * 100} oninput={(e) => matrix.update(index, { curve: Number(e.currentTarget.value) / 100 })} /> {pct(slot.curve)}</label>
            <label>Output <TouchRange min="0" max="100" value={slot.output * 100} oninput={(e) => matrix.update(index, { output: Number(e.currentTarget.value) / 100 })} /> {pct(slot.output)}</label>
            <label>Aux source <select value={slot.aux} onchange={(e) => matrix.update(index, { aux: Number(e.currentTarget.value) })}><option value="0">None</option>{@render sourceOptions()}</select></label>
          </div>
        {/if}
      </article>
    {/each}
  {/each}
</section>

<style>
  .routes { display: grid; gap: 8px; align-content: start; }
  header { justify-content: space-between; }
  h2, h3, p { margin: 0; font-size: 13px; }
  header span, p { color: var(--text-dim); }
  .tools { display: flex; flex-wrap: wrap; gap: 4px; }
  .tools > * { flex: 1; min-width: min(105px, 100%); }
  summary { cursor: pointer; padding: 8px 0; }
  .route { display: grid; gap: 4px; padding: 8px; border: 1px solid var(--line); border-left-color: var(--source); background: var(--glass); border-radius: 6px; }
  .route.bypassed { border-left-color: var(--line); }
  .endpoints, .routing-actions { flex-wrap: wrap; }
  .endpoints .source { color: var(--source); }
  .depth, .details label { display: grid; grid-template-columns: auto minmax(0, 1fr) 4ch; align-items: center; gap: 6px; color: var(--text-dim); }
  .depth :global(input), .details :global(input) { width: 100%; accent-color: var(--source); }
  output { font-family: var(--font-num); }
</style>
