import { homedir } from 'node:os';
import { join } from 'node:path';

// Everything Dubler 2 keeps on disk. DUBLER_DIR overrides it (tests use fixtures).
export const settingsDir = () =>
  process.env.DUBLER_DIR || join(homedir(), 'Library', 'Application Support', 'Vochlea', 'Dubler2');

export const APP_PATH = process.env.DUBLER_APP || '/Applications/Dubler2.app';
export const APP_NAME = 'Dubler2'; // process name, app name for open -a / osascript, and MIDI port name

export const profilePath = (n) => join(settingsDir(), `profile${n}.dubler`);
export const appSettingsPath = () => join(settingsDir(), 'dublersettings.json');
export const audioSettingsPath = () => join(settingsDir(), 'audiosettings.xml');

// dubler.ini holds Dubler's licence. Nothing in this package may write it.
export const FORBIDDEN = ['dubler.ini'];
