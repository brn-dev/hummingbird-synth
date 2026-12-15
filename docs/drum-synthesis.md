# Synthesizing Hummingbird’s drum hits

Open **Playback → Drum sequencer → Kit sounds and levels → Use synthesized sounds** in [Hummingbird Synth](https://brn-dev.github.io/hummingbird-synth/). Each of the five genre kits has a synthesized set. The switch keeps the pattern, tempo, and lane volumes. Individual lanes can mix synthesized hits with other bundled sounds. See [the user guide](hummingbird.md#build-a-drum-groove) for editing a pattern and [sample credits](https://brn-dev.github.io/hummingbird-synth/drums/credits.html) for sound sources and licenses.

## What the references tell us

Commercial packs show the range of choices producers reach for. The measurements below come from separately available publisher downloads and examples. The individual hits serve as design references.

| Style | Measured examples and production cues | Hummingbird’s approach |
| --- | --- | --- |
| Dubstep | The reference kick’s low-band peak was 59 Hz and 90% of its energy was below 120 Hz. Its snare put 83% of its energy between 350 Hz and 6 kHz. Virtual Riot’s catalog offers several dubstep kicks and explicitly hard snare variants. [PhaseForge reference hits](https://phaseforge.com.co/free/dubstep-bass.html), [Virtual Riot sample pack](https://splice.com/sounds/packs/disciple-samples/virtual-riot-sample-pack-2/samples) | Bend a saturated kick into the sub, layer in a damped head strike, and leave the kick mono. Build the snare from low membrane modes and a brighter, longer wire burst. There is also a shorter pair with a sharper attack. |
| Drum & bass | Four SampleRadar kicks reached 95% of their energy in 70–71 ms, with low-band peaks at 82–100 Hz. Its snares ranged from body-heavy strikes to bright break-style cracks. [SampleRadar 170 BPM kit](https://www.musicradar.com/news/tech/sampleradar-328-free-drum-n-bass-samples-222244), [Attack Magazine’s raw DnB breakdown](https://www.attackmagazine.com/technique/beat-dissected/raw-drum-bass/) | Shorten the kick and keep more energy in the upper bass. Combine a fast rim transient, a short resonant body, and a little room on the snare. |
| Future bass | The measured kick reached 95% energy in 87 ms and peaked around 67 Hz within its low band. KRANE’s catalog gives examples of rounded sub kicks and clap-like transients. [PhaseForge reference hits](https://phaseforge.com.co/free/future-bass.html), [KRANE Samples Vol. 2](https://splice.com/sounds/packs/splice/krne_samples_2/samples) | Use a round mono kick with a short tail. Stack three closely spaced, stereo noise bursts on the snare for a clap-like attack that still reads in mono. |
| Synthwave | In Attack’s drum-machine example the exposed kick peaked at 58 Hz in its low band. Roughly 80% of the energy in the separated snare window was between 120 and 350 Hz. The breakdown also describes pitching down the snare and using gated-style reverb. [Attack Magazine’s synthwave breakdown](https://www.attackmagazine.com/technique/beat-dissected/synthwave-drums/), [Zenhiser Neon 80s](https://splice.com/sounds/packs/zenhiser/neon80s-zenhiser/samples?column_sort=name&order=ASC) | Roll off the kick’s top, pitch the snare membrane lower, and give the snare and clap a gated stereo room. |
| Boom bap | The measured kick had 45% of its energy between 120 and 350 Hz. The snare reached 95% energy in 40 ms with a low-mid body. Origin Sound’s pack emphasizes gritty drum textures. [PhaseForge reference hits](https://phaseforge.com.co/free/lofi-drums.html), [Origin Sound Dust & Drums](https://splice.com/sounds/packs/origin-sound/dust-and-drums-boom-bap-beats/samples) | Give the kick a stronger damped head mode above its sub. Use a short snare body and filter down the high noise for a less glossy crack. |

Measurements are from mono-folded audio resampled to 44.1 kHz. The onset is the first sample above 3.5% of the excerpt’s peak. Energy duration is the elapsed time until 95% of the squared sample amplitude has accumulated, using up to 700 ms of the hit. Band percentages come from the power spectrum of that window. Kick peaks were searched from 34 to 126 Hz. The synthwave measurements use the separately exposed kick and snare regions in the publisher’s step-by-step demo. They are approximate because the source is a mixed MP3.

## First kit measurements

| Synthesized kit | Kick low-band peak | Kick energy duration | Snare energy duration |
| --- | --- | --- | --- |
| Dubstep | 55 Hz | 111 ms | 105 ms |
| Drum & bass | 77 Hz | 63 ms | 52 ms |
| Future bass | 51 Hz | 86 ms | 64 ms |
| Synthwave | 65 Hz | 86 ms | 96 ms |
| Boom bap | 59 Hz | 93 ms | 52 ms |

The duration metric describes the body of the hit. For example, the Synthwave snare’s lower-level stereo room is gated at 321 ms.

## EDM snare expansion

The Snare picker has dedicated Dubstep and Future Bass groups. Each expanded snare has a pitched membrane, a midrange shell, a band-limited crack, and a wire layer with its own decay. Clap layers add separate bursts and stereo width. The centered membrane and crack carry the punch in mono. The dubstep designs use the roughly 200 Hz body and layered top described in [Sound On Sound's dubstep production guide](https://www.soundonsound.com/techniques/dubstep-basics). The future-bass designs follow the use of distinct snare and clap layers in [EDMProd's Future Bass production walkthrough](https://www.edmprod.com/how-to-make-future-bass-like-flume/).

| Snare | Character |
| --- | --- |
| Brostep punch | The synthesized Dubstep kit’s current snare. A thick shell, broadband crack, and compact stereo tail. |
| Tearout steel | More drive, a brighter crack, and a metallic shell. |
| Riddim pop | A dry, short hit with a higher membrane and little space between the crack and body. |
| Deep halftime | A lower membrane, longer wires, and a dark room. |
| Glass crack | A high shell resonance with a bright stereo top. |
| Wide clap punch | The synthesized Future Bass kit’s current snare. A centered hit under closely stacked claps. |
| Tight clap snap | Shorter claps and a dry finish. |
| Airy clap stack | Brighter high-frequency noise and a longer stereo room. |
| Bright clap flam | Staggered slap and clap attacks with a lower membrane. |
| Festival impact, Neuro dry rim, Gated chrome | A loud room snare, a compact drum & bass rim, and a longer gated synthwave snare. |

The expansion also adds five kicks, two claps, three hats, and two percussion hits. The 808 tail settles at F1 so its sustained portion can be used as a bass note.

## Synthwave room tails

The synthwave expansion uses a separate dry hit, a compressed stereo room, and a delayed band-limited noise layer. Each has its own envelope. A fast wet fade gives the gated hits a clear cutoff. The chamber variant gives the room and noise a longer fade. The Warm 80s Punch kick leaves this space to the snare, Deep 80s Kick has a longer low body, and Gated 80s Kick sends its upper frequencies into a short room. These choices follow the pitched-down body and gated-style processing in [Attack Magazine’s synthwave breakdown](https://www.attackmagazine.com/technique/beat-dissected/synthwave-drums/) and the separate room, chamber, and nonlinear sends in [Sweetwater’s synthwave walkthrough](https://www.sweetwater.com/insync/atmospheric-virtual-instruments-catching-the-synthwave/).

Measurements on the openly downloadable [Audizer Gated ’84 pack](https://audizer.com/free-drum-kits/gated-84/) gave low-band kick peaks of 51–55 Hz and gated snare body peaks of 180–201 Hz. Around 84–86% of the two gated snares’ energy was above 1.2 kHz. Their later noise was much more prominent than the dry hit. The Hummingbird variants in this comparison use the app’s own waveform renderer.

| Snare | Tail level at 180–260 ms | Time to 95% of the energy | Room and noise envelope |
| --- | --- | --- | --- |
| Audizer Snare Dry reference | −19 dB | 130 ms | Decaying dry wires |
| Audizer Snare Gated reference | −5 dB | 283 ms | Gated room |
| Audizer Snare Gated Big reference | −3 dB | 421 ms | Wider, longer gated room |
| Hummingbird Gated Retro | −24 dB | 96 ms | Original synthwave option |
| Hummingbird Noisy Gated Room | −8 dB | 242 ms | Gate closes at 345 ms |
| Hummingbird Wide Stadium Gate | −5 dB | 363 ms | Gate closes at 505 ms |
| Hummingbird Dark Chamber | −8 dB | 284 ms | Dark decay fading through 618 ms |
| Hummingbird Short Bright Plate | −11 dB | 188 ms | Shorter bright tail with a 245 ms cutoff |

Tail levels are stereo RMS relative to the first 60 ms from the same hit’s onset. The decay time and spectral peaks use the measurement method above. In the app, the synthesized Synthwave kit pairs Warm 80s Punch with Noisy Gated Room, 80s Gated Clap, and 80s Sweep Tom. The same expansion also includes jungle, future-bass, dubstep, and boom-bap alternatives, plus a shaker and a wood rim.

## Atonal snares and lane tuning

The **Atonal snares** group uses several distinct sources of attack and texture. Steel Burst uses overlapping inharmonic modes. Bitcrushed Noise holds and quantizes filtered noise. Spring Crack runs an irregular wire strike through dispersive delays. Dry Finger Snap uses a brief contact burst, and Paper Flam puts a louder clap 22 ms after the first snap. Jungle Wire Rattle makes irregular wire contacts with randomized timing. Reverse Gate brings up a reversed room tail behind the dry hit. Tape Slap Room uses low-pass-filtered repeats and a short room. The earlier variants are available in **Earlier synth snares**.

The **Pitch** control in **Kit sounds and levels** transposes each lane by up to 12 semitones in either direction. A sample with an identifiable low tone shows a reference note in its name. For example, A1 with a +3 semitone offset displays C2. Reference notes on gliding or layered hits describe the dominant body or tail. Changing the pitch changes the speed and duration of the one-shot from its next hit. The sequencer still schedules the hit on the same step. Previews use the same tuning.

## Renderer

The kick body is a swept sine with damped partials, a separate head mode, and a short filtered-noise beater. Snares combine several decaying resonances with filtered noise, and the claps use staggered noise bursts. The hats combine inharmonic oscillators with filtered noise. The tom uses phase modulation and a short shell resonance.

Run `node tools/render-drums.mjs` to recreate the 70 bundled synthesized one-shots. The renderer uses only oscillator parameters and random seeds. It renders at 88.2 kHz, filters and downsamples to 44.1 kHz, and writes 16-bit PCM files with short fades and peak headroom. Every waveform in the synthesized set comes from this renderer. The phone plays the resulting WAVs through the existing drum sampler.
