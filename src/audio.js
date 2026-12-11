// Dubler's audio device (audiosettings.xml, a JUCE DEVICESETUP element) and its
// microphone calibrations (dublersettings.json).
import { existsSync, readFileSync, writeFileSync, renameSync, copyFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { audioSettingsPath, appSettingsPath } from './paths.js';
import { parse } from './json.js';
import { assertClosed } from './profile.js';

const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function readAudioSettings() {
  const file = audioSettingsPath();
  if (!existsSync(file)) return null;
  const xml = readFileSync(file, 'utf8');
  const attr = (name) => {
    const m = new RegExp(`\\s${name}="([^"]*)"`).exec(xml);
    return m ? unescape(m[1]) : undefined;
  };
  const inChans = attr('audioDeviceInChans');
  return {
    deviceType: attr('deviceType'),
    input: attr('audioInputDeviceName') || null,
    output: attr('audioOutputDeviceName') || null,
    sampleRate: attr('audioDeviceRate') && Number(attr('audioDeviceRate')),
    bufferSize: attr('audioDeviceBufferSize') && Number(attr('audioDeviceBufferSize')),
    inputChannels: inChans === undefined ? undefined : channelsFromMask(inChans),
  };
}

// JUCE stores enabled channels as a binary string, least significant bit = channel 0.
const channelsFromMask = (s) => [...s].reverse().flatMap((b, i) => (b === '1' ? [i] : []));
const maskFromChannel = (ch) => '1' + '0'.repeat(ch);

export function calibrations() {
  const file = appSettingsPath();
  if (!existsSync(file)) return [];
  const { data } = parse(readFileSync(file, 'utf8'));
  return (data.AppSettings?.calibrationRecords || []).map((r) => ({
    device: r.deviceName,
    channel: r.deviceChannel,
    level: r.calibratedLevel,
    when: r.datetime,
  }));
}

// CoreAudio devices that have inputs, from system_profiler. macOS only.
export function inputDevices() {
  if (process.platform !== 'darwin') return null;
  const out = execFileSync('system_profiler', ['SPAudioDataType', '-json'], { encoding: 'utf8', timeout: 20000 });
  const items = JSON.parse(out).SPAudioDataType?.flatMap((x) => x._items || []) || [];
  return items
    .filter((d) => d.coreaudio_device_input)
    .map((d) => ({ name: d._name, inputs: d.coreaudio_device_input, default: d.coreaudio_default_audio_input_device === 'spaudio_yes' }));
}

export function setInputDevice(device, { channel = 0, force = false } = {}) {
  assertClosed('changing the input device');
  const file = audioSettingsPath();
  if (!existsSync(file)) throw new Error(`${file} does not exist; open Dubler's audio settings once so it writes one.`);
  const devices = inputDevices();
  if (devices && !force) {
    const hit = devices.find((d) => d.name === device) || devices.find((d) => d.name.toLowerCase().includes(device.toLowerCase()));
    if (!hit) throw new Error(`No CoreAudio input "${device}" (plugged in: ${devices.map((d) => d.name).join(', ') || 'none'}). Plug it in, or pass force: true.`);
    device = hit.name;
    if (channel >= hit.inputs) throw new Error(`${device} has ${hit.inputs} input channel(s); channel ${channel} is out of range (channels count from 0).`);
  }
  const before = readAudioSettings();
  let xml = readFileSync(file, 'utf8');
  const set = (name, value) => {
    const re = new RegExp(`(\\s${name}=")[^"]*(")`);
    xml = re.test(xml) ? xml.replace(re, `$1${escape(value)}$2`) : xml.replace(/<DEVICESETUP\b/, `<DEVICESETUP ${name}="${escape(value)}"`);
  };
  set('audioInputDeviceName', device);
  set('audioDeviceInChans', maskFromChannel(channel));
  copyFileSync(file, `${file}.mcp.bak`);
  writeFileSync(`${file}.tmp`, xml);
  renameSync(`${file}.tmp`, file);
  const cal = calibrations().find((c) => c.device === device);
  return {
    from: { input: before.input, channels: before.inputChannels },
    to: { input: device, channels: [channel] },
    backup: `${file}.mcp.bak`,
    calibrated: cal ? `yes, ${cal.when}` : 'no: Dubler will ask the user to calibrate (whistle/sing into the mic) on next launch',
  };
}
