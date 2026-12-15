# Hummingbird Synth user guide

**[Launch Hummingbird Synth](https://brn-dev.github.io/hummingbird-synth/)**

## Play on a phone, foldable, or desktop

1. Tap **Enable audio** and open **Keys**. On a handheld screen, the **Performance** workspace opens the keyboard for you. Use **Options** on the keyboard to change its range, velocity, wheels, scales, or latch mode. **Panic** releases held notes.
2. Change workspaces from the menu above the editor. On a narrow screen, **Sound Design** starts with Oscillator A. Pick another module from the panel heading. On a wider handheld screen, **Split** opens the second panel. On desktop, select a panel title before using a module shortcut to replace that panel.
3. Use **Full screen** for more editing room. **Keys** toggles the keyboard in full screen, and **Done** returns to the workspace.

On a computer keyboard, `A` through `'` play the white keys and `W E T Y U O P` play the black keys. `Z` and `X` change the octave. `C` and `V` change velocity. MIDI controllers work in browsers with Web MIDI support.

### Touch and mouse controls

| Action | Touch | Mouse or keyboard |
| --- | --- | --- |
| Adjust a dial | Swipe sideways. Tap its value for exact entry. | Drag vertically or use the wheel. Use arrows on a focused dial, Shift for smaller changes, and double-click to reset. |
| Scroll an editor | Swipe vertically, including over a dial, or use the strip on the right. | Use the wheel or scrollbar. An active piano roll uses the wheel to scroll pitches. |
| Draw on a waveform or curve | Tap **Edit graph** to enable drawing. Tap **Finish editing** to return to scrolling. | Draw directly on the graph. |

## Design and shape a sound

- **Oscillators and wavetables.** Open an oscillator’s edit button to draw or process its wavetable. Use the frame strip, harmonics, formula bar, or morph tools to edit multiple frames. Import WAV tables from the oscillator’s sound menu or turn an audio recording into a table in the editor. Tap the oscillator display to switch between 2D and 3D. The display follows the edited table and the oscillator’s **WT Pos** control.
- **Modulation.** Open **Modulation**, select a source, and tap **Assign**. Tap a highlighted dial, then adjust the depth in the inspector. Use **Cancel** when you finish. A route indicator opens its inspector, and the Modulation workspace includes the full matrix. In a drawn LFO, **Env** trigger mode plays the curve once and holds its final value.
- **Quick Edit.** Pin a parameter from its pin button or context menu. **Edit pins** lets you add parameters and change their order, size, range, or grouping. Choose **Global** for a reusable board or **Patch** for pins tied to a saved preset.
- **Effects.** Open the **Effects** workspace or choose **Effects rack** in a panel. Pick **Main**, **Bus 1**, or **Bus 2**, then use **Add an effect** or choose a **Rack preset**. Tap the effect’s name to edit it. Use **Routing** to check where a source and its sends go.

## Build a drum groove

1. Open **Playback → Drum sequencer**. On handheld screens, **Drum sequencer** is also in the workspace menu.
2. Pick a **Kit** and a **Length** of one, two, or four bars. Tap grid cells to add or remove hits. **Accent** makes hits stronger. Tap an instrument name to hear it. **Load groove** loads the kit’s example pattern and sets its BPM.
3. Open **Kit sounds and levels** to change a lane’s sound and set its **Volume** or **Pitch**. **Use synthesized sounds** swaps in the kit’s synthesized set. You can also mix individual hits from different kits, including the **Atonal snares** group.
4. Tap **Play** to start the beat. With **Drums on**, the loop follows the synth or arrangement transport. The pattern and lane settings are saved in this browser.

Pitch goes from −12 to +12 semitones. Sounds with a clear pitch show their approximate reference note in the sample name. The picker shows the resulting note, so **A1** at **+3 st** becomes **C2**. Tuning also changes the length of the hit. **Preview** uses the lane’s current settings. See [drum sound design](drum-synthesis.md) and [sample credits](https://brn-dev.github.io/hummingbird-synth/drums/credits.html).

## Edit notes and arrange tracks

Open the **Sequencer** workspace for the synth’s own clips, recording, automation, and MIDI file tools. Open **Playback → Arrangement** to place clips across up to eight synth tracks over 32 bars. Each arrangement clip can be up to eight bars. **Add track** adds an instrument track. Set its **Sound** from the preset picker or select **Use current sound** to capture your edited patch. Each track has its own level and mute.

| Edit | Touch | Mouse |
| --- | --- | --- |
| Create a clip | Tap an empty bar, then **New clip**. | Double-click an empty bar. |
| Open a clip | Tap it, then **Edit notes**. | Double-click the clip. |
| Move or resize a clip | Drag it along its track or pull its right edge. Use **Move clip** to place it on another track. | Drag it to another bar or track. Pull its right edge to resize it. |
| Add a note | Use **Draw** and tap the grid. | Double-click an empty cell in **Select**, or click in **Draw**. |
| Move or resize a note | Use **Select**, tap the note, then drag the body or an edge. | Drag the body to change time or pitch. Drag either edge to resize. Drag a box or Shift-click to select multiple notes. |

On touchscreens, the piano roll opens in **Scroll** mode. In **Select**, swipe on the empty grid to scroll the editor. Use the piano roll’s up and down buttons to move the visible pitch range. In Arrangement, use **Undo** to step back through edits and tap a bar number to set the playback start. **Keys** plays the selected track while the arrangement is open.

The arrangement saves in this browser. Its **CPU** indicator estimates how much of the real-time audio budget the playing tracks and drums use. It turns yellow at high load or when the browser reports an audio dropout.

## Save presets and workspaces

- **Presets.** Use the preset browser to search, preview, favorite, import, and export sounds. Loading a preset from the library preserves the current BPM. Use **Export** for presets in the birdsynth-compatible format. **Export with pins** adds the preset’s patch pins when there are pins to export.
- **Workspaces.** Open **Layout** to change panel order, split proportions, and keyboard and dock preferences for each screen size. Use **Export workspaces** to take layouts and pin boards to another browser. **Layout → Classic UI** opens the desktop interface with the current sound and transport.
- **Storage.** Presets, the last session, drum patterns, arrangements, and workspaces are kept by the browser for the site you use. Export presets and workspaces for a portable copy of those items.

## Install and use offline

On Chrome for Android, install Hummingbird from the browser menu while online. Leave it open long enough to download the app and bundled sounds before trying it offline.

Close all open Hummingbird tabs and app windows to activate a waiting offline release. If an editor shows **Reload app**, that button saves the synth session and requests the latest online build.

See [Link](sync.md) for playing in step across browser tabs and [Development and self-hosting](development.md) for running your own copy.
