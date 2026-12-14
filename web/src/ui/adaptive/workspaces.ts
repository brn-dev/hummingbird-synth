import { PARAM_ID, PARAMS, type ParamKey } from '../../gen/params';
import { SOURCES } from '../../gen/protocol';
import type { SourceName } from '../../state/matrix';

export const PANELS = {
  a: 'Oscillator A', b: 'Oscillator B', c: 'Oscillator C', sub: 'Sub', noise: 'Noise',
  filter1: 'Filter 1', filter2: 'Filter 2', env: 'Envelopes', lfo: 'LFO', macro: 'Macros',
  pins: 'Quick Edit', effects: 'Effects rack', matrix: 'Modulation matrix', wavetable: 'Wavetable editor',
  clip: 'Piano roll', drums: 'Drum sequencer', arrangement: 'Arrangement', arp: 'Arpeggiator',
  mix: 'Routing', flow: 'Signal flow', voice: 'Voicing', global: 'Global',
  xy: 'XY pad',
} as const;
export type Panel = keyof typeof PANELS;
export type Layout = 'compact' | 'expanded' | 'desktop';
export type Dock = 'collapsed' | 'expanded' | 'hidden';
export type KeyboardSize = 'hidden' | 'compact' | 'normal' | 'expanded';

export interface Arrangement {
  panels: Panel[];
  axis: 'auto' | 'columns' | 'rows';
  split: number;
  locked: boolean;
}

export interface Workspace {
  id: string;
  name: string;
  layouts: Record<Layout, Arrangement>;
  keyboard: KeyboardSize;
  mobileKeys?: boolean;
  mobileSplit?: boolean;
  dock: Dock;
  dockHeight: number;
  wave: '2d' | '3d';
  pinScope: PinScope;
}

export interface Pin {
  key: ParamKey;
  label?: string;
  group?: string;
  color?: string;
  style?: 'dial' | 'linear';
  size?: 'normal' | 'wide';
  range?: [number, number];
  route?: SourceName;
  /** Effect instance slots can be recycled. Remember the patch and the slot's revision. */
  effect?: { patch: string; revision: number };
}

export type PinScope = 'global' | 'patch';
export interface WorkspaceData {
  version: 1;
  current: string;
  workspaces: Workspace[];
  global: Pin[];
  patches: Record<string, Pin[]>;
  templates: Record<string, Pin[]>;
  effectRevisions: Record<string, number>;
}

const arrangement = (panels: Panel[]): Arrangement => ({ panels, axis: 'auto', split: 50, locked: false });

export function workspace(id: string, name: string, panels: Panel[], keyboard: KeyboardSize = 'normal'): Workspace {
  return {
    id, name, keyboard, dock: 'collapsed', dockHeight: 34, wave: '2d', pinScope: 'global',
    layouts: {
      compact: arrangement(panels.slice(0, 1)),
      expanded: arrangement(panels.slice(0, 2)),
      desktop: arrangement([...panels]),
    },
  };
}

export function defaults(): WorkspaceData {
  return {
    version: 1,
    current: 'design',
    workspaces: [
      workspace('design', 'Sound Design', ['a', 'filter1', 'env']),
      workspace('modulation', 'Modulation', ['lfo', 'matrix', 'env'], 'compact'),
      workspace('performance', 'Performance', ['pins', 'macro', 'lfo'], 'expanded'),
      workspace('effects', 'Effects', ['effects', 'pins', 'mix']),
      workspace('wavetable', 'Wavetable Editor', ['wavetable', 'a', 'lfo'], 'compact'),
      workspace('sequence', 'Sequencer', ['clip', 'a', 'arp'], 'compact'),
      workspace('flow', 'Signal Flow', ['flow', 'mix', 'voice'], 'compact'),
    ],
    global: [{ key: 'osc.a.wt_pos' }, { key: 'osc.a.level' }, { key: 'filter.1.cutoff' }, { key: 'master.volume' }],
    patches: {},
    templates: {},
    effectRevisions: {},
  };
}

const STORAGE_KEY = 'hummingbird.workspaces';
const record = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const label = (value: unknown) => typeof value === 'string' ? value.trim().slice(0, 64) : '';
const norm = (value: number) => Math.max(0, Math.min(1, value));

export function isParam(value: unknown): value is ParamKey {
  return typeof value === 'string' && Object.hasOwn(PARAM_ID, value);
}

export function effectKey(key: string): string | undefined {
  return /^fx\.[^.]+\.\d+(?=\.)/.exec(key)?.[0];
}

export const pinId = (pin: Pin) => pin.route ? `${pin.route} → ${pin.key}` : pin.key;

export function decodePins(value: unknown): Pin[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const pins: Pin[] = [];
  for (const raw of value.slice(0, PARAMS.length)) {
    const item = record(raw);
    if (!isParam(item.key)) continue;
    const pin: Pin = { key: item.key };
    if (typeof item.route === 'string' && item.route !== SOURCES[0] && SOURCES.includes(item.route as SourceName)) pin.route = item.route as SourceName;
    const id = pinId(pin);
    if (seen.has(id)) continue;
    seen.add(id);
    if (label(item.label)) pin.label = label(item.label);
    if (label(item.group)) pin.group = label(item.group);
    if (typeof item.color === 'string' && /^#[\da-f]{6}$/i.test(item.color)) pin.color = item.color;
    if (item.style === 'dial' || item.style === 'linear') pin.style = item.style;
    if (item.size === 'wide') pin.size = 'wide';
    const range = item.range;
    if (Array.isArray(range) && range.length === 2 && range.every(Number.isFinite) && norm(range[0]) < norm(range[1])) {
      pin.range = [norm(range[0]), norm(range[1])];
    }
    const effect = record(item.effect);
    if (effectKey(pin.key) && typeof effect.patch === 'string' && typeof effect.revision === 'number' && Number.isSafeInteger(effect.revision) && effect.revision >= 0) {
      pin.effect = { patch: effect.patch, revision: effect.revision };
    }
    pins.push(pin);
  }
  return pins;
}

export function decodeWorkspaces(raw: unknown): WorkspaceData {
  const data = record(raw);
  if (data.version !== 1 || !Array.isArray(data.workspaces)) throw new Error('Unsupported workspace file');
  const seen = new Set<string>();
  const workspaces: Workspace[] = [];
  for (const entry of data.workspaces.slice(0, 80)) {
    const item = record(entry);
    const id = label(item.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const ws = workspace(id, label(item.name) || 'Workspace', ['a', 'filter1', 'pins']);
    if (item.keyboard === 'compact' || item.keyboard === 'expanded' || item.keyboard === 'hidden') ws.keyboard = item.keyboard;
    if (typeof item.mobileKeys === 'boolean') ws.mobileKeys = item.mobileKeys;
    if (typeof item.mobileSplit === 'boolean') ws.mobileSplit = item.mobileSplit;
    if (item.dock === 'expanded' || item.dock === 'hidden') ws.dock = item.dock;
    if (typeof item.dockHeight === 'number' && Number.isFinite(item.dockHeight)) ws.dockHeight = Math.max(20, Math.min(55, item.dockHeight));
    if (item.wave === '3d') ws.wave = '3d';
    if (item.pinScope === 'patch') ws.pinScope = 'patch';
    const layouts = record(item.layouts);
    for (const kind of ['compact', 'expanded', 'desktop'] as const) {
      const source = record(layouts[kind]);
      const limit = kind === 'compact' ? 1 : kind === 'expanded' ? 2 : 4;
      const panels = Array.isArray(source.panels) ? [...new Set(source.panels.filter((p): p is Panel => typeof p === 'string' && Object.hasOwn(PANELS, p)))].slice(0, limit) : [];
      if (panels.length) ws.layouts[kind].panels = panels;
      if (source.axis === 'columns' || source.axis === 'rows') ws.layouts[kind].axis = source.axis;
      if (typeof source.split === 'number' && Number.isFinite(source.split)) ws.layouts[kind].split = Math.max(35, Math.min(65, source.split));
      ws.layouts[kind].locked = source.locked === true;
    }
    workspaces.push(ws);
  }
  if (!workspaces.length) throw new Error('A workspace file needs at least one workspace');
  const boards = (value: unknown) => Object.fromEntries(Object.entries(record(value)).map(([key, pins]) => [key, decodePins(pins)]));
  const effectRevisions = Object.fromEntries(Object.entries(record(data.effectRevisions)).filter((entry): entry is [string, number] =>
    typeof entry[1] === 'number' && Number.isSafeInteger(entry[1]) && entry[1] >= 0));
  return {
    version: 1, workspaces, current: workspaces.find((w) => w.id === data.current)?.id ?? workspaces[0].id,
    global: decodePins(data.global), patches: boards(data.patches), templates: boards(data.templates), effectRevisions,
  };
}

export function loadWorkspaces(): WorkspaceData {
  try { return decodeWorkspaces(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')); } catch { return defaults(); }
}

export function storeWorkspaces(data: WorkspaceData) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch { /* storage unavailable */ }
}

export function moduleFor(key: ParamKey): Panel {
  if (key.startsWith('osc.')) return key.split('.')[1] as 'a' | 'b' | 'c';
  if (key.startsWith('filter.')) return key.startsWith('filter.1.') ? 'filter1' : 'filter2';
  if (key.startsWith('env.')) return 'env';
  if (key.startsWith('lfo.')) return 'lfo';
  if (key.startsWith('macro.')) return 'macro';
  if (key.startsWith('fx.')) return 'effects';
  if (key.startsWith('clip.')) return 'clip';
  if (key.startsWith('arp.')) return 'arp';
  if (key.startsWith('sub.')) return 'sub';
  if (key.startsWith('noise.')) return 'noise';
  if (key.startsWith('mix.')) return 'mix';
  if (/^(voice|vc|keys)\./.test(key)) return 'voice';
  return 'global';
}
