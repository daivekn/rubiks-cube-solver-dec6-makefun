// Rubik's Cube solver for make.fun rubiks-cube-solver-01-run-20261206: two-phase search (Kociemba/cubejs-derived, MIT, see
// LICENSE/NOTICE) extended with extra pruning tables, a sound face-group break prune, 3-axis conjugate views,
// premoves and a deterministic node-budget driver. Counts nodes, never the clock.
// The 3x3x3 cube of rubiks-cube-solver-01: make.fun's cubie model, ported from cubejs 1.3.2's src/cube.coffee (MIT,
// "Copyright (c) 2013-2017 Petri Lehtinen <petri@digip.org>", "Copyright (c) 2018 Ludovic Fernandez"), the face turns
// only. Pure: it reads nothing but its arguments. The generator, the checker and the kit's solvers share it.
//
// The facelet string (cube.txt) is Kociemba's: 54 letters, the faces in the order U, R, F, D, L, B, nine facelets
// each, read row by row as the face is seen from outside the cube with U up for R, F, L and B, F at the bottom of U's
// picture and F at the top of D's. Each letter names the face whose centre colour the facelet has, so the solved cube
// is UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB. The net, facelet numbers 1 to 9 a face:
//
//              U1 U2 U3
//              U4 U5 U6
//              U7 U8 U9
//    L1 L2 L3  F1 F2 F3  R1 R2 R3  B1 B2 B3
//    L4 L5 L6  F4 F5 F6  R4 R5 R6  B4 B5 B6
//    L7 L8 L9  F7 F8 F9  R7 R8 R9  B7 B8 B9
//              D1 D2 D3
//              D4 D5 D6
//              D7 D8 D9
//
// A move is a face letter (U, R, F, D, L or B) for a clockwise quarter turn of that face as seen looking at it, the
// letter and 2 for a half turn, or the letter and ' for a counter-clockwise quarter turn: the half-turn metric, each
// counting as one move. The centres never move.

const FACES = 'URFDLB';

// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB and edges UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR, numbered so.
const [URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB] = [0, 1, 2, 3, 4, 5, 6, 7];
const [UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** The six face turns as cubie permutations and orientation changes (cubejs's Cube.moves, U R F D L B). */
const BASIC = Object.freeze([
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
]);

/** A cube in cubie form: cp, co (8 corners), ep, eo (12 edges). */
class Cube {
  constructor(o) {
    this.cp = o ? o.cp.slice() : [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = o ? o.co.slice() : [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = o ? o.ep.slice() : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = o ? o.eo.slice() : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }

  clone() {
    return new Cube(this);
  }

  /** This cube times `m` (a BASIC turn or any cube), restricted to the corners. */
  cornerMultiply(m) {
    const cp = new Array(8);
    const co = new Array(8);
    for (let to = 0; to < 8; to++) {
      const from = m.cp[to];
      cp[to] = this.cp[from];
      co[to] = (this.co[from] + m.co[to]) % 3;
    }
    this.cp = cp;
    this.co = co;
    return this;
  }

  /** This cube times `m`, restricted to the edges. */
  edgeMultiply(m) {
    const ep = new Array(12);
    const eo = new Array(12);
    for (let to = 0; to < 12; to++) {
      const from = m.ep[to];
      ep[to] = this.ep[from];
      eo[to] = (this.eo[from] + m.eo[to]) % 2;
    }
    this.ep = ep;
    this.eo = eo;
    return this;
  }

  /** Applies move number `m` (face x 3 + power: power 0 a quarter turn, 1 a half, 2 a counter-quarter). */
  turn(m) {
    const face = BASIC[(m / 3) | 0];
    for (let k = 0; k <= m % 3; k++) this.cornerMultiply(face).edgeMultiply(face);
    return this;
  }

  /** Applies a list of move numbers. */
  apply(moves) {
    for (const m of moves) this.turn(m);
    return this;
  }

  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }

  /** The facelet string (the header). */
  toFacelets() {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
    for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + this.co[i]) % 3]] = CORNER_COLOR[this.cp[i]][n];
    for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + this.eo[i]) % 2]] = EDGE_COLOR[this.ep[i]][n];
    return out.join('');
  }

  /** The cube a facelet string names (the header), or null when it names none a cube can be in. */
  static fromFacelets(s) {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
    const c = new Cube();
    const seenC = new Set();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
      const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
      const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j);
      c.cp[i] = j;
      c.co[i] = ori;
    }
    const seenE = new Set();
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_FACELET[i][0]];
      const b = s[EDGE_FACELET[i][1]];
      let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
      let o = 0;
      if (j < 0) {
        j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
        o = 1;
      }
      if (j < 0 || seenE.has(j)) return null;
      seenE.add(j);
      c.ep[i] = j;
      c.eo[i] = o;
    }
    if (c.toFacelets() !== s) return null;
    return c;
  }
}

/** The name of move number m: U, U2, U', R, ... */
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

/** A move string (moves separated by white space) as move numbers, or null when a token is no move. */
function parseMoves(text) {
  const out = [];
  for (const tok of text.split(/\s+/)) {
    if (tok === '') continue;
    const m = /^([URFDLB])([2']?)$/.exec(tok);
    if (m === null) return null;
    out.push(FACES.indexOf(m[1]) * 3 + (m[2] === '' ? 0 : m[2] === '2' ? 1 : 2));
  }
  return out;
}

// make.fun's two-phase solver for rubiks-cube-solver-01: Herbert Kociemba's algorithm as cubejs 1.3.2 implements it
// (src/solve.coffee: its coordinates, move tables, pruning tables and move restrictions; MIT, "Copyright (c)
// 2013-2017 Petri Lehtinen <petri@digip.org>", "Copyright (c) 2018 Ludovic Fernandez"), ported to an ES module on
// typed arrays, with one change of driver: solve() keeps searching after its first solution for shorter ones, as
// Kociemba's own Cube Explorer does, until a node budget is spent. Deterministic: it counts nodes, never the clock.
//
//   initTables()                                     builds the tables once (about a second)
//   solve(cube, {maxLength, nodes, first})           {moves, nodes}: the shortest solution it found within maxLength
//                                                    moves and `nodes` search nodes; with `first`, the first one


// ---------------------------------------------------------------- coordinates (cubejs's Include)

const Cnk = (n, k) => {
  if (n < k) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) {
    s *= i;
    s /= j;
  }
  return s;
};
const factorial = (n) => {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};
const rotateLeft = (a, l, r) => {
  const t = a[l];
  for (let i = l; i < r; i++) a[i] = a[i + 1];
  a[r] = t;
};
const rotateRight = (a, l, r) => {
  const t = a[r];
  for (let i = r; i > l; i--) a[i] = a[i - 1];
  a[l] = t;
};

/** cubejs's permutationIndex: {get(cube), set(cube, index)} for the cubies start..end of the corners or the edges. */
function permutationIndex(corners, start, end, fromEnd = false) {
  const maxOur = end - start;
  const maxB = factorial(maxOur + 1);
  const maxAll = corners ? 7 : 11;
  const name = corners ? 'cp' : 'ep';
  const our = new Array(maxOur + 1).fill(0);
  return {
    set(cube, index) {
      for (let i = 0; i <= maxOur; i++) our[i] = i + start;
      let b = index % maxB;
      let a = (index / maxB) | 0;
      const perm = cube[name];
      for (let i = 0; i <= maxAll; i++) perm[i] = -1;
      for (let j = 1; j <= maxOur; j++) {
        let k = b % (j + 1);
        b = (b / (j + 1)) | 0;
        while (k > 0) {
          rotateRight(our, 0, j);
          k--;
        }
      }
      let x = maxOur;
      if (fromEnd) {
        for (let j = 0; j <= maxAll; j++) {
          const c = Cnk(maxAll - j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[maxOur - x];
            a -= c;
            x--;
          }
        }
      } else {
        for (let j = maxAll; j >= 0; j--) {
          const c = Cnk(j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[x];
            a -= c;
            x--;
          }
        }
      }
      return cube;
    },
    get(cube) {
      const perm = cube[name];
      for (let i = 0; i <= maxOur; i++) our[i] = -1;
      let a = 0;
      let b = 0;
      let x = 0;
      if (fromEnd) {
        for (let j = maxAll; j >= 0; j--) {
          if (start <= perm[j] && perm[j] <= end) {
            a += Cnk(maxAll - j, x + 1);
            our[maxOur - x] = perm[j];
            x++;
          }
        }
      } else {
        for (let j = 0; j <= maxAll; j++) {
          if (start <= perm[j] && perm[j] <= end) {
            a += Cnk(j, x + 1);
            our[x] = perm[j];
            x++;
          }
        }
      }
      for (let j = maxOur; j >= 0; j--) {
        let k = 0;
        while (our[j] !== start + j) {
          rotateLeft(our, 0, j);
          k++;
        }
        b = (j + 1) * b + k;
      }
      return a * maxB + b;
    },
  };
}

const COORD = {
  twist: {
    set(cube, twist) {
      let parity = 0;
      for (let i = 6; i >= 0; i--) {
        const ori = twist % 3;
        twist = (twist / 3) | 0;
        cube.co[i] = ori;
        parity += ori;
      }
      cube.co[7] = (3 - (parity % 3)) % 3;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i];
      return v;
    },
  },
  flip: {
    set(cube, flip) {
      let parity = 0;
      for (let i = 10; i >= 0; i--) {
        const ori = flip % 2;
        flip = (flip / 2) | 0;
        cube.eo[i] = ori;
        parity += ori;
      }
      cube.eo[11] = (2 - (parity % 2)) % 2;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i];
      return v;
    },
  },
  URFtoDLF: permutationIndex(true, 0, 5),
  URtoUL: permutationIndex(false, 0, 2),
  UBtoDF: permutationIndex(false, 3, 5),
  URtoDF: permutationIndex(false, 0, 5),
  FRtoBR: permutationIndex(false, 8, 11, true),
};

const cornerParity = (cube) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++;
  return s % 2;
};

// ---------------------------------------------------------------- tables (cubejs's moveTables and pruningTables)

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_FRtoBR = 11880;
const N_SLICE1 = 495;
const N_SLICE2 = 24;
const N_URFtoDLF = 20160;
const N_URtoDF = 20160;
const N_URtoUL = 1320;
const N_UBtoDF = 1320;
const N_PARITY = 2;

const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];
const PARITY_FLAT = new Int8Array(36);
for (let p = 0; p < 2; p++) for (let mm = 0; mm < 18; mm++) PARITY_FLAT[p * 18 + mm] = PARITY_MOVE[p][mm];

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const FACE = new Int8Array(18);
for (let m = 0; m < 18; m++) FACE[m] = (m / 3) | 0;
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

/** The moves allowed after a move of face f (no face twice running, opposite faces only in the order U D, R L, F B). */
const NEXT1 = Array.from({ length: 7 }, (_, last) => {
  const out = [];
  for (let face = 0; face < 6; face++) if (last === 6 || (face !== last && face !== last - 3)) for (let p = 0; p < 3; p++) out.push(face * 3 + p);
  return Int8Array.from(out);
});
const NEXT2 = Array.from({ length: 7 }, (_, last) => Int8Array.from(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))));

const T = {};

function moveTable(corners, coord, size) {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  const apply = corners ? 'cornerMultiply' : 'edgeMultiply';
  for (let i = 0; i < size; i++) {
    COORD[coord].set(cube, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) {
        cube[apply](BASIC[j]);
        table[i * 18 + j * 3 + k] = COORD[coord].get(cube);
      }
      cube[apply](BASIC[j]);
    }
  }
  return table;
}

const N_EPERM = 40320;
const N_CCOMB = 140;

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040];
function lehmerEncode(p) {
  let v = 0;
  for (let i = 0; i < 8; i++) {
    let c = 0;
    for (let j = i + 1; j < 8; j++) if (p[j] < p[i]) c++;
    v = v * (8 - i) + c;
  }
  return v;
}
function lehmerDecode(v) {
  const avail = [0, 1, 2, 3, 4, 5, 6, 7];
  const p = new Array(8);
  for (let i = 0; i < 8; i++) {
    const f = factorial(7 - i);
    const k = (v / f) | 0;
    v -= k * f;
    p[i] = avail.splice(k, 1)[0];
  }
  return p;
}
function combRank4(pos) {
  // pos: 4 ascending positions in 0..7
  return Cnk(pos[0], 1) + Cnk(pos[1], 2) + Cnk(pos[2], 3) + Cnk(pos[3], 4);
}
function combDecode4(rank) {
  const pos = [0, 0, 0, 0];
  let r = rank;
  for (let k = 4; k >= 1; k--) {
    let p = k - 1;
    while (Cnk(p + 1, k) <= r) p++;
    pos[k - 1] = p;
    r -= Cnk(p, k);
  }
  return pos;
}
function ccombOf(cp, parity) {
  const pos = [];
  for (let i = 0; i < 8; i++) if (cp[i] >= 0 && cp[i] <= 3) pos.push(i);
  return combRank4(pos) * 2 + parity;
}
function permParity(p) {
  let s = 0;
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) if (p[j] < p[i]) s++;
  return s % 2;
}

/** Builds every table once. */
function initTables() {
  if (T.ready) return;
  T.twist = moveTable(true, 'twist', N_TWIST);
  T.flip = moveTable(false, 'flip', N_FLIP);
  T.FRtoBR = moveTable(false, 'FRtoBR', N_FRtoBR);
  T.URFtoDLF = moveTable(true, 'URFtoDLF', N_URFtoDLF);
  T.URtoDF = moveTable(false, 'URtoDF', N_URtoDF);
  T.URtoUL = moveTable(false, 'URtoUL', N_URtoUL);
  T.UBtoDF = moveTable(false, 'UBtoDF', N_UBtoDF);
  T.merge = new Int32Array(336 * 336);
  const a = new Cube();
  const b = new Cube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      COORD.URtoUL.set(a, x);
      COORD.UBtoDF.set(b, y);
      let v = 0;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) {
            v = -1;
            break;
          }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = v === -1 ? -1 : COORD.URtoDF.get(b);
    }
  }
  // Slice (495) move table derived from FRtoBR.
  const sliceMove = new Int32Array(N_SLICE1 * 18);
  for (let sl = 0; sl < N_SLICE1; sl++) for (let m = 0; m < 18; m++) sliceMove[sl * 18 + m] = (T.FRtoBR[sl * 432 + m] / 24) | 0;
  T.sliceMove = sliceMove;

  // Frontier BFS over a queue buffer; expand(state, emit) specialized per table below.
  function bfs(size, expand) {
    const table = new Uint8Array(size).fill(255);
    table[0] = 0;
    const q = new Int32Array(size);
    let head = 0, tail = 0;
    q[tail++] = 0;
    let depth = 0, levelEnd = 1;
    while (head < tail) {
      const i = q[head++];
      expand(i, (j) => {
        if (table[j] === 255) {
          table[j] = depth + 1;
          q[tail++] = j;
        }
      });
      if (head === levelEnd) {
        depth++;
        levelEnd = tail;
      }
    }
    return table;
  }

  const MV_TW = T.twist, MV_FL = T.flip, MV_FR = T.FRtoBR, MV_URF = T.URFtoDLF, MV_URD = T.URtoDF;
  T.sliceTwist = bfs(N_SLICE1 * N_TWIST, (i, emit) => {
    const slice = i % N_SLICE1, twist = (i / N_SLICE1) | 0, t18 = twist * 18, s18 = slice * 18;
    for (let m = 0; m < 18; m++) emit(MV_TW[t18 + m] * N_SLICE1 + sliceMove[s18 + m]);
  });
  T.sliceFlip = bfs(N_SLICE1 * N_FLIP, (i, emit) => {
    const slice = i % N_SLICE1, flip = (i / N_SLICE1) | 0, f18 = flip * 18, s18 = slice * 18;
    for (let m = 0; m < 18; m++) emit(MV_FL[f18 + m] * N_SLICE1 + sliceMove[s18 + m]);
  });
  T.sliceURFtoDLFParity = bfs(N_SLICE2 * N_URFtoDLF * N_PARITY, (i, emit) => {
    const parity = i & 1, tmp = i >> 1, slice = tmp % N_SLICE2, c = (tmp / N_SLICE2) | 0, c18 = c * 18, s18 = slice * 18, p18 = parity * 18;
    for (let k = 0; k < 10; k++) {
      const m = MOVES2[k];
      emit((MV_URF[c18 + m] * N_SLICE2 + MV_FR[s18 + m]) * 2 + PARITY_FLAT[p18 + m]);
    }
  });
  T.sliceURtoDFParity = bfs(N_SLICE2 * N_URtoDF * N_PARITY, (i, emit) => {
    const parity = i & 1, tmp = i >> 1, slice = tmp % N_SLICE2, c = (tmp / N_SLICE2) | 0, c18 = c * 18, s18 = slice * 18, p18 = parity * 18;
    for (let k = 0; k < 10; k++) {
      const m = MOVES2[k];
      emit((MV_URD[c18 + m] * N_SLICE2 + MV_FR[s18 + m]) * 2 + PARITY_FLAT[p18 + m]);
    }
  });
  T.twistFlip = bfs(N_TWIST * N_FLIP, (i, emit) => {
    const twist = i >> 11, flip = i & 2047, t18 = twist * 18, f18 = flip * 18;
    for (let m = 0; m < 18; m++) emit((MV_TW[t18 + m] << 11) + MV_FL[f18 + m]);
  });

  // EPerm move table via precomputed move perms on the 8 UD edges.
  T.epermMove = new Int32Array(N_EPERM * 18);
  {
    const c = new Cube();
    const movePerm = [];
    for (const m of MOVES2) {
      for (let i = 0; i < 12; i++) c.ep[i] = i;
      const face = BASIC[(m / 3) | 0];
      for (let k = 0; k <= m % 3; k++) c.edgeMultiply(face);
      movePerm[m] = c.ep.slice(0, 8);
    }
    const p = new Array(8);
    const np = new Array(8);
    for (let v = 0; v < N_EPERM; v++) {
      // lehmer decode into p
      let x = v;
      const avail = [0, 1, 2, 3, 4, 5, 6, 7];
      for (let i = 0; i < 8; i++) {
        const f = FACT[7 - i];
        const kk = (x / f) | 0;
        x -= kk * f;
        p[i] = avail[kk];
        avail.splice(kk, 1);
      }
      for (const m of MOVES2) {
        const mp = movePerm[m];
        for (let i = 0; i < 8; i++) np[i] = p[mp[i]];
        T.epermMove[v * 18 + m] = lehmerEncode(np);
      }
    }
  }
  T.ccombMove = new Int32Array(N_CCOMB * 18);
  {
    const c = new Cube();
    for (let v = 0; v < N_CCOMB; v++) {
      const pos = combDecode4((v / 2) | 0);
      const parity = v % 2;
      const cp = new Array(8);
      let ud = 0;
      let other = 4;
      for (let i = 0; i < 8; i++) cp[i] = pos.includes(i) ? ud++ : other++;
      if (permParity(cp) !== parity) {
        const t = cp[pos[0]];
        cp[pos[0]] = cp[pos[1]];
        cp[pos[1]] = t;
      }
      for (const m of MOVES2) {
        c.cp = cp.slice();
        c.co = [0, 0, 0, 0, 0, 0, 0, 0];
        const face = BASIC[(m / 3) | 0];
        for (let k = 0; k <= m % 3; k++) c.cornerMultiply(face);
        T.ccombMove[v * 18 + m] = ccombOf(c.cp, permParity(c.cp));
      }
    }
  }
  T.ccombFromKit = new Int32Array(N_URFtoDLF * 2);
  {
    const c = new Cube();
    for (let v = 0; v < N_URFtoDLF; v++) {
      COORD.URFtoDLF.set(c, v);
      const pos = [];
      for (let i = 0; i < 8; i++) if (c.cp[i] >= 0 && c.cp[i] <= 3) pos.push(i);
      const rank = combRank4(pos);
      T.ccombFromKit[v * 2] = rank * 2;
      T.ccombFromKit[v * 2 + 1] = rank * 2 + 1;
    }
  }
  T.epermFromKit = new Int32Array(N_URtoDF * 24 * 2);
  {
    const c = new Cube();
    const c2 = new Cube();
    const sliceEps = [];
    for (let fr = 0; fr < 24; fr++) {
      COORD.FRtoBR.set(c2, fr);
      sliceEps.push(c2.ep.slice());
    }
    for (let v = 0; v < N_URtoDF; v++) {
      COORD.URtoDF.set(c, v);
      const base = c.ep;
      for (let fr = 0; fr < 24; fr++) {
        const sep = sliceEps[fr];
        const ep = base.slice();
        for (let i = 0; i < 12; i++) if (sep[i] >= 8) ep[i] = sep[i];
        const rem = [];
        for (let i = 0; i < 12; i++) if (ep[i] === -1) rem.push(i);
        if (rem.length === 2) {
          ep[rem[0]] = 6;
          ep[rem[1]] = 7;
          const par = permParity(ep);
          T.epermFromKit[(v * 24 + fr) * 2 + par] = lehmerEncode(ep);
          ep[rem[0]] = 7;
          ep[rem[1]] = 6;
          T.epermFromKit[(v * 24 + fr) * 2 + (1 - par)] = lehmerEncode(ep);
        } else {
          const e = lehmerEncode(ep);
          T.epermFromKit[(v * 24 + fr) * 2] = e;
          T.epermFromKit[(v * 24 + fr) * 2 + 1] = e;
        }
      }
    }
  }
  const MV_CC = T.ccombMove, MV_EP = T.epermMove;
  T.ccombEperm = bfs(N_CCOMB * N_EPERM, (i, emit) => {
    const ccomb = (i / N_EPERM) | 0, eperm = i - ccomb * N_EPERM, c18 = ccomb * 18, e18 = eperm * 18;
    for (let k = 0; k < 10; k++) {
      const m = MOVES2[k];
      emit(MV_CC[c18 + m] * N_EPERM + MV_EP[e18 + m]);
    }
  });
  T.ready = true;
}

// ---------------------------------------------------------------- the search

/**
 * The shortest solution of `cube` the search finds: phase 1 by iterative deepening to the subgroup <U, D, R2, F2, L2,
 * B2>, then for each phase-1 solution phase 2 inside the moves left. With `first` it stops at its first solution (as
 * cubejs's solve does); otherwise it goes on for shorter ones until `nodes` are spent. {moves, nodes}; moves null when
 * none fits maxLength.
 */
function solve(cube, { maxLength = 22, nodes = Infinity, first = false } = {}) {
  initTables();
  const flip0 = COORD.flip.get(cube);
  const twist0 = COORD.twist.get(cube);
  const frtobr0 = COORD.FRtoBR.get(cube);
  const slice0 = (frtobr0 / 24) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = COORD.URFtoDLF.get(cube);
  const urtoul0 = COORD.URtoUL.get(cube);
  const ubtodf0 = COORD.UBtoDF.get(cube);

  const path = new Int8Array(64);
  let best = null;
  let bestLen = maxLength + 1;
  let spent = 0;
  let stop = false;

  const dist1 = (flip, twist, slice) =>
    Math.max(T.sliceFlip[N_SLICE1 * flip + slice], T.sliceTwist[N_SLICE1 * twist + slice], T.twistFlip[twist * N_FLIP + flip]);
  const dist2 = (urtodf, urftodlf, frtobr, parity, eperm, ccomb) =>
    Math.max(
      T.sliceURtoDFParity[(N_SLICE2 * urtodf + frtobr) * 2 + parity],
      T.sliceURFtoDLFParity[(N_SLICE2 * urftodlf + frtobr) * 2 + parity],
      T.ccombEperm[ccomb * N_EPERM + eperm]
    );

  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, eperm, ccomb, last) {
    if (++spent > nodes) {
      stop = true;
      return false;
    }
    if (togo === 0) return dist2(urtodf, urftodlf, frtobr, parity, eperm, ccomb) === 0;
    if (dist2(urtodf, urftodlf, frtobr, parity, eperm, ccomb) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (
        phase2(
          depth + 1,
          togo - 1,
          T.URtoDF[urtodf * 18 + m],
          T.URFtoDLF[urftodlf * 18 + m],
          T.FRtoBR[frtobr * 18 + m],
          PARITY_MOVE[parity][m],
          T.epermMove[eperm * 18 + m],
          T.ccombMove[ccomb * 18 + m],
          (m / 3) | 0
        )
      )
        return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let urftodlf = urftodlf0;
    let frtobr = frtobr0;
    let parity = parity0;
    let urtoul = urtoul0;
    let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = T.URFtoDLF[urftodlf * 18 + m];
      frtobr = T.FRtoBR[frtobr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = T.URtoUL[urtoul * 18 + m];
      ubtodf = T.UBtoDF[ubtodf * 18 + m];
    }
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const eperm = T.epermFromKit[(urtodf * 24 + frtobr) * 2 + parity];
    const ccomb = T.ccombFromKit[urftodlf * 2 + parity];
    const d2min = dist2(urtodf, urftodlf, frtobr, parity, eperm, ccomb);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, eperm, ccomb, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (first) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodes) {
      stop = true;
      return;
    }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], (T.FRtoBR[slice * 24 * 18 + m] / 24) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: Math.min(spent, nodes) };
}

// ---------------------------------------------------------------- exact phase-1 search (for multi-view / premove driver)

/** Phase-1 distance lower bound of a cube (max of the three phase-1 pruning tables). */
function dist1Of(cube) {
  initTables();
  const flip = COORD.flip.get(cube);
  const twist = COORD.twist.get(cube);
  const slice = (COORD.FRtoBR.get(cube) / 24) | 0;
  return Math.max(T.sliceFlip[N_SLICE1 * flip + slice], T.sliceTwist[N_SLICE1 * twist + slice], T.twistFlip[twist * N_FLIP + flip]);
}

/**
 * Search for a solution of `cube` whose phase-1 part has length exactly d1 and whose total length is at most
 * maxTotal. budget = {left} shared node budget (decremented). Returns {moves} (shortest found under the bound)
 * or {moves: null}. Deterministic in node count.
 */
let P2CAP = 12;
function setP2Cap(v){ P2CAP = v; }

// Module-level search state (single-threaded, non-reentrant).
let S_left = 0, S_stop = false, S_best = null, S_bestLen = 0, S_d1 = 0;
let S_urftodlf0 = 0, S_frtobr0 = 0, S_parity0 = 0, S_urtoul0 = 0, S_ubtodf0 = 0;
const S_path = new Int8Array(64);
let SF, ST, TF, SUP, SCP, CE, MV_FLIP, MV_TWIST, MV_FR, MV_UR, MV_URF, MV_EP, MV_CC, SLM;

function sDist2(urtodf, urftodlf, frtobr, parity, eperm, ccomb) {
  const a = SUP[(N_SLICE2 * urtodf + frtobr) * 2 + parity], b = SCP[(N_SLICE2 * urftodlf + frtobr) * 2 + parity], c = CE[ccomb * N_EPERM + eperm];
  return a > b ? (a > c ? a : c) : (b > c ? b : c);
}

function phase2B(depth, togo, urtodf, urftodlf, frtobr, parity, eperm, ccomb, last, dHere) {
  if (--S_left < 0) {
    S_stop = true;
    return -1;
  }
  if (dHere === 0) return depth;
  if (dHere > togo) return -1;
  const next = NEXT2[last];
  const u18 = urtodf * 18, c18 = urftodlf * 18, e18 = frtobr * 18, p18 = parity * 18, ep18 = eperm * 18, cc18 = ccomb * 18;
  for (let k = 0; k < next.length; k++) {
    const m = next[k];
    const nu = MV_UR[u18 + m], nc = MV_URF[c18 + m], nf = MV_FR[e18 + m], np = PARITY_FLAT[p18 + m], ne = MV_EP[ep18 + m], ncc = MV_CC[cc18 + m];
    const a = SUP[(N_SLICE2 * nu + nf) * 2 + np], b = SCP[(N_SLICE2 * nc + nf) * 2 + np], c = CE[ncc * N_EPERM + ne];
    const nd = a > b ? (a > c ? a : c) : (b > c ? b : c);
    if (nd > togo) { while (k + 1 < next.length && ((next[k + 1] / 3) | 0) === ((m / 3) | 0)) k++; continue; }
    if (nd === togo) continue;
    S_path[depth] = m;
    const r = phase2B(depth + 1, togo - 1, nu, nc, nf, np, ne, ncc, (m / 3) | 0, nd);
    if (r >= 0) return r;
    if (S_stop) return -1;
  }
  return -1;
}

function startPhase2B(dd) {
  let urftodlf = S_urftodlf0, frtobr = S_frtobr0, parity = S_parity0, urtoul = S_urtoul0, ubtodf = S_ubtodf0;
  for (let i = 0; i < dd; i++) {
    const m = S_path[i];
    urftodlf = MV_URF[urftodlf * 18 + m];
    frtobr = MV_FR[frtobr * 18 + m];
    parity = PARITY_FLAT[parity * 18 + m];
    urtoul = T.URtoUL[urtoul * 18 + m];
    ubtodf = T.UBtoDF[ubtodf * 18 + m];
  }
  const urtodf = T.merge[urtoul * 336 + ubtodf];
  const last = dd === 0 ? 6 : (S_path[dd - 1] / 3) | 0;
  const eperm = T.epermFromKit[(urtodf * 24 + frtobr) * 2 + parity];
  const ccomb = T.ccombFromKit[urftodlf * 2 + parity];
  const attempt = (u, c, f, p, e, cc) => {
    let limit = Math.min(S_bestLen - 1 - dd, P2CAP);
    const bound = sDist2(u, c, f, p, e, cc);
    while (limit >= bound && !S_stop) {
      const r = phase2B(dd, limit, u, c, f, p, e, cc, last, bound);
      if (r < 0) break;
      S_best = Array.from(S_path.subarray(0, r));
      S_bestLen = r;
      limit = r - dd - 1;
    }
  };
  attempt(urtodf, urftodlf, frtobr, parity, eperm, ccomb);
  if (dd > 0 && !S_stop) {
    const lastMove = S_path[dd - 1];
    const face = (lastMove / 3) | 0;
    const half = face * 3 + 1;
    if (lastMove !== half) {
      S_path[dd - 1] = face * 3 + (2 - (lastMove % 3));
      attempt(
        MV_UR[urtodf * 18 + half],
        MV_URF[urftodlf * 18 + half],
        MV_FR[frtobr * 18 + half],
        PARITY_FLAT[parity * 18 + half],
        MV_EP[eperm * 18 + half],
        MV_CC[ccomb * 18 + half]
      );
      S_path[dd - 1] = lastMove;
    }
  }
}

function phase1E(depth, togo, flip, twist, slice, last, dHere) {
  if (--S_left < 0) {
    S_stop = true;
    return;
  }
  if (dHere === 0 && togo < 5) {
    if (depth === 0 || !IN_MOVES2[S_path[depth - 1]]) startPhase2B(depth);
    return;
  }
  if (togo === 0 || dHere > togo) return;
  const next = NEXT1[last];
  const f18 = flip * 18, t18 = twist * 18, s18 = slice * 18;
  for (let k = 0; k < next.length; k++) {
    const m = next[k];
    const nf = MV_FLIP[f18 + m];
    const nt = MV_TWIST[t18 + m];
    const ns = SLM[s18 + m];
    const a = SF[N_SLICE1 * nf + ns], b = ST[N_SLICE1 * nt + ns];
    let nd = a > b ? a : b;
    if (nd > togo) { k += 2 - (m % 3); continue; }
    if (nd === togo) continue;
    const c = TF[nt * N_FLIP + nf];
    if (c > nd) {
      nd = c;
      if (nd > togo) { k += 2 - (m % 3); continue; }
      if (nd === togo) continue;
    }
    S_path[depth] = m;
    phase1E(depth + 1, togo - 1, nf, nt, ns, FACE[m], nd);
    if (S_stop) return;
  }
}

function searchExact(cube, d1, maxTotal, budget) {
  initTables();
  if (!SF) {
    SF = T.sliceFlip; ST = T.sliceTwist; TF = T.twistFlip;
    SUP = T.sliceURtoDFParity; SCP = T.sliceURFtoDLFParity; CE = T.ccombEperm;
    MV_FLIP = T.flip; MV_TWIST = T.twist; MV_FR = T.FRtoBR; MV_UR = T.URtoDF; MV_URF = T.URFtoDLF; MV_EP = T.epermMove; MV_CC = T.ccombMove; SLM = T.sliceMove;
  }
  const flip0 = COORD.flip.get(cube);
  const twist0 = COORD.twist.get(cube);
  S_frtobr0 = COORD.FRtoBR.get(cube);
  const slice0 = (S_frtobr0 / 24) | 0;
  S_parity0 = cornerParity(cube);
  S_urftodlf0 = COORD.URFtoDLF.get(cube);
  S_urtoul0 = COORD.URtoUL.get(cube);
  S_ubtodf0 = COORD.UBtoDF.get(cube);
  S_best = null;
  S_bestLen = maxTotal + 1;
  S_stop = false;
  S_left = budget.left;
  S_d1 = d1;
  if (d1 < S_bestLen) {
    const a = SF[N_SLICE1 * flip0 + slice0], b = ST[N_SLICE1 * twist0 + slice0], c = TF[twist0 * N_FLIP + flip0];
    const d0 = a > b ? (a > c ? a : c) : (b > c ? b : c);
    phase1E(0, d1, flip0, twist0, slice0, 6, d0);
  }
  budget.left = S_left;
  return { moves: S_best };
}


// Multi-view wrapper around kit twophase solver (my own code).

// --- geometry ---
const CORNERS = [
  { v:[1,1,1], f:['U','R','F'] }, { v:[-1,1,1], f:['U','F','L'] },
  { v:[-1,1,-1], f:['U','L','B'] }, { v:[1,1,-1], f:['U','B','R'] },
  { v:[1,-1,1], f:['D','F','R'] }, { v:[-1,-1,1], f:['D','L','F'] },
  { v:[-1,-1,-1], f:['D','B','L'] }, { v:[1,-1,-1], f:['D','R','B'] },
];
const EDGES = [
  { v:[1,1,0], f:['U','R'] }, { v:[0,1,1], f:['U','F'] },
  { v:[-1,1,0], f:['U','L'] }, { v:[0,1,-1], f:['U','B'] },
  { v:[1,-1,0], f:['D','R'] }, { v:[0,-1,1], f:['D','F'] },
  { v:[-1,-1,0], f:['D','L'] }, { v:[0,-1,-1], f:['D','B'] },
  { v:[1,0,1], f:['F','R'] }, { v:[-1,0,1], f:['F','L'] },
  { v:[-1,0,-1], f:['B','L'] }, { v:[1,0,-1], f:['B','R'] },
];
const NRM = { U:[0,1,0], D:[0,-1,0], R:[1,0,0], L:[-1,0,0], F:[0,0,1], B:[0,0,-1] };
const eq3 = (a,b) => a[0]===b[0]&&a[1]===b[1]&&a[2]===b[2];
const applyM = (M,v) => [M[0][0]*v[0]+M[0][1]*v[1]+M[0][2]*v[2], M[1][0]*v[0]+M[1][1]*v[1]+M[1][2]*v[2], M[2][0]*v[0]+M[2][1]*v[1]+M[2][2]*v[2]];
const mulM = (A,B) => A.map(row => [0,1,2].map(j => row[0]*B[0][j]+row[1]*B[1][j]+row[2]*B[2][j]));
const detM = M => M[0][0]*(M[1][1]*M[2][2]-M[1][2]*M[2][1]) - M[0][1]*(M[1][0]*M[2][2]-M[1][2]*M[2][0]) + M[0][2]*(M[1][0]*M[2][1]-M[1][1]*M[2][0]);

function rotationCube(M) {
  const cp=new Array(8), co=new Array(8), ep=new Array(12), eo=new Array(12);
  for (let p=0;p<8;p++) {
    const qv = applyM(M, CORNERS[p].v);
    const q = CORNERS.findIndex(c=>eq3(c.v,qv));
    cp[q]=p;
    const prim = applyM(M, [0, CORNERS[p].v[1], 0]);
    co[q] = CORNERS[q].f.findIndex(f=>eq3(NRM[f], prim));
  }
  for (let p=0;p<12;p++) {
    const qv = applyM(M, EDGES[p].v);
    const q = EDGES.findIndex(e=>eq3(e.v,qv));
    ep[q]=p;
    const prim0 = p<8 ? [0, EDGES[p].v[1], 0] : [0,0, EDGES[p].v[2]];
    const prim = applyM(M, prim0);
    eo[q] = eq3(NRM[EDGES[q].f[0]], prim) ? 0 : 1;
  }
  return { cp, co, ep, eo };
}

function allRotations() {
  const mats=[]; const seen=new Set();
  const axes=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
  // generate all signed permutation matrices with det +1
  const perms=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
  for (const pm of perms) for (let s=0;s<8;s++) {
    const M=[[0,0,0],[0,0,0],[0,0,0]];
    for (let i=0;i<3;i++) M[i][pm[i]] = (s>>i&1)?-1:1;
    if (detM(M)!==1) continue;
    const key=JSON.stringify(M);
    if (seen.has(key)) continue; seen.add(key);
    mats.push(M);
  }
  return mats; // 24
}

function mulCube(A,B) {
  const cp=new Array(8), co=new Array(8), ep=new Array(12), eo=new Array(12);
  for (let to=0;to<8;to++){ const f=B.cp[to]; cp[to]=A.cp[f]; co[to]=(A.co[f]+B.co[to])%3; }
  for (let to=0;to<12;to++){ const f=B.ep[to]; ep[to]=A.ep[f]; eo[to]=(A.eo[f]+B.eo[to])%2; }
  return {cp,co,ep,eo};
}
function invCube(C) {
  const cp=new Array(8), co=new Array(8), ep=new Array(12), eo=new Array(12);
  const icp=new Array(8), iep=new Array(12);
  for (let i=0;i<8;i++) icp[C.cp[i]]=i;
  for (let i=0;i<12;i++) iep[C.ep[i]]=i;
  for (let to=0;to<8;to++){ cp[to]=icp[to]; co[to]=(3-C.co[icp[to]])%3; }
  for (let to=0;to<12;to++){ ep[to]=iep[to]; eo[to]=C.eo[iep[to]]; }
  return {cp,co,ep,eo};
}
const toCube = (o) => new Cube(o);
const cubeEq = (A,B) => A.cp.every((v,i)=>v===B.cp[i]&&A.co[i]===B.co[i]) && A.ep.every((v,i)=>v===B.ep[i]&&A.eo[i]===B.eo[i]);

// move cubes M_m = solved.apply([m])
const MOVE_CUBES = Array.from({length:18}, (_,m)=>{ const c=new Cube().apply([m]); return {cp:c.cp,co:c.co,ep:c.ep,eo:c.eo}; });

// For rotation R (cube), conjugation C' = R*C*R^-1; solution map: m -> m' with M_m' = R^-1 * M_m * R
function conjMoveMap(R) {
  const Ri = invCube(R);
  const map = new Array(18);
  for (let m=0;m<18;m++) {
    const conj = mulCube(mulCube(Ri, MOVE_CUBES[m]), R);
    const idx = MOVE_CUBES.findIndex(mc=>cubeEq(mc,conj));
    if (idx<0) throw new Error('no conjugate for move '+m);
    map[m]=idx;
  }
  return map;
}
const invMoves = (moves) => moves.slice().reverse().map(m => ((m/3)|0)*3 + [2,1,0][m%3]);

// Pick one rotation per axis (image of UD axis), for 3-axis views.
function buildAxisViews() {
  const byAxis = {};
  for (const M of allRotations()) {
    const img = [M[0][1], M[1][1], M[2][1]]; // M * (0,1,0)
    const axis = img.findIndex(v => v !== 0);
    if (!(axis in byAxis)) {
      const R = rotationCube(M);
      byAxis[axis] = { R, map: conjMoveMap(R), axis };
    }
  }
  return [byAxis[1], byAxis[0], byAxis[2]]; // UD, RL, FB
}

// ---------------------------------------------------------------- driver
const LAST_OK = new Set([3, 6, 12, 15]);
function genPremoves(maxLen) {
  const byLen = [[[]]];
  for (let len = 1; len <= maxLen; len++) {
    const seqs = [];
    for (const prev of byLen[len - 1]) {
      const lastFace = prev.length ? (prev[prev.length - 1] / 3) | 0 : -1;
      for (let m = 0; m < 18; m++) {
        const f = (m / 3) | 0;
        if (lastFace !== -1 && (f === lastFace || f === lastFace - 3)) continue;
        seqs.push([...prev, m]);
      }
    }
    byLen.push(seqs);
  }
  return byLen.map((seqs, len) => (len === 0 ? seqs : seqs.filter((s) => LAST_OK.has(s[s.length - 1]))));
}
const premoves = genPremoves(3);
const premoveCubes = premoves.map((seqs) =>
  seqs.map((seq) => {
    const c = new Cube().apply(seq);
    return { cp: c.cp, co: c.co, ep: c.ep, eo: c.eo };
  })
);
const axisViews = buildAxisViews();

function solveCube(cube, budgetNodes) {
  const { moves: first } = solve(cube.clone(), { maxLength: 22, first: true });
  let best = first;
  let bestLen = first.length;
  const orig = { cp: cube.cp, co: cube.co, ep: cube.ep, eo: cube.eo };
  const targets = [orig, invCube(orig)];
  const combos = [];
  let LB = Infinity;
  for (let ti = 0; ti < 2; ti++) {
    for (const v of axisViews) {
      const Ri = invCube(v.R);
      const conj = mulCube(mulCube(v.R, targets[ti]), Ri);
      const vc = { view: v, inverse: ti === 1 };
      LB = Math.min(LB, dist1Of(toCube(conj)));
      for (let pl = 0; pl <= 3; pl++) {
        const seqs = premoves[pl];
        const pcubes = premoveCubes[pl];
        for (let si = 0; si < seqs.length; si++) {
          const targetObj = pl === 0 ? conj : mulCube(pcubes[si], conj);
          const target = toCube(targetObj);
          combos.push({ vc, pl, seq: seqs[si], target, d: dist1Of(target) });
        }
      }
    }
  }
  combos.sort((a, b) => a.d - b.d);
  const budget = { left: budgetNodes };
  for (let length1 = LB; length1 < bestLen && budget.left > 0; length1++) {
    for (const cb of combos) {
      if (budget.left <= 0) break;
      const d1 = length1 - cb.pl;
      if (d1 < 0 || d1 > 14 || cb.d > d1) continue;
      const { moves } = searchExact(cb.target, d1, bestLen - 1 - cb.pl, budget);
      if (!moves) continue;
      let sol = [...moves, ...cb.seq];
      sol = sol.map((m) => cb.vc.view.map[m]);
      if (cb.vc.inverse) sol = invMoves(sol);
      if (sol.length < bestLen && cube.clone().apply(sol).isSolved()) {
        best = sol;
        bestLen = sol.length;
      }
    }
  }
  return { best, bestLen, proven: budget.left > 0, used: budgetNodes - budget.left };
}

// ---------------------------------------------------------------- main
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
initTables();
setP2Cap(14);
const ids = readdirSync(I).sort();
const cubes = ids.map((id) => {
  const cube = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  return cube;
});
const P1 = 3000000;
let pool = 50000000;
const results = cubes.map((cube) => solveCube(cube, P1));
const hard = results
  .map((r, i) => ({ i, len: r.bestLen, proven: r.proven }))
  .filter((h) => !h.proven && h.len >= 17)
  .sort((a, b) => b.len - a.len);
for (const h of hard) {
  if (pool <= 0) break;
  const budget2 = Math.min(P1 + pool, 50000000);
  const r2 = solveCube(cubes[h.i], budget2);
  pool -= r2.used;
  if (r2.bestLen < results[h.i].bestLen) results[h.i] = r2;
}
for (let i = 0; i < ids.length; i++) {
  mkdirSync(join(O, ids[i]), { recursive: true });
  writeFileSync(join(O, ids[i], 'solution.txt'), results[i].best.map(moveName).join(' ') + '\n');
}
