// `dubler-mcp doctor`: check each link from the mic to the MIDI port, and say how
// to fix whatever is broken. Exit code 0 when nothing is broken.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { APP_PATH, settingsDir, audioSettingsPath } from './paths.js';
import { appVersion, runningPid } from './app.js';
import { listProfiles } from './profile.js';
import { readAudioSettings, calibrations, inputDevices } from './audio.js';
import { midiInputs } from './listen.js';

export async function doctor() {
  let bad = 0;
  const ok = (m) => console.log(`  ok    ${m}`);
  const warn = (m, fix) => console.log(`  warn  ${m}${fix ? `\n        fix: ${fix}` : ''}`);
  const fail = (m, fix) => {
    bad++;
    console.log(`  FAIL  ${m}${fix ? `\n        fix: ${fix}` : ''}`);
  };

  console.log('dubler-mcp doctor');
  if (process.platform !== 'darwin') warn(`running on ${process.platform}: Dubler 2 is a macOS app, so launch/quit/devices/MIDI only work on the Mac`);

  if (existsSync(APP_PATH)) ok(`Dubler installed: ${APP_PATH} v${appVersion() ?? '?'}`);
  else fail(`Dubler not found at ${APP_PATH}`, 'install Dubler 2, or set DUBLER_APP');

  if (!existsSync(settingsDir())) {
    fail(`no settings folder ${settingsDir()}`, 'open Dubler once so it creates it, or set DUBLER_DIR');
    return bad ? 1 : 0;
  }
  ok(`settings folder ${settingsDir()}`);

  const profiles = listProfiles();
  if (!profiles.length) fail('no profileN.dubler files', 'open Dubler and save a profile');
  for (const p of profiles) p.error ? fail(`profile${p.profile}: ${p.error}`) : ok(`profile${p.profile} "${p.name}": ${p.key}`);

  const pid = runningPid();
  if (pid) warn(`Dubler is running (pid ${pid}): edits are refused until it is closed`, 'tools take quit: true, or call dubler_quit');
  else ok('Dubler is closed: profile edits are allowed');

  const audio = readAudioSettings();
  if (!audio) warn(`no ${audioSettingsPath()} yet`, "open Dubler's audio settings once");
  else if (!audio.input) fail('Dubler has no input device, so it hears nothing', 'dubler_set_input { device: "<mic>" } (see dubler_input_devices)');
  else {
    const devices = inputDevices();
    if (devices && !devices.some((d) => d.name === audio.input)) fail(`input "${audio.input}" is not plugged in`, 'plug it in, or pick another with dubler_set_input');
    else ok(`input device "${audio.input}" channels ${audio.inputChannels?.join(',')}`);
    if (calibrations().some((c) => c.device === audio.input)) ok(`"${audio.input}" is calibrated`);
    else warn(`"${audio.input}" has never been calibrated`, 'Calibrate it in Dubler (it listens to you whistle or sing)');
  }

  try {
    const ports = midiInputs();
    if (ports.some((n) => n.toLowerCase().includes('dubler'))) ok('MIDI port "Dubler2" is visible');
    else if (pid) fail(`Dubler is running but no Dubler MIDI port (saw: ${ports.join(', ') || 'none'})`, 'turn MIDI output on in the profile');
    else ok('MIDI port appears when Dubler runs (it is closed now)');
  } catch (e) {
    warn(`MIDI library unavailable: ${e.message}`, 'npm install (needed only for dubler_listen)');
  }

  const server = fileURLToPath(new URL('./cli.js', import.meta.url));
  console.log(`\nRegister with Claude Code on this Mac:\n  claude mcp add --scope user dubler -- ${process.execPath} ${server}`);
  console.log(bad ? `\n${bad} problem(s).` : '\nNo problems.');
  return bad ? 1 : 0;
}
