// Board mount for the screen case: one printed piece, no screws. A clip grips the top edge of a board
// (the cabinet's curved back board, 18 mm thick), and the case hangs on two hooks that fit its
// keyholes, like the stand fins, leaning back a little. Lift the case on, and it drops into place.
//
// The board's faces are flat; only its top edge curves, and the clip holds by the faces. Over the
// clip's length a gentle arch bows by well under a millimetre. Where the top edge isn't level, set
// `slope` to its angle there (a phone's level app laid on the edge gives it): the plate is turned to
// match, so the screen still hangs level. Up to about ±12°.
//
// Render:  openscad -D 'part="mount"' -o board-mount.stl board-mount.scad   (mount | assembly)
//
// Coordinates: X along the board (to the right, seen from the front), Y up from the board's top edge,
// Z towards you from the board's front face.

part = "assembly";

// ---------- the board, and how the mount sits on it ----------
board  = 18;     // board thickness
slope  = 0;      // the top edge's slope where the mount goes, in degrees (+ rising to the right)
lift   = 20;     // the case's bottom edge this far above the top of the board
lean   = 10;     // the screen leans back this much from upright

// ---------- the clip ----------
L      = 140;    // length along the board (the plate is as wide; both hide behind the 170 mm case)
reach  = 30;     // how far down the board's faces the arms go
arm    = 3.5;    // arm thickness
bridge = 4;      // the top of the clip, over the board's edge
fitc   = 0.4;    // clearance: the slot is board + fitc
grip   = 0.45;   // the ridges inside stand out this much on each side, so the arms press on the wood

// ---------- the plate and hooks ----------
plateT = 5;      // plate thickness
frame  = 14;     // the plate is a frame this wide, to save plastic

// From screen-case.scad (keep in step with it): the keyholes, and where they are on the case.
keyX   = 45;     // keyholes this far either side of the case's middle
uKey   = 92.6;   // the top of a keyhole slot, up the case's back from its bottom edge
caseW  = 170.2;  caseH = 129.2;  caseD = 23;
backT  = 2;      // the case's back plate
neck   = 4.4;    // a hook's neck: fits the 5 mm slot
headW  = 8;      // a hook's head: through the 11 mm entry, not through the slot
headT  = 2.2;

$fn = 48;

// ---------- derived ----------
slot = board + fitc;
zFront = fitc / 2;  zBack = -board - fitc / 2;          // the slot's faces
zf = -board / 2 + plateT / 2;                           // the plate's front face, at its bottom
u0 = (lift - bridge) / cos(lean);                       // the case's bottom edge, up the plate
uHook = u0 + uKey;                                      // the hooks, up the plate
uTop = uHook + 13;
uLow = -(bridge + L / 2 * abs(tan(slope)) + 3);         // the plate reaches down into the clip at every slope

// Plate coordinates: x across, u up the plate's front face (leaning back), w into the plate (backwards).
// The plate is turned by -slope about the hooks' middle, so it's level when the clip sits on the slope.
yHook = bridge + uHook * cos(lean);
module on_plate() translate([0, yHook, 0]) rotate([0, 0, -slope]) translate([0, -yHook, 0])
  multmatrix([[1, 0, 0, 0], [0, cos(lean), -sin(lean), bridge], [0, -sin(lean), -cos(lean), zf], [0, 0, 0, 1]]) children();

// ---------- the clip ----------
module clip() {
  difference() {
    translate([-L / 2, -reach, zBack - arm]) cube([L, reach + bridge, slot + 2 * arm]);
    translate([-L / 2 - 1, -reach - 1, zBack]) cube([L + 2, reach + 1, slot]);
    // a lead-in at the bottom of each arm, so it starts over the board easily
    for (z = [zFront, zBack]) translate([0, -reach, z]) rotate([0, 90, 0]) rotate([0, 0, 45]) cube([2.4, 2.4, L + 2], center = true);
  }
}
// ridges along the inside of both arms (added after the board's space is cut out)
module ridges() for (y = [-9, -21]) for (z = [zFront + 1.5 - grip, zBack - 1.5 + grip])
  translate([0, y, z]) rotate([0, 90, 0]) cylinder(r = 1.5, h = L, center = true);
module slot_space() translate([-L, -reach - 30, zBack]) cube([L * 2, reach + 30, slot]);

// ---------- the plate: a frame holding the hooks ----------
// Printed standing on one end, so the opening is pointed at both ends (no flat overhangs).
module plate_shape() {
  a = L / 2 + 30;                       // wider than the clip: the ends are cut flat afterwards
  b0 = u0 + frame - 4;                  // the opening, bottom
  b1 = uHook - 9;                       // and top
  h = (b1 - b0) / 2;
  ax = L / 2 - frame;
  difference() {
    translate([-a, uLow]) square([2 * a, uTop - uLow]);
    polygon([[-ax, b0 + h], [-ax + h, b0], [ax - h, b0], [ax, b0 + h], [ax - h, b1], [-ax + h, b1]]);
  }
}
module plate() {
  on_plate() {
    linear_extrude(plateT) plate_shape();
    // hooks: a neck through the case's back plate, then a head behind it
    for (s = [-1, 1]) translate([s * keyX, uHook, 0]) {
      translate([-neck / 2, -neck / 2, -(backT + 0.4)]) cube([neck, neck, backT + 0.4 + 0.5]);
      translate([-headW / 2, -neck / 2, -(backT + 0.4) - headT]) cube([headW, neck, headT]);
    }
  }
}

module mount() {
  intersection() {
    union() { difference() { union() { clip(); plate(); } slot_space(); } ridges(); }
    translate([-L / 2, -200, -200]) cube([L, 400, 400]);   // flat ends
  }
}

// ---------- preview: the board's edge, the mount, and the case hanging on it ----------
module assembly() {
  rotate([0, 0, slope]) {
    color("#8a5a2b") translate([-160, -70, -board]) cube([320, 70, board]);
    color("#d99a3a") mount();
    color("#333", 0.85) on_plate() translate([-caseW / 2, u0, -caseD]) cube([caseW, caseH, caseD]);
  }
}

// ---------- output ----------
// Printed standing on its left end: the clip's U and the plate's edge are on the bed, the ridges and
// hooks are drawn within each layer (so they don't depend on layers sticking together), and nothing
// needs supports. A brim helps it stay put, as it's tall.
if (part == "mount") translate([0, 0, L / 2]) rotate([0, -90, 0]) mount();
else if (part == "alone") rotate([90, 0, 0]) mount();      // previews: upright, seen from the front
else rotate([90, 0, 0]) assembly();
