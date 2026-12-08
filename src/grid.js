/* grid.js — core constants, shared state, coordinate math */
window.HP = {};

HP.VERSION = 'v1.3.117';
HP.GRID_W = 64;          // cells wide  (32 m)
HP.GRID_H = 44;          // cells tall  (22 m)
HP.CELL   = 28;          // world px per cell (1 cell = 0.5 m)
HP.M2_PER_CELL = 0.25;

HP.canvas = null;
HP.ctx    = null;

/* camera: world-px coords of screen center + zoom */
HP.camera = { x: HP.GRID_W * HP.CELL / 2, y: HP.GRID_H * HP.CELL / 2, zoom: 0.9 };
HP.MIN_ZOOM = 0.25; HP.MAX_ZOOM = 3.5;

HP.state = null;         // {bg, level, levels:[{walls,floors,roomNames,furniture}]}
HP.tool  = 'select';
HP.showGrid = true;
HP.dirty = true;         // request re-render
HP.pending = null;       // furniture item being placed {def, rot, v}
HP.selected = null;      // selected furniture object
HP.floorMat = 'wood';    // active floor material
HP.floorName = '';       // room name to apply
HP.regions = null;       // cached flood-fill result
HP.wallPreview = null;   // segments being dragged by wall tool

HP.nextId = 1;
/* stable per-device id — tags locally-created furniture so co-op delta-merge
   can recognize its own items echoing back (prevents duplication) */
HP.oid = localStorage.getItem('hp_oid');
if (!HP.oid) { HP.oid = 'p' + Math.random().toString(36).slice(2, 10); localStorage.setItem('hp_oid', HP.oid); }

HP.FLOOR_MATS = [
  { id: 'wood',     name: 'Wood',     col: '#c9a877' },
  { id: 'walnut',   name: 'Walnut',   col: '#7d5c3f' },
  { id: 'tile',     name: 'Tile',     col: '#dfe5e8' },
  { id: 'carpet',   name: 'Carpet',   col: '#b8a9c9' },
  { id: 'marble',   name: 'Marble',   col: '#eceae6' },
  { id: 'concrete', name: 'Concrete', col: '#b9bcb9' },
  { id: 'parquet',  name: 'Parquet',  col: '#c19a6b' },
  { id: 'checker',  name: 'Checker',  col: '#e8e8e4' },
  { id: 'terracotta', name: 'Terracotta', col: '#c47a4d' },
  { id: 'slate',    name: 'Slate',    col: '#8a93a0' },
  { id: 'mosaic',   name: 'Mosaic',   col: '#a8ccd8' },
  { id: 'brick',    name: 'Brick',    col: '#8c382a' },
  { id: 'hextile',  name: 'Hex Tile', col: '#e4e7e9' },
  { id: 'pebble',   name: 'Pebble',   col: '#b8b2a4' },
  { id: 'travertine', name: 'Travertine', col: '#d8cbb2' },
  { id: 'granite',  name: 'Granite',  col: '#5c6068' },
  { id: 'cork',     name: 'Cork',     col: '#cfa878' },
  { id: 'deck',     name: 'Deck',     col: '#9a7f5e' },
  { id: 'grass',    name: 'Lawn',     col: '#7da464' },
  { id: 'gravel',   name: 'Gravel',   col: '#a8a49c' },
  { id: 'foam',     name: 'Foam Mats', col: '#e8a0a8' },
  { id: 'gym',      name: 'Gym Rubber', col: '#3c4048' },
  { id: 'vinyl',    name: 'Vinyl',    col: '#c8c2b4' },
  { id: 'tatami',   name: 'Tatami',   col: '#cdc494' },
  { id: 'bamboo',   name: 'Bamboo',   col: '#d8c088' },
  { id: 'laminate', name: 'Laminate', col: '#b0a494' },
  { id: 'whitewash', name: 'White Wood', col: '#e2ddd2' },
  { id: 'herring',  name: 'Herringbone', col: '#b98a58' },
  { id: 'lino',     name: 'Linoleum', col: '#b8c8b0' },
  { id: 'sand',     name: 'Sand',     col: '#e0cf9e' },
  { id: 'dirt',     name: 'Soil',     col: '#7a5f45' },
  { id: 'mulch',    name: 'Mulch',    col: '#54402c' },
  { id: 'flagstone', name: 'Flagstone', col: '#b0a898' },
  { id: 'onyx',     name: 'Black Marble', col: '#23262c' },
  { id: 'terrazzo', name: 'Terrazzo', col: '#e4ddd0' },
  /* grass style — photo variants */
  { id: 'grassE',   name: 'Lush Grass', col: '#7da464', grp: 'grass' },
];

/* Colourway variants — same texture/painter as the family base + tint wash.
   fam = base material id (also groups them in the floor picker). */
const _FV = {
  wood:      [['Narrow Planks','#b8895a','rgba(190,125,55,.22)'],['Versailles','#a89e90','rgba(125,125,118,.15)'],['Wide Planks','#6b4c34','rgba(45,28,15,.30)']],
  walnut:    [['Boards','#a07448','rgba(200,150,80,.18)'],['Vertical','#4c4644','rgba(40,38,40,.30)'],['Chevron','#7c4438','rgba(120,40,30,.18)']],
  tile:      [['Small Tiles','#b9c0c8','rgba(120,130,140,.18)'],['Subway','#d8c8a8','rgba(200,180,140,.18)'],['Octagon','#4a5058','rgba(45,48,55,.35)']],
  carpet:    [['Corduroy','#a8a8b0','rgba(110,115,125,.20)'],['Woven','#8894b4','rgba(90,110,160,.20)'],['Shag','#a4a890','rgba(120,140,105,.18)'],['Patterned','#c09aa4','rgba(200,140,150,.15)']],
  marble:    [['Slab','#c4c8cc','rgba(140,145,155,.15)'],['Veined','#e4d8c4','rgba(215,195,150,.15)'],['Dark Vein','#5c5e66','rgba(60,62,70,.30)']],
  concrete:  [['Scored','#d0d2cf','rgba(255,255,255,.10)'],['Panels','#7c7e7a','rgba(60,62,65,.25)'],['Brushed','#c4b298','rgba(190,160,110,.15)']],
  parquet:   [['Versailles','#c8985c','rgba(200,140,60,.18)'],['Chevron','#74543a','rgba(70,45,25,.30)'],['Strips','#a89e90','rgba(125,120,110,.20)']],
  checker:   [['Small Check','#d8ccb8','rgba(200,170,120,.12)'],['Big Check','#b8c4d8','rgba(90,120,170,.15)'],['Diamond','#dcc8c0','rgba(190,140,140,.12)']],
  terracotta:[['Squares','#a85430','rgba(140,45,20,.22)'],['Subway','#dcb890','rgba(235,200,160,.15)'],['Hex','#b05c34','rgba(160,60,25,.22)']],
  slate:     [['Grid','#7c90a8','rgba(80,100,140,.20)'],['Flagstone','#4c5058','rgba(30,32,38,.30)'],['Subway','#84957f','rgba(80,110,85,.20)']],
  mosaic:    [['Tiny','#8cb8d4','rgba(80,140,200,.20)'],['Hex','#9cc4a8','rgba(110,170,130,.20)'],['Penny','#b4bcc0','rgba(130,135,140,.20)'],['Fan','#e8ecee','rgba(255,255,255,.20)']],
  brick:     [['Stacked','#7c2f21','rgba(60,30,25,.30)'],['Thin','#c89878','rgba(220,190,165,.15)'],['Basket','#8a3525','rgba(120,40,25,.22)']],
  hextile:   [['Big Hex','#b8bcc0','rgba(120,125,132,.20)'],['Mini Hex','#9cb8cc','rgba(90,130,175,.20)'],['Dotted','#54585e','rgba(50,52,60,.30)']],
  pebble:    [['River Stones','#c4b090','rgba(190,160,115,.18)'],['Grit','#a8a8a4','rgba(125,128,130,.20)'],['Slabs','#6c6a62','rgba(70,68,62,.30)']],
  travertine:[['Banded','#d0b284','rgba(205,170,95,.18)'],['Tiles','#c0bcb0','rgba(140,138,130,.20)'],['Speckled','#c8a87c','rgba(190,140,90,.20)']],
  granite:   [['Fine','#5c6a84','rgba(70,90,130,.25)'],['Flaked','#745848','rgba(120,85,60,.25)'],['Veined','#8c8e92','rgba(200,200,200,.12)']],
  cork:      [['Tiles','#d4a058','rgba(210,150,70,.18)'],['Granules','#8a6038','rgba(95,60,30,.30)'],['Blocks','#a89878','rgba(135,125,110,.22)']],
  deck:      [['Old Planks','#9c8c78','rgba(120,120,115,.22)'],['Siding','#64503c','rgba(55,38,22,.30)'],['Boards','#a06a50','rgba(160,70,50,.20)']],
  gravel:    [['Fine','#b8a88c','rgba(175,150,105,.18)'],['Gritty','#78746c','rgba(70,68,65,.25)'],['Coarse','#c8c4b8','rgba(210,205,190,.15)']],
  foam:      [['Studs','#a8d4b4','rgba(110,190,150,.15)'],['Check','#a4c4e4','rgba(100,150,210,.15)'],['Tiles','#e8c0a8','rgba(230,150,110,.15)']],
  gym:       [['Rolled','#4c5c78','rgba(60,90,150,.25)'],['Flecked','#50605a','rgba(70,120,80,.25)'],['Studs','#5c5e62','rgba(90,92,95,.20)']],
  vinyl:     [['White','#dcd8cc','rgba(255,255,255,.12)'],['Grey','#a4b4c0','rgba(100,130,165,.18)'],['Marbled','#b8a084','rgba(160,120,70,.20)']],
  tatami:    [['Fine Weave','#dcd4a8','rgba(255,250,220,.15)'],['Wide Weave','#9a8c58','rgba(120,110,60,.25)'],['Mats','#c4b070','rgba(200,160,80,.15)']],
  bamboo:    [['Thin Strips','#a08c54','rgba(120,90,40,.28)'],['Wide Slats','#d8a850','rgba(215,160,70,.18)'],['Woven','#bcae90','rgba(140,130,110,.20)']],
  laminate:  [['Light Oak','#bca47c','rgba(190,140,80,.18)'],['Grey Oak','#78685a','rgba(70,55,40,.30)'],['Dark Oak','#d0ccc4','rgba(230,228,220,.15)']],
  whitewash: [['Narrow','#c8c4ba','rgba(150,150,145,.15)'],['Vertical','#c4d4bc','rgba(150,190,160,.12)'],['Wide','#d8ccb0','rgba(210,190,150,.12)']],
  herring:   [['Chevron Wide','#845c40','rgba(70,45,25,.30)'],['Chevron Fine','#c89858','rgba(200,140,60,.18)'],['Blocks','#a89478','rgba(120,115,105,.22)']],
  lino:      [['Speckled','#9cb8c4','rgba(100,140,175,.18)'],['Sky','#b4b4ac','rgba(130,130,125,.20)'],['Leaf','#d4ccb0','rgba(230,215,180,.15)']],
  sand:      [['Ripples','#e8ddba','rgba(240,235,215,.15)'],['Dunes','#dcc088','rgba(210,150,80,.15)'],['Beach','#e0c8a4','rgba(215,165,140,.15)']],
  dirt:      [['Mud','#5c4a36','rgba(45,30,18,.30)'],['Tilth','#8a6044','rgba(140,60,35,.22)'],['Rocky','#98805e','rgba(200,170,130,.15)']],
  mulch:     [['Nuggets','#744838','rgba(150,55,35,.25)'],['Shredded','#7c5c34','rgba(190,140,60,.20)'],['Chips','#5c544c','rgba(100,95,85,.25)']],
  flagstone: [['Mega Slabs','#b8a47e','rgba(185,155,105,.18)'],['Cobbles','#787470','rgba(60,60,62,.30)'],['Fieldstone','#c4b494','rgba(210,185,135,.15)']],
  onyx:      [['Veined','#2c3c30','rgba(40,90,60,.25)'],['Banded','#2c3854','rgba(45,60,110,.25)'],['Gold Grid','#3c2f2a','rgba(90,60,40,.25)']],
  terrazzo:  [['Big Chips','#ccc8c0','rgba(140,140,145,.18)'],['Micro','#68686c','rgba(60,60,65,.30)'],['Tiles','#dcc8bc','rgba(210,170,160,.15)']],
};
for (const f in _FV)
  _FV[f].forEach((v, i) => HP.FLOOR_MATS.push({ id: f + (i + 2), name: v[0], col: v[1], fam: f, t: v[2] }));

/* Architectural world-space texture scaling (units = world px; CELL is 24px = 0.5m).
   Shared between 2D canvas patterns and 3D worldUV projection so floor scales match identically. */
HP.FLOOR_SCALES = {
  marble: 168, flagstone: 160, grass: 150, grassE: 150, gravel: 140, dirt: 140, sand: 140,
  wood: 112, walnut: 112, concrete: 112, granite: 112, deck: 112, tatami: 112,
  laminate: 112, whitewash: 112, herring: 112, onyx: 112, carpet: 112, brick: 112,
  slate: 112,
  checker: 96, checker2: 48, checker3: 448, checker4: 168,
  tile: 84, parquet: 84, pebble: 84, travertine: 84, vinyl: 84, lino: 84, mulch: 84,
  terrazzo: 84, terracotta: 56, hextile: 112, cork: 56, gym: 56, foam: 56, bamboo: 56, mosaic: 42,
};
HP.showUnderlay = true;    // ghost of the floor below

/* ---------- state helpers ---------- */
HP.newLevel = function () {
  return { walls: {}, floors: {}, fences: {}, roomNames: {}, furniture: [] };
};
HP.newState = function () {
  return { w: 64, h: 44, bg: null, level: 0, levels: [HP.newLevel()] };
};
HP.newEmpty = function (w, h) {
  return { w, h, bg: null, level: 0, levels: [HP.newLevel()] };
};
/* adopt the plot dimensions stored in state — every GRID_W/H read is already
   dynamic, so this just swaps constants and rebuilds cached layers */
HP.applyGridSize = function () {
  HP.GRID_W = HP.state.w || 64;
  HP.GRID_H = HP.state.h || 44;
  HP.regions = null;
  if (HP.resetLayers) HP.resetLayers();              // static/below layers rebuild at new size
  HP.invalidateRegions();
};
/* the level currently being edited */
HP.editingInterior = null;
HP.interiorContext = null;
HP.cur = function () {
  if (HP.editingInterior && HP.editingInterior.interior) return HP.editingInterior.interior;
  return HP.state ? HP.state.levels[HP.state.level] : null;
};
HP.maxFurnitureId = function () {
  let m = 0;
  if (!HP.state || !HP.state.levels) return m;
  for (const l of HP.state.levels) {
    for (const it of l.furniture) {
      if (it.id > m) m = it.id;
      if (it.interior && it.interior.furniture) {
        for (const sub of it.interior.furniture) {
          if (sub.id > m) m = sub.id;
        }
      }
    }
  }
  return m;
};

/* wall segment keys: "h,x,y" = edge from vertex (x,y)->(x+1,y); "v,x,y" = (x,y)->(x,y+1) */
HP.wallKey  = (d, x, y) => d + ',' + x + ',' + y;
HP.parseWallKey = k => { const p = k.split(','); return { d: p[0], x: +p[1], y: +p[2] }; };

const _gdEdgeMap = new WeakMap();
/* garage door openings (which may have wall segments removed beneath them)
   act as closed room boundaries so the garage keeps its interior room,
   ceiling, and roof when the user deletes wall segments for the door. */
HP.garageDoorEdges = function (targetLvl) {
  const lvl = targetLvl || HP.cur();
  if (!lvl) return null;
  const gds = (lvl.furniture || []).filter(it => /^garagedoor/i.test(it.type));
  if (!gds.length) return null;
  const walls = lvl.walls || {};
  const sig = Object.keys(walls).length + ':' +
    gds.map(it => it.id + ',' + it.x + ',' + it.y + ',' + (it.rot || 0) + ',' + (it.w || '') + ',' + (it.h || '')).join(';');
  const cached = _gdEdgeMap.get(lvl);
  if (cached && cached.sig === sig) return cached.edges;
  const edges = new Set();
  for (const it of gds) {
    const f = HP.footprint(it);
    const horiz = ((it.rot || 0) % 2 === 0);
    if (horiz) {
      const gx0 = Math.round(f.x), gx1 = Math.round(f.x + f.w) - 1;
      let bestY = Math.round(f.y), bestScore = -1;
      for (let ty = Math.floor(f.y); ty <= Math.ceil(f.y + f.h); ty++) {
        let sc = 0;
        if (walls[HP.wallKey('h', gx0 - 1, ty)]) sc += 10;
        if (walls[HP.wallKey('h', gx1 + 1, ty)]) sc += 10;
        if (walls[HP.wallKey('v', gx0, ty - 1)] || walls[HP.wallKey('v', gx0, ty)]) sc += 6;
        if (walls[HP.wallKey('v', gx1 + 1, ty - 1)] || walls[HP.wallKey('v', gx1 + 1, ty)]) sc += 6;
        for (let cx = gx0; cx <= gx1; cx++) if (walls[HP.wallKey('h', cx, ty)]) sc += 2;
        if (sc > bestScore) { bestScore = sc; bestY = ty; }
      }
      for (let cx = gx0; cx <= gx1; cx++) edges.add(HP.wallKey('h', cx, bestY));
    } else {
      const gy0 = Math.round(f.y), gy1 = Math.round(f.y + f.h) - 1;
      let bestX = Math.round(f.x), bestScore = -1;
      for (let tx = Math.floor(f.x); tx <= Math.ceil(f.x + f.w); tx++) {
        let sc = 0;
        if (walls[HP.wallKey('v', tx, gy0 - 1)]) sc += 10;
        if (walls[HP.wallKey('v', tx, gy1 + 1)]) sc += 10;
        if (walls[HP.wallKey('h', tx - 1, gy0)] || walls[HP.wallKey('h', tx, gy0)]) sc += 6;
        if (walls[HP.wallKey('h', tx - 1, gy1 + 1)] || walls[HP.wallKey('h', tx, gy1 + 1)]) sc += 6;
        for (let cy = gy0; cy <= gy1; cy++) if (walls[HP.wallKey('v', tx, cy)]) sc += 2;
        if (sc > bestScore) { bestScore = sc; bestX = tx; }
      }
      for (let cy = gy0; cy <= gy1; cy++) edges.add(HP.wallKey('v', bestX, cy));
    }
  }
  _gdEdgeMap.set(lvl, { sig, edges });
  return edges;
};

/* is there a blocking wall on the edge between cell (x,y) and its neighbor? */
HP.wallBetween = function (x, y, nx, ny, targetLvl) {
  const lvl = targetLvl || HP.cur();
  const w = lvl && lvl.walls;
  const gd = HP.garageDoorEdges(lvl);
  let k = null;
  if (nx === x + 1) k = HP.wallKey('v', x + 1, y);
  else if (nx === x - 1) k = HP.wallKey('v', x, y);
  else if (ny === y + 1) k = HP.wallKey('h', x, y + 1);
  else if (ny === y - 1) k = HP.wallKey('h', x, y);
  if (!k) return false;
  return !!(w && w[k]) || !!(gd && gd.has(k));
};

/* ---------- coordinate transforms ---------- */
HP.s2w = function (sx, sy) {           // screen -> world px
  const r = HP.canvas.getBoundingClientRect();
  return {
    x: (sx - r.left - r.width  / 2) / HP.camera.zoom + HP.camera.x,
    y: (sy - r.top  - r.height / 2) / HP.camera.zoom + HP.camera.y
  };
};
HP.w2s = function (wx, wy) {
  const r = HP.canvas.getBoundingClientRect();
  return {
    x: (wx - HP.camera.x) * HP.camera.zoom + r.width  / 2 + r.left,
    y: (wy - HP.camera.y) * HP.camera.zoom + r.height / 2 + r.top
  };
};
HP.w2c = p => ({ x: Math.floor(p.x / HP.CELL), y: Math.floor(p.y / HP.CELL) }); // world -> cell
/* fine placement: snapStep 1 = normal cell snap (0.5m), 0.5 = half-cell (0.25m).
   Wall-mounted items always keep step 1 — they must align to wall edges. */
HP.snapStep = 1;
HP.snapCoord = v => HP.snapStep === 1 ? Math.floor(v)
                                      : Math.round(v / HP.snapStep) * HP.snapStep;
HP.cellIn = (x, y) => x >= 0 && y >= 0 && x < HP.GRID_W && y < HP.GRID_H;
HP.cellKey = (x, y) => x + ',' + y;

/* nearest grid vertex (for wall tool) */
HP.nearestVertex = function (wx, wy) {
  return {
    x: Math.max(0, Math.min(HP.GRID_W, Math.round(wx / HP.CELL))),
    y: Math.max(0, Math.min(HP.GRID_H, Math.round(wy / HP.CELL)))
  };
};

/* wall segments on the straight line between two vertices (axis-locked) */
HP.segmentsBetween = function (a, b) {
  const segs = [];
  if (!a || !b || a.x == null || a.y == null || b.x == null || b.y == null) return segs;
  if (a.x === b.x) {                       // vertical line
    const y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
    for (let y = y0; y < y1; y++) segs.push(HP.wallKey('v', a.x, y));
  } else if (a.y === b.y) {                // horizontal line
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
    for (let x = x0; x < x1; x++) segs.push(HP.wallKey('h', x, a.y));
  } else {                                 // lock to dominant axis
    const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
    return HP.segmentsBetween(a, dx >= dy ? { x: b.x, y: a.y } : { x: a.x, y: b.y });
  }
  return segs;
};

/* wall/fence segment nearest to a world point (for door/window/erase).
   dict defaults to the level's walls; pass HP.cur().fences for fences. */
HP.nearestWallSeg = function (wx, wy, maxDist, dict) {
  const vx = wx / HP.CELL, vy = wy / HP.CELL;
  let best = null, bestD = (maxDist || 0.6) * (maxDist || 0.6);
  for (const k in (dict || HP.cur().walls)) {
    const s = HP.parseWallKey(k);
    let d;
    if (s.d === 'h') {                     // horizontal seg: (s.x,s.y)-(s.x+1,s.y)
      const cx = Math.max(s.x, Math.min(s.x + 1, vx));
      d = (cx - vx) * (cx - vx) + (s.y - vy) * (s.y - vy);
    } else {                               // vertical seg
      const cy = Math.max(s.y, Math.min(s.y + 1, vy));
      d = (s.x - vx) * (s.x - vx) + (cy - vy) * (cy - vy);
    }
    if (d < bestD) { bestD = d; best = k; }
  }
  return best;
};

/* ---------- fences (edge-based, drawn like walls) ---------- */
HP.FENCE_TYPES = {
  wood:      { name: 'Wood Fence',      c: '#9a774f', post: '#6f4f33' },
  picket:    { name: 'Picket Fence',    c: '#e8e0d0', post: '#d0c7b4' },
  iron:      { name: 'Iron Fence',      c: '#3a3f47', post: '#23262b' },
  stone:     { name: 'Garden Wall',     c: '#a8a294', post: '#8a8078' },
  brick:     { name: 'Brick Wall',      c: '#b0705a', post: '#9a5f4a' },
  whitewall: { name: 'Plastered Wall',  c: '#efe9da', post: '#ddd5c2' },
  hedge:     { name: 'Hedge',           c: '#4e7d45', post: '#3f6d55' },
  bamboo:    { name: 'Bamboo Screen',   c: '#c9a55f', post: '#a8873f' },
  reed:      { name: 'Reed Screen',     c: '#d0bd90', post: '#b0a070' },
  chainlink: { name: 'Chain Link',      c: '#aab4bb', post: '#8a949b' },
  lattice:   { name: 'Lattice Trellis', c: '#caa96f', post: '#a8873f' },
  ranch:     { name: 'Ranch Rail',      c: '#8a6844', post: '#6f4f33' },
  glass:     { name: 'Glass Balustrade', c: '#8cc8dc', post: '#9aa4ab' },
  metal:     { name: 'Metal Panel',     c: '#96a2b0', post: '#6a7684' },
  fieldstone:{ name: 'Fieldstone Edge', c: '#a8a294', post: '#847c6c' },
  rope:      { name: 'Post & Rope',     c: '#d0c4a8', post: '#8a6844' },
  gate:      { name: 'Gate (walk-through)', c: '#7c5a38', post: '#5c4028' },
};

/* ---------- wall paint palette + helpers ---------- */
HP.WALL_PAINTS = [
  { id: '',        name: 'Default Plaster', col: '#f4efe4' },
  { id: '#f7f5f0', name: 'Chalk White',     col: '#f7f5f0' },
  { id: '#ebe3d2', name: 'Warm Cream',      col: '#ebe3d2' },
  { id: '#ddd2be', name: 'Sandstone',       col: '#ddd2be' },
  { id: '#c8b89e', name: 'Greige',          col: '#c8b89e' },
  { id: '#d6dfd4', name: 'Mist Sage',       col: '#d6dfd4' },
  { id: '#9cb29b', name: 'Sage Green',      col: '#9cb29b' },
  { id: '#6e846d', name: 'Olive',           col: '#6e846d' },
  { id: '#d4e2ea', name: 'Powder Blue',     col: '#d4e2ea' },
  { id: '#8faec4', name: 'Coastal Blue',    col: '#8faec4' },
  { id: '#3f566e', name: 'Navy',            col: '#3f566e' },
  { id: '#eed9d4', name: 'Blush Pink',      col: '#eed9d4' },
  { id: '#d8a499', name: 'Dusty Rose',      col: '#d8a499' },
  { id: '#c87d5c', name: 'Terracotta',      col: '#c87d5c' },
  { id: '#dfc28b', name: 'Warm Ochre',      col: '#dfc28b' },
  { id: '#dcd6e4', name: 'Soft Lavender',   col: '#dcd6e4' },
  { id: '#c5c9ce', name: 'Cool Grey',       col: '#c5c9ce' },
  { id: '#7d848d', name: 'Slate Grey',      col: '#7d848d' },
  { id: '#3a3f47', name: 'Charcoal',        col: '#3a3f47' },
  { id: '#8c382a', name: 'Brick Red',       col: '#8c382a' },
  { id: '#9a774f', name: 'Warm Wood',       col: '#9a774f' },
];
HP.wallColor = '';       // '' = default material appearance; else '#rrggbb'
HP.wallMode  = 'draw';   // 'draw' | 'room' | 'wall'
HP.wallBrushWhat = 'both'; // 'both' | 'style' | 'color'

/* region lookup on both sides of a wall key ("a" = -axis, "b" = +axis) */
HP.wallRegions = function (k) {
  const ws = HP.parseWallKey(k);
  const rA = ws.d === 'h' ? HP.regionAt(ws.x, ws.y - 1) : HP.regionAt(ws.x - 1, ws.y);
  const rB = ws.d === 'h' ? HP.regionAt(ws.x, ws.y)     : HP.regionAt(ws.x, ws.y);
  return { ws, rA, rB };
};

/* returns 'a' or 'b' if exactly one side of wall `k` is outside, else null */
HP.wallExteriorSide = function (k) {
  const { rA, rB } = HP.wallRegions(k);
  if (rA && !rB) return 'b';
  if (!rA && rB) return 'a';
  return null;
};

/* returns 'a' or 'b' if wall `k` is an exterior wall and that side faces inside */
HP.wallInteriorSide = function (k) {
  const { rA, rB } = HP.wallRegions(k);
  if (rA && !rB) return 'a';
  if (!rA && rB) return 'b';
  return null;
};

HP.wallSideLabel = function (k, side) {
  if (side === 'both') return 'Both Sides';
  const { ws, rA, rB } = HP.wallRegions(k);
  const isH = ws.d === 'h';
  if ((rA && !rB) || (!rA && rB)) {
    const extSide = rA ? 'b' : 'a';
    return side === extSide ? 'Outside' : 'Inside';
  }
  if (rA && rB) {
    const rm = side === 'a' ? rA : rB;
    return rm.name || (isH ? (side === 'a' ? 'Top Room' : 'Bottom Room') : (side === 'a' ? 'Left Room' : 'Right Room'));
  }
  return isH ? (side === 'a' ? 'Top Side' : 'Bottom Side') : (side === 'a' ? 'Left Side' : 'Right Side');
};

/* iterate every wall edge facing room region `r` with its inward side ('a' or 'b') */
HP.forEachRoomWallEdge = function (r, fn, scope) {
  if (!r || !r.cells) return;
  const walls = HP.cur() && HP.cur().walls;
  if (!walls) return;
  const mode = scope === true ? 'both' : (scope || 'inside');
  const seen = new Set();
  for (const [x, y] of r.cells) {
    const edges = [
      [HP.wallKey('h', x, y),     'b', x, y - 1], // north edge: room is on +y (b) side
      [HP.wallKey('h', x, y + 1), 'a', x, y + 1], // south edge: room is on -y (a) side
      [HP.wallKey('v', x, y),     'b', x - 1, y], // west edge:  room is on +x (b) side
      [HP.wallKey('v', x + 1, y), 'a', x + 1, y], // east edge:  room is on -x (a) side
    ];
    for (const [k, inSide, ox, oy] of edges) {
      const w = walls[k];
      if (!w || seen.has(k + ':' + inSide)) continue;
      seen.add(k + ':' + inSide);
      if (mode === 'exterior') {
        if (HP.regionAt(ox, oy)) continue;          // neighbor is another room → not exterior
        const oppSide = inSide === 'a' ? 'b' : 'a';
        fn(k, oppSide, w);
      } else {
        fn(k, mode === 'both' ? 'both' : inSide, w);
      }
    }
  }
};

/* iterate every exterior wall segment on the current floor with its outside face ('a' or 'b') */
HP.forEachExteriorWall = function (fn) {
  const walls = HP.cur() && HP.cur().walls;
  if (!walls) return 0;
  let n = 0;
  for (const k in walls) {
    const extSide = HP.wallExteriorSide(k);
    if (!extSide) continue;
    fn(k, extSide, walls[k]);
    n++;
  }
  return n;
};

/* collect contiguous straight wall segments along the same line & side */
HP.wallRunSegments = function (k, side) {
  const walls = HP.cur() && HP.cur().walls;
  if (!walls || !walls[k]) return [];
  const ws = HP.parseWallKey(k);
  const isH = ws.d === 'h';
  const startReg = (side === 'a' || side === 'b')
    ? (side === 'a' ? HP.wallRegions(k).rA : HP.wallRegions(k).rB)
    : undefined;
  const matchSeg = (nk) => {
    const nw = walls[nk];
    if (!nw) return false;
    if (side !== 'a' && side !== 'b') return true;
    const { rA, rB } = HP.wallRegions(nk);
    const reg = side === 'a' ? rA : rB;
    if (startReg === null) return reg === null && !!(rA || rB); // exterior facade line
    if (startReg) return !!(reg && reg.id === startReg.id);     // same room face
    return !rA && !rB;                                          // freestanding wall
  };
  const segs = [{ k, side, w: walls[k], pos: isH ? ws.x : ws.y }];
  for (const dir of [-1, 1]) {
    for (let step = 1; ; step++) {
      const p = (isH ? ws.x : ws.y) + dir * step;
      const nk = isH ? HP.wallKey('h', p, ws.y) : HP.wallKey('v', ws.x, p);
      if (!matchSeg(nk)) break;
      segs.push({ k: nk, side, w: walls[nk], pos: p });
    }
  }
  segs.sort((a, b) => a.pos - b.pos);
  return segs;
};

HP.wallSideStyle = function (w, side) {
  if (!w) return 'plaster';
  const s = side === 'a' ? (w.sa || w.style) : (w.sb || w.style);
  return s || 'plaster';
};

HP.setWallSideStyle = function (w, side, st, opts) {
  if (!w) return;
  const style = st || 'plaster';
  const resetPaint = !!(opts && opts.resetPaint);
  const prevA = HP.wallSideStyle(w, 'a');
  const prevB = HP.wallSideStyle(w, 'b');
  if (side === 'both') {
    w.style = style;
    delete w.sa;
    delete w.sb;
    if (resetPaint && (prevA !== style || prevB !== style)) {
      delete w.ca; delete w.cb; delete w.c;
    }
    return;
  }
  const nextA = side === 'a' ? style : prevA;
  const nextB = side === 'b' ? style : prevB;
  if (nextA === nextB) {
    w.style = nextA;
    delete w.sa;
    delete w.sb;
  } else {
    w.sa = nextA;
    w.sb = nextB;
    delete w.style;
  }
  if (resetPaint && ((side === 'a' && prevA !== style) || (side === 'b' && prevB !== style))) {
    HP.setWallSideColor(w, side, '');
  }
};

HP.setWallSideColor = function (w, side, col) {
  if (!w) return;
  const setFace = (prop) => {
    if (col) w[prop] = col;
    else delete w[prop];
  };
  if (side === 'both') {
    setFace('ca');
    setFace('cb');
    if (col) w.c = col; else delete w.c;
  } else if (side === 'a') {
    setFace('ca');
    delete w.c;
  } else if (side === 'b') {
    setFace('cb');
    delete w.c;
  }
};

/* paint wall faces bounding room region `r` (scope: 'inside' | 'exterior' | 'both') */
HP.paintRoomWalls = function (r, col, scope) {
  if (!r || !r.cells) return 0;
  let n = 0;
  HP.forEachRoomWallEdge(r, (k, side, w) => {
    HP.setWallSideColor(w, side, col);
    n++;
  }, scope);
  return n;
};
HP.roomWallColor = function (r, scope) {
  let found = '';
  HP.forEachRoomWallEdge(r, (k, side, w) => {
    if (found) return;
    const col = side === 'both' ? (w.ca || w.cb || w.c) : w[side === 'a' ? 'ca' : 'cb'];
    if (col) found = col;
  }, scope);
  return found;
};
HP.roomWallStyle = function (r, scope) {
  let found = 'plaster';
  let picked = false;
  HP.forEachRoomWallEdge(r, (k, side, w) => {
    if (picked) return;
    const st = side === 'both' ? (w.style || w.sa || w.sb || 'plaster') : HP.wallSideStyle(w, side);
    if (st && st !== 'plaster') { found = st; picked = true; }
  }, scope);
  return found;
};
HP.setRoomWallStyle = function (r, style, scope, opts) {
  if (!r || !r.cells) return 0;
  let n = 0;
  HP.forEachRoomWallEdge(r, (k, side, w) => {
    HP.setWallSideStyle(w, side, style, opts);
    n++;
  }, scope);
  if (HP.invalidateRegions) HP.invalidateRegions();
  if (HP.markDirty) HP.markDirty();
  if (HP.in3D && HP.world3d && HP.world3d.buildLevel) {
    HP.world3d.buildLevel();
  }
  return n;
};
HP.setExteriorWallStyle = function (style, opts) {
  const n = HP.forEachExteriorWall((k, extSide, w) => {
    HP.setWallSideStyle(w, extSide, style, opts);
  });
  if (HP.invalidateRegions) HP.invalidateRegions();
  if (HP.markDirty) HP.markDirty();
  if (HP.in3D && HP.world3d && HP.world3d.buildLevel) HP.world3d.buildLevel();
  return n;
};
HP.paintExteriorWalls = function (col) {
  const n = HP.forEachExteriorWall((k, extSide, w) => {
    HP.setWallSideColor(w, extSide, col);
  });
  if (HP.invalidateRegions) HP.invalidateRegions();
  if (HP.markDirty) HP.markDirty();
  if (HP.in3D && HP.world3d && HP.world3d.buildLevel) HP.world3d.buildLevel();
  return n;
};
/* paint the face of the nearest wall segment on the cursor's side */
HP.paintWallAt = function (wx, wy, col) {
  const k = HP.nearestWallSeg(wx, wy, 0.75);
  if (!k) return null;
  const s = HP.parseWallKey(k), w = HP.cur().walls[k];
  const side = s.d === 'h' ? (wy < s.y * HP.CELL ? 'a' : 'b')
                           : (wx < s.x * HP.CELL ? 'a' : 'b');
  HP.setWallSideColor(w, side, col);
  return k + ':c' + side;
};
HP.fenceType = 'wood';
HP.fencePreview = null;      // segments being dragged by the fence tool

/* ---------- furniture footprint ---------- */
HP.itemDef   = id => HP.CATALOG.find(c => c.id === id);
HP.footprint = function (item) {          // {x,y,w,h} in cells, rotation applied
  const d = HP.itemDef(item.type);
  const bw = item.w || (d && d.w) || 1, bh = item.h || (d && d.h) || 1;   // item may override def size
  const w = (item.rot % 2 === 0) ? bw : bh;
  const h = (item.rot % 2 === 0) ? bh : bw;
  return { x: item.x, y: item.y, w, h };
};
HP.itemAt = function (cx, cy, px, py) {
  /* px/py = world px (sub-cell) — lets the wall-edge strip test work
     inside a single cell; callers without them get whole-cell hits    */
  const fx = px !== undefined ? px / HP.CELL : cx + 0.5;
  const fy = py !== undefined ? py / HP.CELL : cy + 0.5;
  const list = HP.cur().furniture;
  let floorHit = null;
  for (let i = list.length - 1; i >= 0; i--) {
    const it = list[i], f = HP.footprint(it);
    if (!(fx >= f.x && fx < f.x + f.w && fy >= f.y && fy < f.y + f.h)) continue;
    const d = HP.itemDef(it.type);
    if (d && d.hangs) {
      /* hung sprites draw pinned to the wall edge — only that strip
         is the item; the rest of the cell belongs to what's below    */
      const hs = it.hang || HP.hangSide(it.type, it.x, it.y, it.rot,
        { w: it.w || f.w, h: it.h || f.h });
      const S = 0.78;
      if (hs === 'n' && fy >= f.y + S) continue;
      if (hs === 's' && fy < f.y + f.h - S) continue;
      if (hs === 'w' && fx >= f.x + S) continue;
      if (hs === 'e' && fx < f.x + f.w - S) continue;
      return it;
    }
    if (d && (d.onTop || (HP.canSitOnSurface && HP.canSitOnSurface(it.type)))) return it;
    if (it.type === 'rangehood' || (d && d.ceilingLight)) return it;
    if (!floorHit) floorHit = it;
  }
  return floorHit;
};
/* cells that must stay clear so doors can open (both sides of each door seg) */
HP.doorCells = function () {
  const set = {};
  const walls = HP.cur().walls;
  for (const k in walls) {
    if (walls[k].f !== 'door') continue;
    const s = HP.parseWallKey(k);
    if (s.d === 'h') { set[s.x + ',' + (s.y - 1)] = 1; set[s.x + ',' + s.y] = 1; }
    else { set[(s.x - 1) + ',' + s.y] = 1; set[s.x + ',' + s.y] = 1; }
  }
  return set;
};

/* flat-topped furniture a tabletop (onTop) item may sit on */
const SURFACE_T = /table|desk|counter|dresser|nightstand|vanity|island|shelf|bookcase|cabinet|sideboard|buffet|bench|chest|console|drawer|fridge|washer|dryer|stove|dishwash|ksink|kitcart|credenza|worktop|machine|piano|stand|bar\b|coffeetable|ottoman/i;
HP.isSurface = function (it) {
  const d = HP.itemDef(it.type);
  return d && !d.hangs && !d.onTop && SURFACE_T.test(it.type + ' ' + (d.name || ''));
};

/* items that can sit on surfaces (e.g. potted plants, herbs, tomatoes, flowers, gnomes, lanterns, decor) */
const SIT_ON_SURF_T = /plant|flower|pot|veggie|tomato|gnome|candle|lantern|herb|succulent|seed|bonsai|orchid|cactus|flowerbox|top|decor|lamp|clock|alarm|diffuser|books|vase|bowl|terra|frame|tray|mug|cup|bottle|cloche|mister|can\b/i;
HP.canSitOnSurface = function (type) {
  if (!type) return false;
  const d = HP.itemDef(type);
  if (!d || d.hangs || HP.isSurface({ type })) return false;
  if (/treehouse|greenhouse|shed|swingset|gazebo|carport|pergola/i.test(type)) return false;
  const bw = d.w || 1, bh = d.h || 1;
  if (bw * bh > 2) return false;
  return d.onTop || SIT_ON_SURF_T.test(type + ' ' + (d.name || ''));
};

/* which footprint edge touches the most wall — for hangs:true items.
   Returns 'n'|'s'|'e'|'w' (the wall side) or null if no edge touches a wall. */
HP.hangSide = function (type, x, y, rot, sz) {
  const d = HP.itemDef(type);
  const bw = (sz && sz.w) || d.w, bh = (sz && sz.h) || d.h;
  const w = (rot % 2 === 0) ? bw : bh, h = (rot % 2 === 0) ? bh : bw;
  const walls = HP.cur().walls;
  const has = (k) => !!walls[k];
  const score = { n: 0, s: 0, w: 0, e: 0 };
  for (let cx = x; cx < x + w; cx++) {
    if (has('h,' + cx + ',' + y)) score.n++;
    if (has('h,' + cx + ',' + (y + h))) score.s++;
  }
  for (let cy = y; cy < y + h; cy++) {
    if (has('v,' + x + ',' + cy)) score.w++;
    if (has('v,' + (x + w) + ',' + cy)) score.e++;
  }
  let best = null, bs = 0;
  for (const s of ['n', 's', 'w', 'e'])
    if (score[s] > bs) { bs = score[s]; best = s; }
  return best;
};

HP.canPlace = function (type, x, y, rot, ignore, sz) {
  if (HP.editingInterior && (type === 'greenhouse' || type === 'treehouse')) return false;
  const d = HP.itemDef(type);
  const bw = (sz && sz.w) || d.w, bh = (sz && sz.h) || d.h;   // sz = unrotated size
  const w = (rot % 2 === 0) ? bw : bh, h = (rot % 2 === 0) ? bh : bw;
  if (x < 0 || y < 0 || x + w > HP.GRID_W || y + h > HP.GRID_H) return false;
  // no wall may cross the interior of the footprint (flush against walls is ok;
  // garage doors may straddle/align onto an inline exterior/partition wall)
  const isGD = /^garagedoor/i.test(type);
  const gdHoriz = ((rot % 2) === 0);
  for (const k in HP.cur().walls) {
    const s = HP.parseWallKey(k);
    if (s.d === 'h') {
      if (s.x >= x && s.x < x + w && s.y > y && s.y < y + h && !(isGD && gdHoriz)) return false;
    } else {
      if (s.x > x && s.x < x + w && s.y >= y && s.y < y + h && !(isGD && !gdHoriz)) return false;
    }
  }
  // keep door swings clear (floor/ceil → every cell the footprint overlaps)
  const dc = HP.doorCells();
  for (let cy = Math.floor(y); cy < Math.ceil(y + h); cy++)
    for (let cx = Math.floor(x); cx < Math.ceil(x + w); cx++)
      if (dc[cx + ',' + cy]) return false;
  if (type === 'rangehood') {
    /* range hood is an overhead extractor that mounts strictly above a stove */
    let host = false;
    for (const it of HP.cur().furniture) {
      if (it.type !== 'stove') continue;
      const f = HP.footprint(it);
      if (f.x === x && f.y === y && f.w === w && f.h === h) {
        host = true;
        break;
      }
    }
    if (!host) return false;
    // ensure no other rangehood already occupies this stove
    for (const it of HP.cur().furniture) {
      if (Array.isArray(ignore) ? ignore.includes(it) : it === ignore) continue;
      if (it.type === 'rangehood') {
        const f = HP.footprint(it);
        if (f.x === x && f.y === y && f.w === w && f.h === h) return false;
      }
    }
    return true;
  }
  if (d.onTop) {
    /* tabletop items must sit on a flat surface — and only that.
       ignored items (a moving set) still qualify: the host may be
       travelling with the item                                        */
    let host = false;
    for (const it of HP.cur().furniture) {
      const ignored = Array.isArray(ignore) ? ignore.includes(it) : it === ignore;
      const fd = HP.itemDef(it.type);
      if (fd && fd.hangs) continue;
      const f = HP.footprint(it);
      if (!(x < f.x + f.w && x + w > f.x && y < f.y + f.h && y + h > f.y)) continue;
      if (fd.onTop || !HP.isSurface(it)) { if (!ignored) return false; continue; }
      host = true;
    }
    return host;
  }
  if (d.hangs) {
    if (!HP.hangSide(type, x, y, rot, sz)) return false;    // art needs a wall
    for (const it of HP.cur().furniture) {                  // may hang above floor items;
      if (Array.isArray(ignore) ? ignore.includes(it) : it === ignore) continue;   // but not over other wall items
      if (!HP.itemDef(it.type).hangs) continue;
      const f = HP.footprint(it);
      if (x < f.x + f.w && x + w > f.x && y < f.y + f.h && y + h > f.y) return false;
    }
    return true;
  }
  const isSurf = HP.isSurface({ type });
  const canSit = HP.canSitOnSurface && HP.canSitOnSurface(type);
  for (const it of HP.cur().furniture) {
    if (Array.isArray(ignore) ? ignore.includes(it) : it === ignore) continue;
    const fd = HP.itemDef(it.type);
    if (fd && (fd.hangs || (isSurf && fd.onTop) || (isSurf && HP.canSitOnSurface && HP.canSitOnSurface(it.type)))) continue;  // wall/top items share the cell with their surface
    if ((d.ceilingLight && !(fd && fd.ceilingLight)) || (!d.ceilingLight && fd && fd.ceilingLight)) continue; // ceiling lights hang freely above floor furniture
    if ((type === 'stove' && it.type === 'rangehood') || (type === 'rangehood' && it.type === 'stove')) continue; // stove & overhead range hood share the cell
    const f = HP.footprint(it);
    if (x < f.x + f.w && x + w > f.x && y < f.y + f.h && y + h > f.y) {
      if (canSit && HP.isSurface(it)) continue; // small plants/decor sit happily on surface furniture
      if (HP.itemsClash ? HP.itemsClash({ type, x, y, rot }, it) : true) return false;
    }
  }
  return true;
};

/* ---------- furniture groups ("connected" pieces act as one) ---------- */
HP.groupOf = function (it) {               // [items] sharing it.g, else just [it]
  if (!it) return [];
  if (!it.g) return [it];
  return HP.cur().furniture.filter(f => f.g === it.g);
};
HP.maxGroup = function () {
  let m = 0;
  for (const lvl of HP.state.levels)
    for (const f of lvl.furniture) if (f.g && f.g > m) m = f.g;
  return m;
};
HP.touching = function (a, b) {            // footprints share an edge (adjacent)
  const A = HP.footprint(a), B = HP.footprint(b);
  const ovX = A.x < B.x + B.w && B.x < A.x + A.w;
  const ovY = A.y < B.y + B.h && B.y < A.y + A.h;
  return ((A.x + A.w === B.x || B.x + B.w === A.x) && ovY) ||
         ((A.y + A.h === B.y || B.y + B.h === A.y) && ovX);
};
/* grow `members` by transitively absorbing every eligible touching item (with its group) */
HP._absorb = function (gid, members, eligible) {
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of HP.cur().furniture) {
      if (members.includes(f) || !eligible(f)) continue;
      if (members.some(m => HP.touching(m, f))) {
        for (const fm of HP.groupOf(f))
          if (!members.includes(fm)) { fm.g = gid; members.push(fm); }
        grew = true;
      }
    }
  }
};
/* absorb the selected item's group AND everything touching it into one group */
HP.connectSelected = function () {
  const it = HP.selected; if (!it) return;
  HP.pushUndo();
  const gid = it.g || (HP.maxGroup() + 1);
  it.g = gid;
  const members = HP.groupOf(it);
  HP._absorb(gid, members, () => true);
  if (members.length === 1) {                        // nothing touched — don't keep a group of one
    delete it.g;
    HP.saveState(); HP.markDirty(); HP.refreshContext();
    HP.status('Nothing touching to connect with — push pieces together first');
    return;
  }
  HP.saveState(); HP.markDirty(); HP.refreshContext();
  HP.status('Connected ' + members.length + ' pieces — they move as one');
};
/* modular pieces snap together automatically when placed touching */
HP.autoConnect = function (it) {
  const isMod = d => !!(d && (d.modular || d.cat === 'Modular'));
  if (!isMod(HP.itemDef(it.type))) return;
  const isLinkable = f => f.g || isMod(HP.itemDef(f.type));
  if (!HP.cur().furniture.some(f => f !== it && isLinkable(f) && HP.touching(it, f))) return;
  const gid = (HP.cur().furniture.find(f => f !== it && f.g && HP.touching(it, f)) || {}).g
    || (HP.maxGroup() + 1);
  it.g = gid;
  HP._absorb(gid, HP.groupOf(it), isLinkable);
};
HP.disconnectSelected = function () {
  const it = HP.selected; if (!it || !it.g) return;
  HP.pushUndo();
  const members = HP.groupOf(it);
  delete it.g;
  if (members.length === 2) {              // a group of 1 dissolves
    const last = members.find(f => f !== it);
    if (last) delete last.g;
  }
  HP.saveState(); HP.markDirty(); HP.refreshContext();
};

/* ---------- wall switch <-> light manual linking ---------- */
HP.isCeilingLight = function (it) {
  const d = it && HP.itemDef && HP.itemDef(it.type);
  return !!(d && d.ceilingLight);
};
HP.isSwitchableLight = function (it) {
  if (!it) return false;
  if (HP.isCeilingLight(it)) return true;
  if (HP.isLamp && HP.isLamp(it.type)) return !/fireplace|firepit|topcandles/i.test(it.type);
  return /lamp|chandelier|pendant|cascade|sconce|lantern|nightlight|lamppost|pathlight|artneon/i.test(it.type || '');
};
HP.isWallSwitch = function (it) {
  return !!(it && /^wallswitch$/i.test(it.type));
};
HP.initLightState = function (it) {
  if (!it) return it;
  if (HP.isWallSwitch(it) || HP.isSwitchableLight(it)) {
    it.on = false;
  }
  return it;
};
HP.switchLinks = function (sw, lvl) {
  if (!HP.isWallSwitch(sw) || !Array.isArray(sw.links) || !sw.links.length) return [];
  const list = (lvl && lvl.furniture) || (HP.cur && HP.cur() && HP.cur().furniture) || [];
  const byId = new Map();
  for (const f of list) if (f && f.id !== undefined) byId.set(f.id, f);
  return sw.links.map(id => byId.get(id)).filter(f => f && HP.isSwitchableLight(f));
};
HP.lightSwitches = function (light, lvl) {
  if (!HP.isSwitchableLight(light) || light.id === undefined) return [];
  const list = (lvl && lvl.furniture) || (HP.cur && HP.cur() && HP.cur().furniture) || [];
  return list.filter(f => HP.isWallSwitch(f) && Array.isArray(f.links) && f.links.includes(light.id));
};
HP.toggleSwitchLink = function (sw, light) {
  if (!HP.isWallSwitch(sw) || !HP.isSwitchableLight(light) || light.id === undefined) return false;
  if (HP.pushUndo) HP.pushUndo();
  if (!Array.isArray(sw.links)) sw.links = [];
  const idx = sw.links.indexOf(light.id);
  let linked;
  if (idx >= 0) {
    sw.links.splice(idx, 1);
    if (!HP.lightSwitches(light).length) light.on = false;
    linked = false;
  } else {
    sw.links.push(light.id);
    light.on = (sw.on !== false);
    linked = true;
  }
  if (HP.saveState) HP.saveState();
  if (HP.markDirty) HP.markDirty();
  if (HP.refreshContext) HP.refreshContext();
  return linked;
};
HP.clearSwitchLinks = function (sw) {
  if (!HP.isWallSwitch(sw)) return;
  if (HP.pushUndo) HP.pushUndo();
  const prev = HP.switchLinks(sw);
  sw.links = [];
  for (const lt of prev) {
    if (!HP.lightSwitches(lt).length) lt.on = false;
  }
  if (HP.saveState) HP.saveState();
  if (HP.markDirty) HP.markDirty();
  if (HP.refreshContext) HP.refreshContext();
};
HP.pruneSwitchLinks = function (removedIds, lvl, removedItems) {
  if (!removedIds || !removedIds.size) return;
  const list = (lvl && lvl.furniture) || (HP.cur && HP.cur() && HP.cur().furniture) || [];
  for (const f of list) {
    if (HP.isWallSwitch(f) && Array.isArray(f.links)) {
      f.links = f.links.filter(id => !removedIds.has(id));
    }
  }
  if (Array.isArray(removedItems) && removedItems.length) {
    const byId = new Map();
    for (const f of list) if (f && f.id !== undefined) byId.set(f.id, f);
    for (const rm of removedItems) {
      if (!HP.isWallSwitch(rm) || !Array.isArray(rm.links)) continue;
      for (const lid of rm.links) {
        const lt = byId.get(lid);
        if (lt && HP.isSwitchableLight(lt) && !HP.lightSwitches(lt, lvl).length) {
          lt.on = false;
        }
      }
    }
  }
};

/* ---------- cabinet finishes, two-tone door/box & wallcab height ---------- */
HP.CABINET_IDS = new Set([
  'wallcab', 'counter', 'counter3', 'island', 'ksink', 'pantry', 'barcounter', 'kitcart',
  'wardrobe', 'wardrobeBig', 'dresser', 'nightstand', 'buffet', 'credenza',
  'china', 'winecab', 'linen', 'filecab', 'shoecab', 'vanity', 'mirrorcab'
]);
HP.isCabinet = function (itOrType) {
  const t = typeof itOrType === 'string' ? itOrType : (itOrType && itOrType.type);
  return !!(t && HP.CABINET_IDS.has(t));
};

HP.CABINET_PRESETS = [
  { id: 'warmwhite',  name: 'Warm White',      col: '#f3efe6', wood: false },
  { id: 'cream',      name: 'Alabaster Cream', col: '#e6dccb', wood: false },
  { id: 'greige',     name: 'Warm Greige',     col: '#c4bcb0', wood: false },
  { id: 'whiteoak',   name: 'White Oak',       col: '#d6be9b', wood: true },
  { id: 'naturaloak', name: 'Natural Oak',     col: '#b88f64', wood: true },
  { id: 'honeyteak',  name: 'Honey Teak',      col: '#9e6d42', wood: true },
  { id: 'walnut',     name: 'Walnut',          col: '#6b4933', wood: true },
  { id: 'espresso',   name: 'Espresso',        col: '#3d2a21', wood: true },
  { id: 'sage',       name: 'Sage Green',      col: '#7b8e77', wood: false },
  { id: 'olive',      name: 'Forest Olive',    col: '#465848', wood: false },
  { id: 'navy',       name: 'Navy Blue',       col: '#25374d', wood: false },
  { id: 'slate',      name: 'Slate Grey',      col: '#78828e', wood: false },
  { id: 'charcoal',   name: 'Matte Charcoal',  col: '#2e333a', wood: false },
];

HP.CABINET_TWOTONE = [
  { name: 'Sage / Oak',     box: '#d6be9b', door: '#7b8e77' },
  { name: 'White / Walnut', box: '#6b4933', door: '#f3efe6' },
  { name: 'Navy / Oak',     box: '#d6be9b', door: '#25374d' },
  { name: 'Cream / Oak',    box: '#b88f64', door: '#e6dccb' },
];

HP.CABINET_HARDWARE = {
  nickel: { label: 'Nickel', hex: '#c5ccd2', metalness: 0.78, roughness: 0.26 },
  black:  { label: 'Black',  hex: '#22262c', metalness: 0.45, roughness: 0.45 },
  brass:  { label: 'Brass',  hex: '#c9a44e', metalness: 0.82, roughness: 0.24 },
};

const KNOWN_WOOD_HEX = new Set([
  '#d6be9b', '#b88f64', '#9e6d42', '#6b4933', '#3d2a21',
  '#8a6844', '#9a774f', '#6e5844', '#6f543c', '#5b4a3a',
  '#5d4a3a', '#78350f', '#8b6a4a', '#a4805c', '#7a5b3f', '#a08055'
]);
const KNOWN_PAINT_HEX = new Set([
  '#f3efe6', '#e6dccb', '#c4bcb0', '#c8bfae', '#dfe5ea', '#e8ecf0',
  '#d6c9b2', '#c9b896', '#8b93a0', '#78828e', '#7c858c', '#8b939c', '#c9ced4', '#454a52',
  '#4a4f57', '#5b5f6b', '#3a3f47', '#2e333a', '#7b8e77', '#5d6a5a',
  '#465848', '#25374d', '#7a6a8c', '#b090a0', '#a8a294', '#a06558'
]);

HP.isWoodHex = function (hex) {
  if (!hex || typeof hex !== 'string') return false;
  const norm = hex.trim().toLowerCase();
  if (KNOWN_WOOD_HEX.has(norm)) return true;
  if (KNOWN_PAINT_HEX.has(norm)) return false;
  const m = /^#([0-9a-f]{6})$/i.exec(norm);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  const l = (max + min) / 2;
  if (d < 0.06 || l > 0.84 || l < 0.10) return false;
  const s = d / (1 - Math.abs(2 * l - 1));
  if (s < 0.20) return false;
  let h = 0;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  return h >= 14 && h <= 46;
};

HP.defaultCabinetHw = function (type) {
  if (/^(wardrobe|wardrobebig|dresser|nightstand|buffet|credenza|linen|shoecab|vanity|barcounter)$/i.test(type || '')) return 'brass';
  if (/^pantry$/i.test(type || '')) return 'black';
  return 'nickel';
};

HP.cabinetColors = function (it, def) {
  const d = def || (it && HP.itemDef && HP.itemDef(it.type)) || {};
  const cols = d.colors || ['#c8bfae'];
  const idx = (it && it.v) || 0;
  const base = (it && it.colors && it.colors[0]) || cols[idx % cols.length] || '#c8bfae';
  const box = (it && it.boxCol) || base;
  const door = (it && it.doorCol) || base;
  const boxWood = it && it.boxFinish ? it.boxFinish === 'wood' : HP.isWoodHex(box);
  const doorWood = it && it.doorFinish ? it.doorFinish === 'wood' : HP.isWoodHex(door);
  const hwKey = (it && it.hw && HP.CABINET_HARDWARE[it.hw]) ? it.hw : HP.defaultCabinetHw(it && it.type);
  const hw = HP.CABINET_HARDWARE[hwKey] || HP.CABINET_HARDWARE.nickel;
  return { box, door, boxWood, doorWood, hwKey, hw };
};

HP.WALLCAB_MOUNTS = {
  low:      { label: 'Low',     yCab: 51, hCab: 20 },
  standard: { label: 'Mid',     yCab: 55, hCab: 20 },
  high:     { label: 'High',    yCab: 59, hCab: 20 },
  ceiling:  { label: 'Ceiling', yCab: 62, hCab: 22 },
};

HP.wallCabLayout = function (it) {
  const key = (it && it.cabMount && HP.WALLCAB_MOUNTS[it.cabMount]) ? it.cabMount : 'ceiling';
  const preset = HP.WALLCAB_MOUNTS[key];
  const off = (it && typeof it.mountOff === 'number') ? it.mountOff : 0;
  const hCab = preset.hCab;
  const yCab = Math.max(30 + hCab / 2, Math.min(73.4 - hCab / 2, preset.yCab + off));
  return { key, hCab, yCab, off };
};

HP.copyItemProps = function (src, dst) {
  if (!src || !dst) return dst;
  for (const k of ['boxCol', 'doorCol', 'boxFinish', 'doorFinish', 'hw', 'cabMount', 'mountOff']) {
    if (src[k] !== undefined) dst[k] = src[k];
  }
  return dst;
};

HP.invalidateRegions = () => {
  HP.regions = null;
  if (HP.state && HP.state.levels) {
    for (const l of HP.state.levels) {
      if (l) { delete l._cachedRegions; delete l._cachedArea; }
    }
  }
  if (HP.cur()) { delete HP.cur()._cachedRegions; delete HP.cur()._cachedArea; }
  HP.dirty = true;
  if (HP._onSceneDirty) HP._onSceneDirty();
};
HP.markCamDirty = () => { HP.dirty = true; };
HP.markDirty = () => { HP.dirty = true; if (HP._onSceneDirty) HP._onSceneDirty(); };

/* ---------- misc ---------- */
HP.shade = function (col, f) {             // f<1 darker, f>1 lighter
  let r, g, b;
  const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(col);
  if (m) { r = +m[1]; g = +m[2]; b = +m[3]; }
  else {
    const n = parseInt(col.slice(1), 16);
    r = (n >> 16) & 255; g = (n >> 8) & 255; b = n & 255;
  }
  const s = v => Math.min(255, Math.round(v * f));
  return `rgb(${s(r)},${s(g)},${s(b)})`;
};

/* ---------- item sub-colliders & open footprint spaces ---------- */
HP.itemSubBoxes = function (type, bw, bh, H, it) {
  const t = (type || '').toLowerCase();
  const C = HP.CELL;
  const W = bw * C, D = bh * C;
  if (/^sofau$|sectional.*5|^u.*sofa/i.test(t)) {
    return [
      // Rear backrest & seat row
      { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: -D / 2 + 1.1 * C, y0: 0, y1: H },
      // Left chaise lounge
      { x0: -W / 2, x1: -W / 2 + 1.65 * C, z0: -D / 2 + 1.1 * C, z1: D / 2, y0: 0, y1: H },
      // Right chaise lounge
      { x0: W / 2 - 1.65 * C, x1: W / 2, z0: -D / 2 + 1.1 * C, z1: D / 2, y0: 0, y1: H }
    ];
  }
  if (/^sofal$|^l.*sofa/i.test(t)) {
    return [
      // Rear seats along back
      { x0: -W / 2, x1: W / 2 - 1.6 * C, z0: -D / 2, z1: -D / 2 + 1.25 * C, y0: 0, y1: H },
      // Right chaise lounge extending forward
      { x0: W / 2 - 1.6 * C, x1: W / 2, z0: -D / 2, z1: D / 2, y0: 0, y1: H }
    ];
  }
  if (/^deskl$|corner.*desk/i.test(t)) {
    return [
      // Main desk along back
      { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: -D / 2 + 1.1 * C, y0: 0, y1: H },
      // Return along left
      { x0: -W / 2, x1: -W / 2 + 1.1 * C, z0: -D / 2 + 1.1 * C, z1: D / 2, y0: 0, y1: H }
    ];
  }
  if (/^garch$/i.test(t)) {
    return [
      { x0: -W / 2, x1: -W / 2 + 0.35 * C, z0: -D / 2, z1: D / 2, y0: 0, y1: H },
      { x0: W / 2 - 0.35 * C, x1: W / 2, z0: -D / 2, z1: D / 2, y0: 0, y1: H },
      { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2, y0: 44, y1: H }
    ];
  }
  if (/^swingset$/i.test(t)) {
    return [
      { x0: -W / 2, x1: -W / 2 + 0.35 * C, z0: -D / 2, z1: D / 2, y0: 0, y1: H },
      { x0: W / 2 - 0.35 * C, x1: W / 2, z0: -D / 2, z1: D / 2, y0: 0, y1: H },
      { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2, y0: 44, y1: H }
    ];
  }
  if (/^carport$/i.test(t)) {
    return [
      // Left 3 support posts
      { x0: -W / 2, x1: -W / 2 + 0.4 * C, z0: -D / 2, z1: -D / 2 + 0.4 * C, y0: 0, y1: H },
      { x0: -W / 2, x1: -W / 2 + 0.4 * C, z0: -0.2 * C, z1: 0.2 * C, y0: 0, y1: H },
      { x0: -W / 2, x1: -W / 2 + 0.4 * C, z0: D / 2 - 0.4 * C, z1: D / 2, y0: 0, y1: H },
      // Right 3 support posts
      { x0: W / 2 - 0.4 * C, x1: W / 2, z0: -D / 2, z1: -D / 2 + 0.4 * C, y0: 0, y1: H },
      { x0: W / 2 - 0.4 * C, x1: W / 2, z0: -0.2 * C, z1: 0.2 * C, y0: 0, y1: H },
      { x0: W / 2 - 0.4 * C, x1: W / 2, z0: D / 2 - 0.4 * C, z1: D / 2, y0: 0, y1: H },
      // Overhead roof canopy
      { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2, y0: 44, y1: H }
    ];
  }
  if (/^(pergola|pergolacanopy)$/i.test(t)) {
    return [
      // 4 corner posts
      { x0: -W / 2, x1: -W / 2 + 0.35 * C, z0: -D / 2, z1: -D / 2 + 0.35 * C, y0: 0, y1: H },
      { x0: W / 2 - 0.35 * C, x1: W / 2, z0: -D / 2, z1: -D / 2 + 0.35 * C, y0: 0, y1: H },
      { x0: -W / 2, x1: -W / 2 + 0.35 * C, z0: D / 2 - 0.35 * C, z1: D / 2, y0: 0, y1: H },
      { x0: W / 2 - 0.35 * C, x1: W / 2, z0: D / 2 - 0.35 * C, z1: D / 2, y0: 0, y1: H },
      // Overhead rafters
      { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2, y0: 44, y1: H }
    ];
  }
  if (/^treehouse$/i.test(t)) {
    const L = HP.treehouseLayout(bw, bh);
    return [
      // Central gnarled oak trunk base under deck (y=0..54) + 4 corner timber stilts
      { x0: L.trunkX - L.trunkR, x1: L.trunkX + L.trunkR, z0: L.trunkZ - L.trunkR, z1: L.trunkZ + L.trunkR, y0: 0, y1: L.deckY - 1 },
      { x0: -W / 2, x1: -W / 2 + 0.24 * C, z0: -D / 2, z1: -D / 2 + 0.24 * C, y0: 0, y1: L.deckY },
      { x0: W / 2 - 0.24 * C, x1: W / 2, z0: -D / 2, z1: -D / 2 + 0.24 * C, y0: 0, y1: L.deckY },
      { x0: -W / 2, x1: -W / 2 + 0.24 * C, z0: D / 2 - 0.24 * C, z1: D / 2, y0: 0, y1: L.deckY },
      { x0: W / 2 - 0.24 * C, x1: W / 2, z0: D / 2 - 0.24 * C, z1: D / 2, y0: 0, y1: L.deckY },
      // Elevated deck slab (split front south lip at stair throat so stairs never collide at y=50..54)
      { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2 - 9, y0: 50, y1: L.deckY },
      { x0: -W / 2, x1: L.stairGapX0, z0: D / 2 - 9, z1: D / 2, y0: 50, y1: L.deckY },
      { x0: L.stairGapX1, x1: W / 2, z0: D / 2 - 9, z1: D / 2, y0: 50, y1: L.deckY },
      // Cabin solid perimeter walls (full vertical height, open walk-in front doorway doorX0..doorX1)
      { x0: L.cabX0 - 2, x1: L.cabX1 + 2, z0: L.cabZ0 - 2.5, z1: L.cabZ0 + 2.5, y0: L.deckY, y1: L.wallTop },
      { x0: L.cabX0 - 2.5, x1: L.cabX0 + 2.5, z0: L.cabZ0, z1: L.cabZ1, y0: L.deckY, y1: L.wallTop },
      { x0: L.cabX1 - 2.5, x1: L.cabX1 + 2.5, z0: L.cabZ0, z1: L.cabZ1, y0: L.deckY, y1: L.wallTop },
      { x0: L.cabX0 - 2, x1: L.doorX0, z0: L.cabZ1 - 2.5, z1: L.cabZ1 + 2.5, y0: L.deckY, y1: L.wallTop },
      { x0: L.doorX1, x1: L.cabX1 + 2, z0: L.cabZ1 - 2.5, z1: L.cabZ1 + 2.5, y0: L.deckY, y1: L.wallTop },
      // Overhead doorway lintel + full cabin roof slab
      { x0: L.doorX0, x1: L.doorX1, z0: L.cabZ1 - 2.5, z1: L.cabZ1 + 2.5, y0: L.deckY + L.doorH, y1: L.wallTop },
      { x0: L.cabX0 - 6, x1: L.cabX1 + 6, z0: L.cabZ0 - 6, z1: L.cabZ1 + 6, y0: L.wallTop, y1: L.wallTop + 18 },
      // Outer bough trunks rising beside deck perimeter
      { x0: -W / 2 - 14, x1: -W / 2 + 2, z0: -D * 0.14 - 8, z1: -D * 0.14 + 8, y0: L.deckY, y1: H },
      { x0: W / 2 - 2, x1: W / 2 + 14, z0: -D * 0.34 - 8, z1: -D * 0.34 + 8, y0: L.deckY, y1: H },
      // Deck perimeter guardrails (open at stairGapX0..stairGapX1 on South edge)
      { x0: -W / 2, x1: L.stairGapX0, z0: D / 2 - 0.18 * C, z1: D / 2, y0: L.deckY, y1: L.deckY + 34 },
      { x0: L.stairGapX1, x1: W / 2, z0: D / 2 - 0.18 * C, z1: D / 2, y0: L.deckY, y1: L.deckY + 34 },
      { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: -D / 2 + 0.18 * C, y0: L.deckY, y1: L.deckY + 34 },
      { x0: W / 2 - 0.18 * C, x1: W / 2, z0: -D / 2, z1: D / 2, y0: L.deckY, y1: L.deckY + 34 },
      { x0: -W / 2, x1: -W / 2 + 0.18 * C, z0: -D / 2, z1: D / 2, y0: L.deckY, y1: L.deckY + 34 }
    ];
  }
  if (/^greenhouse/i.test(t)) {
    const doorHalfW = Math.max(0.6 * C, W * 0.16);
    const benchW = Math.max(0.8 * C, W * 0.26);
    const eaveY = Math.max(54, Math.round(H * 0.56));
    const benchH = Math.max(18, Math.round(H * 0.22));
    return [
      // Left exterior glass wall & brick knee-wall
      { x0: -W / 2, x1: -W / 2 + 0.25 * C, z0: -D / 2, z1: D / 2, y0: 0, y1: H },
      // Right exterior glass wall & brick knee-wall
      { x0: W / 2 - 0.25 * C, x1: W / 2, z0: -D / 2, z1: D / 2, y0: 0, y1: H },
      // Left staging potting workbench
      { x0: -W / 2, x1: -W / 2 + benchW, z0: -D / 2, z1: D / 2, y0: 0, y1: benchH },
      // Right staging potting workbench
      { x0: W / 2 - benchW, x1: W / 2, z0: -D / 2, z1: D / 2, y0: 0, y1: benchH },
      // Rear brick knee-wall & glass wall
      { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: -D / 2 + 0.25 * C, y0: 0, y1: H },
      // Front wall left side of walk-in entrance
      { x0: -W / 2, x1: -doorHalfW, z0: D / 2 - 0.25 * C, z1: D / 2, y0: 0, y1: H },
      // Front wall right side of walk-in entrance
      { x0: doorHalfW, x1: W / 2, z0: D / 2 - 0.25 * C, z1: D / 2, y0: 0, y1: H },
      // Overhead roof canopy (headroom clearance below eaves)
      { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2, y0: eaveY, y1: H }
    ];
  }
  if (/^sandbox$/i.test(t)) {
    return [
      { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: -D / 2 + 0.2 * C, y0: 0, y1: 14 },
      { x0: -W / 2, x1: W / 2, z0: D / 2 - 0.2 * C, z1: D / 2, y0: 0, y1: 14 },
      { x0: -W / 2, x1: -W / 2 + 0.2 * C, z0: -D / 2, z1: D / 2, y0: 0, y1: 14 },
      { x0: W / 2 - 0.2 * C, x1: W / 2, z0: -D / 2, z1: D / 2, y0: 0, y1: 14 }
    ];
  }
  if (/^goal$/i.test(t)) {
    return [
      { x0: -W / 2, x1: -W / 2 + 0.25 * C, z0: -D / 2, z1: D / 2, y0: 0, y1: H },
      { x0: W / 2 - 0.25 * C, x1: W / 2, z0: -D / 2, z1: D / 2, y0: 0, y1: H },
      { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: -D / 2 + 0.25 * C, y0: 0, y1: H },
      { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2, y0: 44, y1: H }
    ];
  }
  if (/^cornershelf$/i.test(t)) {
    return [
      { x0: -W / 2, x1: 0.15 * C, z0: -D / 2, z1: 0.15 * C, y0: 0, y1: H }
    ];
  }
  if (/^shoecab$/i.test(t)) {
    // Slim modern entryway shoe cabinet: depth is ~0.52 of cell (~26cm instead of 50cm), width inset slightly
    const halfD = 0.26 * C;
    return [
      { x0: -W / 2 + 0.06 * C, x1: W / 2 - 0.06 * C, z0: -halfD, z1: halfD, y0: 0, y1: H }
    ];
  }
  if (/^archway/i.test(t)) {
    const pw = /^archway1/i.test(t) ? 0.10 : (/^archway3/i.test(t) ? 0.08 : 0.10);
    const postW = pw * W;
    const halfD = Math.max(2, ((it && it._wallThickPx) || 8.4) / 2 + 0.45);
    return [
      // Left pilaster pillar
      { x0: -W / 2, x1: -W / 2 + postW, z0: -halfD, z1: halfD, y0: 0, y1: H },
      // Right pilaster pillar
      { x0: W / 2 - postW, x1: W / 2, z0: -halfD, z1: halfD, y0: 0, y1: H },
      // Overhead arch header beam
      { x0: -W / 2, x1: W / 2, z0: -halfD, z1: halfD, y0: 52, y1: H }
    ];
  }
  if (/^garagedoor/i.test(t)) {
    return [
      // Left jamb vertical track post
      { x0: -W / 2, x1: -W / 2 + 0.15 * C, z0: -D / 2, z1: D / 2, y0: 0, y1: H },
      // Right jamb vertical track post
      { x0: W / 2 - 0.15 * C, x1: W / 2, z0: -D / 2, z1: D / 2, y0: 0, y1: H },
      // Top header beam (lintel)
      { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2, y0: 54, y1: H }
    ];
  }
  if (/^car$|^suv$/i.test(t)) {
    return [
      { x0: -W / 2 + 0.08 * C, x1: W / 2 - 0.08 * C, z0: -D / 2 + 0.08 * C, z1: D / 2 - 0.08 * C, y0: 0, y1: H }
    ];
  }
  return [{ x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2, y0: 0, y1: H }];
};

HP.itemColliders = function (it, def, f, H) {
  const C = HP.CELL;
  const bw = it.w || def.w, bh = it.h || def.h;
  const rot = (it.rot || 0) % 4;
  let cx = (f.x + f.w / 2) * C, cz = (f.y + f.h / 2) * C;
  if (/^archway/i.test(it.type)) {
    if ((rot === 0 || rot === 2) && it._midZ !== undefined) cz = it._midZ;
    else if ((rot === 1 || rot === 3) && it._midX !== undefined) cx = it._midX;
  }
  const subs = HP.itemSubBoxes(it.type, bw, bh, H, it);
  const bY = (it && it._baseY !== undefined) ? it._baseY : 0;
  return subs.map(b => {
    let x0, x1, z0, z1;
    if (rot === 0) {
      x0 = cx + b.x0; x1 = cx + b.x1;
      z0 = cz + b.z0; z1 = cz + b.z1;
    } else if (rot === 1) {
      x0 = cx - b.z1; x1 = cx - b.z0;
      z0 = cz + b.x0; z1 = cz + b.x1;
    } else if (rot === 2) {
      x0 = cx - b.x1; x1 = cx - b.x0;
      z0 = cz - b.z1; z1 = cz - b.z0;
    } else {
      x0 = cx + b.z0; x1 = cx + b.z1;
      z0 = cz - b.x1; z1 = cz - b.x0;
    }
    return { x0, x1, z0, z1, y0: b.y0 + bY, y1: b.y1 + bY };
  });
};

HP.itemBlockedCells = function (it, def, f, H = 24) {
  const C = HP.CELL;
  const colliders = HP.itemColliders(it, def, f, H);
  const bY = (it && it._baseY !== undefined) ? it._baseY : 0;
  const groundColliders = colliders.filter(b => (b.y0 - bY) < 30);
  const blocked = [];
  for (let cy = f.y; cy < f.y + f.h; cy++) {
    for (let cx = f.x; cx < f.x + f.w; cx++) {
      const cellCx = (cx + 0.5) * C, cellCz = (cy + 0.5) * C;
      const isSolid = groundColliders.some(b =>
        cellCx >= b.x0 && cellCx <= b.x1 && cellCz >= b.z0 && cellCz <= b.z1
      );
      if (isSolid) blocked.push(cx + ',' + cy);
    }
  }
  return blocked;
};

HP.itemsClash = function (a, b) {
  const ad = HP.itemDef(a.type), bd = HP.itemDef(b.type);
  if (!ad || !bd) return true;
  const at = (a.type || '').toLowerCase(), bt = (b.type || '').toLowerCase();
  // Allow plants/decor to sit on flat surfaces (benches, tables, potting desks, counters)
  const aCanSit = HP.canSitOnSurface && HP.canSitOnSurface(a.type);
  const bCanSit = HP.canSitOnSurface && HP.canSitOnSurface(b.type);
  const aSurf = HP.isSurface(a);
  const bSurf = HP.isSurface(b);
  if ((aCanSit && bSurf) || (bCanSit && aSurf)) return false;
  // Range hood hangs overhead above stove — no floor clash
  if ((at === 'rangehood' && bt === 'stove') || (at === 'stove' && bt === 'rangehood')) return false;
  // Ceiling lights hang overhead above floor items (only clash with other ceiling lights)
  if ((ad.ceilingLight && !bd.ceilingLight) || (bd.ceilingLight && !ad.ceilingLight)) return false;
  // Allow garden/plant/flower/tree/potting items inside greenhouse
  if (at === 'greenhouse' || bt === 'greenhouse') {
    const other = at === 'greenhouse' ? b : a;
    const otherDef = at === 'greenhouse' ? bd : ad;
    const otherType = (other.type || '').toLowerCase();
    const otherCat = otherDef.cat || '';
    if (otherCat === 'Outdoor' || otherCat === 'Garden' || otherCat === 'Plants' || /plant|tree|flower|pot|veggie|tomato|bench|seed|growshelf|compost|watering|shrub|bush/i.test(otherType)) {
      return false;
    }
  }
  // Allow vehicles to cross garage door threshold
  if (/^garagedoor/i.test(at) || /^garagedoor/i.test(bt)) {
    const other = /^garagedoor/i.test(at) ? b : a;
    const otherType = (other.type || '').toLowerCase();
    if (/car|suv|vehicle|motorcycle|scooter|bike|mower/i.test(otherType)) {
      return false;
    }
  }
  // Allow cabin furniture, decor, toys, lamps on treehouse deck
  if (at === 'treehouse' || bt === 'treehouse') {
    const other = at === 'treehouse' ? b : a;
    const otherDef = at === 'treehouse' ? bd : ad;
    const otherType = (other.type || '').toLowerCase();
    const otherCat = otherDef.cat || '';
    if (otherCat !== 'Structure' && !/carport|pergola|shed|swingset/i.test(otherType)) {
      return false;
    }
  }
  const af = HP.footprint(a), bf = HP.footprint(b);
  const aCells = HP.itemBlockedCells(a, ad, af);
  const bCells = HP.itemBlockedCells(b, bd, bf);
  const bSet = new Set(bCells);
  return aCells.some(c => bSet.has(c));
};

/* furniture you can sit on / lie down in (walk-mode interact in 2D and 3D) */
const SEATS = new Set(['sofa2', 'sofa3', 'sofaL', 'sofaU', 'outsofa', 'modseat', 'loveseat2',
  'settee', 'reclinerSofa', 'curvedSofa', 'recliner', 'armchair', 'tubchair', 'clubchair',
  'accentchair', 'swivelchair', 'rockchair', 'rocker', 'chair', 'highchair', 'offchair',
  'gamingchair', 'kneelchair', 'bench', 'gardenbench', 'entrybench', 'showerbench',
  'bedbench', 'weightbench', 'barstool', 'footstool', 'ottoman', 'ottomanTuft', 'ottomanStor',
  'beanbag', 'beanbag2', 'toilet', 'bathtub', 'hottub', 'lounger', 'cinemaseats', 'swingset', 'car', 'car_ev', 'suv',
  'sectional5', 'tuxedo3', 'camel3', 'track4', 'velvet3', 'boucle3', 'armless3', 'recamier',
  'wingback', 'papasan', 'slipper', 'stepstool', 'modcorner', 'chester2', 'chester3',
  'english3', 'midcen3', 'track2', 'track3',
  'pumpkinchair', 'pumpkinottoman', 'lazychair', 'nordicloveseat', 'wavysofa', 'scallopchair']);
const LIES = new Set(['bedSingle', 'bedDouble', 'bedQueen', 'bedKing', 'bunkbed', 'daybed',
  'daybed2', 'futon', 'sleeper', 'hammock', 'crib', 'petbed', 'chaise', 'modchaise', 'canopy', 'treehouse']);
HP.seatKind = t => SEATS.has(t) ? 'sit' : LIES.has(t) ? 'lie' : null;

HP.itemSeatSpots = function (it, def) {
  const C = HP.CELL;
  const t = (it.type || '').toLowerCase();
  const bw = it.w || def.w, bh = it.h || def.h;
  const W = bw * C, D = bh * C;
  const rot = (it.rot || 0) % 4;
  const f = HP.footprint(it);
  const cx = (f.x + f.w / 2) * C, cz = (f.y + f.h / 2) * C;

  let modelSpots = [];
  if (/^sofau$|sectional.*5|^u.*sofa/i.test(t)) {
    modelSpots = [
      { x: -0.30 * W, z: -0.18 * D }, // rear left
      { x: 0,         z: -0.18 * D }, // rear center
      { x: 0.30 * W,  z: -0.18 * D }, // rear right
      { x: -0.30 * W, z: 0.18 * D },  // left chaise lounge
      { x: 0.30 * W,  z: 0.18 * D },  // right chaise lounge
    ];
  } else if (/^sofal$|^l.*sofa/i.test(t)) {
    modelSpots = [
      { x: -0.33 * W, z: -0.18 * D }, // left rear seat 1
      { x: -0.06 * W, z: -0.18 * D }, // left rear seat 2
      { x: 0.28 * W,  z: 0.07 * D },  // right chaise lounge
    ];
  } else if (/^treehouse$/i.test(t)) {
    const L = HP.treehouseLayout(bw, bh);
    modelSpots = [
      { x: (L.cabX0 + L.cabX1) * 0.5 - 0.14 * (L.cabX1 - L.cabX0), z: (L.cabZ0 + L.cabZ1) * 0.5 }
    ];
  } else if (/^car(_ev)?$|^suv$/i.test(t)) {
    modelSpots = [
      { x: -0.18 * W, z: -0.02 * D },
      { x:  0.18 * W, z: -0.02 * D },
    ];
  } else if (HP.seatKind && HP.seatKind(it.type) === 'lie') {
    if (bw >= bh) {
      modelSpots.push({ x: -W / 4, z: 0 }, { x: W / 4, z: 0 });
    } else {
      modelSpots.push({ x: 0, z: -D / 4 }, { x: 0, z: D / 4 });
    }
  } else if (bw >= bh) {
    for (let i = 0; i < bw; i++) {
      modelSpots.push({ x: -W / 2 + (i + 0.5) * (W / bw), z: 0 });
    }
  } else {
    for (let i = 0; i < bh; i++) {
      modelSpots.push({ x: 0, z: -D / 2 + (i + 0.5) * (D / bh) });
    }
  }

  return modelSpots.map(s => {
    let wx, wz;
    if (rot === 0) {
      wx = cx + s.x; wz = cz + s.z;
    } else if (rot === 1) {
      wx = cx - s.z; wz = cz + s.x;
    } else if (rot === 2) {
      wx = cx - s.x; wz = cz - s.z;
    } else {
      wx = cx + s.z; wz = cz - s.x;
    }
    return { x: wx, y: wz, z: wz };
  });
};

/* ================= STRUCTURE INTERIOR MANAGEMENT ================= */
HP.treehouseLayout = function (bw = 6, bh = 6) {
  const C = HP.CELL || 28;
  const W = bw * C, D = bh * C;
  const cabCols = Math.min(bw - 1, Math.max(2, Math.round(bw * 0.72)));
  const cabRows = Math.min(bh - 1, Math.max(2, Math.round(bh * 0.66)));
  const cabX0 = -W / 2 + 0.16 * C;
  const cabX1 = -W / 2 + cabCols * C - 0.12 * C;
  const cabZ0 = -D / 2 + 0.16 * C;
  const cabZ1 = -D / 2 + cabRows * C - 0.10 * C;
  const doorHalfW = Math.min((cabX1 - cabX0) * 0.28, Math.max(15, 0.12 * W));
  const doorCx = (cabX0 + cabX1) * 0.5;
  const stairHalfW = Math.min(0.11 * W, Math.max(9.5, (W / 2 - cabX1) * 0.34));
  const stairCx = Math.min(W / 2 - stairHalfW - 3.5, Math.max(cabX1 + (W / 2 - cabX1) * 0.55, 0.34 * W));
  return {
    W, D, C, bw, bh,
    deckY: 54.0,
    wallH: 74,
    wallTop: 128,
    doorH: 56,
    cabCols, cabRows,
    cabX0, cabX1, cabZ0, cabZ1,
    cabW: cabX1 - cabX0,
    cabD: cabZ1 - cabZ0,
    doorCx, doorHalfW,
    doorX0: doorCx - doorHalfW,
    doorX1: doorCx + doorHalfW,
    trunkX: -0.10 * W,
    trunkZ: -0.12 * D,
    trunkR: Math.max(12, Math.min(22, 0.11 * Math.min(W, D))),
    stairCx,
    stairHalfW,
    stairGapX0: stairCx - stairHalfW - 2.5,
    stairGapX1: Math.min(W / 2 - 2, stairCx + stairHalfW + 2.5),
    lx0: stairCx - stairHalfW,
    lx1: stairCx + stairHalfW,
    lz0: D * 0.45,
    lz1: D * 0.72
  };
};

HP.createDefaultInterior = function (it) {
  if (!it) return null;
  if (it.type === 'greenhouse') {
    const inLvl = {
      w: 10, h: 12,
      ox: 2, oy: 2, rw: 6, rh: 8,
      walls: {}, floors: {}, fences: {}, roomNames: {}, furniture: [],
      customized: true
    };
    const ox = inLvl.ox, oy = inLvl.oy, rw = inLvl.rw, rh = inLvl.rh;
    for (let x = ox; x < ox + rw; x++) inLvl.walls[HP.wallKey('h', x, oy)] = { f: 'window' };
    for (let x = ox; x < ox + rw; x++) {
      if (x === 4 || x === 5) inLvl.walls[HP.wallKey('h', x, oy + rh)] = { f: 'door' };
      else inLvl.walls[HP.wallKey('h', x, oy + rh)] = { f: 'window' };
    }
    for (let y = oy; y < oy + rh; y++) inLvl.walls[HP.wallKey('v', ox, y)] = { f: 'window' };
    for (let y = oy; y < oy + rh; y++) inLvl.walls[HP.wallKey('v', ox + rw, y)] = { f: 'window' };

    for (let y = oy; y < oy + rh; y++) {
      for (let x = ox; x < ox + rw; x++) {
        inLvl.roomNames[HP.cellKey(x, y)] = 'Glasshouse';
        if (x === 4 || x === 5) inLvl.floors[HP.cellKey(x, y)] = 'flagstone';
        else inLvl.floors[HP.cellKey(x, y)] = 'brick';
      }
    }

    let nextId = HP.nextId;
    // Staging benches flush against east (x=7) and west (x=2) glasshouse perimeter walls
    inLvl.furniture.push({ id: nextId++, type: 'ghbench', x: 2, y: 3, rot: 1, v: 0, oid: HP.oid });
    inLvl.furniture.push({ id: nextId++, type: 'ghbench', x: 2, y: 5, rot: 1, v: 0, oid: HP.oid });
    inLvl.furniture.push({ id: nextId++, type: 'ghbench', x: 2, y: 7, rot: 1, v: 0, oid: HP.oid });
    inLvl.furniture.push({ id: nextId++, type: 'ghbench', x: 7, y: 3, rot: 1, v: 0, oid: HP.oid });
    inLvl.furniture.push({ id: nextId++, type: 'ghbench', x: 7, y: 5, rot: 1, v: 0, oid: HP.oid });
    inLvl.furniture.push({ id: nextId++, type: 'ghbench', x: 7, y: 7, rot: 1, v: 0, oid: HP.oid });
    // Master potting workstation at rear center (x=4, y=2)
    inLvl.furniture.push({ id: nextId++, type: 'potting', x: 4, y: 2, rot: 0, v: 0, oid: HP.oid });
    // Potted plants, herbs, tomato vine, orchid, and warm candle lanterns placed DIRECTLY ON TOP of the benches!
    inLvl.furniture.push({ id: nextId++, type: 'lampcandle', x: 7, y: 3, rot: 0, v: 0, oid: HP.oid });
    inLvl.furniture.push({ id: nextId++, type: 'tomato', x: 7, y: 4, rot: 0, v: 0, oid: HP.oid });
    inLvl.furniture.push({ id: nextId++, type: 'seedlings', x: 7, y: 5, rot: 0, v: 0, oid: HP.oid });
    inLvl.furniture.push({ id: nextId++, type: 'plantSm', x: 7, y: 6, rot: 0, v: 0, oid: HP.oid });
    inLvl.furniture.push({ id: nextId++, type: 'flowerbox', x: 7, y: 7, rot: 1, v: 0, oid: HP.oid });
    inLvl.furniture.push({ id: nextId++, type: 'plorchid', x: 2, y: 3, rot: 0, v: 0, oid: HP.oid });
    inLvl.furniture.push({ id: nextId++, type: 'plantSm', x: 2, y: 4, rot: 0, v: 0, oid: HP.oid });
    inLvl.furniture.push({ id: nextId++, type: 'plcactus', x: 2, y: 5, rot: 0, v: 0, oid: HP.oid });
    inLvl.furniture.push({ id: nextId++, type: 'topsucculent', x: 2, y: 6, rot: 0, v: 0, oid: HP.oid });
    inLvl.furniture.push({ id: nextId++, type: 'gnome', x: 2, y: 7, rot: 0, v: 0, oid: HP.oid });

    HP.nextId = Math.max(HP.nextId, nextId);
    return inLvl;
  } else if (it.type === 'treehouse') {
    const def = HP.itemDef('treehouse');
    const bw = it.w || (def ? def.w : 6);
    const bh = it.h || (def ? def.h : 6);
    const L = HP.treehouseLayout(bw, bh);
    const inLvl = {
      w: bw + 2, h: bh + 2,
      ox: 1, oy: 1, rw: bw, rh: bh,
      cabCols: L.cabCols, cabRows: L.cabRows,
      walls: {}, floors: {}, fences: {}, roomNames: {}, furniture: [],
      customized: true
    };
    const ox = inLvl.ox, oy = inLvl.oy, cc = L.cabCols, cr = L.cabRows;
    const doorCol = ox + Math.floor(cc / 2);

    // Architectural cabin perimeter (glass/windowed walls + open front entry door)
    for (let x = ox; x < ox + cc; x++) inLvl.walls[HP.wallKey('h', x, oy)] = { f: 'window', style: 'wood' };
    for (let x = ox; x < ox + cc; x++) {
      inLvl.walls[HP.wallKey('h', x, oy + cr)] = (x === doorCol) ? { f: 'door', style: 'wood' } : { f: 'window', style: 'wood' };
    }
    for (let y = oy; y < oy + cr; y++) inLvl.walls[HP.wallKey('v', ox, y)] = { f: 'window', style: 'wood' };
    for (let y = oy; y < oy + cr; y++) inLvl.walls[HP.wallKey('v', ox + cc, y)] = { f: 'window', style: 'wood' };

    // Cabin oak floor + outdoor cedar veranda deck floor
    for (let y = oy; y < oy + bh; y++) {
      for (let x = ox; x < ox + bw; x++) {
        const inCabin = x < ox + cc && y < oy + cr;
        inLvl.roomNames[HP.cellKey(x, y)] = inCabin ? 'Treehouse Room' : 'Observation Deck';
        inLvl.floors[HP.cellKey(x, y)] = inCabin ? 'wood' : 'deck';
      }
    }

    // Perimeter deck guardrails (leaving open stair landing at front-right)
    const stairCol = ox + bw - 1;
    for (let x = ox; x < ox + bw; x++) {
      inLvl.fences[HP.wallKey('h', x, oy)] = { s: 'wood' };
      if (x < stairCol) inLvl.fences[HP.wallKey('h', x, oy + bh)] = { s: 'wood' };
    }
    for (let y = oy; y < oy + bh; y++) {
      inLvl.fences[HP.wallKey('v', ox, y)] = { s: 'wood' };
      inLvl.fences[HP.wallKey('v', ox + bw, y)] = { s: 'wood' };
    }

    // Sensible, collision-free starter layout scaled cleanly to cabin size
    let nextId = HP.nextId;
    if (cc >= 3 && cr >= 2) {
      const seatType = cc >= 5 ? 'sofa2' : 'armchair';
      inLvl.furniture.push({ id: nextId++, type: seatType, x: ox, y: oy, rot: 0, v: 0, oid: HP.oid });
      inLvl.furniture.push({ id: nextId++, type: 'floorlamp', x: ox + cc - 1, y: oy, rot: 0, v: 0, oid: HP.oid });
      if (cr >= 3 && cc >= 4) {
        inLvl.furniture.push({ id: nextId++, type: 'coffeeR', x: ox + 1, y: oy + 2, rot: 0, v: 0, oid: HP.oid });
      }
    }
    if (bh > cr && bw >= 2) {
      inLvl.furniture.push({ id: nextId++, type: 'plantBig', x: ox, y: oy + bh - 1, rot: 0, v: 0, oid: HP.oid });
    }

    HP.nextId = Math.max(HP.nextId, nextId);
    return inLvl;
  }
  return null;
};

HP.interiorToWorld = function (it, sub) {
  if (!it || !sub) return null;
  const inLvl = it.interior;
  if (!inLvl) return null;
  const subDef = HP.itemDef(sub.type);
  if (!subDef) return null;

  const ox = inLvl.ox !== undefined ? inLvl.ox : 2;
  const oy = inLvl.oy !== undefined ? inLvl.oy : 2;
  const rw = inLvl.rw || (inLvl.w - ox * 2);
  const rh = inLvl.rh || (inLvl.h - oy * 2);

  const subF = HP.footprint(sub);
  const subCX = subF.x + subF.w / 2;
  const subCY = subF.y + subF.h / 2;

  const roomCX = ox + rw / 2;
  const roomCY = oy + rh / 2;
  const rx = subCX - roomCX;
  const ry = subCY - roomCY;

  const parentF = HP.footprint(it);
  const parentCX = parentF.x + parentF.w / 2;
  const parentCY = parentF.y + parentF.h / 2;

  const R = ((it.rot || 0) % 4 + 4) % 4;
  let dx, dz;
  if (R === 0) {
    dx = rx; dz = ry;
  } else if (R === 1) {
    dx = -ry; dz = rx;
  } else if (R === 2) {
    dx = -rx; dz = -ry;
  } else {
    dx = ry; dz = -rx;
  }

  const worldRot = ((sub.rot || 0) + R) % 4;
  const bw = sub.w || subDef.w;
  const bh = sub.h || subDef.h;
  const worldW = (worldRot % 2 === 0) ? bw : bh;
  const worldH = (worldRot % 2 === 0) ? bh : bw;

  const worldCX = parentCX + dx;
  const worldCY = parentCY + dz;
  const worldX = worldCX - worldW / 2;
  const worldY = worldCY - worldH / 2;

  let baseY = 0;
  if (it.type === 'treehouse') {
    baseY = 54.0;
  }

  return {
    id: sub.id || HP.nextId++,
    type: sub.type,
    x: worldX,
    y: worldY,
    rot: worldRot,
    v: sub.v || 0,
    w: sub.w || subDef.w,
    h: sub.h || subDef.h,
    colors: sub.colors,
    _baseY: baseY,
    _interiorOf: it
  };
};

HP.interiorCellToWorld = function (it, ix, iy) {
  if (!it || !it.interior) return null;
  const inLvl = it.interior;
  const ox = inLvl.ox !== undefined ? inLvl.ox : 2;
  const oy = inLvl.oy !== undefined ? inLvl.oy : 2;
  const rw = inLvl.rw || (inLvl.w - ox * 2);
  const rh = inLvl.rh || (inLvl.h - oy * 2);

  const roomCX = ox + rw / 2;
  const roomCY = oy + rh / 2;
  const rx = (ix + 0.5) - roomCX;
  const ry = (iy + 0.5) - roomCY;

  const parentF = HP.footprint(it);
  const parentCX = parentF.x + parentF.w / 2;
  const parentCY = parentF.y + parentF.h / 2;

  const R = ((it.rot || 0) % 4 + 4) % 4;
  let dx, dz;
  if (R === 0) {
    dx = rx; dz = ry;
  } else if (R === 1) {
    dx = -ry; dz = rx;
  } else if (R === 2) {
    dx = -rx; dz = -ry;
  } else {
    dx = ry; dz = -rx;
  }

  const worldCX = parentCX + dx;
  const worldCY = parentCY + dz;
  return {
    x: Math.floor(worldCX - 0.5),
    y: Math.floor(worldCY - 0.5),
    fx: worldCX - 0.5,
    fy: worldCY - 0.5
  };
};

HP.enterInterior = function (it) {
  if (!it || (it.type !== 'greenhouse' && it.type !== 'treehouse')) return;
  if (HP.editingInterior) HP.exitInterior();

  HP.interiorContext = {
    level: HP.state ? HP.state.level : 0,
    camera: { x: HP.camera.x, y: HP.camera.y, zoom: HP.camera.zoom },
    tool: HP.tool,
    GRID_W: HP.GRID_W,
    GRID_H: HP.GRID_H,
    item: it
  };

  if (!it.interior) {
    it.interior = HP.createDefaultInterior(it);
  } else if (it.type === 'treehouse') {
    const def = HP.itemDef('treehouse');
    const bw = it.w || (def ? def.w : 6), bh = it.h || (def ? def.h : 6);
    if (it.interior.rw !== bw || it.interior.rh !== bh || it.interior.ox !== 1) {
      const kept = (it.interior.furniture || []).filter(s => s.x >= 1 && s.y >= 1 && s.x < 1 + bw && s.y < 1 + bh);
      it.interior = HP.createDefaultInterior(it);
      if (kept.length) it.interior.furniture = kept;
    }
  }

  HP.editingInterior = { item: it, interior: it.interior };
  HP.GRID_W = it.interior.w;
  HP.GRID_H = it.interior.h;

  HP.camera.x = (HP.GRID_W * HP.CELL) / 2;
  HP.camera.y = (HP.GRID_H * HP.CELL) / 2;
  const r = HP.canvas ? HP.canvas.getBoundingClientRect() : { width: 800, height: 600 };
  const cw = (r.width > 300 ? r.width : 1000) - 160;
  const ch = (r.height > 300 ? r.height : 700) - 160;
  const fitZ = Math.min(cw / (HP.GRID_W * HP.CELL), ch / (HP.GRID_H * HP.CELL));
  HP.camera.zoom = Math.max(1.2, Math.min(HP.MAX_ZOOM, fitZ || 1.8));

  HP.selected = null;
  HP.selectedSet = [];
  HP.pending = null;
  HP.ghost = null;

  HP.invalidateRegions();
  if (HP.invalidateFloors) HP.invalidateFloors();
  if (HP.resetLayers) HP.resetLayers();
  if (HP.markDirty) HP.markDirty();
  if (HP.updateZoomUI) HP.updateZoomUI();
  if (HP.showInteriorUI) HP.showInteriorUI(it);
  if (HP.refreshContext) HP.refreshContext();
  if (HP.status) HP.status(`Entered ${it.type === 'greenhouse' ? 'Glasshouse' : 'Cabin'} interior — customize freely!`);
};

HP.exitInterior = function () {
  if (!HP.editingInterior) return;
  const ctx = HP.interiorContext;
  const it = HP.editingInterior.item;

  if (it && it.interior) {
    it.interior.customized = true;
  }

  if (ctx) {
    HP.GRID_W = ctx.GRID_W;
    HP.GRID_H = ctx.GRID_H;
    HP.camera.x = ctx.camera.x;
    HP.camera.y = ctx.camera.y;
    HP.camera.zoom = ctx.camera.zoom;
    HP.tool = ctx.tool || 'select';
  } else {
    HP.GRID_W = (HP.state && HP.state.w) || 64;
    HP.GRID_H = (HP.state && HP.state.h) || 44;
  }

  HP.editingInterior = null;
  HP.interiorContext = null;
  HP.selected = it || null;
  HP.selectedSet = [];
  HP.pending = null;
  HP.ghost = null;

  HP.invalidateRegions();
  if (HP.invalidateFloors) HP.invalidateFloors();
  if (HP.resetLayers) HP.resetLayers();
  if (HP.markDirty) HP.markDirty();
  if (HP.updateZoomUI) HP.updateZoomUI();
  if (HP.saveState) HP.saveState();
  if (HP.hideInteriorUI) HP.hideInteriorUI();
  if (HP.refreshContext) HP.refreshContext();
  if (HP.status) HP.status('Returned to yard');
};
