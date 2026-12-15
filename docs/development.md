# Development and self-hosting

The public app is [Hummingbird Synth on GitHub Pages](https://brn-dev.github.io/hummingbird-synth/). For help with the interface, see the [user guide](hummingbird.md).

## Run from source

- **Node.js 24 or newer.** GitHub Actions uses Node.js 26.
- **Rust through rustup.** [rust-toolchain.toml](../rust-toolchain.toml) pins the toolchain and the `wasm32-unknown-unknown` target.
- **Optional Binaryen.** Put `wasm-opt` on PATH for optimized WebAssembly, or set `BINARYEN_WASM_OPT` to the optimizer’s path. The Pages workflow uses Binaryen for release builds.

```sh
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173/). Vite builds the audio engine at startup and rebuilds it when the Rust engine or protocol files change.

```sh
npm run build
npm run preview
```

Open [localhost:4173](http://localhost:4173/) to test the production build and its service worker. **Build** writes the static app to `dist/` and the optional relay to `dist-server/relay.cjs`. Both dev and preview host the Link relay at `/sync`.

## Publish a static build

[The Pages workflow](../.github/workflows/pages.yml) publishes the `main` branch to [the Hummingbird deployment](https://brn-dev.github.io/hummingbird-synth/). It uses the project’s base path, publishes the built `dist/` directory, and retains bundled assets from recent deployments so older open tabs can still load panels. The service worker precaches the current release for offline use.

For static hosting, build with Pages mode and set the base to the path where you will serve the app. For example, for a site under `/hummingbird-synth/`:

```sh
npm exec -- vite build --mode pages --base /hummingbird-synth/
```

Serve `dist/` over HTTPS. Pages mode supports [Link across tabs in the same browser](sync.md) and hides the network controls.

## Self-host with Docker

Run this from the repository root with Docker and Compose installed:

```sh
npm ci
npm run build
docker compose up --build -d
```

Open [localhost:8080](http://localhost:8080/). The root [Compose file](../compose.yaml) builds the app from this checkout. `BIRDSYNTH_PORT` sets the host port and `BIRDSYNTH_IMAGE` changes the local image name.

For phones or other devices accessing this server, use HTTPS with a certificate those devices trust. If you use an HTTPS reverse proxy, forward WebSocket upgrades for `/sync` to enable cross-device Link. The container runs the relay alongside nginx and exposes its health check at `/sync/health`. Presets and projects are stored per site in each browser.

## Repository map

| Area | Source |
| --- | --- |
| Adaptive interface, workspace layouts, and pins | [web/src/ui/adaptive](../web/src/ui/adaptive/) |
| Desktop interface | [web/src/Classic.svelte](../web/src/Classic.svelte) |
| Arrangement and drum project state | [web/src/arrangement](../web/src/arrangement/), [web/src/drums](../web/src/drums/) |
| Presets, sequencer data, and oscillator assets | [web/src/state](../web/src/state/) |
| Worklet, engine host, and worker tools | [web/src/audio](../web/src/audio/), [web/src/tools](../web/src/tools/) |
| Rust DSP and WebAssembly engines | [crates/](../crates/) |
| Parameter definitions and worklet protocol | [params/](../params/), [schema/protocol.toml](../schema/protocol.toml) |
| Shared transport and WebSocket relay | [web/src/sync](../web/src/sync/), [server](../server/) |

The adaptive interface and Classic share the same synth and patch state. The AudioWorklet runs the Rust engine off the main thread. A separate worker builds wavetable mipmaps and previews. When editing a wavetable, changed frames go to the oscillator, and the 2D and 3D displays refresh from the updated table.

## Verify changes

| Command | Coverage |
| --- | --- |
| `npm run check` | Svelte and TypeScript diagnostics |
| `npm test` | WebAssembly build, Rust tests, and Vitest, including host-dependent engine benchmarks |
| `npm run gen` / `npm run gen:check` | Regenerate or verify code from the parameter and protocol definitions |
| `npm run test:mobile` | Production build in Chrome across phone, foldable, and desktop sizes, including touch editing, panel reload recovery, and offline use |
| `node tools/test-arrangement.mjs` | Multiple tracks sounding together, editing, load indicators, and offline restoration |
| `node tools/test-arrangement-review.mjs` | Note and clip gestures, keyboard focus, and two-tab save conflicts |
| `node tools/test-arrangement-clock.mjs` | Transport timing, Link, and audio engine recovery |

Build before running the browser suites. The mobile suite defaults to installed Chrome. Set `HB_BROWSER_CHANNEL=msedge` to use Edge or `HB_SHOTS` to a directory to capture the default layouts. The mobile and arrangement browser checks also accept `HB_SITE` for a deployed URL.

For a physical foldable pass, play sustained notes and edit a wavetable while folded and unfolded. Check touch scrolling, note release after interruption, transport and audio while resizing, and offline startup after installing the app. Emulated screen sizes cover layout and gestures. Performance depends on the device and patch.

The [original birdsynth plan](plan.md) records upstream design decisions and benchmark results.
