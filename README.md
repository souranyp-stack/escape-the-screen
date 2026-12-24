# Escape the Screen

An ivory window stands on a dark floor and holds a lagoon. Built with Three.js, TypeScript, GSAP and Vite,
in Claude Code with Claude Opus 5.6.

**▶ Play it live: [souranyp-stack.github.io/escape-the-screen](https://souranyp-stack.github.io/escape-the-screen/)** · the same water on a
booking page: [/resort/](https://souranyp-stack.github.io/escape-the-screen/resort/) · or [let it play by itself](https://souranyp-stack.github.io/escape-the-screen/?story)

![The window on its desk: the lagoon pours out of its open corner and roots climb over the frame](docs/live.webp)

The window holds a photoreal cove whose water is a real simulation. Press
Release, or shake the window hard, and its lower-right corner bends open: the lagoon pours out, falls to the desk and
spreads. Then roots, creepers, moss and ferns climb out over the frame, small silver fish swim in both waters, and one of
them leaps beside the fall. Shake the window for a second and let go, and it shakes back: it knocks twice, has a fit, throws
itself at your pointer and follows it, until its own corner breaks. Three cloth folders
(Tides, Field notes, Charts) hold their papers; they drift in the flood and still open. Reset draws it all back and closes the corner.
Sound is off until you ask for it; then every part of it follows the water.

## Two versions
- **`/`** is the original: the window on the dark desk, with roots, fish, folders and sound.
- **`/resort/`** puts the same water, roots and fish to work on a booking page.

## The water as a hero: `/resort/`
The same water put to work on a page for places people book. The window hangs beside the headline; when the visitor
scrolls, its corner opens, the fall runs down into the next section and carries in three cards (Villas, Dates, Offers).
Roots creep over the sill and hang down towards the cards, fish swim in the pool, and one leaps past the fall (four times
at most). Each card is a link that fills in part of the booking form below it. The page scrolls normally throughout.

- **Without 3D the page is complete.** A still picture, three cards and a working form come first; the 3D loads after
  them. It is not fetched at all with reduced motion, data saving or no WebGL 2.
- **To make it yours:** words, links and card pictures are plain HTML in `resort/index.html`; villas, prices and rules are
  in `src/resort/booking.ts`; colours are at the top of `src/resort/resort.css`. Give the form an `action` and it sends the
  choices to your booking engine; without one it fires a `stay` event with the details and sends nothing.
- **Not yet possible:** putting your own photo behind the glass. The lagoon is a 3D scene, so another place means another
  scene. After changing the window or its wall, run `node scripts/resort.mjs poster` to renew the still pictures.
- **Check it:** `node scripts/resort.mjs check` (or one group: `mouse touch life keys still slow perf`).
- Tidehold is an invented resort. URL options: `?still` shows the page without 3D.

## Run
```bash
npm install
npm run dev        # http://localhost:5178
npm run build      # typecheck, then production build in dist/
npm test           # unit tests
npm run verify     # live input checks in headless, muted Chrome (needs the dev server)
node scripts/perf.mjs    # frame cost; run it alone
node scripts/cold.mjs    # first-visit start time with shader caches defeated
node scripts/water.mjs   # physics checks on the wave solver, read back from the GPU
node scripts/stress.mjs  # 30 s of hard dragging with a real pointer, with frame rate
node scripts/escape.mjs  # break the corner, drag the flood, reset at ten moments (needs the dev server)
node scripts/temper.mjs  # shake it, let go, and see it shake back; run it alone (needs the dev server)
node scripts/life.mjs    # folders in the flood, reset in mid leap, story mode, reduced motion (needs the dev server)
node scripts/sound.mjs   # sound: unlocking, volume, mute, hidden tab, loops, ten cycles; measured in the page, never played
node scripts/reset.mjs   # resets at 13 moments and compares what is left with a page that was never released
node scripts/soundtrack.mjs <out.wav>  # renders the story's sound to a file, silently (needs the dev server)
node scripts/story.mjs <outDir>  # the story as a film strip, played twice to prove it repeats exactly
node scripts/film.mjs <out.mp4> <w:h> [sound.wav]  # films the 20 s shot in 4K60, silently; see below
node scripts/look.mjs    # quick stills and crops at chosen seconds; see the top of the file
node scripts/spill.mjs   # water leaving the lip against water on the desk, read back from the GPU
node scripts/moments.mjs # stills at chosen seconds after Release; see the top of the file
node scripts/profile.mjs # cost of each part of the lagoon
node scripts/crop.mjs    # 100% crops for checking detail
```

The built models and textures are in `public/`. To rebuild them from their sources (about 220 MB, kept out of git):
`node scripts/fetch-assets.mjs`, then the scripts in `scripts/assets/`. The four Tripo models must be downloaded
from the Fil canvas by hand; see [ASSET_REGISTER.md](ASSET_REGISTER.md).

## Film the 20 second shot
With `npm run dev` running and ffmpeg installed. The page is stepped frame by frame, so live speed does not matter; nothing is played aloud.
```bash
mkdir -p films
node scripts/soundtrack.mjs films/wide.wav 1920:1080 1 20
node scripts/film.mjs films/escape-the-screen-16x9-4k60.mp4 1920:1080 films/wide.wav
node scripts/soundtrack.mjs films/tall.wav 1080:1920 1 20
node scripts/film.mjs films/escape-the-screen-9x16-4k60.mp4 1080:1920 films/tall.wav
```
To record it yourself instead, open `http://localhost:5178/?story=20`.

## The cinematic film
47 seconds, thirteen shots with short lines of text over the picture, 3840x2160 at 60 frames a second, filling the whole 16:9 frame. `scripts/cinema` frees the page's camera and films the
live scene: `lens.js` is the camera (focus and motion blur come from many renders per frame, through the lens and over the shutter time),
`shots.js` the camera paths, slow motion, the texts and the hand that shakes the window (the film tilts and throws it farther than the page lets a visitor), `words.js` the lettering, `score.mjs` the sound (the page's own recordings and a small synthesised score). Pictures: `docs/film`.
```sh
node scripts/cinema/film.mjs films/shots still     # four stills of every shot, about 10 s each; `draft` gives small moving versions
node scripts/cinema/film.mjs films/shots final     # everything in 4K, about 50 minutes. Add 8 or 1b,8b to film only those; check the frame counts after
node scripts/cinema/score.mjs films/raw.wav && sh scripts/cinema/master.sh films/raw.wav films/mix.wav
sh scripts/cinema/cut.sh films/shots films/mix.wav films/escape-the-screen-cinematic-4k60.mp4
```
Leave the source files alone while it films: the dev server reloads the page when one changes. Nothing here makes a sound.

## Controls
| Action | Pointer or touch | Keyboard |
|---|---|---|
| Move the window | drag it anywhere | Tab to it, arrow keys (Shift = further), Home centres |
| Let the water out | Release, or keep shaking the window hard (about three seconds) | `R` |
| Make it shake back | shake it hard for a second, then let go; take hold of it to calm it | any arrow key on the window calms it |
| Reset | round arrow | `0` or `Esc` |
| Play the whole story; again to stop | touch or press anything to take over | `S` |
| Sound on/off (off at first, remembered) | tide marks | `M` |
| Volume (remembered) | drag along the grille; on a phone, hold the sound button and slide | `-` and `+` |
| Open a folder | click or tap | Tab, Enter |

## The window's temper
`src/core/temper.ts` decides when the window takes offence (three hard jolts, then 0.9 s of peace) and where it throws itself; the
times of each beat are in `TEMPER` at the top. The spring, the water and the corner are the same ones a hand works on. With the corner
already open it only stirs. It never happens with reduced motion or during the story. A page cannot move the visitor's own pointer, so the
window goes to the pointer instead. The knock's low note is made in `src/audio/sounds.ts`; the rest are the existing sounds.

## Download size
Phones, and anyone with data saving on, get the lighter copies in `public/lite/`: 5.5 MB in all, against 23 MB for computers and
tablets. At phone size the picture looks the same. The rule is `lightAssets` in `src/core/quality.ts`; `?assets=lite|full` overrides it.

## URL options
`?story` (plays release to reset by itself, no pointer shown), `?story=loop` (over and over),
`?story=20` (the 20 second shot),
`?quality=high|medium|low`, `?dpr=2` (1920x1080 at 2 gives true 3840x2160), `?nowebgl` (fallback),
`?debug` (exposes `__ets`), `?debug=hits` (outlines hit areas), `?manual` (no loop; step with `__ets.advance(dt)`).

## Licences and gaps
Poly Haven scans are CC0 and both typefaces are SIL OFL 1.1. The rock and trunk models (Tripo) and the sounds (ElevenLabs) were generated through Fil and
fall under those services' terms; check them before selling the piece. Details: [ASSET_REGISTER.md](ASSET_REGISTER.md).
Not tested: a real phone, Safari, Firefox, a screen reader, and the sound by ear. It needs WebGL 2; without it a still picture is shown.

## Where things are
`src/core` layout, camera, clock, quality, states · `src/world` lagoon, desktop, frame, folders ·
`src/interaction` window physics and dragging · `src/audio` mixer and live sound · `src/ui` accessible controls.
Where everything came from: [ASSET_REGISTER.md](ASSET_REGISTER.md).
