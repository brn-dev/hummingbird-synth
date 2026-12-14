<script lang="ts">
  import TouchRange from './TouchRange.svelte';
  import { PARAMS, PARAM_ID, type ParamKey } from '../../gen/params';
  import Knob from '../primitives/Knob.svelte';
  import Select from '../primitives/Select.svelte';
  import Toggle from '../primitives/Toggle.svelte';
  import { adaptiveControls } from './instrument.svelte';
  import { effectKey, pinId, type Pin } from './workspaces';

  const ui = adaptiveControls()!;
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
  let editing = $state(false);
  let query = $state('');
  let template = $state('');
  const results = $derived.by(() => {
    const word = query.trim().toLowerCase();
    return PARAMS.filter((p) => {
      const fx = effectKey(p.key);
      return (!fx || ui.activeEffects.has(fx)) && !ui.board.some((pin) => !pin.route && pin.key === p.key && ui.available(pin)) &&
        (p.name.toLowerCase().includes(word) || p.key.includes(word));
    }).slice(0, 60);
  });
  const names = $derived([...new Set(ui.board.map((item) => item.group ?? ''))]);

  function move(pin: Pin, offset: number) {
    const list = [...ui.board];
    const at = list.findIndex((p) => pinId(p) === pinId(pin));
    if (at + offset < 0 || at + offset >= list.length) return;
    const [item] = list.splice(at, 1);
    list.splice(at + offset, 0, item);
    ui.setBoard(list);
  }
  function edit(pin: Pin, changes: Partial<Pin>) {
    ui.setBoard(ui.board.map((p) => pinId(p) === pinId(pin) ? { ...p, ...changes } : p));
  }
  function bound(pin: Pin, end: 0 | 1, raw: string) {
    const next: [number, number] = [...(pin.range ?? [0, 1])];
    next[end] = Math.max(0, Math.min(1, Number(raw) / 100));
    if (next[0] < next[1]) edit(pin, { range: next });
  }
</script>

<section class="panel pins" aria-label="Quick Edit">
  <div class="hb-row heading">
    <h2>Quick Edit</h2>
    <div class="hb-row scopes" aria-label="Pin board">
      <button aria-pressed={ui.scope === 'global'} onclick={() => ui.scope = 'global'}>Global</button>
      <button aria-pressed={ui.scope === 'patch'} onclick={() => ui.scope = 'patch'}>Patch</button>
    </div>
    <button aria-pressed={editing} onclick={() => editing = !editing}>{editing ? 'Done' : 'Edit pins'}</button>
  </div>
  {#if editing}
    <div class="pin-edit">
      <input type="search" aria-label="Find a parameter" placeholder="Find a parameter" bind:value={query} />
      <select aria-label="Add a pinned parameter" value="" onchange={(e) => {
        const key = e.currentTarget.value as ParamKey;
        if (key) ui.togglePin(key);
        e.currentTarget.value = '';
      }}>
        <option value="">{results.length ? 'Add parameter…' : 'No matching parameters'}</option>
        {#each results as p (p.id)}<option value={p.key}>{p.name}</option>{/each}
      </select>
      <div class="hb-row templates">
        <input aria-label="Template name" placeholder="Template name" bind:value={template} maxlength="64" />
        <button disabled={!template.trim() || !ui.board.length} onclick={() => {
          ui.data.templates = { ...ui.data.templates, [template.trim()]: $state.snapshot(ui.board) };
          template = '';
        }}>Save template</button>
        {#if Object.keys(ui.data.templates).length}
          <select aria-label="Load pin template" value="" onchange={(e) => {
            const pins = ui.data.templates[e.currentTarget.value];
            if (pins) ui.setBoard($state.snapshot(pins));
            e.currentTarget.value = '';
          }}>
            <option value="">Load template…</option>
            {#each Object.keys(ui.data.templates) as name (name)}<option value={name}>{name}</option>{/each}
          </select>
        {/if}
      </div>
    </div>
  {/if}

  {#if !ui.board.length}<p class="empty">Pin a parameter from a module or add one here.</p>{/if}
  {#each names as group (group)}
    {#if group}<h3>{group}</h3>{/if}
    <div class="pins-grid">
      {#each ui.board.filter((p) => (p.group ?? '') === group) as pin (pinId(pin))}
        {@const info = PARAMS[PARAM_ID[pin.key]]}
        {@const route = ui.routeFor(pin)}
        <article class:wide={!!pin.route || pin.size === 'wide' || pin.style === 'linear' || info.curve.kind === 'enum'} class="pin-card" data-pin={pinId(pin)} style:--pin-color={pin.color ?? 'var(--accent)'}>
          {#if ui.available(pin)}
            {#if route}
              <label class="depth">{pin.label || `${pin.route} → ${info.name}`}
                <TouchRange min="-100" max="100" value={route.slot.amount * 100}
                  oninput={(e) => ui.synth.matrix.update(route.index, { amount: Math.fround(e.currentTarget.valueAsNumber / 100) })} />
                <output>{Math.round(route.slot.amount * 100)}%</output>
              </label>
            {:else if info.curve.kind === 'bool'}
              <Toggle param={pin.key} label={pin.label || info.name} color={pin.color ?? 'var(--accent)'} />
            {:else if info.curve.kind === 'enum'}
              <Select param={pin.key} label={pin.label || info.name} wide />
            {:else}
              <Knob param={pin.key} label={pin.label || info.name} color={pin.color ?? 'var(--accent)'} size={44} linear={pin.style === 'linear'} range={pin.range} />
            {/if}
          {:else}
            <span class="unavailable">{pin.label || info.name}<small>{pin.route ? 'Routing unavailable' : 'Effect unavailable'}</small></span>
          {/if}
          {#if editing}
            <details>
              <summary>Pin settings</summary>
              <label>Label <input value={pin.label ?? ''} onchange={(e) => edit(pin, { label: e.currentTarget.value })} maxlength="64" /></label>
              <label>Group <input value={pin.group ?? ''} onchange={(e) => edit(pin, { group: e.currentTarget.value.trim() })} maxlength="64" /></label>
              <label>Accent <input type="color" value={pin.color ?? accent} onchange={(e) => edit(pin, { color: e.currentTarget.value })} /></label>
              <label>Size <select value={pin.size ?? 'normal'} onchange={(e) => edit(pin, { size: e.currentTarget.value as Pin['size'] })}><option value="normal">Normal</option><option value="wide">Wide</option></select></label>
              {#if !pin.route && info.curve.kind !== 'bool' && info.curve.kind !== 'enum'}
                <label>Style <select value={pin.style ?? 'dial'} onchange={(e) => edit(pin, { style: e.currentTarget.value as Pin['style'] })}><option value="dial">Dial</option><option value="linear">Linear</option></select></label>
                <label>Minimum % <input type="number" min="0" max="100" value={(pin.range?.[0] ?? 0) * 100} onchange={(e) => bound(pin, 0, e.currentTarget.value)} /></label>
                <label>Maximum % <input type="number" min="0" max="100" value={(pin.range?.[1] ?? 1) * 100} onchange={(e) => bound(pin, 1, e.currentTarget.value)} /></label>
              {/if}
              <div class="hb-row move">
                <button aria-label={`Move ${info.name} earlier`} onclick={() => move(pin, -1)}>↑</button>
                <button aria-label={`Move ${info.name} later`} onclick={() => move(pin, 1)}>↓</button>
                <button onclick={() => ui.setBoard(ui.board.filter((p) => pinId(p) !== pinId(pin)))}>Remove</button>
              </div>
            </details>
          {/if}
        </article>
      {/each}
    </div>
  {/each}
</section>

<style>
  .pins { display: grid; align-content: start; gap: 12px; }
  .heading { justify-content: space-between; }
  h2, h3 { margin: 0; font-size: 13px; }
  h3 { color: var(--text-dim); }
  .scopes { gap: 3px; }
  .pin-edit { display: grid; gap: 6px; }
  .templates { flex-wrap: wrap; }
  .pins-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(88px, 100%), 1fr)); gap: 6px; }
  .pin-card {
    display: grid;
    justify-items: center;
    align-content: start;
    min-width: 0;
    padding: 6px;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--glass);
  }
  .pin-card.wide { grid-column: span 2; }
  .pin-card :global(.hb-dial) { width: 100%; }
  .pin-card :global(.knob) { width: 100%; }
  .pin-card :global(.knob .label) { max-width: 100%; white-space: normal; text-align: center; }
  .empty, .unavailable { color: var(--text-dim); margin: 0; }
  .depth { display: grid; width: 100%; gap: 5px; }
  small { display: block; font-size: 10px; }
  details { width: 100%; font-size: 11px; }
  details label { display: grid; margin: 5px 0; }
  details input { width: 100%; }
  summary { cursor: pointer; min-height: 36px; align-content: center; }
  .move { flex-wrap: wrap; }
</style>
