// Dubler's key lock. A profile stores the key as Scale.rootName + Scale.patternName
// and, separately, the notes it lets through as Scale.scaleNotes.data: a 12-bit
// mask over absolute pitch classes, bit 0 = C, bit 1 = C#, ... bit 11 = B.
//
// Derived from two real profiles, both rooted on A:
//   A Minor = 2741 = bits {0,2,4,5,7,9,11} = C D E F G A B
//   A Major = 2902 = bits {1,2,4,6,8,9,11} = C# D E F# G# A B
// Both match, and the two differ only where A minor and A major differ, so the
// layout (absolute, C at bit 0) is confirmed, not just consistent with one sample.

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = { Db: 1, Eb: 3, Gb: 6, Ab: 8, Bb: 10, Cb: 11, Fb: 4, 'E#': 5, 'B#': 0 };

// Pattern names exactly as they appear in the Dubler 2.7.2 binary. "Major" and
// "Minor" are confirmed in profile files; the rest are the UI's strings and are
// assumed to be what patternName stores.
export const PATTERNS = {
  Major: [0, 2, 4, 5, 7, 9, 11],
  Minor: [0, 2, 3, 5, 7, 8, 10],
  Dorian: [0, 2, 3, 5, 7, 9, 10],
  Phrygian: [0, 1, 3, 5, 7, 8, 10],
  Lydian: [0, 2, 4, 6, 7, 9, 11],
  Mixolydian: [0, 2, 4, 5, 7, 9, 10],
  Locrian: [0, 1, 3, 5, 6, 8, 10],
  'Harmonic Minor': [0, 2, 3, 5, 7, 8, 11],
  'Hungarian (Gypsy) Minor': [0, 2, 3, 6, 7, 8, 11],
  'Aeolian Dominant (Hindu)': [0, 2, 4, 5, 7, 8, 10],
  'Major Pentatonic': [0, 2, 4, 7, 9],
  'Minor Pentatonic': [0, 3, 5, 7, 10],
  Blues: [0, 3, 5, 6, 7, 10],
  'Whole Tone': [0, 2, 4, 6, 8, 10],
  Chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};

const ALIASES = {
  ionian: 'Major',
  aeolian: 'Minor',
  'natural minor': 'Minor',
  'hungarian minor': 'Hungarian (Gypsy) Minor',
  'gypsy minor': 'Hungarian (Gypsy) Minor',
  'aeolian dominant': 'Aeolian Dominant (Hindu)',
  hindu: 'Aeolian Dominant (Hindu)',
  'mixolydian b6': 'Aeolian Dominant (Hindu)',
  pentatonic: 'Major Pentatonic',
  'whole-tone': 'Whole Tone',
};

export function pitchClass(root) {
  const s = String(root).trim();
  const norm = s.charAt(0).toUpperCase() + s.slice(1).replace('♯', '#').replace('♭', 'b');
  if (NOTE_NAMES.includes(norm)) return NOTE_NAMES.indexOf(norm);
  if (norm in FLATS) return FLATS[norm];
  throw new Error(`Unknown root "${root}". Use one of ${NOTE_NAMES.join(' ')} (flats like Bb are accepted).`);
}

export function patternName(pattern) {
  const p = String(pattern).trim();
  const exact = Object.keys(PATTERNS).find((k) => k.toLowerCase() === p.toLowerCase());
  if (exact) return exact;
  if (ALIASES[p.toLowerCase()]) return ALIASES[p.toLowerCase()];
  throw new Error(`Unknown scale "${pattern}". Dubler offers: ${Object.keys(PATTERNS).join(', ')}.`);
}

export function scaleMask(root, pattern) {
  const r = pitchClass(root);
  return PATTERNS[patternName(pattern)].reduce((m, i) => m | (1 << ((r + i) % 12)), 0);
}

export const maskNotes = (mask) => NOTE_NAMES.filter((_, i) => mask & (1 << i));

// Root as Dubler would spell it. Dubler stores "A" for naturals; for accidentals
// it is assumed to use sharps (JUCE's default spelling). UNVERIFIED for sharps.
export const rootName = (root) => NOTE_NAMES[pitchClass(root)];
