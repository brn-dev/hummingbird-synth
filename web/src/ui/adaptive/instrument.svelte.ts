import { getContext } from 'svelte';
import type { ParamKey } from '../../gen/params';
import { PARAM_ID } from '../../gen/params';
import { SOURCES } from '../../gen/protocol';
import { SOURCE, type ModSlot, type SourceName } from '../../state/matrix';
import { refKey } from '../../state/fx';
import type { LfoPoint } from '../../state/lfo';
import type { Synth } from '../../synth';
import { effectKey, loadWorkspaces, pinId, storeWorkspaces, type Pin, type PinScope } from './workspaces';

export const ADAPTIVE = Symbol('adaptive controls');
export const adaptiveControls = () => getContext<AdaptiveState | undefined>(ADAPTIVE);

export class AdaptiveState {
  data = $state(loadWorkspaces());
  patch = $state('');
  source = $state(SOURCE['LFO 1']);
  assigning = $state(false);
  inspector = $state<{ key?: ParamKey; source?: number } | null>(null);
  fine = $state(false);
  panicCount = $state(0);
  wave = $state<'2d' | '3d'>('2d');
  activeEffects = $state(new Set<string>());
  routes = $state<Map<string, { index: number; slot: ModSlot }>>(new Map());
  lfoClipboard = $state<LfoPoint[]>();
  status = $state('');
  patchPins = $derived(this.data.patches[this.patch] ?? []);
  board = $derived(this.scope === 'global' ? this.data.global : this.patchPins);
  workspace = $derived(this.data.workspaces.find((w) => w.id === this.data.current) ?? this.data.workspaces[0]);

  constructor(readonly synth: Synth) {}

  get scope(): PinScope { return this.workspace.pinScope; }
  set scope(value: PinScope) { this.workspace.pinScope = value; }

  connect() {
    const readPatch = () => {
      this.patch = this.synth.presetId || `session:${this.synth.meta.name}`;
      this.readEffects();
    };
    readPatch();
    const offPatch = this.synth.onPatch(readPatch);
    const offEffects = this.synth.fx.subscribe(() => this.readEffects());
    const readRoutes = () => {
      const routes = new Map<string, { index: number; slot: ModSlot }>();
      this.synth.matrix.slots.forEach((slot, index) => {
        if (slot) routes.set(`${slot.source}:${slot.dest}`, { index, slot });
      });
      this.routes = routes;
    };
    readRoutes();
    const offRoutes = this.synth.matrix.subscribe(readRoutes);
    const offRemove = this.synth.fx.onRemove((ref) => {
      const key = this.revisionKey(refKey(ref));
      this.data.effectRevisions[key] = (this.data.effectRevisions[key] ?? 0) + 1;
    });
    const offSave = this.synth.onPatchSaved((before, after) => {
      if (before === after) return;
      const from = before || this.patch;
      const migrate = (pin: Pin): Pin => {
        if (pin.effect?.patch !== from || !this.available(pin)) return pin;
        const key = `${after}/${effectKey(pin.key)}`;
        return { ...pin, effect: { patch: after, revision: this.data.effectRevisions[key] ?? 0 } };
      };
      if (this.data.patches[from]) this.data.patches[after] = this.data.patches[from].map(migrate);
    });
    const offStorage = $effect.root(() => {
      $effect(() => storeWorkspaces(this.data));
    });
    return () => { offPatch(); offEffects(); offRoutes(); offRemove(); offSave(); offStorage(); };
  }

  private readEffects() {
    this.activeEffects = new Set(this.synth.fx.chains.flat().map(refKey));
  }

  private revisionKey(key: string) { return `${this.patch}/${key}`; }

  makePin(key: ParamKey, route?: SourceName): Pin {
    const fx = effectKey(key);
    const pin: Pin = route ? { key, route } : { key };
    if (fx) pin.effect = { patch: this.patch, revision: this.data.effectRevisions[this.revisionKey(fx)] ?? 0 };
    return pin;
  }

  available(pin: Pin) {
    if (pin.route && !this.routeFor(pin)) return false;
    const fx = effectKey(pin.key);
    if (!fx) return true;
    return this.activeEffects.has(fx) && pin.effect?.patch === this.patch &&
      pin.effect?.revision === (this.data.effectRevisions[this.revisionKey(fx)] ?? 0);
  }

  routeFor(pin: Pin) {
    return pin.route ? this.routes.get(`${SOURCE[pin.route]}:${PARAM_ID[pin.key]}`) : undefined;
  }

  setBoard(pins: Pin[]) {
    if (this.scope === 'global') this.data.global = pins;
    else this.data.patches[this.patch] = pins;
  }

  togglePin(key: ParamKey, source?: number) {
    const pin = this.makePin(key, source === undefined ? undefined : SOURCES[source]);
    const id = pinId(pin);
    const existing = this.board.find((p) => pinId(p) === id);
    const available = !!existing && this.available(existing);
    this.setBoard([...this.board.filter((p) => pinId(p) !== id), ...(available ? [] : [pin])]);
  }

  assign(key: ParamKey) {
    const m = this.synth.matrix;
    const dest = PARAM_ID[key];
    if (!m.forDest(dest).some((i) => m.slots[i]?.source === this.source) && m.add(this.source, dest) < 0) {
      this.status = 'All modulation slots are in use.';
      return;
    }
    this.status = '';
    this.inspector = { key };
  }
}
