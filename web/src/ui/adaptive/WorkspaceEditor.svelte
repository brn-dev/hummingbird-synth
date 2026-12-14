<script lang="ts">
  import TouchRange from './TouchRange.svelte';
  import { download, pick } from '../browser/files';
  import { adaptiveControls } from './instrument.svelte';
  import { decodeWorkspaces, defaults, PANELS, workspace, type Arrangement, type Dock, type KeyboardSize, type Layout, type Panel, type Workspace } from './workspaces';

  const { current, layout, onclose, onclassic }: { current: Workspace; layout: Layout; onclose: () => void; onclassic: () => void } = $props();
  const ui = adaptiveControls()!;
  let selected = $state<Layout>('compact');
  $effect(() => { selected = layout; });
  const arrangement = $derived(current.layouts[selected]);
  const limit = $derived(selected === 'compact' ? 1 : selected === 'expanded' ? 2 : 4);
  const eValue = (e: Event) => (e.currentTarget as HTMLInputElement | HTMLSelectElement).value;

  function create(duplicate: boolean) {
    const id = crypto.randomUUID();
    const next = duplicate
      ? { ...$state.snapshot(current), id, name: `${current.name} copy` }
      : workspace(id, 'New workspace', ['a', 'filter1', 'pins']);
    ui.data.workspaces.push(next);
    ui.data.current = id;
  }
  function move<T>(items: T[], from: number, to: number) {
    if (to < 0 || to >= items.length) return;
    const [item] = items.splice(from, 1);
    items.splice(to, 0, item);
  }
  function remove() {
    const at = ui.data.workspaces.findIndex((w) => w.id === current.id);
    if (ui.data.workspaces.length < 2) return;
    ui.data.workspaces.splice(at, 1);
    ui.data.current = ui.data.workspaces[Math.max(0, at - 1)].id;
  }
  function reset() {
    const at = ui.data.workspaces.findIndex((w) => w.id === current.id);
    const preset = defaults().workspaces.find((w) => w.id === current.id);
    ui.data.workspaces[at] = preset ?? workspace(current.id, current.name, ['a', 'filter1', 'pins']);
  }
  async function importLayout() {
    const [file] = await pick('.json,application/json');
    if (!file) return;
    try { ui.data = decodeWorkspaces(JSON.parse(await file.text())); ui.status = 'Workspaces imported.'; }
    catch (error) { ui.status = (error as Error).message; }
  }
</script>

<section class="layout-editor panel" aria-label="Workspace editor">
  <header class="hb-row"><h2>Edit workspace</h2><button onclick={onclose}>Done</button></header>
  <div class="hb-row actions">
    <button onclick={() => create(false)}>New workspace</button>
    <button onclick={() => create(true)}>Duplicate</button>
    <button onclick={() => move(ui.data.workspaces, ui.data.workspaces.findIndex((w) => w.id === current.id), ui.data.workspaces.findIndex((w) => w.id === current.id) - 1)}>Move earlier</button>
    <button onclick={() => move(ui.data.workspaces, ui.data.workspaces.findIndex((w) => w.id === current.id), ui.data.workspaces.findIndex((w) => w.id === current.id) + 1)}>Move later</button>
    <button onclick={remove} disabled={ui.data.workspaces.length < 2}>Delete</button>
    <button onclick={reset}>Reset layout</button>
  </div>
  <label class="workspace-name">Workspace name <input aria-label="Workspace name" value={current.name} maxlength="64" onchange={(e) => current.name = e.currentTarget.value.trim() || 'Workspace'} /></label>
  <div class="form-grid">
    <label>Layout <select aria-label="Edit layout for" bind:value={selected}><option value="compact">Compact</option><option value="expanded">Expanded</option><option value="desktop">Desktop</option></select></label>
    <label>Panel direction <select value={arrangement.axis} onchange={(e) => arrangement.axis = eValue(e) as Arrangement['axis']}><option value="auto">Automatic</option><option value="columns">Side by side</option><option value="rows">Stacked</option></select></label>
    <label>Keyboard <select value={current.keyboard} onchange={(e) => current.keyboard = eValue(e) as KeyboardSize}><option value="normal">Normal</option><option value="compact">Compact</option><option value="expanded">Expanded</option><option value="hidden">Hidden</option></select></label>
    <label>Modulation dock <select value={current.dock} onchange={(e) => current.dock = eValue(e) as Dock}><option value="collapsed">Collapsed</option><option value="expanded">Expanded</option><option value="hidden">Hidden</option></select></label>
    <label>Waveform view <select value={current.wave} onchange={(e) => current.wave = eValue(e) as Workspace['wave']}><option value="2d">2D</option><option value="3d">3D</option></select></label>
    <label>Dock height <TouchRange min="20" max="55" value={current.dockHeight} oninput={(e) => current.dockHeight = Number(eValue(e))} /></label>
    {#if arrangement.panels.length > 1}
      <label>First panel share <TouchRange min="35" max="65" step="5" value={arrangement.split}
        oninput={(e) => arrangement.split = Number(eValue(e))} /></label>
      <button aria-pressed={arrangement.locked} onclick={() => arrangement.locked = !arrangement.locked}>{arrangement.locked ? 'Secondary panel locked' : 'Lock secondary panel'}</button>
    {/if}
  </div>
  <ol>
    {#each arrangement.panels as panel, i (i)}
      <li class="hb-row">
        <select aria-label={`Editor panel ${i + 1}`} value={panel} onchange={(e) => arrangement.panels[i] = eValue(e) as Panel}>
          {#each Object.entries(PANELS) as [id, label] (id)}
            <option value={id} disabled={id !== panel && arrangement.panels.includes(id as Panel)}>{label}</option>
          {/each}
        </select>
        <button aria-label={`Move panel ${i + 1} earlier`} disabled={i === 0} onclick={() => move(arrangement.panels, i, i - 1)}>↑</button>
        <button aria-label={`Move panel ${i + 1} later`} disabled={i === arrangement.panels.length - 1} onclick={() => move(arrangement.panels, i, i + 1)}>↓</button>
        <button aria-label={`Remove panel ${i + 1}`} disabled={arrangement.panels.length === 1} onclick={() => arrangement.panels.splice(i, 1)}>×</button>
      </li>
    {/each}
  </ol>
  {#if arrangement.panels.length < limit}
    <select aria-label="Add panel" value="" onchange={(e) => { if (e.currentTarget.value) arrangement.panels.push(e.currentTarget.value as Panel); e.currentTarget.value = ''; }}>
      <option value="">Add panel…</option>
      {#each Object.entries(PANELS) as [id, label] (id)}<option value={id} disabled={arrangement.panels.includes(id as Panel)}>{label}</option>{/each}
    </select>
  {/if}
  <div class="hb-row actions">
    <button onclick={() => download('hummingbird-workspaces.json', JSON.stringify(ui.data, null, 2))}>Export workspaces</button>
    <button onclick={importLayout}>Import workspaces</button>
    <button aria-pressed={ui.fine} onclick={() => ui.fine = !ui.fine}>Fine adjustment</button>
    <button onclick={onclassic}>Classic UI</button>
  </div>
</section>

<style>
  .layout-editor { display: grid; gap: 12px; max-width: 760px; margin-inline: auto; }
  header { justify-content: space-between; }
  h2 { margin: 0; font-size: 15px; }
  .actions { flex-wrap: wrap; }
  .workspace-name, .form-grid label { display: grid; gap: 4px; color: var(--text-dim); }
  .form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(150px, 100%), 1fr)); gap: 8px; align-items: end; }
  ol { margin: 0; padding: 0; display: grid; gap: 4px; }
  li select { flex: 1; }
</style>
