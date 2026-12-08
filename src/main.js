/* main.js — render engine (static layer + dynamic overlays) and boot. */
(function () {

const MARGIN = 2;                       // cells of margin baked into static layer
let staticLayer = null, staticDirty = true;
let dynLayer = null, dynDirty = true, dynScale = 1, lastDynLevel = -1;
let dpr = 1;
const _inv = HP.invalidateRegions;
HP._onSceneDirty = function () { dynDirty = true; HP._sceneRev = (HP._sceneRev || 0) + 1; };
HP.invalidateRegions = function () { staticDirty = true; belowDirty = true; HP._onSceneDirty(); _inv(); };

let groundLayer = null, groundDirty = true;
let belowLayer = null, belowDirty = true, lastBelowLevel = -1;
let floorLayer = null, floorDirty = true, lastFloorLevel = -1, lastRegionHash = '';
HP.resetLayers = function () {
  staticLayer = null; dynLayer = null; belowLayer = null; groundLayer = null; floorLayer = null;
  groundDirty = true; belowDirty = true; staticDirty = true; dynDirty = true; floorDirty = true;
  lastBelowLevel = -1; lastDynLevel = -1; lastFloorLevel = -1; lastRegionHash = '';
  HP._sceneRev = (HP._sceneRev || 0) + 1;
  _inv();
};
HP.invalidateFloors = function () {
  floorDirty = true; staticDirty = true; dynDirty = true; _inv();
};

function rebuildDyn() {
  const C = HP.CELL, W = HP.GRID_W, H = HP.GRID_H;
  const touchUI = (HP.graphics3d && HP.graphics3d.touch) || (typeof matchMedia === 'function' && matchMedia('(pointer:coarse)').matches);
  dynScale = (W * H > 5000) ? 0.5 : Math.min(touchUI ? 1.5 : 2, Math.max(touchUI ? 1.25 : 1.5, dpr || 1));
  const w = Math.ceil((W + MARGIN * 2) * C * dynScale),
        h = Math.ceil((H + MARGIN * 2) * C * dynScale);
  if (!dynLayer) dynLayer = document.createElement('canvas');
  if (dynLayer.width !== w || dynLayer.height !== h) {
    dynLayer.width = w; dynLayer.height = h;
  }
  const g = dynLayer.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, h);
  g.save();
  g.scale(dynScale, dynScale);
  g.translate(MARGIN * C, MARGIN * C);
  drawDoors(g);
  drawWindows(g);
  drawLights(g);
  drawItems(g);
  g.restore();
  dynDirty = false;
  lastDynLevel = HP.state ? HP.state.level : 0;
}

/* ================= STATIC LAYER ================= */
let staticScale = 1;                                 // bake res factor — big plots bake at 0.5
function rebuildStatic() {
  const C = HP.CELL, W = HP.GRID_W, H = HP.GRID_H;
  staticScale = (W * H > 5000) ? 0.5 : 1;            // XL lots: cap baked memory (~19MB not ~75)
  const w = Math.ceil((W + MARGIN * 2) * C * staticScale),
        h = Math.ceil((H + MARGIN * 2) * C * staticScale);
  if (!staticLayer) staticLayer = document.createElement('canvas');
  if (staticLayer.width !== w || staticLayer.height !== h) {
    staticLayer.width = w; staticLayer.height = h;
  }
  const g = staticLayer.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, h);
  g.save();
  g.scale(staticScale, staticScale);
  g.translate(MARGIN * C, MARGIN * C);
  drawGround(g);
  drawBelowWorld(g);
  drawFloors(g);
  if (HP.showGrid) drawGridLines(g);
  drawLabels(g);
  drawWalls(g);
  drawFences(g);
  g.restore();
  staticDirty = false;
}
HP.rebuildStatic = rebuildStatic;
HP.drawGround = drawGround;
HP.drawBelowWorld = drawBelowWorld;
HP.drawFloors = drawFloors;
HP.drawLabels = drawLabels;
HP.drawWalls = drawWalls;
HP.drawFences = drawFences;

function drawGround(g) {
  const C = HP.CELL, W = HP.GRID_W, H = HP.GRID_H;
  const gw = Math.ceil((W + MARGIN * 2) * C), gh = Math.ceil((H + MARGIN * 2) * C);
  if (!groundLayer) groundLayer = document.createElement('canvas');
  if (groundDirty || groundLayer.width !== gw || groundLayer.height !== gh) {
    groundLayer.width = gw; groundLayer.height = gh;
    const gg = groundLayer.getContext('2d');
    gg.translate(MARGIN * C, MARGIN * C);
    gg.save();
    gg.shadowColor = 'rgba(0,0,0,.35)'; gg.shadowBlur = 22; gg.shadowOffsetY = 8;
    gg.fillStyle = HP.state.bg || '#aebfa0';
    gg.fillRect(-MARGIN * C * 0.4, -MARGIN * C * 0.4,
      W * C + MARGIN * C * 0.8, H * C + MARGIN * C * 0.8);
    gg.restore();
    gg.fillStyle = 'rgba(255,255,255,.045)';
    for (let y = 0; y < H * C; y += C * 8)
      gg.fillRect(-MARGIN * C * 0.4, y, W * C + MARGIN * C * 0.8, C * 4);
    const gh1 = (n, s) => {
      let k = Math.imul(n ^ s, 0x27d4eb2d);
      k = Math.imul(k ^ (k >>> 15), 0x85ebca6b);
      return ((k ^ (k >>> 13)) >>> 0) / 4294967296;
    };
    gg.fillStyle = 'rgba(0,0,0,.05)';
    for (let i = 0; i < 900; i++) {
      const x = gh1(i + 1, 17) * W * C;
      const y = gh1(i + 1, 91) * H * C;
      gg.fillRect(x, y, 3, 3);
    }
    gg.fillStyle = 'rgba(255,255,255,.06)';
    for (let i = 0; i < 700; i++) {
      const x = gh1(i + 1, 313) * W * C;
      const y = gh1(i + 1, 757) * H * C;
      gg.fillRect(x, y, 2, 4);
    }
    groundDirty = false;
  }
  g.drawImage(groundLayer, -MARGIN * C, -MARGIN * C);
}

/* the world below: a real dimmed render of the level underneath — upstairs
   sits on top of the yard instead of a green void. Reuses the normal draw
   functions under a temporary level swap (region cache saved/restored). */
function drawBelowWorld(g) {
  if (HP.state.level <= 0 || HP.showUnderlay === false) return;
  const C = HP.CELL, s = staticScale,
        w = Math.ceil((HP.GRID_W + MARGIN * 2) * C * s),
        h = Math.ceil((HP.GRID_H + MARGIN * 2) * C * s);
  if (!belowLayer) belowLayer = document.createElement('canvas');
  if (belowLayer.width !== w || belowLayer.height !== h) {
    belowLayer.width = w; belowLayer.height = h;
    belowDirty = true;
  }
  if (belowDirty || lastBelowLevel !== HP.state.level - 1) {
    const bg = belowLayer.getContext('2d');
    bg.setTransform(1, 0, 0, 1, 0, 0);
    bg.clearRect(0, 0, w, h);
    bg.save();
    bg.scale(s, s);
    bg.translate(MARGIN * C, MARGIN * C);
    const saveLvl = HP.state.level, saveReg = HP.regions;
    HP.state.level = saveLvl - 1; HP.regions = null;
    drawGround(bg);
    drawFloors(bg);
    drawLabels(bg);
    drawWalls(bg);
    drawFences(bg);
    for (const it of HP.cur().furniture) HP.drawItem(bg, it);
    HP.state.level = saveLvl; HP.regions = saveReg;
    bg.restore();
    belowDirty = false;
    lastBelowLevel = HP.state.level - 1;
  }
  g.globalAlpha = 0.6;                      // world below, clearly faded
  g.drawImage(belowLayer, -MARGIN * C, -MARGIN * C, belowLayer.width / s, belowLayer.height / s);
  g.globalAlpha = 1;
}

const MATS = {
  wood:     { c: '#c9a877' },
  walnut:   { c: '#7d5c3f' },
  tile:     { c: '#dfe5e8' },
  carpet:   { c: '#b3a590' },
  marble:   { c: '#eceae6' },
  concrete: { c: '#b9bcb9' },
  parquet:  { c: '#c19a6b' },
  checker:  { c: '#e8e8e4' },
  terracotta:{ c: '#c47a4d' },
  slate:    { c: '#8a93a0' },
  mosaic:   { c: '#a8ccd8' },
  brick:    { c: '#8c382a' },
  hextile:  { c: '#e4e7e9' },
  pebble:   { c: '#b8b2a4' },
  travertine:{ c: '#d8cbb2' },
  granite:  { c: '#5c6068' },
  cork:     { c: '#cfa878' },
  deck:     { c: '#9a7f5e' },
  grass:    { c: '#7da464' },
  gravel:   { c: '#a8a49c' },
  foam:     { c: '#e8a0a8' },
  gym:      { c: '#3c4048' },
  vinyl:    { c: '#c8c2b4' },
  tatami:   { c: '#cdc494' },
  bamboo:   { c: '#d8c088' },
  laminate: { c: '#b0a494' },
  whitewash:{ c: '#e2ddd2' },
  herring:  { c: '#b98a58' },
  lino:     { c: '#b8c8b0' },
  sand:     { c: '#e0cf9e' },
  dirt:     { c: '#7a5f45' },
  mulch:    { c: '#54402c' },
  flagstone:{ c: '#b0a898' },
  onyx:     { c: '#23262c' },
  terrazzo: { c: '#e4ddd0' },
};

/* === real photo textures (CC0 — ambientCG), seamless tiles ===
   s = world px per texture repeat (1 cell = 28px = 0.5 m).
   Patterns anchor at world origin → continuous across cells/rooms.
   Procedural painters stay as fallback until the image has loaded. */
const TEX = Object.assign({}, HP.FLOOR_SCALES || {
  wood: 112, walnut: 112, tile: 84, carpet: 112, marble: 168, concrete: 112,
  parquet: 84, checker: 96, checker2: 48, checker3: 448, checker4: 168,
  terracotta: 56, slate: 112, mosaic: 42, brick: 112,
  hextile: 112, pebble: 84, travertine: 84, granite: 112, cork: 56,
  deck: 112, gravel: 140, gym: 56, foam: 56, vinyl: 84, tatami: 112,
  bamboo: 56, laminate: 112, whitewash: 112, herring: 112, lino: 84,
  sand: 140, dirt: 140, mulch: 84, flagstone: 160, onyx: 112, terrazzo: 84,
  grass: 150, grassE: 150,
});
const _texImg = {}, _texPat = {}, _prevCvs = [];
HP._texImg = _texImg;                                // debug/inspection
// every colourway variant gets its own photo file: textures/<variantId>.jpg
if (HP.FLOOR_MATS) for (const m of HP.FLOOR_MATS) {
  if (m.fam && !TEX[m.id]) TEX[m.id] = TEX[m.fam] || 96;
  if (HP.FLOOR_SCALES && m.fam && !HP.FLOOR_SCALES[m.id]) HP.FLOOR_SCALES[m.id] = HP.FLOOR_SCALES[m.fam] || 96;
}

const TEX_MAX = 256;                                 // working size — tiles draw at ~96px anyway
const TEX_KEEP = 200, _texLRU = [];                  // hold all 140 floor materials without evicting room floors

function _texTouch(mat) {
  const i = _texLRU.indexOf(mat);
  if (i >= 0) _texLRU.splice(i, 1);
  _texLRU.push(mat);
  while (_texLRU.length > TEX_KEEP) {
    const old = _texLRU.shift();
    delete _texImg[old]; delete _texPat[old];       // evict — reloads lazily on next use
  }
}

function isMatUsedInView(mat) {
  const hasMat = lvl => {
    if (!lvl || !lvl.floors) return false;
    for (const k in lvl.floors) if (lvl.floors[k] === mat) return true;
    return false;
  };
  if (hasMat(HP.cur && HP.cur())) return true;
  if (HP.state && HP.state.level > 0 && HP.showUnderlay !== false && HP.state.levels) {
    return hasMat(HP.state.levels[HP.state.level - 1]);
  }
  return false;
}

function loadTex(mat) {                              // lazy: load on first use
  const st = _texImg[mat];
  if (st !== undefined) { if (st) _texTouch(mat); return st; }
  _texImg[mat] = false;
  if (typeof Image === 'undefined') return false;
  const im = new Image();
  im.onload = () => {
    let src = im;
    if (im.width > TEX_MAX) {                        // downscale — drops ~75% of decode memory
      const c = document.createElement('canvas');
      c.width = TEX_MAX; c.height = Math.max(1, Math.round(im.height * TEX_MAX / im.width));
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      src = c;
    }
    _texImg[mat] = src; _texPat[mat] = null; _texTouch(mat);
    if (isMatUsedInView(mat)) HP.invalidateFloors(); // only rebuild canvas if this floor is in view
    for (const p of _prevCvs) if (p.mat === mat) paintPreview(p);   // live swatch update
  };
  im.onerror = () => { _texImg[mat] = false; };
  im.src = 'textures/' + mat + '.jpg';
  return false;
}
function floorTexture(g, mat) {
  if (!TEX[mat]) return null;
  const im = loadTex(mat);
  if (!im) return null;
  let p = _texPat[mat];
  if (!p) {
    p = g.createPattern(im, 'repeat');
    p.setTransform(new DOMMatrix().scale(TEX[mat] / im.width));
    _texPat[mat] = p;
  }
  return p;
}

const FMI = {};
if (HP.FLOOR_MATS) HP.FLOOR_MATS.forEach(m => FMI[m.id] = m);

function paintFloorCell(g, mat, px, py) {
  const C = HP.CELL;
  const fm = FMI[mat] || {};
  const bid = fm.fam || mat;                      // variants paint their family base
  let tex = floorTexture(g, mat);                 // variant's own photo
  const ownTex = !!tex;
  if (!tex && fm.fam) tex = floorTexture(g, bid); // family photo fallback
  if (tex) { g.fillStyle = tex; g.fillRect(px, py, C + 0.6, C + 0.6); }
  else {
    g.fillStyle = fm.col || (MATS[bid] && MATS[bid].c) || '#e8e2d6';
    g.fillRect(px, py, C + 0.6, C + 0.6);
  }
  if (fm.t && !ownTex) { g.fillStyle = fm.t; g.fillRect(px, py, C + 0.6, C + 0.6); }   // colourway wash (fallback only)
}
HP.paintFloorCell = paintFloorCell;

function drawFloors(g) {
  const C = HP.CELL, W = HP.GRID_W, H = HP.GRID_H;
  const fw = Math.ceil((W + MARGIN * 2) * C), fh = Math.ceil((H + MARGIN * 2) * C);
  if (!floorLayer) floorLayer = document.createElement('canvas');
  if (floorLayer.width !== fw || floorLayer.height !== fh) {
    floorLayer.width = fw; floorLayer.height = fh;
    floorDirty = true;
  }
  if (lastFloorLevel !== HP.state.level) {
    floorDirty = true;
    lastFloorLevel = HP.state.level;
  }
  const { regions, regionOf } = HP.computeRegions();
  let rHash = '';
  for (let i = 0; i < regions.length; i++) rHash += regions[i].id + ':' + regions[i].cells.length + ';';
  if (rHash !== lastRegionHash) {
    floorDirty = true;
    lastRegionHash = rHash;
  }

  if (floorDirty) {
    const fg = floorLayer.getContext('2d');
    fg.setTransform(1, 0, 0, 1, 0, 0);
    fg.clearRect(0, 0, fw, fh);
    fg.save();
    fg.translate(MARGIN * C, MARGIN * C);
    const mats = HP.cur().floors;
    for (const r of regions) {
      fg.save();
      fg.beginPath();                                     // clip to the room's shape so
      for (const [x, y] of r.cells) fg.rect(x * C, y * C, C, C);  // oversized stones/boards
      fg.clip();                                          // can't bleed past the walls
      for (const [x, y] of r.cells)
        paintFloorCell(fg, mats[x + ',' + y] || 'default', x * C, y * C);
      fg.restore();
    }
    // path cells: floor paint outside any enclosed room (walkways, garden paths)
    for (const k in mats) {
      const s = k.split(','), x = +s[0], y = +s[1];
      if (!HP.cellIn(x, y) || regionOf[y * HP.GRID_W + x] >= 0) continue;
      paintFloorCell(fg, mats[k], x * C, y * C);
    }
    fg.restore();
    floorDirty = false;
  }

  g.drawImage(floorLayer, -MARGIN * C, -MARGIN * C);
}

/* small live texture preview for the material swatches */
function paintPreview(p) {
  const g = p.c.getContext('2d');
  const C = HP.CELL, s = p.w / (C * 2.4);
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, p.w, p.h);
  g.scale(s, s);
  for (let y = 0; y * C < p.h / s; y++)
    for (let x = 0; x * C < p.w / s; x++)
      paintFloorCell(g, p.mat, x * C, y * C);
}
HP.floorPreview = function (mat, w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const p = { mat, c, w, h };
  _prevCvs.push(p);
  if (_prevCvs.length > 400) _prevCvs.splice(0, 200);   // cap stale swatches
  paintPreview(p);
  return c;
};
HP.repaintFloorPreviews = function () {
  for (const p of _prevCvs) paintPreview(p);
};

function drawGridLines(g) {
  const C = HP.CELL;
  g.strokeStyle = 'rgba(60,70,60,.13)'; g.lineWidth = 1;
  g.beginPath();
  for (let x = 0; x <= HP.GRID_W; x++) { g.moveTo(x * C, 0); g.lineTo(x * C, HP.GRID_H * C); }
  for (let y = 0; y <= HP.GRID_H; y++) { g.moveTo(0, y * C); g.lineTo(HP.GRID_W * C, y * C); }
  g.stroke();
}

function drawLabels(g) {
  const { regions } = HP.computeRegions();
  const C = HP.CELL;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const placed = [];
  for (const r of [...regions].sort((a, b) => b.m2 - a.m2)) {
    if (r.m2 < 3) continue;
    const ax = r.lx ?? r.cx, ay = r.ly ?? r.cy;
    // shift label down until it no longer overlaps an already-placed one
    let ly = ay, tries = 0;
    while (tries++ < 8 &&
           placed.some(p => Math.abs(p.x - ax) < C * 3 && Math.abs(p.y - ly) < C * 0.9))
      ly += C * 0.9;
    placed.push({ x: ax, y: ly });
    const label = r.name || 'ROOM';
    g.fillStyle = 'rgba(60,55,45,.85)';
    g.font = '600 ' + Math.round(C * 0.42) + 'px "Segoe UI", sans-serif';
    g.fillText(label, ax, ly - C * 0.24);
    g.fillStyle = 'rgba(60,55,45,.6)';
    g.font = '500 ' + Math.round(C * 0.34) + 'px "Segoe UI", sans-serif';
    g.fillText(r.m2.toFixed(1) + ' m²', ax, ly + C * 0.3);
  }
}

/* ================= WALLS ================= */
function wallThick(seg, regionOf) {                    // exterior → thicker
  if (!regionOf) regionOf = HP.computeRegions().regionOf;
  const out = (x, y) => !HP.cellIn(x, y) || regionOf[y * HP.GRID_W + x] < 0;
  if (seg.d === 'h') return (out(seg.x, seg.y - 1) || out(seg.x, seg.y)) ? 0.44 : 0.3;
  return (out(seg.x - 1, seg.y) || out(seg.x, seg.y)) ? 0.44 : 0.3;
}

const WALL_STYLE_DEF_COLS = {
  brick: '#8c382a', brick_white: '#f4f1ea', stone: '#8a857b', wood: '#be9866',
  tile: '#e6e2da', concrete: '#9aa1a8', marble: '#f4f7fb', shiplap: '#f5f5f2',
  glass: '#d8eef6', plaster: '#f5f3ec'
};

function drawWallPattern(g, s, rx, ry, rw, rh, style) {
  if (style === 'brick' || style === 'brick_white') {
    const isH = s.d === 'h';
    const isWhite = style === 'brick_white';
    const bLen = 12; // brick length in 2D px
    const bPal = isWhite
      ? ['#f4f1ea', '#ece6dd', '#f8f5ee', '#ede8df', '#f0eae0']
      : ['#883424', '#943b2b', '#7a2d1f', '#a04533', '#5a2116'];
    const mortCol = isWhite ? '#d8d3c8' : '#c7beaf';
    if (isH) {
      for (let bx = rx; bx < rx + rw; bx += bLen) {
        const bw = Math.min(bLen - 1.2, rx + rw - bx);
        const idx = Math.floor(bx / bLen) % bPal.length;
        g.fillStyle = bPal[(idx + bPal.length) % bPal.length];
        g.fillRect(bx, ry, bw, rh);
        g.fillStyle = mortCol;
        g.fillRect(bx + bw, ry, 1.2, rh);
      }
    } else {
      for (let by = ry; by < ry + rh; by += bLen) {
        const bh = Math.min(bLen - 1.2, ry + rh - by);
        const idx = Math.floor(by / bLen) % bPal.length;
        g.fillStyle = bPal[(idx + bPal.length) % bPal.length];
        g.fillRect(rx, by, rw, bh);
        g.fillStyle = mortCol;
        g.fillRect(rx, by + bh, rw, 1.2);
      }
    }
    g.strokeStyle = isWhite ? 'rgba(120, 115, 105, 0.35)' : 'rgba(45, 20, 12, 0.45)';
    g.lineWidth = 0.8;
    g.strokeRect(rx, ry, rw, rh);
  } else if (style === 'concrete') {
    g.strokeStyle = 'rgba(70, 75, 80, 0.4)';
    g.lineWidth = 0.8;
    g.beginPath();
    if (s.d === 'h') {
      g.moveTo(rx, ry + rh / 2); g.lineTo(rx + rw, ry + rh / 2);
    } else {
      g.moveTo(rx + rw / 2, ry); g.lineTo(rx + rw / 2, ry + rh);
    }
    g.stroke();
    g.fillStyle = '#4a5054';
    if (s.d === 'h') {
      for (let x = rx + 5; x < rx + rw; x += 11) {
        g.beginPath(); g.arc(x, ry + rh / 2, 1.1, 0, Math.PI * 2); g.fill();
      }
    } else {
      for (let y = ry + 5; y < ry + rh; y += 11) {
        g.beginPath(); g.arc(rx + rw / 2, y, 1.1, 0, Math.PI * 2); g.fill();
      }
    }
  } else if (style === 'marble') {
    g.strokeStyle = 'rgba(90, 108, 130, 0.55)';
    g.lineWidth = 0.9;
    g.beginPath();
    if (s.d === 'h') {
      g.moveTo(rx + 4, ry); g.lineTo(rx + Math.min(14, rw), ry + rh);
      if (rw > 18) { g.moveTo(rx + 18, ry); g.lineTo(rx + Math.min(26, rw), ry + rh); }
    } else {
      g.moveTo(rx, ry + 4); g.lineTo(rx + rw, ry + Math.min(14, rh));
      if (rh > 18) { g.moveTo(rx, ry + 18); g.lineTo(rx + rw, ry + Math.min(26, rh)); }
    }
    g.stroke();
    g.strokeStyle = 'rgba(202, 138, 4, 0.5)';
    g.lineWidth = 0.8;
    g.beginPath();
    if (s.d === 'h') {
      g.moveTo(rx + 8, ry); g.lineTo(rx + Math.min(16, rw), ry + rh);
    } else {
      g.moveTo(rx, ry + 8); g.lineTo(rx + rw, ry + Math.min(16, rh));
    }
    g.stroke();
  } else if (style === 'shiplap') {
    g.strokeStyle = 'rgba(38, 38, 38, 0.52)';
    g.lineWidth = 0.9;
    g.beginPath();
    if (s.d === 'h') {
      g.moveTo(rx, ry + rh * 0.33); g.lineTo(rx + rw, ry + rh * 0.33);
      g.moveTo(rx, ry + rh * 0.67); g.lineTo(rx + rw, ry + rh * 0.67);
    } else {
      g.moveTo(rx + rw * 0.33, ry); g.lineTo(rx + rw * 0.33, ry + rh);
      g.moveTo(rx + rw * 0.67, ry); g.lineTo(rx + rw * 0.67, ry + rh);
    }
    g.stroke();
  } else if (style === 'stone') {
    const sPal = ['#8d867a', '#77736b', '#9b9284'];
    const sLen = 9;
    if (s.d === 'h') {
      for (let sx = rx, i = 0; sx < rx + rw; sx += sLen, i++) {
        const sw = Math.min(sLen - 1.2, rx + rw - sx);
        g.fillStyle = sPal[i % sPal.length];
        g.fillRect(sx, ry, sw, rh);
        g.fillStyle = '#3f3a33';
        g.fillRect(sx + sw, ry, 1.2, rh);
      }
    } else {
      for (let sy = ry, i = 0; sy < ry + rh; sy += sLen, i++) {
        const sh = Math.min(sLen - 1.2, ry + rh - sy);
        g.fillStyle = sPal[i % sPal.length];
        g.fillRect(rx, sy, rw, sh);
        g.fillStyle = '#3f3a33';
        g.fillRect(rx, sy + sh, rw, 1.2);
      }
    }
  } else if (style === 'wood') {
    g.strokeStyle = 'rgba(68, 40, 14, 0.52)'; g.lineWidth = 1.0;
    g.beginPath();
    if (s.d === 'h') {
      g.moveTo(rx, ry + rh * 0.33); g.lineTo(rx + rw, ry + rh * 0.33);
      g.moveTo(rx, ry + rh * 0.67); g.lineTo(rx + rw, ry + rh * 0.67);
    } else {
      g.moveTo(rx + rw * 0.33, ry); g.lineTo(rx + rw * 0.33, ry + rh);
      g.moveTo(rx + rw * 0.67, ry); g.lineTo(rx + rw * 0.67, ry + rh);
    }
    g.stroke();
  } else if (style === 'tile') {
    g.strokeStyle = 'rgba(72, 82, 92, 0.5)'; g.lineWidth = 0.85;
    g.beginPath();
    for (let x = rx + 5; x < rx + rw; x += 5) {
      g.moveTo(x, ry); g.lineTo(x, ry + rh);
    }
    for (let y = ry + 5; y < ry + rh; y += 5) {
      g.moveTo(rx, y); g.lineTo(rx + rw, y);
    }
    g.stroke();
  } else if (style === 'glass') {
    g.strokeStyle = '#2b8eb5'; g.lineWidth = 1.6;
    g.beginPath();
    if (s.d === 'h') { g.moveTo(rx, ry + rh / 2); g.lineTo(rx + rw, ry + rh / 2); }
    else { g.moveTo(rx + rw / 2, ry); g.lineTo(rx + rw / 2, ry + rh); }
    g.stroke();
  }
}

function drawWallCore(g, s, t, w) {
  const C = HP.CELL, ca = w && w.ca, cb = w && w.cb;
  const sa = HP.wallSideStyle ? HP.wallSideStyle(w, 'a') : ((w && (w.sa || w.style)) || 'plaster');
  const sb = HP.wallSideStyle ? HP.wallSideStyle(w, 'b') : ((w && (w.sb || w.style)) || 'plaster');
  const painted = !!(ca || cb);
  const styled = painted || sa !== 'plaster' || sb !== 'plaster';
  const ti = Math.max(styled ? 5.2 : 2, t - (styled ? 3.8 : 8));
  const defColA = WALL_STYLE_DEF_COLS[sa] || WALL_STYLE_DEF_COLS.plaster;
  const defColB = WALL_STYLE_DEF_COLS[sb] || WALL_STYLE_DEF_COLS.plaster;

  if (sa === sb && (!painted || ca === cb)) {
    const rx = s.d === 'h' ? s.x * C + 2 : s.x * C - ti / 2;
    const ry = s.d === 'h' ? s.y * C - ti / 2 : s.y * C + 2;
    const rw = s.d === 'h' ? C - 3.4 : ti;
    const rh = s.d === 'h' ? ti : C - 3.4;
    g.fillStyle = ca || defColA;
    g.fillRect(rx, ry, rw, rh);
    drawWallPattern(g, s, rx, ry, rw, rh, sa);
    return;
  }

  const h = ti / 2;
  if (s.d === 'h') {
    const rx = s.x * C + 2, rw = C - 3.4;
    const ryA = s.y * C - h, ryB = s.y * C;
    g.fillStyle = ca || defColA; g.fillRect(rx, ryA, rw, h);
    drawWallPattern(g, s, rx, ryA, rw, h, sa);
    g.fillStyle = cb || defColB; g.fillRect(rx, ryB, rw, h);
    drawWallPattern(g, s, rx, ryB, rw, h, sb);
  } else {
    const ry = s.y * C + 2, rh = C - 3.4;
    const rxA = s.x * C - h, rxB = s.x * C;
    g.fillStyle = ca || defColA; g.fillRect(rxA, ry, h, rh);
    drawWallPattern(g, s, rxA, ry, h, rh, sa);
    g.fillStyle = cb || defColB; g.fillRect(rxB, ry, h, rh);
    drawWallPattern(g, s, rxB, ry, h, rh, sb);
  }
}

function drawWalls(g) {
  const C = HP.CELL;
  const lvl = HP.cur();
  const gdList = [];
  for (const it of (lvl.furniture || [])) {
    if (/garagedoor/i.test(it.type)) {
      const bw = it.w || 3, bh = it.h || 1, rot = (it.rot || 0) % 4;
      const w = rot % 2 === 0 ? bw : bh, h = rot % 2 === 0 ? bh : bw;
      gdList.push({ x0: it.x, y0: it.y, x1: it.x + w, y1: it.y + h });
    }
  }
  const { regionOf } = HP.computeRegions();
  for (const k in lvl.walls) {
    const s = HP.parseWallKey(k);
    const feat = lvl.walls[k].f;
    if (feat === 'door') continue;              // doors draw dynamically (open/close state)
    if (gdList.length) {
      let gdHit = false;
      for (const gd of gdList) {
        if (s.d === 'h') {
          if ((s.y === gd.y0 || s.y === gd.y1) && (s.x >= gd.x0 && s.x < gd.x1)) { gdHit = true; break; }
        } else {
          if ((s.x === gd.x0 || s.x === gd.x1) && (s.y >= gd.y0 && s.y < gd.y1)) { gdHit = true; break; }
        }
      }
      if (gdHit) continue;
    }
    const t = wallThick(s, regionOf) * C;
    // body: dark shell + light/painted core (architectural plan look)
    g.fillStyle = '#2e3138';
    if (s.d === 'h') g.fillRect(s.x * C, s.y * C - t / 2, C + 0.6, t);
    else g.fillRect(s.x * C - t / 2, s.y * C, t, C + 0.6);
    drawWallCore(g, s, t, lvl.walls[k]);
    if (feat) drawGap(g, s, t, false);       // cut opening after body
  }
}

/* doors and windows draw every frame, not baked into the static layer — toggling open/closed
   or inside/outside swing must not rebuild the whole cached scene (that was the split-second freeze) */
function drawDoors(g, vb) {
  const C = HP.CELL, lvl = HP.cur();
  const isDoor = (d, x, y) => { const w = lvl.walls[d + ',' + x + ',' + y]; return w && w.f === 'door'; };
  const { regionOf } = HP.computeRegions();
  for (const k in lvl.walls) {
    if (lvl.walls[k].f !== 'door') continue;
    const s = HP.parseWallKey(k);
    // within a run of adjacent doors, even offsets start a pair, odd are skipped
    let offset = 0;
    if (s.d === 'h') { for (let x = s.x - 1; isDoor('h', x, s.y); x--) offset++; }
    else             { for (let y = s.y - 1; isDoor('v', s.x, y); y--) offset++; }
    if (offset % 2 === 1) continue;
    const pair = s.d === 'h' ? isDoor('h', s.x + 1, s.y) : isDoor('v', s.x, s.y + 1);
    if (vb) {
      const wx0 = s.x * C - C * 1.5, wy0 = s.y * C - C * 1.5;
      const wx1 = (s.x + (s.d === 'h' && pair ? 2 : 1)) * C + C * 1.5;
      const wy1 = (s.y + (s.d === 'v' && pair ? 2 : 1)) * C + C * 1.5;
      if (wx1 < vb.x0 || wx0 > vb.x1 || wy1 < vb.y0 || wy0 > vb.y1) continue;
    }
    const t = wallThick(s, regionOf) * C;
    // same body + gap + leaf the static pass used to draw
    g.fillStyle = '#2e3138';
    if (s.d === 'h') g.fillRect(s.x * C, s.y * C - t / 2, (pair ? 2 : 1) * C + 0.6, t);
    else g.fillRect(s.x * C - t / 2, s.y * C, t, (pair ? 2 : 1) * C + 0.6);
    drawWallCore(g, s, t, lvl.walls[k]);
    if (pair) {
      const pKey = s.d === 'h' ? ('h,' + (s.x + 1) + ',' + s.y) : ('v,' + s.x + ',' + (s.y + 1));
      if (lvl.walls[pKey]) drawWallCore(g, HP.parseWallKey(pKey), t, lvl.walls[pKey]);
    }
    drawGap(g, s, t, pair);
    (pair ? drawDoubleDoor : drawDoor)(g, s, t, regionOf);
  }
}

function drawGap(g, s, t, dbl) {
  const C = HP.CELL, n = dbl ? 2 : 1, mats = HP.cur().floors;
  const matOf = (x, y) => HP.cellIn(x, y) ? (mats[x + ',' + y] || 'default') : 'default';
  const totalLen = n * C;
  g.save();
  if (s.d === 'h') {
    g.beginPath(); g.rect(s.x * C + 2, s.y * C - t / 2 - 2, totalLen - 4, t + 4); g.clip();
    for (let i = 0; i < n; i++) {
      const cx = s.x + i, cy = s.y;
      paintFloorCell(g, matOf(cx, cy - 1), cx * C, (cy - 1) * C);   // outer half of threshold
      paintFloorCell(g, matOf(cx, cy), cx * C, cy * C);             // inner half
    }
  } else {
    g.beginPath(); g.rect(s.x * C - t / 2 - 2, s.y * C + 2, t + 4, totalLen - 4); g.clip();
    for (let i = 0; i < n; i++) {
      const cx = s.x, cy = s.y + i;
      paintFloorCell(g, matOf(cx - 1, cy), (cx - 1) * C, cy * C);
      paintFloorCell(g, matOf(cx, cy), cx * C, cy * C);
    }
  }
  g.restore();
}

function insideDir(s, regionOf) {                      // which side is inside? for door swing
  if (!regionOf) regionOf = HP.computeRegions().regionOf;
  const inr = (x, y) => HP.cellIn(x, y) && regionOf[y * HP.GRID_W + x] >= 0;
  const base = s.d === 'h' ? (inr(s.x, s.y) ? 1 : -1) : (inr(s.x, s.y) ? 1 : -1);
  const lvl = HP.cur();
  if (!lvl || !lvl.walls) return base;
  const k = s.d + ',' + s.x + ',' + s.y;
  const rec = lvl.walls[k];
  const partnerK = s.d === 'h' ? 'h,' + (s.x + 1) + ',' + s.y : 'v,' + s.x + ',' + (s.y + 1);
  const prevK = s.d === 'h' ? 'h,' + (s.x - 1) + ',' + s.y : 'v,' + s.x + ',' + (s.y - 1);
  const sw = (rec && rec.swing) ||
             (lvl.walls[partnerK] && lvl.walls[partnerK].f === (rec && rec.f) && lvl.walls[partnerK].swing) ||
             (lvl.walls[prevK] && lvl.walls[prevK].f === (rec && rec.f) && lvl.walls[prevK].swing);
  if (sw === 'out') return -base;
  return base;
}

function drawDoor(g, s, t, regionOf) {
  const C = HP.CELL, dir = insideDir(s, regionOf);
  const rec = HP.cur().walls[s.d + ',' + s.x + ',' + s.y];
  const closed = rec && rec.c;
  const style = (rec && rec.doorStyle) || 'panel';
  const isSlide = style === 'slide';
  const isSlideGlass = style === 'slideglass';
  const isGlass = style === 'glass' || style === 'slideglass';
  const isModern = style === 'modern';
  const isArch = style === 'archway';

  if (isArch) {
    const isH = s.d === 'h';
    const xL = s.x * C, xR = (s.x + 1) * C;
    const yT = s.y * C, yB = (s.y + 1) * C;
    const midX = (xL + xR) / 2, midY = (yT + yB) / 2;
    g.fillStyle = '#2e3138';
    if (isH) {
      g.fillRect(xL - 2, yT - t / 2, 5, t);
      g.fillRect(xR - 3, yT - t / 2, 5, t);
      g.strokeStyle = 'rgba(74, 62, 53, 0.7)';
      g.lineWidth = 1.8;
      if (g.setLineDash) g.setLineDash([3, 2]);
      g.beginPath();
      g.arc(midX, yT, C / 2 - 2, 0, Math.PI);
      g.stroke();
      if (g.setLineDash) g.setLineDash([]);
      g.fillStyle = 'rgba(74, 62, 53, 0.75)';
      g.font = 'bold 8px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('ARCHWAY', midX, yT + dir * 7);
    } else {
      g.fillRect(xL - t / 2, yT - 2, t, 5);
      g.fillRect(xL - t / 2, yB - 3, t, 5);
      g.strokeStyle = 'rgba(74, 62, 53, 0.7)';
      g.lineWidth = 1.8;
      if (g.setLineDash) g.setLineDash([3, 2]);
      g.beginPath();
      g.arc(xL, midY, C / 2 - 2, -Math.PI / 2, Math.PI / 2);
      g.stroke();
      if (g.setLineDash) g.setLineDash([]);
      g.fillStyle = 'rgba(74, 62, 53, 0.75)';
      g.font = 'bold 8px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('ARCHWAY', xL + dir * 7, midY);
    }
    return;
  }

  if (isSlideGlass) {
    const isH = s.d === 'h';
    const jx = s.x * C, jy = s.y * C;
    g.fillStyle = '#2e3138';
    if (isH) {
      g.fillRect(jx - 2, jy - t / 2, 5, t);
      g.fillRect((s.x + 1) * C - 3, jy - t / 2, 5, t);
    } else {
      g.fillRect(jx - t / 2, jy - 2, t, 5);
      g.fillRect(jx - t / 2, (s.y + 1) * C - 3, t, 5);
    }

    // Dual runner tracks inside threshold sill
    const wOpen = C - 4;
    const pw = Math.round(wOpen * 0.54);
    const pth = 2.8;
    g.strokeStyle = '#282b30'; g.lineWidth = 1.0;
    g.beginPath();
    if (isH) {
      g.moveTo(jx + 2, jy - 1.3); g.lineTo((s.x + 1) * C - 2, jy - 1.3);
      g.moveTo(jx + 2, jy + 1.3); g.lineTo((s.x + 1) * C - 2, jy + 1.3);
    } else {
      g.moveTo(jx - 1.3, jy + 2); g.lineTo(jx - 1.3, (s.y + 1) * C - 2);
      g.moveTo(jx + 1.3, jy + 2); g.lineTo(jx + 1.3, (s.y + 1) * C - 2);
    }
    g.stroke();

    const drawGlassLeaf = (x, y, w, h, handleSide) => {
      g.fillStyle = 'rgba(165, 222, 242, 0.85)';
      g.strokeStyle = '#282b30'; g.lineWidth = 1.2;
      g.fillRect(x, y, w, h);
      g.strokeRect(x, y, w, h);
      g.fillStyle = '#ffffff';
      if (isH) {
        const hx = handleSide === 'right' ? (x + w - 3) : (x + 2);
        g.fillRect(hx, y + h / 2 - 2.5, 1.2, 5);
      } else {
        const hy = handleSide === 'right' ? (y + h - 3) : (y + 2);
        g.fillRect(x + w / 2 - 2.5, hy, 5, 1.2);
      }
    };

    if (isH) {
      drawGlassLeaf(jx + 2, jy - 1.3 - pth / 2, pw, pth, 'right');
      const slideX = closed ? ((s.x + 1) * C - 2 - pw) : (jx + 3);
      drawGlassLeaf(slideX, jy + 1.3 - pth / 2, pw, pth, 'left');
    } else {
      drawGlassLeaf(jx - 1.3 - pth / 2, jy + 2, pth, pw, 'right');
      const slideY = closed ? ((s.y + 1) * C - 2 - pw) : (jy + 3);
      drawGlassLeaf(jx + 1.3 - pth / 2, slideY, pth, pw, 'left');
    }
    return;
  }

  if (isSlide) {
    const isH = s.d === 'h';
    const jx = s.x * C, jy = s.y * C;
    g.fillStyle = '#2e3138';
    if (isH) {
      g.fillRect(jx - 2, jy - t / 2, 5, t);
      g.fillRect((s.x + 1) * C - 3, jy - t / 2, 5, t);
    } else {
      g.fillRect(jx - t / 2, jy - 2, t, 5);
      g.fillRect(jx - t / 2, (s.y + 1) * C - 3, t, 5);
    }

    const trackOffset = dir * (t / 2 + 2.5);
    const trStart = (isH ? jx : jy) - 4;
    const trEnd = (isH ? (s.x + 2) : (s.y + 2)) * C + 4;
    g.strokeStyle = '#1e2022'; g.lineWidth = 2.4;
    g.beginPath();
    if (isH) {
      g.moveTo(trStart, jy + trackOffset);
      g.lineTo(trEnd, jy + trackOffset);
    } else {
      g.moveTo(jx + trackOffset, trStart);
      g.lineTo(jx + trackOffset, trEnd);
    }
    g.stroke();

    // End stop bumpers on the track
    g.fillStyle = '#1e2022';
    if (isH) {
      g.fillRect(trStart - 1, jy + trackOffset - 2.5, 2, 5);
      g.fillRect(trEnd - 1, jy + trackOffset - 2.5, 2, 5);
    } else {
      g.fillRect(jx + trackOffset - 2.5, trStart - 1, 5, 2);
      g.fillRect(jx + trackOffset - 2.5, trEnd - 1, 5, 2);
    }

    const leafThick = 4.2;
    const leafLen = C - 1;
    let lx, ly, lw, lh;
    if (isH) {
      const u = closed ? jx + 2 : (s.x + 1) * C + 2;
      lx = u; ly = jy + trackOffset - leafThick / 2;
      lw = leafLen; lh = leafThick;
    } else {
      const v = closed ? jy + 2 : (s.y + 1) * C + 2;
      lx = jx + trackOffset - leafThick / 2; ly = v;
      lw = leafThick; lh = leafLen;
    }

    g.fillStyle = isModern ? '#2e2f33' : '#7c5a38';
    g.strokeStyle = '#1e2022'; g.lineWidth = 1.2;
    g.fillRect(lx, ly, lw, lh);
    g.strokeRect(lx, ly, lw, lh);

    // Vertical pull handle
    g.fillStyle = '#ffffff';
    if (isH) {
      const hx = closed ? (lx + lw - 3.5) : (lx + 3);
      g.fillRect(hx, ly + 0.8, 1.4, lh - 1.6);
    } else {
      const hy = closed ? (ly + lh - 3.5) : (ly + 3);
      g.fillRect(lx + 0.8, hy, lw - 1.6, 1.4);
    }
    return;
  }

  const doorColor = isGlass ? '#387c96' : isModern ? '#2e2f33' : '#7c5a38';
  g.strokeStyle = doorColor; g.fillStyle = doorColor; g.lineWidth = 3;
  if (closed) {                                  // leaf shut across the doorway
    if (s.d === 'h') {
      const jy = s.y * C;
      g.fillRect(s.x * C - 2, jy - t / 2, 5, t);
      g.fillRect((s.x + 1) * C - 3, jy - t / 2, 5, t);
      if (isGlass) {
        g.fillStyle = 'rgba(165, 222, 242, 0.85)';
        g.fillRect(s.x * C + 3, jy - 3.5, C - 6, 7);
        g.strokeRect(s.x * C + 3, jy - 3.5, C - 6, 7);
        g.fillStyle = doorColor;
      } else {
        g.fillRect(s.x * C + 3, jy - 3.5, C - 6, 7);
      }
      g.beginPath(); g.arc(s.x * C + C * 0.8, jy + 5.5, 1.7, 0, 7); g.fill();
    } else {
      const jx = s.x * C;
      g.fillRect(jx - t / 2, s.y * C - 2, t, 5);
      g.fillRect(jx - t / 2, (s.y + 1) * C - 3, t, 5);
      if (isGlass) {
        g.fillStyle = 'rgba(165, 222, 242, 0.85)';
        g.fillRect(jx - 3.5, s.y * C + 3, 7, C - 6);
        g.strokeRect(jx - 3.5, s.y * C + 3, 7, C - 6);
        g.fillStyle = doorColor;
      } else {
        g.fillRect(jx - 3.5, s.y * C + 3, 7, C - 6);
      }
      g.beginPath(); g.arc(jx + 5.5, s.y * C + C * 0.8, 1.7, 0, 7); g.fill();
    }
    return;
  }
  if (s.d === 'h') {
    const jx = s.x * C, jy = s.y * C;                    // hinge at left vertex
    g.fillRect(jx - 2, jy - t / 2, 5, t);                // jamb caps
    g.fillRect((s.x + 1) * C - 3, jy - t / 2, 5, t);
    g.beginPath();                                       // leaf (opened into room)
    g.moveTo(jx, jy); g.lineTo(jx, jy + dir * C * 0.9); g.stroke();
    g.strokeStyle = isGlass ? 'rgba(56, 124, 150, 0.65)' : 'rgba(60,50,40,.55)'; g.lineWidth = 1.2;
    g.beginPath(); g.arc(jx, jy, C * 0.9, dir > 0 ? 0 : -Math.PI / 2, dir > 0 ? Math.PI / 2 : 0); g.stroke();
  } else {
    const jx = s.x * C, jy = s.y * C;
    g.fillRect(jx - t / 2, jy - 2, t, 5);
    g.fillRect(jx - t / 2, (s.y + 1) * C - 3, t, 5);
    g.beginPath();
    g.moveTo(jx, jy); g.lineTo(jx + dir * C * 0.9, jy); g.stroke();
    g.strokeStyle = isGlass ? 'rgba(56, 124, 150, 0.65)' : 'rgba(60,50,40,.55)'; g.lineWidth = 1.2;
    g.beginPath(); g.arc(jx, jy, C * 0.9, dir > 0 ? 0 : Math.PI / 2, dir > 0 ? Math.PI / 2 : Math.PI); g.stroke();
  }
}

/* double door: 2-cell opening, jambs at outer ends, two leaves swung inward */
function drawDoubleDoor(g, s, t, regionOf) {
  const C = HP.CELL, dir = insideDir(s, regionOf);
  const rec = HP.cur().walls[s.d + ',' + s.x + ',' + s.y];
  const style = (rec && rec.doorStyle) || 'panel';
  const isSlide = style === 'slide';
  const isSlideGlass = style === 'slideglass';
  const isGlass = style === 'glass' || style === 'slideglass';
  const isModern = style === 'modern';
  const isArch = style === 'archway';

  if (isArch) {
    const isH = s.d === 'h';
    const xL = s.x * C, xR = (s.x + 2) * C;
    const yT = s.y * C, yB = (s.y + 2) * C;
    g.fillStyle = '#2e3138';
    if (isH) {
      g.fillRect(xL - 2, yT - t / 2, 5, t);
      g.fillRect(xR - 3, yT - t / 2, 5, t);
      g.strokeStyle = 'rgba(74, 62, 53, 0.7)';
      g.lineWidth = 1.8;
      if (g.setLineDash) g.setLineDash([3, 2]);
      g.beginPath();
      g.arc((xL + xR) / 2, yT, C - 2, 0, Math.PI);
      g.stroke();
      if (g.setLineDash) g.setLineDash([]);
      g.fillStyle = 'rgba(74, 62, 53, 0.75)';
      g.font = 'bold 8px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('GRAND ARCH', (xL + xR) / 2, yT + dir * 7);
    } else {
      g.fillRect(xL - t / 2, yT - 2, t, 5);
      g.fillRect(xL - t / 2, yB - 3, t, 5);
      g.strokeStyle = 'rgba(74, 62, 53, 0.7)';
      g.lineWidth = 1.8;
      if (g.setLineDash) g.setLineDash([3, 2]);
      g.beginPath();
      g.arc(xL, (yT + yB) / 2, C - 2, -Math.PI / 2, Math.PI / 2);
      g.stroke();
      if (g.setLineDash) g.setLineDash([]);
      g.fillStyle = 'rgba(74, 62, 53, 0.75)';
      g.font = 'bold 8px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('GRAND ARCH', xL + dir * 7, (yT + yB) / 2);
    }
    return;
  }
  const closed = rec && rec.c;

  if (isSlideGlass) {
    const isH = s.d === 'h';
    const xL = s.x * C, xR = (s.x + 2) * C;
    const yT = s.y * C, yB = (s.y + 2) * C;
    g.fillStyle = '#2e3138';
    if (isH) {
      g.fillRect(xL - 2, yT - t / 2, 5, t);
      g.fillRect(xR - 3, yT - t / 2, 5, t);
    } else {
      g.fillRect(xL - t / 2, yT - 2, t, 5);
      g.fillRect(xL - t / 2, yB - 3, t, 5);
    }

    // Threshold sill with dual embedded runner tracks inside the doorway opening
    const totalW = 2 * C;
    const wOpen = totalW - 4;
    const halfW = wOpen / 2;
    const pw = halfW + 2.5; // slight overlap at the center
    const pth = 3.0;

    g.strokeStyle = '#282b30'; g.lineWidth = 1.0;
    g.beginPath();
    if (isH) {
      g.moveTo(xL + 2, yT - 1.4); g.lineTo(xR - 2, yT - 1.4);
      g.moveTo(xL + 2, yT + 1.4); g.lineTo(xR - 2, yT + 1.4);
    } else {
      g.moveTo(xL - 1.4, yT + 2); g.lineTo(xL - 1.4, yB - 2);
      g.moveTo(xL + 1.4, yT + 2); g.lineTo(xL + 1.4, yB - 2);
    }
    g.stroke();

    const drawGlassLeaf = (x, y, w, h, handleSide) => {
      g.fillStyle = 'rgba(165, 222, 242, 0.85)';
      g.strokeStyle = '#282b30'; g.lineWidth = 1.2;
      g.fillRect(x, y, w, h);
      g.strokeRect(x, y, w, h);
      // Architectural vertical pull handle at leading stile
      g.fillStyle = '#ffffff';
      if (isH) {
        const hx = handleSide === 'right' ? (x + w - 3.5) : (x + 2.5);
        g.fillRect(hx, y + h / 2 - 3, 1.2, 6);
      } else {
        const hy = handleSide === 'right' ? (y + h - 3.5) : (y + 2.5);
        g.fillRect(x + w / 2 - 3, hy, 6, 1.2);
      }
    };

    if (isH) {
      // Leaf 1 on Track 0 (yT - 1.4)
      const l1x = closed ? (xL + 2) : (xR - 2 - pw);
      drawGlassLeaf(l1x, yT - 1.4 - pth / 2, pw, pth, 'right');

      // Leaf 2 on Track 1 (yT + 1.4)
      const l2x = closed ? (xR - 2 - pw) : (xL + 2);
      drawGlassLeaf(l2x, yT + 1.4 - pth / 2, pw, pth, 'left');
    } else {
      // Leaf 1 on Track 0 (xL - 1.4)
      const l1y = closed ? (yT + 2) : (yB - 2 - pw);
      drawGlassLeaf(xL - 1.4 - pth / 2, l1y, pth, pw, 'right');

      // Leaf 2 on Track 1 (xL + 1.4)
      const l2y = closed ? (yB - 2 - pw) : (yT + 2);
      drawGlassLeaf(xL + 1.4 - pth / 2, l2y, pth, pw, 'left');
    }
    return;
  }

  if (isSlide) {
    const isH = s.d === 'h';
    const xL = s.x * C, xR = (s.x + 2) * C;
    const yT = s.y * C, yB = (s.y + 2) * C;
    g.fillStyle = '#2e3138';
    if (isH) {
      g.fillRect(xL - 2, yT - t / 2, 5, t);
      g.fillRect(xR - 3, yT - t / 2, 5, t);
    } else {
      g.fillRect(xL - t / 2, yT - 2, t, 5);
      g.fillRect(xL - t / 2, yB - 3, t, 5);
    }
    const trackOffset = dir * (t / 2 + 2.5);
    const trStart = (isH ? xL : yT) - C;
    const trEnd = (isH ? xR : yB) + C;

    g.strokeStyle = '#1e2022'; g.lineWidth = 2.4;
    g.beginPath();
    if (isH) {
      g.moveTo(trStart, yT + trackOffset);
      g.lineTo(trEnd, yT + trackOffset);
    } else {
      g.moveTo(xL + trackOffset, trStart);
      g.lineTo(xL + trackOffset, trEnd);
    }
    g.stroke();

    // End stop bumpers on the track
    g.fillStyle = '#1e2022';
    if (isH) {
      g.fillRect(trStart - 1, yT + trackOffset - 2.5, 2, 5);
      g.fillRect(trEnd - 1, yT + trackOffset - 2.5, 2, 5);
    } else {
      g.fillRect(xL + trackOffset - 2.5, trStart - 1, 5, 2);
      g.fillRect(xL + trackOffset - 2.5, trEnd - 1, 5, 2);
    }

    const leafThick = 4.2, leafLen = C - 1;
    let l1x, l1y, l2x, l2y, lw, lh;
    if (isH) {
      lw = leafLen; lh = leafThick;
      l1x = closed ? xL + 1 : xL - C + 2; l1y = yT + trackOffset - leafThick / 2;
      l2x = closed ? xL + C + 1 : xR + 1; l2y = yT + trackOffset - leafThick / 2;
    } else {
      lw = leafThick; lh = leafLen;
      l1x = xL + trackOffset - leafThick / 2; l1y = closed ? yT + 1 : yT - C + 2;
      l2x = xL + trackOffset - leafThick / 2; l2y = closed ? yT + C + 1 : yB + 1;
    }

    const drawBarnLeaf = (x, y, handleSide) => {
      g.fillStyle = isModern ? '#2e2f33' : '#7c5a38';
      g.strokeStyle = '#1e2022'; g.lineWidth = 1.2;
      g.fillRect(x, y, lw, lh);
      g.strokeRect(x, y, lw, lh);

      // Clean vertical pull handle at meeting edge
      g.fillStyle = '#ffffff';
      if (isH) {
        const hx = handleSide === 'right' ? (x + lw - 3.5) : (x + 2.5);
        g.fillRect(hx, y + 0.8, 1.4, lh - 1.6);
      } else {
        const hy = handleSide === 'right' ? (y + lh - 3.5) : (y + 2.5);
        g.fillRect(x + 0.8, hy, lw - 1.6, 1.4);
      }
    };
    drawBarnLeaf(l1x, l1y, 'right');
    drawBarnLeaf(l2x, l2y, 'left');
    return;
  }

  const doorColor = isGlass ? '#387c96' : isModern ? '#2e2f33' : '#7c5a38';
  if (closed) {                              // both leaves shut, meeting in the middle
    g.fillStyle = doorColor;
    if (s.d === 'h') {
      const y = s.y * C, xL = s.x * C, xR = (s.x + 2) * C;
      g.fillRect(xL - 2, y - t / 2, 5, t); g.fillRect(xR - 3, y - t / 2, 5, t);
      if (isGlass) {
        g.fillStyle = 'rgba(165, 222, 242, 0.85)';
        g.fillRect(xL + 3, y - 3.5, C - 3, 7); g.fillRect(xL + C, y - 3.5, C - 6, 7);
        g.strokeStyle = doorColor; g.lineWidth = 1.2;
        g.strokeRect(xL + 3, y - 3.5, C - 3, 7); g.strokeRect(xL + C, y - 3.5, C - 6, 7);
        g.fillStyle = doorColor;
      } else {
        g.fillRect(xL + 3, y - 3.5, C - 3, 7); g.fillRect(xL + C, y - 3.5, C - 6, 7);
      }
      g.beginPath(); g.arc(xL + C - 5, y + 5.5, 1.7, 0, 7); g.fill();
      g.beginPath(); g.arc(xL + C + 5, y + 5.5, 1.7, 0, 7); g.fill();
    } else {
      const x = s.x * C, yT = s.y * C, yB = (s.y + 2) * C;
      g.fillRect(x - t / 2, yT - 2, t, 5); g.fillRect(x - t / 2, yB - 3, t, 5);
      if (isGlass) {
        g.fillStyle = 'rgba(165, 222, 242, 0.85)';
        g.fillRect(x - 3.5, yT + 3, 7, C - 3); g.fillRect(x - 3.5, yT + C, 7, C - 6);
        g.strokeStyle = doorColor; g.lineWidth = 1.2;
        g.strokeRect(x - 3.5, yT + 3, 7, C - 3); g.strokeRect(x - 3.5, yT + C, 7, C - 6);
        g.fillStyle = doorColor;
      } else {
        g.fillRect(x - 3.5, yT + 3, 7, C - 3); g.fillRect(x - 3.5, yT + C, 7, C - 6);
      }
      g.beginPath(); g.arc(x + 5.5, yT + C - 5, 1.7, 0, 7); g.fill();
      g.beginPath(); g.arc(x + 5.5, yT + C + 5, 1.7, 0, 7); g.fill();
    }
    return;
  }
  const LEN = C * 0.95, ANG = Math.PI / 3;              // leaves ~60° open
  const dl = Math.cos(ANG) * LEN, dw = Math.sin(ANG) * LEN * dir;
  g.fillStyle = '#2e3138';
  g.strokeStyle = doorColor; g.lineWidth = 3; g.lineCap = 'round';
  if (s.d === 'h') {
    const y = s.y * C, xL = s.x * C, xR = (s.x + 2) * C;
    g.fillRect(xL - 2, y - t / 2, 5, t);                 // outer jamb caps
    g.fillRect(xR - 3, y - t / 2, 5, t);
    g.beginPath(); g.moveTo(xL, y); g.lineTo(xL + dl, y + dw); g.stroke();   // leaves
    g.beginPath(); g.moveTo(xR, y); g.lineTo(xR - dl, y + dw); g.stroke();
    g.strokeStyle = isGlass ? 'rgba(56, 124, 150, 0.65)' : 'rgba(60,50,40,.55)'; g.lineWidth = 1.2;                 // swing arcs
    const aL = Math.atan2(dw, dl), aR = Math.atan2(dw, -dl);
    g.beginPath(); g.arc(xL, y, LEN, 0, aL, dir < 0); g.stroke();
    g.beginPath(); g.arc(xR, y, LEN, Math.PI, aR, dir > 0); g.stroke();
    g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 1;                      // meeting stile
    g.beginPath(); g.moveTo(xL + C, y - t / 2 - 1); g.lineTo(xL + C, y + t / 2 + 1); g.stroke();
  } else {
    const x = s.x * C, yT = s.y * C, yB = (s.y + 2) * C;
    const dx = Math.sin(ANG) * LEN * dir, dy = Math.cos(ANG) * LEN;
    g.fillRect(x - t / 2, yT - 2, t, 5);
    g.fillRect(x - t / 2, yB - 3, t, 5);
    g.beginPath(); g.moveTo(x, yT); g.lineTo(x + dx, yT + dy); g.stroke();
    g.beginPath(); g.moveTo(x, yB); g.lineTo(x + dx, yB - dy); g.stroke();
    g.strokeStyle = isGlass ? 'rgba(56, 124, 150, 0.65)' : 'rgba(60,50,40,.55)'; g.lineWidth = 1.2;
    const aT = Math.atan2(dy, dx), aB = Math.atan2(-dy, dx);
    g.beginPath(); g.arc(x, yT, LEN, Math.PI / 2, aT, dir > 0); g.stroke();
    g.beginPath(); g.arc(x, yB, LEN, -Math.PI / 2, aB, dir < 0); g.stroke();
    g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x - t / 2 - 1, yT + C); g.lineTo(x + t / 2 + 1, yT + C); g.stroke();
  }
}

function drawWindow(g, s, t) {
  const C = HP.CELL;
  g.strokeStyle = '#5b8aa8'; g.lineWidth = 2;
  const o = t * 0.28;
  const k = s.d + ',' + s.x + ',' + s.y;
  const rec = HP.cur() && HP.cur().walls && HP.cur().walls[k];
  const isOut = rec && rec.swing === 'out';
  const dir = insideDir(s);
  if (s.d === 'h') {
    const y = s.y * C;
    g.fillStyle = '#2e3138';
    g.fillRect(s.x * C - 1, y - t / 2, 4, t); g.fillRect((s.x + 1) * C - 3, y - t / 2, 4, t);
    g.beginPath();
    g.moveTo(s.x * C + 2, y - o); g.lineTo((s.x + 1) * C - 2, y - o);
    g.moveTo(s.x * C + 2, y + o); g.lineTo((s.x + 1) * C - 2, y + o);
    g.stroke();
    if (isOut) {
      g.strokeStyle = 'rgba(91,138,168,0.7)'; g.lineWidth = 1.2; g.setLineDash([2, 2]);
      g.beginPath();
      g.moveTo(s.x * C + 3, y + dir * (t / 2));
      g.lineTo(s.x * C + C / 2, y + dir * (t / 2 + 5));
      g.lineTo((s.x + 1) * C - 3, y + dir * (t / 2));
      g.stroke();
      g.setLineDash([]);
    }
  } else {
    const x = s.x * C;
    g.fillStyle = '#2e3138';
    g.fillRect(x - t / 2, s.y * C - 1, t, 4); g.fillRect(x - t / 2, (s.y + 1) * C - 3, t, 4);
    g.beginPath();
    g.moveTo(x - o, s.y * C + 2); g.lineTo(x - o, (s.y + 1) * C - 2);
    g.moveTo(x + o, s.y * C + 2); g.lineTo(x + o, (s.y + 1) * C - 2);
    g.stroke();
    if (isOut) {
      g.strokeStyle = 'rgba(91,138,168,0.7)'; g.lineWidth = 1.2; g.setLineDash([2, 2]);
      g.beginPath();
      g.moveTo(x + dir * (t / 2), s.y * C + 3);
      g.lineTo(x + dir * (t / 2 + 5), s.y * C + C / 2);
      g.lineTo(x + dir * (t / 2), (s.y + 1) * C - 3);
      g.stroke();
      g.setLineDash([]);
    }
  }
}

function drawWindows(g, vb) {
  const C = HP.CELL, lvl = HP.cur();
  if (!lvl || !lvl.walls) return;
  const { regionOf } = HP.computeRegions();
  for (const k in lvl.walls) {
    if (lvl.walls[k].f !== 'window') continue;
    const s = HP.parseWallKey(k);
    if (vb) {
      const x = s.x * C, y = s.y * C;
      if (x + C < vb.x0 || x - C > vb.x1 || y + C < vb.y0 || y - C > vb.y1) continue;
    }
    const t = wallThick(s, regionOf) * C;
    drawWindow(g, s, t);
  }
}

/* ================= FENCES ================= */
/* one fence segment drawn as a mini elevation (item-style 3D look):
   thick band + face pattern + protruding posts + soft drop shadow.
   Local coords: segment runs along +x for length C, centred on y=0. */
function drawFenceSeg(g, s, f) {
  const C = HP.CELL, L = C, Ht = C * 0.42, hb = Ht / 2;
  g.save();
  g.translate(s.x * C, s.y * C);
  if (s.d === 'v') g.rotate(Math.PI / 2);          // v segs run down; draw along x
  /* post = little 3D box taller than the band, light cap on top */
  const post = () => {
    g.fillStyle = 'rgba(0,0,0,.16)'; g.fillRect(-2.6, -hb - 0.6, 5.8, hb * 2 + 3);
    g.fillStyle = f.post;            g.fillRect(-2.6, -hb - 1.6, 5.2, hb * 2 + 3.2);
    g.fillStyle = HP.shade(f.post, 1.3); g.fillRect(-2.6, -hb - 1.6, 5.2, 1.6);
  };
  const posts = () => { post(); g.save(); g.translate(L, 0); post(); g.restore(); };
  const band = (col, h) => {                        // face strip + lit top + shaded foot
    const hh = h || hb;
    g.fillStyle = 'rgba(0,0,0,.14)'; g.fillRect(1, -hh + 1.6, L, hh * 2);
    g.fillStyle = col; g.fillRect(0, -hh, L, hh * 2);
    g.fillStyle = 'rgba(255,255,255,.22)'; g.fillRect(0, -hh, L, 1.4);
    g.fillStyle = 'rgba(0,0,0,.16)'; g.fillRect(0, hh - 1.4, L, 1.4);
  };
  const vlines = (col, step, w, y0, y1, x0) => {      // vertical strokes in the face
    g.strokeStyle = col; g.lineWidth = w; g.beginPath();
    for (let x = (x0 === undefined ? step / 2 : x0); x < L - 1; x += step) { g.moveTo(x, y0); g.lineTo(x, y1); }
    g.stroke();
  };
  switch (f.t) {
    case 'picket': {
      band(HP.shade(f.c, 0.92), hb * 0.62);
      g.fillStyle = f.c;
      for (let x = 3.2; x < L - 1; x += 5.2) {                       // slats + points
        g.fillRect(x - 1.4, -hb * 0.85, 2.8, hb * 1.7);
        g.beginPath();
        g.moveTo(x - 1.4, -hb * 0.85); g.lineTo(x, -hb * 1.18); g.lineTo(x + 1.4, -hb * 0.85);
        g.fill();
      }
      posts();
      break;
    }
    case 'iron': {
      band(HP.shade(f.c, 0.8), hb * 0.5);
      vlines(HP.shade(f.c, 1.15), 4.6, 1.5, -hb * 0.9, hb * 0.9, 3); // bars
      g.fillStyle = HP.shade(f.c, 1.3);                              // spear tips
      for (let x = 3; x < L - 1; x += 4.6) {
        g.beginPath(); g.moveTo(x - 1.3, -hb * 0.9); g.lineTo(x, -hb * 1.3); g.lineTo(x + 1.3, -hb * 0.9); g.fill();
      }
      g.fillStyle = '#a8a294';                                        // stone posts
      post(); g.save(); g.translate(L, 0); post(); g.restore();
      break;
    }
    case 'stone': {
      band(f.c);
      g.strokeStyle = 'rgba(0,0,0,.14)'; g.lineWidth = 1;             // mortar dashes
      g.beginPath();
      for (let x = 4; x < L; x += 6) { g.moveTo(x, -hb + 2); g.lineTo(x, -1); }
      for (let x = 7; x < L; x += 6) { g.moveTo(x, 1); g.lineTo(x, hb - 2); }
      g.moveTo(0, 0); g.lineTo(L, 0);
      g.stroke();
      g.fillStyle = '#e2d9c8'; g.fillRect(0, -hb - 1.2, L, 2.4);      // coping
      posts();
      break;
    }
    case 'brick': {
      band(f.c);
      g.strokeStyle = '#8a4f3c'; g.lineWidth = 1;                     // courses
      g.beginPath();
      g.moveTo(0, 0); g.lineTo(L, 0);
      for (let x = 3; x < L; x += 5.6) { g.moveTo(x, -hb + 1); g.lineTo(x, -0.6); }
      for (let x = 5.8; x < L; x += 5.6) { g.moveTo(x, 0.6); g.lineTo(x, hb - 1); }
      g.stroke();
      g.fillStyle = '#efe9da'; g.fillRect(0, -hb - 1.2, L, 2.4);      // light coping
      posts();
      break;
    }
    case 'whitewall': {
      band(f.c);
      g.fillStyle = HP.shade(f.c, 0.9); g.fillRect(0, -hb - 1.2, L, 2.4);  // coping
      posts();
      break;
    }
    case 'bamboo': case 'reed': {
      const step = f.t === 'bamboo' ? 3.1 : 2.3, hw = f.t === 'bamboo' ? 2.7 : 2;
      for (let x = 1.5, i = 0; x < L - 1; x += step, i++) {            // sticks
        g.strokeStyle = HP.shade(f.c, i % 3 === 1 ? 0.82 : 1);
        g.lineWidth = hw;
        const h = f.t === 'bamboo' ? hb : hb * (0.85 + (i % 3) * 0.12);
        g.beginPath(); g.moveTo(x, -h); g.lineTo(x, h); g.stroke();
      }
      g.strokeStyle = HP.shade(f.post, 0.8); g.lineWidth = 1.3;        // lashings
      g.beginPath();
      g.moveTo(0, -hb * 0.45); g.lineTo(L, -hb * 0.45);
      g.moveTo(0, hb * 0.45);  g.lineTo(L, hb * 0.45);
      g.stroke();
      break;
    }
    case 'chainlink': {
      g.save();
      g.beginPath(); g.rect(0, -hb * 0.8, L, hb * 1.6); g.clip();      // mesh inside band
      g.strokeStyle = 'rgba(170,180,187,.9)'; g.lineWidth = 0.9;
      g.beginPath();
      for (let x = -8; x < L + 4; x += 4) { g.moveTo(x, -hb); g.lineTo(x + hb, hb); }
      for (let x = 0; x < L + hb + 4; x += 4) { g.moveTo(x, -hb); g.lineTo(x - hb, hb); }
      g.stroke();
      g.restore();
      g.strokeStyle = HP.shade(f.c, 0.7); g.lineWidth = 1.6;           // top rail
      g.beginPath(); g.moveTo(0, -hb * 0.8); g.lineTo(L, -hb * 0.8); g.stroke();
      posts();
      break;
    }
    case 'lattice': {
      band(HP.shade(f.c, 1.05));
      g.save();
      g.beginPath(); g.rect(0, -hb + 1, L, Ht - 2); g.clip();          // crisscross inside
      g.strokeStyle = HP.shade(f.c, 0.6); g.lineWidth = 1.1;
      g.beginPath();
      for (let x = -6; x < L + 3; x += 4.5) { g.moveTo(x, -hb); g.lineTo(x + hb, hb); }
      for (let x = 0; x < L + hb + 3; x += 4.5) { g.moveTo(x, -hb); g.lineTo(x - hb, hb); }
      g.stroke();
      g.restore();
      g.strokeStyle = HP.shade(f.c, 0.7); g.lineWidth = 1.4;
      g.strokeRect(0, -hb, L, Ht);
      posts();
      break;
    }
    case 'ranch':
      g.strokeStyle = f.c; g.lineWidth = 2.6; g.lineCap = 'round';     // 3 open rails
      g.beginPath();
      for (const dy of [-hb * 0.9, 0, hb * 0.9]) { g.moveTo(0, dy); g.lineTo(L, dy); }
      g.stroke();
      posts();
      break;
    case 'glass':
      g.fillStyle = 'rgba(140,200,220,.45)'; g.fillRect(0, -hb, L, Ht);  // pane
      g.strokeStyle = 'rgba(120,180,200,.9)'; g.lineWidth = 1.4;
      g.strokeRect(0, -hb, L, Ht);
      g.strokeStyle = 'rgba(240,250,252,.85)'; g.lineWidth = 1.2;        // glint
      g.beginPath(); g.moveTo(2, hb - 1); g.lineTo(L * 0.45, -hb + 1); g.stroke();
      g.fillStyle = f.post; post(); g.save(); g.translate(L, 0); post(); g.restore();
      break;
    case 'metal': {
      band(f.c);
      vlines(HP.shade(f.c, 0.65), 4, 1.1, -hb + 1, hb - 1, 4);           // ribs
      posts();
      break;
    }
    case 'fieldstone':
      for (let x = 4, i = 0; x < L - 1; x += 6.4, i++) {
        g.fillStyle = HP.shade(f.c, 0.88 + (i % 3) * 0.08);
        g.beginPath(); g.ellipse(x, (i % 2 ? 1.6 : -1.6), 3, 2.4, 0, 0, 7); g.fill();
        g.strokeStyle = f.post; g.lineWidth = 0.8; g.stroke();
      }
      break;
    case 'rope':
      g.strokeStyle = f.c; g.lineWidth = 2;                            // sagging ropes
      g.beginPath(); g.moveTo(0, -hb * 0.7); g.quadraticCurveTo(L / 2, hb * 0.5, L, -hb * 0.7); g.stroke();
      g.beginPath(); g.moveTo(0, hb * 0.1); g.quadraticCurveTo(L / 2, hb * 1.1, L, hb * 0.1); g.stroke();
      g.fillStyle = f.post;
      g.fillRect(-2.2, -hb - 1.6, 4.4, Ht + 3.2);                      // tall posts
      g.save(); g.translate(L, 0); g.fillRect(-2.2, -hb - 1.6, 4.4, Ht + 3.2); g.restore();
      break;
    case 'hedge':
      g.fillStyle = '#9a7b63';
      g.fillRect(0, -hb - 1.4, L, Ht + 2.8);
      for (let x = 2, i = 0; x < L + 2; x += 5.5, i++) {
        g.fillStyle = HP.shade('#3b7a38', 0.88 + (i % 3) * 0.14);
        g.beginPath(); g.ellipse(x, (i % 2 ? 1.1 : -1.1), 5.0, hb * 0.92, 0, 0, 7); g.fill();
      }
      break;
    case 'gate': {
      g.fillStyle = f.post; post(); g.save(); g.translate(L, 0); post(); g.restore();
      g.fillStyle = HP.shade(f.c, 1.05);                               // open leaf (elevated)
      g.save(); g.rotate(-0.6);
      g.fillRect(0, -hb * 0.6, L * 0.75, hb * 1.2);
      g.strokeStyle = HP.shade(f.c, 0.6); g.lineWidth = 1.4;             // brace
      g.beginPath(); g.moveTo(1, -hb * 0.4); g.lineTo(L * 0.72, hb * 0.4); g.stroke();
      g.restore();
      g.strokeStyle = 'rgba(92,64,40,.5)'; g.lineWidth = 1.1; g.setLineDash([3, 3]);
      g.beginPath(); g.arc(0, 0, L * 0.9, -Math.PI / 2, 0); g.stroke();  // swing arc
      g.setLineDash([]);
      break;
    }
    default: /* wood — plank panel + posts */
      band(f.c);
      vlines(HP.shade(f.c, 0.6), 4.4, 0.9, -hb + 1.6, hb - 1.6);        // plank seams
      posts();
  }
  g.restore();
}

function drawFences(g) {
  const lvl = HP.cur();
  for (const k in lvl.fences) {
    const rec = lvl.fences[k];
    const d = HP.FENCE_TYPES[rec.t] || HP.FENCE_TYPES.wood;
    drawFenceSeg(g, HP.parseWallKey(k), { t: rec.t, c: d.c, post: d.post });
  }
}
HP.drawFenceSeg = drawFenceSeg;

/* ================= DYNAMIC ================= */
function drawItems(g, vb) {
  const list = HP.cur().furniture;
  const C = HP.CELL;
  const b0 = [], b1 = [], b2 = [], b3 = [], b4 = [];
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    const d = HP.itemDef(it.type);
    if (!d) continue;
    if (vb) {
      const f = HP.footprint(it);
      const pad = C * 1.2;
      if ((f.x + f.w) * C + pad < vb.x0 || f.x * C - pad > vb.x1 ||
          (f.y + f.h) * C + pad < vb.y0 || f.y * C - pad > vb.y1) continue;
    }
    if (it.type === 'rangehood' || d.ceilingLight || it.type === 'ceilingfan' || it.type === 'acceiling') b3.push(it);
    else if (d.hangs) b4.push(it);
    else if (d.onTop) b2.push(it);
    else if (HP.canSitOnSurface && HP.canSitOnSurface(it.type)) b1.push(it);
    else b0.push(it);
  }
  for (let i = 0; i < b0.length; i++) HP.drawItem(g, b0[i]);
  for (let i = 0; i < b1.length; i++) HP.drawItem(g, b1[i]);
  for (let i = 0; i < b2.length; i++) HP.drawItem(g, b2[i]);
  for (let i = 0; i < b3.length; i++) HP.drawItem(g, b3[i]);
  for (let i = 0; i < b4.length; i++) HP.drawItem(g, b4[i]);
}

/* warm light pools under lamps that are switched on (walk-mode interact).
   Drawn BEFORE items so the lamp sits inside its own glow — no floating dot. */
function drawLights(g, vb) {
  const C = HP.CELL;
  for (const it of HP.cur().furniture) {
    if (!it.on || !HP.isLamp || !HP.isLamp(it.type)) continue;
    const f = HP.footprint(it);
    const mx = (f.x + f.w / 2) * C, my = (f.y + f.h / 2) * C, Rr = C * 3.4;
    if (vb && (mx + Rr < vb.x0 || mx - Rr > vb.x1 || my + Rr < vb.y0 || my - Rr > vb.y1)) continue;
    const gr = g.createRadialGradient(mx, my, 0, mx, my, Rr);
    gr.addColorStop(0, 'rgba(255,216,130,.45)');
    gr.addColorStop(0.4, 'rgba(255,216,130,.22)');
    gr.addColorStop(1, 'rgba(255,216,130,0)');
    g.fillStyle = gr;
    g.fillRect(mx - Rr, my - Rr, Rr * 2, Rr * 2);
  }
}

function drawOverlays(g) {
  const C = HP.CELL;
  if (HP.drawPeerCursors) HP.drawPeerCursors(g);   // live co-op cursors
  if (HP.playing) {                       // walk mode: just the player
    if (HP.player) HP.drawPlayer(g);
    return;
  }
  // measure line
  if (HP.measureLine) {
    const m = HP.measureLine;
    const mlen = Math.hypot(m.bx - m.ax, m.by - m.ay) / C * 0.5;
    g.strokeStyle = '#ffb74d'; g.lineWidth = 2; g.setLineDash([8, 5]);
    g.beginPath(); g.moveTo(m.ax, m.ay); g.lineTo(m.bx, m.by); g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#ffb74d';
    g.beginPath(); g.arc(m.ax, m.ay, 4, 0, 7); g.fill();
    g.beginPath(); g.arc(m.bx, m.by, 4, 0, 7); g.fill();
    g.font = '600 13px "Segoe UI", sans-serif'; g.textAlign = 'center';
    const tx = (m.ax + m.bx) / 2, ty = (m.ay + m.by) / 2 - 10;
    const label = mlen.toFixed(2) + ' m';
    const tw = g.measureText(label).width + 12;
    g.fillStyle = 'rgba(20,23,28,.85)';
    g.fillRect(tx - tw / 2, ty - 10, tw, 20);
    g.fillStyle = '#ffb74d'; g.fillText(label, tx, ty + 4);
  }
  // wall draw preview
  if (HP.wallPreview) {
    g.fillStyle = 'rgba(79,156,249,.55)';
    for (const k of HP.wallPreview) {
      const s = HP.parseWallKey(k);
      if (s.d === 'h') g.fillRect(s.x * C, s.y * C - 4, C, 8);
      else g.fillRect(s.x * C - 4, s.y * C, 8, C);
    }
    if (HP.wallPreview.length) {
      const n = HP.wallPreview.length;
      const last = HP.parseWallKey(HP.wallPreview[n - 1]);
      const lx = (last.d === 'h' ? last.x + 0.5 : last.x) * C;
      const ly = (last.d === 'v' ? last.y + 0.5 : last.y) * C - 14;
      const label = n + ' seg · ' + (n * 0.5).toFixed(1) + ' m';
      g.font = '600 13px "Segoe UI", sans-serif'; g.textAlign = 'center';
      const tw = g.measureText(label).width + 12;
      g.fillStyle = 'rgba(20,23,28,.85)';
      g.fillRect(lx - tw / 2, ly - 10, tw, 20);
      g.fillStyle = '#4f9cf9'; g.fillText(label, lx, ly + 4);
    }
  }
  // fence draw preview
  if (HP.fencePreview) {
    g.fillStyle = 'rgba(230,140,60,.55)';
    for (const k of HP.fencePreview) {
      const s = HP.parseWallKey(k);
      if (s.d === 'h') g.fillRect(s.x * C, s.y * C - 4, C, 8);
      else g.fillRect(s.x * C - 4, s.y * C, 8, C);
    }
    if (HP.fencePreview.length) {
      const n = HP.fencePreview.length;
      const last = HP.parseWallKey(HP.fencePreview[n - 1]);
      const lx = (last.d === 'h' ? last.x + 0.5 : last.x) * C;
      const ly = (last.d === 'v' ? last.y + 0.5 : last.y) * C - 14;
      const label = n + ' seg · ' + (n * 0.5).toFixed(1) + ' m';
      g.font = '600 13px "Segoe UI", sans-serif'; g.textAlign = 'center';
      const tw = g.measureText(label).width + 12;
      g.fillStyle = 'rgba(20,23,28,.85)';
      g.fillRect(lx - tw / 2, ly - 10, tw, 20);
      g.fillStyle = '#fb923c'; g.fillText(label, lx, ly + 4);
    }
  }
  // smart alignment guides & wall-clearance ticks while dragging/placing
  if (HP._dragGuides) {
    g.save();
    g.strokeStyle = 'rgba(46,95,232,.85)'; g.lineWidth = 1.4; g.setLineDash([4, 4]);
    for (const ln of HP._dragGuides) {
      g.beginPath();
      if (ln.axis === 'x') { g.moveTo(ln.pos, ln.a); g.lineTo(ln.pos, ln.b); }
      else { g.moveTo(ln.a, ln.pos); g.lineTo(ln.b, ln.pos); }
      g.stroke();
    }
    g.restore();
  }
  if (HP._dragClearances) {
    g.save();
    g.font = '700 10.5px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const c of HP._dragClearances) {
      g.strokeStyle = 'rgba(29,37,48,.55)'; g.lineWidth = 1.2; g.setLineDash([3, 3]);
      g.beginPath(); g.moveTo(c.x0, c.y0); g.lineTo(c.x1, c.y1); g.stroke();
      g.setLineDash([]);
      const lbl = c.m.toFixed(2) + 'm';
      const mx = (c.x0 + c.x1) / 2, my = (c.y0 + c.y1) / 2;
      const tw = g.measureText(lbl).width + 8;
      g.fillStyle = 'rgba(20,23,28,.82)';
      g.fillRect(mx - tw / 2, my - 8, tw, 16);
      g.fillStyle = '#f8fafc';
      g.fillText(lbl, mx, my);
    }
    g.restore();
  }
  // placement ghost
  if (HP.pending && HP.ghost) {
    const def = HP.pending.def;
    const pw = HP.pending.w || def.w, ph = HP.pending.h || def.h;
    const w = (HP.pending.rot % 2 === 0) ? pw : ph;
    const h = (HP.pending.rot % 2 === 0) ? ph : pw;
    const ok = HP.ghost.valid;
    g.fillStyle = ok ? 'rgba(90,200,120,.35)' : 'rgba(224,92,92,.4)';
    g.fillRect(HP.ghost.x * C, HP.ghost.y * C, w * C, h * C);
    g.strokeStyle = ok ? '#46a35e' : '#d33'; g.lineWidth = 2; g.setLineDash([6, 4]);
    g.strokeRect(HP.ghost.x * C, HP.ghost.y * C, w * C, h * C); g.setLineDash([]);
    const ghostItem = { type: def.id, x: HP.ghost.x, y: HP.ghost.y, rot: HP.pending.rot, v: HP.pending.v, w: HP.pending.w, h: HP.pending.h };
    if (HP.copyItemProps) HP.copyItemProps(HP.pending, ghostItem);
    HP.drawItem(g, ghostItem, ok ? 'ghost' : false);
    const dimLabel = (w * 0.5).toFixed(1) + '×' + (h * 0.5).toFixed(1) + 'm';
    g.save();
    g.font = '700 11px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const dtw = g.measureText(dimLabel).width + 10;
    const dx = (HP.ghost.x + w / 2) * C, dy = HP.ghost.y * C - 12;
    g.fillStyle = 'rgba(20,23,28,.86)';
    g.fillRect(dx - dtw / 2, dy - 8, dtw, 16);
    g.fillStyle = ok ? '#86efac' : '#fca5a5';
    g.fillText(dimLabel, dx, dy);
    g.restore();
  }
  // touch finger-lift crosshair guide
  if (HP._touchCrosshair) {
    const tc = HP._touchCrosshair;
    g.save();
    g.strokeStyle = 'rgba(46,95,232,.75)'; g.lineWidth = 1.5; g.setLineDash([3, 3]);
    g.beginPath(); g.moveTo(tc.fx, tc.fy); g.lineTo(tc.tx, tc.ty); g.stroke();
    g.setLineDash([]);
    g.fillStyle = 'rgba(46,95,232,.25)';
    g.beginPath(); g.arc(tc.fx, tc.fy, 5, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#2e5fe8'; g.lineWidth = 2;
    g.beginPath(); g.arc(tc.tx, tc.ty, 9, 0, Math.PI * 2); g.stroke();
    g.beginPath();
    g.moveTo(tc.tx - 13, tc.ty); g.lineTo(tc.tx - 5, tc.ty);
    g.moveTo(tc.tx + 5, tc.ty); g.lineTo(tc.tx + 13, tc.ty);
    g.moveTo(tc.tx, tc.ty - 13); g.lineTo(tc.tx, tc.ty - 5);
    g.moveTo(tc.tx, tc.ty + 5); g.lineTo(tc.tx, tc.ty + 13);
    g.stroke();
    g.restore();
  }
  // 2D Treehouse & Deck Blueprint guides when inside Structure Interior Editor
  if (HP.editingInterior && HP.editingInterior.item && HP.editingInterior.item.type === 'treehouse') {
    const inLvl = HP.editingInterior.interior;
    const ox = inLvl.ox || 1, oy = inLvl.oy || 1, rw = inLvl.rw || 6, rh = inLvl.rh || 6;
    const cc = inLvl.cabCols || Math.max(2, Math.round(rw * 0.72));
    const cr = inLvl.cabRows || Math.max(2, Math.round(rh * 0.66));
    const GW = HP.GRID_W * C, GH = HP.GRID_H * C;
    g.save();
    // Dim exterior margin around elevated deck platform
    g.fillStyle = 'rgba(15, 23, 42, 0.24)';
    g.fillRect(0, 0, GW, oy * C);
    g.fillRect(0, (oy + rh) * C, GW, GH - (oy + rh) * C);
    g.fillRect(0, oy * C, ox * C, rh * C);
    g.fillRect((ox + rw) * C, oy * C, GW - (ox + rw) * C, rh * C);

    // Highlight Cabin zone vs Terrace Deck border
    g.strokeStyle = '#f59e0b'; g.lineWidth = 2.5; g.setLineDash([7, 4]);
    g.strokeRect(ox * C, oy * C, rw * C, rh * C);
    g.strokeStyle = '#38bdf8'; g.lineWidth = 2; g.setLineDash([4, 3]);
    g.strokeRect(ox * C + 2, oy * C + 2, cc * C - 4, cr * C - 4);
    g.setLineDash([]);

    // Mark Stair Landing at front-right cell & Oak Limbs outside left/rear
    const sx = (ox + rw - 1) * C, sy = (oy + rh - 1) * C;
    g.fillStyle = 'rgba(56, 189, 248, 0.16)';
    g.fillRect(sx, sy, C, C);
    g.font = '600 9px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#0284c7';
    g.fillText('STAIRS', sx + C * 0.5, sy + C * 0.5);
    g.fillStyle = 'rgba(15, 23, 42, 0.75)';
    g.fillText('CABIN ROOM', (ox + cc * 0.5) * C, oy * C - 10);
    if (rh > cr) g.fillText('TERRACE DECK', (ox + rw * 0.45) * C, (oy + rh) * C + 10);
    g.restore();
  }
  // marquee box while box-selecting
  if (HP.marquee) {
    const m = HP.marquee;
    g.fillStyle = 'rgba(79,156,249,.12)'; g.fillRect(m.x0, m.y0, m.x1 - m.x0, m.y1 - m.y0);
    g.strokeStyle = '#4f9cf9'; g.lineWidth = 1.5; g.setLineDash([5, 4]);
    g.strokeRect(m.x0, m.y0, m.x1 - m.x0, m.y1 - m.y0); g.setLineDash([]);
  }
  // selection outline (marquee set or members of a connected group)
  if (HP.selected) {
    for (const m of HP.selSet()) {
      const f = HP.footprint(m);
      g.strokeStyle = '#4f9cf9'; g.lineWidth = 2; g.setLineDash([7, 5]);
      g.strokeRect(f.x * C - 3, f.y * C - 3, f.w * C + 6, f.h * C + 6);
      g.setLineDash([]);
    }
    const f = HP.footprint(HP.selected);
    g.fillStyle = '#4f9cf9';
    g.beginPath(); g.arc((f.x + f.w) * C - 3, f.y * C - 3, 6, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.font = 'bold 9px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('⟳', (f.x + f.w) * C - 3, f.y * C - 3);
  }
  // wall switch <-> ceiling light wiring lines & green-highlight pick boxes
  {
    const list = (HP.cur && HP.cur() && HP.cur().furniture) || [];
    const lp = HP.linkPick;
    const activeItem = (lp && lp.source) || HP.selected;
    const itemCenter = (it) => {
      const f = HP.footprint(it);
      let cx = (f.x + f.w / 2) * C, cy = (f.y + f.h / 2) * C;
      const d = HP.itemDef(it.type);
      if (d && d.hangs) {
        const hs = it.hang || HP.hangSide(it.type, it.x, it.y, it.rot);
        if (hs === 'n') cy -= C * 0.34; else if (hs === 's') cy += C * 0.34;
        else if (hs === 'w') cx -= C * 0.34; else if (hs === 'e') cx += C * 0.34;
      }
      return { x: cx, y: cy };
    };
    if (activeItem && (HP.isWallSwitch(activeItem) || (HP.isSwitchableLight && HP.isSwitchableLight(activeItem)))) {
      const pairs = [];
      if (HP.isWallSwitch(activeItem)) {
        for (const lt of HP.switchLinks(activeItem)) pairs.push([activeItem, lt]);
      } else {
        for (const sw of HP.lightSwitches(activeItem)) pairs.push([sw, activeItem]);
      }
      for (const [sw, lt] of pairs) {
        const a = itemCenter(sw), b = itemCenter(lt);
        g.save();
        g.strokeStyle = '#22c55e';
        g.lineWidth = 2.2;
        g.setLineDash([6, 4]);
        g.beginPath();
        g.moveTo(a.x, a.y);
        g.lineTo(b.x, b.y);
        g.stroke();
        g.setLineDash([]);
        g.fillStyle = '#22c55e';
        g.beginPath(); g.arc(a.x, a.y, 4, 0, 7); g.fill();
        g.beginPath(); g.arc(b.x, b.y, 4, 0, 7); g.fill();
        g.restore();
      }
    }
    if (lp && lp.source) {
      const src = list.find(f => f === lp.source || f.id === lp.source.id);
      if (src) {
        const sf = HP.footprint(src);
        g.save();
        g.strokeStyle = '#f59e0b';
        g.lineWidth = 2.8;
        g.strokeRect(sf.x * C - 4, sf.y * C - 4, sf.w * C + 8, sf.h * C + 8);
        const isTarget = lp.kind === 'pick-lights' ? (HP.isSwitchableLight || HP.isCeilingLight) : HP.isWallSwitch;
        const linkedSet = new Set(
          lp.kind === 'pick-lights'
            ? HP.switchLinks(src).map(x => x.id)
            : HP.lightSwitches(src).map(x => x.id)
        );
        for (const tgt of list) {
          if (!isTarget(tgt)) continue;
          const tf = HP.footprint(tgt);
          const tx = tf.x * C - 3, ty = tf.y * C - 3, tw = tf.w * C + 6, th = tf.h * C + 6;
          const linked = linkedSet.has(tgt.id);
          g.fillStyle = linked ? 'rgba(34, 197, 94, 0.30)' : 'rgba(34, 197, 94, 0.16)';
          g.fillRect(tx, ty, tw, th);
          g.strokeStyle = linked ? '#16a34a' : '#22c55e';
          g.lineWidth = linked ? 3 : 2.2;
          g.strokeRect(tx, ty, tw, th);
          const tag = linked ? 'LINKED ✓' : 'PICK';
          g.font = 'bold 9px "Segoe UI", sans-serif';
          const pillW = g.measureText(tag).width + 8;
          const bx = tx + tw / 2, by = ty - 7;
          g.fillStyle = linked ? '#15803d' : '#16a34a';
          g.beginPath();
          if (g.roundRect) g.roundRect(bx - pillW / 2, by - 6, pillW, 12, 3);
          else g.rect(bx - pillW / 2, by - 6, pillW, 12);
          g.fill();
          g.fillStyle = '#fff';
          g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillText(tag, bx, by);
        }
        g.restore();
      }
    }
  }
  // selection outline for door / window
  if (HP.selectedFeature) {
    const sf = HP.selectedFeature;
    const s = HP.parseWallKey(sf.k);
    const rec = HP.cur() && HP.cur().walls && HP.cur().walls[sf.k];
    if (rec && rec.f) {
      const isH = s.d === 'h';
      const x0 = (isH ? s.x : s.x - 0.25) * C - 2;
      const y0 = (isH ? s.y - 0.25 : s.y) * C - 2;
      const bw = (isH ? C : 0.5 * C) + 4;
      const bh = (isH ? 0.5 * C : C) + 4;
      g.strokeStyle = '#4f9cf9'; g.lineWidth = 2.5; g.setLineDash([5, 3]);
      g.strokeRect(x0, y0, bw, bh);
      g.setLineDash([]);
      const dir = insideDir(s);
      const badgeText = (rec.swing === 'out') ? 'OUTSIDE' : 'INSIDE';
      g.font = 'bold 9px "Segoe UI", sans-serif';
      const tw = g.measureText(badgeText).width + 8;
      const bx = isH ? (s.x + 0.5) * C : (s.x * C + dir * 14);
      const by = isH ? (s.y * C + dir * 14) : (s.y + 0.5) * C;
      g.fillStyle = 'rgba(20,23,28,0.85)';
      g.beginPath();
      if (g.roundRect) g.roundRect(bx - tw / 2, by - 7, tw, 14, 3);
      else g.rect(bx - tw / 2, by - 7, tw, 14);
      g.fill();
      g.fillStyle = rec.swing === 'out' ? '#ffb74d' : '#4f9cf9';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(badgeText, bx, by);
    }
  }
  // paint-wall hover highlight (shows exact Inside/Outside face before clicking)
  if (HP.wallHover && HP.wallHover.k) {
    const hw = HP.wallHover;
    const rec = HP.cur() && HP.cur().walls && HP.cur().walls[hw.k];
    if (rec) {
      const s = HP.parseWallKey(hw.k);
      const isH = s.d === 'h';
      const extSide = HP.wallExteriorSide ? HP.wallExteriorSide(hw.k) : null;
      const isOut = extSide && hw.side === extSide;
      const col = isOut ? '#f59e0b' : '#22c55e';
      g.save();
      g.fillStyle = isOut ? 'rgba(245, 158, 11, 0.36)' : 'rgba(34, 197, 94, 0.32)';
      g.strokeStyle = col;
      g.lineWidth = 2;
      if (isH) {
        const hy = hw.side === 'a' ? s.y * C - 0.30 * C : s.y * C;
        g.fillRect(s.x * C, hy, C, 0.30 * C);
        g.strokeRect(s.x * C, hy, C, 0.30 * C);
      } else {
        const hx = hw.side === 'a' ? s.x * C - 0.30 * C : s.x * C;
        g.fillRect(hx, s.y * C, 0.30 * C, C);
        g.strokeRect(hx, s.y * C, 0.30 * C, C);
      }
      const lbl = (HP.wallSideLabel ? HP.wallSideLabel(hw.k, hw.side) : hw.side).toUpperCase();
      g.font = 'bold 9px "Segoe UI", sans-serif';
      const tw = g.measureText(lbl).width + 8;
      const bx = isH ? (s.x + 0.5) * C : (hw.side === 'a' ? s.x * C - 0.30 * C - tw / 2 - 4 : s.x * C + 0.30 * C + tw / 2 + 4);
      const by = isH ? (hw.side === 'a' ? s.y * C - 0.30 * C - 9 : s.y * C + 0.30 * C + 9) : (s.y + 0.5) * C;
      g.fillStyle = 'rgba(20,23,28,0.88)';
      g.beginPath();
      if (g.roundRect) g.roundRect(bx - tw / 2, by - 7, tw, 14, 3);
      else g.rect(bx - tw / 2, by - 7, tw, 14);
      g.fill();
      g.fillStyle = col;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(lbl, bx, by);
      g.restore();
    }
  }
  // selection outline for regular wall
  if (HP.selectedWall) {
    const sw = HP.selectedWall;
    const s = HP.parseWallKey(sw.k);
    const rec = HP.cur() && HP.cur().walls && HP.cur().walls[sw.k];
    if (rec) {
      const isH = s.d === 'h';
      const x0 = (isH ? s.x : s.x - 0.25) * C - 2;
      const y0 = (isH ? s.y - 0.25 : s.y) * C - 2;
      const bw = (isH ? C : 0.5 * C) + 4;
      const bh = (isH ? 0.5 * C : C) + 4;
      const extSide = HP.wallExteriorSide ? HP.wallExteriorSide(sw.k) : null;
      const isOut = extSide && sw.side === extSide;
      const hiCol = isOut ? '#f59e0b' : '#22c55e';
      if (sw.side === 'a' || sw.side === 'b') {
        g.fillStyle = isOut ? 'rgba(245, 158, 11, 0.32)' : 'rgba(34, 197, 94, 0.28)';
        if (isH) {
          g.fillRect(s.x * C, sw.side === 'a' ? s.y * C - 0.25 * C - 1 : s.y * C, C, 0.25 * C + 1);
        } else {
          g.fillRect(sw.side === 'a' ? s.x * C - 0.25 * C - 1 : s.x * C, s.y * C, 0.25 * C + 1, C);
        }
      }
      g.strokeStyle = hiCol; g.lineWidth = 2.5; g.setLineDash([5, 3]);
      g.strokeRect(x0, y0, bw, bh);
      g.setLineDash([]);
      const sa = HP.wallSideStyle ? HP.wallSideStyle(rec, 'a') : (rec.sa || rec.style || 'plaster');
      const sb = HP.wallSideStyle ? HP.wallSideStyle(rec, 'b') : (rec.sb || rec.style || 'plaster');
      const activeSt = sw.side === 'a' ? sa : sw.side === 'b' ? sb : (sa === sb ? sa : sa + '/' + sb);
      const sideTag = HP.wallSideLabel ? HP.wallSideLabel(sw.k, sw.side).toUpperCase() : '';
      const badgeText = (sideTag ? sideTag + ' · ' : '') + activeSt.toUpperCase();
      g.font = 'bold 9px "Segoe UI", sans-serif';
      const tw = g.measureText(badgeText).width + 8;
      const bx = isH ? (s.x + 0.5) * C : (s.x * C + 0.25 * C + tw / 2 + 5);
      const by = isH ? (s.y * C - 0.25 * C - 9) : (s.y + 0.5) * C;
      g.fillStyle = 'rgba(20,23,28,0.85)';
      g.beginPath();
      if (g.roundRect) g.roundRect(bx - tw / 2, by - 7, tw, 14, 3);
      else g.rect(bx - tw / 2, by - 7, tw, 14);
      g.fill();
      g.fillStyle = hiCol;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(badgeText, bx, by);
    }
  }
  // invalid-move tint on dragged item
  // (item itself already moves; footprint overlap drawn via ghost only)
}

/* ================= MAIN LOOP ================= */
let lastT = 0;
function drawScaleBar(g, cam) {
  if (!cam || !cam.w || !cam.h || !cam.zoom || HP.playing) return;
  const pxPerMeter = HP.CELL * 2 * cam.zoom;
  const steps = [0.5, 1, 2, 5, 10, 20];
  let m = steps[0];
  for (const s of steps) {
    if (s * pxPerMeter >= 52 && s * pxPerMeter <= 140) { m = s; break; }
    if (s * pxPerMeter < 140) m = s;
  }
  const barW = m * pxPerMeter;
  const isCompact = typeof window !== 'undefined' && (
    window.innerWidth <= 820 ||
    window.innerHeight <= 500 ||
    (HP.graphics3d && HP.graphics3d.touch && window.innerHeight <= 540)
  );
  const dock = isCompact && typeof document !== 'undefined' && document.getElementById('touch-dock');
  const dockRect = dock && dock.getBoundingClientRect ? dock.getBoundingClientRect() : null;
  const cvRect = HP.canvas && HP.canvas.getBoundingClientRect ? HP.canvas.getBoundingClientRect() : null;
  const isDark = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark';
  const bx = 14;
  let dockOffset = isCompact ? 88 : 16;
  if (dockRect && dockRect.height > 0 && cvRect && cvRect.height > 0) {
    dockOffset = Math.max(16, Math.ceil(cvRect.bottom - dockRect.top) + 20);
  }
  const by = cam.h - dockOffset;
  g.save();
  g.fillStyle = isDark ? 'rgba(20,30,43,.88)' : 'rgba(251,250,245,.88)';
  g.strokeStyle = isDark ? 'rgba(148,163,184,.55)' : 'rgba(29,37,48,.85)';
  g.lineWidth = 1.5;
  const boxW = Math.round(barW + 22);
  g.beginPath();
  if (g.roundRect) g.roundRect(bx - 6, by - 18, boxW, 24, 6);
  else g.rect(bx - 6, by - 18, boxW, 24);
  g.fill(); g.stroke();
  const inkCol = isDark ? '#e6edf6' : '#1d2530';
  g.strokeStyle = inkCol; g.lineWidth = 2;
  g.beginPath();
  g.moveTo(bx, by - 5); g.lineTo(bx, by); g.lineTo(bx + barW, by); g.lineTo(bx + barW, by - 5);
  g.stroke();
  g.fillStyle = inkCol;
  g.font = '700 10.5px ui-monospace, Consolas, monospace';
  g.textAlign = 'center'; g.textBaseline = 'bottom';
  g.fillText(m + ' m', bx + barW / 2, by - 3);
  g.restore();
}

function frame(t) {
  const dt = Math.min(0.05, ((t || 0) - lastT) / 1000); lastT = t || 0;
  if (HP.in3D) {
    requestAnimationFrame(frame);
    return;
  }
  if (HP.playing) HP.tickPlayer(dt);
  if (staticDirty) rebuildStatic();
  if (HP.dirty) {
    /* Safari can change the wrap size without firing resize — re-check
       every painted frame or the backing store smears at the edges */
    const cw = Math.round(HP.canvas.clientWidth * dpr);
    const ch = Math.round(HP.canvas.clientHeight * dpr);
    if (HP.canvas.width !== cw || HP.canvas.height !== ch) {
      HP.canvas.width = cw; HP.canvas.height = ch;
    }
    if ((HP.camera.zoom || 1) <= 1.8 && (dynDirty || lastDynLevel !== (HP.state ? HP.state.level : 0))) {
      rebuildDyn();
    }
    const ctx = HP.ctx, w = HP.canvas.clientWidth, h = HP.canvas.clientHeight;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = HP.shade(HP.state.bg || '#aebfa0', 0.82);   // far grass
    ctx.fillRect(0, 0, w, h);
    const cam = { x: HP.camera.x, y: HP.camera.y, zoom: HP.camera.zoom, w, h };
    HP.renderAll(ctx, cam, staticLayer);
    if (HP.positionFloatBar && !HP.playing) HP.positionFloatBar();
    HP.dirty = false;
  }
  requestAnimationFrame(frame);
}

/* shared renderer: blits cached static + dynamic layers, or viewport-culled direct draw.
   In export mode draws static content directly (no cache needed). */
HP.renderAll = function (g, cam, layer) {
  const C = HP.CELL;
  g.save();
  g.translate(cam.w / 2, cam.h / 2);
  g.scale(cam.zoom, cam.zoom);
  g.translate(-cam.x, -cam.y);
  if (layer && !cam.export) {
    g.drawImage(layer, -MARGIN * C, -MARGIN * C,
      layer.width / staticScale, layer.height / staticScale);
  } else {
    drawGround(g); drawFloors(g); drawLabels(g); drawWalls(g); drawFences(g);
  }
  if (dynLayer && !cam.export && (cam.zoom || 1) <= 1.8 && !dynDirty && lastDynLevel === (HP.state ? HP.state.level : 0)) {
    g.drawImage(dynLayer, -MARGIN * C, -MARGIN * C,
      dynLayer.width / dynScale, dynLayer.height / dynScale);
  } else {
    const pad = C * 4;
    const vb = (cam && !cam.export && cam.w && cam.zoom) ? {
      x0: cam.x - cam.w / (2 * cam.zoom) - pad,
      y0: cam.y - cam.h / (2 * cam.zoom) - pad,
      x1: cam.x + cam.w / (2 * cam.zoom) + pad,
      y1: cam.y + cam.h / (2 * cam.zoom) + pad
    } : null;
    drawDoors(g, vb);
    drawWindows(g, vb);
    drawLights(g, vb);
    drawItems(g, vb);
  }
  if (!cam.export) drawOverlays(g);
  g.restore();
  if (!cam.export) drawScaleBar(g, cam);
};

/* ================= BOOT ================= */
function boot() {
  HP.canvas = document.getElementById('view');
  HP.ctx = HP.canvas.getContext('2d');
  function resize() {
    const touchUI = (HP.graphics3d && HP.graphics3d.touch) || (typeof matchMedia === 'function' && matchMedia('(pointer:coarse)').matches);
    dpr = Math.min(window.devicePixelRatio || 1, touchUI ? 1.5 : 2);   // cap mobile/tablet & 3x retina canvas memory
    HP.canvas.width = HP.canvas.clientWidth * dpr;
    HP.canvas.height = HP.canvas.clientHeight * dpr;
    HP.markDirty();
  }
  window.addEventListener('resize', resize);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', resize);
  resize();

  if (!HP.loadState()) {
    if (HP.DEFAULT_HOUSE && HP.DEFAULT_HOUSE.state) {
      HP.state = HP.migrate(JSON.parse(JSON.stringify(HP.DEFAULT_HOUSE.state)));
      HP.nextId = HP.DEFAULT_HOUSE.nextId || HP.maxFurnitureId() + 1;
    } else {
      HP.state = HP.migrate(HP.PRESETS[0].build());   // first run → fallback preset
    }
  }
  HP.nextId = Math.max(HP.nextId, HP.maxFurnitureId() + 1);

  // fit camera to the grid
  const fit = Math.min(HP.canvas.clientWidth / (HP.GRID_W * HP.CELL + 120),
                       HP.canvas.clientHeight / (HP.GRID_H * HP.CELL + 160));
  HP.camera.zoom = Math.max(HP.MIN_ZOOM, Math.min(1.2, fit));

  HP.initUI();
  HP.initInput();
  HP.initWalk();
  if (typeof requestIdleCallback !== 'undefined') {
    requestIdleCallback(() => { if (HP.preloadFloorTextures) HP.preloadFloorTextures(); });
  } else {
    setTimeout(() => { if (HP.preloadFloorTextures) HP.preloadFloorTextures(); }, 500);
  }
  const isPhone = typeof window !== 'undefined' && (
    window.innerWidth <= 820 || window.innerHeight <= 500 ||
    (HP.graphics3d && HP.graphics3d.touch && window.innerHeight <= 540)
  );
  HP.status(isPhone
    ? 'Tap Catalog below to place items, or pick a tool on the right.'
    : 'Welcome! Pick furniture on the left, or tap New for another house.', false);
  requestAnimationFrame(frame);
}

document.addEventListener('DOMContentLoaded', boot);
})();
