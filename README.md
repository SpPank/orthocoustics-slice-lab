# Orthocoustics Slice Lab

**Draw a subwoofer or horn cabinet in 2-D from flat boards and see how it will sound.** Orthocoustics Slice Lab is a browser app for designing folded horns, tapped horns, transmission lines, vented and sealed boxes from ¾" birch or MDF "slices". You draw the side view, set the cabinet width, drop in a driver, and it simulates the result with the same 1-D acoustic model as [Hornresp](https://www.hornresp.net/): frequency response, impedance, excursion, group delay, step response, decay and more.

**▶ Open the app:** https://sppank.github.io/orthocoustics-slice-lab/

Nothing to install. It's one self-contained HTML page that runs entirely in your browser, works offline once loaded, and keeps your work in the browser's own storage.

**Version 0.1.** What changed in this update: [UPDATE.md](UPDATE.md).

---

## Quick start

1. **Open the app.** It starts with the default project: an 18" tapped horn on a B&C 18DS115.
2. **Change the driver** with the search box at the top (press **/**), the **Brand** and **Size** menus (**HF** lists compression drivers and tweeters, **Coax** coaxial compression drivers and coaxial or triaxial cones, **PR** passive radiators), or **Import driver…** to add your own.
3. **Edit the cabinet** on the left. Drag board ends, middles or sides; the SPL curve on the right updates as you go.
4. **Read the result** on the chart tabs (SPL, Impedance, Excursion…) and in the **Properties** tab's Results.
5. **Save it.** **File → Download design (.json)** downloads your project; **File → Open** loads it back. Your current design is also kept automatically in this browser.

To start something new, pick a preset from the **File** menu:

| Preset | What it is |
|---|---|
| **Room Mode 1** | A whole project, opened in System mode: a 2-way top (two 15" woofers and a 1.4" horn, flown in two copies) over six 21" passive-radiator subs, in a 50 × 34'7" × 12' room with a back-wall panel, a ceiling cloud and two corner bass traps, heard by an NPC at the mic. |
| **18in Tapped Horn** | Our own 18" tapped horn (B&C 18DS115). |
| **18" tapped horn (Speaker Box Maker)** | Traced from Speaker Box Maker's published SketchUp views. |
| **1850 folded horn (Rog Mogale)** | Traced from the published side view. |
| **SKRAM 21" (Josh Ricci)** | Josh Ricci's single-21" sub (B&C 21DS115), from his panel layout and 3-D model. Windowed braces and the three vent dividers are left out; the model's vent tuning comes out at about 32 Hz against the published 29.5 Hz with all vents open. |
| **Skhorn 2×21" (Josh Ricci)** | Josh Ricci's dual-opposed 21" sub (2 × B&C 21DS115), sliced from his 3-D model: the drivers fire into a shared wedge throat that turns out to a horn mouth at each end of the front, and each rear chamber has a 3" slot vent. The model's vent tuning comes out at 28.6 Hz against the published 29 Hz (all vents open). |
| **BC118 (All_1)** | All_1's one-driver half of Tom Danley's BC218 (B&C 18SW115, 1500 × 750 × 750 mm), from the dimensioned side view in his diyAudio thread. The driver fires into a 28 mm compression slot that folds back on itself before expanding to the mouth; the real cab's "half-moon" exit can't be drawn in 2-D, so the mouth is the plain right face. Simulates −3 dB at 27 Hz (his target: 28 Hz). |
| **Super Scooper 18" (Rog Mogale)** | Mogale's 18" rear-loaded scoop horn (Precision Devices PD.1850), rebuilt board by board from his [speakerplans.com drawings](https://www.speakerplans.com/index.php?id=18superscooper) (side view, panel lengths, flare angles, mitre angles): 760 × 1220 × 636 mm (600 inside), baffle set back 36 mm, chamber wall with its two-piece hook, 3° and 14° flares round the wedge, two 45° deflectors and the 550 mm-radius scoop as one curved board, with each joint cut as he draws it. Simulates −3 dB at 38 Hz (his cutoff: 38 Hz). Use a ~30 Hz high-pass. Braces are left out. |
| **Super Scooper 21" (Rog Mogale)** | The 21" version (PD.2150) from its own drawing, same construction: 798 × 1320 × 636 mm (600 inside), 2° and 12° flares, 574 mm-radius scoop. Simulates −3 dB at 38 Hz (his cutoff: 35 Hz). |
| **186 Horn (Rog Mogale)** | The same folded-horn cabinet as the 1850, with the PD 186 it was drawn for (the PD 1850 is his "extreme SPL" option). |
| **HD 15 Horn (Rog Mogale)** | Compact 15" horn for stacks of 6+ (Eminence Kappa Pro-15LF2), 618 × 578 mm side, front fully open as the mouth; the curved former is one flat 45° board. |
| **S21HL (B&C Speakers)** | B&C's horn-loaded 21" (21DS115 4 Ω), from their 1:5 plan DXF: 1000 × 1000 × 800 mm, a 205 L rear chamber with the horn wrapped round it to a 946 × 764 mm mouth, B&C's DSP loaded; simulates −3 dB at 36 Hz. |
| **S218BP (B&C Speakers)** | B&C's 2 × 18DS115 6th-order bandpass, from the routed grooves in their base-panel DXF (top view, 1200 × 800, 520 high, 15 mm): each driver fires into a narrow front chamber vented by a side port at the front corner, both magnets share a 276 L rear chamber vented by the centre hourglass port. Paths drawn by hand. B&C's DSP loaded; simulates −3 dB at 33 Hz (B&C ≈31 Hz). B&C's small "mandatory" slots in the mid-port walls aren't modelled. |
| **X1 (Rog Mogale)** | 6th-order bandpass for one 18", 800 × 770 × 606 mm, read as: driver under a slanted baffle firing into an upper chamber that vents along a full-width top slot, lower chamber vented by the bottom slot. Drawn for a P.Audio SD-18 (not in the library; B&C 18SW115 used). It simulates −3 dB at 47 Hz against Mogale's 31 Hz, so the slot reading may be off. |
| **S12BP (B&C Speakers)** | B&C's 6th-order bandpass for one 12", drawn from their top view (450 × 650, 400 high, 15 mm ply), with B&C's DSP settings loaded. B&C specify the 12BG76; our library's closest is the 12BG100. |
| **G Sub 2×18" (Rog Mogale)** | Dual-18" vented box (2 × PD 186), 536 × 1100 × 670 mm with a 464 × 120 slot port; −3 dB at 35 Hz (his 36.9 Hz). |

The traced designs are approximations for simulation. Build from each designer's own plans.

---

## Drawing the cabinet

The left side is the cabinet's **side view**. Every line you draw is a board with real thickness (set in **Design → Board thickness**, 18 mm by default). The cabinet's **width** (how far the drawing extends into the screen) is typed in the line at the bottom of the drawing, as the cabinet's outside width (with several cabinets or a room it is also the **Width** slider in the **System** tab). The **O** button at the end of each 2-D view's size row (orthogonal slice) opens a vertical slider: where that view cuts the cabinet along the axis it looks down (the side view across the width, Top / Bottom up the height, Front / Back along the depth). Over the slider a box beside the knob shows the slice's distance in from the side nearest you (the top from above, the front from the front); type a distance there to put the slice exactly. Holes in boards or slats outside the slice aren't drawn. A **middle-button drag** in the view does the same as the slider: up and down moves the slice, to the left thickens it. Boards the slice misses show as wireframes. In the side view the slice also sets what you can pick: a click, a box selection or a corner handle takes only the boards, slats (anywhere on a slat's face), their holes and round ports the slice or its thickness takes in. Drag the slider's knob to the left as well and the slice thickens (the slider's own height to the left takes in the whole cabinet), shown as a blue band on the track either side of the knob: only what lies within it is filled (the parts of boards ghosted, of drivers solid), but the board facing you (the top from above, the baffle from the front) stays a wireframe; a click anywhere else puts the slider away, a double-click on the knob (or on **O**) goes back to the default, the middle unless you right-click the knob → **Set as default** (**Set default to middle** undoes it). The slider is labelled **W**, **H** or **D**; double-click the letter to lock that size (the slider goes grey and the box can't be typed in), again to unlock it. A 3-D view has an **O** in its corner too: its slider cuts the model away from the camera, every face drawn at the bottom, only the edges at the top, the faces nearest the camera going first; drag its knob to the left (or **middle-drag** the view: up and down cuts, to the left thickens) and the faces either side of the cut show ghosted, the same share of the way toward the camera and away from it (over what would be solid) (double-click **O**: all solid again). Every 2-D view shows the true section of the cabinet at its slice: the boards, side panels, drivers and ports as built in 3-D, cut by that plane and filled (a driver's cone and basket as lines). Double-click the sizes to read them inside instead (the overall dimension lines too; the box doesn't change); it is back to outside whenever the app opens, a preset loads or a project starts. It runs from the biggest driver's frame + 1" up to 2 × the frame, and a new design starts one driver size up (a 12" driver gets 15"). Changing to a driver that doesn't fit moves the width into range.

**Angles in 3-D.** In the Top, Bottom, Front and Back views, drag a corner or a board's end as in the side view: a side panel angles (the cabinet narrows front to back from above, or bottom to top from the front) and the cabinet stays centred on its place across the room (one slid off it by an older version is put back on it as it opens); drag a side panel's end along it and it runs on past the boards (a side panel taller or deeper than the box), and back again, and a board seen edge-on turns across the width (a baffle angled from above, a shelf tilted from the front). Pull a board's end in from its side panel (a shelf from the front, an upright from above) and it stops there, part of the width: in the sim the air runs round it, like a brace; drag it back to the side panel and it runs the whole width again. A board drawn there short of the side panels is that wide from the start. A line drawn along the view (up and down in Front or Back, front to back in Top or Bottom) is a **slat**: a board parallel to the side panels, as a vent's dividers or a brace; **Properties** sets where it stands across, its thickness and its box (Front, Back, Bottom, Top), and from the side its outline shows dashed and the Hole tool cuts its windows. Right-click a slat (in the side view, or edge-on in Top, Bottom, Front or Back) for a **Dado** in each board one of its edges butts against: that edge then sits half the board's thickness into it (click again to take it out); **Delete slat** is there too. A slat can also have any outline from the side (`poly` in the project: a brace with a slanted or stepped edge, as a cut sheet draws it): it is drawn, picked, simulated, built in 3-D and cut by the slices by that outline, and Properties' Front, Back, Bottom and Top move the corners on that edge. A slat takes its thickness out of the width where it stands (less its holes), so vent areas and volumes drop as they should. A selected board's **Tilt** sets its turn by number; a side panel selected in those views shows its **Angle, top** and **Angle, front**. The side view stays the slice through the middle of the width. The sim takes the width where each bit of air is, so volumes and duct areas are exact for angled side panels; a turned board counts where it crosses the middle.

Width feeds straight into the simulation: every air-path area (throat, mouth, ports) and every chamber volume is its side-view size × the width. The line under the slider shows the throat and mouth areas live. The response usually moves by only a dB or two, mostly around the low hump and in the ripple, because the resonances are set by path *length*, not area. To make that visible, the curve from before you touched the slider stays on the chart as a dashed **Before** line, with the biggest difference written under the slider. Any other edit (or **Clear before**) removes it.

### Copies side by side

**Copies** (above the width slider) repeats the cabinet side by side across its width, the 3-D view's X axis: the cabinet itself stays where it is and the extra copies are added toward the right-hand wall (as you face the speakers from the mic); **gap** sets the space between neighbours (0 = touching). The line beside it gives the row's total width and the centre-to-centre spacing. Each copy is driven like the original. With the mic on, each is heard from its own position (distance, arrival time and room reflections), so a row's comb filtering and spacing show up; with the mic off they add in phase (+6 dB per doubling) in System mode; in Cabinet mode the graph is the cabinet alone, one copy. Mutual coupling between the boxes isn't modelled. The room's side-wall limits allow for the whole row. Each cabinet tab has its own copies and gap.

### Tilt and pan

**Tilt** (beside Copies) tips the whole row about each copy's own centre, about the across-width axis (+ raises the front, the side facing the mic). **Set** (Position) keeps every cabinet's copies where they are now (X, Y, Z, pan, tilt, roll and X All, a dragged or physics-moved place included) as their home; **Reset** puts them back there (never Set: pan, tilt and roll back to 0). **Pan** is set **per copy** (Pan 1, 2, …): each copy turns about the vertical through its own centre, after the tilt (+ swings its front toward the right-hand wall as you face the speakers from the mic), so a pair can be toed in (+20° / −20°) or splayed. Every mouth, port and cone moves with its copy, so the mic hears the new distances, timing and reflections; the mic itself stays where it is. The 3-D view shows it; the side view stays upright so the cabinet can still be edited. Older designs' single "turn" becomes every copy's pan. Sources still radiate equally in all directions, so a pan mostly changes the room reflections and arrival times, not the direct level.

### The 3-D view

Click a view's name (top left) and pick **Drawing + Perspective** for a 3-D view beside the drawing: the boards extruded across the cabinet width, the two side panels and the drivers with their cutouts. It follows the drawing as you edit. The app opens on the drawing alone.

- **Drag** rotates it, **Shift** + drag pans, **Ctrl** + drag zooms, and the wheel zooms.
- **Click a board** in it to select that board in the drawing as well.
- **Drag a view's name tab** (Side view or Perspective) onto the other view and drop it on that view's left, right, top or bottom half to put it there: side by side or stacked, either one first. Drag the **line between the two views** to resize them (double-click it to go back to 60 / 40); the arrangement and the size are remembered.
- **Click a viewport's name** (top-left of each view) for Top / Front / Right / Left / Back views, and a 4-viewport layout (Top, Perspective, Front, drawing). **Double-click** the name to maximise that viewport, and again to restore.

With the mic on, the 3-D view also shows the room the mic hears: the floor, ceiling, back wall and side walls as faint see-through slabs (open at the front, running 1.5 m past the mic), and the mic as a small orange block on a stand, at its real height and sideways position. They follow every room and mic setting. The camera still frames the cabinets; zoom out to see the whole room.

The side panels are drawn as the outline around all the boards, so a cabinet whose profile has a notch in it shows a filled-in side.

### Dragging numbers (TouchDesigner style)

Every number box in the app (filters, PEQs, width, power, driver parameters, delay, wall gap…) can be dragged as well as typed:

- **Drag left / right on the number** to slide it. Hold **Shift** for 10× finer steps, **Ctrl** for 10× coarser. The step follows the number's decimals (small whole numbers such as a Q of 3 slide in tenths).
- **Middle-button drag** (or **Alt + drag**) on a distance or an angle opens the value ladder starting on an **inch** (a **centimetre** in metric) or a **degree**, so a straight sideways drag moves it by that; up or down picks another step first. The ft'in" boxes (X / Y / Z Position, Up, Back, the room's sizes) offer **ft / in** (metric: **m / 0.1 / 0.01 m**), and show whole inches (centimetres in metric) to keep the boxes short; angles in System mode **1° / 0.1°**. A left-right arrow shows while a value is dragged. **Mic pan** has a box to type its angle in too.
- **Middle-button drag** on any other number (or **Alt + drag**, or **hold the left button still for a second** on any) opens the **value ladder**: move up or down to pick the step (1000 … 0.001; lengths 12 / 1 / 0.1 / 0.01 in inches and 1000 / 100 / 10 / 1 in mm; angles 15 / 10 / 5 / 1°). As soon as you move sideways the step locks, the ladder hides and the pointer stays put until you let go, so the value keeps following your hand however far you move.
- The curves follow live while you drag, and a whole drag is one **Undo**. A plain click still puts the cursor in the box for typing.

### Tools (left toolbar)

The keys below are the defaults. **Edit → Preferences** (Ctrl+, or ⌘+,) changes any of them: click a key, then press the new one. Drag a tool there to move its button on the toolbar; each key stays with its place, so a tool takes the key of the place you drop it in. Preferences closes when you click outside it. The **Edit** menu (top left, beside **File**) also has Undo, Redo and **Add**, which picks any of the tools. The **View** menu beside it has:

- **Drawing window:** Zoom to fit, 2-D or 3-D, the grid unit, the cabinet's **Overall dimensions** on or off, and the layout (drawing only, with the 3-D view, or 4 viewports). Every viewport is the same: pick any view from its name. The 2-D views (Left, Right, Top, Bottom, Front, Back) are the drawing, edited the same way in each (Board tool included: a board drawn across the width in Front or Top is a shelf or an upright of the model), with its own zoom, sizes and slider, and the air, fiberglass, drivers, cutouts with their flares, round ports and see-through walls drawn as in the side view; Perspective and Orthographic are the 3-D view, which shows the corners and joints set in the Top and Front views too. Its floor grid (System mode, with the mic on) covers the room's floor outline: its length, width and each wall's turn, whether or not the walls are switched on (each line cut off at the outline). Without a room it covers the area holding the objects and half as big again. The 3-D view draws every board solid, whichever 2-D view you used; its **O** slider cuts it away to see inside (Side panels → Hidden leaves the side panels out). A 2-D view leaves out the boards it looks straight at, as the side view leaves out the side panels.
- **Views:** in 2-D, Left, Right, Top, Bottom, Front and Back; in 3-D, Perspective and Orthographic. Left and Right are the side view you draw in. Top, Bottom, Front and Back show the cabinet flat from that side, and the boards you see edge-on there (the side panels and the boards crossing the view) edit exactly as in the side view: drag one to move it (a side panel: the width; the boards joined to it follow), round over or chamfer its corners, right-click a corner for its joint, select one to type its lengths. Drivers and round ports work there as in the side view too: drop one (from the driver list, or with the Driver or port tool) on a board you see face-on or edge-on, drag it along its board and across the width, right-click it for its menu, type its distances, and Delete, Ctrl+D, F and the arrow keys act on it. Box, curved board, air path and fiberglass draw the side section, so they stay in the side view. The status line's slider sets the size into the screen: the width in the side view, the height from above or below, the depth from the front or back. (Joint styles and the side panels' corners show in these views; the 3-D view still draws the side panels square over the boards' ends.)
- **Side panel:** which tabs the side panel shows (Graph, Outliner, DSP, Properties, System, Mic). The **×** on a tab closes it, and ticking it here brings it back.

The **Mode** switch in the top bar, beside View, picks what the app is for:

- **Cabinet:** one cabinet.
- **System:** cabinets in a stack, with **+ Cabinet**. **Shift + left-drag** in any view, 2-D or 3-D, box-selects cabinets (left to right: those wholly inside, right to left: those it touches; Ctrl takes away; Shift + click picks one more; in 3-D a left-drag turns the view; a middle-drag slides any view, 2-D or 3-D); Edit → Preferences → **Selection box** switches it to a **right-drag** (then Shift adds). The ones picked move together. The Cabinet panel's **Position** sub-tab: the place row (X, Y, Z, Pan, Tilt), **+ Copy**, the copies' Across gap, then **X All** (the whole cabinet across the room; **Center** puts it in the middle), **Z All** (its back forward of the back wall, 0 touching it), **Installation** and **Y All** (its bottom, feet included, above the floor or the cabinet below); the All sliders move every copy, and every cabinet picked with it. The place row reads **X Position**, **Y Position** (its bottom, its feet's when it has them, above the floor or the cabinet below), **Z Position** (+ forward, toward the listening side), **Pan** and **Tilt**. **X Position** is where the cabinet, or the copy picked, stands across the room from its centre (ft'in" in imperial, metres to 0.01 in metric; − toward the left-hand wall); with several picked it shows their average and moves them all by as much. It stops at the side walls (when on) and at the cabinet's other copies. A **cardioid** mic faces straight at the back wall, square to it wherever it is (moving it doesn't turn it), then turned by **Mic pan**. **Sweet-Spot** (beside Mic pan) puts the mic where it makes an equilateral triangle with the two cabinets (or copies) nearest the back wall's corners, measured to their front faces, out into the room, and pans it to face the middle between them; its height stays. The **SPL** and **Group delay** graphs here are the system's: every cabinet in its own colour (by its place in the project), **System Sum** (every cabinet added at the sweet spot, the direct sound only, as an omni mic in free air: the same whatever the mic, its place or the room, and whether SPL at Mic is on), the mics, the same whichever cabinet you pick. The graphs about one cabinet (Impedance, Excursion and the rest) show the one picked; its target, unfiltered and compressed curves are Cabinet mode's.
- **Room:** acoustics and the room, with **+ Panel** and **+ NPC Mic**.

| Key | Tool | What it does |
|---|---|---|
| **1** | Select | Drag a board's **end** (joined ends follow; hold **Shift** for that end only), its **middle** to move it, or **between** to slide it sideways (a moved board's faces snap onto other boards' faces). Shift-drag box-selects. **Del** deletes. |
| **2** | Board | Click-drag (or click, click) to draw a board. Snaps to corners, faces and the grid. **X** switches which face you draw on; **Shift** frees the angle. Clicking a driver selects it and switches to Select. |
| **3** | Box | Drag the outside corners; four boards are placed inside that outline. Or point at a board (it is outlined) and drag away from it: three more boards make a box on it. The two square to it cap its ends (an upright baffle gets a top and bottom over its ends), and the inside depth locks to the grid. A selected board shows its outside length and its inside length (between the boards that meet its ends); click either to type a new one. On a side of a square box (a board up to half a degree off true still counts) the far board moves and the others stretch to it. |
| **4** | Acoustically transparent wall | Draws a board like **2** that sound passes straight through: a **speaker grille**, or the fabric face of an acoustic panel. It closes the outline but the acoustics ignore it. Line it with the Fiberglass tool. Any board can also be switched in its **Material** setting. |
| **5** | Curved board | Bent-ply arc: click the start, click the end, then move to bend it and click. Drag its square end handles or round bend handle to reshape it; select it for an exact radius, "bend the other way", or "make it straight". It's simulated as short straight pieces, and the cut list gives its bent length, radius and ply layers. |
| **6** | Air path | Click through the middle of the channel from the closed end/throat to the mouth, then Enter or double-click. Usually not needed: paths are found automatically. |
| **7** | Fiberglass | Click **inside a chamber** to fill it, or **on a board** to line it (the lining goes on the face with air behind it, stopping 1" short of each inside corner and of the side panels; drag its ends to change that). Select one to set its amount (fill, %) or thickness (lining) and its **density in kg/m³**; **Shift-click** more linings to set them all at once. Del removes them. Resizing the box (any of its three sizes) resizes the linings with it: an edge near a corner keeps its gap, the rest moves in proportion. See *Fiberglass* below. |
| **8** | Round port | Press on a board and drag to draw a round port: how far you go along the board sets its **diameter**, how far out from it its **length** (both on the grid, the size shown as you go); the tube goes to the side you drag to, its open end flush with the other face. A plain click puts a 4" × 8" one (on the board itself it opens out of the front). Drag a port along the board to move it, or across it to turn it round. Select it to set its **diameter** and **length** (type them, or drag them: its inner end for the length, never shorter than the board is thick; either wall for the diameter) and its **count** (tubes side by side across the width). Each end can be **flared** like a board's corner: drag a corner of the selected tube's bore at that end (the cursor turns to a diagonal arrow) to size the flare (or type it), double-click it to switch round / straight. A bigger flare raises its chuffing limit, as round-overs do for a slot. In the **Top / Bottom / Front / Back** views the port shows too (a circle where you look into it, its walls side-on otherwise) with the same edits. It tunes the chamber it reaches into (fb shows in its properties), its own volume comes out of that chamber, and the Air velocity graph checks it by its diameter. |
| | Hole | Click a board (in the side view, or one seen face-on in Top, Bottom, Front or Back) or a slat (from the side) to cut a 3" round weight-saving hole through it. Select it to drag it, or one of its four corners (drag a red corner curve in or out to set that corner's rounding), anywhere 1" or more inside the board's edges; **Properties** sets its **Width**, **Height** and the rounding of all four **Corners** or each one (**1**–**4**, numbered by its corners). The air passes through it: a hole the middle of the width passes through opens the board there (the air either side is one chamber, and the slices show the gap); any other is a port of its area in the sim, the board's thickness long. |
| **H** | Fit | Zoom to fit. Wheel zooms; in a 2-D view a drag on empty space or Space-drag pans, right-drag draws a selection box (Shift + right-drag: the boards' ends and the paths' corners inside it, then drag one to move them all), middle-drag moves the slice. **Ctrl-click** anything (in any 2-D or 3-D view) to add it to the selection, or take it out if it's already in. |
| **9** | Automatic air paths | Turns finding the air paths automatically on or off. |
| **0** | Centre paths | Centres every path in its channel. |
| **-** | 3-D view | Shows or hides the 3-D view beside the drawing. |
| **=** | Align | On by default. While you draw a board (its start and its end) or drag a board's end, the end snaps flush with another board's front or back face within 10 px (the inside or outside face of the baffle, say), shown by a dotted red guide. Press **=** or click it to turn it off. |
| | Feet | Puts four round feet under the cabinet, or takes them off. Each is 0.2" across and 0.1" tall per ft³ of the box's outside volume (a 10 ft³ box: 2" across, 1" tall), its edge one diameter in from both sides of its corner, and they resize with the box. Click a foot (in any 2-D view, in 3-D, or Feet in the Outliner) to select them: set their **Diameter**, **Height** and distance **From corners** in Properties (blank: sized from the box again), or Del to take them off. The cabinet stands on them: on the floor line, on the cabinet below it, and in the room. No key until you give it one in Edit → Preferences. |
| **?** | Help | Opens the quick how-to panel (also the **?** button at the bottom of the toolbar). **Take the tour** in it opens the tour again. |
| **Ctrl Z / Ctrl Shift Z** | Undo / redo | Also the Undo / Redo buttons. |

**Tips**
- **Grid** (top bar): `1"`, `0.1"`, `cm` or `mm`. Everything you draw snaps to it, and lengths are shown in that unit.
- **View**: Left / Right mirrors the drawing.
- **Hover a board**: the middle shows its name (Top, Baffle, Horn wall…), elsewhere its length. Overall height and width dimensions are drawn around the cabinet.
- **Right-click a corner** to choose how the two boards join: auto, miter, square, one board running through, one board butting onto the other's face, a **rabbet** (the other board's end sits in a step cut half-way into this board's end). **Corner block** is a tick box on its own, with any of them: a triangular glue block in the inside corner, its legs twice the board thickness (it takes up air in the sim). Right-click where a board's end meets another board's face for a **dado**: the end sits in a groove half-way into that board.
- **Mount a driver**: pick it, then drag the driver button at the right end of the search box onto a board (✕ beside it clears the picked driver). On an upright board it faces the way the **View** switch says; **F** flips it. Along a board the driver moves in steps of the grid (the selected units); near the middle it locks to the middle, and while it is dragged on (or selected) the distance from each end of the board to the edge of its cutout is shown. Click either distance on a selected driver to type a new one: a number with ", in, inch, inches, mm, cm, dm or m after it, or a bare number (inches on an inch grid, millimetres on a metric one).
- **Board ends**: a selected or hovered board end shows a blue ring, 10 px across: anywhere in it grabs the end, ahead of a bevel's handles.
- **Bevel a corner** of a board that faces the air (one no other board covers or touches, even at a joined end, like a shelf's lower corner at a port's mouth; a mitre's outer corner, bevelled as one corner across both boards; and the outside corner of a board that runs through a joint, its bevel following that board's slanted end) with the Select tool: hover it (a small red ring) and **drag inward** to set the size, how far the cut reaches along the board's end, in 1 mm steps up to its thickness. Then the cut's end on the long face is a handle: **drag it along** the board (1 mm steps) to set the angle, 15° to 75°. **Double-click** the cut to switch it between straight and round (a new bevel starts round). The bevelled outline is what the simulation, the air regions and the 3-D view use, so a bevelled port edge counts.
- **Right-click an air path** to show its **throat** and **mouth** sizes: a dimension across each opening, labelled with its height.
- **Box standing waves** are simulated: each chamber without fiberglass is carried as an air line along its longest dimension, closed at both ends, with the driver and the port joining it where they sit. Its modes (the first at about c / 2 × its length) show in the response, and where the driver and port sit along the box matters. A chamber with fiberglass stays one lumped volume, as in Hornresp. On the SPL tab, **Box modes** lists each chamber's inside size and its lowest standing waves on all three axes (c / 2d), and the diagonal ones (f = c/2 · √((p/L)² + (q/H)² + (r/W)²)); those inside the band the box plays (below its low-pass) are red.
- **The side panel** is a set of tabs: **Graph**, **Outliner**, **DSP**, **Properties**, plus **System** and **Mic** in the bigger modes. Drag a tab:
  - onto other tabs to join them;
  - onto any side of a page to sit beside, above or below it, or onto the outer edge of a stack to sit beside the whole stack;
  - by the empty strip beside a group's tabs to move the whole group.

  Drag the line between two groups to resize them. Each page scrolls on its own, and the layout is remembered. Inside a tab, settings sit in sub-tabs down the left side, which you can arrange the same way.
- **Properties** shows what you have selected, with the cabinet's own settings below:
  - **Board:** name, material, role, length, angle, position and thickness (½", ¾" or 1").
  - **Driver:** Driver, T/S parameters and Model.
  - **Air path:** its settings.
  - **Cabinet:** Results (passband level, −3 dB, low hump, peak excursion, minimum impedance, max SPL, path and chamber figures), Box modes, Build and Acoustics.

  With nothing selected it shows the cabinet alone.
- **Outliner**: the project as a tree (cabinet, boards, drivers, air paths, and the room's panels and listeners in Room mode).
  - Click to select; Shift or Ctrl adds.
  - Double-click a name to rename it.
  - Hover to light the object up in the drawing.
  - The eye hides a cabinet, panel or listener, and the search box filters the list.

  Pick a board's **Role** in its Properties to override the name worked out from what it does.
- **Passive radiators** (Size → **PR**: Parts Express's 10" to 18" Dayton models) go on a board like a driver. A passive radiator is a cone with no motor, driven only by the box's air: the amp never drives it, and it takes no part in a crossover. Select it to set the **added mass** glued to its cone (tunes it lower). The Excursion graph shows its travel beside the woofer's, with its own Xmax, and Max SPL stops where either reaches its Xmax. The model matches Hornresp's passive radiator to 0.000 dB (`test/pr_vs_hornresp.js`).
- **A cone close to a surface** (a passive radiator or woofer firing down at the floor under its feet or at the cabinet below, or in the room up at the ceiling or back at the back wall) pushes its air out sideways through the gap. That air moves with the cone: the radial flow under it and out to the edge of the cabinet's face adds an acoustic mass of ρ/(8πh) + ρ·ln(R/a)/(2πh) (a: the cone's radius, h: the gap, R: the face's equivalent radius), less the free-air load every cone already has, so it tunes lower; with a gap over about a/2 it adds nothing. The ring the air leaves the cone's rim through (2π·a·h) is checked like a port: its speed on the Air velocity graph against a square-cut opening's limit, in Max SPL, and in the compression estimate. The feet's Properties show each down-firing cone's gap and the gap it needs to be unrestricted (a/2). A rule of thumb from the flow's energy, not a field solve.
- **Right-click a driver** to choose front, flush (set into the baffle, flange level with its face; never deeper than two thirds of the board, so a thicker flange stands proud by the rest), rear flush or rear mounting, and flip it; or drag it across its board to step through all eight. Drag it along its board; it turns red and stays put if it would hit another board. A driver's **cutout** can be flared on either face of its board (not under a flush flange): point at a corner of the hole, or anywhere along its flare (it turns red), drag it into the board, double-click it for round / straight. The same in every 2-D view. Its own volume (the spec sheet's, or the WinISD file's) is taken off the chamber behind it; type another in Model → Driver body volume.
- **Air paths** are found automatically from the mouths and vents (**Edit → Preferences → Drawing**, or the toolbar's **9**). A path you edit by hand stays as you drew it.

### Fiberglass

- **Filling a chamber** makes it act bigger at low frequencies and damps it: the fibres take up the heat of compression, so below a changeover frequency the air is squeezed isothermally (up to **+40 %** compliance when full) and around the changeover it loses energy. The changeover comes from the density (6 µm glass fibres, Champoux–Allard): about 30 Hz at 8 kg/m³, 130 Hz at 16, 290 Hz at 24 and 1.2 kHz at 48 (rigid board), so denser fill gives more of the gain across the bass. A fully isothermal fill matches an empty box 1.4× the size exactly.
- **Lining a board** adds an absorbing wall to the air path past it (Miki's model of a fibrous layer of that thickness on a hard board, flow resistivity from the density by Bies & Hansen: about 6,000 Pa·s/m² at 16 kg/m³, 32,000 at 48), and takes its thickness out of the open airway. It damps pipe and horn resonances, more at higher frequencies. A lining on a chamber wall also counts toward that chamber's fill.
- Both are approximations: the fibres' own motion and the air-flow resistance through a stuffed chamber aren't modelled.
- **Acoustic fabric**: select a board and set **Material → Acoustic fabric**. It closes the outline (and shows as a dashed strip, see-through in 3-D) but sound passes straight through it, so the acoustics ignore it: use it for grille cloth, or for the faces of an acoustic panel.
- **Hide a cabinet**: the eye on its tab takes it out of the sound and the picture. It drops out of the stack sum, the room (it no longer sets the floor or back wall, and doesn't absorb) and the mic's choice of sub, and it disappears from the side view and 3-D. The one you are editing stays on screen, as a faint ghost in 3-D. Click the eye again to bring it back.
- **Build your own acoustic panel**: add a cabinet with no driver, draw its frame, give it fabric faces, and either fill it with the Fiberglass tool (click anywhere inside; 48 kg/m³ to start) or **line its room-side fabric** (click on the fabric: the layer goes on the inside, 2" of 48 kg/m³ to start). A filled panel counts as solid fiberglass its full depth; a lined one counts as the lining **over an air gap** (the rest of its depth), which absorbs lower: 2" of 48 kg/m³ goes from about 12 % at 125 Hz on the wall to about 46 % with a 4" gap (normal incidence). When it stands against the back wall, a side wall, the floor or the ceiling (within 3"; of those, the one it lies flat against), it counts as a panel there: as thick as it is deep off that surface, its face size, and the fill's density. **Standing free**, it soaks the sound that **passes through** it: every path from a speaker to the mic (the direct sound, and every leg of each reflection, wall to wall as well) that crosses its box loses what the fiberglass takes over the length it travels inside. That loss is the transmission through a free-standing fibrous slab (Miki's model with a limp frame, so the fibres move with the air at low frequencies: 4" of 48 kg/m³ passes about −6 dB at 40 Hz and −21 dB at 1 kHz). It is scaled by how big the panel is next to the wavelength, because sound bends around a small panel: a 2 ft panel casts almost no shadow at sub frequencies. Not where it meets the room, though: an end that touches a wall, the floor or the ceiling (within 3") leaves no way round, so that side counts double (it and its mirror image), and with both ends touching (floor to ceiling, or a corner closed off from wall to wall) there's no fade that way at all. So a **corner bass trap** (a thick panel turned 45° across a corner, floor to ceiling) soaks the bass of every path that goes through that corner, however many bounces in. A panel against a surface also blocks the paths that cross it, apart from the reflection it absorbs. Panels are **cabinets**: they copy (each copy is its own absorber), move off centre, **tilt and pan** (a turned panel is crossed at its new angle) and hide like any other. While its tab is open, the graph shows the other cabinets as the mic hears them.

### Quantize the build
**Properties → Build → Quantize (mm · °)** rounds every board end to the nearest mm (or any step) and every board angle to the nearest 5° (or any step), while keeping corners and T-joints joined. Handy before cutting. **Ctrl Z** undoes it. Switch the grid to **mm** afterwards so new edits stay on whole millimetres.

---

## Reading the results

Chart tabs above the graph:

| Tab | Shows |
|---|---|
| **SPL** | Sound pressure at 1 m. Defaults to **1 W**; use the **Power** slider on the left (1 W to 10 kW, log scale) to see it louder. The watts are into the driver's **nominal impedance** (4 Ω, 8 Ω…), the way amplifiers are rated, so you can set it to your amp's spec; the menu under the slider switches to **into Re** (Hornresp's convention, fewer volts for the same watts). Anywhere the cone goes **past Xmax** the curve turns **red** and is shaded, and the line under the legend lists the ranges and peak excursion. The Power slider stays on the left on every tab; it also scales Excursion and Air velocity (the other tabs don't change with level). **Each cabinet has its own power**, saved with it, like its own amp: with several cabinets, the stack on the SPL graph drives each one at its own power (shown in the legend) before summing. The Max SPL thermal limit uses the same watts as the slider. |
| **Impedance** | Electrical impedance magnitude and phase. The horn and pipe resonances show as peaks. |
| **Excursion** | Peak cone movement at the Power slider's level, with the Xmax line; past Xmax is red. Where the data sheet gives it, a second line shows the mechanical limit (Eminence **Xlim**, Faital Pro **Xdamage**): past Xmax means distortion, past that line means risk of damage. Xmax is defined differently by each maker (Eminence: coil overhang only, the most conservative; Faital and B&C add part of the gap), and the model is linear, so beyond Xmax the real cone moves less and plays quieter than shown. |
| **Cone load** | Acoustic resistance and reactance on the cone. |
| **Group delay** | How late each frequency arrives (ms). |
| **Step / impulse** | Time response: how cleanly it starts and stops. Long tails mean stored energy. |
| **Decay** | Waterfall (CSD). With the mic on and more than one cabinet, it's **every cabinet together at the mic** (each with its own DSP, delay and amp, in the room with its walls, panels and absorbers), the same sum as the SPL stack; hidden cabinets are left out. Long bright streaks are resonances that keep ringing. **Range** (20 ms to 1 s, 120 ms to start) sets how much time it covers: 60 slices spread over it. |
| **Air velocity** | Peak air speed in each port (at its narrowest point) or horn mouth, with that port's own noise ("chuffing") limit as a dashed line in the same colour. Past the limit the curve turns **red** and the line under the legend gives the range. See *Port noise limits* below. |
| **Max SPL** | Highest output before hitting the thermal (Pe), excursion (Xmax) or port-noise limit. |
| **Flare** | Cross-section area along each air path. |

Every curve in the legend under the graph has a tick box: untick it to hide that curve (it also leaves the graph's scale and the hover readout). Remembered per tab; a cabinet's curve stays hidden when its power changes.

### The microphone

One microphone serves every cabinet in the project. It's the purple mic in the drawing, and it starts **1 m out from the sub's front port or mouth** (the sub is the cabinet with the most cone area). Only the mic curves hear the room: on the SPL graph each cabinet's curve and the stack stay as they are with the mic off (Hornresp's 1 m response, the copies in phase), and the room shows in the **Mic** curve (Omni or Cardioid), in the **volume average** and its spread (Spatial average), or in each NPC's ears (Dancing sim). Every cabinet that isn't hidden plays into the mic curves; a measurement is lined up with the mic curve. The step and decay tabs show what the mic hears. Each mouth, port and open cone (a sealed box, a vented box's woofer, a direct-radiating top) counts from where it really is, with its own distance and arrival time. So moving a driver, a port or a whole cabinet changes the response the way it would on a real measurement: path differences between cone and port, sub and top, cabinet and cabinet.

- **Drag the mic** anywhere in the side view (it sits on the cabinets' middle plane). The **Microphone** panel (Room and mic tab) says where it is; the floor, walls, ceiling, scattering and room size are in the **Room** panel beside it.
- Time zero is sound leaving the sub's port, so a mic 1 m out reads like the usual 1 m response.
- Untick **SPL at the mic** for Hornresp's 1 m power response, with everything summed at one point.
- **Floor and back wall** (Room panel): the floor is always there, under the lowest cabinet (its menu sets what it's made of); the back wall (on by default, a tick) stands behind the cabinets on the side away from the mic. Its gap, **distance behind closest cabinet**, is measured from the back of whichever cabinet is nearest the wall (0 = flush), in feet and inches (2'6") or metres: type it in the Room panel or **drag the wall** in the drawing. Every mouth, port and cone gets a mirror image in each, so you see boundary gain at the bottom end and the wall-reflection dip where the extra path is half a wavelength. With them on, each source radiates into free space and the images supply the boundaries. **Design → Radiation space** still sets how the room loads the driver; the Mic bar says which setting matches (1π for floor + wall).
- **Ceiling** (on by default, **12 ft** above the floor): set its height in the Mic bar or **drag it** in the drawing. Floor and ceiling face each other, so the reflections bounce back and forth: the app follows as many round trips as the Bounces setting needs (5 for 10), each with its mirror in the back wall, and each bounce loses what the surface's material absorbs (see Materials). Expect a peak at the floor-to-ceiling mode, 172 ÷ height in metres Hz (47 Hz at 12 ft), and ripple above it. Just below that mode, the round-trip reflections arrive late enough to take a little level away; that is real, for an open room.
- A very faint band from **4.5 to 7 ft** above the floor marks standing ear height, as a guide for where to put the mic.
- **X Position**: the mic sideways from the room's centre (+ toward the right-hand wall as you face the speakers from the mic); it stays put when a cabinet moves.
- **Y Position**: up from the floor. **Z Position**: out from the front of the cabinet closest to the mic (0) toward the listening side; behind it (negative) only with the back wall on, as far as the wall. Both are the same as dragging the mic in the drawing.
- **The floor** is always there and runs on for ever (each source's floor reflection is a mirror image, so it has no edge); the side view and 3-D draw it out to the horizon.
- **Mic Type** (Microphone panel) sets how the mic listens. **Bounces** (0 to 20) sits right under it and applies to every option.
  - **Omni**: every path at full strength from every direction, like a measurement mic. In 3-D the mic is a purple sphere.
  - **Cardioid**: aimed level at the speakers (its reference point); a path arriving at angle θ off the aim counts (1 + cos θ) / 2, and the scattered (diffuse) energy a third, as for a real cardioid. **Mic pan** (−180° to +180°, + toward the right-hand wall) turns it. It's drawn as a purple arrow in 3-D and as its pickup shape with an aim arrow in the side view.
  - **Spatial average**: the volume average below.
  - **Binaural Mic**: the mics are the ears of one NPC (below), set to **Static** (the default: just a head, upright and level, no body in the way), **Sitting** (on a couch) or **Dancing** (its clip, averaged over every frame; on the GPU every frame, on the CPU two a second, with turned walls eight poses). Static, Sitting and Dancing are all **at the mic**: X / Y / Z Position, **Mic pan** and **Bounces** are one set for Omni, Cardioid and the Binaural Mic (facing straight at the back wall, then panned), so switching between them keeps the place; only Spatial average swaps in its box. Sitting puts its ears at Y (the seat rising or falling to suit); Dancing has its own **Height** (4 to 7 ft, the model scaled to it) in place of Y. The head standing still is drawn in every System view. **Spatial average** starts as a box across the middle two thirds of the room's width, as deep again from 1 m out from the front of the closest cabinet, 2 ft high around the mic; the mic goes back to where it was when another type is picked. **Room height** is always there: the walls go up to it, with or without the ceiling; the fixed mic is put away and the Mic bar shows the NPCs' controls in place of its position sliders.
- **Mic Type → Spatial average**: the three sliders become from-to ranges, and the response is the average over a grid of mic points in that box (a seat or listening area): **9 across × 9 deep × 3 up the room's height = 243 points on the GPU** (on the CPU as many as fit about 10 s of work, 8 to 50: 50 at 4 bounces, 20 at 8, 9 at 12, 8 at 20, here with two cabinets; the box's middle, then spread evenly through it as a Halton sequence rather than on its corners, which share a room mode's peaks and nulls: at 20 bounces 8 spread points come within 0.9 dB rms of the GPU's 1944-point average, 1/6-octave smoothed, where the 8 corners were 2.8 to 3.2 dB off). At each point the cabinets are added first (so their timing still counts), then the energy is averaged over the points, as a spatial average in REW does. The GPU traces and sums all 243 points in one job (about 60 ms here) and matches the CPU at every point. The box shows in the side view (with its points) and in 3-D; drag the mic to move the whole box. The Step and Decay tabs use its middle point. A shaded band shows the **spread over the volume**: ±1 standard deviation of the points' levels at each frequency, around the stack (or this cabinet when there's no stack); the hover readout gives it in dB, and it has its own legend tick box. **Sample density** scales the number of points (×1/8 = 5 × 5 × 2 = 50 up to ×8 = 18 × 18 × 6 = 1944, same shape); here ×1 takes about 0.1 s for both cabinets and ×8 about 1.1 s on the GPU. Per-point results are kept as packed arrays and the stack's average and spread are kept until something changes, so redraws stay instant.
- **Room panel layout**: a grid of the six surfaces (**Floor**, always there, then **Ceiling**, **Back wall**, **Left wall**, **Right wall** and **Front wall**, each with its own switch), their materials under them, and under those each one's **turn** in degrees: the back and front walls turn about their middles (+ swings the right-hand end, as you face the speakers from the mic, away from the room), the side walls about their corners with the back wall and the ceiling along its back edge (+ opens the room out toward the front). **Scattering** is below the grid, then **Room length** (back wall to front wall, never nearer than the furthest object), **Room width** and **Room height**, all three always there whichever walls are on (with a wall off, they set how far the others run). The turns shape the room whether or not their surface is on: the ceiling's slope sets the walls' tops, the back and front walls' turns where the side walls end (the corners are where the walls' lines meet), and the floor grid always fills that outline. Only the surfaces that are on reflect sound. The back wall's gap behind the closest cabinet (where the room stands) and the Radiation space note are in the System tab's **Position** panel, under Off centre. The left and right walls are separate surfaces now, each with its own material (an older project's side walls carry over to both). A room with a turned wall is traced exactly, image by image, each reflection checked to land on its wall inside the room; with nothing turned it matches the square-room sums path for path. The tracing runs on the CPU, once per mic point (it doesn't depend on frequency; about 85 ms a point at 8 bounces, 2.7 times longer for each bounce more), and with the GPU on the paths go to the GPU as records (each bounce's surface and angle packed two to a word) for its sum pass: up to **8 bounces** with the GPU (8 in about 0.3 s, matching the CPU within 0.0005 dB), **4** with the CPU alone. In a turned room Spatial average uses the CPU's 2 × 2 × 2 grid, since each point is traced on its own. The GPU and CPU agree within 0.002 dB for every wall combination of a square room.
- **Side walls** (on by default): the **Room width** slider (default 16 ft) sets the distance between them, across the cabinets, and **<cabinet> off centre** sets where the cabinet on screen stands across the room. **Each cabinet has its own** (switch tabs to place the sub and the tops independently); the line under it gives the distance to each wall, and the range keeps the cabinet's whole row of copies between the walls. Their material is set like the others'. The first width mode is at 172 ÷ room width in metres Hz (35 Hz at 16 ft): with the speakers dead centre it hardly shows (they sit on its silent line) and the second one is boosted; off centre brings the first one in.
- **Materials**: a menu next to each surface (floor, back wall, ceiling, side walls) sets what it's made of. Defaults: **hardwood** floor, **sheetrock** everywhere else. Each uses the usual published absorption by octave band (Everest, *Master Handbook of Acoustics*), and a bounce keeps √(1 − α) of the pressure at that frequency:

  | α at 125 / 250 / 500 / 1k / 2k Hz | |
  |---|---|
  | Sheetrock (½" gypsum on studs) | 0.29 / 0.10 / 0.05 / 0.04 / 0.07 |
  | Hardwood floor | 0.15 / 0.11 / 0.10 / 0.07 / 0.06 |
  | Concrete | 0.01 / 0.01 / 0.015 / 0.02 / 0.02 |

  Values are held flat below 125 Hz. A concrete room rings hard at its modes; because the reflections are followed for 8 round trips (6 between the side walls), its peaks are only approximate.
- **NPC Mics** (**+ NPC Mic**, next to **+ Panel**; two at most for now): people in the room listening with both ears. Each ear hears as a point on a rigid sphere head (radius 8.75 cm, ears 10° behind square; the exact series solution of Duda & Martens, J. Acoust. Soc. Am. 104(5), 1998, tabulated by frequency and arrival angle, magnitude only): like an open mic in the bass, where a head is small next to the wavelength, up to +6 dB facing the sound and the far ear shadowed higher up, and the room's diffuse sound at the sphere's diffuse-field level. On top of the sphere each ear has an **outer ear** fitted to the MIT KEMAR dummy-head measurements (Gardner & Martin, MIT Media Lab, 1994: 710 directions). It is what the sphere misses next to KEMAR, third-octave smoothed (no individual notches), with no change to the diffuse level, as a smooth function of the arrival direction against the ear, the nose and the crown. It is faded in from 1 to 2 kHz. It makes the ears listen forward: sound from in front is 3 dB louder than from behind at 2 kHz, 5 dB at 3 kHz and 6.6 dB at 4 kHz, and 4–5 dB above that. Against KEMAR over all 710 directions it brings the error from 2.7–6.2 dB rms (sphere alone) to 1.9–3.5 dB from 2 to 16 kHz (`roomChecks('pinna')`; reference in test/kemar_pinna_residual.json). The ears stay where they are, 10° behind square; only how they listen changes. Each ear's arrow points the way it hears best: about 51° round from the nose (the head and outer ear's level averaged over 2 to 8 kHz, at its peak), forward of where the ear sits, as Shaw's measurements show more gain at 60° than straight ahead or to the side. `node test/ear_accuracy.js` compares the sphere with the cardioid ears it replaced. They show (and are heard) only with **Mic Type → Binaural Mic** (Static, Sitting or Dancing). Each one plays its own animation clip, exported from Blender as joint paths (data/npc_*.json, 30 fps), drawn as a stick figure in its own colour in the side view, in 3-D and on its curves.
  - **Pose: Dancing | Sitting**. A dancer (Astral Lounge Dance 01, Flavor 03 or Flavor 01) stands where you put it: **From back wall**, **Off centre**, **Facing**. A sitter (Couch (M), Flavor 01 or 02) is locked to the couch and moves with it; **Seat 1 2 3 …** (one place per 700 mm of couch) picks where along it, swapping with whoever is there. A dancer that sits remembers its spot and goes back to it. **Pause** holds the clip.
  - **What's heard**: both ears of every NPC at every frame of its clip (one GPU job: a 600-frame dance is 1200 ear positions); the main curve is the energy mean over all of them. On the SPL graph each ear gets its own curve, **left ear (now)** dashed and **right ear (now)** solid, in its NPC's colour, showing the response where that ear is at the current frame and updating as the clip plays.
  - **They change the room**: each person adds an equivalent absorption of 0.29, 0.43, 0.51, 0.68, 0.71 and 0.73 m² sabins at 125 Hz to 4 kHz (falling at the same rate per octave below 125 Hz), spread over the room's surfaces, so the room decays faster as with an audience; and each body (about 350 mm across, floor or seat to neck) shadows the paths that cross it, like the couch, fading out where the body is small next to the wavelength.
- **Acoustic panels** (**+ Panel**, next to **+ Cabinet**): a slab of fiberglass flat on the back wall, a side wall, the floor or the ceiling. Not a cabinet: a prompt asks its width and height (feet and inches, or metres in metric, as its spot on the surface is), thickness, density (lb/ft³ when working in inches, kg/m³ in cm or mm; 3 lb/ft³ = 48 kg/m³, like OC 703) and which surface it goes on, with its spot there (it starts where the mic's first reflections land). Each panel gets a chip: **click it to select the panel**. The **Properties** tab then shows its own settings (name, type, height, thickness or depth, density or fullness; no DSP, it has no driver) and its position: its surface, spot, **width** and **copies** (side by side with a gap: across the back wall, floor or ceiling, out from the back wall along a side wall). Click a cabinet tab to go back to the cabinet. The eye hides a panel, × removes it. **Type → Bookshelf / record shelf** (diffuser + absorber) makes a floor-standing shelf against the back or a side wall instead: width 9–96" (24"), height 36–144" (96"), depth 9–18" (12") and **fullness** 0–100 % (90 %). Full, it absorbs about 30–40 % from 125 Hz up (RoomTreat's table: 0.30, 0.40, 0.40, 0.30, 0.30 at 125 Hz–2 kHz); empty, about what a wooden shelf does. It also scatters part of what it doesn't absorb off the mirror direction (an assumed 10 % at 125 Hz rising to 70 % at 2 kHz, less when sparse), so the mirror reflection the mic gets keeps (1 − α)(1 − s) of the energy; the scattered part isn't added back anywhere. Sound passing through a full shelf is mostly stopped, apart from what bends around it. On the back wall a new shelf starts beside the sub. **Type → Couch** (absorber) is floor-bound too: width 48–120" (84"), back height 24–48" (34"), depth 28–48" (38"). It is **one L-shaped upholstered solid**: a 10" back against the wall up to the back height, and a seat on the floor out to the depth, with an adjustable **seat height** (10–30", 18" to start, at least 2" below the back). Each part soaks what lands on it (upholstered seating, unoccupied: 0.19, 0.37, 0.56, 0.67, 0.61 at 125 Hz–2 kHz, with a little scattering) and passes about a fifth of the pressure that goes through it (less loss at low frequencies, where sound bends around it). Pull it off the wall with the air gap: past 3" its back no longer counts as a layer on the wall, only as something in the way. A couch has a **Rotation** (−180° to +180°, with its position in Properties): the whole L turns about its own centre (+ toward the right-hand wall as you face the speakers from the mic) and is nudged back into the room if it would go through the wall. A turned couch stands free: both slabs absorb and block what passes through them rather than counting as layers on the wall and floor. A panel changes the **first reflection that lands on it**: that path uses the panel's own reflection (a fibrous layer on the hard surface at normal incidence, Miki's model; 2" of 48 kg/m³ absorbs about 2 % at 50 Hz, 24 % at 200 Hz, 67 % at 500 Hz and 90 % above 1 kHz). Later bounces see the bare surface. Panels show in the drawing and in 3-D.
- There is no front wall (the room is open behind the mic), so the extra bass gain of a fully closed room isn't included. Each source's directivity is in every path: see **Directivity and scattering**.

**Hover** any chart for exact values. **Pin curve** keeps the current curve as a grey overlay so you can compare a change. **▶ Play** (SPL tab) plays pink noise (or live audio, below) through your sound card, shaped by the curve picked next to it: by default the stack, else the mic. A flat response sounds like plain pink noise. Each NPC also gets a **both ears (stereo)** entry: its left ear's curve in your left channel and its right ear's in your right. Both channels carry the same noise, so the difference between the ears (the head's shadow and the outer ears) is what you hear; it is best on headphones. Arrival-time differences aren't included, as the curves are levels only. Only the curve's shape is heard; the slider beside it sets the volume, not the curve's dB SPL. Each loop is one 2.7 s period of noise built from the curve, so it repeats without a seam. It follows the curve as you change the design or as the NPCs' live ear curves move, rebuilding about four times a second. Each rebuild crossfades at equal power over the whole gap to the next, so a moving curve morphs smoothly with no dip in level (within 0.1 dB on average, as steady as noise with no crossfade). Its third-octave levels follow the curve within 0.25 dB. Below 15 Hz and above 18 kHz it fades out. **Live audio**: the source menu next to ▶ Play also takes **Tab audio…** or an audio input, and filters it through the chosen curve, as you would hear the design.

- **Tab audio…**: the browser asks which tab to share. Tick **Share tab audio**. Chrome and Edge mute the tab itself, so you hear only the filtered version.
- **Audio input… / In: (device)**: any input. To filter everything the computer plays (the Spotify app, a media player, games), install the free VB-Audio Virtual Cable, set Windows' output (or just the player's) to **CABLE Input**, and pick **In: CABLE Output** here (the app picks it first when it's there).
- **Output menu**: set it to your real speakers or headphones, not the cable.
- **Filter**: each curve becomes an 8192-tap minimum-phase filter, so it adds no delay. It is within 0.06 dB of the curve from 63 Hz up and 0.5 dB at 25 Hz, levelled so music keeps its loudness. It changes with the curve through the same equal-power crossfades as the noise. An NPC's **both ears (stereo)** filters the left channel by its left ear and the right by its right.
- **Room** (ticked to start): play through the room's own impulse response, not just the curve's tone, for pink noise and live audio alike. For a mic or an NPC's ears, the sound is worked out on a 0.73 Hz grid up to 20 kHz (each cabinet solved once per change, about 14 s for this preset; the room on the GPU). Every path keeps its own time: the direct sound, each reflection up to the Bounces setting, and, for an NPC, each ear's own arrival times (the gap between the ears is real).
  - **True stereo**: each copy of a cabinet is worked out on its own, and copies toward the left wall play the left channel, toward the right the right. Each reaches both ears. A single copy plays the two channels mixed.
  - **The tail** comes from a second pass with every path kept specular. The scattered sound is the energy the paths lost to scattering, at the times they lost it, scaled to the scattered energy the model gives; it decays only as the surfaces absorb it. Past the last bounce, the all-specular decay carries on (fitted per octave, −5 to −20 dB) where the paths run out. The tail is noise, its two ears as alike as a diffuse field's are at that frequency.
  - **Checked on this preset** (an NPC's two ears): the octave energies match what the model says reaches the ear within ±0.5 dB from 63 Hz to 8 kHz (31.5 Hz +1.1 dB: the bass decay carried past 10 bounces). The decay times are about 0.23–0.31 s from 31.5 to 500 Hz, 0.38 s at 1 kHz and 0.1 s at 4–8 kHz. The ears were 0.35 ms apart for that head angle.
  - **A curve with no room** (the stack, a cabinet: 1 m) plays through the system's full response, its phase and delays included, with no reverb: within 0.15 dB of the curve from 63 Hz up.
  - **Updates**: the curve's plain filter plays at once and crossfades to the room once it's ready (status beside the tick box). While an NPC dances, its ears' response is rebuilt about every 2.5 s.
  - **Not modelled**: the head's effect on arrival timing beyond the ears' positions (its level effect is in), and anything the Bounces setting and scattering model leave out. The room needs WebGPU; without it, the curve's filter plays.
- **Live in / Live out** on the SPL graph, while live audio plays: the music's spectrum as it arrives (dashed) and after the curve (solid). Both are in 1/6-octave bands, a running average updated 10 times a second, and taken before Volume. They are placed so pink noise at −18 dBFS would draw Live in flat at the curve's mean level and Live out on the curve itself; louder music sits higher. Checked with that noise: Live in within 0.24 dB rms of flat, Live out within 0.31 dB of the curve, and their difference within 0.15 dB of the curve's shape. An NPC's stereo pair shows its two ears mixed.
- **Volume**: −48 to +12 dB for live audio, 0 to start. A limiter catches peaks near full scale.
- **Where it works**: Chrome or Edge, from GitHub Pages or a local copy. A page that isn't allowed to capture audio says so. The range menu picks 20–500 Hz, 20–1k or 20–20k (the simulation runs from 10 Hz to 20 kHz, about 55 points an octave). **Range** (20 to 100 dB, 50 to start) sets how many dB the SPL graph spans; its top follows the curves that hold still, so the graph doesn't jump while the NPCs' ear curves move. The **Spread over the volume** band and its legend entry show only with Spatial average, and **Stack** only while **Show the stack on SPL** is ticked.

The stats boxes give passband level, −3/−6 dB points, the low hump, peak excursion, minimum impedance, max SPL and the air path length and areas.

### Port noise limits

Two ports on the same cabinet don't share one speed limit, so each gets its own. Air starts tearing off a port's edges (vortices, heard as chuffing) once it travels far each cycle compared with the port's size, so the speed a port can take **rises with the frequency it works at and with its narrow dimension** (a Strouhal-number rule: limit = 2π·f × c × slot height). A low-tuned port in a 6th-order bandpass chuffs at a lower speed than the high-tuned one, even when both are the same size.

How a port's ends are finished is read from the boards: **bevel the board corners at the port's openings** (drag a free board corner into the board) and the limit rises. Each corner at an opening counts by how big its bevel is against the slot's height, a rounded bevel fully and a straight chamfer at 60 %; the two openings are each averaged and the worse one sets the port. The chart's dashed limit names the result:

| Ends | Bevel against the slot height | Limit for a 50 mm slot at 40 Hz |
|---|---|---|
| **Square-cut** | none | 10 m/s (Young's figure for straight ports) |
| **Bevelled** | a ¾" (19 mm) roundover on a 50 mm slot comes out near the common rounded guide | about 17 m/s |
| **Flared** | a rounded bevel about as big as the slot | about 32 m/s (~10 dB more than straight; Bezzola et al. measured 10–16 dB) |

Short paths and vents into a chamber are judged at their narrowest point, because the same air passes all along them; long horn paths are judged at the mouth. It's a rule of thumb for where noise starts, not a flow simulation.

---

## DSP filters

In the **DSP** tab (on to start; **View → Side panel → DSP** hides or shows it). It shows with the SPL, Excursion, Group delay, Step, Decay and Air velocity graphs:

- **HPF / LPF**: Butterworth, Linkwitz-Riley or Bessel, 6 to 48 dB/oct.
- **Passive crossover** (only for a cabinet with two different drivers): one amp input feeding real coils and capacitors, Linkwitz-Riley or Butterworth, 12 to 48 dB/oct. Each way's ladder is fitted to that way's own impedance from the solve, so the response through it matches the chosen filter as closely as real parts can. **HF** sets an L-pad (0 dB or less), **HF inverted** swaps the HF driver's wires, and **Find best** searches the frequency, level and polarity for the flattest sum on axis. **Zobel** adds a series R + C across the woofer to cancel its coil's rising impedance (fitted; 6 Ω + 0.5 mH gives the textbook Re and Le/Re²). **Resonance trap** adds a series R + L + C across the HF driver tuned to its impedance peak below about twice the crossover. Each makes its driver look more like a plain resistor, so the filter lands closer to target. With a 6 Ω, 0.5 mH woofer, the Zobel takes the LR4 low-pass from 4.7 dB off target to 0.02 dB. With a compression driver peaking at 20 Ω (800 Hz, Q 3), the trap takes the LR4 high-pass from 4.1 dB off to 1.2 dB. The part values, Zobel and trap included, are listed under the card.
- **PEQs**: none to start; **+ Add PEQ** adds a band (Peak, Low shelf or High shelf, each with frequency, gain and Q), up to 12, and **×** removes one. Older designs keep every band that has gain; empty slots are dropped.
- Typing a value turns that filter on. **Up/Down arrow keys** nudge frequency by 1/12 octave, gain by 0.5 dB, Q by 0.1.
- The filters' combined response is drawn in **green** on its own right-hand axis (same dB scale as the SPL axis); untick **curve** to hide it. The dashed line is the unfiltered response.
- **Delay** (ms, with the equivalent path length) and **Invert polarity**, per cabinet, for lining cabinets up in a stack or a sub with tops at a crossover. They act on the stack sum, group delay and the step / decay tabs; the SPL and excursion curves of a single cabinet don't change. Delay the cabinet whose sound arrives first.
- **Flat EQ** sets every PEQ to 0 dB (the bands stay); **Bypass all** turns every filter off (delay and polarity stay as set).

The filters feed excursion (so the red over-Xmax marking includes them), group delay and the time-response tabs.

---

## Shaping the response: target and auto-tune

On the SPL graph, the **Target curve** buttons (in the DSP tab, beside Flat EQ) let you draw the response you want:

1. **From current** puts orange handles on today's curve; **Flat** starts from a flat line.
2. Drag the handles like EQ points. Double-click to add or remove one.
3. **Auto-tune re-design** reshapes the cabinet (board positions and driver location) to follow the target. *keep outside size* locks the outer dimensions; *match level too* matches absolute level, not just shape.

**Properties → Acoustics → Low hump to (Hz) → Tune** resizes the whole side view until the low-frequency hump lands where you ask, e.g. 35 Hz.

---

## Drivers

The built-in library has about 1,600 drivers: B&C, Beyma, Celestion, Eminence, Faital Pro and Lavoce 8–24" pro woofers (from Parts Express listings and manufacturer data sheets), the hi-fi woofers and subwoofers Parts Express sells from Aurum Cantus, Dayton Audio, GRS, HiVi, Morel, Tang Band and Visaton (2–21", from their product pages), plus your WinISD library if you build it yourself. About 175 have real outlines traced from their technical drawings, so the basket you see is the actual shape; the rest are drawn from their stated frame, cutout and depth. Ferrite drivers are drawn with a block magnet and neodymium drivers with a slim basket and compact motor, so you can tell them apart at a glance. Drivers can't overlap a board or each other: a drag that would collide turns red and snaps back.

**Searching.** Click the search box (or press **/**) and type. Each word narrows the list:

| Type | Finds |
|---|---|
| `18sw115`, `pd1850`, `kappa 15` | models and brands; case, spaces and punctuation don't matter |
| `18"` or `18in` | that nominal size |
| `neo` / `ferrite` | magnet type |
| `8ohm`, `4ohm` | nominal impedance |
| `fs<35`, `xmax>10`, `qts<0.4`, `pe>=1000` | Thiele–Small limits (also `qes`, `qms`, `vas`, `re`, `sd`, `bl`, `mms`, `le`) |

Combine them: `18" neo xmax>12 fs<35`. Arrow keys move through the list and Enter picks.

**Import driver…** (next to Brand) adds your own from:
- a **Hornresp** driver or record file (including the advanced semi-inductance and frequency-dependent damping parameters),
- a **WinISD** `.wdr` file,
- a **spec sheet** PDF or pasted text (the T/S parameters are read out for you to check).

You review every value before saving. Imported drivers appear under **Brand → User** and stay in this browser.

**Driver panel**: select a driver to see and edit its T/S parameters, the number of drivers and wiring, and the **Advanced driver model (Hornresp)** section (semi-inductance voice coil and frequency-dependent damping). Editing makes a copy of the driver inside your design, so the library stays untouched.

### Horns and compression drivers

**Coaxial and triaxial cones.** A cone with a compression driver through its middle carries that driver's own model (`cd_key` in `data/mfr_drivers.json`): it fires through the woofer's pole into the cone, which works as a short conical waveguide (from the driver's exit out to the cone's area, about 0.6 of the cone's radius deep), and its sound leaves where the cone's does. The cabinet then has two ways, so the crossover card (Passive or Bi-amp) appears. The mic hears it as a horn the cone's size with the coaxial's published coverage. The B&C **15HTX100** and **18HTX100** triaxials carry the fitted **DCX354** and **DCX464** (each with its own two rings, split at B&C's recommended 4.5 and 4 kHz; 60 × 40°). The twelve **Faital Pro HX** coaxials carry their own built-in compression drivers (on their own terminals), each fitted in that same chain to its sheet's HF response and impedance curves (vector-extracted): within 1.6 to 3.3 dB rms from 0.9 × its lowest crossover to 16 kHz, the main impedance peak within 1 %; they aren't listed on their own. The **Eminence Beta-8CX and Beta-10CX** have a mount for a screw-on 1" compression driver: pick one in Config → **Compression driver** (the library's bare 1" drivers: Selenium D220Ti, Lavoce DN10.172KS / DF10.172KS, Faital Pro HF108 / HF109, B&C DE550), or None for the woofer alone.

Each compression driver on a horn is a driver of its own in the library (Size → **Compression drivers**, or Brand → Selenium): the **Selenium D220Ti**, **Lavoce DN10.172KS** (neodymium) and **Lavoce DF10.172KS** (ferrite), each on the **Selenium HC23-25** and on the **Dayton H6512**: six so far. The horns and the pairings live in `data/horns.json` (`combos`); a new pairing is one line there. The bare driver isn't listed, but older designs that used it still open (on the horn they had). **File → Horn + compression driver** gives you a small box with the pair on its baffle and a 1.5 kHz Linkwitz-Riley high-pass. To stack it on a sub or a top, use **+ Cabinet → preset**.

**How it is simulated.** The chain runs from the diaphragm to its front chamber (Vtc), then the driver's exit (25 mm × 19 mm for the D220Ti), then the horn (the HC23-25 as an exponential flare; the H6512 as a waveguide, short conical pieces following an oblate-spheroidal curve in each plane), then the mouth radiating from the board's front face. That is the same chain you would type into Hornresp. The back is sealed in the driver's own cover, so the box behind the baffle doesn't load it. The horn and driver take up their displaced volume in whatever chamber they sit in.

**Driver panel** for a compression driver shows:
- the horn: the same driver's other pairings (picking one switches to it), or none (the bare exit),
- **Turned 90°** (wide side up and down),
- the horn's mouth, flare, cutoff, coverage and cutout,
- the Hornresp set: Re, Le, Bl, Sd, Mmd, Cms (with its back chamber), Rms, the front chamber, and the exit.

**Directivity at the mic.** A horn is not a piston. Its pattern comes from its rated coverage: the HC23-25 is 100° wide and 40° tall, with −6 dB at the edge of coverage and −24 dB at twice the angle. Where the mouth is too small to hold that angle, the pattern widens to what the mouth can hold (Keele's rule, sin a = 3.79/kD across each side of the mouth). So the HC23-25 holds 100° wide from about 1.2 kHz, but only reaches 40° tall above about 6.4 kHz. Below that it is wider.

The on-axis level includes the horn's forward gain: p² = ρcWQ/4πr², with Q from that pattern, which works out to about 12 for the HC23-25 (DI 11 dB, as its sheet says). The SPL chart with the mic off is still Hornresp's power response, with no forward gain. All of this runs on the GPU too, and the GPU agrees with the CPU to 0.001 dB.

**Where the numbers come from.**

*HC23-25*: from its spec sheet.
- The mouth is the 220 × 95 mm opening inside the 254 × 128 mm flange.
- The flare is 126 mm, from the driver's exit to the mouth plane: the horn is 145 mm deep, less the 19 mm nose that screws into its collar.
- That gives an exponential flare with a cutoff of about 815 Hz. Its internal volume (0.68 L) is close to the 0.6 L the sheet says the horn displaces.

*Dayton H6512*: from MTG Designs' waveguide shootout.
- 12 × 6.5 × 4.25 in overall (305 × 165 × 108 mm), rated 90° × 50° from 1 kHz. A clone of JBL's progressive-transition waveguide.
- The mouth (about 265 × 130 mm inside a 0.75 in flange) is read off the product photo, and the cutout is estimated. The flare is 89 mm: 108 mm deep, less the driver's nose in the collar.
- Coverage is set to what MTG measured, about 100° × 60°: horizontal about 90–115° from 2 to 10 kHz, vertical about 60–65° from 5 to 10 kHz and wide below 2 kHz.
- Its throat is a little bigger than a 1 in exit, which MTG says causes a notch near 12.5 kHz. This 1-D model doesn't show it.

*D220Ti*: the sheet has no T/S table.
- Bl = 1.60 T gap flux × 2.6 m of wire = 4.16 T·m, both from the sheet. Sd = 15.5 cm² for its 44 mm dome.
- Mmd 0.59 g, Cms 3.73e-5 m/N (diaphragm resonance about 1.07 kHz with its back chamber), Rms 1.2, Le 0.068 mH and a 0.5 cm³ front chamber were fitted to its plane-wave-tube curves.
- The fit is within about 1.5 dB from 200 Hz to 7 kHz. The tube impedance's second bump near 2.5 kHz (phase plug or tube) is not in this lumped model.

*Lavoce DN10.172KS and DF10.172KS*: from Lavoce's datasheets. Neither sheet gives Bl or moving mass. They give the coil (44.4 mm edgewound CCA), the gap flux (1.95 T neo, 1.75 T ferrite), Le 0.08 mH, and response and impedance curves measured on Lavoce's HD1003 horn.
- Re comes from each impedance curve's low end: 6.2 Ω (DN) and 6.6 Ω (DF). Sd is 15.5 cm² for the 44 mm dome.
- The polyimide diaphragm is assumed to be about 0.45 g, resonating near 950 Hz with its back chamber.
- Rms and Bl were set so the model, on the HD1003 (243 × 109 mm mouth, exponential, 1 kHz cutoff, from its sheet), matches each sheet's impedance peak and its 2–6 kHz level: Bl 3.80, Rms 0.48 (DN); Bl 3.83, Rms 1.26 (DF).
- The model is within about 2 dB of each sheet from 1.5 to 5 kHz. Each sheet's own curve falls more steeply below 900 Hz, and stays flatter above 6 kHz where the HD1003 beams.

**Check.** On the HC23-25 at 1 W / 1 m into 8 Ω (2.83 V), the sim gives about 108–110 dB on axis from 1.5 to 3 kHz, falling to about 98 dB at 10 kHz. The sheets give 109 dB for the D220Ti on its own HL14-25 horn, and 106 dB for the HC23-25 with a DT150.

On the H6512 the sim gives about 109–112 dB at 2–3 kHz. Relative to 3 kHz it is −10.5 dB at 1 kHz, −18 at 700 Hz and −28 at 500 Hz. MTG measured −10.5, −21 and −32 with a Celestion CDX1-1731. Above 3 kHz the sim falls faster than MTG's curve, partly because the D220Ti rolls off sooner than the Celestion. The 1-D waveguide also leaves a ripple: a dip near 1.5 kHz and a bump near 3 kHz.

**Limits.**
- An exponential horn keeps narrowing at the top of its range. The sim holds the rated coverage there instead, so on-axis above about 6 kHz reads a little low.
- Diaphragm break-up above about 7 kHz is not modelled.
- A waveguide in a 1-D model is an approximation. Its loading and mouth reflections are only roughly right, so expect a few dB of ripple that a measurement won't show.
- More horns, drivers and pairings go in `data/horns.json`.

---

## Design settings

**Properties** (with nothing selected):

- **Build:** name, board thickness, material (Baltic birch or MDF) and Quantize.
- **Acoustics:** radiation space (4π, 2π floor, 1π floor + wall, ½π corner), vent leakage QL, wall friction losses and the hump tuner.

The drawing preferences (always show board names, find air paths automatically, centre hand-drawn paths) are in **Edit → Preferences**.

## Saving and exporting (File menu)

- **Download design (.json)** / **Open .json / import .wdr…**: your project file.
- **Copy design JSON** / **Load pasted design**: move a design by copy and paste.
- **Download side profile (.dxf)**: the cabinet outline for CAD or CNC.
- **Cut list**: every board grouped by role, with length, thickness and edge bevel angles.
- **Download response (.csv)**: the simulated curves.
- **Hornresp cross-check numbers**: the equivalent Hornresp input values, so you can check a design in Hornresp itself.

Designs live in your browser's storage. Clearing site data, or using a different browser or computer, starts from the default project. Use **Download design** to keep a copy.

---

## How the simulation works

- The air path is sampled every 8 mm along its centre-line to measure its cross-section: rays fanned out to each side find the nearest board, and the height times the cabinet's width is the area. Each end goes where its walls stop, found to the millimetre; a closed end runs on to its board. That becomes a chain of exact acoustic **two-port segments** (cylinders, cones, exponentials), with **lumped chambers** for closed volumes (measured on a grid, exact at the board faces).
- The driver is a full electro-mechanical model (Thiele–Small, with optional semi-inductance and frequency-dependent damping) between its front and rear air nodes.
- Mouths and ports radiate as baffled pistons into the chosen space, and SPL is the radiated power response, as in Hornresp.
- **Spec sheets above 200 Hz:** the model's cone is a rigid piston, so it misses the break-up and the gentler voice-coil roll-off of a real one. A driver with its maker's published response follows it there: the difference between the sheet and the same model on an infinite baffle (on axis, as sheets are measured) is applied to everything that driver radiates. It is lined up with the model over 200–400 Hz and faded in across that octave, so the bass stays the cabinet's own (below that the sheet shows the maker's test baffle or box). Its minimum phase comes with it, so group delay, step and decay follow too. Each driver in a cabinet gets its own sheet's correction; compression drivers are left out, as their sheets are measured on a horn. The SPL graph draws the model alone dotted (**T/S only**) wherever they differ: that is the curve to compare with Hornresp.
- Constants: c = 344 m/s, ρ = 1.205 kg/m³; vent leakage QL = 7.
- **Checked against Hornresp exports:** given the same numbers, a front-loaded horn matches to 0.000 dB and a vented box to about 0.05 dB RMS (`test/validate.js`).
- **Drawn against Hornresp:** the same front-loaded horn drawn as boards and measured by the app is within 0.15 dB of Hornresp's result from 10 to 500 Hz. That holds with the air path drawn from the throat, drawn from inside the front chamber, or found automatically. A pipe with the driver near its closed end, drawn the same three ways, is within 0.25 dB of the same pipe entered by its numbers (`test/drawn_vs_hornresp.js`).

**Limits.** It's a 1-D (plane-wave) model like Hornresp. It doesn't model the cabinet in 3-D, panel flex, port compression or driver non-linearity. Above Xmax the real driver compresses while the model keeps going, so treat red over-excursion as "not really reachable". Bends are approximations: at a bend the length and area depend on where you measure, in Hornresp too. Folding the horn above once moves its result away from the straight horn's, mostly above 100 Hz: by up to 0.8 dB with the path drawn down the middle, or 2.8 dB with the automatic path, which cuts the corners and comes out 2 % shorter. Very wide flares are approximations too.

---

## Running and building it yourself

```bash
git clone https://github.com/SpPank/orthocoustics-slice-lab.git
cd orthocoustics-slice-lab
node serve.js            # then open http://localhost:8765
```

Or just open `index.html` in a browser.

The app is built from `src/` into one file:

```bash
node build.js            # writes index.html and SliceHornLab.html
node test/dsp_test.js    # filter maths
node test/semi_test.js   # advanced driver model
node test/geomtest.js    # geometry engine
```

`npm test` runs the Hornresp comparisons: `test/validate.js` (the solver) and `test/drawn_vs_hornresp.js` (drawings measured into Hornresp's numbers). The Hornresp results they compare against are in `test/fixtures`, so Hornresp doesn't need to be installed.

`test/room_checks.js` runs accuracy checks inside the app (room reflections and modes, mic pickups and ears, the outer ear against KEMAR, the passive crossover with and without Zobel and trap, box directivity against the boundary-element solve, absorption, bounce convergence), on the GPU and the CPU. Open the app, then in the browser console: `await (await fetch('/test/room_checks.js')).text().then(eval); await roomChecks('all')`, or one phase: `'wall' 'box' 'modes' 'swap' 'mic' 'xo' 'pinna' 'dir' 'abs' 'conv'`. Use a scratch tab: it changes the mic and room while it runs.

| Path | What's in it |
|---|---|
| `src/core.js` | Acoustic solver: two-ports, radiation, driver models, DSP filters |
| `src/geom.js` | Geometry engine: boards, joints, cross-sections, chambers, auto air paths |
| `src/view3d.js` | The 3-D view (WebGL) |
| `src/app/*.js` | Editor, charts, room and mic, audio, import and export, one file per feature |
| `src/template.html`, `src/style.css` | Page markup and styles |
| `data/*.json` | Driver library, horns, traced driver outlines, default project |
| `tools/extract_profiles.py` | Traces driver outlines from vector technical drawings |

[ARCHITECTURE.md](ARCHITECTURE.md) is the code map for programmers: how the page is built, what each file holds, the main state and what happens after an edit. Run `npm install` once and `npm run format` before committing (Prettier).

The default project is `data/default_design.json`. Replace its `design` with any downloaded design file and rebuild to change what new visitors start with.

---

## Credits and data

- **S12BP, S21HL and S218BP** are B&C Speakers suggested designs (bcspeakers.com).
- **SKRAM** and **Skhorn** are designed by Josh Ricci (ZOD Audio); the SKRAM plans were shared by [TinkerandParty](https://tinkerandparty.com/) and the Skhorn plans are hosted by [JW Sound](https://www.jwsound.live/designs/riccis-skhorn-subwoofer), both with his permission. Please credit Josh if you use it commercially. **18" tapped horn** design by Speaker Box Maker; **1850 folded horn** by Rog Mogale. **Super Scooper** by Rog Mogale ([speakerplans.com](https://www.speakerplans.com/index.php?id=18superscooper)). **BC118** by All_1 on diyAudio ([thread](https://www.diyaudio.com/community/threads/boundary-control-bc-subwoofer-bc218-2-design.413237/)), after Tom Danley's BC218.
- Acoustic model after David McBean's **Hornresp**; this is an independent re-implementation, not affiliated with it.
- Advanced driver model after Thorborg & Futtrup, *JAES* 2011.
- Driver data from Parts Express product listings and B&C, Beyma, Celestion, Eminence, Faital Pro and Lavoce data sheets. The hi-fi brands come from the T/S tables on their Parts Express product pages (a few without a cone area there have it worked out from Vas, Fs and Mms). Check critical numbers against the current manufacturer data sheet.

### Wall absorption at bass

Room surfaces absorb according to how they're built, down through the bass. Gypsum board walls follow Bradley's measurements (NRC; J. Audio Eng. Soc. 45(4), 1997): a wall absorbs most (0.44) at its mass-air-mass resonance and that falls as (f₀/f)² above it, plus a little from the surface (0.045 one layer, 0.06 two layers or an insulated cavity, less when painted). Below the resonance it is taken to fall the same way (not measured). The choices: **Sheetrock** (1 layer each side of 3.5" studs, about 90 Hz), **Sheetrock, insulated** (about 64 Hz), **Sheetrock, 2 layers** (about 63 Hz), **Hardwood** on joists (Everest's values with an estimated resonance about 55 Hz), **Concrete**. Each bounce also depends on the **angle** it arrives at: the surface is treated as locally reacting with the impedance that gives that absorption, so near-perpendicular bounces lose the most and grazing ones the least.

### Directivity and scattering

Each radiator (cone, port, mouth) sends sound off like a flat piston of its own area (a horn on a compression driver uses its rated coverage instead: see **Horns and compression drivers**): the same in every direction while it is small next to the wavelength, narrowing as the frequency rises (2·J₁(ka·sinθ)/(ka·sinθ) in front, held at its 90° value further round). The cabinet then bends sound round itself like a rigid sphere with the source on its surface (the same exact series solution as the NPC ears): the same everywhere in the bass, shadowing the back and sides more as the wavelength shrinks next to the box. The sphere is the box's outside volume, 5% bigger. Against a boundary-element solve of a 330 × 330 × 270 mm sealed box with an 8" cone (Boundary Lab, test/bem_sealed_directivity.json), 30° to 180° off axis, 50 Hz to 1.6 kHz, this is 2.0 dB rms out, 5.6 dB at worst. The piston-only rule it replaced was 3.6 dB rms out, 11.3 dB at worst, too quiet behind the box. A real box's edges also ripple the on-axis response (the baffle step); that isn't added here. Every path to the mic, reflections included, gets the level for the direction it leaves the source in (a reflection's image faces the mirrored way), and each copy faces where its tilt and pan point it.

Room surfaces also **scatter**: each bounce sends a share of its energy off in all directions instead of the mirror one, rising with frequency (s_max·x²/(1+x²), x = f/500 Hz). That share leaves the mirror path and comes back as diffuse energy with no phase of its own, so it fills the deepest interference dips the way furniture, trim and uneven walls do in a real room. The Room panel's **Scattering** slider sets s_max, 0 to 100 % (typed, or middle-dragged a percent at a time): bare walls about 10 %, a furnished room 30 % (default), cluttered 50 % (projects saved with the old menu read as those). In an all-hardwood room at 4 bounces the ripple left after 1/3-octave smoothing, 2 to 16 kHz, is about 5.8 dB rms at 0 %, 3.1 at 10 %, 1.9 at 30 % and 1.4 at 60 %. At bass it hardly acts; above a few hundred hertz it takes the sim's 30 dB slots down to what a measurement shows. **Air absorption** (ISO 9613-1 at 20 °C, 50 % relative humidity: 4.7 dB/km at 1 kHz, 9.9 at 2 kHz, 30 at 4 kHz, 105 at 8 kHz, 365 at 16 kHz) is taken off every path over its whole length, on the CPU and the GPU alike (they agree within 0.001 dB), so the long many-bounce paths keep less treble than the direct sound: a 100 m path loses about 10 dB at 8 kHz. The exact image-source checks (TEST.scat0) leave it out. (When cabinets are stacked, each cabinet's diffuse part is folded into its own level, so between cabinets it is summed with their phase: a small approximation.)

### Bounces, panels on every bounce, and the GPU

**Bounces** (Mic bar slider, **0 to 20**; 10 for a new mic, 20 in the starting preset) is the most reflections any one path to the mic takes, counting walls, floor, ceiling and panels; 0 is the direct sound only. An older project's setting carries over. In a closed-in room the bass takes a while to settle: going two bounces further changes 20–100 Hz by about 1.6 dB at 10, 0.9 dB at 14 and 0.4 dB at 20 (the `'conv'` check in test/room_checks.js). Above 500 Hz it has settled by 10. More bounces cost time: in Dancing sim (about 1,800 ear positions × 600 frequencies) each cabinet takes about 0.7 s at 10, 1–1.6 s at 16 and 1.6–2.5 s at 20 on the GPU. Each reflection uses its surface's reflection at the path's own angle, binned into 192 steps of cos θ; at 10 bounces the binning is within 0.08 dB of the exact angles.

Each path's bounces are traced to where they land (the straight line through the mirrored rooms, folded back into the real one), so a panel, shelf or couch catches **every** bounce that lands on it, not just the first; the others use the bare surface.

The room's effect on each radiator (all paths, delays, bounces, panels, absorbers in the way, directivity, scattering) doesn't depend on the drive or DSP, so it is worked out once per room / mic / geometry for the whole frequency list. With **WebGPU** (Room and mic: **Acoustics Calculation Processor** set to **GPU**, the default when the browser has it) all of that runs on the graphics card in two passes: **trace** (one thread per mirror image of every radiator copy: its bounce counts and angles, which panels its bounces land on, which absorbers each of its legs crosses) and **sum** (64 threads per radiator and frequency share its paths: surface and panel reflections, absorber transmission, directivity, scattering, delay and 1/r). The CPU only describes the room, the panels, the absorber boxes and the sources, plus a few numbers per frequency (each surface's impedance, the scattering, the panels' reflections). It matches the CPU result to within 0.0001 dB at 1 to 16 bounces; moving the mic with two cabinets now returns in about 20 ms and shows the new response after about 70 ms (about 480 ms on the CPU). Without WebGPU (or with CPU picked) the same sums run on the CPU, as a background job a slice at a time (about 40 ms each, the app usable in between); its results go in the same cache as the GPU's, and once it has taken over a second its progress shows beside the processor switch (**Room 46%**). A change made while it works drops the job for the old settings. Switching to the GPU drops any CPU job still running. The note beside the switch gives each processor's own time (the GPU's: tracing, its passes and reading the answer back; the CPU job's: from starting to its answer). When several cabinets' room answers come in together they share one re-solve and redraw (simulateSoon) instead of one each, one after another. The GPU traces only the mirror images within the Bounces count (with every wall on, about an eighth of all the combinations) and asks for the card's full buffer size, so 20 bounces with all six surfaces fit. **Bounces** has its own box: type a count, or middle-drag it a bounce at a time.

### Measurements and smoothing

**Measurements…** on the SPL tab imports a measurement to overlay on the graph: from REW, File → Export → Export measurement as text (or .frd); any text or CSV with frequency and dB columns works. It is lined up with the sim's level on import (the median difference over the shown range, both 1/6 octave smoothed); change the offset or press **Align to the sim** again. **Sheet: (driver)** adds a driver's published response from its manufacturer (traced from their graph, 2.83 V / 1 m unless it says otherwise), lined up the same way. The sim takes each sheet's shape above 200 Hz (see How the simulation works) but stays a power response, so the sheet, measured on axis, sits above it where the cone beams. Measurements are kept with the project. The **smoothing** menu next to it (1/48 to 1/3 octave, power averaged as REW does) applies to the sim and the measurements alike.

### The tour

Every time the app opens, a welcome pop-up offers a tour: pop-ups that walk you through building a box and reading its results. Each one sits beside the part of the page it is about, and what is to be clicked pulses; nothing is dimmed or outlined and the page stays usable. On a blank design **Next** is the recommended button and **Skip** ends the tour. Once the project has work in it, **Continue my work** is the recommended button, and **Next** builds the tour's box in a new cabinet tab, leaving your design as it is. If you left the tutorial part-way (closed the page without Skip or Finish), the welcome offers **Continue tutorial** instead, which goes back to the step you were on, and **Start over** in place of Next.

1. The welcome.
2. The driver picker: search, Brand and Size, Import driver.
3. Pick the Panel tool.
4. Draw the first board, the baffle.
5. Drag the driver button beside the search box onto the baffle.
6. Flip it (F) or mount it (right-click the driver: front, flush or rear mount).
7. Pick the Box tool.
8. Point at the baffle and drag back until the box is about 18" deep inside: a sealed box.
9. See it in 3-D (the view's name → Drawing + Perspective).
10. 3D Navigation: every camera control.
11. Change the box width (the width box in the status line pulses).
12. Pick the Select tool.
13. Drag a corner.
14. "Oops, that's not right!": Ctrl+Z undoes it.
15. Shift + drag moves one board's end on its own: pull the bottom's back end in a couple of inches to open a gap.
16. Make it a ported box: a new board about 2" below the box, and the back panel's foot brought down onto it.
17. "Congratulations!", with the box's tuning.
18. The Decay tab.
19. What decay shows, and Qts: 0.45 and up suits a sealed box, below 0.35 a ported one, in between either, with the mounted driver's own Qts.
20. The Air velocity tab.
21. Where the port would chuff; turn up the Power slider to see it.
22. When the port passes its chuff limit, where and what to do about it.
23. Round the port's edges: the mouth's corners, then the throat's.
24. The Excursion tab.
25. Reading excursion against Xmax.
26. A high-pass filter: tick HPF in the DSP tab.
27. The wrap-up, with a link to this documentation.

Most steps have a **Show me** button that does the step in front of you, zooming in and out where needed. A step that asks you to do something ticks off when it is done, and most then move on by themselves; Next always works. **Take the tour** in the help panel opens it again.

### 18in Tapped Horn

**18in Tapped Horn**, from data/default_design.json, is our own 18" tapped horn.

### Room depth

The room runs from the back wall to the **furthest object** in it (the mic, a cabinet, a panel, shelf or couch), so nothing pokes out of it in 3-D, and the side view marks where it ends with a dashed line. For now this sets the room's bounds only: the far end is not a reflecting wall in the sound yet.

### System tab

In System and Room modes, its **Place in the stack** section. For the cabinet on screen: **copies** and their gap, **tilt**, **pan** (per copy), **off centre** (its spot across the room) and its **width**. For a selected acoustic panel or shelf: its surface and spot, its **air gap** (how far it stands off the wall, floor or ceiling; behind fiberglass it makes the panel absorb lower), width, copies, a **tilt** for fiberglass panels (every copy; + leans the top out from the wall, raises the far edge on the floor, lowers it on the ceiling; shelves and couches don't tilt), and a **pan for each copy** (a turn about the vertical through that copy's centre, + toward the right-hand wall as you face the speakers from the mic). A tilted or turned copy stands off the surface at an angle (pushed back into the room so it only touches the surface, i.e. it pivots on the edge against it), so it is no longer treated as a layer on the surface: it soaks the sound that crosses it, including on the way into the wall and back out. Its own angled face's reflection isn't modelled. The Mic tab keeps the room itself: walls, ceiling and room height, room width and materials. Room sizes there read in feet and inches (13'6") or metres to a tenth (4.1).
