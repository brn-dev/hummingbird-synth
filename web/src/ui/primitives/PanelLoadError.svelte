<script lang="ts">
  import { getContext } from 'svelte';
  import type { Synth } from '../../synth';

  const synth = getContext<Synth>('synth');
  let reloading = $state(false);

  async function reload() {
    reloading = true;
    await synth.saveSession();
    const url = new URL(window.location.href);
    url.searchParams.set('hummingbird-reload', '1');
    window.location.replace(url);
  }
</script>

<div class="panel load-error">
  <p role="status">This section couldn't load. Reload the app to try again.</p>
  <button onclick={reload} disabled={reloading}>{reloading ? 'Reloading…' : 'Reload app'}</button>
</div>

<style>
  .load-error { display: grid; justify-items: start; gap: 8px; }
  p { margin: 0; color: var(--text-dim); }
</style>
