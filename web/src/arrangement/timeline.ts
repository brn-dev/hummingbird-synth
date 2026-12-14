import { EngineHost } from '../audio/host';
import { GUARD_SEVERE } from '../audio/guard';
import type { ClockAnchor } from '../audio/block';
import { PARAMS, PARAM_ID, type ParamKey } from '../gen/params';
import { TEL } from '../gen/protocol';
import { hashesOf, IdbBackend, MemoryBackend } from '../state/library';
import { toNorm, toPlain } from '../state/param-math';
import { CLIP_NOTES, type ClipNote } from '../state/seq';
import { Synth, type ClockUpdate } from '../synth';
import { BEATS_PER_BAR, MAX_TRACKS, PROJECT_STORAGE_KEY, canPlace, firstSpace, id, lastBar, nameFor, newTrack, prepareTrack,
  projectSnapshot, readProject, trackNoteCount, writeProject, type Instrument, type Placement, type Project, type Track } from './project';

const BPM = PARAMS[PARAM_ID['global.bpm']];
const LOAD_WARNING_SECONDS = 2;
const setting = (synth: Synth, key: ParamKey, value: number) => synth.setParam(key, toNorm(PARAMS[PARAM_ID[key]], value));

interface TrackEngine {
  synth: Synth;
  gain: GainNode;
  instrument: Instrument;
  ready: Promise<TrackEngine>;
  loaded: boolean;
  anchored: boolean;
  off: () => void;
}

interface View {
  project: Project;
  status: 'idle' | 'starting' | 'playing' | 'stopping';
  canUndo: boolean;
  message: string;
  monitor: Synth | null;
  launchBar: number;
  storageConflict: boolean;
  audioLoad: { percent: number; warning: 'high' | 'dropout' | null } | null;
}

/** Project tracks use their own engine nodes, stepping against the primary synth's audio clock. */
export class Timeline {
  project: Project;
  private saved: string | null = null;
  private dirty = false;
  private storageConflict = false;
  private launchBar = 0;
  private readonly history: Project[] = [];
  private editGroup: string | null = null;
  private status: View['status'] = 'idle';
  private message = '';
  private monitor: Synth | null = null;
  private monitorId = '';
  private ctx: AudioContext | null = null;
  private bus: WaveShaperNode | null = null;
  private clock: EngineHost | null = null;
  private audioLoad: View['audioLoad'] = null;
  private nextLoadFrame = 0;
  private highLoadUntil = 0;
  private dropoutUntil = 0;
  private underruns: number | null = null;
  private readonly runtimes = new Map<string, TrackEngine>();
  private readonly listeners = new Set<(value: View) => void>();
  private readonly soundRequests = new Map<string, number>();
  private request = 0;
  private launch = 0;
  private disposed = false;
  private planned: ClockAnchor | null = null;
  private awaitingLinkStart = false;
  private startDeadline = 0;
  private renderedBpm = 120;
  private readonly tempos: { frame: number; bpm: number }[] = [];
  private offOwner?: () => void;
  private offClock: (() => void)[] = [];
  private saveTimer?: ReturnType<typeof setTimeout>;
  private backend?: Promise<IdbBackend | MemoryBackend>;

  constructor(readonly primary: Synth) {
    try { this.saved = projectSnapshot(); } catch { /* the project can still be used in memory */ }
    this.project = readProject(this.saved);
  }

  subscribe(fn: (value: View) => void): () => void {
    this.listeners.add(fn);
    fn(this.view());
    return () => this.listeners.delete(fn);
  }

  private view(): View {
    return { project: this.project, status: this.status, canUndo: this.history.length > 0, message: this.message,
      monitor: this.monitor, launchBar: this.launchBar, storageConflict: this.storageConflict, audioLoad: this.audioLoad };
  }

  private publish(): void {
    const snapshot = this.view();
    for (const fn of this.listeners) fn(snapshot);
  }

  report(message: string): void {
    this.message = message;
    this.publish();
  }

  flush = (): void => { this.save(); };

  private save(overwrite = false): void {
    if (!this.dirty) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    try {
      if (!overwrite && projectSnapshot() !== this.saved) {
        this.storageConflict = true;
        this.publish();
        return;
      }
      this.saved = writeProject(this.project);
      this.dirty = false;
      if (this.storageConflict) {
        this.storageConflict = false;
        this.publish();
      }
    } catch { this.report('This browser could not save the arrangement.'); }
  }

  onStorage = (event: StorageEvent): void => {
    if (event.key !== null && event.key !== PROJECT_STORAGE_KEY) return;
    let snapshot: string | null;
    try { snapshot = projectSnapshot(); } catch { return; }
    if (snapshot === this.saved) return;
    if (this.dirty) {
      this.storageConflict = true;
      this.publish();
    } else if (this.status === 'idle') {
      this.adopt(snapshot);
    }
  };

  loadSaved(): void {
    try {
      const snapshot = projectSnapshot();
      if (this.status !== 'idle') this.stop();
      this.adopt(snapshot);
    } catch { this.report('This browser could not read the saved arrangement.'); }
  }

  keepDraft(): void { this.save(true); }

  private adopt(snapshot: string | null): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    this.saved = snapshot;
    this.dirty = false;
    this.storageConflict = false;
    this.history.length = 0;
    this.soundRequests.clear();
    this.endEdit();
    this.project = readProject(snapshot);
    this.launchBar = 0;
    this.message = '';
    this.refreshAudio();
    this.publish();
  }

  endEdit(): void {
    this.editGroup = null;
  }

  private change(next: Project, remember: boolean | string = true, audio = true): void {
    const key = typeof remember === 'string' ? remember : null;
    if (remember && (!key || this.editGroup !== key)) {
      this.history.push(this.project);
      if (this.history.length > 40) this.history.shift();
    }
    this.editGroup = key;
    this.project = next;
    this.dirty = true;
    this.launchBar = Math.min(this.launchBar, lastBar(next) - 1);
    this.message = '';
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(this.flush, 180);
    if (audio) this.refreshAudio();
    this.publish();
  }

  undoLast(): void {
    const previous = this.history.pop();
    if (!previous) return;
    this.soundRequests.clear();
    const changedTempo = this.project.bpm !== previous.bpm;
    this.change(previous, false);
    if (changedTempo && this.status === 'playing') this.updateTempo(previous.bpm);
  }

  track(id: string): Track | undefined { return this.project.tracks.find((track) => track.id === id); }

  private replace(track: Track, remember: boolean | string = true, audio = true): void {
    if (this.track(track.id)) this.change({ ...this.project, tracks: this.project.tracks.map((t) => t.id === track.id ? track : t) }, remember, audio);
  }

  addTrack(): string | undefined {
    if (this.project.tracks.length >= MAX_TRACKS) return;
    const track = newTrack(this.project.tracks.length);
    this.change({ ...this.project, tracks: [...this.project.tracks, track] });
    return track.id;
  }

  removeTrack(key: string): void {
    if (this.project.tracks.length <= 1) return;
    this.soundRequests.delete(key);
    this.change({ ...this.project, tracks: this.project.tracks.filter((track) => track.id !== key) });
  }

  mix(key: string, values: Partial<Pick<Track, 'volume' | 'mute' | 'name'>>): void {
    const track = this.track(key);
    if (!track || (Object.keys(values) as (keyof typeof values)[]).every((field) => values[field] === track[field])) return;
    this.replace({ ...track, ...values }, values.volume === undefined ? true : `level:${key}`, false);
    const gain = this.runtimes.get(key)?.gain;
    if (gain) this.setGain(gain, this.track(key)!);
  }

  setTempo(bpm: number): number {
    if (!Number.isFinite(bpm)) return this.project.bpm;
    const next = Math.min(BPM.max, Math.max(BPM.min, bpm));
    if (next !== this.project.bpm) this.change({ ...this.project, bpm: next }, true, false);
    if (this.status === 'playing') this.updateTempo(next);
    return next;
  }

  private updateTempo(bpm: number): void {
    if (this.primary.link.linked) this.primary.link.request({ kind: 'tempo', bpm });
    else setting(this.primary, 'global.bpm', bpm);
  }

  setLaunchBar(bar: number): void {
    this.launchBar = Math.max(0, Math.min(bar, lastBar(this.project) - 1));
    this.publish();
  }

  toggle(): void {
    if (this.status === 'idle') void this.play(this.launchBar);
    else this.stop();
  }

  toggleLoop(): void {
    this.change({ ...this.project, loop: !this.project.loop });
  }

  addClip(key: string, bar: number, bars = 1, notes: ClipNote[] = [], name = `Clip ${bar + 1}`): Placement | undefined {
    const track = this.track(key);
    if (!track || !canPlace(track, bar, bars)) {
      this.report('There is not enough room for the clip.');
      return;
    }
    const clip = { id: id(), name, start: bar, bars, notes: notes.map((note) => ({ ...note })) };
    const next = { ...track, clips: [...track.clips, clip] };
    if (!this.fitsNotes(track, next)) return;
    this.replace(next);
    return clip;
  }

  private fitsNotes(before: Track, after: Track): boolean {
    const count = trackNoteCount(after);
    if (count <= CLIP_NOTES || count <= trackNoteCount(before)) return true;
    this.report(`${after.name} can play up to ${CLIP_NOTES} notes. Split the notes across tracks.`);
    return false;
  }

  canAddNotes(key: string, count: number): boolean {
    const track = this.track(key);
    if (!track) return false;
    if (trackNoteCount(track) + count <= CLIP_NOTES) return true;
    this.report(`${track.name} can play up to ${CLIP_NOTES} notes. Split the notes across tracks.`);
    return false;
  }

  editClip(key: string, clip: Placement, remember: boolean | string = true): boolean {
    const track = this.track(key);
    const current = track?.clips.find((c) => c.id === clip.id);
    if (!track || !current) return false;
    if (!canPlace(track, clip.start, clip.bars, clip.id)) {
      this.report('Another clip is in the way.');
      return false;
    }
    if (current.name === clip.name && current.start === clip.start && current.bars === clip.bars &&
      current.notes.length === clip.notes.length && current.notes.every((n, i) => {
        const next = clip.notes[i];
        return n.start === next.start && n.length === next.length && n.key === next.key &&
          n.velocity === next.velocity && n.chance === next.chance && n.bend === next.bend;
      })) return true;
    const next = { ...track, clips: track.clips.map((c) => c.id === clip.id ? clip : c) };
    if (!this.fitsNotes(track, next)) return false;
    this.replace(next, remember);
    return true;
  }

  duplicate(key: string, clip: Placement): Placement | undefined {
    const track = this.track(key);
    const at = track && firstSpace(track, clip.start + clip.bars, clip.bars);
    if (at === undefined) {
      this.report('There is no room after this clip.');
      return;
    }
    return this.addClip(key, at, clip.bars, clip.notes, clip.name);
  }

  move(key: string, clip: Placement, to: string, bar: number): boolean {
    const source = this.track(key);
    const destination = this.track(to);
    if (!source?.clips.some((c) => c.id === clip.id) || !destination || !canPlace(destination, bar, clip.bars, clip.id)) {
      this.report('Choose an empty space long enough for the clip.');
      return false;
    }
    if (source.id === destination.id) return this.editClip(key, { ...clip, start: bar });
    const next = { ...destination, clips: [...destination.clips, { ...clip, start: bar }] };
    if (!this.fitsNotes(destination, next)) return false;
    this.change({ ...this.project, tracks: this.project.tracks.map((track) => {
      if (track.id === key) return { ...track, clips: track.clips.filter((c) => c.id !== clip.id) };
      if (track.id === to) return next;
      return track;
    }) });
    return true;
  }

  removeClip(key: string, clip: string): void {
    const track = this.track(key);
    if (track) this.replace({ ...track, clips: track.clips.filter((c) => c.id !== clip) });
  }

  private assets(): Promise<IdbBackend | MemoryBackend> {
    return this.backend ??= IdbBackend.open('hummingbird-arrangement').catch(() => new MemoryBackend());
  }

  async setSound(key: string, preset?: string): Promise<void> {
    const ticket = ++this.request;
    this.soundRequests.set(key, ticket);
    const library = await this.primary.openLibrary();
    const entry = preset ? library.entry(preset) : undefined;
    if (preset && !entry) throw new Error('That preset is no longer available.');
    const snapshot = entry ? { patch: entry.patch, assets: new Map<string, ArrayBuffer>() } : await this.primary.savePatch();
    if (entry?.factory) {
      this.useSound(key, ticket, { preset: entry.id, name: entry.patch.meta.name });
      return;
    }
    const store = await this.assets();
    if (store instanceof MemoryBackend && hashesOf(snapshot.patch).length) throw new Error('This browser cannot save this sound’s audio assets.');
    for (const hash of hashesOf(snapshot.patch)) {
      const data = snapshot.assets.get(hash) ?? await library.asset(hash);
      if (!data) throw new Error('An audio asset for that sound is missing.');
      await store.put('assets', { hash, data });
    }
    const patch = structuredClone(snapshot.patch);
    patch.arp = [];
    patch.clips = [];
    this.useSound(key, ticket, { preset: entry?.id ?? '', name: nameFor(patch.meta.name, 'Current sound'), patch });
  }

  private useSound(key: string, ticket: number, sound: Instrument): void {
    const track = this.track(key);
    if (!this.disposed && track && this.soundRequests.get(key) === ticket) this.replace({ ...track, sound });
  }

  private setGain(gain: GainNode, track: Track): void {
    gain.gain.setTargetAtTime(track.mute ? 0 : track.volume * 0.8, gain.context.currentTime, 0.008);
  }

  private async audio(): Promise<EngineHost> {
    if (!this.primary.host) await this.primary.start();
    const root = this.primary.host;
    if (!root) throw new Error('Audio could not start.');
    if (root.ctx.state === 'suspended') await root.ctx.resume();
    return root;
  }

  private output(root: EngineHost): WaveShaperNode {
    if (this.ctx !== root.ctx) {
      for (const key of this.runtimes.keys()) this.drop(key);
      this.bus?.disconnect();
      this.ctx = root.ctx;
      this.bus = root.ctx.createWaveShaper();
      this.bus.curve = Float32Array.from({ length: 2049 }, (_, i) => {
        const x = i / 1024 - 1;
        const knee = 0.78;
        return Math.abs(x) < knee ? x : Math.sign(x) * (knee + 0.14 * Math.tanh((Math.abs(x) - knee) / 0.14));
      });
      this.bus.connect(root.ctx.destination);
    }
    return this.bus!;
  }

  private drop(key: string): void {
    const engine = this.runtimes.get(key);
    if (!engine) return;
    this.runtimes.delete(key);
    engine.off();
    engine.gain.disconnect();
    engine.synth.disposeTrack();
    if (this.monitor === engine.synth) this.monitor = null;
  }

  private async engine(key: string, wanted = () => true): Promise<TrackEngine | null> {
    if (this.disposed || !wanted()) return null;
    const root = await this.audio();
    if (this.disposed || !wanted()) return null;
    const track = this.track(key);
    if (!track) throw new Error('The track was removed.');
    const bus = this.output(root);
    const existing = this.runtimes.get(key);
    if (existing?.instrument === track.sound) return existing.ready;
    this.drop(key);
    const gain = root.ctx.createGain();
    gain.gain.value = track.mute ? 0 : track.volume * 0.8;
    gain.connect(bus);
    const synth = new Synth({ ctx: root.ctx, destination: gain });
    const ready = this.loadTrack(synth, track.sound).then(() => {
      engine.loaded = true;
      return engine;
    });
    const offRecovery = synth.onEngineRecovery(() => this.joinClock(engine));
    const offStatus = synth.onStatus((status) => {
      if (status !== 'error' || !engine.loaded || this.runtimes.get(key) !== engine) return;
      this.drop(key);
      if (this.status !== 'idle') this.stop();
      this.report(`${track.name} audio stopped. Play again to restart the track.`);
    });
    const engine: TrackEngine = { synth, gain, instrument: track.sound, ready, loaded: false, anchored: false,
      off: () => { offRecovery(); offStatus(); } };
    this.runtimes.set(key, engine);
    void engine.ready.catch(() => { if (this.runtimes.get(key) === engine) this.drop(key); });
    return engine.ready;
  }

  private async loadTrack(synth: Synth, sound: Instrument): Promise<void> {
    const library = await this.primary.openLibrary();
    const patch = sound.patch ?? library.entry(sound.preset)?.patch;
    if (!patch) throw new Error(`The sound “${sound.name}” is unavailable.`);
    const warnings = await synth.loadPatch(patch, async (hash) =>
      (await (await this.assets()).get<{ data: ArrayBuffer }>('assets', hash))?.data ?? library.asset(hash));
    if (warnings.length) this.report(warnings.join('. '));
    synth.clips.load(0, null);
    await synth.start();
    if (!synth.host) throw new Error('The track was closed before audio started.');
    setting(synth, 'arp.enable', 0);
    setting(synth, 'clip.slot', 1);
    setting(synth, 'clip.quantize', 0);
    setting(synth, 'clip.transpose', 0);
    setting(synth, 'clip.enable', 1);
    setting(synth, 'global.swing', 0);
  }

  async selectMonitor(key: string): Promise<void> {
    if (this.monitorId !== key) {
      this.monitorId = key;
      this.monitor = null;
      this.publish();
    }
    let engine: TrackEngine | null;
    try { engine = await this.engine(key, () => this.monitorId === key); }
    catch (e) {
      if (this.monitorId === key && !this.disposed) throw e;
      return;
    }
    if (engine && this.monitorId === key && this.runtimes.get(key) === engine) {
      this.monitor = engine.synth;
      this.publish();
    }
  }

  clearMonitor(): void {
    this.monitorId = '';
    this.monitor = null;
    if (this.status === 'idle') for (const key of this.runtimes.keys()) this.drop(key);
    this.publish();
  }

  async audition(key: string, note: number, velocity = 0.8): Promise<void> {
    const engine = await this.engine(key, () => this.monitorId === key || this.status === 'playing');
    if (!engine || this.runtimes.get(key) !== engine) return;
    const held = engine.synth.noteOn(note, velocity);
    setTimeout(() => engine.synth.releaseNote(held), 155);
  }

  private install(track: Track, engine: TrackEngine): void {
    engine.synth.clips.load(0, prepareTrack(track, lastBar(this.project)));
    setting(engine.synth, 'clip.loop', Number(this.project.loop));
    this.setGain(engine.gain, track);
  }

  private refreshAudio(): void {
    for (const [key, engine] of this.runtimes) {
      const track = this.track(key);
      if (!track || track.sound !== engine.instrument) this.drop(key);
      else this.setGain(engine.gain, track);
    }
    if (this.monitorId && this.track(this.monitorId) && !this.monitor) void this.selectMonitor(this.monitorId).catch(() => {});
    if (this.status !== 'playing') return;
    for (const track of this.project.tracks) {
      const existing = this.runtimes.get(track.id);
      if (existing?.loaded) {
        try {
          this.install(track, existing);
          if (!existing.anchored && track.clips.some((clip) => clip.notes.length)) this.joinClock(existing);
        } catch (e) { this.stop(); this.report(String((e as Error).message)); }
      } else if (track.clips.some((clip) => clip.notes.length)) {
        void this.engine(track.id, () => this.status === 'playing' && this.track(track.id)?.sound === track.sound).then((engine) => {
          const current = this.track(track.id);
          if (!engine || !current || this.status !== 'playing' || this.runtimes.get(track.id) !== engine) return;
          this.install(current, engine);
          this.joinClock(engine);
        }).catch((e) => {
          if (this.track(track.id)?.sound === track.sound) this.report(String((e as Error).message));
        });
      }
    }
  }

  private clockUpdate(update: ClockUpdate): void {
    const root = this.clock;
    if (!root) return;
    if (update.type === 'anchor' && this.awaitingLinkStart && this.status === 'playing') {
      if (!update.anchor.playing) return;
      this.awaitingLinkStart = false;
    }
    const { frame, bpm } = update.type === 'anchor' ? update.anchor : update;
    this.tempos.push({ frame, bpm });
    this.tempos.sort((a, b) => a.frame - b.frame);
    if (update.type === 'anchor') {
      this.planned = update.anchor;
      if (!update.anchor.playing) this.status = 'stopping';
      for (const engine of this.runtimes.values()) {
        if (!engine.loaded) continue;
        engine.synth.setClockAnchor(update.anchor);
        engine.anchored = update.anchor.playing;
      }
    } else {
      for (const engine of this.runtimes.values()) if (engine.loaded) engine.synth.setParamAt(frame, 'global.bpm', bpm);
    }
    if (Math.abs(bpm - this.project.bpm) > 0.0001) {
      for (let i = 0; i < this.history.length; i++) this.history[i] = { ...this.history[i], bpm };
      this.change({ ...this.project, bpm }, false, false);
    }
    this.publish();
  }

  private joinClock(engine: TrackEngine): void {
    const root = this.clock;
    if (!root || this.status !== 'playing') return;
    const plan = this.planned;
    const frame = root.frameAhead();
    if (plan?.playing && plan.frame >= root.frame && (root.tel[TEL.playing] < 0.5 || plan.restart)) {
      engine.synth.setClockAnchor(plan);
      engine.anchored = true;
      for (const p of this.tempos) if (p.frame > plan.frame) engine.synth.setParamAt(p.frame, 'global.bpm', p.bpm);
      return;
    }
    if (root.tel[TEL.playing] < 0.5) return;
    let beat = root.tel[TEL.beat];
    let bpm = this.renderedBpm;
    let from = root.frame;
    for (const p of this.tempos) {
      if (p.frame < from || p.frame > frame) continue;
      beat += (p.frame - from) * bpm / (60 * root.ctx.sampleRate);
      from = p.frame;
      bpm = p.bpm;
    }
    beat += (frame - from) * bpm / (60 * root.ctx.sampleRate);
    engine.synth.setClockAnchor({ frame, beat, bpm, playing: true, restart: true });
    engine.anchored = true;
    for (const p of this.tempos) if (p.frame > frame) engine.synth.setParamAt(p.frame, 'global.bpm', p.bpm);
  }

  async play(fromBar = this.launchBar): Promise<void> {
    if (this.disposed || this.status !== 'idle') return;
    const launch = ++this.launch;
    const wanted = () => launch === this.launch;
    this.offOwner = this.primary.ownTransport((play) => {
      if (!play) {
        const preparing = !this.clock;
        this.stop();
        if (preparing) this.primary.transport(false);
      } else if (this.status === 'playing') {
        if (this.primary.link.linked) this.primary.link.request({ kind: 'play' });
        else this.localAnchor(true, 0);
      }
    });
    this.status = 'starting';
    this.message = '';
    this.publish();
    try {
      const root = await this.audio();
      while (wanted()) {
        const needed = this.project.tracks.find((track) =>
          track.clips.some((clip) => clip.notes.length) && !this.runtimes.get(track.id)?.loaded);
        if (!needed) break;
        const engine = await this.engine(needed.id, wanted);
        if (!engine) return;
      }
      if (!wanted()) return;
      for (const track of this.project.tracks) {
        const engine = this.runtimes.get(track.id);
        if (engine?.loaded) this.install(track, engine);
      }
      this.clock = root;
      this.underruns = root.underrunEvents;
      this.status = 'playing';
      this.startDeadline = root.frame + root.ctx.sampleRate * 3;
      this.renderedBpm = toPlain(BPM, this.primary.bank.get(BPM.id));
      this.offClock = [
        root.onUpdate(() => this.follow()),
        this.primary.onClock((update) => this.clockUpdate(update)),
        this.primary.onStatus((status) => {
          if (status !== 'error') return;
          this.finish();
          for (const key of this.runtimes.keys()) this.drop(key);
          this.report('Audio stopped. Enable audio and play the arrangement again.');
        }),
        this.primary.onEngineRecovery(() => {
          if (this.status === 'stopping') this.finish();
          else if (this.primary.link.linked) this.primary.link.syncClock();
          else this.localAnchor(true, Math.max(0, root.tel[TEL.beat]));
        }),
      ];
      this.primary.suppressClipPlayback(true);
      if (this.primary.link.linked) {
        this.awaitingLinkStart = true;
        if (!this.primary.link.syncClock()) this.primary.link.request({ kind: 'play' });
      } else {
        this.localAnchor(true, Math.min(fromBar, lastBar(this.project) - 1) * BEATS_PER_BAR);
      }
      this.publish();
    } catch (e) {
      if (!wanted()) return;
      this.stop();
      this.report(String((e as Error).message));
    }
  }

  private follow(): void {
    const root = this.clock;
    if (!root) return;
    while (this.tempos.length && this.tempos[0].frame < root.frame) this.renderedBpm = this.tempos.shift()!.bpm;
    const plan = this.planned;
    if (!plan) {
      if (root.frame > this.startDeadline) {
        this.finish();
        this.report('The shared transport did not respond.');
      }
      return;
    }
    if (root.frame <= plan.frame) return;
    if (!plan.playing && root.tel[TEL.playing] < 0.5) this.finish();
    else if (this.status === 'playing' && !this.project.loop && root.tel[TEL.beat] >= lastBar(this.project) * BEATS_PER_BAR) this.stop();
    else if (this.status === 'stopping' && root.frame > this.startDeadline && plan.playing) {
      this.localAnchor(false, root.tel[TEL.beat]);
    } else if (this.status === 'playing' && root.tel[TEL.playing] >= 0.5) {
      this.sampleAudioLoad(root);
    }
  }

  private sampleAudioLoad(root: EngineHost): void {
    const { frame, ctx } = root;
    if (frame < this.nextLoadFrame || ctx.state !== 'running') return;
    this.nextLoadFrame = frame + ctx.sampleRate / 4;

    // These worklets render on the same context. The primary also mixes the drums.
    let cpu = root.cpuPct;
    for (const { synth } of this.runtimes.values()) cpu += synth.host?.cpuPct ?? 0;
    const holdUntil = frame + ctx.sampleRate * LOAD_WARNING_SECONDS;
    if (cpu >= GUARD_SEVERE) this.highLoadUntil = holdUntil;
    const underruns = root.underrunEvents;
    if (underruns !== null && this.underruns !== null && underruns > this.underruns) this.dropoutUntil = holdUntil;
    this.underruns = underruns;

    const warning = frame < this.dropoutUntil ? 'dropout' : frame < this.highLoadUntil ? 'high' : null;
    const percent = Math.round(cpu);
    if (this.audioLoad?.percent === percent && this.audioLoad.warning === warning) return;
    this.audioLoad = { percent, warning };
    this.publish();
  }

  private localAnchor(playing: boolean, beat: number): void {
    const root = this.clock;
    if (!root) return;
    const plan = this.planned;
    const pending = plan && plan.frame > root.ctx.currentTime * root.ctx.sampleRate;
    const frame = pending ? plan.frame : root.frameAhead();
    this.primary.setClockAnchor({ frame, beat, bpm: this.project.bpm, playing, restart: playing });
  }

  stop(): void {
    this.launch++;
    const root = this.clock;
    if (!root) {
      this.finish();
      return;
    }
    if (this.status === 'stopping') return;
    this.status = 'stopping';
    this.primary.stopRecording();
    if (this.primary.link.linked) {
      this.startDeadline = root.frame + root.ctx.sampleRate * 3;
      this.primary.link.request({ kind: 'stop' });
    } else this.localAnchor(false, root.tel[TEL.beat]);
    this.publish();
  }

  private finish(): void {
    for (const off of this.offClock) off();
    this.offClock = [];
    this.offOwner?.();
    this.offOwner = undefined;
    if (this.clock) this.primary.suppressClipPlayback(false);
    this.clock = null;
    this.audioLoad = null;
    this.nextLoadFrame = this.highLoadUntil = this.dropoutUntil = 0;
    this.underruns = null;
    this.planned = null;
    this.awaitingLinkStart = false;
    this.tempos.length = 0;
    for (const engine of this.runtimes.values()) engine.anchored = false;
    this.status = 'idle';
    if (!this.monitorId) for (const key of this.runtimes.keys()) this.drop(key);
    this.publish();
  }

  beat(): number {
    const root = this.clock;
    if (!root || root.tel[TEL.playing] < 0.5) return -1;
    const beat = Math.max(0, this.primary.beatNow());
    return this.project.loop ? beat % (lastBar(this.project) * BEATS_PER_BAR) : beat;
  }

  dispose(): void {
    this.disposed = true;
    this.soundRequests.clear();
    this.monitorId = '';
    this.stop();
    this.flush();
    for (const key of this.runtimes.keys()) this.drop(key);
    this.bus?.disconnect();
  }
}
