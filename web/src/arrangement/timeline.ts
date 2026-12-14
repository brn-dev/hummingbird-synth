import { EngineHost } from '../audio/host';
import { PARAMS, PARAM_ID, type ParamKey } from '../gen/params';
import { TEL } from '../gen/protocol';
import { hashesOf, IdbBackend, MemoryBackend } from '../state/library';
import { toNorm, toPlain } from '../state/param-math';
import type { ClipNote } from '../state/seq';
import { Synth } from '../synth';
import { BEATS_PER_BAR, MAX_TRACKS, canPlace, firstSpace, id, lastBar, nameFor, newTrack, prepareTrack,
  readProject, writeProject, type Instrument, type Placement, type Project, type Track } from './project';

const BPM = PARAMS[PARAM_ID['global.bpm']];
const setting = (synth: Synth, key: ParamKey, value: number) => synth.setParam(key, toNorm(PARAMS[PARAM_ID[key]], value));

interface TrackEngine {
  synth: Synth;
  gain: GainNode;
  instrument: Instrument;
  ready: Promise<TrackEngine>;
}

interface View {
  project: Project;
  status: 'idle' | 'starting' | 'playing';
  canUndo: boolean;
  message: string;
  monitor: Synth | null;
}

/** Project tracks use their own engine nodes, stepping against the primary synth's audio clock. */
export class Timeline {
  project = readProject();
  private undo: Project | null = null;
  private status: View['status'] = 'idle';
  private message = '';
  private monitor: Synth | null = null;
  private monitorId = '';
  private ctx: AudioContext | null = null;
  private bus: WaveShaperNode | null = null;
  private clock: EngineHost | null = null;
  private readonly runtimes = new Map<string, TrackEngine>();
  private readonly listeners = new Set<(value: View) => void>();
  private readonly soundRequests = new Map<string, number>();
  private request = 0;
  private launch = 0;
  private startFrame = 0;
  private waitingForClock = false;
  private offClock?: () => void;
  private saveTimer?: ReturnType<typeof setTimeout>;
  private backend?: Promise<IdbBackend | MemoryBackend>;

  constructor(readonly primary: Synth) {}

  subscribe(fn: (value: View) => void): () => void {
    this.listeners.add(fn);
    fn(this.view());
    return () => this.listeners.delete(fn);
  }

  private view(): View {
    return { project: this.project, status: this.status, canUndo: this.undo !== null, message: this.message, monitor: this.monitor };
  }

  private publish(): void {
    const snapshot = this.view();
    for (const fn of this.listeners) fn(snapshot);
  }

  report(message: string): void {
    this.message = message;
    this.publish();
  }

  flush = (): void => {
    if (this.saveTimer === undefined) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    if (!writeProject(this.project)) this.report('This browser could not save the arrangement.');
  };

  private change(next: Project, remember = true, audio = true): void {
    if (remember) this.undo = this.project;
    this.project = next;
    this.message = '';
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(this.flush, 180);
    if (audio) this.refreshAudio();
    this.publish();
  }

  undoLast(): void {
    if (!this.undo) return;
    const previous = this.undo;
    this.undo = null;
    this.change(previous, false);
  }

  track(id: string): Track | undefined { return this.project.tracks.find((track) => track.id === id); }

  private replace(track: Track, remember = true, audio = true): void {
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
    this.change({ ...this.project, tracks: this.project.tracks.filter((track) => track.id !== key) });
  }

  mix(key: string, values: Partial<Pick<Track, 'volume' | 'mute' | 'name'>>): void {
    const track = this.track(key);
    if (!track) return;
    this.replace({ ...track, ...values }, values.volume === undefined, false);
    const gain = this.runtimes.get(key)?.gain;
    if (gain) this.setGain(gain, this.track(key)!);
  }

  setTempo(bpm: number): void {
    if (!Number.isFinite(bpm)) return;
    const next = Math.min(BPM.max, Math.max(BPM.min, Math.round(bpm)));
    if (next !== this.project.bpm) this.change({ ...this.project, bpm: next }, false, false);
    if (this.status === 'playing') this.tempoToEngines(next);
  }

  toggleLoop(): void {
    this.change({ ...this.project, loop: !this.project.loop });
  }

  addClip(key: string, bar: number, bars = 1, notes: ClipNote[] = []): Placement | undefined {
    const track = this.track(key);
    if (!track || !canPlace(track, bar, bars)) return;
    const clip = { id: id(), name: `Clip ${bar + 1}`, start: bar, bars, notes: notes.map((note) => ({ ...note })) };
    this.replace({ ...track, clips: [...track.clips, clip] });
    return clip;
  }

  editClip(key: string, clip: Placement, remember = true): boolean {
    const track = this.track(key);
    if (!track || !canPlace(track, clip.start, clip.bars, clip.id)) return false;
    this.replace({ ...track, clips: track.clips.map((c) => c.id === clip.id ? clip : c) }, remember);
    return true;
  }

  duplicate(key: string, clip: Placement): Placement | undefined {
    const track = this.track(key);
    const at = track && firstSpace(track, clip.start + clip.bars, clip.bars);
    if (at === undefined) return;
    return this.addClip(key, at, clip.bars, clip.notes);
  }

  move(key: string, clip: Placement, to: string, bar: number): boolean {
    const source = this.track(key);
    const destination = this.track(to);
    if (!source || !destination || !canPlace(destination, bar, clip.bars, clip.id)) return false;
    if (source.id === destination.id) return this.editClip(key, { ...clip, start: bar });
    this.change({ ...this.project, tracks: this.project.tracks.map((track) => {
      if (track.id === key) return { ...track, clips: track.clips.filter((c) => c.id !== clip.id) };
      if (track.id === to) return { ...track, clips: [...track.clips, { ...clip, start: bar }] };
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
    this.useSound(key, ticket, { preset: entry?.id ?? '', name: nameFor(snapshot.patch.meta.name, 'Current sound'), patch: structuredClone(snapshot.patch) });
  }

  private useSound(key: string, ticket: number, sound: Instrument): void {
    const track = this.track(key);
    if (track && this.soundRequests.get(key) === ticket) this.replace({ ...track, sound });
  }

  private setGain(gain: GainNode, track: Track): void {
    gain.gain.setTargetAtTime(track.mute ? 0 : track.volume * 0.8, gain.context.currentTime, 0.008);
  }

  private async audio(): Promise<EngineHost> {
    if (!this.primary.host) await this.primary.start();
    const root = this.primary.host;
    if (!root) throw new Error('Audio could not start.');
    if (root.ctx.state === 'suspended') await root.ctx.resume();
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
    return root;
  }

  private drop(key: string): void {
    const engine = this.runtimes.get(key);
    if (!engine) return;
    this.runtimes.delete(key);
    engine.gain.disconnect();
    engine.synth.disposeTrack();
    if (this.monitor === engine.synth) this.monitor = null;
  }

  private async engine(key: string): Promise<TrackEngine> {
    const root = await this.audio();
    const track = this.track(key);
    if (!track) throw new Error('The track was removed.');
    const existing = this.runtimes.get(key);
    if (existing?.instrument === track.sound) return existing.ready;
    this.drop(key);
    const gain = root.ctx.createGain();
    gain.gain.value = track.mute ? 0 : track.volume * 0.8;
    gain.connect(this.bus!);
    const synth = new Synth({ ctx: root.ctx, destination: gain });
    const engine: TrackEngine = { synth, gain, instrument: track.sound, ready: this.loadTrack(synth, track.sound).then(() => engine) };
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
  }

  async selectMonitor(key: string): Promise<void> {
    if (this.monitorId !== key) {
      this.monitorId = key;
      this.monitor = null;
      this.publish();
    }
    const engine = await this.engine(key);
    if (this.monitorId === key && this.runtimes.get(key) === engine) {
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
    const engine = await this.engine(key);
    if (this.runtimes.get(key) !== engine) return;
    const held = engine.synth.noteOn(note, velocity);
    setTimeout(() => engine.synth.releaseNote(held), 155);
  }

  private install(track: Track, engine: TrackEngine): void {
    engine.synth.clips.load(0, prepareTrack(track, lastBar(this.project)));
    setting(engine.synth, 'global.bpm', this.project.bpm);
    setting(engine.synth, 'clip.loop', Number(this.project.loop));
    this.setGain(engine.gain, track);
  }

  private tempoToEngines(bpm: number): void {
    setting(this.primary, 'global.bpm', bpm);
    for (const engine of this.runtimes.values()) setting(engine.synth, 'global.bpm', bpm);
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
      if (existing?.synth.host) {
        try { this.install(track, existing); } catch (e) { this.stop(); this.report(String((e as Error).message)); }
      } else if (track.clips.some((clip) => clip.notes.length)) {
        void this.engine(track.id).then((engine) => {
          const current = this.track(track.id);
          if (!current || this.status !== 'playing' || this.runtimes.get(track.id) !== engine) return;
          this.install(current, engine);
          this.joinClock(engine);
        }).catch((e) => {
          if (this.track(track.id)?.sound === track.sound) this.report(String((e as Error).message));
        });
      }
    }
  }

  private frameAhead(root: EngineHost): number {
    return Math.ceil((root.ctx.currentTime + 0.045) * root.ctx.sampleRate / 128) * 128;
  }

  private joinClock(engine: TrackEngine): void {
    const root = this.clock;
    if (!root || root.tel[TEL.playing] < 0.5) return;
    const frame = this.frameAhead(root);
    const beat = root.tel[TEL.beat] + (frame - root.frame) / root.ctx.sampleRate * this.project.bpm / 60;
    engine.synth.host?.send((w) => w.setTimeline(frame, beat, 1, 1));
  }

  async play(fromBar = 0): Promise<void> {
    if (this.status !== 'idle') return;
    const launch = ++this.launch;
    this.status = 'starting';
    this.message = '';
    this.publish();
    try {
      const root = await this.audio();
      for (const track of this.project.tracks) {
        if (!track.clips.some((clip) => clip.notes.length)) continue;
        const engine = await this.engine(track.id);
        if (launch !== this.launch) return;
        const current = this.track(track.id);
        if (current && current.sound === engine.instrument) this.install(current, engine);
      }
      if (launch !== this.launch) return;
      this.clock = root;
      this.status = 'playing';
      this.waitingForClock = true;
      this.primary.suppressClipPlayback(true);
      this.tempoToEngines(this.project.bpm);
      if (this.primary.link.linked) {
        this.startFrame = root.frame;
        this.primary.transport(true);
      } else {
        const frame = this.startFrame = this.frameAhead(root);
        const beat = Math.min(fromBar, lastBar(this.project) - 1) * BEATS_PER_BAR;
        this.primary.transport(false);
        root.send((w) => w.setTimeline(frame, beat, 1, 1));
        for (const [key, engine] of this.runtimes) {
          const track = this.track(key);
          if (!track || !engine.synth.host) continue;
          this.install(track, engine);
          engine.synth.host.send((w) => w.setTimeline(frame, beat, 1, 1));
        }
      }
      this.offClock = root.onUpdate(() => this.follow());
      this.publish();
    } catch (e) {
      if (launch !== this.launch) return;
      this.stop();
      this.report(String((e as Error).message));
    }
  }

  private follow(): void {
    const root = this.clock;
    if (!root || root.frame <= this.startFrame) return;
    if (root.tel[TEL.playing] < 0.5) {
      if (!this.waitingForClock || root.frame > this.startFrame + root.ctx.sampleRate * 2) this.stop(false);
      return;
    }
    if (this.waitingForClock) {
      this.waitingForClock = false;
      if (this.primary.link.linked) for (const engine of this.runtimes.values()) this.joinClock(engine);
    }
    const bpm = Math.round(toPlain(BPM, this.primary.bank.get(BPM.id)));
    if (bpm !== this.project.bpm) {
      this.change({ ...this.project, bpm }, false, false);
      for (const engine of this.runtimes.values()) setting(engine.synth, 'global.bpm', bpm);
    }
    if (!this.project.loop && root.tel[TEL.beat] >= lastBar(this.project) * BEATS_PER_BAR) this.stop();
  }

  stop(primary = true): void {
    this.launch++;
    this.offClock?.();
    this.offClock = undefined;
    const root = this.clock;
    if (root) {
      const pending = this.waitingForClock && this.startFrame > root.frame && !this.primary.link.linked;
      if (primary) this.primary.transport(false);
      this.primary.suppressClipPlayback(false);
      if (pending) root.send((w) => w.setTimeline(this.startFrame, 0, 1, 0));
      for (const engine of this.runtimes.values()) {
        engine.synth.transport(false);
        if (pending) engine.synth.host?.send((w) => w.setTimeline(this.startFrame, 0, 1, 0));
      }
    }
    this.clock = null;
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
    this.stop();
    this.flush();
    for (const key of this.runtimes.keys()) this.drop(key);
    this.bus?.disconnect();
  }
}
