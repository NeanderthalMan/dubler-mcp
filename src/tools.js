// What each MCP tool does, without the MCP plumbing, so it can be tested directly.
import { existsSync } from 'node:fs';
import { APP_PATH, settingsDir } from './paths.js';
import { appVersion, runningPid, launch, quit } from './app.js';
import { listProfiles, resolveProfile, readProfile, summarize, editProfile, listBackups, restoreBackup } from './profile.js';
import { scaleMask, patternName, rootName, maskNotes } from './scale.js';
import { readAudioSettings, calibrations, inputDevices } from './audio.js';

export function status() {
  const audio = readAudioSettings();
  const cals = calibrations();
  return {
    installed: existsSync(APP_PATH),
    appVersion: appVersion(),
    running: Boolean(runningPid()),
    pid: runningPid(),
    settingsDir: settingsDir(),
    profiles: listProfiles(),
    activeProfile: 'unknown: Dubler does not record which profile it opens; assume profile 1',
    audio,
    inputCalibrated: audio?.input ? cals.some((c) => c.device === audio.input) : false,
    calibrations: cals,
    note: audio && !audio.input ? 'No input device is set, so Dubler hears nothing. Use dubler_set_input.' : undefined,
  };
}

export function profileGet({ profile, detail = 'summary' } = {}) {
  const n = resolveProfile(profile);
  const { data } = readProfile(n);
  return { profile: n, ...(detail === 'full' ? { raw: data } : summarize(data)) };
}

// Run an edit with Dubler closed: quit it first when asked, and reopen it after
// if it was open (unless relaunch says otherwise).
export async function withDublerClosed({ quit: doQuit = false, relaunch } = {}, fn) {
  let wasRunning = false;
  if (doQuit && runningPid()) {
    await quit();
    wasRunning = true;
  }
  const result = await fn();
  if (relaunch ?? wasRunning) result.launched = await launch();
  return result;
}

export function scaleEdits({ root, pattern }) {
  const name = patternName(pattern);
  return [
    { path: ['Scale', 'rootName'], value: rootName(root) },
    { path: ['Scale', 'patternName'], value: name },
    { path: ['Scale', 'scaleNotes', 'data'], value: scaleMask(root, name) },
  ];
}

export function pitchEdits(a) {
  const e = [];
  if (a.enabled !== undefined) e.push({ path: ['Pitch', 'pitchEnabled'], value: a.enabled });
  if (a.stickiness !== undefined) e.push({ path: ['Pitch', 'pitchStickiness'], value: a.stickiness });
  if (a.inputGain !== undefined) e.push({ path: ['Pitch', 'pitchInputGain'], value: a.inputGain });
  if (a.bend !== undefined) e.push({ path: ['Pitch', 'pitchBendEnabled'], value: a.bend });
  if (a.bendRange !== undefined) e.push({ path: ['Pitch', 'pitchBendRange'], value: a.bendRange });
  if (a.velocity !== undefined) e.push({ path: ['Pitch', 'velocityResponse'], value: a.velocity });
  return e;
}

export function generalEdits(a) {
  const e = [];
  if (a.chords !== undefined) e.push({ path: ['Chords', 'chordsEnabled'], value: a.chords });
  if (a.triggers !== undefined) e.push({ path: ['triggers', 'triggersEnabled'], value: a.triggers });
  if (a.octaveShift !== undefined) e.push({ path: ['DublerModel', 'octaveShift'], value: a.octaveShift });
  if (a.audioOutput !== undefined) e.push({ path: ['DublerModel', 'audioOutputEnabled'], value: a.audioOutput });
  if (a.midiOutput !== undefined) e.push({ path: ['DublerModel', 'midiOutputEnabled'], value: a.midiOutput });
  if (a.triggerSensitivity !== undefined) e.push({ path: ['DublerModel', 'triggerSensitivity'], value: a.triggerSensitivity });
  if (a.autoKeyDetect !== undefined) e.push({ path: ['Scale', 'autoKeyDetect'], value: a.autoKeyDetect });
  if (a.pitchChannel !== undefined) e.push({ path: ['PitchMidiChannel'], value: a.pitchChannel });
  if (a.chordsChannel !== undefined) e.push({ path: ['ChordsMidiChannel'], value: a.chordsChannel });
  if (a.triggersChannel !== undefined) e.push({ path: ['TriggersMidiChannel'], value: a.triggersChannel });
  if (a.name !== undefined) e.push({ path: ['profileName'], value: a.name });
  return e;
}

// Whistling into an instrument track: notes only, locked hard to the key, no
// Dubler synth (the user monitors the Studio One instrument), nothing else firing.
export function whistleEdits({ root = 'A', pattern = 'Minor', octaveShift } = {}) {
  const e = [
    ...scaleEdits({ root, pattern }),
    { path: ['Scale', 'autoKeyDetect'], value: false },
    { path: ['Pitch', 'pitchEnabled'], value: true },
    { path: ['Pitch', 'pitchStickiness'], value: 1 },
    { path: ['Pitch', 'pitchBendEnabled'], value: false },
    { path: ['Chords', 'chordsEnabled'], value: false },
    { path: ['triggers', 'triggersEnabled'], value: false },
    { path: ['DublerModel', 'audioOutputEnabled'], value: false },
    { path: ['DublerModel', 'midiOutputEnabled'], value: true },
  ];
  if (octaveShift !== undefined) e.push({ path: ['DublerModel', 'octaveShift'], value: octaveShift });
  return e;
}

export function applyEdits(profile, edits) {
  if (!edits.length) throw new Error('Nothing to change: pass at least one setting.');
  const n = resolveProfile(profile);
  const out = editProfile(n, edits);
  const { data } = readProfile(n);
  out.now = { key: `${data.Scale?.rootName} ${data.Scale?.patternName}`, scaleNotes: maskNotes(data.Scale?.scaleNotes?.data ?? 0) };
  return out;
}

export const backups = ({ profile }) => {
  const n = resolveProfile(profile);
  return { profile: n, backups: listBackups(n) };
};
export const restore = ({ profile, backup }) => restoreBackup(resolveProfile(profile), backup);
export { inputDevices };
