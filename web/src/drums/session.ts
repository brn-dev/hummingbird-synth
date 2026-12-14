import type { EngineHost } from '../audio/host';
import { DRUM_ROWS, DRUM_PITCH_LIMIT, KITS, MAX_STEPS, STEPS_PER_BAR, drumSoundGroups, emptyPattern, kitPattern,
  type DrumBars, type DrumKit, type DrumPattern } from './catalog';

const STORAGE_KEY = 'hummingbird.drums';
const SOUNDS_VERSION = 2;
const clamp = (n: number) => Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
const clampPitch = (n: unknown) => typeof n === 'number' && Number.isFinite(n)
  ? Math.max(-DRUM_PITCH_LIMIT, Math.min(DRUM_PITCH_LIMIT, Math.round(n)))
  : 0;
const initialKit = KITS[0];

interface DrumSession {
  enabled: boolean;
  volume: number;
  laneVolumes: number[];
  lanePitches: number[];
  bars: DrumBars;
  kitId: string;
  sounds: string[];
  pattern: DrumPattern;
}
type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';
type DrumView = DrumSession & { kit: DrumKit; canUndo: boolean; status: LoadStatus };

function readSession(): DrumSession {
  const initial: DrumSession = {
    enabled: false, volume: 0.65, bars: 2, kitId: initialKit.id,
    laneVolumes: DRUM_ROWS.map(() => 1), lanePitches: DRUM_ROWS.map(() => 0),
    sounds: [...initialKit.sounds], pattern: kitPattern(initialKit),
  };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as
      (Partial<DrumSession> & { soundsVersion?: number }) | null;
    if (!saved) return initial;
    const kit = KITS.find((entry) => entry.id === saved.kitId) ?? initialKit;
    return {
      enabled: saved.enabled === true,
      volume: Number.isFinite(saved.volume) ? clamp(saved.volume!) : initial.volume,
      laneVolumes: initial.laneVolumes.map((level, row) => {
        const savedLevel = saved.laneVolumes?.[row];
        return typeof savedLevel === 'number' && Number.isFinite(savedLevel) ? clamp(savedLevel) : level;
      }),
      lanePitches: DRUM_ROWS.map((_, row) => clampPitch(saved.lanePitches?.[row])),
      bars: saved.bars === 1 || saved.bars === 2 || saved.bars === 4 ? saved.bars : initial.bars,
      kitId: kit.id,
      sounds: kit.sounds.map((sound, row) => {
        const id = saved.sounds?.[row];
        if (!id || ((saved.soundsVersion ?? 1) < SOUNDS_VERSION && id === kit.previousSounds?.[row])) return sound;
        return drumSoundGroups[row].some((group) => group.sounds.some(([option]) => option === id)) ? id : sound;
      }),
      pattern: Array.isArray(saved.pattern) ? DRUM_ROWS.map((_, row) =>
        Array.from({ length: MAX_STEPS }, (_, step) => clamp(saved.pattern?.[row]?.[step] ?? 0))) : initial.pattern,
    };
  } catch {
    return initial;
  }
}

export class DrumSessionState {
  private readonly data = readSession();
  private undo: Pick<DrumSession, 'bars' | 'pattern'> | null = null;
  status: LoadStatus = 'idle';
  private host: EngineHost | null = null;
  private readonly samples = new Map<string, Promise<void>>();
  private readonly listeners = new Set<(value: DrumView) => void>();
  private selection = 0;
  private audition = 0;

  get enabled() { return this.data.enabled; }
  get volume() { return this.data.volume; }
  get bars() { return this.data.bars; }
  get pattern() { return this.data.pattern; }
  get sounds() { return this.data.sounds; }
  get kit() { return KITS.find((kit) => kit.id === this.data.kitId) ?? initialKit; }
  get canUndo() { return this.undo !== null; }

  subscribe(fn: (value: DrumView) => void): () => void {
    this.listeners.add(fn);
    fn(this.view());
    return () => this.listeners.delete(fn);
  }

  private view(): DrumView {
    return { ...this.data, kit: this.kit, canUndo: this.canUndo, status: this.status };
  }

  private publish(): void {
    const snapshot = this.view();
    for (const fn of this.listeners) fn(snapshot);
  }

  private setStatus(status: LoadStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.publish();
  }

  attach(host: EngineHost | null) {
    this.host = host;
    this.selection++;
    this.audition++;
    this.samples.clear();
    this.setStatus('idle');
    this.send();
    if (this.data.enabled) void this.prepare();
  }

  enable(enabled: boolean) {
    this.data.enabled = enabled;
    this.update();
    if (enabled) void this.prepare();
  }

  setVolume(volume: number) {
    this.data.volume = clamp(volume);
    this.update();
  }

  setLaneVolume(row: number, volume: number) {
    const level = clamp(volume);
    if (level === this.data.laneVolumes[row]) return;
    this.data.laneVolumes = this.data.laneVolumes.map((current, index) => index === row ? level : current);
    this.update();
  }

  setLanePitch(row: number, semitones: number) {
    const pitch = clampPitch(semitones);
    if (pitch === this.data.lanePitches[row]) return;
    this.data.lanePitches = this.data.lanePitches.map((current, index) => index === row ? pitch : current);
    this.update();
  }

  setBars(bars: DrumBars) {
    if (bars === this.bars) return;
    this.remember();
    this.data.bars = bars;
    this.update();
  }

  setKit(kit: DrumKit, synthesized = false) {
    this.data.kitId = kit.id;
    this.data.sounds = [...(synthesized ? kit.synthesizedSounds ?? kit.sounds : kit.sounds)];
    this.update();
    if (this.host) void this.prepare();
  }

  setSound(row: number, id: string) {
    this.data.sounds[row] = id;
    this.update();
    if (this.host) void this.prepare();
  }

  toggleStep(row: number, step: number, accent: boolean): boolean {
    const previous = this.pattern[row][step];
    const value = accent ? previous >= 1 ? 0.75 : 1 : previous > 0 ? 0 : 0.75;
    this.remember();
    this.data.pattern[row][step] = value;
    this.update();
    return value !== 0;
  }

  loadGroove() {
    this.remember();
    this.data.bars = 2;
    this.data.pattern = kitPattern(this.kit);
    this.update();
  }

  clear() {
    this.remember();
    this.data.pattern = emptyPattern();
    this.update();
  }

  undoPattern() {
    if (!this.undo) return;
    this.data.bars = this.undo.bars;
    this.data.pattern = this.undo.pattern;
    this.undo = null;
    this.update();
  }

  private remember() {
    this.undo = { bars: this.bars, pattern: this.pattern.map((row) => row.slice()) };
  }

  private update() {
    this.send();
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...this.data, soundsVersion: SOUNDS_VERSION })); } catch { /* storage unavailable */ }
    this.publish();
  }

  private send() {
    if (!this.host) return;
    const steps = this.bars * STEPS_PER_BAR;
    const hits = new Float32Array(DRUM_ROWS.length * steps);
    for (let row = 0; row < DRUM_ROWS.length; row++) hits.set(this.pattern[row].slice(0, steps), row * steps);
    this.host.configureDrums({
      enabled: this.enabled, steps, hits, volume: this.volume,
      laneVolumes: this.data.laneVolumes, lanePitches: this.data.lanePitches, sounds: [...this.sounds],
    });
  }

  private load(host: EngineHost, id: string): Promise<void> {
    const cached = this.samples.get(id);
    if (cached) return cached;
    const pending = (async () => {
      const response = await fetch(`${import.meta.env.BASE_URL}drums/${id}.wav`);
      if (!response.ok) throw new Error(`Sample ${id}: HTTP ${response.status}`);
      const audio = await host.ctx.decodeAudioData(await response.arrayBuffer());
      if (host === this.host) host.loadDrum(id, audio);
    })();
    this.samples.set(id, pending);
    void pending.catch(() => {
      if (this.samples.get(id) === pending) this.samples.delete(id);
    });
    return pending;
  }

  async prepare(): Promise<boolean> {
    const host = this.host;
    if (!host) return false;
    const wanted = ++this.selection;
    this.setStatus('loading');
    try {
      await Promise.all(this.sounds.map((sound) => this.load(host, sound)));
      if (wanted === this.selection) this.setStatus('ready');
      return true;
    } catch {
      if (wanted === this.selection) this.setStatus('error');
      return false;
    }
  }

  async preview(row: number) {
    const host = this.host;
    if (!host) return;
    const id = this.sounds[row];
    const wanted = ++this.audition;
    try {
      await this.load(host, id);
      if (wanted === this.audition && id === this.sounds[row] && host === this.host) host.previewDrum(id, row);
    } catch {
      if (wanted === this.audition && id === this.sounds[row] && host === this.host) this.setStatus('error');
    }
  }
}
