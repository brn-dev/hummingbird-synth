<script lang="ts">
  import { PANELS, type Layout, type Panel, type Workspace } from './workspaces';

  type Sequencer = 'arrangement' | 'drums';
  const { current, workspaces, layout, defaultPanel, onworkspace, ondefault, onsequencer }: {
    current: Workspace; workspaces: Workspace[]; layout: Layout; defaultPanel?: Panel;
    onworkspace: (id: string) => void; ondefault: () => void;
    onsequencer: (panel: Sequencer, trigger: HTMLElement | null) => void;
  } = $props();
  let trigger: HTMLButtonElement;
  let dialog: HTMLDialogElement;
  let open = $state(false);

  function show() {
    dialog.showModal();
    open = true;
  }
  function choose(action: () => void) {
    dialog.close();
    action();
  }
  function sequencer(panel: Sequencer, event: MouseEvent) {
    choose(() => onsequencer(panel, event.detail === 0 ? trigger : null));
  }
</script>

<button bind:this={trigger} class="hb-workspace-picker" aria-label="Workspace" aria-haspopup="dialog" aria-expanded={open} onclick={show}>
  <span>{current.name}</span>
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path d="m3.5 6 4.5 4 4.5-4" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>
</button>

<dialog bind:this={dialog} aria-labelledby="workspace-picker-title" onclose={() => open = false}
  onkeydown={(e) => { if (e.key === 'Escape') e.stopPropagation(); }}
  onclick={(e) => { if (e.target === dialog) dialog.close(); }}>
  <div class="workspace-menu">
    <div class="heading">
      <h2 id="workspace-picker-title">Open a workspace</h2>
      <button onclick={() => dialog.close()}>Close</button>
    </div>
    <div class="workspace-destinations">
      <button onclick={(e) => sequencer('arrangement', e)}>Arrangement</button>
      <button onclick={(e) => sequencer('drums', e)}>Drum sequencer</button>
    </div>
    <div class="workspace-options">
      {#each workspaces as workspace, i (workspace.id)}
        <button class="workspace-option" aria-label={workspace.name} aria-describedby={`workspace-panel-${i}`}
          aria-current={current.id === workspace.id ? 'page' : undefined}
          onclick={() => choose(() => onworkspace(workspace.id))}>
          <span>{workspace.name}</span>
          <small id={`workspace-panel-${i}`}>{PANELS[workspace.layouts[layout].panels[0]]}</small>
        </button>
        {#if current.id === workspace.id && defaultPanel && defaultPanel !== workspace.layouts[layout].panels[0]}
          <button class="default-view" onclick={() => choose(ondefault)}>Open default panels</button>
        {/if}
      {/each}
    </div>
  </div>
</dialog>

<style>
  .hb-workspace-picker { display: flex; align-items: center; justify-content: space-between; gap: 8px; text-align: left; }
  .hb-workspace-picker span { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .hb-workspace-picker svg { flex: none; }
  dialog {
    width: min(390px, calc(100vw - 24px));
    max-height: min(83dvh, 590px);
    box-sizing: border-box;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--panel);
    color: var(--text);
    overflow: auto;
    overscroll-behavior: contain;
  }
  dialog::backdrop { background: rgb(0 0 0 / 55%); }
  .workspace-menu { display: grid; gap: 8px; padding: 10px; }
  .heading { display: flex; gap: 8px; align-items: center; justify-content: space-between; }
  h2 { font-size: 15px; margin: 0; }
  .workspace-destinations, .workspace-options { display: grid; gap: 4px; }
  .workspace-destinations { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .workspace-options { border-top: 1px solid var(--line); padding-top: 8px; }
  .workspace-option { display: grid; text-align: left; gap: 2px; padding-block: 6px; min-height: 45px; font-size: 13px; }
  small { font-size: 11px; color: var(--text-dim); }
  .default-view { text-align: left; font-size: 12px; }
</style>
