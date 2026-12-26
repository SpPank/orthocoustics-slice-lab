# Orthocoustics Slice Lab: code map

For programmers. What the app does is in [README.md](README.md).

The app is one HTML page with no framework, no bundler and no runtime dependencies. `build.js` assembles it from the
files in `src/` and the data in `data/`.

## Build, run, check

```bash
npm install          # only Prettier (formatting); the app itself needs nothing
npm run build        # node build.js -> index.html, SliceHornLab.html, dist/artifact.html
npm run serve        # node serve.js -> http://localhost:8765/  (PORT=8779 for a second copy with its own storage)
npm test             # the solver, then drawings measured by geom.js, against Hornresp (exports in test/fixtures)
npm run format       # Prettier over every source file (.prettierrc.json: 120 columns, single quotes)
```

Run `npm run format` before committing. The output files (`index.html`, `SliceHornLab.html`) are committed because
GitHub Pages serves `index.html`.

## How the page is put together

`src/template.html` is the page's markup, with placeholders that `build.js` fills in:

| Placeholder | Filled with |
|---|---|
| `/*CSS*/` | `src/style.css` |
| `/*LIB*/` | the data: `window.DRIVER_LIB` (WinISD folder + `data/pe_*.json` + `data/mfr_drivers.json` + compression drivers), `window.HORN_LIB` (`data/horns.json`), `window.DEFAULT_PROJECT` (`data/default_design.json`), `window.NPC_CLIPS` (`data/npc_*.json`) |
| `/*CORE*/` | `src/core.js`, which sets `window.HornCore` |
| `/*GEOM*/` | `src/geom.js`, which sets `window.HornGeom` |
| `/*V3D*/` | `src/view3d.js`, which sets `window.Horn3D` |
| `/*APP*/` | `src/app/*.js`, joined in file-name order inside one function |

The three libraries are independent of the page. `core.js` and `geom.js` also load in Node (`require`), which the tests
use.

| File | What it is |
|---|---|
| `src/core.js` | `HornCore`, the acoustic solver: a Hornresp-style 1-D network of two-ports (ducts, chambers, radiation impedances, drivers including the semi-inductance model), solved one frequency at a time; DSP filters. |
| `src/geom.js` | `HornGeom`, geometry to acoustics: boards and joints, ray-cast cross-sections along each air path, chambers found by flood fill, automatic air paths (`autoPaths`, then `branchPaths`: paths sharing a channel split into a trunk and its branches, a driver's side duct added); `analyse(design)` returns the network `core.js` solves. Path ends that meet (12 mm) are a junction (`P.junc`): the odd one out owns the air there (its end left open, no plane), the others join it at that end, each with its end plane square across its own channel. |
| `src/view3d.js` | `Horn3D`, a plain WebGL view of the cabinet, room and people. |
| `src/app/` | Everything on screen: the editor, charts, room and mic, audio, import and export. See below. |
| `src/style.css` | All the page's styles; colours are CSS variables on `:root`, which `05-view-theme-units.js` reads for the canvases. |

## The app (`src/app/`)

The files are numbered because order matters: `build.js` joins them inside one `(function () { 'use strict'; ... })()`,
so they share one scope and run top to bottom. A function declared in any file can be called from any other (function
declarations are hoisted), but a top-level `const` or `let` exists only once its file has run. Code that runs at load
time must not use a `const` from a later file. Start-up itself (the first solve and draw) is in `29-boot.js`; only the
tour (`30-tour.js`) comes after it.

| File | Holds |
|---|---|
| `00-basics.js` | Shared handles (`HC`, `HG`, `$`, canvases, `LS`), cabinet copies and rotation |
| `01-controls-layout.js` | `UI`, the per-browser preferences |
| `02-library.js` | Driver lookup (`specOf`), driver dimensions, each driver's cone and dust cap (`coneShape`), horns |
| `03-design.js` | `design`, `proj`, undo / redo, curved boards |
| `04-presets.js` | The built-in designs |
| `05-view-theme-units.js` | Viewport transform, theme colours, units |
| `06-simulation.js` | `analyse()`: geometry, solve, DSP, drive level, port noise and port compression |
| `07-auto-tune.js` | Target curve, auto-tune, transient and decay solves |
| `08-tools-snapping.js` | Tools, selection, snapping, hit testing |
| `09-pointer.js` | Mouse and touch input on the drawing |
| `10-joints-keyboard.js` | Context menus, joints, keyboard |
| `11-fiberglass.js` | Stuffing, delete, duplicate |
| `12-change.js` | `changed()`: what runs after every edit |
| `13-drawing.js` | Painting the side view |
| `14-charts-measurements.js` | Charts, REW measurements, smoothing |
| `15-crossover.js` | Passive crossover, `solveCab()` (each driver through its spec sheet's response above 200 Hz: `sheetTable`), legend |
| `16-audio-playback.js` | Pink noise, live audio, Room playback |
| `17-inspector.js` | The side panel |
| `18-driver-picker-files.js` | Driver picker, dialogs, downloads |
| `19-driver-import.js` | Driver import, opening designs, exports |
| `20-side-panel.js` | Side panel splitter and settings |
| `21-viewports-3d.js` | Viewports and the 3-D view |
| `22-command-line.js` | Rhino-style command line (local only) |
| `23-cabinets.js` | Cabinet tabs |
| `24-npcs.js` | NPC mics and acoustic panels |
| `25-microphone.js` | Mic, room, mic points, NPC ears |
| `26-ears.js` | Directivity, head and pinna, reflection images, `micP()` |
| `27-room-gpu.js` | WebGPU room kernels, `respOf()` / `stackSeries()` / `micSeries()` |
| `28-number-drag.js` | Dragging number fields |
| `29-boot.js` | Start-up and `window.SHL`; `FIRST_VISIT` (nothing saved yet: a blank design) |
| `30-tour.js` | The tour: its intro opens with the app; pop-ups that build a box and read its results step by step (`TOUR`, `startTour()`) |
| `31-menus.js` | The View menu, the Edit menu (Undo, Redo, Add a tool, Preferences) and the Preferences window for the shortcut keys (`KEYS` in 08) |
| `32-flat-views.js` | The drawing pane's Top, Bottom, Front and Back views: the model drawn flat from that side. The boards seen edge-on, and the drivers and ports on them, are laid out as a side-view design (`viewDesign`) and edited by the side view's own code with `design` switched to it (`VIEW`; written back by `viewWriteBack` / `viewPartsBack`). Drivers and ports seen end-on are the file's own (`flatHit`, `flatDriverShapes`, `flatMenu`, `placeOnFace`); keys run in the active view (`inActiveView`); a label marked `flat` is typed on the model, the rest on the view's boards. The model in 3-D: boards turned across the width (`p.tw`) and angled side panels (`design.taper`, `HG.sideZ` / `HG.widthAt`), applied by `warp3` / `warpScene`; the flat views draw them slanted and write corner drags back as those angles. Weight-saving holes (`design.holes`: `addHole`, `holeAt`, `dragHole`, `hole3d`; their outline is `HG.holeOutline`) and slats, boards parallel to the side panels (`design.slats`: `addSlat`, `slatAt`, `slat3d`; `HG.widthAt` takes their thickness out of the width) |
| `33-outliner-properties.js` | The side panel under the graph, laid out like Blender's: the Outliner (the project as a tree: select, rename, fold, hide) and the Properties editor (tabs System, Mic, Cabinet, DSP, Object; fold-up panels). The sections are drawn elsewhere and parked in `#legend2` / `#foldHome`; `organizeProps()` moves the open tab's into its panels |
| `34-system-flat.js` … `38-photo.js` | System mode's flat views, the GPU flat and acoustics kernels, the room's physics, the Photo display |
| `39-feet.js` | Feet under a cabinet (`design.feet`, the toolbar's Feet button): sized from its outside volume (`feetOf`), drawn in every 2-D view (`drawFeet`) and in 3-D (`feet3d`); the floor, stacking and physics stand it on them (`feetH`, `feetPts`) |
| `40-mouths.js` | Mouths cut through a side panel (`design.mouths`: `{id, side, pts}`, the outline in the side view): the Mouth tool, drawing (`drawMouths`, in the side and flat views), picking and dragging (`mouthHit`, `mouthDrag`), Properties (`mouthInspector`) and the outlines 3-D cuts out of the side panel (`mouthsOn`). `geom.js` treats an air path ending under one as open (`mouthsOf`, `mouthAt`, `mouthMid`; `autoPaths` starts from its middle), its radiator carrying `mouth: {x, y, side}`, which `radGeo` (25) places on the panel facing across |

Each file starts with a header saying what it holds; inside, sections start with a `// ----` comment.

Long jobs must not hold up the drawing. Room playback (`16-audio-playback.js`) works on a 27,000-frequency grid: its
cabinet solves give the page a turn every 10 ms (`aurYield`), and its FFT stage (`auralIRs`) runs in a Web Worker
built from the same functions' source (`aurWorker`; a page that blocks workers runs it in slices instead). The GPU
room's per-frequency tables are cached per room and grid (`freqTables`, 27), and `hornQ` (26) reuses one table of
directions.

### Main state

| Name | File | What it is |
|---|---|---|
| `design` | 03 | The cabinet on screen: `panels` (boards), `arcs` (curved boards), `drivers`, `paths` (air paths), `fills` (stuffing), `boundaries`, `target`, `pxo` (passive crossover), width `W`, board thickness `t`. Lengths in mm. This is what a design file holds. |
| `proj` | 03 | The project: `cabs` (every cabinet; `design` is the active one), `active`, `mic` (the mic and the room's walls, ceiling and sides), `npcs`, `meas` (imported measurements), `stack`. |
| `UI` | 01 | View preferences kept in localStorage, not in the design. |
| `A` | 06 | The last geometry analysis (`HornGeom.analyse`): board quads, paths, chambers, regions and the acoustic network `A.net`. |
| `R` | 06 | The last solve, one entry per frequency in `R.f`: `spl`, `H` (complex, free field at 1 m), `ze` (impedance), `x` (excursion), `vel` (port velocity) and more; the mic's curve beside them. |
| `T` | 06 | The transient (step, decay) solve, made when a tab needs it. |
| `room` | 25 | The room the mic hears, built from `proj.mic` by `roomUpdate()`: size, surfaces and their absorption, people. |
| `tool`, `sel`, `drag` | 08 | The active tool, the selection, the drag in progress. |
| `NZ` | 16 | Audio playback state (Web Audio context, nodes, mode). |
| `VPS` | 21 | The viewports. |
| `LS` | 00 | localStorage wrapper that never throws; keys start with `shl.`. |

### What happens after an edit

1. An input handler calls `commit()` (03), which pushes an undo snapshot of the state before the edit, changes
   `design`, then calls `changed()` (12). A slider or drag in progress calls `liveChanged()` instead, at most once per
   animation frame.
2. `changed()` brings arcs, drivers and automatic paths up to date, then calls `analyse()` (06):
   `HornGeom.analyse(design)` gives `A`, and `simulate()` solves the network at every frequency (`solveCab()`, 15,
   which includes the passive crossover) to give `R`. DSP and drive level are applied to `R` (`applyDsp`, `scaleR`).
3. The mic and the room: with the mic on, `simulate()` first has the GPU work out the room's paths where WebGPU is
   there (`gpuRoom`, 27; it re-runs `simulate()` when they are ready), then adds them for the mic (`micPAll` /
   `micP`, 26, which do it on the CPU without a GPU). Cabinet and stack
   curves stay free field. `respOf()`, `stackSeries()` and `micSeries()` (27) turn the results into chart curves.
4. The canvases repaint: `draw()` (13) for the drawing, which also syncs the 3-D view (`sync3d`, 21), and
   `drawChart()` (14) for the charts.
5. 400 ms later the project is saved to localStorage (`shl.design`, `shl.project`).

### Port compression (06, `portComp()`)

The solver is linear, so a new power only rescales `R`. Port compression is the one non-linear estimate, made on top
of that: each port loses `Δp = ½ρK·v|v|` at its ends (jet / orifice loss). K is inlet plus exit loss in velocity heads,
from steady-flow minor-loss tables (Idelchik, *Handbook of Hydraulic Resistance*; Crane TP-410): square-cut 1.5
(0.5 + 1.0), flared about 0.3 (0.04 + 0.25); `portEdge()` sets K between them from the bevels at the port's ends,
the same 0–1 measure as the noise limit (`EDGES.K`).
For a sine flow of peak speed V that loss acts as a resistance `R = (4/3π)·ρ·K·V/S` (the fundamental of `v|v|`;
S and V at the port's narrowest point), put in series with the port's radiation through `HC.solveAt(P, f, { rx })`.
V depends on R, so at each frequency the cabinet is solved again a few times, stepping V to the geometric mean of the
speed assumed and the speed that comes out until it changes by under 0.1 %. The loss is the SPL against the linear solve
at the same drive. It is drawn as a dashed "Compressed" curve on the SPL tab once it passes 0.5 dB, and the worst loss
goes in the Air velocity tab's status line. Without `rx` the network is exactly the linear one, so `npm test` and every
other result are unchanged. Only ports count (not horn mouths), only this cabinet, free field. The network has no
leakage or wall losses unless they are set, so the estimate errs high.

## Tests (`test/`)

| File | Run with | Checks |
|---|---|---|
| `validate.js` | `node test/validate.js` | `core.js` against Hornresp exports, given the same numbers |
| `drawn_vs_hornresp.js` | `node test/drawn_vs_hornresp.js` | `geom.js`: horns drawn as boards, measured, against Hornresp (a front-loaded horn three ways, a closed pipe three ways, the horn folded) |
| `dsp_test.js` | node | DSP filter maths |
| `semi_test.js` | node | the semi-inductance driver model |
| `geomtest.js` | node | `geom.js` |
| `vented.js`, `fitvent.js`, `driver_vs_measured.js` | node | vented-box and driver checks |
| `th_study.js`, `th_study2.js` | node | tapped-horn studies |
| `ear_accuracy.js` | node | the ear model against the rigid sphere |
| `room_checks.js` | in the page (see its header) | room, mic, crossover, ears, directivity, absorption, on GPU and CPU |

## Data (`data/`)

Driver tables (`pe_*.json`, `mfr_drivers.json`, `dims_overrides.json`, `profiles.json` traced outlines), horns and
compression drivers (`horns.json`; a coaxial compression driver is type `coax`, listed under Coax in the Size menu: its set is the midrange unit, `hf` the HF unit, `xo` the crossover between them. `geom.js` gives it two diaphragms into one exit and `HornCore.coaxH` feeds each its side of the crossover), the Start from menu's Room sim 6th order project and 18in Tapped Horn (`default_design.json`), NPC motion clips (`npc_*.json`).
`tools/` holds the Python scripts that made some of them.

`driver_curves.json` holds the manufacturers' published response and impedance curves, one driver a line
(`"brand|model|ohms": {fr: [k0, [dB...]] at 1/24 octave from 1000·2^(k0/24) Hz, z: [k0, [Ω...]] at 1/12 octave, ref, src,
how, semi}`); `build.js` attaches them to the library's drivers as `fr` / `zc`, and the semi-inductance voice coil fitted
to the impedance curve as `adv` (off until ticked in the Model panel); the WinISD library's copies of the same drivers are matched by brand and model (spelling aside) and the impedance their Re implies, and get the curves only. The Measurements dialog adds a driver's `fr`
as a measurement (Sheet: …), and `solveCab()` shapes the driver's output with it above 200 Hz (`sheetTable`: the sheet
over the same model on an infinite baffle, gaps in a trace skipped, with its minimum phase). How they were made:

| Tool | What it does |
|---|---|
| `tools/chartdig.py` | reads a curve off a graph image: grid lines, log axes from the grid pattern alone, the curve traced column by column, 1/24-octave resampling, a preview to check |
| `tools/drawdims.py` | basket and magnet sizes read off a traced outline (approximate; only where the motor shows as a flat section) |
| `tools/zfit.py` | fits Leb, Le2, Ke and Rss (Re′ = Re) to an impedance curve with the driver's T/S |
| `tools/merge_driver_data.py` | folds each brand's checked results (`tools/raw/fr/<brand>/`: curves, corrections, outline verdicts, new outlines) into the data files; corrected rows keep the old values in `mfr_check` |
| `tools/extract_profiles.py` | the side outline from a vector technical drawing |

`cone_caps.json` holds each driver's surround, cone and dust cap as its product photos show them (`"brand|model": {so /
sr (the half-roll surround's outer and inner diameters), cone: s / c / d (straight / curved / a shallow spherical dish
with the cap flush in it), cap, ch (dust cap diameter and height, mm), zc (its rim behind the frame's front face), wz / zw
(whizzer), plug / zp (phase plug), vc, src}`); `build.js` attaches it as `cc` to every impedance version and the WinISD
library's copies (`tools/raw/cc/user/`, photos the user sent, wins over the brands). `coneShape()` (02) turns it into the cone's profile, which `driverLocal()` (13) places: the 3-D model
(`drvMesh`, 21) revolves it, so the 2-D slices cut it too, and the side view's wireframe and the end-on rings (32) draw
it. Drivers without an entry get a generic half-roll surround about the Sd radius, a straight cone and a domed cap.

| Tool | What it does |
|---|---|
| `tools/conecap.py` | a photo of the front at an angle: the frame's ellipse (its tilt), rings of the same tilt inside it (dust cap, whizzer, plug), their diameter and depth from the frame's known diameter |
| `tools/conecap_run.py` | the steps around it, brand by brand (`tools/raw/cc/<brand>/`): models, photos (Parts Express, datasheet PDFs, makers' sites), fits and review sheets, picks, depth from a second photo, the check (`tools/conecap_shape.js`: the app's own shape drawn back onto the photo), and the merge into `cone_caps.json`; `tools/raw/cc/BRIEF.md` is the review procedure |
