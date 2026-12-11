# dubler-mcp

An MCP server that lets Claude set up [Vochlea Dubler 2](https://vochlea.com) (voice/whistle → MIDI) on a Mac: key and scale, key-lock strength, octave shift, chords/triggers on or off, Dubler's own synth on or off, MIDI channels, and the input mic. It can also listen to Dubler's MIDI port and hand back the notes you whistled.

The use case it was built for: whistle melodies into Studio One instrument tracks while Claude sets Dubler's key and options, so nobody has to click through Dubler. It pairs with [studio-one-mcp](https://github.com/NeanderthalMan/studio-one-mcp): `dubler_listen` returns notes in a shape you can pass straight to its `live_add_notes`.

## How it works

Dubler has no API, no OSC and no scripting. Its settings are plain files in `~/Library/Application Support/Vochlea/Dubler2/`:

| file | what it holds | this server |
|---|---|---|
| `profileN.dubler` | one profile: key, pitch, chords, triggers, outputs, channels (JSON) | reads and edits |
| `audiosettings.xml` | JUCE audio device setup: input/output device, rate, buffer | edits the input device |
| `dublersettings.json` | app settings and mic calibration records | reads only |
| `dubler.ini` | **licence data** | never touches |

Every edit follows the same rules:

- **Dubler must be closed.** Dubler rewrites the profile while it runs, so an edit under a running Dubler would be lost. Write tools refuse while it runs; pass `quit: true` to have the tool quit Dubler, write, and reopen it.
- **Only existing keys change, and only to a value of the same type.** Everything else in the file is kept byte for byte, including keys this server knows nothing about. A round trip of an unedited profile is byte-identical (tested on real 2.4.0 and 2.7.2 profiles).
- **A backup comes first:** `profileN.dubler.<timestamp>.mcp.bak`, ten kept per profile. `dubler_restore` puts one back. Dubler's own `profileN.dubler.bak` is never touched.

## Tools

| tool | does |
|---|---|
| `dubler_status` | installed version, running?, profiles and their keys, audio devices, calibrated mics |
| `dubler_profile_get {profile, detail}` | one profile, summarised; `detail: "full"` returns the raw file |
| `dubler_set_scale {profile, root, pattern}` | key: root plus scale (Major, Minor, Dorian, Phrygian, Lydian, Mixolydian, Locrian, Harmonic Minor, Hungarian (Gypsy) Minor, Aeolian Dominant (Hindu), Major/Minor Pentatonic, Blues, Whole Tone, Chromatic) |
| `dubler_set_pitch {profile, enabled, stickiness, inputGain, bend, bendRange, velocity}` | pitch tracking; stickiness 1 = every note snaps to the key |
| `dubler_set {profile, octaveShift, chords, triggers, audioOutput, midiOutput, …Channel, name}` | everything else |
| `dubler_preset {profile, name: "whistle", root, pattern, octaveShift}` | whistle setup: key (default A Minor) locked at stickiness 1, auto key off, bend/chords/triggers off, Dubler's synth off, MIDI on |
| `dubler_set_input {device, channel}` / `dubler_input_devices` | which mic Dubler listens to |
| `dubler_launch` / `dubler_quit` | open / politely quit Dubler |
| `dubler_backups` / `dubler_restore` | the backups made before each edit |
| `dubler_listen {seconds}` / `dubler_midi_ports` | capture notes from the "Dubler2" MIDI port |

`profile` is a number (1, 2, …) or a profile name, and defaults to 1. Every write tool also takes `quit` and `relaunch`.

## Install (on the Mac)

```sh
git clone https://github.com/NeanderthalMan/dubler-mcp.git
cd dubler-mcp
npm install
npm run doctor
claude mcp add --scope user dubler -- "$(which node)" "$PWD/src/cli.js"
```

`doctor` checks the app, the profiles, whether Dubler is running, the input device and its calibration, and the MIDI port. It prints the exact `claude mcp add` line for the machine it runs on.

## Development

`npm test` runs offline anywhere: the tests edit copies of real profiles from `test/fixtures/`. Set `DUBLER_DIR` to point the server at another settings folder. `DUBLER_FAKE_PID` (empty = closed) overrides the is-it-running check. `node scripts/call-tool.js [tool '<json>']` calls the server over stdio the way a client does.

## What is known and what is not

Known, from Dubler's own files:

- `Scale.scaleNotes.data` is a 12-bit mask over absolute pitch classes, bit 0 = C … bit 11 = B. A Minor = 2741 and A Major = 2902, and the computed masks match both.
- The scale names are the strings in the Dubler 2.7.2 binary. Dubler has written "Major" and "Minor" to a profile; the others are assumed to be stored under their UI names.
- Dubler writes the profile while it is running, not only when it quits.
- `audioDeviceInChans` is JUCE's channel bitmask, least significant bit = channel 0. Dubler wrote `"10"` for channel 1.

Not yet verified (each needs a person at the Mac with Dubler open):

- How a root with an accidental is spelled in the file. The server writes sharps (`C#`), which is JUCE's default spelling.
- The range and sign of `DublerModel.octaveShift`. Seen: 0, and 2 then 3 on a profile named "Whistle" (whistling sits high, yet it was set positive, so the sign may not mean what it seems). The tools allow −4…4. The whistle preset leaves it alone unless you pass one.
- Which profile Dubler opens on launch. Nothing in its settings names an active profile.
- Whether a profile edited while Dubler is closed shows up in the UI on the next launch. This is the main thing to check first: set a key, launch, look.
