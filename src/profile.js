// Reading and editing Dubler profiles (profileN.dubler, plain JSON).
//
// Rules every write follows:
//  - Dubler must not be running. It writes the profile while it runs (seen:
//    profile1.dubler rewritten at 13:22 with the app open since 13:06), so an edit
//    made under it would be lost or, worse, half-merged.
//  - Only keys that already exist are changed, and only to a value of the same
//    type. Everything else in the file (unknown keys, engine state blobs) is left
//    byte for byte as it was.
//  - A timestamped backup is written first, then the file is replaced atomically.
import { existsSync, readFileSync, writeFileSync, renameSync, readdirSync, statSync, unlinkSync, copyFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { parse, stringify, pathKey } from './json.js';
import { profilePath, settingsDir, FORBIDDEN } from './paths.js';
import { runningPid } from './app.js';
import { maskNotes } from './scale.js';

const KEEP_BACKUPS = 10;
// Settings that are fractions in Dubler (0-1 sliders). They are written as floats
// even if the file happened to hold a whole number (e.g. "pitchStickiness": 1.0).
const FLOAT_SETTINGS = ['Pitch.pitchStickiness', 'Pitch.pitchInputGain', 'DublerModel.triggerSensitivity'];

export function listProfiles() {
  const dir = settingsDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .map((f) => /^profile(\d+)\.dubler$/.exec(f))
    .filter(Boolean)
    .map((m) => Number(m[1]))
    .sort((a, b) => a - b)
    .map((n) => {
      const file = profilePath(n);
      try {
        const { data } = parse(readFileSync(file, 'utf8'));
        return { profile: n, name: data.profileName, key: keyOf(data), modified: statSync(file).mtime.toISOString() };
      } catch (e) {
        return { profile: n, error: `unreadable: ${e.message}` };
      }
    });
}

// A profile by number (1, "2") or by its profileName. Defaults to 1.
export function resolveProfile(p) {
  if (p === undefined || p === null || p === '') return 1;
  if (/^\d+$/.test(String(p))) {
    const n = Number(p);
    if (!existsSync(profilePath(n))) throw new Error(`No profile${n}.dubler in ${settingsDir()}.`);
    return n;
  }
  const all = listProfiles();
  const hit = all.find((x) => String(x.name || '').toLowerCase() === String(p).toLowerCase());
  if (!hit) throw new Error(`No profile named "${p}". Profiles: ${all.map((x) => `${x.profile}=${x.name}`).join(', ') || 'none'}.`);
  return hit.profile;
}

export function readProfile(n) {
  const file = profilePath(n);
  const text = readFileSync(file, 'utf8');
  return { file, text, ...parse(text) };
}

const get = (obj, path) => path.reduce((o, k) => (o == null ? undefined : o[k]), obj);
const keyOf = (d) => (d.Scale ? `${d.Scale.rootName} ${d.Scale.patternName}` : undefined);

// What a person (or Claude) wants to see; the raw file is in detail=full.
export function summarize(d) {
  const mask = get(d, ['Scale', 'scaleNotes', 'data']);
  return {
    name: d.profileName,
    savedByVersion: get(d, ['DublerModel', 'appVersion']),
    key: keyOf(d),
    scaleNotes: typeof mask === 'number' ? maskNotes(mask) : undefined,
    autoKeyDetect: get(d, ['Scale', 'autoKeyDetect']),
    octaveShift: get(d, ['DublerModel', 'octaveShift']),
    pitch: d.Pitch && {
      enabled: d.Pitch.pitchEnabled,
      stickiness: d.Pitch.pitchStickiness,
      inputGain: d.Pitch.pitchInputGain,
      bend: d.Pitch.pitchBendEnabled,
      bendRange: d.Pitch.pitchBendRange,
      velocity: d.Pitch.velocityResponse,
    },
    chords: d.Chords && { enabled: d.Chords.chordsEnabled, preset: d.Chords.chordPreset, octaveShift: d.Chords.octaveShift },
    triggers: d.triggers && { enabled: d.triggers.triggersEnabled, count: d.triggers.numTriggers, kit: d.triggerKit },
    audioOutput: get(d, ['DublerModel', 'audioOutputEnabled']),
    midiOutput: get(d, ['DublerModel', 'midiOutputEnabled']),
    triggerSensitivity: get(d, ['DublerModel', 'triggerSensitivity']),
    midiChannels: { pitch: d.PitchMidiChannel, chords: d.ChordsMidiChannel, triggers: d.TriggersMidiChannel },
    vowelCCs: { AAA: d.AAAccNum, EEE: d.EEEccNum, OOO: d.OOOccNum, envelope: d.ENVccNum, envelopeEnabled: d.ENVEnabled },
  };
}

export function assertClosed(action) {
  const pid = runningPid();
  if (pid)
    throw new Error(
      `Dubler is running (pid ${pid}). It rewrites its profile while open, so ${action} would be lost. ` +
        'Quit it first (dubler_quit, or pass quit: true), then try again.',
    );
}

// edits: [{ path: ['Pitch','pitchStickiness'], value: 1 }, ...]
export function editProfile(n, edits) {
  assertClosed('this edit');
  const { file, text, data, floats, literals } = readProfile(n);
  if (FORBIDDEN.includes(basename(file))) throw new Error(`refusing to write ${basename(file)}`);
  const changed = [];
  for (const { path, value } of edits) {
    const parent = get(data, path.slice(0, -1));
    const key = path[path.length - 1];
    const where = path.join('.');
    if (parent === null || typeof parent !== 'object' || !(key in parent))
      throw new Error(`profile${n} has no ${where}; this Dubler version may name it differently. Nothing was written.`);
    const old = parent[key];
    if (FLOAT_SETTINGS.includes(where)) floats.add(pathKey(path));
    if (typeof old !== typeof value) throw new Error(`${where} is ${typeof old} in the file; refusing to write ${typeof value}. Nothing was written.`);
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new Error(`${where}: ${value} is not a number. Nothing was written.`);
      if (!floats.has(pathKey(path)) && !Number.isInteger(value) && Number.isInteger(old))
        throw new Error(`${where} holds whole numbers; refusing ${value}. Nothing was written.`);
    }
    if (old !== value) {
      changed.push({ setting: where, from: old, to: value });
      parent[key] = value;
    }
  }
  if (!changed.length) return { profile: n, changed, written: false, note: 'Already set; file untouched.' };
  const backup = backupFile(file);
  // The file must not have moved under us since we read it.
  if (readFileSync(file, 'utf8') !== text) throw new Error(`${basename(file)} changed while editing; nothing was written. Try again.`);
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, stringify(data, floats, literals));
  renameSync(tmp, file);
  return { profile: n, changed, written: true, backup };
}

function backupFile(file) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
  const dest = `${file}.${stamp}.mcp.bak`;
  copyFileSync(file, dest);
  // Prune only our own backups; Dubler's own profileN.dubler.bak is never touched.
  const dir = dirname(file);
  const ours = readdirSync(dir)
    .filter((f) => f.startsWith(`${basename(file)}.`) && f.endsWith('.mcp.bak'))
    .sort();
  for (const f of ours.slice(0, Math.max(0, ours.length - KEEP_BACKUPS))) unlinkSync(join(dir, f));
  return dest;
}

export function listBackups(n) {
  const file = profilePath(n);
  const dir = dirname(file);
  return readdirSync(dir)
    .filter((f) => f.startsWith(`${basename(file)}.`) && f.endsWith('.mcp.bak'))
    .sort()
    .reverse();
}

export function restoreBackup(n, name) {
  assertClosed('restoring');
  const file = profilePath(n);
  const all = listBackups(n);
  const pick = name || all[0];
  if (!pick || !all.includes(pick)) throw new Error(`No such backup for profile${n}. Backups: ${all.join(', ') || 'none'}.`);
  const content = readFileSync(join(dirname(file), pick), 'utf8');
  parse(content); // must be valid before it replaces anything
  const safety = backupFile(file); // may prune the oldest backup, so `content` is read first
  writeFileSync(`${file}.tmp`, content);
  renameSync(`${file}.tmp`, file);
  return { profile: n, restored: pick, previousSavedAs: safety };
}
