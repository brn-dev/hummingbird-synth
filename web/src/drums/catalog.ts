export const STEPS_PER_BAR = 16;
export const DRUM_ROWS = [
  { name: 'Kick', short: 'Kick', gain: 0.43 },
  { name: 'Snare', short: 'Snare', gain: 0.34 },
  { name: 'Clap', short: 'Clap', gain: 0.27 },
  { name: 'Closed hat', short: 'Closed', gain: 0.16 },
  { name: 'Open hat', short: 'Open', gain: 0.15 },
  { name: 'Percussion', short: 'Perc', gain: 0.24 },
] as const;

export type DrumBars = 1 | 2 | 4;
export type DrumPattern = number[][];
type KitSounds = readonly [string, string, string, string, string, string];

export interface DrumKit {
  id: string;
  name: string;
  sounds: KitSounds;
  bpm: number;
  hits: readonly (readonly number[])[];
}

export const KITS: readonly DrumKit[] = [
  {
    id: 'dubstep', name: 'Dubstep', bpm: 140,
    sounds: ['dist-kick', 'dist-snare', 'dist-clap', 'dist-closed', 'dist-open', 'dist-tom'],
    hits: [[0, 6, 14, 16, 23, 28], [8, 24], [24], [2, 4, 6, 10, 12, 14, 17, 20, 22, 26, 29, 30, 31], [4, 20], [15, 30]],
  },
  {
    id: 'dnb', name: 'Drum & bass', bpm: 174,
    sounds: ['dnb-kick', 'dnb-snare', 'dnb-clap', 'dnb-closed', 'dnb-open', 'dnb-tom'],
    hits: [[0, 10, 16, 19, 26], [4, 12, 20, 28], [12, 28], [2, 6, 8, 11, 14, 18, 22, 24, 27, 30, 31], [6, 14, 22, 30], [15, 31]],
  },
  {
    id: 'synthwave', name: 'Synthwave', bpm: 108,
    sounds: ['retro-kick', 'retro-snare', 'retro-clap', 'retro-closed', 'retro-open', 'retro-tom'],
    hits: [[0, 4, 8, 12, 16, 20, 24, 27, 28], [4, 12, 20, 28], [12, 28], [2, 6, 10, 14, 18, 22, 26, 30], [6, 14, 22], [15, 29, 31]],
  },
  {
    id: 'future', name: 'Future bass', bpm: 150,
    sounds: ['future-kick', 'future-snare', 'future-clap', 'future-closed', 'future-open', 'future-tom'],
    hits: [[0, 7, 12, 16, 22, 27], [8, 24], [8, 24, 30], [2, 4, 6, 10, 13, 14, 18, 20, 22, 26, 29, 30, 31], [12, 28], [15, 31]],
  },
  {
    id: 'preview', name: 'Original preview', bpm: 140,
    sounds: ['preview-kick', 'preview-snare', 'future-clap', 'preview-closed', 'retro-open', 'retro-tom'],
    hits: [[0, 6, 14, 16, 23, 28], [8, 24], [], [0, 2, 4, 6, 10, 12, 14, 16, 18, 20, 22, 26, 30, 31], [], []],
  },
  {
    id: 'boom-bap', name: 'Boom bap', bpm: 90,
    sounds: ['bap-kick', 'bap-snare', 'dnb-clap', 'bap-closed', 'future-open', 'dnb-tom'],
    hits: [[0, 3, 7, 10, 16, 18, 22, 26, 31], [4, 12, 20, 28], [], [2, 6, 10, 14, 18, 22, 26, 30], [], []],
  },
];

const kitSoundNames: readonly KitSounds[] = [
  ['Distorted', 'Distorted', 'Distorted', 'Distorted', 'Distorted', 'Distorted low tom'],
  ['DnB punch', 'DnB snap', 'DnB clap', 'DnB closed', 'DnB open', 'DnB FM percussion'],
  ['Retro punch', 'Gated retro', 'Retro clap', 'Retro closed', 'Retro open', 'Retro low tom'],
  ['Electronic punch', 'Electronic snare', 'Electronic clap', 'Tight electronic', 'Open electronic', 'Electronic tom'],
  ['Preview hard', 'Preview crack', '', 'Preview tight', '', ''],
  ['Boom bap', 'Lo-fi', '', 'Dark closed', '', ''],
];

export const drumSoundOptions = DRUM_ROWS.map((_, row) => {
  const options = new Map<string, string>();
  KITS.forEach((kit, i) => {
    if (kitSoundNames[i][row]) options.set(kit.sounds[row], kitSoundNames[i][row]);
  });
  if (row === 0) {
    options.set('x0x-kick', 'Processed X0X');
    options.set('future-hard-kick', 'Hard electronic');
  }
  if (row === 1) options.set('preview-fat-snare', 'Preview fat');
  return [...options].map(([id, name]) => ({ id, name }));
});

export const MAX_STEPS = 4 * STEPS_PER_BAR;

export function emptyPattern(): DrumPattern {
  return DRUM_ROWS.map(() => Array<number>(MAX_STEPS).fill(0));
}

export function kitPattern(kit: DrumKit): DrumPattern {
  const pattern = emptyPattern();
  for (const [row, hits] of kit.hits.entries()) {
    for (const step of hits) pattern[row][step] = row === 0 || row === 1 ? 1 : step % 4 === 0 ? 0.82 : 0.62;
  }
  return pattern;
}
