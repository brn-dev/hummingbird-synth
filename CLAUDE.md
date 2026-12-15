# Hummingbird Synth working notes

- [README](README.md) is the project entry point. The [user guide](docs/hummingbird.md) covers the current interface, and the [development guide](docs/development.md) covers builds, tests, and self-hosting.
- The live site is [Hummingbird Synth on GitHub Pages](https://brn-dev.github.io/hummingbird-synth/). The origin is [brn-dev/hummingbird-synth](https://github.com/brn-dev/hummingbird-synth). The [upstream plan](docs/plan.md) and original Classic screenshots are historical references.

## Build and verification

- Use `npm run dev` for the development server and `npm run build` followed by `npm run preview` to check compiled assets and offline behavior. Use the pinned Rust toolchain and a Node version supported by [package.json](package.json).
- Run `npm run check` for Svelte and TypeScript diagnostics. Run `npm test` for the Rust and Vitest suites. The production mobile and arrangement browser checks are listed in the [development guide](docs/development.md#verify-changes).
- `web/src/test-api.ts` defines browser test helpers exposed through `window.__synth`. Prefer user-facing controls in browser checks. Use telemetry, taps, or test helpers to inspect audio and transfer state.
- For a Pages deployment check, run the mobile suite with `HB_SITE` set to the deployed URL. The inherited `tools/smoke.mjs` targets the upstream server and expects a network relay.

## Engine and UI invariants

- Edit parameter definitions in `params/` and command definitions in `schema/protocol.toml`, then run `npm run gen`. The Rust and TypeScript parameter conversions must agree.
- The engine’s WebAssembly module has zero imports. Rendering and command application keep allocation out of the steady-state audio path. Render blocks are multiples of 16 frames. Parameters land on the control grid and note-ons land on their requested frame.
- The adaptive and Classic interfaces share `Synth`, patch state, and its AudioWorklet. The adaptive interface handles workspaces, touch gestures, and pins. Keep UI navigation independent of audio engine lifetime.
- Drum settings and arrangement data are browser-local and separate from synth presets. The arrangement schedules its tracks against a shared audio clock. [Link](docs/sync.md) synchronizes transport without sharing patches or projects.

## Publishing

- [pages.yml](.github/workflows/pages.yml) publishes pushes to `main`. The static build supports Link across tabs. Cross-device Link needs the relay included in the documented self-hosted build.
- Pages adds recent releases’ hashed assets after the current offline asset list is generated. Retain only immutable bundled assets from prior releases. A waiting offline release activates after the previous clients close.
- The root [Compose file](compose.yaml) is the self-hosted setup. The legacy upstream deployment script is outside the Hummingbird publishing workflow.
- Commit locally and push when requested.
