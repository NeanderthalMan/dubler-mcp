import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse, stringify } from '../src/json.js';
import { scaleMask, maskNotes, rootName, patternName } from '../src/scale.js';
import { toNotes } from '../src/listen.js';
import * as t from '../src/tools.js';
import { readAudioSettings, setInputDevice } from '../src/audio.js';

const FIX = new URL('./fixtures/', import.meta.url).pathname;
let dir;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dubler-'));
  cpSync(FIX, dir, { recursive: true });
  process.env.DUBLER_DIR = dir;
  process.env.DUBLER_FAKE_PID = ''; // closed
});
const raw = (f) => readFileSync(join(dir, f), 'utf8');

test('JSON round-trips real Dubler files byte for byte', () => {
  for (const f of ['profile1.dubler', 'profile2.dubler', 'dublersettings.json']) {
    const text = readFileSync(join(FIX, f), 'utf8');
    const { data, floats, literals } = parse(text);
    assert.equal(stringify(data, floats, literals), text, f);
  }
  // JUCE writes 17 significant digits; JS would shorten this to ...447.
  const juce = '{\n    "level": 1.1478312015533448,\n    "n": 1.0\n}';
  const p = parse(juce);
  assert.equal(stringify(p.data, p.floats, p.literals), juce);
  p.data.level = 0.5;
  assert.equal(stringify(p.data, p.floats, p.literals), '{\n    "level": 0.5,\n    "n": 1.0\n}');
});

test('scale mask matches the two masks Dubler wrote', () => {
  assert.equal(scaleMask('A', 'Minor'), 2741);
  assert.equal(scaleMask('A', 'Major'), 2902);
  assert.equal(scaleMask('C', 'Major'), scaleMask('A', 'Minor')); // relative keys share notes
  assert.equal(scaleMask('C', 'Chromatic'), 4095);
  assert.deepEqual(maskNotes(scaleMask('E', 'Minor Pentatonic')), ['D', 'E', 'G', 'A', 'B']);
  assert.equal(rootName('Bb'), 'A#');
  assert.equal(patternName('aeolian'), 'Minor');
  assert.throws(() => scaleMask('H', 'Major'), /Unknown root/);
  assert.throws(() => scaleMask('C', 'Bebop'), /Unknown scale/);
});

test('set scale changes only the three scale fields', async () => {
  const before = raw('profile2.dubler');
  const r = await t.withDublerClosed({}, () => t.applyEdits(2, t.scaleEdits({ root: 'D', pattern: 'dorian' })));
  assert.equal(r.written, true);
  assert.equal(r.now.key, 'D Dorian');
  const after = raw('profile2.dubler');
  const diff = before.split('\n').filter((l, i) => l !== after.split('\n')[i]);
  assert.deepEqual(diff.map((l) => l.trim()), ['"rootName": "A",', '"patternName": "Major",', `"data": 2902`]);
  assert.equal(parse(after).data.Scale.scaleNotes.data, scaleMask('D', 'Dorian'));
  assert.equal(r.backup && readFileSync(r.backup, 'utf8'), before);
});

test('floats stay floats and unknown keys survive', () => {
  t.applyEdits(1, t.pitchEdits({ stickiness: 0.5, inputGain: 1 }));
  const text = raw('profile1.dubler');
  assert.match(text, /"pitchStickiness": 0\.5,/);
  assert.match(text, /"pitchInputGain": 1\.0,/);
  const { data } = parse(text);
  const orig = parse(readFileSync(join(FIX, 'profile1.dubler'), 'utf8')).data;
  assert.equal(data.synthEngineState, orig.synthEngineState);
  assert.deepEqual(data.Chords.customPreset, orig.Chords.customPreset);
});

test('profiles resolve by name', () => {
  assert.equal(t.profileGet({ profile: 'whistle' }).profile, 1);
  assert.equal(t.profileGet({ profile: 'Untitled' }).key, 'A Major');
  assert.throws(() => t.profileGet({ profile: 'nope' }), /No profile named/);
});

test('whistle preset', () => {
  const r = t.applyEdits(1, t.whistleEdits({ root: 'E', pattern: 'Minor' }));
  const s = t.profileGet({ profile: 1 });
  assert.equal(s.key, 'E Minor');
  assert.equal(s.chords.enabled, false);
  assert.equal(s.triggers.enabled, false);
  assert.equal(s.audioOutput, false);
  assert.equal(s.pitch.stickiness, 1);
  assert.equal(s.octaveShift, 2, 'octave shift is left alone unless asked');
  assert.ok(r.changed.length > 3);
  assert.equal(t.applyEdits(1, t.whistleEdits({ root: 'E', pattern: 'Minor' })).written, false, 'second run is a no-op');
});

test('refuses while Dubler runs, wrong types, and missing keys', () => {
  const before = raw('profile1.dubler');
  process.env.DUBLER_FAKE_PID = '4242';
  assert.throws(() => t.applyEdits(1, t.generalEdits({ chords: false })), /Dubler is running/);
  process.env.DUBLER_FAKE_PID = '';
  assert.throws(() => t.applyEdits(1, [{ path: ['Chords', 'chordsEnabled'], value: 1 }]), /boolean/);
  assert.throws(() => t.applyEdits(1, [{ path: ['DublerModel', 'octaveShift'], value: 1.5 }]), /whole numbers/);
  assert.throws(() => t.applyEdits(1, [{ path: ['Nope', 'x'], value: 1 }]), /has no Nope.x/);
  assert.throws(() => t.applyEdits(1, []), /Nothing to change/);
  assert.equal(raw('profile1.dubler'), before);
});

test('backups are pruned to 10 and restore works', () => {
  const original = raw('profile2.dubler');
  for (let i = 0; i < 12; i++) {
    writeFileSync(join(dir, `profile2.dubler.20260101-0000${String(i).padStart(2, '0')}.mcp.bak`), original);
  }
  t.applyEdits(2, t.generalEdits({ octaveShift: -1 }));
  const list = t.backups({ profile: 2 }).backups;
  assert.equal(list.length, 10);
  assert.ok(readdirSync(dir).includes('profile1.dubler') && !readdirSync(dir).includes('dubler.ini'));
  t.restore({ profile: 2 });
  assert.equal(raw('profile2.dubler'), original);
});

test('audio settings read and input device write', () => {
  assert.deepEqual(readAudioSettings(), {
    deviceType: 'CoreAudio',
    input: null,
    output: 'MacBook Pro Speakers',
    sampleRate: 48000,
    bufferSize: 128,
    inputChannels: [],
  });
  if (process.platform === 'darwin') return; // would query real devices
  const r = setInputDevice('PreSonus AudioBox iOne', { channel: 1 });
  assert.match(r.calibrated, /^yes/);
  const a = readAudioSettings();
  assert.equal(a.input, 'PreSonus AudioBox iOne');
  assert.deepEqual(a.inputChannels, [1]);
  assert.equal(a.output, 'MacBook Pro Speakers');
});

test('MIDI events pair into notes', () => {
  const n = toNotes(
    [
      { t: 0.1, bytes: [0x90, 57, 100] },
      { t: 0.5, bytes: [0x80, 57, 0] },
      { t: 0.6, bytes: [0x90, 60, 90] },
      { t: 0.9, bytes: [0x90, 60, 0] },
      { t: 1.0, bytes: [0xb0, 11, 64] },
      { t: 1.2, bytes: [0x90, 64, 80] },
    ],
    2,
  );
  assert.deepEqual(
    n.map((x) => [x.name, x.start, x.duration]),
    [
      ['A3', 0.1, 0.4],
      ['C4', 0.6, 0.3],
      ['E4', 1.2, 0.8],
    ],
  );
});
