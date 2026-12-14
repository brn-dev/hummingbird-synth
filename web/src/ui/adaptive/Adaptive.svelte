<script lang="ts">
  import { getContext, onMount, setContext, tick } from 'svelte';
  import type { ParamKey } from '../../gen/params';
  import { PARAMS, PARAM_ID } from '../../gen/params';
  import { SOURCES } from '../../gen/protocol';
  import type { SynthStatus } from '../../synth';
  import { Timeline } from '../../arrangement/timeline';
  import { installQwerty } from '../../input/qwerty';
  import { installSpace } from '../../input/space';
  import { SOURCE, type SourceName } from '../../state/matrix';
  import { onFrame } from '../frame';
  import { strip } from '../strip.svelte';
  import { SOURCE_GROUPS, sourceColor } from '../mod/sources';
  import SourceHandle from '../mod/SourceHandle.svelte';
  import PresetBar from '../browser/PresetBar.svelte';
  import { browse } from '../browser/browse.svelte';
  import Transport from '../primitives/Transport.svelte';
  import Meter from '../primitives/Meter.svelte';
  import MidiButton from '../primitives/MidiButton.svelte';
  import ContextMenu from '../primitives/ContextMenu.svelte';
  import Knob from '../primitives/Knob.svelte';
  import PanelLoadError from '../primitives/PanelLoadError.svelte';
  import { editorView } from '../../editor/editor.svelte';
  import { sampleEditor } from '../../sampler/sampler.svelte';
  import { ADAPTIVE, AdaptiveState } from './instrument.svelte';
  import { defaults, moduleFor, PANELS, type Layout, type Panel as PanelId } from './workspaces';
  import Panel from './Panel.svelte';
  import WorkspaceEditor from './WorkspaceEditor.svelte';
  import WorkspacePicker from './WorkspacePicker.svelte';
  import TouchEdit from './TouchEdit.svelte';
  import PerformanceKeys from './PerformanceKeys.svelte';
  import Routings from './Routings.svelte';
  import Audition from './Audition.svelte';
  import './adaptive.css';

  const { onclassic }: { onclassic: () => void } = $props();
  const ui = getContext<AdaptiveState>(AdaptiveState);
  setContext(ADAPTIVE, ui);
  const synth = ui.synth;
  const project = new Timeline(synth);
  setContext(Timeline, project);
  const builtInWorkspaces = defaults().workspaces;
  const shortcuts: { id: PanelId; title: string; color?: string }[] = [
    { id: 'a', title: 'Osc A', color: 'var(--osc-a)' }, { id: 'b', title: 'Osc B', color: 'var(--osc-b)' },
    { id: 'c', title: 'Osc C', color: 'var(--osc-c)' }, { id: 'filter1', title: 'Filter 1', color: 'var(--filter)' },
    { id: 'filter2', title: 'Filter 2', color: 'var(--filter)' }, { id: 'sub', title: 'Sub', color: 'var(--sub)' },
    { id: 'noise', title: 'Noise', color: 'var(--noise)' }, { id: 'voice', title: 'Voicing' },
    { id: 'pins', title: 'Quick Edit', color: 'var(--accent)' },
  ];
  const colors: Partial<Record<PanelId, string>> = {
    a: 'var(--osc-a)', b: 'var(--osc-b)', c: 'var(--osc-c)', filter1: 'var(--filter)', filter2: 'var(--filter)',
    env: 'var(--env)', lfo: 'var(--lfo)', macro: 'var(--macro)', pins: 'var(--accent)', effects: 'var(--fx)', drums: 'var(--accent)',
  };
  let width = $state(window.innerWidth);
  let height = $state(window.innerHeight);
  let audio = $state<SynthStatus>(synth.status);
  let voices = $state(0);
  let cpu = $state(0);
  let edit = $state(false);
  let target = $state(0);
  let temporaryPanels = $state<Partial<Record<Layout, PanelId[]>>>({});
  let focusPanel = $state<PanelId | null>(null);
  let focusMod = $state(false);
  let mobileFocus = $state(false);
  let selectedOsc = $state(0);
  let mobileDock = $state(false);
  let playControls = $state(false);
  let matrixCount = $state(synth.matrix.used);
  let rows = $state<number | null>(null);
  let sequencerTrigger: HTMLElement | null = null;
  const layout = $derived<Layout>(width < 620 ? 'compact' : width >= 1060 && width / height >= 1.28 ? 'desktop' : 'expanded');
  const handheld = $derived(layout !== 'desktop');
  const fullScreen = $derived(handheld && mobileFocus);
  const audioLabel = $derived(audio === 'running' ? 'Audio on' : audio === 'starting' ? 'Starting' : audio === 'error' ? 'Retry audio' : 'Enable audio');
  const audioCaption = $derived(handheld
    ? audio === 'running' ? 'Audio' : audio === 'starting' ? '…' : audio === 'error' ? 'Retry' : 'Start'
    : audioLabel);
  const current = $derived(ui.workspace);
  const arrangement = $derived(current.layouts[layout]);
  const panels = $derived(temporaryPanels[layout] ?? arrangement.panels);
  const defaultPanels = $derived(builtInWorkspaces.find((workspace) => workspace.id === current.id)?.layouts[layout].panels);
  const canSplit = $derived(layout === 'expanded' && panels.length > 1);
  const split = $derived(canSplit && !!current.mobileSplit);
  const showKeys = $derived(current.keyboard !== 'hidden' && (!handheld || (current.mobileKeys ?? current.id === 'performance')));
  const showDock = $derived(!handheld || mobileDock || ui.assigning || !!ui.inspector);
  const editorAdjacent = $derived(editorView.osc !== null && (!handheld || split) && focusPanel !== 'wavetable' && !panels.includes('wavetable'));
  const visible = $derived(editorView.osc !== null && handheld && (fullScreen || !split) ? ['wavetable'] as PanelId[] :
    focusPanel ? [focusPanel] : editorAdjacent ? [oscPanel(editorView.osc ?? selectedOsc), 'wavetable'] as PanelId[] :
    handheld && !split ? panels.slice(0, 1) : panels);
  const inProject = $derived(visible.includes('arrangement') && !browse.open && !edit && !focusMod && sampleEditor.osc === null);
  const keySynth = $derived(inProject ? $project.monitor : synth);
  const stacked = $derived(arrangement.axis === 'rows' || (arrangement.axis === 'auto' && width < 720 && height > width * 1.22));
  const activePanel = $derived(panels[target] ?? panels[0]);
  const selectedSource = $derived(SOURCES[ui.source]);
  const modulationPanel = $derived<PanelId | null>(selectedSource?.startsWith('Env') ? 'env' :
    selectedSource?.startsWith('LFO') ? 'lfo' : selectedSource?.startsWith('Macro') ? 'macro' : null);
  const proportions = $derived.by(() => {
    const count = visible.length;
    if (count === 1) return 'minmax(0, 1fr)';
    const base = 100 / count;
    const share = base + (arrangement.split - 50) * (count === 2 ? 1 : 0.45);
    return `minmax(230px, ${share}fr) repeat(${count - 1}, minmax(230px, ${(100 - share) / (count - 1)}fr))`;
  });
  const rowProportions = $derived(visible.length === 2
    ? `minmax(285px, ${arrangement.split}fr) minmax(285px, ${100 - arrangement.split}fr)`
    : `repeat(${visible.length}, minmax(285px, 1fr))`);

  $effect(() => { ui.wave = current.wave; });
  $effect(() => { if (target >= visible.length || (arrangement.locked && target > 0)) target = 0; });
  $effect(() => {
    if (focusPanel === null && !focusMod && sampleEditor.osc === null) mobileFocus = false;
  });
  onMount(() => {
    const resize = () => { width = window.innerWidth; height = window.innerHeight; };
    const unlock = () => synth.resume();
    const offs = [
      synth.onStatus((status) => audio = status),
      synth.matrix.subscribe(() => matrixCount = synth.matrix.used),
      installSpace(() => { if (inProject || $project.status !== 'idle') project.toggle(); else synth.toggleTransport(); }),
      installQwerty((note, velocity) => {
        const owner = keySynth;
        if (!owner) return () => {};
        const id = owner.noteOn(note, velocity);
        return () => owner.releaseNote(id);
      }),
    ];
    let last = 0;
    offs.push(onFrame((now) => {
      if (now - last < 240) return;
      last = now;
      const tel = synth.telemetry();
      voices = tel.voicesActive;
      cpu = tel.cpuPct;
      rows = synth.matrix.slots.filter((slot) => slot?.source === ui.source).length;
    }));
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.shiftKey) return;
      if (ui.assigning) ui.assigning = false;
      else if (ui.inspector) ui.inspector = null;
      else if (fullScreen) exitFullScreen();
      else if (focusMod) focusMod = false;
      else if (focusPanel) exitFullScreen();
    };
    window.addEventListener('resize', resize);
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    window.addEventListener('keydown', escape);
    window.addEventListener('pagehide', project.flush);
    window.addEventListener('storage', project.onStorage);
    const flushWhenHidden = () => { if (document.visibilityState === 'hidden') project.flush(); };
    document.addEventListener('visibilitychange', flushWhenHidden);
    return () => {
      project.dispose();
      offs.forEach((f) => f());
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('keydown', escape);
      window.removeEventListener('pagehide', project.flush);
      window.removeEventListener('storage', project.onStorage);
      document.removeEventListener('visibilitychange', flushWhenHidden);
    };
  });

  function oscPanel(n: number): PanelId { return (['a', 'b', 'c'] as const)[n] ?? 'a'; }
  function selectWorkspace(id: string) {
    ui.data.current = id;
    target = 0;
    temporaryPanels = {};
    edit = false;
    focusPanel = null;
    focusMod = false;
    mobileFocus = false;
    ui.inspector = null;
    mobileDock = false;
    browse.open = false;
    editorView.close();
    sampleEditor.close();
  }
  function openDefaultPanels() {
    const home = defaultPanels;
    if (!home) return;
    selectWorkspace(current.id);
    temporaryPanels[layout] = [...home];
  }
  function toggleLayout() {
    edit = !edit;
    if (edit) temporaryPanels = {};
    browse.open = false;
  }
  function selectModule(id: PanelId, index = target) {
    if (arrangement.locked && index > 0) return;
    const keepFocus = fullScreen;
    focusPanel = keepFocus ? id : null;
    focusMod = false;
    ui.inspector = null;
    browse.open = false;
    if (id !== 'wavetable') editorView.close();
    sampleEditor.close();
    const osc = ['a', 'b', 'c'].indexOf(id);
    if (osc >= 0) selectedOsc = osc;
    if (keepFocus) return;
    const next = [...panels];
    const existing = next.indexOf(id);
    if (existing >= 0 && existing !== index) {
      if (arrangement.locked && existing > 0) {
        if (handheld && !split) focusPanel = id;
        return;
      }
      [next[index], next[existing]] = [next[existing], next[index]];
    } else next[index] = id;
    if (handheld) temporaryPanels[layout] = next;
    else arrangement.panels = next;
  }
  function selectSource(source: number, reveal = false) {
    ui.source = source;
    const name = SOURCES[source] as string;
    if (name.startsWith('LFO')) strip.lfo = Number(name.split(' ')[1]);
    if (name.startsWith('Env')) strip.env = Number(name.split(' ')[1]);
    if (reveal) {
      mobileDock = true;
      ui.inspector = null;
      current.dock = 'expanded';
    }
  }
  async function goToParam(key: ParamKey) {
    const panel = moduleFor(key);
    if (panel === 'lfo') strip.lfo = Number(key.split('.')[1]);
    if (panel === 'env') strip.env = Number(key.split('.')[1]);
    if (!visible.includes(panel)) selectModule(panel, 0);
    ui.inspector = null;
    await tick();
    const node = document.querySelector<HTMLElement>(`.hb-stage [data-param="${key}"]`);
    let details = node?.closest('details');
    while (details) {
      details.open = true;
      details = details.parentElement?.closest('details') ?? null;
    }
    node?.focus({ preventScroll: true });
    node?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function audioButton() {
    if (audio === 'error') void synth.start().catch(() => {});
    else synth.resume();
  }
  function toggleMobileDock() {
    if (showDock) {
      mobileDock = false;
      ui.inspector = null;
      ui.assigning = false;
      focusMod = false;
    } else mobileDock = true;
  }
  function toggleMobileKeys() {
    current.mobileKeys = !showKeys;
    if (!showKeys && current.keyboard === 'hidden') current.keyboard = 'normal';
  }
  function enterFullScreen() {
    ui.inspector = null;
    mobileFocus = true;
  }
  function exitFullScreen() {
    mobileFocus = false;
    focusPanel = null;
    focusMod = false;
    const trigger = sequencerTrigger;
    sequencerTrigger = null;
    if (trigger) void tick().then(() => {
      if (trigger.isConnected && !trigger.closest('[hidden]')) trigger.focus({ preventScroll: true });
    });
  }
  function openSequencer(panel: 'drums' | 'arrangement', trigger: HTMLElement | null) {
    sequencerTrigger = trigger;
    editorView.close();
    sampleEditor.close();
    browse.open = false;
    edit = false;
    focusMod = false;
    focusPanel = panel;
    if (handheld) enterFullScreen();
  }
</script>

{#snippet projectLoad()}
  {#if $project.audioLoad}
    {@const load = $project.audioLoad}
    {@const warning = load.warning === 'dropout' ? 'Audio dropout detected' : load.warning === 'high' ? 'Audio CPU high' : ''}
    <span class="hb-audio-load" data-warning={load.warning ?? undefined}
      role="meter" aria-label="Arrangement audio load" aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={Math.min(100, load.percent)}
      aria-valuetext={warning ? `${load.percent}% • ${warning}` : `${load.percent}%`}
      title={`${load.percent}% of the real-time audio processing budget${warning ? ` • ${warning}` : ''}`}>
      {#if warning}<i aria-hidden="true"></i>{/if}
      {load.warning === 'dropout' ? 'Dropout' : `CPU ${load.percent}%`}
    </span>
  {/if}
{/snippet}

{#snippet screenActions(title: string, expand: () => void)}
  {#if fullScreen}
    <button aria-expanded={showKeys} onclick={toggleMobileKeys}>Keys</button>
    <button class="hb-focus-done" aria-label="Exit full screen" onclick={exitFullScreen}>Done</button>
  {:else}
    <button class="hb-mobile-focus" aria-label={`Full screen ${title}`} onclick={expand}>
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 2H2v4m8-4h4v4m0 4v4h-4m-8-4v4h4" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/></svg>
      <span>Full screen</span>
    </button>
  {/if}
{/snippet}

<div class="hb" class:mobile-fullscreen={fullScreen} data-layout={layout}>
  <div class="hb-audio-announcement" role="status">
    {#if $project.audioLoad?.warning === 'dropout'}Audio dropout detected
    {:else if $project.audioLoad?.warning === 'high'}Arrangement audio CPU is high{/if}
  </div>
  <header class="hb-header" hidden={fullScreen}>
    <div class="hb-brand">
      <img src={`${import.meta.env.BASE_URL}hummingbird.svg`} alt="" width="34" height="34" />
      <h1>Hummingbird <span>Synth</span></h1>
    </div>
    <div class="hb-presets"><PresetBar minimal={handheld} /></div>
    {#if !handheld}<div class="hb-transport"><Transport /></div>{/if}
    <div class="hb-output">
      <button class="audio-status" data-status={audio} aria-label={audioLabel} onclick={audioButton} title={audio === 'error' ? synth.error : audioLabel}>
        <i></i><span>{audioCaption}</span>
      </button>
      {#if !handheld}
        <div class="hb-meter">
          <Meter {synth} />
          {#if $project.audioLoad}{@render projectLoad()}
          {:else}<span title="Active voices and engine CPU load">{voices} VOX <b>{cpu.toFixed(1)}% CPU</b></span>{/if}
        </div>
        <div class="hb-master"><Knob param="master.volume" label="Output" size={27} inline pinAction={false} /></div>
      {/if}
    </div>
  </header>

  <div class="hb-navigation" hidden={fullScreen}>
    {#if handheld}
      <WorkspacePicker {current} workspaces={ui.data.workspaces} {layout} defaultPanel={defaultPanels?.[0]}
        onworkspace={selectWorkspace} ondefault={openDefaultPanels} onsequencer={openSequencer} />
      {#if canSplit}
        <button class="hb-split" aria-pressed={split} onclick={() => { current.mobileSplit = !split; focusPanel = null; }}>Split</button>
      {/if}
    {:else}
      <nav class="hb-workspaces hb-strip" aria-label="Workspaces">
        {#each ui.data.workspaces as ws (ws.id)}
          <button aria-current={current.id === ws.id ? 'page' : undefined} onclick={() => selectWorkspace(ws.id)}>{ws.name}</button>
        {/each}
      </nav>
    {/if}
    <button class="hb-layout" aria-label="Layout" aria-expanded={edit} onclick={toggleLayout}>
      <svg viewBox="0 0 18 18" width="17" height="17" aria-hidden="true"><rect x="2" y="3" width="14" height="12" rx="2" fill="none" stroke="currentColor"/><path d="M7 3v12m0-7h9" fill="none" stroke="currentColor"/></svg>
      <span>{edit ? 'Done' : 'Layout'}</span>
    </button>
  </div>

  {#if !handheld}<div class="hb-tools">
    <nav class="hb-modules hb-strip" aria-label="Modules">
      {#each shortcuts as item (item.id)}
        <button aria-pressed={activePanel === item.id} style:--module-color={item.color ?? 'var(--accent)'} onclick={() => selectModule(item.id)}>
          <i></i>{item.title}
        </button>
      {/each}
    </nav>
    <select aria-label="More modules" class="hb-more" value="" onchange={(e) => {
      if (e.currentTarget.value) selectModule(e.currentTarget.value as PanelId);
      e.currentTarget.value = '';
    }}>
      <option value="">More</option>
      {#each Object.entries(PANELS) as [id, title] (id)}<option value={id}>{title}</option>{/each}
    </select>
  </div>{/if}

  <main class="hb-stage" aria-label={current.name}>
    {#if browse.open}
      <div class="hb-overlay presets-view">
        {#await import('../browser/Browser.svelte') then { default: Browser }}
          <Browser />
        {:catch}
          <PanelLoadError />
        {/await}
      </div>
    {:else if edit}
      <div class="hb-overlay"><WorkspaceEditor {current} {layout} onclose={() => edit = false} {onclassic} /></div>
    {:else if sampleEditor.osc !== null}
      {#snippet sampleView()}
        {#await import('../../sampler/SampleEditor.svelte') then { default: SampleEditor }}
          <SampleEditor />
        {:catch}
          <PanelLoadError />
        {/await}
      {/snippet}
      {#if handheld}
        <div class="hb-overlay hb-focus-frame" data-touch-region>
          <div class="hb-panelbar">
            <h2 class="hb-focus-title">Sample editor</h2>
            <div class="hb-panelactions">
              {#if $project.audioLoad?.warning}{@render projectLoad()}{/if}
              <TouchEdit />
              {@render screenActions('Sample editor', enterFullScreen)}
            </div>
          </div>
          <div class="hb-panelbody hb-sample-body">{@render sampleView()}</div>
        </div>
      {:else}
        <div class="hb-overlay sample-view">{@render sampleView()}</div>
      {/if}
    {:else}
      {#if focusMod && modulationPanel}
        <div class="hb-overlay hb-focus-frame" data-touch-region>
          <div class="hb-panelbar">
            <h2 class="hb-focus-title">{selectedSource}</h2>
            <div class="hb-panelactions">
              {#if handheld && $project.audioLoad?.warning}{@render projectLoad()}{/if}
              <TouchEdit />
              {#if handheld}{@render screenActions(selectedSource, enterFullScreen)}
              {:else}<button onclick={() => focusMod = false}>Close editor</button>{/if}
            </div>
          </div>
          <div class="hb-panelbody">
            <Panel id={modulationPanel} {handheld} onmodule={goToParam} onsource={(s) => selectSource(s, true)} oscillator={selectedOsc} onreference={(n) => selectModule(oscPanel(n))} />
          </div>
        </div>
      {/if}
      <div class="hb-grid" hidden={focusMod && !!modulationPanel} class:stacked={stacked && visible.length > 1} style:--proportions={proportions}
        style:--row-proportions={rowProportions} style:--stack-height={`${visible.length * 285 + (visible.length - 1) * 7}px`}>
        {#each visible as id, i (id)}
          <section class="hb-cell" data-touch-region style:--module-color={colors[id] ?? 'var(--accent)'} aria-label={`${PANELS[id]} panel`}>
            <header class="hb-panelbar">
              {#if fullScreen}
                <h2 class="hb-focus-title">{PANELS[id]}</h2>
              {:else if handheld && !editorAdjacent}
                <select class="hb-module-picker" aria-label={i === 0 ? 'Module' : 'Second module'} value={id}
                  disabled={i > 0 && arrangement.locked} onchange={(e) => {
                    selectModule(e.currentTarget.value as PanelId, i);
                    e.currentTarget.value = visible[i];
                  }}>
                  {#each Object.entries(PANELS) as [key, name] (key)}<option value={key}>{name}</option>{/each}
                </select>
              {:else}
                <button class="hb-paneltitle" aria-pressed={target === i} disabled={i > 0 && arrangement.locked}
                  title="Use this panel for module shortcuts" onclick={() => target = i}><i></i>{PANELS[id]}</button>
              {/if}
              <div class="hb-panelactions">
                {#if handheld && (id === 'arrangement' || (i === 0 && !inProject && $project.audioLoad?.warning))}
                  {@render projectLoad()}
                {/if}
                <TouchEdit />
                {#if !focusPanel && !editorAdjacent && !handheld}
                  <select title="Replace panel" aria-label={`Panel ${i + 1} module`} value="" disabled={i > 0 && arrangement.locked} onchange={(e) => {
                    if (e.currentTarget.value) selectModule(e.currentTarget.value as PanelId, i);
                    e.currentTarget.value = '';
                  }}>
                    <option value="">Change</option>
                    {#each Object.entries(PANELS) as [key, name] (key)}<option value={key}>{name}</option>{/each}
                  </select>
                {/if}
                {#if i === 1 && !editorAdjacent}<button aria-label="Lock secondary panel" aria-pressed={arrangement.locked} onclick={() => arrangement.locked = !arrangement.locked}>{arrangement.locked ? 'Locked' : 'Lock'}</button>{/if}
                {#if handheld}
                  {@render screenActions(PANELS[id], () => { focusPanel = id; enterFullScreen(); })}
                {:else}<button class="hb-focus" title={focusPanel ? 'Restore panels' : 'Expand panel'} aria-label={focusPanel ? 'Restore panels' : `Expand ${PANELS[id]}`} onclick={() => { if (focusPanel) exitFullScreen(); else focusPanel = id; }}>
                  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d={focusPanel ? 'M2 6h4V2m8 4h-4V2m4 8h-4v4m-8-4h4v4' : 'M6 2H2v4m8-4h4v4m0 4v4h-4m-8-4v4h4'} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/></svg>
                </button>{/if}
              </div>
            </header>
            <div class="hb-panelbody" data-panel={id}>
              <Panel {id} {handheld} onmodule={goToParam} onsource={(s) => selectSource(s, true)} oscillator={selectedOsc} onreference={(n) => selectModule(oscPanel(n))} />
            </div>
          </section>
        {/each}
      </div>
    {/if}
  </main>

  <section class="hb-dock" hidden={fullScreen ? !ui.inspector : !showDock} aria-label="Modulation dock" style:--mod-source={sourceColor(ui.source)}>
    {#if ui.inspector}
      <div class="hb-inspector">
        <div class="hb-row hb-full-bar"><strong>{ui.inspector.key ? PARAMS[PARAM_ID[ui.inspector.key]].name : selectedSource}</strong><button onclick={() => ui.inspector = null}>Close</button></div>
        <Routings compact keyFilter={ui.inspector.key} sourceFilter={ui.inspector.source} onmodule={goToParam} onsource={(s) => selectSource(s, true)} />
      </div>
    {:else if current.dock === 'expanded' && !focusMod}
      <div class="hb-dock-editor" data-touch-region style:max-height={`${current.dockHeight}dvh`}>
        <div class="hb-row hb-full-bar">
          <SourceHandle source={ui.source} label={selectedSource} />
          <TouchEdit />
          {#if modulationPanel}<button onclick={() => { focusMod = true; if (handheld) enterFullScreen(); }}>{handheld ? 'Full screen' : 'Expand editor'}</button>{/if}
        </div>
        {#if modulationPanel}
          <Panel id={modulationPanel} {handheld} onmodule={goToParam} onsource={(s) => selectSource(s, true)} oscillator={selectedOsc} onreference={(n) => selectModule(oscPanel(n))} />
        {:else}
          <Routings compact sourceFilter={ui.source} onmodule={goToParam} onsource={(s) => selectSource(s, true)} />
        {/if}
      </div>
    {/if}
    <div class="hb-dockbar" hidden={fullScreen}>
      <button aria-expanded={current.dock === 'expanded'} onclick={() => { current.dock = current.dock === 'expanded' ? 'collapsed' : 'expanded'; focusMod = false; ui.inspector = null; }}>
        {#if handheld}{current.dock === 'expanded' ? 'Hide editor' : 'Edit source'}
        {:else}<span aria-hidden="true">⌁</span> <b>Modulation</b>{/if}
      </button>
      {#if handheld || current.dock !== 'hidden' || ui.assigning}
        <div class="hb-source-shortcuts hb-strip" aria-label="Common modulation sources">
          {#each ['Env 1', 'Env 2', 'LFO 1', 'LFO 2', 'Macro 1'] as name (name)}
            {@const source = SOURCE[name as SourceName]}
            <button aria-pressed={ui.source === source} style:--source-color={sourceColor(source)} onclick={() => selectSource(source)}>{name}</button>
          {/each}
        </div>
        <select aria-label="Modulation source" value={ui.source} onchange={(e) => selectSource(Number(e.currentTarget.value))}>
          {#each SOURCE_GROUPS as group (group.name)}
            <optgroup label={group.name}>{#each group.sources as name (name)}<option value={SOURCE[name as SourceName]}>{name}</option>{/each}</optgroup>
          {/each}
        </select>
        <button title="Inspect routes from this source" aria-label={`Inspect routes from ${selectedSource}`} onclick={() => ui.inspector = ui.inspector?.source === ui.source ? null : { source: ui.source }}>
          {rows ?? 0} <span class="hb-route-word">routes</span>
        </button>
        <button class="hb-assign" aria-pressed={ui.assigning} onclick={() => { ui.assigning = !ui.assigning; if (!ui.assigning) ui.inspector = null; }}>
          {ui.assigning ? 'Cancel' : 'Assign'}
        </button>
      {/if}
      <div class="hb-mod-status" aria-live="polite">
        {#if ui.status}{ui.status}{:else if ui.assigning}Tap a destination for {selectedSource}{:else if matrixCount}{matrixCount} total routes{/if}
      </div>
    </div>
  </section>
  <footer class="hb-footer" hidden={fullScreen && !showKeys}>
    <div class="hb-play-controls" hidden={handheld && (fullScreen || !playControls)}>
      {#if handheld && playControls}<Transport />{/if}
      <Audition {synth} />
      <button onclick={(e) => openSequencer('drums', e.detail === 0 ? e.currentTarget : null)}>Drum sequencer</button>
      <button onclick={(e) => openSequencer('arrangement', e.detail === 0 ? e.currentTarget : null)}>Arrangement</button>
    </div>
    <div class="hb-key-controls" hidden={handheld && !showKeys}>
      {#key keySynth}
        {#if keySynth}<PerformanceKeys synth={keySynth} midi={keySynth === synth} size={showKeys ? current.keyboard : 'hidden'} compact={layout === 'compact'} {handheld}
          onsize={(value) => current.keyboard = value} />{/if}
      {/key}
    </div>
    {#if handheld}
      <nav class="hb-drawer-bar" hidden={fullScreen} aria-label="Playing and modulation">
        <button aria-expanded={showKeys} onclick={toggleMobileKeys}>Keys</button>
        <button aria-expanded={showDock} onclick={toggleMobileDock}>Modulation{ui.assigning ? ' · Assigning' : ''}</button>
        <button aria-expanded={playControls} onclick={() => playControls = !playControls}>Playback</button>
      </nav>
    {:else}
      <div class="hb-midi"><MidiButton {synth} /></div>
    {/if}
  </footer>
</div>
<ContextMenu />
