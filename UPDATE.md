# Orthocoustics Slice Lab 0.1: what's new

December 2026.

## Major improvements

### A side panel you lay out yourself

Everything under the drawing's right-hand side is now a set of tabs: **Graph**, **Outliner**, **DSP**, **Properties**, and in the
bigger modes **System** and **Mic**. Drag a tab to rearrange the panel:

- onto other tabs to join them;
- onto any side of a page to sit beside, above or below it;
- by the empty strip beside a group's tabs to move the whole group.

Drag the lines between groups to resize them. Each page scrolls on its own, and the layout is remembered.

Inside a tab, settings are grouped into sub-tabs down the left side (Results, Box modes, Build, Acoustics…). You can arrange
these the same way. **Properties** shows the selected object, with the cabinet's own settings below it. With nothing selected
it shows just the cabinet.

### The Outliner

A tree of the whole project: the cabinet, then its boards, drivers and air paths, plus panels and listeners in Room mode.

- Click a row to select it; Shift or Ctrl adds to the selection.
- Double-click a name to rename it.
- Hover a row to light the object up in the drawing.
- Use the eye to hide a cabinet, panel or listener.
- Search to filter the list.

### Modes and the View menu

The app now has three working modes:

- **Cabinet:** one box.
- **System:** cabinets in a stack.
- **Room:** acoustics and the listening room.

Each mode shows only the tools that belong to it. The new **View** menu picks the mode, switches the drawing between 2-D and
3-D, and opens flat **Top / Bottom / Front / Back** views you can edit. It also turns the overall dimensions on or off and
picks which tabs the side panel shows.

### Rounded and bevelled board edges

Any free board corner can be bevelled or rounded over:

- drag the corner into the board to set the size;
- drag the bevel's end along the face to set its angle;
- double-click to switch between round and straight.

Mitred and through-board corners work too. Round-overs at a port's openings now raise its chuffing limit, worked out from the
actual edges, so rounding a port's edges shows up directly on the Air velocity graph.

### Standing waves inside the box

Each chamber's standing waves are now simulated along its length, and a **Box modes** list shows every mode with the ones
inside the box's playing band marked.

### Smarter air paths

The automatic path finder places ports where they really start and end:

- legs are centred where the channel is narrowest;
- square bends get a 45° bevel;
- port ends sit on their openings.

Rounded-over port ends no longer throw the throat into the box.

### The tutorial, rebuilt

The guided tour now walks through a full ported box:

1. Draw the baffle and mount the driver.
2. Build the box from it and look around in 3-D.
3. Change the width.
4. Open a gap with a Shift-drag, then turn it into a real port.
5. Round the port's edges.
6. Tame the excursion with a high-pass filter.

Most steps have a **Show me** button that does the step in front of you, zooming in and out where needed. The tour waits for
each step to be done before it moves on.

### Drivers

- **Mounting:** front, flush or rear. Flush mounting is cut into the baffle as a true rebate in 3-D.
- **Drawing:** the basket runs from the flange straight back to the magnet, in both views.
- **Fit checks:** the count and the position slider are limited to what actually fits, and a driver can never be slid into
  another board.
- **Properties:** the driver's settings are split into Driver, T/S parameters and Model.

### Drawing and editing

- **End alignment:** a board's ends, both while drawing and while dragging, snap flush with other boards' front or back faces
  within 10 px. A dotted red guide shows what they lined up with.
- **End handles:** a 10 px ring that always takes priority over bevel handles.
- **Shift-drag:** moves one end without its joined neighbours.
- **The Box tool:** builds a whole box from an existing panel.
- **Typed sizes:** lengths can be typed with any unit (", in, mm, cm, m). Boards show and accept both inside and outside
  lengths.

## Smaller improvements

- New **Studio Bass Reflex (LAB 12C)** preset.
- The graph's frequency and SPL range sliders sit inside the graph. SPL runs 60 dB to a top set in 10 dB steps.
- The target curve's buttons sit under Flat EQ in the DSP tab, and **+ Add PEQ** follows the last band.
- The tab you have open shows whose settings they are, such as the cabinet's name or the selected driver.
- Board **Thickness** is a ½" / ¾" / 1" slider, and **Resize from** is a normal setting.
- The Drawing settings (board names, automatic paths, centring) moved to **Preferences**.
- The **Align** button has a shortcut key, **=**.
- Room mode has a **Room height** slider. Room sizes read in feet and inches (13'6") or metres (4.1).
- The driver panel is about half its old height, with settings side by side.
- The width box pulses during its tutorial step.
- The tutorial ends with a short wrap-up and a link to the documentation.
- Fixes: side panel sections no longer appear twice, and a driver's panels no longer linger after selecting a board. The
  resize lines follow the mouse exactly, a dragged corner no longer tilts its board, and the automatic path no longer lands
  inside a shelf.
