/* save.js — undo/redo (state snapshots), autosave to localStorage, PNG export. */
(function () {
const LS_KEY = 'homeplanner_save_v1';
let undoStack = [], redoStack = [], saveTimer = null;

HP.snap = () => JSON.stringify(HP.state);

HP.pushUndoSnap = function (snap) {
  undoStack.push(snap);
  if (undoStack.length > 60) undoStack.shift();
  redoStack.length = 0;
  HP.updateUndoButtons();
};
HP.pushUndo = function () { HP.pushUndoSnap(HP.snap()); };

function restore(snap) {
  HP.state = HP.migrate(JSON.parse(snap));
  HP.state.level = Math.min(HP.state.level, HP.state.levels.length - 1);
  if (HP.editingInterior && HP.editingInterior.item) {
    const targetId = HP.editingInterior.item.id;
    let found = null;
    for (const l of HP.state.levels) {
      for (const it of l.furniture) {
        if (it.id === targetId) { found = it; break; }
      }
      if (found) break;
    }
    if (found && found.interior) {
      HP.editingInterior.item = found;
      HP.editingInterior.interior = found.interior;
    } else {
      HP.exitInterior();
    }
  }
  HP.selected = null; HP.pending = null; HP.ghost = null; HP.selectedRoom = null; HP.selectedSet = []; HP.linkPick = null;
  if (HP.invalidateFloors) HP.invalidateFloors();
  HP.invalidateRegions();
  HP.refreshContext();
  if (HP.updateFloorUI) HP.updateFloorUI();
}

HP.undo = function () {
  if (!undoStack.length) return;
  redoStack.push(HP.snap());
  restore(undoStack.pop());
  HP.saveState(); HP.updateUndoButtons(); HP.status('Undo');
};
HP.redo = function () {
  if (!redoStack.length) return;
  undoStack.push(HP.snap());
  restore(redoStack.pop());
  HP.saveState(); HP.updateUndoButtons(); HP.status('Redo');
};
HP.updateUndoButtons = function () {
  const u = document.getElementById('btn-undo'), r = document.getElementById('btn-redo');
  if (u) u.disabled = !undoStack.length;
  if (r) r.disabled = !redoStack.length;
};

/* ---------- persistence ---------- */
HP.saveState = function () {
  HP.markDirty();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify({ state: HP.state, nextId: HP.nextId }));
    } catch (e) { /* storage full/blocked — non-fatal */ }
  }, 250);
};

/* migrate old single-floor saves: {walls,floors,roomNames,furniture} → levels model */
HP.migrate = function (state) {
  if (!state.levels) {
    state = { bg: state.bg || null, level: 0, levels: [state] };
  }
  state.w = state.w || 64; state.h = state.h || 44;  // plot size (pre-size saves = standard lot)
  state.level = state.level || 0;
  state.photoFloors = true;
  const legacyGrass = { grassA: 1, grassB: 1, grassC: 1, grassD: 1, grassF: 1 };
  for (const l of state.levels) {
    l.walls = l.walls || {}; l.floors = l.floors || {}; l.fences = l.fences || {};
    l.roomNames = l.roomNames || {}; l.furniture = l.furniture || [];
    for (const k in l.floors) if (legacyGrass[l.floors[k]]) l.floors[k] = 'grass';
    delete l._gdEdgeCache; delete l._gdEdgeSig; delete l._cachedRegions;
  }
  return state;
};

HP.populateFloorShowroom = function (targetLevel = 1) {
  if (!HP.DEFAULT_HOUSE || !HP.DEFAULT_HOUSE.state || !HP.DEFAULT_HOUSE.state.levels || !HP.DEFAULT_HOUSE.state.levels[1]) return false;
  const defL1 = HP.DEFAULT_HOUSE.state.levels[1];

  HP.state.levels = HP.state.levels || [];
  while (HP.state.levels.length <= targetLevel) {
    HP.state.levels.push(HP.newLevel ? HP.newLevel() : { walls: {}, floors: {}, fences: {}, roomNames: {}, furniture: [] });
  }

  const lvl = HP.state.levels[targetLevel];
  lvl.floors = JSON.parse(JSON.stringify(defL1.floors || {}));
  lvl.roomNames = JSON.parse(JSON.stringify(defL1.roomNames || {}));

  if (defL1.furniture && defL1.furniture.length) {
    lvl.furniture = lvl.furniture || [];
    lvl.furniture = lvl.furniture.filter(f => !(f.id >= 553 && f.id <= 564));
    for (const f of defL1.furniture) {
      lvl.furniture.push(JSON.parse(JSON.stringify(f)));
    }
  }

  HP.state.photoFloors = true;
  HP.saveState();
  if (HP.invalidateFloors) HP.invalidateFloors();
  else if (HP.invalidateRegions) HP.invalidateRegions();
  HP.markDirty();
  if (HP.updateFloorUI) HP.updateFloorUI();
  return true;
};

HP.loadState = function () {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      HP.state = HP.migrate(data.state);
      const l0 = HP.state && HP.state.levels && HP.state.levels[0];
      const defState = HP.DEFAULT_HOUSE && HP.DEFAULT_HOUSE.state;
      if (l0 && defState && !localStorage.getItem('hp_starter_upgraded_v1337')) {
        const isStarter = l0.roomNames && l0.roomNames['13,31'] === 'Floor Showroom'
          && l0.roomNames['29,34'] === 'Garage';
        if (isStarter && l0.fences && l0.fences['h,31,37']) {
          HP.state = HP.migrate(JSON.parse(JSON.stringify(defState)));
          const upgradedNextId = Math.max(data.nextId || 0, HP.DEFAULT_HOUSE.nextId || 0, HP.maxFurnitureId() + 1);
          localStorage.setItem(LS_KEY, JSON.stringify({ state: HP.state, nextId: upgradedNextId }));
          localStorage.setItem('hp_starter_upgraded_v1337', '1');
        } else if (isStarter && l0.walls && l0.walls['h,26,13'] && l0.walls['h,26,13'].f === 'door') {
          if (!l0.walls['v,14,31'] || l0.walls['v,14,31'].f !== 'door') {
            l0.walls['v,14,31'] = { f: 'door' };
            localStorage.setItem(LS_KEY, JSON.stringify({ state: HP.state, nextId: Math.max(data.nextId || 0, HP.maxFurnitureId() + 1) }));
          }
          localStorage.setItem('hp_starter_upgraded_v1337', '1');
        }
      }
      if (l0 && Array.isArray(l0.furniture) && l0.roomNames && l0.roomNames['13,31'] === 'Floor Showroom' && l0.roomNames['29,34'] === 'Garage' && !localStorage.getItem('hp_tv_orient_v1341')) {
        let tvFixed = false;
        for (const it of l0.furniture) {
          if (it && it.type === 'tvstand' && (it.rot || 0) === 0 && ((it.id === 190 && it.x === 20 && it.y === 27) || (it.id === 470 && it.x === 9 && it.y === 15))) {
            it.rot = 2; tvFixed = true;
          }
        }
        if (tvFixed) {
          localStorage.setItem(LS_KEY, JSON.stringify({ state: HP.state, nextId: Math.max(data.nextId || 0, HP.maxFurnitureId() + 1) }));
        }
        localStorage.setItem('hp_tv_orient_v1341', '1');
      }
      HP.applyGridSize();
      HP.nextId = Math.max(data.nextId || 0, (HP.DEFAULT_HOUSE && HP.DEFAULT_HOUSE.nextId) || 0, HP.maxFurnitureId() + 1);
      return true;
    }
  } catch (e) { }
  return false;
};

/* start a fresh empty lot at a chosen plot size */
HP.newSizedPlot = function (w, h) {
  undoStack.length = 0; redoStack.length = 0;
  HP.state = HP.newEmpty(w, h);
  HP.applyGridSize();
  HP.nextId = Math.max(1, HP.maxFurnitureId() + 1);
  HP.selected = null; HP.pending = null; HP.ghost = null; HP.selectedRoom = null; HP.selectedSet = []; HP.linkPick = null;
  if (HP.resetLayers) HP.resetLayers();
  HP.invalidateRegions(); HP.saveState(); HP.updateUndoButtons(); HP.refreshContext();
  if (HP.updateFloorUI) HP.updateFloorUI();
  HP.status('New empty plot — ' + (w * 0.5) + '×' + (h * 0.5) + ' m');
};

HP.loadPreset = function (id) {
  const p = HP.PRESETS.find(p => p.id === id);
  if (!p) return;
  undoStack.length = 0; redoStack.length = 0;
  HP.state = HP.migrate(p.build());
  HP.applyGridSize();
  HP.nextId = HP.maxFurnitureId() + 1;
  HP.selected = null; HP.pending = null; HP.ghost = null; HP.selectedRoom = null; HP.selectedSet = []; HP.linkPick = null;
  if (HP.resetLayers) HP.resetLayers();
  HP.invalidateRegions(); HP.saveState(); HP.updateUndoButtons(); HP.refreshContext();
  if (HP.updateFloorUI) HP.updateFloorUI();
  HP.status('Loaded: ' + p.name);
};

/* ---------- floor management ---------- */
HP.setLevel = function (i) {
  if (i < 0 || i >= HP.state.levels.length) return;
  HP.state.level = i;
  HP.selected = null; HP.selectedRoom = null; HP.pending = null; HP.ghost = null; HP.selectedSet = [];
  if (HP.invalidateFloors) HP.invalidateFloors();
  HP.invalidateRegions();
  HP.refreshContext(); HP.updateFloorUI();
  HP.saveState();
};

HP.addLevel = function () {
  // a floor needs stairs before you can build above it
  if (!HP.cur().furniture.some(it => it.type === 'stairs')) {
    if (HP.showDialog) HP.showDialog({
      title: 'Stairs required',
      desc: 'Place a Stairs item on this floor first — you\'ll find it in the catalog under "Build".',
      buttons: [{ label: 'OK', cls: 'primary', fn: null }],
    });
    else HP.status('Place a Stairs item first (catalog → Build)');
    return;
  }
  HP.pushUndo();
  const below = HP.cur();
  const nl = HP.newLevel();
  /* copy the exterior shell up — for the whole CONNECTED building the stairs
     are in, not just the stair's own room. Regions that share a wall with the
     stairs' region are part of the same structure: flood the building by
     walking region→region across shared wall segments. Detached buildings
     (garage, pool house…) never touch a shared wall so they stay out. */
  const { regionOf } = HP.computeRegions();
  const stair = below.furniture.find(it => it.type === 'stairs');
  const st = stair ? HP.footprint(stair) : null;
  const home = st ? regionOf[(st.y + Math.floor(st.h / 2)) * HP.GRID_W + st.x + Math.floor(st.w / 2)] : -1;
  const W = HP.GRID_W;
  const outside = (x, y) => !HP.cellIn(x, y) || regionOf[y * W + x] < 0;
  const reg = (x, y) => HP.cellIn(x, y) ? regionOf[y * W + x] : -2;
  const inB = new Set();
  if (home >= 0) {
    inB.add(home);
    let grew = true;
    while (grew) {                                   // regions sharing a wall = same building
      grew = false;
      for (const k in below.walls) {
        const s = HP.parseWallKey(k);
        const a = s.d === 'h' ? reg(s.x, s.y - 1) : reg(s.x - 1, s.y);
        const b = s.d === 'h' ? reg(s.x, s.y)     : reg(s.x, s.y);
        if (a >= 0 && b >= 0 && a !== b && inB.has(a) !== inB.has(b)) {
          inB.add(a); inB.add(b); grew = true;
        }
      }
    }
  }
  for (const k in below.walls) {
    const s = HP.parseWallKey(k);
    /* shell = wall with the building's interior on one side, outdoors on the other */
    const c1 = s.d === 'h' ? inB.has(reg(s.x, s.y - 1)) : inB.has(reg(s.x - 1, s.y));
    const c2 = s.d === 'h' ? inB.has(reg(s.x, s.y))     : inB.has(reg(s.x, s.y));
    const o1 = s.d === 'h' ? outside(s.x, s.y - 1) : outside(s.x - 1, s.y);
    const o2 = s.d === 'h' ? outside(s.x, s.y)     : outside(s.x, s.y);
    const shell = home < 0 ? (o1 || o2)            // stairs outdoors → old behaviour
                          : ((c1 && o2) || (c2 && o1));
    if (shell) nl.walls[k] = { f: null };          // shell only — openings are per-floor
  }
  HP.state.levels.push(nl);
  HP.setLevel(HP.state.levels.length - 1);
  HP.status('Floor ' + HP.state.levels.length + ' added — exterior walls copied up');
};

HP.removeLevel = function () {
  if (HP.state.levels.length <= 1) { HP.status('Can\'t remove the only floor'); return; }
  HP.pushUndo();
  HP.state.levels.splice(HP.state.level, 1);
  HP.state.level = Math.min(HP.state.level, HP.state.levels.length - 1);
  HP.setLevel(HP.state.level);
};

/* ---------- house file export/import (.json backup) ---------- */
HP.exportFile = function () {
  const data = JSON.stringify({ app: 'housedesigner', v: 1, state: HP.state, nextId: HP.nextId });
  const blob = new Blob([data], { type: 'application/json' });
  const a = document.createElement('a');
  a.download = 'my-house.house.json';
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  HP.status('House saved to file — keep it as a backup');
};

HP.importFile = function (file) {
  const rd = new FileReader();
  rd.onload = () => {
    try {
      const data = JSON.parse(rd.result);
      const st = data && (data.state || data);       // accept {state:…} or bare state
      if (!st || !Array.isArray(st.levels)) throw new Error('bad file');
      HP.pushUndo();
      HP.state = HP.migrate(st);
      HP.applyGridSize();
      HP.nextId = Math.max(data.nextId || 0, HP.maxFurnitureId() + 1);
      HP.selected = null; HP.pending = null; HP.ghost = null; HP.selectedRoom = null; HP.selectedSet = []; HP.linkPick = null;
      if (HP.resetLayers) HP.resetLayers();
  HP.invalidateRegions(); HP.saveState(); HP.refreshContext();
      if (HP.updateFloorUI) HP.updateFloorUI();
      const ov = document.getElementById('preset-overlay');
      if (ov) {
        if (typeof ov.close === 'function' && ov.open) ov.close();
        ov.classList.add('hidden');
      }
      HP.status('House file loaded — ' + HP.state.levels.length + ' floor(s)');
    } catch (e) {
      HP.status('Could not open that file — pick a .house.json saved by this app', false);
    }
  };
  rd.readAsText(file);
};

/* ---------- PNG export ---------- */
HP.exportPNG = function () {
  const scale = 2;                                   // 2× resolution
  const c = document.createElement('canvas');
  c.width = HP.GRID_W * HP.CELL * scale;
  c.height = HP.GRID_H * HP.CELL * scale;
  const g = c.getContext('2d');
  g.scale(scale, scale);
  HP.renderAll(g, {
    x: HP.GRID_W * HP.CELL / 2, y: HP.GRID_H * HP.CELL / 2,
    zoom: 1, w: c.width / scale, h: c.height / scale, export: true
  });
  const a = document.createElement('a');
  a.download = 'my-house-plan.png';
  a.href = c.toDataURL('image/png');
  a.click();
  HP.status('Exported PNG');
};
})();
