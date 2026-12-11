// Listen to Dubler's virtual MIDI port and return what was whistled, as notes.
import { createRequire } from 'node:module';
import { NOTE_NAMES } from './scale.js';

const require = createRequire(import.meta.url);
const PORT = process.env.DUBLER_MIDI_PORT || 'Dubler';

export const noteName = (n) => `${NOTE_NAMES[n % 12]}${Math.floor(n / 12) - 1}`; // 60 = C4

function midi() {
  try {
    return require('@julusian/midi');
  } catch (e) {
    throw new Error(`MIDI unavailable (${e.message}). Run npm install in dubler-mcp.`);
  }
}

export function midiInputs() {
  const input = new (midi().Input)();
  const names = [];
  for (let i = 0; i < input.getPortCount(); i++) names.push(input.getPortName(i));
  input.closePort?.();
  return names;
}

// Pair note-ons with note-offs. events: [{t: seconds, bytes: [status, d1, d2]}].
export function toNotes(events, endT) {
  const open = new Map();
  const notes = [];
  const close = (key, t) => {
    const n = open.get(key);
    if (!n) return;
    open.delete(key);
    notes.push({ ...n, duration: +(t - n.start).toFixed(3) });
  };
  for (const { t, bytes } of events) {
    const [status, d1, d2] = bytes;
    const type = status & 0xf0;
    const channel = (status & 0x0f) + 1;
    const key = `${channel}:${d1}`;
    if (type === 0x90 && d2 > 0) {
      close(key, t); // a retrigger ends the previous one
      open.set(key, { pitch: d1, name: noteName(d1), velocity: d2, channel, start: +t.toFixed(3) });
    } else if (type === 0x80 || (type === 0x90 && d2 === 0)) close(key, t);
  }
  for (const key of [...open.keys()]) close(key, endT);
  return notes.sort((a, b) => a.start - b.start);
}

export async function listen({ seconds = 10, includeRaw = false } = {}) {
  const lib = midi();
  const input = new lib.Input();
  const names = [];
  for (let i = 0; i < input.getPortCount(); i++) names.push(input.getPortName(i));
  const index = names.findIndex((n) => n.toLowerCase().includes(PORT.toLowerCase()));
  if (index < 0)
    throw new Error(`No MIDI input matching "${PORT}" (found: ${names.join(', ') || 'none'}). Is Dubler running with MIDI output on?`);
  const events = [];
  const t0 = process.hrtime.bigint();
  const now = () => Number(process.hrtime.bigint() - t0) / 1e9;
  input.on('message', (_delta, bytes) => events.push({ t: now(), bytes: [...bytes] }));
  input.openPort(index);
  await new Promise((r) => setTimeout(r, seconds * 1000));
  const end = now();
  input.closePort();
  const notes = toNotes(events, end);
  const out = { port: names[index], seconds: +end.toFixed(3), notes, noteCount: notes.length, otherMessages: events.length - notes.length * 2 };
  if (!notes.length) out.hint = 'Nothing arrived. Check Dubler is running, MIDI output is on, the mic is calibrated, and someone whistled within the window.';
  if (includeRaw) out.raw = events.map((e) => ({ t: +e.t.toFixed(3), bytes: e.bytes }));
  return out;
}
