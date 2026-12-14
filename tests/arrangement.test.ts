import { describe, expect, it } from 'vitest';
import { canPlace, decodeProject, firstSpace, lastBar, newProject, prepareTrack, trackNoteCount, type Placement } from '../web/src/arrangement/project';
import { CLIP_NOTES } from '../web/src/state/seq';

const clip = (id: string, start: number, bars = 1): Placement => ({
  id, name: id, start, bars, notes: [
    { start: 0.5, length: 1, key: 48, velocity: 0.8, chance: 1, bend: 0 },
    { start: 3.75, length: 2, key: 55, velocity: 0.8, chance: 1, bend: 0 },
  ],
});

describe('timeline clips', () => {
  it('offsets notes by clip position, clips tails and leaves gaps in the song', () => {
    const project = newProject();
    const [bass, lead] = project.tracks;
    bass.clips = [clip('a', 1), clip('b', 4)];
    lead.clips = [clip('c', 5)];
    expect(lastBar(project)).toBe(6);
    const prepared = prepareTrack(bass, lastBar(project));
    expect(prepared.length).toBe(24);
    expect(prepared.notes.map(({ start, length }) => [start, length])).toEqual([[4.5, 1], [7.75, 0.25], [16.5, 1], [19.75, 0.25]]);
    expect(prepareTrack(lead, lastBar(project)).notes[0].start).toBe(20.5);
  });

  it('blocks overlaps on the same track and finds space for a duplicate', () => {
    const [track, other] = newProject().tracks;
    track.clips = [clip('a', 0, 2), clip('b', 3)];
    expect(canPlace(track, 1, 2)).toBe(false);
    expect(canPlace(other, 1, 2)).toBe(true);
    expect(canPlace(track, 0, 3, 'a')).toBe(true);
    expect(firstSpace(track, 2, 2)).toBe(4);
    expect(canPlace(track, 31, 2)).toBe(false);
  });

  it('preserves independent track sounds and filters invalid saved placements', () => {
    const project = newProject();
    project.tracks[0].clips = [clip('a', 0), clip('bad overlap', 0), clip('b', 2)];
    project.tracks[1].clips = [clip('c', 0)];
    const saved = decodeProject(JSON.parse(JSON.stringify(project)));
    expect(saved.tracks[0].sound.preset).not.toBe(saved.tracks[1].sound.preset);
    expect(saved.tracks[0].clips.map((c) => c.id)).toEqual(['a', 'b']);
    expect(saved.tracks[1].clips[0].notes).toEqual(project.tracks[1].clips[0].notes);
  });

  it('preserves oversized legacy note data so it can be edited back into the playback budget', () => {
    const project = newProject();
    const legacy = clip('legacy', 0);
    legacy.notes = Array.from({ length: CLIP_NOTES + 1 }, () => ({ ...legacy.notes[0] }));
    project.tracks[0].clips = [legacy];
    const [restored] = decodeProject(project).tracks;
    expect(trackNoteCount(restored)).toBe(CLIP_NOTES + 1);
    expect(() => prepareTrack(restored, 1)).toThrow(/more than/);
    restored.clips[0].notes.pop();
    expect(prepareTrack(restored, 1).notes).toHaveLength(CLIP_NOTES);
  });
});
