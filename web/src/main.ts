import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import './styles/tokens.css';
import './styles/app.css';

import { mount } from 'svelte';
import App from './App.svelte';
import { Synth } from './synth';
import { installTestApi } from './test-api';

const synth = new Synth();
installTestApi(synth);
mount(App, {
  target: document.getElementById('app')!,
  context: new Map<string, unknown>([
    ['synth', synth],
    ['bank', synth.bank],
  ]),
});

// Asset preparation can start before Web Audio has permission to run.
void synth.restoreSession().then(() => Promise.all(
  [0, 1, 2].map((osc) => synth.tables.osc[osc] ? null : synth.tables.loadFactory(osc, 'Saw')),
)).catch(console.error);

function enableAudio() {
  if (synth.status === 'idle') void synth.start().catch(() => {});
}
window.addEventListener('pointerdown', enableAudio, true);
window.addEventListener('keydown', enableAudio, true);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  // The current page may be the first visit. A subsequent launch will be controlled.
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch((error) => console.warn('Offline cache:', error));
}
