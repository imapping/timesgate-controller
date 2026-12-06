# Screen case

A 3D-printed case for the Duinotech XC9026 7" HDMI touch screen (a "7inch HDMI LCD(H)" board), used as
the TimesGate's Now Playing display. It can stand on a desk or shelf, leaning back 18°, or hang on a wall.

Outside size: **170 × 129 × 22 mm**.

![The case from behind, with the two stand fins hooked into the keyholes](preview.png)

In use beside the turntable (an Audio-Technica AT-LP120XUSB), standing on its fins and showing Now Playing:

![The printed case on the cabinet beside the turntable, showing Billy Joel's My Life from Greatest Hits, side B, track 4](in-use.jpg)

| File | Print | Notes |
|---|---|---|
| `bezel.stl` | 1, face down | The front frame. Holds the screen at its four corner tabs. |
| `back.stl` | 1, back down | The back cover, with vents and two keyhole slots. |
| `fin.stl` | 2, flat | The stand. Each fin hooks into a keyhole. Leave them off to hang it on a wall. |
| `board-mount.stl` | 1, on its end | Instead of the fins: holds the case on top of an 18 mm board (see below). |
| `screen-case.scad` | | The OpenSCAD source. Every measurement is a named number at the top. |
| `bezel.3mf`, `back.3mf`, `fin.3mf` | | Bambu Studio projects for the case parts as printed on a Bambu Lab P2S (0.4 mm nozzle, 0.20 mm Standard, PLA Basic). |

It's drawn with the picture upright and the orange ribbon edge at the bottom, as the screen is used on
the Pi. The sockets are on the right and the menu buttons on the left.

## Printing

- PLA or PETG, 0.2 mm layers, 3 walls, 15–20% infill. No supports needed.
- The bezel prints with its front on the bed, so the front comes out smooth. A textured sheet gives
  it a matte finish.
- Print the fins in PETG if you have it: the hooks carry the screen's weight.

## Hardware

- 4 × **M2.5 × 16 mm** screws (pan head). They go in from the back, through the board's corner tabs,
  and cut their own thread in the bezel's posts. Don't over-tighten. Machine screws or self-tapping
  screws both work.
- For the wall: 2 screws, 90 mm apart and level, with heads 7–9 mm across, left standing about 3 mm out.

## Assembly

1. Lay the bezel face down and drop the screen in, glass first. Its tabs sit on the four posts.
2. Put the back on. The side with the big opening goes over the sockets.
3. Screw the four corners from the back.
4. **To stand it:** push each fin's hook into a keyhole's round end, then slide the fin up into the
   slot. Stand it on the fins and the case's bottom edge.
5. **To hang it:** put the keyholes over the wall screws and let it drop into the slots.

The menu buttons (exit, down/right, up/left, menu, power) are reached through the slot in the left
side, with a fingernail or a pen. You'll rarely need them.

## Board mount (instead of the fins)

`board-mount.stl` holds the case on top of a board, such as a cabinet's back board, with no screws.
It's one printed piece: a clip that pushes down over the board's top edge (small ridges inside grip the
wood without marking it), and a plate with two hooks that fit the case's keyholes. Lift the case onto
the hooks and let it drop into the slots, as with the fins. It leans the screen back 10°, with its
bottom edge 20 mm above the board.

![The mount on a board's top edge, with the case hanging on it](board-mount-preview.png)

- It's made for an **18 mm** board. Set `board` in `board-mount.scad` for another thickness.
- **A curved top edge** is fine: the clip grips the board's flat faces. Where the edge isn't level,
  measure its slope there (a phone's level app laid on the edge) and set `slope`, in degrees, rising to
  the right. The plate is turned to match, so the screen still hangs level (up to about ±12°).
- `lift` (the screen's height above the board) and `lean` (its tilt) can be changed too.
- **Print** it standing on one end of the clip, as the STL is laid out, with a brim. Only the two hooks
  need a little support, as their heads overhang. PETG is best, as the clip flexes onto the board; PLA works.
- **Too tight or too loose** on the board: lower or raise `grip` (how far the ridges stand out,
  0.45 mm a side).

```
openscad -D 'part="mount"' -o board-mount.stl board-mount.scad
```

## If something doesn't fit

The measurements were taken with a ruler, so a few may be out by half a millimetre. Change the number
at the top of `screen-case.scad` and render that part again:

```
openscad -D 'part="bezel"' -o bezel.stl screen-case.scad
openscad -D 'part="back"'  -o back.stl  screen-case.scad
openscad -D 'part="fin"'   -o fin.stl   screen-case.scad
```

- **The glass presses on the bezel, or rattles:** `K` (glass + LCD thickness) or `glassGap`.
- **The screen is too tight or too loose side to side:** `fit`.
- **The window shows the black border or cuts into the picture:** the borders `C`–`F`, or `win_m`.
- **The screw holes don't line up:** `S`, `G` and `H`.
- **A plug won't seat:** the socket opening in `side_cuts()`.
- **A different lean:** `tilt`, then print new fins.

`part="assembly"` shows everything together, and `part="section"` shows a slice through the right-hand
screws.
