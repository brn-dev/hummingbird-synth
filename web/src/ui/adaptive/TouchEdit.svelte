<script lang="ts">
  let editing = $state(false);
</script>

<button
  type="button"
  class="hb-touch-edit"
  aria-pressed={editing}
  onclick={() => editing = !editing}
>{editing ? 'Finish editing' : 'Edit graph'}</button>
