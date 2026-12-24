# Asset register

Stage 01 used no outside assets. Stage 02 added CC0 scans from Poly Haven and four paid models made with Tripo through Fil,
both approved first. Stage 05 added nothing from outside.
Stage 06 added sounds made with ElevenLabs through Fil, approved first. Stage 07 added nothing from outside. Downloaded sources sit in `assets-src/` (not in git); what ships is in `public/`.

## In use
| Asset | Source | Licence | Changes |
|---|---|---|---|
| Window, latch, buttons, folders, studio | modelled in code, `src/world` | original | |
| Terrain, water, waves, caustics, foam | written in code: `terrain.ts`, `lagoonShaders.ts`, `scripts/assets/water.mjs` | original | |
| Palm fronds, bushes, grass, roots, vines, distant palm trunks | grown in code: `src/world/flora.ts` | original | |
| Roots and creepers over the frame, moss cushions, silver fish, splash | grown or modelled in code: `src/core/roots.ts`, `src/world/roots.ts`, `greenery.ts`, `wildlife.ts` | original | bark, leaves and fern reuse the scans below |
| Icons, `public/icon.svg` | drawn in code | original | |
| `public/poster.webp` | screenshot of this app | original | shown only without WebGL 2 |
| Newsreader Variable | npm `@fontsource-variable/newsreader` | SIL OFL 1.1 | none, served locally |
| Instrument Sans Variable | npm `@fontsource-variable/instrument-sans` | SIL OFL 1.1 | none, served locally |
| Tone curve | formula published by Khronos (PBR Neutral) | open specification | re-implemented to match three.js |

## Lighter copies, for `/resort/` and for phones
`public/lite/` holds the same models and maps as above, reduced by `scripts/assets/lite.mjs` (5.0 MB). `public/resort/` holds
crops and stills of our own renders (`scripts/resort.mjs poster`). Nothing new was downloaded or generated; the sources and
licences are those listed here.

## Poly Haven scans (CC0, no attribution needed)
Page for each: `https://polyhaven.com/a/<name>`. Fetched by `scripts/fetch-assets.mjs`.

| Name | Used for | Changes |
|---|---|---|
| `rock_boulder_dry` | fine grain on all rock | packed to WebP: normal and brightness in one picture |
| `dense_sand`, `aerial_beach_01` | sand grain and ripples | resized, normal and roughness packed together |
| `palm_tree_bark` | roots, vines, distant trunks | resized and packed |
| `kloofendal_48d_partly_cloudy_puresky` | sky, clouds and their light on the water | cropped to the part in view |
| `potted_plant_02` | heart-leaved climber by the glass | pot removed; leaf masks merged; simplified and compressed |
| `fern_02`, `weed_plant_02`, `shrub_03` | undergrowth | leaf masks merged; simplified and compressed |
| `rock_moss_set_01`, `dry_branches_medium_01` | loose stones, driftwood | simplified and compressed |

Also downloaded, not shipped: `marble_cliff_05`, `damp_beach_sand`, `shrub_01`, `shrub_04`, `nettle_plant`, `namaqualand_boulder_04/05/06`.

## Generated with Tripo 3.1 through Fil (paid)
Use is under Fil's and Tripo's terms for the account that made them; check those before selling the piece.

| Shipped file | Detail | Credits | Changes |
|---|---|---|---|
| `cliff.glb`, `cliff-lo.glb` | detailed | 42 | 1.47M to 90k and 32k triangles, WebP, meshopt |
| `arch.glb` | detailed | 42 | 1.50M to 60k triangles, WebP, meshopt |
| `boulders.glb`, `boulders-lo.glb` | ultra | 62 | cut to 45k and 8k triangles, WebP, meshopt |
| `trunk.glb` | ultra | 62 | cut to 70k triangles, WebP, meshopt |

Source pictures cost 40 credits. Total 248 of the approved 500. An ultra cliff and arch failed at Tripo and were refunded.
Two source pictures used crops of the kit's reference image as a style guide.

## Sounds generated with ElevenLabs Sound Effects through Fil (paid)
Same private canvas as the models. 22 takes, 47 of the approved 100 credits, 22 December 2026. They are generated, not field recordings. Use is under
Fil's and ElevenLabs' terms for the account that made them; check those before selling the piece. `scripts/assets/audio.mjs` cuts, filters,
loops and levels them into `public/audio` (18 MP3 files). The low note of the window's knock is not a file: `src/audio/sounds.ts` computes it.

| Files | Made from | Changes |
|---|---|---|
| `shore`, `breeze`, `fall`, `trickle`, `slosh` | Shore bed, Breeze bed, Waterfall full, Thin B, Slosh bed | low rumble removed, folded into seamless loops, levelled |
| `latch`, `seal`, `creak`, `tick`, `roots`, `drain` | Latch, Seal, Strain B, Strain C, Roots B, Drain away | cut, mono, levelled |
| `breach`, `spill` | Breach C, Breach B | bucket ring at 378 Hz notched out |
| `lap1` to `lap3`, `splash1`, `splash2` | Lap A to C, Fish splash A and B | cut, mono, levelled |

Not used: Breach rush (clipped), Frame strain (only ticks), Roots creep and Waterfall thin (too faint).

## Kit assets: inspected, replaced
| Asset | What I found | Plan |
|---|---|---|
| `limestone_01-03.glb` | 1,152 triangles each, no UVs. Rippled ellipsoids; no strata, cracks or pores | replaced in 02 |
| `palm_tree.glb` | 23 meshes, flat leaflets, no UVs, smooth trunk | replaced in 02 |
| `sand_island.glb` | rippled ellipsoid | already replaced by the terrain height field |
| `creeping_root.glb` | single 1,092-triangle tube | not used; roots are grown in code |
| `silver_fish.glb` | ellipsoid with 3 triangles of fin | not used; fish are made in code |
| `limestone_*`, `palm_bark_*`, `sand_*` 2K maps | procedural noise. Limestone shows terraced contour bands, bark is parallel stripes. Not photographic; 11 MB normal maps | replaced in 02 |
| 4 WAV files | mono, 24 kHz, filtered noise, peaks at -6.6 dB. Measured, never played | not used; replaced in 06 |
| `escape-the-screen-keyframe.png` | 1672 px wide concept image | art direction only, never shown |

## Desk folders
`public/folders/arch.webp` and `cove.webp` are crops of this project's own renders (`public/resort/villas.webp`, `dates.webp`). Cloth, foil, papers, map and
pressed fern are drawn in code (`src/world/folderArt.ts`). Nothing was downloaded or generated with a paid tool.
