// Smoke test: loads non-DOM game logic into Node and exercises it.
// Run:  ELECTRON_RUN_AS_NODE=1 Devin.exe test-smoke.js
const fs = require('fs'), path = require('path');
globalThis.window = globalThis;
globalThis.document = { getElementById: () => null, createElement: () => { throw new Error('no canvas'); } };
const store = {};
globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => store[k] = v, removeItem: k => delete store[k] };
globalThis.requestAnimationFrame = () => {};

async function main() {
for (const f of ['grid.js', 'catalog.js', 'sprites.js', 'rooms.js', 'tools.js', 'presets.js', 'save.js', 'walk.js'])
  eval(fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8'));
// UI functions live in ui.js (DOM-bound) — stub them for the logic test
HP.refreshContext = () => {}; HP.status = () => {}; HP.updateUndoButtons = () => {};
HP.updateFloorUI = () => {};

let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) { pass++; } else { fail++; console.log('FAIL:', name); } };
const load = (st) => { HP.state = HP.migrate(st); HP.regions = null; };

// --- preset builds ---
for (const p of HP.PRESETS) {
  const s = p.build();
  t(p.id + ' builds', s && (s.walls || s.levels));
}

// --- cozy apartment regions ---
load(HP.PRESETS.find(p => p.id === 'cozy').build());
t('levels model', Array.isArray(HP.state.levels) && HP.cur().walls);
let { regionOf, regions } = HP.computeRegions();
t('cozy has 4 rooms', regions.length === 4);
t('cozy outside marked', regionOf[0] === -1);
const names = regions.map(r => r.name).sort();
t('room names found', names.join() === 'BWC,LIVING / KITCHEN,OFFICE,SUITE');
const total = regions.reduce((a, r) => a + r.m2, 0);
t('cozy area ~120m2', Math.abs(total - 120) < 2);

// --- walls block flood fill ---
t('wall separates rooms', regionOf[14 * HP.GRID_W + 30] !== regionOf[14 * HP.GRID_W + 36]);

// --- family house ---
load(HP.PRESETS[1].build());
({ regionOf, regions } = HP.computeRegions());
t('family has 4 rooms', regions.length === 4);

// --- duplex: 2 floors ---
load(HP.PRESETS.find(p => p.id === 'duplex').build());
t('duplex has 2 levels', HP.state.levels.length === 2);
t('duplex floor0 rooms', HP.computeRegions().regions.length === 4);
HP.setLevel(1);
t('duplex floor1 rooms', HP.computeRegions().regions.length === 4);
t('floor1 has furniture', HP.cur().furniture.length > 0);
HP.setLevel(0);

// --- label anchors inside own region ---
for (const preset of HP.PRESETS) {
  load(preset.build());
  for (let li = 0; li < HP.state.levels.length; li++) {
    HP.state.level = li; HP.regions = null;
    const { regionOf: ro, regions: rs } = HP.computeRegions();
    for (const r of rs) {
      const lx = Math.floor(r.lx / HP.CELL), ly = Math.floor(r.ly / HP.CELL);
      t(preset.id + ' L' + li + ' label inside region ' + r.id, ro[ly * HP.GRID_W + lx] === r.id);
    }
  }
  HP.state.level = 0;
}

// --- furniture placement ---
load(HP.newLevel ? HP.newState() : null);
t('canPlace empty ok', HP.canPlace('bedQueen', 10, 10, 0));
HP.cur().furniture.push({ id: 1, type: 'bedQueen', x: 10, y: 10, rot: 0, v: 0 });
t('overlap rejected', !HP.canPlace('sofa3', 11, 11, 0));
t('adjacent ok', HP.canPlace('sofa3', 14, 10, 0));
t('out of bounds rejected', !HP.canPlace('sofa3', 62, 10, 0));
t('itemAt finds bed', HP.itemAt(11, 11)?.type === 'bedQueen');
t('itemAt misses empty', HP.itemAt(20, 20) === null);

// --- wall blocks furniture ---
HP.cur().walls['v,20,20'] = { f: null };
t('wall blocks placement', !HP.canPlace('counter', 19, 20, 0));   // 2×1 spanning the wall
t('wall flush ok', HP.canPlace('counter', 20, 20, 0) === false || HP.canPlace('counter', 18, 19, 0));

// --- door clearance ---
HP.cur().walls = {};
HP.cur().walls['h,30,30'] = { f: 'door' };
t('door blocks in front', !HP.canPlace('nightstand', 30, 30, 0));
t('away from door ok', HP.canPlace('nightstand', 32, 30, 0));

// --- wall segments ---
t('h segments', HP.segmentsBetween({ x: 5, y: 5 }, { x: 9, y: 5 })[0] === 'h,5,5');
t('v segments', HP.segmentsBetween({ x: 5, y: 5 }, { x: 5, y: 2 }).length === 3);
t('diagonal locks axis', HP.segmentsBetween({ x: 5, y: 5 }, { x: 9, y: 8 }).length === 4);
t('nearestWallSeg', HP.nearestWallSeg(30.5 * HP.CELL, 30.1 * HP.CELL, 0.8) === 'h,30,30');

// --- undo/redo ---
load(HP.newState());
HP.cur().furniture.push({ id: 1, type: 'chair', x: 5, y: 5, rot: 0, v: 0 });
HP.pushUndo();
HP.cur().furniture.pop();
t('undo restores', HP.cur().furniture.length === 0 && (HP.undo(), HP.cur().furniture.length === 1));
t('redo applies', (HP.redo(), HP.cur().furniture.length === 0));

// --- add level requires stairs, then copies exterior shell ---
load(HP.PRESETS[0].build());                     // cozy has no stairs
HP.showDialog = null;
HP.addLevel();
t('addLevel rejected without stairs', HP.state.levels.length === 1);
const w0 = Object.keys(HP.cur().walls).length;
HP.cur().furniture.push({ id: 50, type: 'stairs', x: 24, y: 15, rot: 0, v: 0 });
HP.addLevel();
t('level added with stairs', HP.state.levels.length === 2 && HP.state.level === 1);
t('shell copied', Object.keys(HP.cur().walls).length > 0 && Object.keys(HP.cur().walls).length < w0);
HP.setLevel(0);

// --- stairs are walkable + travel between floors ---
t('stairs def walkable', HP.itemDef('stairs').walkable === true);
load(HP.PRESETS.find(p => p.id === 'duplex').build());
HP.player = { x: 39 * HP.CELL, y: 17 * HP.CELL, angle: 0 };   // on L0 stairs footprint
HP.travelFloor(1);
t('travel up lands on L1 stairs', HP.state.level === 1 &&
  Math.abs(HP.player.x - 39.5 * HP.CELL) < HP.CELL && Math.abs(HP.player.y - 17.5 * HP.CELL) < HP.CELL * 2);
HP.travelFloor(-1);
t('travel back down', HP.state.level === 0);

// --- furniture resize ---
load(HP.newState());                                // empty level — no walls to block
const ri = { id: 7, type: 'coffeeR', x: 10, y: 10, rot: 0, v: 0 };
HP.cur().furniture.push(ri);
HP.resizeItem(ri, 1, 0);
t('resize grows', HP.footprint(ri).w === 3 && ri.w === 3);
HP.resizeItem(ri, -1, 0);
t('resize back to default', !ri.w && HP.footprint(ri).w === 2);
ri.rot = 1;
HP.resizeItem(ri, 1, 0);
t('rotated resize maps axes', HP.footprint(ri).w === 2 && ri.h === 2);
HP.saveState();
await new Promise(r => setTimeout(r, 400));
const savedSz = JSON.parse(localStorage.getItem('homeplanner_save_v1')).state.levels[0].furniture[0];
t('size persists in save', savedSz.w === 2 && savedSz.h === 2);

// --- connected groups act as one piece ---
load(HP.newState());
const ga = { id: 1, type: 'modseat', x: 5, y: 5, rot: 0, v: 0 };
const gb = { id: 2, type: 'modseat', x: 7, y: 5, rot: 0, v: 0 };
const gc = { id: 3, type: 'chair', x: 20, y: 20, rot: 0, v: 0 };
HP.cur().furniture.push(ga, gb, gc);
HP.selected = ga;
HP.connectSelected();
t('adjacent pieces connect', ga.g === gb.g && HP.groupOf(ga).length === 2 && !gc.g);
const gd = { id: 4, type: 'modseat', x: 9, y: 5, rot: 0, v: 0 };   // touches gb, not ga
HP.cur().furniture.push(gd);
HP.connectSelected();
t('connection is transitive (a-b-c)', HP.groupOf(ga).length === 3 && gd.g === ga.g);
HP.disconnectSelected();
t('disconnect frees one, keeps rest', !ga.g && !!gb.g && gb.g === gd.g);
gb.g = gd.g = undefined;                                // clean slate for reconnect test
HP.connectSelected();
HP.selected = ga;
HP.rotateActive();
t('group rotates together', ga.rot === 1 && gb.rot === 1 && gd.rot === 1);
// group metadata survives a save/load round trip
const gsnap = HP.snap();
HP.state = HP.migrate(JSON.parse(gsnap));
const rga = HP.cur().furniture.find(f => f.id === 1);
t('group id survives save/load', !!rga.g && HP.groupOf(rga).length === 3);
HP.deleteSelected();
t('delete removes whole group', HP.cur().furniture.length === 1 && HP.cur().furniture[0].type === 'chair');
// modular pieces auto-connect when placed touching
load(HP.newState());
const ma = { id: 1, type: 'modseat', x: 5, y: 5, rot: 0, v: 0 };
const mb = { id: 2, type: 'modseat', x: 7, y: 5, rot: 0, v: 0 };
HP.cur().furniture.push(ma, mb);
HP.autoConnect(mb);
t('modular pieces auto-connect on touch', ma.g && ma.g === mb.g);
const mc = { id: 3, type: 'chair', x: 5, y: 9, rot: 0, v: 0 };
HP.cur().furniture.push(mc);
HP.autoConnect(mc);
t('non-modular never auto-connects', !mc.g);

// --- save/load (levels survive) ---
load(HP.PRESETS.find(p => p.id === 'duplex').build());
HP.nextId = 99;
HP.saveState();
await new Promise(r => setTimeout(r, 400));
HP.state = HP.newState();
t('loadState restores levels', HP.loadState() && HP.state.levels.length === 2 && HP.nextId === 99);

// --- wall-hung items ---
load(HP.newState());
HP.cur().walls['h,10,11'] = { f: null };            // wall = north edge of cell (10,11)
t('hangSide finds wall', HP.hangSide('wallart', 10, 11, 0) === 'n');
t('hangSide null away from walls', HP.hangSide('wallart', 20, 20, 0) === null);
t('hangs needs wall', !HP.canPlace('wallart', 20, 20, 0));
t('hangs places on wall', HP.canPlace('wallart', 10, 11, 0));
HP.cur().furniture.push({ id: 1, type: 'sofa3', x: 9, y: 11, rot: 0, v: 0 });
t('art hangs above furniture', HP.canPlace('wallart', 10, 11, 0));
HP.cur().furniture.push({ id: 2, type: 'wallart', x: 10, y: 11, rot: 0, v: 0, hang: 'n' });
t('art cannot stack on art', !HP.canPlace('artabstract', 10, 11, 0));
t('normal item still blocked by sofa', !HP.canPlace('chair', 10, 11, 0));

// --- plot sizes ---
load(HP.newEmpty(96, 60));
t('newEmpty stores size', HP.state.w === 96 && HP.state.h === 60);
HP.applyGridSize();
t('applyGridSize swaps constants', HP.GRID_W === 96 && HP.GRID_H === 60);
t('cellIn uses new bounds', HP.cellIn(95, 59) && !HP.cellIn(96, 60));
t('canPlace respects new bounds', HP.canPlace('bedQueen', 90, 55, 0) && !HP.canPlace('bedQueen', 97, 55, 0));
const m = HP.migrate({ walls: {}, floors: {}, fences: {}, roomNames: {}, furniture: [] });
t('migrate defaults plot size', m.w === 64 && m.h === 44);

// --- wall painting (per-room interior faces & per-side brush) ---
load(HP.PRESETS[0].build());
const rs0 = HP.computeRegions().regions;
const rm0 = rs0[0];
const paintedCount = HP.paintRoomWalls(rm0, '#9cb29b');
t('paintRoomWalls paints bounding faces', paintedCount > 4 && HP.roomWallColor(rm0) === '#9cb29b');
const [rx0, ry0] = rm0.cells[0];
const nw = HP.cur().walls[HP.wallKey('h', rx0, ry0)];
if (nw) t('room paint sets interior face only', nw.cb === '#9cb29b' && !nw.ca);
HP.paintRoomWalls(rm0, '');
t('paintRoomWalls reset clears colour', HP.roomWallColor(rm0) === '');

// --- exterior wall editing (clicking outside, room exterior scope, all-exterior, Paint Wall lock) ---
load(HP.PRESETS[0].build());
const rs1 = HP.computeRegions().regions;
const rm1 = rs1[0];
// Find an exterior horizontal wall segment of rm1 with no furniture blocking its inside cell
let extK = null, extS = null, intS = null;
for (const k in HP.cur().walls) {
  const es = HP.wallExteriorSide(k);
  if (es && k.startsWith('h,') && !HP.cur().walls[k].f) {
    const s = HP.parseWallKey(k);
    const inCy = es === 'a' ? s.y : s.y - 1;
    if (!HP.itemAt(s.x, inCy, (s.x + 0.5) * HP.CELL, (inCy + 0.5) * HP.CELL)) {
      extK = k; extS = es; intS = HP.wallInteriorSide(k); break;
    }
  }
}
t('found exterior horizontal wall', !!extK && !!extS && !!intS && extS !== intS);
const extSeg = HP.parseWallKey(extK);
// Clicking on the outside face of an exterior wall in Select tool must select the OUTSIDE side
const clickOutY = (extSeg.y + (extS === 'a' ? -0.2 : 0.2)) * HP.CELL;
const clickInY = (extSeg.y + (intS === 'a' ? -0.2 : 0.2)) * HP.CELL;
const outCy = extS === 'a' ? extSeg.y - 1 : extSeg.y;
const inCy = intS === 'a' ? extSeg.y - 1 : extSeg.y;
const clickX = (extSeg.x + 0.5) * HP.CELL;
HP.tools.select.down({ wx: clickX, wy: clickOutY, cx: extSeg.x, cy: outCy, fx: extSeg.x, fy: outCy, sx: 0, sy: 0 });
t('clicking outside of exterior wall selects outside side', HP.selectedWall && HP.selectedWall.side === extS);
HP.tools.select.down({ wx: clickX, wy: clickInY, cx: extSeg.x, cy: inCy, fx: extSeg.x, fy: inCy, sx: 0, sy: 0 });
t('clicking inside of exterior wall selects inside side', HP.selectedWall && HP.selectedWall.side === intS);

// setExteriorWallStyle changes ONLY outside face, keeping inside plaster untouched
HP.setExteriorWallStyle('brick', { resetPaint: true });
const extW = HP.cur().walls[extK];
t('setExteriorWallStyle updates outside face to brick', HP.wallSideStyle(extW, extS) === 'brick');
t('setExteriorWallStyle keeps inside face plaster', HP.wallSideStyle(extW, intS) === 'plaster');

// setRoomWallStyle with 'exterior' updates ONLY outside face of that room, leaving interior partitions untouched
HP.setExteriorWallStyle('plaster', { resetPaint: true });
HP.setRoomWallStyle(rm1, 'stone', 'exterior', { resetPaint: true });
let rmExtChanged = 0, rmIntChanged = 0;
HP.forEachRoomWallEdge(rm1, (k, side, w) => {
  if (HP.wallSideStyle(w, side) === 'stone') rmIntChanged++;
});
HP.forEachRoomWallEdge(rm1, (k, side, w) => {
  if (HP.wallSideStyle(w, side) === 'stone') rmExtChanged++;
}, 'exterior');
t('room exterior scope leaves inside walls untouched', rmIntChanged === 0 && rmExtChanged > 0);

// wallRunSegments returns continuous exterior wall line without crossing inside
const run = HP.wallRunSegments(extK, extS);
t('wallRunSegments collects exterior line', run.length >= 2 && run.every(item => HP.wallExteriorSide(item.k) === extS));

// Paint Wall tool locks to exterior when drag starts outside, even if cursor drifts slightly inside
HP.setExteriorWallStyle('plaster', { resetPaint: true });
HP.wallMode = 'wall';
HP.wallStyle = 'brick';
HP.wallColor = '';
HP.wallBrushWhat = 'style';
HP.tools.wall.down({ wx: clickX, wy: clickOutY, cx: extSeg.x, cy: extSeg.y });
// Drag to next segment while drifting across centerline toward inside
const nextX = (extSeg.x + 1.5) * HP.CELL;
const nextK = HP.wallKey('h', extSeg.x + 1, extSeg.y);
if (HP.cur().walls[nextK] && HP.wallExteriorSide(nextK) === extS) {
  HP.tools.wall.move({ wx: nextX, wy: clickInY, cx: extSeg.x + 1, cy: extSeg.y });
  HP.tools.wall.up();
  const nw2 = HP.cur().walls[nextK];
  t('Paint Wall drag locked to exterior applies brick outside only',
    HP.wallSideStyle(nw2, extS) === 'brick' && HP.wallSideStyle(nw2, intS) === 'plaster');
} else {
  HP.tools.wall.up();
}

// --- co-op version check (sync.js) ---
const mkEl = () => ({ innerHTML: '', textContent: '', value: '', classList: { toggle: () => {}, add: () => {}, remove: () => {} }, style: {} });
globalThis.document.querySelector = () => mkEl();
globalThis.sessionStorage = { setItem: () => {}, removeItem: () => {}, getItem: () => null };
globalThis.window.addEventListener = () => {};
globalThis.location = { search: '', origin: 'http://localhost', pathname: '/' };
let mockPeerInstance = null;
globalThis.Peer = function (id) {
  const handlers = {};
  this.id = id || 'peer-local';
  this.open = true;
  this.destroyed = false;
  this.on = (ev, fn) => { handlers[ev] = fn; };
  this.emit = (ev, arg) => { if (handlers[ev]) handlers[ev](arg); };
  this.destroy = () => { this.destroyed = true; };
  this.connect = () => mockPeerInstance._conn;
  mockPeerInstance = this;
};
eval(fs.readFileSync(path.join(__dirname, '..', 'src', 'sync.js'), 'utf8'));
const mkMockConn = (pid) => {
  const handlers = {}, sent = [];
  let closed = false;
  return {
    peer: pid || 'peer-remote',
    get open() { return !closed; },
    sent,
    get closed() { return closed; },
    on: (ev, fn) => { handlers[ev] = fn; },
    emit: (ev, arg) => handlers[ev] && handlers[ev](arg),
    send: (msg) => sent.push(msg),
    close: () => { closed = true; if (handlers.close) handlers.close(); }
  };
};
load(HP.PRESETS[0].build());
const origBg = HP.state.bg;
HP.showDialog = null;
HP.coop.host('TEST');
mockPeerInstance.emit('open');
// 1. Mismatched version peer must be rejected and NOT receive state
const badConn = mkMockConn('peer-bad');
mockPeerInstance.emit('connection', badConn);
badConn.emit('open');
await badConn.emit('data', { t: 'state', rev: 1, origin: 'peer-bad', state: { levels: [], bg: '#000000' } });
t('unverified peer state ignored before hello', HP.state.bg === origBg);
await badConn.emit('data', { t: 'hello', name: 'OldBob', ver: '1.3.0' });
t('mismatched version rejected with ver_mismatch and no state sent',
  badConn.sent.some(m => m.t === 'ver_mismatch') && !badConn.sent.some(m => m.t === 'state') && HP.coop.online() === 0);
// 2. Legacy peer with no ver field must also be rejected
const legacyConn = mkMockConn('peer-legacy');
mockPeerInstance.emit('connection', legacyConn);
legacyConn.emit('open');
await legacyConn.emit('data', { t: 'hello', name: 'Legacy' });
t('legacy peer without version rejected',
  legacyConn.sent.some(m => m.t === 'ver_mismatch') && !legacyConn.sent.some(m => m.t === 'state') && HP.coop.online() === 0);
// 3. Matching version peer connects cleanly and receives state
const okConn = mkMockConn('peer-ok');
mockPeerInstance.emit('connection', okConn);
okConn.emit('open');
const myVer = String(HP.VERSION || '').replace(/^v/i, '');
await okConn.emit('data', { t: 'hello', name: 'MatchSam', ver: myVer });
await new Promise(r => setTimeout(r, 20));
t('matching version peer accepted and receives state',
  okConn._verified === true && okConn.sent.some(m => m.t === 'state' || m.t === 'z') && HP.coop.online() === 1);
HP.coop.leave();
await new Promise(r => setTimeout(r, 150));

// --- 3D culling: multi-floor upstairs occlusion & instanced bounds ---
{
  const vm = require('vm'), THREE = require('../lib/three.min.js');
  const ctx = {
    THREE, console, devicePixelRatio: 1, innerWidth: 1024, innerHeight: 768,
    navigator: { hardwareConcurrency: 8, deviceMemory: 8 },
    matchMedia: () => ({ matches: false }), addEventListener() {},
    localStorage: { getItem: () => null, setItem() {} },
    document: { hidden: false, createElement: () => ({}), getElementById: () => null },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const f of ['grid', 'catalog', 'graphics3d', 'cull3d', 'furniture3d'])
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', f + '.js'), 'utf8'), ctx);
  ctx.HP.graphics3d.init({ setPixelRatio() {}, capabilities: {} }, () => {});
  const V = ctx.HP.cull3d, C = ctx.HP.CELL;
  V.reset();

  // Floor 0 enclosed room + exterior yard tiles, Floor 1 enclosed room (10..20, 10..20)
  const lvl0Walls = {}, lvl1Walls = {};
  for (let i = 10; i < 20; i++) {
    lvl1Walls['h,' + i + ',10'] = {}; lvl1Walls['h,' + i + ',20'] = {};
    lvl1Walls['v,10,' + i] = {}; lvl1Walls['v,20,' + i] = {};
  }
  const gw = ctx.HP.GRID_W, gh = ctx.HP.GRID_H;
  const cm0 = new Uint8Array(gw * gh);
  for (let y = 10; y < 20; y++) for (let x = 10; x < 20; x++) cm0[y * gw + x] = 1;
  V.setWalls([{ walls: lvl0Walls }, { walls: lvl1Walls }], []);
  V.setCeilings([cm0, new Uint8Array(gw * gh)], [[], []]);

  const f0Inside = { visible: false }, f0Outside = { visible: false }, f1Inside = { visible: false };
  const f0Floor = { visible: false }, f0YardFloor = { visible: false }, f1Floor = { visible: false };
  V.add(f0Inside, 12 * C, 12 * C, 13 * C, 13 * C, { lvlIdx: 0 });
  V.add(f0Outside, 35 * C, 35 * C, 36 * C, 36 * C, { lvlIdx: 0 });
  V.add(f1Inside, 14 * C, 14 * C, 15 * C, 15 * C, { lvlIdx: 1 });
  V.add(f0Floor, 12 * C, 12 * C, 13 * C, 13 * C, { lvlIdx: 0, isFloor: true });
  V.add(f0YardFloor, 30 * C, 14 * C, 31 * C, 15 * C, { lvlIdx: 0, isFloor: true });
  V.add(f1Floor, 14 * C, 14 * C, 15 * C, 15 * C, { lvlIdx: 1, isFloor: true });

  // Enclosed upstairs hallway/room -> Floor 0 hidden
  V.update(15 * C, 15 * C, true, 1);
  t('enclosed upstairs shows Floor 1 and hides enclosed Floor 0 & blocked yard',
    f1Inside.visible && f1Floor.visible && !f0Inside.visible && !f0Outside.visible && !f0Floor.visible);

  // Add an east window on Floor 1 looking toward x=35..36 -> visible yard shows, blocked north side stays hidden
  const f0NorthBlocked = { visible: false }, f0EastYard = { visible: false };
  V.add(f0NorthBlocked, 15 * C, 2 * C, 16 * C, 3 * C, { lvlIdx: 0 });
  V.add(f0EastYard, 30 * C, 14 * C, 31 * C, 15 * C, { lvlIdx: 0 });
  lvl1Walls['v,20,14'] = { f: 'window' };
  V.setWalls([{ walls: lvl0Walls }, { walls: lvl1Walls }], []);
  V.setCeilings([cm0, new Uint8Array(gw * gh)], [[], []]);
  V.update(15 * C, 15 * C, true, 1);
  t('upstairs window shows yard & yard floor through window while keeping blocked Floor 0 side hidden',
    f0EastYard.visible && f0YardFloor.visible && !f0NorthBlocked.visible);

  // Stair hole visible -> Floor 0 and its floor tiles stay visible
  V.setCeilings([cm0, new Uint8Array(gw * gh)], [[], [16 * gw + 15]]);
  V.update(15 * C, 15 * C, true, 1);
  t('visible stair opening keeps Floor 0 interior & floor tiles visible from upstairs',
    f0Inside.visible && f0Floor.visible);

  // Elevated outdoors (e.g. treehouse, camFloor=1) -> ground-level terrain/floor tiles remain visible
  V.update(35 * C, 35 * C, true, 1);
  t('elevated outdoors keeps Floor 0 terrain/floor tiles visible',
    f0YardFloor.visible);

  // Downstairs (camFloor=0) -> upper-floor Floor 1 slabs remain culled
  V.update(15 * C, 15 * C, true, 0);
  t('downstairs culls upper-level floor slabs',
    !f1Floor.visible);

  // Instanced foliage furniture chunks have per-tile bounds and frustumCulled=true
  const fg = new THREE.Group();
  const builder = ctx.HP.furniture3d.builder(fg);
  const hDef = ctx.HP.itemDef('hedge');
  const hIt1 = { type: 'hedge', x: 5, y: 5, rot: 0, _levelIdx: 0 };
  const hIt2 = { type: 'hedge', x: 5, y: 5, rot: 0, _levelIdx: 1 };
  builder.add(hIt1, hDef, ctx.HP.footprint(hIt1), 20, 0);
  builder.add(hIt2, hDef, ctx.HP.footprint(hIt2), 20, 1);
  builder.finish();
  const instMeshes = fg.children.filter(c => c.isInstancedMesh);
  t('instanced furniture chunks enable frustumCulled with valid bounds',
    instMeshes.length > 0 && instMeshes.every(m => m.frustumCulled && m.geometry.boundingSphere && m.geometry.boundingSphere.radius > 0));

  // FOV-cone raycast hides objects behind the camera POV even outdoors
  V.reset();
  V.setWalls([{ walls: {} }], []);
  const aheadObj = { visible: false }, behindObj = { visible: false };
  V.add(aheadObj, 30 * C, 5 * C, 31 * C, 6 * C, { lvlIdx: 0 });
  V.add(behindObj, 30 * C, 50 * C, 31 * C, 51 * C, { lvlIdx: 0 });
  const cam = new THREE.PerspectiveCamera(65, 16 / 9, 0.5, 2000);
  cam.position.set(30 * C, 38, 25 * C);
  cam.lookAt(30 * C, 38, 0);
  cam.updateMatrixWorld();
  ctx.HP.world3d = { camera: cam, renderer: { shadowMap: { enabled: false } } };
  V.update(30 * C, 25 * C, true, 0);
  t('FOV-cone culling shows ahead object and hides behind-camera object outdoors',
    aheadObj.visible && !behindObj.visible);

  // Mobile High keeps crisp >= 1.25 minDpr; Balanced DRS scales down toward 1.0 on low FPS
  const prevTouch = ctx.HP.graphics3d.touch;
  let lastDpr = 0;
  ctx.HP.graphics3d.touch = true;
  ctx.matchMedia = q => ({ matches: q.includes('coarse') });
  ctx.navigator.userAgent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)';
  ctx.HP.graphics3d.init({ setPixelRatio: v => { lastDpr = v; }, capabilities: {} }, () => {});
  ctx.HP.graphics3d.setQuality('high');
  for (let i = 0; i < 20; i++) ctx.HP.graphics3d.sample(35, 0.5);
  t('mobile High DRS never drops below crisp 1.25 DPR',
    lastDpr >= 1.25 && lastDpr < 1.5);
  ctx.HP.graphics3d.setQuality('medium');
  for (let i = 0; i < 20; i++) ctx.HP.graphics3d.sample(45, 0.5);
  t('mobile Balanced DRS scales down toward 1.0 when FPS is below 48',
    lastDpr >= 1.0 && lastDpr < 1.5);
  ctx.HP.graphics3d.touch = prevTouch;

  // Indoor ceiling occlusion channel (t.b) & patched shader sunlight/IBL suppression
  V.reset();
  V.setWalls([{ walls: {} }, { walls: {} }], []);
  const rc0 = new Uint8Array(gw * gh), rc1 = new Uint8Array(gw * gh);
  rc0[12 * gw + 12] = 1; // Floor 0 indoor ceiling at (12,12)
  rc1[14 * gw + 14] = 1; // Floor 1 ceiling covering Floor 0 stair/cell at (14,14)
  V.setCeilings([rc0, rc1], [[], []], [rc0, rc1]);
  const occData = ctx.HP.graphics3d._occUniforms.uWallOccTex.value.image.data;
  const texW = gw + 2, texStepZ = gh + 2;
  t('uWallOccTex blue channel marks solid ceiling indoor cells and leaves outdoors 0',
    occData[(12 * texW + 12) * 4 + 2] === 255 &&
    occData[(14 * texW + 14) * 4 + 2] === 255 &&
    occData[(30 * texW + 30) * 4 + 2] === 0);

  const probeStd = THREE.ShaderLib.standard;
  const shProbe = { uniforms: THREE.UniformsUtils.clone(probeStd.uniforms), vertexShader: probeStd.vertexShader, fragmentShader: probeStd.fragmentShader };
  ctx.HP.graphics3d.material('wood', '#999').onBeforeCompile(shProbe, null);
  t('door/wall shader patches hpIndoors far-sun cutoff and indoor IBL damping',
    shProbe.fragmentShader.includes('hpIndoors(') &&
    shProbe.fragmentShader.includes('iblIrradiance *= 0.14') &&
    shProbe.fragmentShader.includes('vDirectionalShadowCoord[ UNROLLED_LOOP_INDEX ]'));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
}
main();
