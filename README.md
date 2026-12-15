# Hummingbird Synth

**[Launch Hummingbird Synth](https://brn-dev.github.io/hummingbird-synth/)**

Hummingbird is a touch-first browser synthesizer and sequencer for phones, foldables, tablets, and desktops. Design sounds, put together a drum groove, and arrange synth clips in the same instrument. It runs in your browser and can be installed for offline use.

## Get started

1. Open the app and tap **Enable audio**.
2. Tap **Keys** to open the on-screen keyboard, or play with your computer keyboard.
3. Use the workspace menu above the editor to open **Sound Design**, **Effects**, or **Sequencer**. On a wider handheld screen, **Split** opens a second panel. Use **Full screen** when you want more room to edit.
4. Open **Playback → Drum sequencer** for a beat, or **Playback → Arrangement** to make a song with several synth tracks.

<img src="docs/screenshots/hummingbird-split.png" width="600" alt="Hummingbird Synth on a foldable-sized screen, with Oscillator A, Filter 1 and the on-screen keyboard visible">

## What you can do

- **Design sounds.** Three main oscillators support wavetable, sample, SFZ multisample, granular, and spectral playback. Draw or import wavetables, shape sounds with two filters and three effects racks, and route envelopes, LFOs, and macros to parameters.
- **Play and perform.** Pin the controls you need to **Quick Edit**, save layouts for different screen sizes, and use the on-screen keyboard, MIDI, or MPE.
- **Make drum grooves.** Program six lanes over one, two, or four bars. Mix bundled samples with Hummingbird’s synthesized hits and set each lane’s volume and pitch.
- **Sequence and arrange.** The **Sequencer** workspace has a piano roll, arpeggiator, and MIDI clip tools. **Arrangement** gives you up to eight synth tracks over 32 bars, with separate sounds, levels, and mute controls. The drum loop can follow either transport.
- **Keep your work.** Save and export presets, share workspace layouts, and pick up your saved session in the same browser. **Layout → Classic UI** opens the inherited desktop interface and its guided tours.

## Documentation

| Guide | What it covers |
| --- | --- |
| [User guide](docs/hummingbird.md) | Touch controls, wavetables, drum patterns, clip editing, presets, and offline use |
| [Development and self-hosting](docs/development.md) | Local setup, build commands, GitHub Pages, Docker, architecture, and tests |
| [Link](docs/sync.md) | Shared tempo and transport across tabs, plus cross-device setup when self-hosted |
| [Drum sound design](docs/drum-synthesis.md) | How the synthesized hits were designed and how to rebuild them |

## Run locally

Install Node.js 24 or newer and Rust through `rustup`. The repository pins the Rust toolchain and WebAssembly target.

```sh
npm ci
npm run build
npm run preview
```

Open [localhost:4173](http://localhost:4173/). The [development guide](docs/development.md) covers the dev server and deployment with the optional Link relay.

## Credits and license

Hummingbird Synth is a fork of [birdsynth](https://github.com/davenull/birdsynth) by David Fogle. The Rust audio engine runs as WebAssembly in an AudioWorklet. The interface uses Svelte and TypeScript.

The project is licensed under the [BSD 3-Clause License](LICENSE). Inter and JetBrains Mono are distributed under the SIL Open Font License 1.1. See the [drum sample credits](web/public/drums/credits.html) for the bundled recordings and synthesized sounds.
