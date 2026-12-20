// Station Breach: the three sectors.
//
//   #  wall (the look varies by place)   %  lit panel wall    $  reactor / screens wall   =  hazard wall
//   .  floor     D  door     R B Y  doors needing the red / blue / yellow keycard     X  the way out
//   P  start (facing east, or the direction given by `face`)
//   c  crawler (fast, bites)   d  drone (keeps away, shoots)   s  sentinel (big, bursts of shots)
//   h  medkit   a  energy cells   g  scatter rifle   r b y  keycards
const LEVELS = [
  {
    name: 'Docking Bay',
    face: 0,
    map: [
      '########################',
      '#P....#.........#......#',
      '#.....#...c.....#..h...#',
      '#.....D.........D......#',
      '#..a..#.........#...d..#',
      '###D###....a....#......#',
      '#.....######D####..g...#',
      '#..h..#.........###R####',
      '#.....D..c...d..#......#',
      '#..c..#.........#...X..#',
      '#.....#....r....#......#',
      '########################',
    ],
  },
  {
    name: 'Reactor Core',
    face: 0,
    map: [
      '############################',
      '#P...#.......#.......#.....#',
      '#....D...c...D...d...D..a..#',
      '#....#.......#.......#.....#',
      '##D######D######D#####..c..#',
      '#......#..........#..#.....#',
      '#..a...#..%....%..#..###B###',
      '#......D....$$....D..#.....#',
      '#...c..#....$$....#..#..X..#',
      '#......#..%....%..#..#.....#',
      '##D#####..........#..#..h..#',
      '#......#....d.....#..#.....#',
      '#..b...####D#######..#######',
      '#......D...........c.......#',
      '#..d...#..h.....a..........#',
      '############################',
    ],
  },
  {
    name: 'Command Deck',
    face: 0,
    map: [
      '##############################',
      '#P...#.......#.......#.......#',
      '#....D...c...D...d...D...a...#',
      '#....#.......#.......#.......#',
      '##D######D######D#####D#######',
      '#............................#',
      '#..d.......h.........c.......#',
      '#####Y######D#######R#########',
      '#.......#.......#............#',
      '#...r...#...y...#..%....%....#',
      '#..c....#..d....#.....s......#',
      '#.......#.......#..%..d.%....#',
      '#..h....#...a...#.........X..#',
      '##############################',
    ],
  },
];

const WALLS = '#%$=';
const DOORS = 'DRBY';
const KEY_OF = { R: 'red', B: 'blue', Y: 'yellow' };

// Checks a level can be finished: every row the same width, closed in, one start, and the way out
// reachable picking up keycards on the way. Returns a list of problems (empty if fine).
function check(level) {
  const m = level.map, h = m.length, w = m[0].length, out = [];
  m.forEach((row, y) => { if (row.length !== w) out.push(`row ${y} is ${row.length} wide, not ${w}`); });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if ((y === 0 || x === 0 || y === h - 1 || x === w - 1) && !WALLS.includes(m[y][x])) out.push(`edge open at ${x},${y}`);
  }
  let start = null;
  m.forEach((row, y) => [...row].forEach((c, x) => { if (c === 'P') start = [x, y]; }));
  if (!start) return out.concat('no start');
  const keys = new Set();
  for (let pass = 0; pass < 4; pass++) {
    const seen = new Set([start.join()]), todo = [start];
    let exit = false;
    while (todo.length) {
      const [x, y] = todo.pop(), c = m[y][x];
      if (c === 'X') exit = true;
      if ('rby'.includes(c) && c !== '.') keys.add({ r: 'red', b: 'blue', y: 'yellow' }[c]);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, n = m[ny]?.[nx];
        if (n === undefined || WALLS.includes(n) || seen.has(nx + ',' + ny)) continue;
        if (KEY_OF[n] && !keys.has(KEY_OF[n])) continue;
        seen.add(nx + ',' + ny); todo.push([nx, ny]);
      }
    }
    if (exit) return out;
  }
  return out.concat('the way out cannot be reached');
}

if (typeof module === 'object') module.exports = { LEVELS, WALLS, DOORS, KEY_OF, check };
