// Is Dubler running, and starting / stopping it. macOS only.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_NAME, APP_PATH } from './paths.js';

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

export function runningPid() {
  if (process.env.DUBLER_FAKE_PID !== undefined) return process.env.DUBLER_FAKE_PID ? Number(process.env.DUBLER_FAKE_PID) : null;
  try {
    return Number(run('pgrep', ['-x', APP_NAME]).split('\n')[0]) || null;
  } catch {
    return null; // pgrep exits 1 when nothing matches
  }
}

export function appVersion() {
  const plist = join(APP_PATH, 'Contents', 'Info.plist');
  if (!existsSync(plist)) return null;
  const m = /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]*)<\/string>/.exec(readFileSync(plist, 'utf8'));
  return m ? m[1] : null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(pred, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (pred()) return true;
    await sleep(250);
  }
  return pred();
}

export async function launch() {
  if (process.platform !== 'darwin') throw new Error('Dubler 2 runs on macOS; launch is only possible there.');
  const before = runningPid();
  if (before) return { running: true, pid: before, alreadyRunning: true };
  run('open', ['-a', APP_PATH]);
  const ok = await waitFor(() => runningPid(), 15000);
  return { running: ok, pid: runningPid(), alreadyRunning: false };
}

export async function quit({ timeoutMs = 15000 } = {}) {
  if (process.platform !== 'darwin') throw new Error('Dubler 2 runs on macOS; quit is only possible there.');
  const pid = runningPid();
  if (!pid) return { running: false, wasRunning: false };
  // A polite AppleEvent quit, so Dubler saves the way it normally does.
  run('osascript', ['-e', `quit app "${APP_NAME}"`]);
  const gone = await waitFor(() => !runningPid(), timeoutMs);
  if (!gone) throw new Error(`Dubler did not quit within ${timeoutMs / 1000}s; it may be showing a dialog. Check the Mac's screen.`);
  return { running: false, wasRunning: true };
}
