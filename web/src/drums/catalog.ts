export const STEPS_PER_BAR = 16;
export const DRUM_PITCH_LIMIT = 12;

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const drumNoteName = (note: number) => NOTE_NAMES[note % 12] + (Math.floor(note / 12) - 1);

// The settled body of a synthesized hit, or an identifiable low peak in a recording.
// Most snare and percussion samples have no useful single note.
export const drumSoundNotes: Readonly<Record<string, number | undefined>> = {
  'bap-kick': 35, 'dist-kick': 32, 'future-kick': 33, 'impact-kick': 32,
  'preview-kick': 33, 'retro-kick': 33, 'sub-punch-kick': 36, 'tape-kick': 30,
  'synth-808-f1-kick': 29, 'synth-bloom-kick': 31, 'synth-break-kick': 38,
  'synth-clipped-kick': 32, 'synth-club-kick': 34, 'synth-crate-kick': 33,
  'synth-cut-kick': 34, 'synth-impact-kick': 33, 'synth-neon-kick': 35,
  'synth-outrun-kick': 35, 'synth-padded-kick': 33, 'synth-retro-deep-kick': 32,
  'synth-retro-gated-kick': 36, 'synth-retro-warm-kick': 35,
  'synth-aftershock-snare': 53, 'synth-brostep-snare': 55, 'synth-crate-snare': 53,
  'synth-impact-snare': 54, 'synth-neon-snare': 52, 'synth-retro-chamber-snare': 52,
  'synth-retro-plate-snare': 54,
  'synth-floor-tom': 41, 'synth-retro-sweep-tom': 49, 'synth-shell-tom': 47,
};

function labeledSounds(sounds: Record<string, string>): [string, string][] {
  return Object.entries(sounds).map(([id, name]) => {
    const note = drumSoundNotes[id];
    return [id, note === undefined ? name : `${name} (${drumNoteName(note)})`];
  });
}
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
  previousSounds?: KitSounds;
  synthesizedSounds?: KitSounds;
  bpm: number;
  hits: readonly (readonly number[])[];
}

export const KITS: readonly DrumKit[] = [
  {
    id: 'dubstep', name: 'Dubstep', bpm: 140,
    sounds: ['impact-kick', 'impact-snare', 'stacked-clap', 'studio-closed', 'studio-half-open', 'dist-tom'],
    synthesizedSounds: ['synth-impact-kick', 'synth-brostep-snare', 'synth-wide-clap', 'synth-closed-hat', 'synth-open-hat', 'synth-shell-tom'],
    previousSounds: ['dist-kick', 'dist-snare', 'dist-clap', 'dist-closed', 'dist-open', 'dist-tom'],
    hits: [[0, 6, 14, 16, 23, 28], [8, 24], [24], [2, 4, 6, 10, 12, 14, 17, 20, 22, 26, 29, 30, 31], [4, 20], [15, 30]],
  },
  {
    id: 'dnb', name: 'Drum & bass', bpm: 174,
    sounds: ['break-kick', 'break-rimshot', 'dnb-clap', 'studio-closed', 'studio-half-open', 'dnb-tom'],
    synthesizedSounds: ['synth-break-kick', 'synth-break-snare', 'synth-wide-clap', 'synth-closed-hat', 'synth-open-hat', 'synth-shell-tom'],
    previousSounds: ['dnb-kick', 'dnb-snare', 'dnb-clap', 'dnb-closed', 'dnb-open', 'dnb-tom'],
    hits: [[0, 10, 16, 19, 26], [4, 12, 20, 28], [12, 28], [2, 6, 8, 11, 14, 18, 22, 24, 27, 30, 31], [6, 14, 22, 30], [15, 31]],
  },
  {
    id: 'synthwave', name: 'Synthwave', bpm: 108,
    sounds: ['tape-kick', 'gated-maple', 'retro-clap', 'retro-closed', 'retro-open', 'retro-tom'],
    synthesizedSounds: ['synth-retro-warm-kick', 'synth-retro-room-snare', 'synth-retro-gated-clap', 'synth-dry-hat', 'synth-open-hat', 'synth-retro-sweep-tom'],
    previousSounds: ['retro-kick', 'retro-snare', 'retro-clap', 'retro-closed', 'retro-open', 'retro-tom'],
    hits: [[0, 4, 8, 12, 16, 20, 24, 27, 28], [4, 12, 20, 28], [12, 28], [2, 6, 10, 14, 18, 22, 26, 30], [6, 14, 22], [15, 29, 31]],
  },
  {
    id: 'future', name: 'Future bass', bpm: 150,
    sounds: ['sub-punch-kick', 'clap-snare', 'stacked-clap', 'future-closed', 'future-open', 'future-tom'],
    synthesizedSounds: ['synth-bloom-kick', 'synth-flare-snare', 'synth-wide-clap', 'synth-closed-hat', 'synth-open-hat', 'synth-shell-tom'],
    previousSounds: ['future-kick', 'future-snare', 'future-clap', 'future-closed', 'future-open', 'future-tom'],
    hits: [[0, 7, 12, 16, 22, 27], [8, 24], [8, 24, 30], [2, 4, 6, 10, 13, 14, 18, 20, 22, 26, 29, 30, 31], [12, 28], [15, 31]],
  },
  {
    id: 'preview', name: 'Original preview', bpm: 140,
    sounds: ['preview-kick', 'preview-snare', 'future-clap', 'preview-closed', 'retro-open', 'retro-tom'],
    hits: [[0, 6, 14, 16, 23, 28], [8, 24], [], [0, 2, 4, 6, 10, 12, 14, 16, 18, 20, 22, 26, 30, 31], [], []],
  },
  {
    id: 'boom-bap', name: 'Boom bap', bpm: 90,
    sounds: ['dusty-kick', 'muted-maple', 'dnb-clap', 'bap-closed', 'studio-half-open', 'dnb-tom'],
    synthesizedSounds: ['synth-crate-kick', 'synth-crate-snare', 'synth-room-clap', 'synth-dry-hat', 'synth-open-hat', 'synth-shell-tom'],
    previousSounds: ['bap-kick', 'bap-snare', 'dnb-clap', 'bap-closed', 'future-open', 'dnb-tom'],
    hits: [[0, 3, 7, 10, 16, 18, 22, 26, 31], [4, 12, 20, 28], [], [2, 6, 10, 14, 18, 22, 26, 30], [], []],
  },
];

const laneSounds: readonly Record<string, string>[] = [
  {
    'impact-kick': 'Dubstep impact', 'break-kick': 'Tight breakbeat', 'tape-kick': 'Tape punch',
    'sub-punch-kick': 'Deep punch', 'dusty-kick': 'Dusty acoustic', 'dist-kick': 'Distorted',
    'dnb-kick': 'DnB punch', 'retro-kick': 'Retro punch', 'future-kick': 'Electronic punch',
    'preview-kick': 'Preview hard', 'bap-kick': 'Boom bap', 'x0x-kick': 'Processed X0X',
    'future-hard-kick': 'Hard electronic',
  },
  {
    'impact-snare': 'Layered Sapele', 'break-rimshot': 'Birch rimshot', 'gated-maple': 'Gated maple',
    'clap-snare': 'Steel and clap', 'muted-maple': 'Muted maple', 'dist-snare': 'Distorted',
    'dnb-snare': 'DnB snap', 'retro-snare': 'Gated retro', 'future-snare': 'Electronic snare',
    'preview-snare': 'Preview crack', 'bap-snare': 'Lo-fi', 'preview-fat-snare': 'Preview fat',
  },
  {
    'stacked-clap': 'Stacked handclap', 'dist-clap': 'Distorted', 'dnb-clap': 'DnB clap',
    'retro-clap': 'Retro clap', 'future-clap': 'Electronic clap',
  },
  {
    'studio-closed': 'Studio closed', 'dist-closed': 'Distorted', 'dnb-closed': 'DnB closed',
    'retro-closed': 'Retro closed', 'future-closed': 'Tight electronic',
    'preview-closed': 'Preview tight', 'bap-closed': 'Dark closed',
  },
  {
    'studio-half-open': 'Studio half-open', 'dist-open': 'Distorted', 'dnb-open': 'DnB open',
    'retro-open': 'Retro open', 'future-open': 'Open electronic',
  },
  {
    'dist-tom': 'Distorted low tom', 'dnb-tom': 'DnB FM percussion', 'retro-tom': 'Retro low tom',
    'future-tom': 'Electronic tom',
  },
];

const synthesizedLaneSounds: readonly Record<string, string>[] = [
  {
    'synth-impact-kick': 'Dubstep impact', 'synth-cut-kick': 'Dubstep hard attack',
    'synth-break-kick': 'Short breakbeat',
    'synth-bloom-kick': 'Rounded sub punch', 'synth-crate-kick': 'Damped boom bap',
    'synth-clipped-kick': 'Clipped dubstep sub', 'synth-neuro-kick': 'Neuro short punch',
    'synth-club-kick': 'Clean club punch', 'synth-808-f1-kick': '808 tail',
    'synth-rubber-kick': 'Rubber punch', 'synth-jungle-kick': 'Jungle kick', 'synth-padded-kick': 'Padded boom bap',
  },
  {
    'synth-impact-snare': 'Dubstep stack', 'synth-cut-snare': 'Dubstep hard crack',
    'synth-break-snare': 'Tight breakbeat',
    'synth-bloom-snare': 'Wide clap stack', 'synth-crate-snare': 'Dusty boom bap',
    'synth-mainstage-snare': 'Festival impact', 'synth-neuro-snare': 'Neuro dry rim',
  },
  {
    'synth-wide-clap': 'Wide clap', 'synth-room-clap': 'Gated room clap', 'synth-double-clap': 'Tight double clap',
    'synth-arena-clap': 'Arena clap', 'synth-retro-gated-clap': '80s gated clap', 'synth-crunch-clap': 'Dusty clap',
  },
  {
    'synth-closed-hat': 'Metallic closed', 'synth-dry-hat': 'Dark closed', 'synth-fine-hat': 'Fine tick',
    'synth-pedal-hat': 'Pedal chick', 'synth-satin-hat': 'Soft closed',
  },
  { 'synth-open-hat': 'Metallic open', 'synth-sizzle-hat': 'Long sizzle', 'synth-dusk-hat': 'Dark open' },
  {
    'synth-shell-tom': 'Pitched shell', 'synth-floor-tom': 'Floor tom', 'synth-cowbell': 'Analog cowbell',
    'synth-retro-sweep-tom': '80s sweep tom', 'synth-grain-shaker': 'Grain shaker', 'synth-wood-rim': 'Wood rim',
  },
];

const edmSnareGroups = [
  {
    label: 'Dubstep synth snares',
    sounds: labeledSounds({
      'synth-brostep-snare': 'Brostep punch', 'synth-riddim-snare': 'Riddim pop', 'synth-glass-snare': 'Glass crack',
    }),
  },
  {
    label: 'Future bass synth snares',
    sounds: labeledSounds({
      'synth-flare-snare': 'Wide clap punch', 'synth-halo-snare': 'Airy clap stack', 'synth-frost-snare': 'Frosted clap snare',
    }),
  },
];

const genreSoundGroups = [
  [{
    label: 'Synthwave kicks',
    sounds: labeledSounds({
      'synth-retro-warm-kick': 'Warm 80s punch', 'synth-retro-deep-kick': 'Deep 80s kick', 'synth-retro-gated-kick': 'Gated 80s kick',
      'synth-neon-kick': 'Retro knock', 'synth-outrun-kick': 'Outrun thump',
    }),
  }],
  [{
    label: 'Atonal snares',
    sounds: labeledSounds({
      'synth-steel-burst-snare': 'Steel burst', 'synth-bitcrush-noise-snare': 'Bitcrushed noise', 'synth-spring-crack-snare': 'Spring crack',
      'synth-dry-finger-snare': 'Dry finger snap', 'synth-paper-flam-snare': 'Paper flam', 'synth-wire-break-snare': 'Jungle wire rattle',
      'synth-reverse-gate-snare': 'Reverse gate', 'synth-tape-slaproom-snare': 'Tape slap room',
    }),
  }, ...edmSnareGroups, {
    label: 'Synthwave snares',
    sounds: labeledSounds({
      'synth-retro-room-snare': 'Noisy gated room', 'synth-retro-stadium-snare': 'Wide stadium gate',
      'synth-retro-plate-snare': 'Short bright plate', 'synth-neon-snare': 'Gated retro',
    }),
  }],
];

const olderSnares = {
  label: 'Earlier synth snares',
  sounds: labeledSounds({
    'synth-tearout-snare': 'Tearout steel', 'synth-crusher-snare': 'Crushed crack', 'synth-aftershock-snare': 'Deep halftime',
    'synth-snap-snare': 'Tight clap snap', 'synth-flam-snare': 'Bright clap flam', 'synth-jungle-snare': 'Jungle snare',
    'synth-chrome-snare': 'Gated chrome', 'synth-retro-chamber-snare': 'Dark chamber',
  }),
};

export const drumSoundGroups = laneSounds.map((samples, row) => [
  ...(genreSoundGroups[row] ?? []),
  { label: 'Synthesized', sounds: labeledSounds(synthesizedLaneSounds[row]) },
  { label: 'Sample library', sounds: labeledSounds(samples) },
  ...(DRUM_ROWS[row].name === 'Snare' ? [olderSnares] : []),
]);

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
