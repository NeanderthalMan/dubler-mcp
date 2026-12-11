#!/usr/bin/env node
// dubler-mcp: MCP server for Vochlea Dubler 2 (voice/whistle -> MIDI).
//
// Dubler has no API, so settings are changed by editing its profile files while
// it is closed. Every write tool takes `quit: true` to close Dubler first (and
// reopens it afterwards), and refuses otherwise while Dubler is running.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { version } from './version.js';
import { PATTERNS } from './scale.js';
import { launch, quit } from './app.js';
import { setInputDevice } from './audio.js';
import { listen, midiInputs } from './listen.js';
import * as t from './tools.js';

const json = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value, null, 1) }] });
const fail = (message) => ({ content: [{ type: 'text', text: message }], isError: true });
const guard = (fn) => async (args) => {
  try {
    return json(await fn(args));
  } catch (e) {
    return fail(String(e.message || e));
  }
};

const server = new McpServer({ name: 'dubler-mcp', version });

const profile = z
  .union([z.number().int(), z.string()])
  .optional()
  .describe('Profile number (1, 2, ...) or its name. Default 1. Dubler does not record which profile it opens with.');
const closing = {
  quit: z.boolean().optional().describe('If Dubler is running, quit it first (it rewrites its profile while open). Default false: refuse instead.'),
  relaunch: z.boolean().optional().describe('Open Dubler after writing. Default: only if quit closed it.'),
};
const write = (edits) => async (a) => t.withDublerClosed(a, () => t.applyEdits(a.profile, edits(a)));
const scaleNames = Object.keys(PATTERNS);

server.tool(
  'dubler_status',
  "Dubler 2's state on this Mac: installed version, whether it is running, its profiles (name and key), the audio input/output device, and which mics are calibrated.",
  {},
  guard(() => t.status()),
);

server.tool(
  'dubler_profile_get',
  'Read one Dubler profile: key and scale notes, octave shift, pitch (stickiness = key lock strength, input gain, bend, velocity), chords, triggers, audio/MIDI output, MIDI channels and vowel CCs. detail=full returns the raw file.',
  { profile, detail: z.enum(['summary', 'full']).optional() },
  guard((a) => t.profileGet(a)),
);

server.tool(
  'dubler_set_scale',
  `Set a profile's key: root note and scale. Dubler then snaps pitch to those notes (how hard is pitch stickiness). Scales: ${scaleNames.join(', ')}.`,
  {
    profile,
    root: z.string().describe('Root note: C, C#, Db, D, ... B'),
    pattern: z.string().describe(`Scale, e.g. Minor, Major, Dorian, Minor Pentatonic. One of: ${scaleNames.join(', ')}`),
    ...closing,
  },
  guard(write(t.scaleEdits)),
);

server.tool(
  'dubler_set_pitch',
  "Set a profile's pitch-tracking options. Only the ones passed change.",
  {
    profile,
    enabled: z.boolean().optional().describe('Pitch tracking (note output) on/off'),
    stickiness: z.number().min(0).max(1).optional().describe('Key lock strength, 0-1. 1 = every note snaps to the scale.'),
    inputGain: z.number().min(0).max(1).optional().describe('Pitch input gain, 0-1'),
    bend: z.boolean().optional().describe('Send pitch bend that follows the voice'),
    bendRange: z.number().int().min(1).max(48).optional().describe('Pitch bend range in semitones (Dubler default 12)'),
    velocity: z.boolean().optional().describe('Velocity follows loudness (off = fixed velocity)'),
    ...closing,
  },
  guard(write(t.pitchEdits)),
);

server.tool(
  'dubler_set',
  "Set a profile's other options. Only the ones passed change.",
  {
    profile,
    octaveShift: z.number().int().min(-4).max(4).optional().describe('Octave shift of the MIDI notes. Seen values: 0, 2; the full range and sign convention are unverified.'),
    chords: z.boolean().optional().describe('Chord output on/off'),
    triggers: z.boolean().optional().describe('Beatbox triggers on/off'),
    audioOutput: z.boolean().optional().describe("Dubler's own synth sound on/off"),
    midiOutput: z.boolean().optional().describe('MIDI output on/off'),
    triggerSensitivity: z.number().min(0).max(1).optional(),
    autoKeyDetect: z.boolean().optional(),
    pitchChannel: z.number().int().min(1).max(16).optional().describe('MIDI channel for notes'),
    chordsChannel: z.number().int().min(1).max(16).optional(),
    triggersChannel: z.number().int().min(1).max(16).optional(),
    name: z.string().min(1).optional().describe('Rename the profile'),
    ...closing,
  },
  guard(write(t.generalEdits)),
);

server.tool(
  'dubler_preset',
  "Apply a ready-made setup. 'whistle': whistle melodies into a Studio One instrument track. Key (default A Minor) locked at stickiness 1, auto key off, pitch on, bend/chords/triggers off, Dubler's synth off, MIDI on. Octave shift is left alone unless given.",
  {
    profile,
    name: z.enum(['whistle']),
    root: z.string().optional().describe('Default A'),
    pattern: z.string().optional().describe('Default Minor'),
    octaveShift: z.number().int().min(-4).max(4).optional().describe('Also set the octave shift (unverified range)'),
    ...closing,
  },
  guard(write((a) => t.whistleEdits(a))),
);

server.tool(
  'dubler_set_input',
  "Choose the microphone Dubler listens to (audiosettings.xml). The device must be plugged in. A mic Dubler has not calibrated will ask the user to calibrate on next launch: that needs them to whistle into it, so it can't be done from here.",
  {
    device: z.string().describe('CoreAudio input name or part of one, e.g. "AudioBox iOne"'),
    channel: z.number().int().min(0).optional().describe('Input channel, counting from 0. Default 0.'),
    force: z.boolean().optional().describe('Write even if the device is not plugged in now'),
    ...closing,
  },
  guard((a) => t.withDublerClosed(a, () => setInputDevice(a.device, a))),
);

server.tool(
  'dubler_input_devices',
  'List the CoreAudio input devices plugged in now (candidates for dubler_set_input).',
  {},
  guard(() => ({ devices: t.inputDevices() })),
);

server.tool('dubler_launch', 'Open Dubler 2.', {}, guard(() => launch()));
server.tool('dubler_quit', 'Quit Dubler 2 (politely, so it saves as it normally does).', {}, guard(() => quit()));

server.tool(
  'dubler_backups',
  'List the backups this server made of a profile before each edit (newest first; it keeps 10).',
  { profile },
  guard((a) => t.backups(a)),
);

server.tool(
  'dubler_restore',
  'Put a profile back as it was in one of its backups (default: the newest). The current file is backed up first.',
  { profile, backup: z.string().optional().describe('Backup file name from dubler_backups'), ...closing },
  guard((a) => t.withDublerClosed(a, () => t.restore(a))),
);

server.tool(
  'dubler_listen',
  "Record what comes out of Dubler's MIDI port for a few seconds and return the notes (pitch, name, start and duration in seconds, velocity). Dubler must be running with a calibrated mic. Ask the user to whistle while it runs. The notes can go straight into studio-one-mcp's live_add_notes.",
  {
    seconds: z.number().min(1).max(120).optional().describe('How long to listen. Default 10.'),
    includeRaw: z.boolean().optional().describe('Also return every raw MIDI message'),
  },
  guard((a) => listen(a)),
);

server.tool('dubler_midi_ports', 'List MIDI input ports this server can see (Dubler appears as "Dubler2" while it runs).', {}, guard(() => ({ inputs: midiInputs() })));

await server.connect(new StdioServerTransport());
