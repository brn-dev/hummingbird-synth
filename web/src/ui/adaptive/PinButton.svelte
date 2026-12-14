<script lang="ts">
  import { PARAM_ID, PARAMS, type ParamKey } from '../../gen/params';
  import { adaptiveControls } from './instrument.svelte';
  const { param }: { param: ParamKey } = $props();
  const ui = adaptiveControls();
  const pinned = $derived(ui?.board.some((pin) => !pin.route && pin.key === param && ui.available(pin)) ?? false);
  const name = $derived(PARAMS[PARAM_ID[param]].name);
</script>

{#if ui}
  <button
    type="button" class="hb-pin" aria-label={`${pinned ? 'Unpin' : 'Pin'} ${name}`}
    title={`${pinned ? 'Unpin from' : 'Pin to'} ${ui.scope === 'global' ? 'global' : 'patch'} Quick Edit`}
    aria-pressed={pinned} onclick={() => ui.togglePin(param)}
  >
    <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
      <path d="M5 2.5h6v1.4l-1 1.1v3l1.5 1.5v1H4.5v-1L6 8V5L5 3.9zM8 11v3" fill={pinned ? 'currentColor' : 'none'} stroke="currentColor" stroke-linejoin="round" />
    </svg>
  </button>
{/if}
