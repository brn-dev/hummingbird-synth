# Hummingbird Synth

Hummingbird adapts birdsynth for sound design on narrow touchscreens and book-style foldables. Sound Design opens Oscillator A on handheld screens. Use **Split** on an unfolded display to show the second panel. The desktop workspace shows the oscillator, filter and envelope together. The interface keeps a single synth instance while panels change.

## Play and edit

- On a phone or foldable, tap the audio status button to enable the engine. Open **Keys** to play or switch to **Performance**, where the keyboard opens by default. Open **Playback** for transport, recording and audition. The keyboard options control range, velocity, wheels, MIDI, scales and latch mode. **Panic** releases active notes.
- On handheld screens, the workspace menu above the editor opens saved layouts and has shortcuts to **Arrangement** and **Drum sequencer**. Change modules from the editor heading while you browse. Choose the workspace again to return to its saved panels, or **Open default panels** to see a built-in workspace's original view. Use **Layout** to save panel changes. On desktop, select a panel title to direct module shortcuts to that panel. With multiple panels visible, the corner icon expands a panel and **Lock** protects the second panel.
- Tap **Full screen** in a phone or foldable editor to give it the whole app viewport. An open keyboard stays available. **Keys** toggles it from the full-screen header and **Done** restores the workspace.
- Swipe sideways on a dial to adjust it with touch. Swipe vertically to scroll, even when your finger starts on a dial. The strip down the right edge of handheld editors is clear for scrolling. Tap a value for exact entry. With a mouse, drag vertically or use the wheel. The arrow keys adjust the focused dial, Shift gives precision, and a double-click resets it.
- With a mouse, double-click an empty piano-roll cell to add a note. Drag a note's body to change its time or pitch and drag either edge to resize it. Drag a box or Shift-click to select several notes. The wheel scrolls through pitches. On touchscreens the roll starts in **Scroll**. Switch to **Draw** to add notes or **Select** to pick one. Tap a note before dragging it, and swipe on the grid around it to scroll. For freehand waveforms and curves, tap **Edit graph** to draw and **Finish editing** to return to scrolling.
- Open **Playback → Drum sequencer** for a drum loop that follows the synth's tempo and transport. Tap a grid cell to add or remove a hit. **Accent** toggles the hit between normal and stronger. Tap an instrument name to hear it, or open **Kit sounds** to swap individual samples. Choose one, two, or four bars, or use **Load groove** to load the kit's two-bar pattern and tempo. **Done** returns to the synth while the drums keep playing. The current drum arrangement and level are saved in this browser independently of synth presets.
- Open **Playback → Arrangement** for up to eight synth tracks across 32 bars. Double-click an empty bar to create a clip or double-click a clip to edit its notes. On touch, select a bar or clip to reveal **New clip** and **Edit notes**. Drag a clip to move it and use its right-edge grip to change its length. With a mouse, drag between tracks. On touch, use **Move clip** to place a clip on another track. Tap a bar number to set the playback start. Each track has its own sound, level and mute. Choose a preset or tap **Use current sound** to capture your edited synth patch. **Keys** plays the selected track while the arrangement is open. The project saves in this browser, and enabled drums follow its transport and tempo. During playback, the CPU display estimates the share of the real-time audio budget used by the synth tracks and drums. It turns yellow at high load or when the browser reports an audio dropout.
- Tap a parameter's pin or use its context menu. Open **Quick Edit**, or choose **Performance**. **Edit pins** includes a searchable parameter picker and lets you order, name, size, group and color controls. A custom slider range affects gestures. The underlying parameter keeps its full range for numeric entry and patch loading.
- Choose **Global** for a reusable board or **Patch** to associate pins with the current preset. Save a draft as a library preset to give it a durable identity. Save templates from **Edit pins**. Use **Export with pins** in the preset browser for a portable preset with patch pins and embedded wavetable assets. **Export** produces the standard birdsynth file.
- Open **Modulation**, select a source, tap **Assign**, then touch a highlighted dial. Use the resulting inspector to adjust its depth or pin the depth to Quick Edit. Continue through other modules with the same source, then tap **Cancel**. The route indicator opens a destination or source inspector. Choose **Edit source** to open the curve on a handheld screen, or use the Modulation workspace for the full matrix.
- In the drawable LFO editor, use **Add**, **Move**, **Erase** and **Bend**. **Snap** uses sixteenths along time and eighths along the value axis. **Edit point numerically** edits position, value and segment curvature. Copy and paste curves between LFOs. The **Env** trigger mode plays the drawn curve once from its phase offset and holds the terminal value until the next trigger. Reverse holds the first point. Rate and BPM sync come from the engine's existing controls.
- **Layout** edits the workspace for each viewport class. It includes panel ordering, placement and proportions, keyboard size and dock preferences. You can create, rename, duplicate, delete, reorder, reset, import and export workspaces. Outside the editor, panel order and proportions are protected while you play.

## Build and serve

```sh
npm ci
npm run build
npm run preview
```

Use the pinned Rust toolchain from `rust-toolchain.toml` with its `wasm32-unknown-unknown` target. Node 26 is the most suitable version for running the entire upstream test suite. For an optimized build, put Binaryen's `wasm-opt` on PATH. You can also set `BINARYEN_WASM_OPT` to the absolute path of Binaryen's JavaScript CLI.

The [GitHub Pages build](https://brn-dev.github.io/hummingbird-synth/) publishes on pushes to `main`. GitHub Actions provides the project path at build time. The Pages version supports Link across browser tabs. Cross-device Link requires the optional WebSocket relay in the self-hosted build.

The local preview runs on localhost port 4173. Serve `dist/` over HTTPS for use from a phone, or build the nginx container with `docker compose up --build -d` after the npm build. The container serves the relay at `/sync`. If using a reverse proxy, forward WebSocket upgrades there.

On Chrome for Android, install the production build from the browser menu. Give the first visit time to complete asset caching. The service worker precaches a single release for offline use. Close all open Hummingbird tabs and app windows to activate a waiting offline release. GitHub Pages keeps recent releases' JavaScript, WASM and other bundled assets available for open tabs. If a section fails to load, its **Reload app** button saves the current synth session and requests the latest online build.

## Architecture

- `web/src/App.svelte` selects the adaptive instrument or Classic. Both mount against the same `Synth`, `ParamBank` and AudioWorklet. The worklet processes audio off the main thread. The existing worker still runs wavetable generation, processing and analysis.
- `web/src/ui/adaptive/` owns workspaces, pins, touch routing and panel composition. Workspace and pin metadata are versioned separately from DSP data. Pins use generated stable parameter keys and subscribe to the same bank as module controls. Depth pins reference a source and destination, independent of the order of matrix slots. Effect pins record the patch and effect-slot revision, so deleting and adding another effect in the same slot does not redirect an old pin.
- The shell uses viewport dimensions and aspect ratio to select layout preferences. Navigating panels does not create an audio context or reset patch, transport, LFO selection, or engine state. Resizing can hide a panel. Returning to that viewport class restores its arrangement.
- `crates/engine/src/lfo.rs` adds terminal-point holding for normal drawn one-shot curves. The Rust/WASM protocol, generated parameter schema, AudioWorklet, and standard preset format retain upstream compatibility. Link, oversampling and the upstream CPU guard remain available.

## Feature parity and known gaps

| Area | Hummingbird status |
|---|---|
| Oscillators, sub/noise, filters, effects, advanced voice and tuning | Existing synthesizer modules are reachable through More, dedicated workspaces, or Classic. |
| Modulation | Touch assignment, source and destination inspectors, matrix grouping and filters, depth pinning, drawn curve editing. Classic retains the original full matrix and drag targets. |
| Performance | Multi-pointer keyboard with note ownership, touch cancellation, sustain, note and chord latch, scales, wheels, MIDI, macros, and a macro XY panel. |
| Sequencing | Existing clip, arp, automation and MIDI tools plus touch modes, selection, zoom, velocity, copy, paste, duplicate and quantize. The drum grid has six sample lanes and one-, two-, and four-bar loops. |
| Wavetables | Existing drawing, harmonics, formula, morph, import and export tools can run fullscreen or beside the oscillator. The optional 3D view is in the oscillator display. |
| Presets | Library search, categories, tags, ratings, favorites, recently edited presets, preview, Save As, original portable format, and optional patch pins. |
| Workspaces | Persistent layouts and explicit move and resize controls. There is no drag-based layout editor. Envelope and LFO panels share the active editor for their source family. |
| Explain mode | Available in Classic. |

Mobile Web MIDI, operating-system audio interruption and installation prompts depend on the browser and device. Benchmarks on the Windows development host cannot establish latency, thermals or audio continuity on a physical foldable.

## Verification

`npm run check` checks the shared Svelte and TypeScript code. `npm test` runs the Rust and upstream Vitest suites. `npm run test:mobile` runs the production Chromium checks using locally installed Chrome. Set `HB_BROWSER_CHANNEL=msedge` to use Edge or `HB_SHOTS` to save compact, expanded and desktop screenshots.

The mobile suite checks all eight requested sizes from 320 × 640 through 1920 × 1080. It exercises full-screen editors, vertical scrolling without changing controls, pinning in both directions, cross-module modulation, simultaneous two-note touch and parameter editing, pointer cancellation, transport resizes with the same audio context and worklet, custom layout persistence, Classic switching, preset compatibility, custom WAV persistence, one-shot modulation and offline production use.

`node tools/test-arrangement.mjs` checks the production arrangement on phone and foldable viewports, including two synth tracks sounding together, clip placement and offline restoration. `node tools/test-arrangement-review.mjs` covers editing, keyboard focus and saving with two tabs open. `node tools/test-arrangement-clock.mjs` exercises transport timing, Link and engine recovery.

| Check | Result on the Windows development host |
|---|---|
| Optimized production frontend and Link relay | Built successfully with Rust 1.98.1, Node 26.15.0 and Binaryen 132 |
| Svelte and TypeScript | 0 errors and 0 warnings |
| Workspace Rust suite | 177 passed |
| Upstream Vitest suite on Node 26 | 104 passed and 3 performance thresholds exceeded |
| Production Chromium suite | All checks passed across the eight viewports |
| Compose configuration | Validated with `docker compose config --quiet` |

The three timing cases exceeded their thresholds in both the upstream baseline at `461b1f1` and the optimized Hummingbird build. In these runs, the granular case used 13.0% and 14.2% of real time against a 12% target. The heavy patch used 28.3% and 30.3% against 20%. With full effects it used 33.0% and 36.0% against 30%. These measurements are from the same Windows host with Node 26 and Binaryen and do not estimate phone performance.

## Physical-device checklist

1. On a Galaxy Z Fold, open the HTTPS build on the cover screen. Enable audio, load a factory patch, assign LFO 1 to an oscillator warp and filter cutoff, and pin both controls.
2. In Performance, hold two notes with one hand and turn a pinned control with the other. Test latch, sustain, panic, gesture cancellation, notification shade and app switching. Check for stuck notes.
3. Loop a clip. Fold, unfold, rotate and switch to split screen. Listen for interruptions and confirm the transport, current patch, modulation source and saved panel placements. Record OS suspensions separately from viewport changes.
4. On the unfolded screen, edit a wavetable or LFO beside its destination. Use a patch with all oscillators, unison, FM, filters and effects. Observe the CPU guard and listen for glitches for several minutes.
5. Install from Chrome, exit every client, switch to airplane mode and launch the installed app. Load a factory preset and an imported WAV, save a new preset, then relaunch and check both.

Chromium emulation is the extent of the device verification in this checkout.
