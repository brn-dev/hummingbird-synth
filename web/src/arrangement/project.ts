import { migrate, type Patch } from '../state/patch';
import { CLIP_NOTES, emptyClip, type Clip, type ClipNote } from '../state/seq';

export const MAX_TRACKS = 4;
export const MAX_BARS = 32;
export const MAX_CLIP_BARS = 8;
export const BEATS_PER_BAR = 4;

export interface Placement {
  id: string;
  name: string;
  start: number;
  bars: number;
  notes: ClipNote[];
}

export interface Instrument {
  preset: string;
  name: string;
  patch?: Patch;
}

export interface Track {
  id: string;
  name: string;
  volume: number;
  mute: boolean;
  sound: Instrument;
  clips: Placement[];
}

export interface Project {
  version: 1;
  bpm: number;
  loop: boolean;
  tracks: Track[];
}

export const PROJECT_STORAGE_KEY = 'hummingbird.arrangement';
const record = (value: unknown) => value && typeof value === 'object' ? value as Record<string, unknown> : {};
const clamp = (n: unknown, min: number, max: number, fallback: number) =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
const whole = (n: unknown, min: number, max: number, fallback: number) => Math.round(clamp(n, min, max, fallback));
export const nameFor = (value: unknown, fallback: string) => typeof value === 'string' ? value.trim().slice(0, 40) || fallback : fallback;
export const id = () => crypto.randomUUID();

export function newTrack(index: number, key: string = id()): Track {
  const sound = index === 1 ? 'Reese' : 'Init';
  return { id: key, name: `Synth ${index + 1}`, volume: 0.72, mute: false,
    sound: { preset: `factory:${sound}`, name: sound }, clips: [] };
}

export function newProject(): Project {
  return { version: 1, bpm: 120, loop: true, tracks: [newTrack(0, 'synth-1'), newTrack(1, 'synth-2')] };
}

export function canPlace(track: Track, start: number, bars: number, except?: string): boolean {
  return Number.isInteger(start) && Number.isInteger(bars) && start >= 0 && bars >= 1 &&
    bars <= MAX_CLIP_BARS && start + bars <= MAX_BARS &&
    track.clips.every((clip) => clip.id === except || clip.start + clip.bars <= start || clip.start >= start + bars);
}

export function firstSpace(track: Track, from: number, bars: number): number | undefined {
  for (let at = from; at <= MAX_BARS - bars; at++) if (canPlace(track, at, bars)) return at;
  return undefined;
}

export const lastBar = (project: Project) => Math.max(1, ...project.tracks.flatMap((t) => t.clips.map((c) => c.start + c.bars)));

export function notesIn(placement: Placement): ClipNote[] {
  const duration = placement.bars * BEATS_PER_BAR;
  return placement.notes.filter((note) => note.start < duration).map((note) => ({
    ...note, length: Math.min(note.length, duration - note.start),
  }));
}

export function trackNoteCount(track: Track): number {
  let count = 0;
  for (const clip of track.clips) {
    const duration = clip.bars * BEATS_PER_BAR;
    for (const note of clip.notes) if (note.start < duration) count++;
  }
  return count;
}

export function prepareTrack(track: Track, bars: number): Clip {
  const notes = track.clips.flatMap((clip) => notesIn(clip).map((note) => ({
    ...note, start: note.start + clip.start * BEATS_PER_BAR,
  })));
  if (notes.length > CLIP_NOTES) throw new Error(`${track.name} has more than ${CLIP_NOTES} notes. Split it across tracks.`);
  return { ...emptyClip(), notes, length: bars * BEATS_PER_BAR };
}

function readNotes(raw: unknown): ClipNote[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((value) => {
    const n = record(value);
    if (typeof n.start !== 'number' || typeof n.length !== 'number' || !Number.isFinite(n.start) ||
      !Number.isFinite(n.length) || n.start < 0 || n.start >= MAX_CLIP_BARS * BEATS_PER_BAR || n.length <= 0) return [];
    return [{ start: n.start, length: Math.min(n.length, MAX_CLIP_BARS * BEATS_PER_BAR),
      key: whole(n.key, 0, 127, 60), velocity: clamp(n.velocity, 0, 1, 0.8),
      chance: clamp(n.chance, 0, 1, 1), bend: clamp(n.bend, -24, 24, 0) }];
  });
}

export function decodeProject(raw: unknown): Project {
  const data = record(raw);
  if (data.version !== 1 || !Array.isArray(data.tracks)) return newProject();
  const project: Project = { version: 1, bpm: clamp(data.bpm, 20, 300, 120), loop: data.loop !== false, tracks: [] };
  const trackIds = new Set<string>();
  const clipIds = new Set<string>();
  for (const value of data.tracks.slice(0, MAX_TRACKS)) {
    const t = record(value);
    const key = nameFor(t.id, `synth-${project.tracks.length + 1}`);
    if (trackIds.has(key)) continue;
    trackIds.add(key);
    const track = newTrack(project.tracks.length, key);
    track.name = nameFor(t.name, track.name);
    track.volume = clamp(t.volume, 0, 1, track.volume);
    track.mute = t.mute === true;
    const s = record(t.sound);
    let patch: Patch | undefined;
    try { if (s.patch) patch = migrate(s.patch); } catch { /* use the named preset if the snapshot is unreadable */ }
    if (typeof s.preset === 'string') track.sound = { preset: s.preset, name: nameFor(s.name, 'Init'), patch };
    for (const raw of Array.isArray(t.clips) ? t.clips.slice(0, MAX_BARS) : []) {
      const c = record(raw);
      const key = nameFor(c.id, '');
      const start = whole(c.start, 0, MAX_BARS - 1, 0);
      const bars = whole(c.bars, 1, MAX_CLIP_BARS, 1);
      if (!key || clipIds.has(key) || !canPlace(track, start, bars)) continue;
      clipIds.add(key);
      track.clips.push({ id: key, name: nameFor(c.name, 'Clip'), start, bars, notes: readNotes(c.notes) });
    }
    project.tracks.push(track);
  }
  if (project.tracks.length === 0) project.tracks.push(newTrack(0, 'synth-1'));
  return project;
}

export function readProject(snapshot: string | null): Project {
  try { return decodeProject(JSON.parse(snapshot ?? 'null')); } catch { return newProject(); }
}

export function projectSnapshot(): string | null {
  return localStorage.getItem(PROJECT_STORAGE_KEY);
}

export function writeProject(project: Project): string {
  const snapshot = JSON.stringify(project);
  localStorage.setItem(PROJECT_STORAGE_KEY, snapshot);
  return snapshot;
}
