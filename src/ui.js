/* ui.js — tool rail, right inspector, top bar, status bar, dialogs.
   Hook names kept from the old context-bar version: HP.refreshContext,
   HP.status, HP.updateUndoButtons (called from tools.js / save.js). */
(function () {
const $ = s => document.querySelector(s);
const ic = id => `<svg class="ic" aria-hidden="true"><use href="#i-${id}"/></svg>`;

/* ---------- local UI preferences (recent floors, recent/fav furniture, theme) ---------- */
function readList(key) {
  try { const a = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(a) ? a : []; }
  catch (_) { return []; }
}
function pushRecent(key, val, max) {
  if (!val) return;
  const list = [val, ...readList(key).filter(x => x !== val)].slice(0, max || 6);
  try { localStorage.setItem(key, JSON.stringify(list)); } catch (_) {}
}
const favItems = new Set(readList('hp_fav_items'));
function toggleFavItem(id) {
  if (favItems.has(id)) favItems.delete(id);
  else favItems.add(id);
  try { localStorage.setItem('hp_fav_items', JSON.stringify([...favItems])); } catch (_) {}
}
function getThemePref() {
  try { return localStorage.getItem('hp_theme') || 'light'; } catch (_) { return 'light'; }
}
function applyTheme(mode) {
  try { localStorage.setItem('hp_theme', mode); } catch (_) {}
  let resolved = mode;
  if (mode === 'auto' && typeof window.matchMedia === 'function') {
    resolved = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.dataset.theme = resolved === 'dark' ? 'dark' : 'light';
}

/* ---------- status bar & header sync ---------- */
HP.status = function (m) {
  if (!m || m === HP._status) return;
  HP._status = m;
  const el = $('#st-msg'); if (el) el.textContent = m;
};
HP._status = '';
HP.updateZoomUI = function () {
  const el = $('#zoom-val'); if (el) el.textContent = Math.round(HP.camera.zoom * 100) + '%';
};
HP.updateFloorUI = function () {
  const n = HP.state.levels.length, lvl = HP.state.level + 1;
  const full = 'Floor ' + lvl + '/' + n;
  const short = n > 1 ? (lvl + '/' + n) : '1F';
  const a = $('#floor-val'), b = $('#st-floor'), fc = $('#floor-ctrl');
  if (a) {
    const sp = a.querySelector('span');
    if (sp) sp.textContent = short; else a.textContent = short;
    a.setAttribute('aria-label', full + ' — open floor menu');
  }
  if (fc) fc.classList.toggle('single', n <= 1);
  if (b) b.textContent = full;
  const del = $('#floor-del');
  if (del) del.disabled = n <= 1;
  const list = $('#floor-list');
  if (list) {
    list.innerHTML = '';
    for (let i = 0; i < n; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('role', 'menuitemradio');
      const cur = i === HP.state.level;
      btn.setAttribute('aria-checked', cur ? 'true' : 'false');
      if (cur) btn.className = 'on';
      btn.innerHTML = (cur ? ic('check') : '<span style="width:14px;display:inline-block"></span>') + `<span>Floor ${i + 1}</span>`;
      btn.onclick = () => {
        const fm = $('#floor-menu'), fv = $('#floor-val');
        if (fm) fm.classList.add('hidden');
        if (fv) fv.setAttribute('aria-expanded', 'false');
        HP.setLevel(i);
      };
      list.appendChild(btn);
    }
  }
};
HP.zoomBtn = function (d) {
  const z = Math.max(HP.MIN_ZOOM, Math.min(HP.MAX_ZOOM, HP.camera.zoom * (d > 0 ? 1.25 : 0.8)));
  HP.camera.zoom = z; (HP.markCamDirty || HP.markDirty)(); HP.updateZoomUI();
};
HP.fitHouse = function () {
  const fit = Math.min(HP.canvas.clientWidth / (HP.GRID_W * HP.CELL + 120),
                       HP.canvas.clientHeight / (HP.GRID_H * HP.CELL + 160));
  HP.camera.zoom = Math.max(HP.MIN_ZOOM, Math.min(1.2, fit));
  HP.camera.x = HP.GRID_W * HP.CELL / 2;
  HP.camera.y = HP.GRID_H * HP.CELL / 2;
  (HP.markCamDirty || HP.markDirty)();
  HP.updateZoomUI();
  HP.status('Centered house');
};
function syncGridUI() {
  const on = !!HP.showGrid;
  const st = $('#st-grid'); if (st) { st.textContent = 'Grid: ' + (on ? 'ON' : 'OFF'); st.setAttribute('aria-pressed', on ? 'true' : 'false'); }
  const b = $('#btn-grid'); if (b) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); }
  const gm = $('#btn-grid-menu'); if (gm) gm.innerHTML = ic('gridlines') + 'Grid: ' + (on ? 'ON' : 'OFF');
}
HP.toggleGrid = function () {
  HP.showGrid = !HP.showGrid; HP.invalidateRegions(); HP.saveState();
  syncGridUI();
};
function markAutosaved() {
  const el = $('#st-save');
  if (el) el.textContent = 'Autosaved ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
const _saveState = HP.saveState;
HP.saveState = function () { _saveState(); markAutosaved(); };

const _updateUndo = HP.updateUndoButtons;
HP.updateUndoButtons = function () {
  if (_updateUndo) _updateUndo();
  const bu = $('#btn-undo'), br = $('#btn-redo');
  const du = $('#td-undo'), dr = $('#td-redo');
  if (du && bu) du.disabled = !!bu.disabled;
  if (dr && br) dr.disabled = !!br.disabled;
};

/* ---------- native <dialog> helpers with closedby light-dismiss fallback ---------- */
function wireDialogLightDismiss(dlg) {
  if (!dlg || dlg._wiredLightDismiss) return;
  dlg._wiredLightDismiss = true;
  dlg.addEventListener('close', () => {
    dlg.classList.add('hidden');
    dlg.returnValue = '';
  });
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    let outsideDown = false;
    const isOutside = e => {
      const box = dlg.firstElementChild ? dlg.firstElementChild.getBoundingClientRect() : dlg.getBoundingClientRect();
      return e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
    };
    dlg.addEventListener('pointerdown', e => { outsideDown = isOutside(e); });
    dlg.addEventListener('pointerup', e => { if (outsideDown && isOutside(e)) closeModal(dlg); outsideDown = false; });
  }
}
function openModal(dlg) {
  if (!dlg) return;
  wireDialogLightDismiss(dlg);
  dlg.classList.remove('hidden');
  if (typeof dlg.showModal === 'function') {
    if (!dlg.open) dlg.showModal();
  }
}
function closeModal(dlg) {
  if (!dlg) return;
  if (typeof dlg.close === 'function' && dlg.open) dlg.close();
  dlg.classList.add('hidden');
}
HP.openModal = openModal;
HP.closeModal = closeModal;

/* ---------- mobile inspector drawer & touch toast ---------- */
let touchToastTimer = null;
function showTouchToast(txt) {
  if (!txt || window.innerWidth > 820 && !(HP.graphics3d && HP.graphics3d.touch)) return;
  const el = $('#touch-toast');
  if (!el) return;
  el.textContent = txt;
  el.classList.remove('hidden');
  clearTimeout(touchToastTimer);
  touchToastTimer = setTimeout(() => el.classList.add('hidden'), 2300);
}
function syncToolRailActive() {
  const insp = $('#inspector');
  const openSettings = insp && insp.dataset.sec === 'settings' &&
    (insp.classList.contains('open') || window.innerWidth > 820);
  const activeKey = openSettings ? 'settings' : HP.tool;
  document.querySelectorAll('#toolrail .tool').forEach(b => {
    const on = b.dataset.tool === activeKey;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}
function updateSheetHeaderTitle() {
  const t = $('#insp-sheet-title');
  if (!t) return;
  const sec = ($('#inspector') && $('#inspector').dataset.sec) || 'generic';
  const map = { furniture: 'Catalog', floor: 'Flooring', wall: 'Walls', door: 'Doors', window: 'Windows', fence: 'Fences', settings: 'Setup' };
  const editVis = $('#edit-panel') && !$('#edit-panel').classList.contains('hidden');
  t.textContent = editVis ? ($('#edit-title')?.textContent || 'Properties') : (map[sec] || 'Inspector');
}
function openInspector() {
  const insp = $('#inspector');
  insp.classList.add('open');
  document.body.classList.add('insp-open');
  const fab = $('#catalog-fab');
  if (fab) fab.setAttribute('aria-expanded', 'true');
  updateSheetHeaderTitle();
  syncToolRailActive();
}
function closeInspector() {
  const insp = $('#inspector');
  insp.classList.remove('open', 'expanded');
  document.body.classList.remove('insp-open');
  const fab = $('#catalog-fab');
  if (fab) fab.setAttribute('aria-expanded', 'false');
  const exp = $('#insp-expand-btn');
  if (exp) exp.setAttribute('aria-pressed', 'false');
  if (insp.dataset.sec === 'settings') {
    insp.dataset.sec = SEC_FOR[HP.tool] || 'generic';
  }
  syncToolRailActive();
}

/* ---------- generic choice dialog ---------- */
function showDialog({ title, desc, buttons }) {
  const dlg = $('#dialog-overlay');
  $('#dialog-title').textContent = title;
  $('#dialog-desc').textContent = desc || '';
  const box = $('#dialog-buttons');
  box.innerHTML = '';
  for (const b of buttons) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'panel-btn' + (b.cls ? ' ' + b.cls : '');
    el.textContent = b.label;
    el.onclick = () => { closeModal(dlg); if (b.fn) b.fn(); };
    box.appendChild(el);
  }
  openModal(dlg);
  const firstSafe = box.querySelector('.panel-btn:not(.danger)') || box.firstElementChild;
  if (firstSafe) firstSafe.focus();
}
HP.showDialog = showDialog;
HP.openHelp = () => openModal($('#help-dialog'));

/* ---------- tool rail ---------- */
HP.defaultDoorSwing = HP.defaultDoorSwing || 'in';
HP.defaultWindowSwing = HP.defaultWindowSwing || 'in';
const TOOL_HINTS = {
  select: 'Select furniture, or tap any door/window/wall/room to edit properties. Left-drag draws a selection box.',
  wall: 'Draw walls, or use Paint Wall / Paint Room / Apply to Exterior to style inside & outside faces separately.',
  door: 'Tap a wall to place a door (Inside / Outside). Tap an existing door to flip its swing.',
  window: 'Tap a wall to place a window (Inside / Outside). Tap an existing window to flip its swing.',
  fence: 'Pick a fence type, then drag on the plan to draw a fence run of any length.',
  floor: 'Pick a material below, then tap a room to repaint its floor.',
  furniture: 'Pick an item below, then tap the plan to place it.',
  label: 'Tap a room to rename it (or double-click any room in Select mode).',
  measure: 'Drag between two points to measure distance.',
  erase: 'Tap or drag across walls, fences, paths, or furniture to delete them.',
};
const TOOL_NAMES = {
  select: 'Select', wall: 'Wall', door: 'Door', window: 'Window', fence: 'Fence',
  floor: 'Floor', furniture: 'Items', label: 'Label', measure: 'Ruler', erase: 'Delete', settings: 'Setup'
};
function setTool(t) {
  const insp = $('#inspector');
  if (t === 'settings') {
    const isDesktop = window.innerWidth > 820;
    const isAlreadySettings = insp.dataset.sec === 'settings' && (isDesktop || insp.classList.contains('open'));
    if (isAlreadySettings) {
      closeInspector();
      refreshInspector();
      return;
    }
    insp.dataset.sec = 'settings';
    settingsUI();
    openInspector();
    return;
  }
  if (HP.tool && HP.tools && HP.tools[HP.tool] && HP.tools[HP.tool].cancel && t !== HP.tool) {
    HP.tools[HP.tool].cancel();
  }
  if (t !== HP.tool && t !== 'select' && t !== 'settings') {
    HP.selected = null; HP.selectedSet = []; HP.selectedRoom = null;
    HP.selectedWall = null; HP.selectedFeature = null;
  }
  if (t !== 'select') HP.touchBoxMode = false;
  if (t === HP.tool && SEC_FOR[t]) {
    if (insp.dataset.sec === 'settings') {
      insp.dataset.sec = SEC_FOR[t];
      openInspector();
      refreshInspector();
      return;
    }
    if (insp.classList.contains('open')) closeInspector(); else openInspector();
    return;
  }   // 2nd tap toggles the drawer on mobile
  HP.tool = t;
  HP.measureLine = null;
  HP.linkPick = null;
  const hintMsg = TOOL_HINTS[t] || 'Ready';
  HP.status(hintMsg);
  showTouchToast((TOOL_NAMES[t] || t) + ' — ' + hintMsg);
  if (SEC_FOR[t]) {
    insp.dataset.sec = SEC_FOR[t];
    openInspector();
  } else {
    closeInspector();
  }
  insp.scrollTop = 0;
  syncToolRailActive();
  HP.markDirty();
  refreshInspector();
}
HP.setTool = setTool;

/* ---------- inspector: top section ---------- */
function btn(label, cls, fn) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'ibtn' + (cls ? ' ' + cls : '');
  b.innerHTML = label; b.onclick = fn;
  return b;
}

function treehouseControlsUI(container, def, activeV, curW, curH, onStyle, onSize) {
  const names = (def && def.styleNames) || ['Modern Glass', 'Craftsman', 'Nordic'];
  const sf = document.createElement('div');
  sf.className = 'field';
  sf.innerHTML = '<label>Treehouse Style</label>';
  const sWrap = document.createElement('div');
  sWrap.className = 'seg wrap';
  names.forEach((nm, vi) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'seg-btn' + (vi === (activeV || 0) ? ' on' : '');
    b.textContent = nm;
    b.onclick = () => onStyle(vi);
    sWrap.appendChild(b);
  });
  sf.appendChild(sWrap);
  container.appendChild(sf);

  const szf = document.createElement('div');
  szf.className = 'field';
  szf.innerHTML = `<label>Treehouse Size (${(curW / 2).toFixed(1)}m × ${(curH / 2).toFixed(1)}m)</label>`;
  const szWrap = document.createElement('div');
  szWrap.className = 'seg wrap';
  for (const s of [3, 4, 5, 6, 7, 8, 9, 10, 12]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'seg-btn' + (curW === s && curH === s ? ' on' : '');
    b.textContent = `${s}×${s}`;
    b.title = `${(s / 2).toFixed(1)}m × ${(s / 2).toFixed(1)}m`;
    b.onclick = () => onSize(s, s);
    szWrap.appendChild(b);
  }
  szf.appendChild(szWrap);
  container.appendChild(szf);
}

function cabinetControlsUI(container, primary, targets, isPending, redrawFn) {
  if (!HP.cabinetColors || !targets.length) return;
  const cab = HP.cabinetColors(primary);
  const apply = (mutator, skipUndo) => {
    if (!isPending && !skipUndo && HP.pushUndo) HP.pushUndo();
    for (const m of targets) mutator(m);
    HP.markDirty();
    if (!isPending) {
      if (HP.saveState) HP.saveState();
      if (HP.in3D && HP.request3DRebuild) HP.request3DRebuild(40, { furnitureChanged: true });
    }
    if (redrawFn) redrawFn();
  };

  // 1. Curated realistic cabinet finishes (woods + satin painted colors)
  const presF = document.createElement('div'); presF.className = 'field';
  presF.innerHTML = '<label>Cabinet Finish (Wood &amp; Paint)</label>';
  const pGrid = document.createElement('div'); pGrid.className = 'swatches';
  for (const pr of (HP.CABINET_PRESETS || [])) {
    const b = document.createElement('button');
    b.type = 'button';
    const active = cab.box.toLowerCase() === pr.col.toLowerCase() && cab.door.toLowerCase() === pr.col.toLowerCase()
      && cab.boxWood === pr.wood && cab.doorWood === pr.wood;
    b.className = 'sw' + (active ? ' active' : '');
    b.style.background = pr.col;
    b.title = pr.name + (pr.wood ? ' (Wood)' : ' (Satin Paint)');
    b.setAttribute('aria-label', pr.name);
    const lbl = document.createElement('i'); lbl.textContent = pr.name.split(' ').slice(-1)[0];
    b.appendChild(lbl);
    b.onclick = () => apply(m => {
      m.boxCol = pr.col; m.doorCol = pr.col;
      m.boxFinish = pr.wood ? 'wood' : 'paint';
      m.doorFinish = pr.wood ? 'wood' : 'paint';
    });
    pGrid.appendChild(b);
  }
  presF.appendChild(pGrid);
  container.appendChild(presF);

  // 2. Two-tone door + wood combinations
  const ttF = document.createElement('div'); ttF.className = 'field';
  ttF.innerHTML = '<label>Two-Tone (Door / Wood Box)</label>';
  const ttGrid = document.createElement('div'); ttGrid.className = 'swatches';
  for (const tt of (HP.CABINET_TWOTONE || [])) {
    const b = document.createElement('button');
    b.type = 'button';
    const active = cab.box.toLowerCase() === tt.box.toLowerCase() && cab.door.toLowerCase() === tt.door.toLowerCase();
    b.className = 'sw' + (active ? ' active' : '');
    b.style.background = `linear-gradient(135deg, ${tt.box} 50%, ${tt.door} 50%)`;
    b.title = tt.name;
    b.setAttribute('aria-label', tt.name);
    const lbl = document.createElement('i'); lbl.textContent = tt.name;
    b.appendChild(lbl);
    b.onclick = () => apply(m => {
      m.boxCol = tt.box; m.doorCol = tt.door;
      m.boxFinish = 'wood'; m.doorFinish = 'paint';
    });
    ttGrid.appendChild(b);
  }
  ttF.appendChild(ttGrid);
  container.appendChild(ttF);

  // 3. Independent Door Front & Cabinet Box (Wood) custom color pickers
  const custF = document.createElement('div'); custF.className = 'field';
  custF.innerHTML = '<label>Custom Door &amp; Wood Box</label>';
  const custRow = document.createElement('div'); custRow.className = 'swatches';

  const mkPicker = (title, colVal, isWoodVal, onColor, onToggleFinish) => {
    const wrap = document.createElement('div');
    wrap.style.display = 'flex'; wrap.style.flexDirection = 'column'; wrap.style.alignItems = 'center'; wrap.style.gap = '4px';
    const sw = document.createElement('div');
    sw.className = 'sw sw-custom active';
    sw.style.background = colVal;
    sw.title = title;
    const inp = document.createElement('input');
    inp.type = 'color';
    inp.value = /^#[0-9a-f]{6}$/i.test(colVal) ? colVal : '#c8bfae';
    inp.setAttribute('aria-label', title);
    let undoPushed = false;
    inp.oninput = () => {
      if (!isPending && !undoPushed && HP.pushUndo) { HP.pushUndo(); undoPushed = true; }
      sw.style.background = inp.value;
      for (const m of targets) onColor(m, inp.value);
      HP.markDirty();
    };
    inp.onchange = () => {
      if (!isPending) {
        if (HP.saveState) HP.saveState();
        if (HP.in3D && HP.request3DRebuild) HP.request3DRebuild(40, { furnitureChanged: true });
      }
      undoPushed = false;
      if (redrawFn) redrawFn();
    };
    const lb = document.createElement('i'); lb.textContent = title;
    sw.appendChild(inp); sw.appendChild(lb);
    wrap.appendChild(sw);

    const fBtn = btn(isWoodVal ? 'Wood' : 'Paint', '', () => apply(m => onToggleFinish(m, !isWoodVal)));
    fBtn.style.padding = '3px 8px'; fBtn.style.fontSize = '10.5px'; fBtn.style.minBlockSize = '24px';
    fBtn.title = 'Toggle Wood Grain vs Smooth Satin Paint';
    wrap.appendChild(fBtn);
    return wrap;
  };

  custRow.appendChild(mkPicker('Door', cab.door, cab.doorWood,
    (m, val) => { m.doorCol = val; delete m.doorFinish; },
    (m, w) => { m.doorCol = cab.door; m.doorFinish = w ? 'wood' : 'paint'; }));
  custRow.appendChild(mkPicker('Wood/Box', cab.box, cab.boxWood,
    (m, val) => { m.boxCol = val; delete m.boxFinish; },
    (m, w) => { m.boxCol = cab.box; m.boxFinish = w ? 'wood' : 'paint'; }));

  if (cab.box.toLowerCase() !== cab.door.toLowerCase() || cab.boxWood !== cab.doorWood) {
    const syncB = btn('Match', '', () => apply(m => {
      m.boxCol = cab.door;
      m.boxFinish = cab.doorWood ? 'wood' : 'paint';
    }));
    syncB.style.fontSize = '11px';
    syncB.title = 'Match Cabinet Box to Door Front';
    custRow.appendChild(syncB);
  }
  custF.appendChild(custRow);
  container.appendChild(custF);

  // 4. Hardware finish
  const hwF = document.createElement('div'); hwF.className = 'field';
  hwF.innerHTML = '<label>Hardware Finish</label>';
  const hwSeg = document.createElement('div'); hwSeg.className = 'seg';
  for (const [hk, hv] of Object.entries(HP.CABINET_HARDWARE || {})) {
    const hb = document.createElement('button');
    hb.type = 'button';
    hb.className = 'seg-btn' + (cab.hwKey === hk ? ' on' : '');
    hb.textContent = hv.label;
    hb.onclick = () => apply(m => { m.hw = hk; });
    hwSeg.appendChild(hb);
  }
  hwF.appendChild(hwSeg);
  container.appendChild(hwF);

  // 5. Wall Cabinet Mount Height (3D)
  const wallTargets = targets.filter(m => /^wallcab$/i.test(m.type || (m.def && m.def.id) || ''));
  if (wallTargets.length && HP.wallCabLayout) {
    const wcPrimary = wallTargets[0];
    const lay = HP.wallCabLayout(wcPrimary);
    const botPx = Math.round(lay.yCab - lay.hCab / 2);
    const topPx = Math.round(lay.yCab + lay.hCab / 2);
    const wcF = document.createElement('div'); wcF.className = 'field';
    wcF.innerHTML = `<label>Wall Cabinet Height in 3D (${botPx}–${topPx}px / 74px wall)</label>`;
    const wcSeg = document.createElement('div'); wcSeg.className = 'seg';
    for (const [mk, mv] of Object.entries(HP.WALLCAB_MOUNTS || {})) {
      const mb = document.createElement('button');
      mb.type = 'button';
      mb.className = 'seg-btn' + (lay.key === mk ? ' on' : '');
      mb.textContent = mv.label;
      mb.onclick = () => apply(m => { if (/^wallcab$/i.test(m.type || (m.def && m.def.id) || '')) { m.cabMount = mk; m.mountOff = 0; } });
      wcSeg.appendChild(mb);
    }
    wcF.appendChild(wcSeg);
    const nudgeRow = document.createElement('div'); nudgeRow.className = 'size-row';
    const sp = document.createElement('span'); sp.className = 'sv';
    sp.textContent = lay.off ? (lay.off > 0 ? `+${lay.off}px` : `${lay.off}px`) : 'Fine';
    nudgeRow.appendChild(btn('− Lower', '', () => apply(m => {
      if (/^wallcab$/i.test(m.type || (m.def && m.def.id) || '')) m.mountOff = Math.max(-16, (m.mountOff || 0) - 2);
    })));
    nudgeRow.appendChild(sp);
    nudgeRow.appendChild(btn('+ Raise', '', () => apply(m => {
      if (/^wallcab$/i.test(m.type || (m.def && m.def.id) || '')) m.mountOff = Math.min(8, (m.mountOff || 0) + 2);
    })));
    wcF.appendChild(nudgeRow);
    container.appendChild(wcF);
  }
}

function placingUI() {
  const top = $('#insp-top'), p = HP.pending;
  top.innerHTML = '';
  $('#edit-title').textContent = 'Placing — ' + (p.def.brand ? p.def.brand + ' ' : '') + p.def.name;
  const s = document.createElement('div');
  s.className = 'insp-section';
  const pw = p.w || p.def.w, ph = p.h || p.def.h;
  const rotW = (p.rot % 2 === 0) ? pw : ph;
  const rotH = (p.rot % 2 === 0) ? ph : pw;
  s.innerHTML = `<div class="hint" style="margin-top:0">Tap or drag on the plan (${(rotW * 0.5).toFixed(1)}m × ${(rotH * 0.5).toFixed(1)}m).</div>`;
  const row = document.createElement('div');
  row.className = 'btn-row';
  row.style.marginTop = '8px';
  row.appendChild(btn(ic('rotate') + 'Rotate', '', () => { HP.rotateActive(); placingUI(); }));
  if (p.def.colors.length > 1) row.appendChild(btn('Next Style', '', () => { HP.cycleVariant(); placingUI(); }));
  row.appendChild(btn(ic('close') + 'Cancel', 'danger', () => HP.cancelPending()));
  s.appendChild(row);
  if (HP.isCabinet && HP.isCabinet(p.def.id)) {
    const primary = Object.assign({ type: p.def.id }, p);
    cabinetControlsUI(s, primary, [p], true, placingUI);
  } else if (p.def.colors.length > 1) {
    const sw = document.createElement('div'); sw.className = 'swatches';
    p.def.colors.forEach((c, vi) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sw' + (vi === (p.v || 0) ? ' active' : '');
      b.style.background = c;
      b.title = 'Colour ' + (vi + 1);
      b.ariaLabel = 'Variant ' + (vi + 1);
      b.onclick = () => { p.v = vi; HP.markDirty(); placingUI(); };
      sw.appendChild(b);
    });
    s.appendChild(sw);
  }
  if (p.def.id === 'treehouse') {
    const cw = p.w || p.def.w, ch = p.h || p.def.h;
    treehouseControlsUI(s, p.def, p.v || 0, cw, ch,
      vi => { p.v = vi; HP.markDirty(); placingUI(); },
      (nw, nh) => { p.w = nw; p.h = nh; HP.markDirty(); placingUI(); }
    );
  }
  top.appendChild(s);
}

function itemUI(it) {
  const top = $('#insp-top'), def = HP.itemDef(it.type);
  const setMembers = HP.selSet ? HP.selSet() : HP.groupOf(it);
  const isMultiSet = !!(HP.selectedSet && HP.selectedSet.length > 1 && setMembers.length > 1);
  top.innerHTML = '';
  const s = document.createElement('div');
  s.className = 'insp-section';

  if (isMultiSet) {
    $('#edit-title').textContent = setMembers.length + ' items selected';
    const row = document.createElement('div');
    row.className = 'btn-row';
    row.appendChild(btn(ic('rotate') + 'Rotate All', '', () => HP.rotateActive()));
    row.appendChild(btn(ic('copy') + 'Copy', '', () => HP.duplicateSelected()));
    row.appendChild(btn(ic('trash') + 'Delete', 'danger', () => HP.deleteSelected()));
    s.appendChild(row);
    const sameGroup = setMembers.every(m => m.g && m.g === setMembers[0].g);
    if (!sameGroup) {
      const row2 = document.createElement('div');
      row2.className = 'btn-row';
      row2.appendChild(btn('Connect Group', '', () => {
        HP.pushUndo();
        const gid = HP.maxGroup ? HP.maxGroup() + 1 : 1;
        for (const m of setMembers) m.g = gid;
        HP.saveState(); HP.markDirty(); HP.refreshContext();
        HP.status('Grouped ' + setMembers.length + ' items together');
      }));
      s.appendChild(row2);
    }
    if (HP.alignSelected) {
      const alField = document.createElement('div');
      alField.className = 'field';
      alField.innerHTML = '<label>Align &amp; Distribute</label>';
      const alRow = document.createElement('div');
      alRow.className = 'size-row';
      [
        ['Left', 'left'], ['Center H', 'cx'], ['Right', 'right'],
        ['Top', 'top'], ['Middle V', 'cy'], ['Bottom', 'bottom'],
        ...(setMembers.length >= 3 ? [['Space H', 'distH'], ['Space V', 'distV']] : [])
      ].forEach(([lbl, md]) => {
        const ab = btn(lbl, '', () => HP.alignSelected(md));
        ab.style.padding = '5px 7px';
        ab.style.fontSize = '11px';
        alRow.appendChild(ab);
      });
      alField.appendChild(alRow);
      s.appendChild(alField);
    }
    const cabMembers = HP.isCabinet ? setMembers.filter(m => HP.isCabinet(m)) : [];
    if (cabMembers.length) {
      cabinetControlsUI(s, cabMembers[0], cabMembers, false, () => itemUI(it));
    }
    const counts = {};
    for (const m of setMembers) {
      const md = HP.itemDef(m.type);
      const nm = (md && md.name) || m.type;
      counts[nm] = (counts[nm] || 0) + 1;
    }
    const summary = Object.entries(counts).map(([nm, n]) => n > 1 ? nm + ' ×' + n : nm).join(' · ');
    const info = document.createElement('div');
    info.className = 'hint';
    info.textContent = summary;
    s.appendChild(info);
    top.appendChild(s);
    return;
  }

  const members = HP.groupOf(it);
  $('#edit-title').textContent = (def.brand ? def.brand + ' ' : '') + def.name + (members.length > 1 ? ' ×' + members.length : '');
  const row = document.createElement('div');
  row.className = 'btn-row';
  row.appendChild(btn(ic('rotate') + 'Rotate', '', () => HP.rotateActive()));
  if (def.colors.length > 1) row.appendChild(btn('Style', '', () => HP.cycleVariant()));
  row.appendChild(btn(ic('copy') + 'Copy', '', () => HP.duplicateSelected()));
  row.appendChild(btn(ic('trash') + 'Delete', 'danger', () => HP.deleteSelected()));
  s.appendChild(row);
  const row2 = document.createElement('div');
  row2.className = 'btn-row';
  row2.appendChild(btn('Connect', '', () => HP.connectSelected()));
  if (it.g) row2.appendChild(btn('Disconnect', '', () => HP.disconnectSelected()));
  s.appendChild(row2);
  if (HP.isWallSwitch && HP.isWallSwitch(it)) {
    const linked = HP.switchLinks ? HP.switchLinks(it) : [];
    const picking = HP.linkPick && HP.linkPick.source === it && HP.linkPick.kind === 'pick-lights';
    const swRow = document.createElement('div');
    swRow.className = 'btn-row';
    swRow.style.marginTop = '8px';
    const pb = btn(picking ? (ic('check') + 'Done Picking Lights') : (ic('bulb') + 'Pick Lights'), picking ? 'primary' : '', () => {
      HP.linkPick = picking ? null : { source: it, kind: 'pick-lights' };
      HP.status(HP.linkPick
        ? 'Green boxes show lights — tap any to link or unlink, Esc when done'
        : 'Finished picking lights');
      HP.markDirty(); HP.refreshContext();
    });
    swRow.appendChild(pb);
    if (linked.length > 0) {
      swRow.appendChild(btn('Clear Links', '', () => {
        if (HP.clearSwitchLinks) HP.clearSwitchLinks(it);
        HP.status('Cleared switch links');
      }));
    }
    s.appendChild(swRow);
    const lHint = document.createElement('div');
    lHint.className = 'hint';
    lHint.textContent = picking
      ? 'Tap green-highlighted lights on the floor plan.'
      : (linked.length ? `Controls ${linked.length} light${linked.length > 1 ? 's' : ''}.` : 'No lights linked — tap Pick Lights to choose.');
    s.appendChild(lHint);
  } else if (HP.isSwitchableLight && HP.isSwitchableLight(it)) {
    const sws = HP.lightSwitches ? HP.lightSwitches(it) : [];
    const picking = HP.linkPick && HP.linkPick.source === it && HP.linkPick.kind === 'pick-switch';
    const ltRow = document.createElement('div');
    ltRow.className = 'btn-row';
    ltRow.style.marginTop = '8px';
    const pb = btn(picking ? (ic('check') + 'Done Picking Switch') : (ic('plug') + 'Pick Switch'), picking ? 'primary' : '', () => {
      HP.linkPick = picking ? null : { source: it, kind: 'pick-switch' };
      HP.status(HP.linkPick
        ? 'Green boxes show wall switches — tap a switch to link or unlink, Esc when done'
        : 'Finished picking wall switch');
      HP.markDirty(); HP.refreshContext();
    });
    ltRow.appendChild(pb);
    s.appendChild(ltRow);
    const lHint = document.createElement('div');
    lHint.className = 'hint';
    lHint.textContent = picking
      ? 'Tap any green-highlighted wall switch on the plan.'
      : (sws.length ? `Linked to ${sws.length} wall switch${sws.length > 1 ? 'es' : ''}.` : 'No switch linked — tap Pick Switch to assign one.');
    s.appendChild(lHint);
  }
  if ((it.type === 'greenhouse' || it.type === 'treehouse') && !HP.editingInterior) {
    const editRow = document.createElement('div');
    editRow.style.marginTop = '8px';
    const isGH = it.type === 'greenhouse';
    const b = btn(ic('home') + (isGH ? 'Edit Greenhouse Interior' : 'Edit Treehouse & Deck'), 'primary', () => HP.enterInterior(it));
    b.style.width = '100%';
    b.style.padding = '8px 10px';
    editRow.appendChild(b);
    s.appendChild(editRow);
  }
  // Nudge controls (helpful on both phone touch and mouse-only precision)
  if (HP.nudgeSelected) {
    const nf = document.createElement('div');
    nf.className = 'field';
    const stepM = ((HP.snapStep || 0.5) * 0.5).toFixed(2);
    nf.innerHTML = `<label>Nudge Position (${stepM}m step)</label>`;
    const nr = document.createElement('div'); nr.className = 'nudge-pad';
    const mkNudge = (glyph, aria, dx, dy) => {
      const nb = btn(glyph, '', () => {
        const st = HP.snapStep || 0.5;
        HP.nudgeSelected(dx * st, dy * st);
      });
      nb.setAttribute('aria-label', aria);
      nr.appendChild(nb);
    };
    mkNudge(ic('chev-l'), 'Nudge left', -1, 0);
    mkNudge(ic('up'), 'Nudge up', 0, -1);
    mkNudge(ic('down'), 'Nudge down', 0, 1);
    mkNudge(ic('chev-r'), 'Nudge right', 1, 0);
    nf.appendChild(nr);
    s.appendChild(nf);
  }
  // size steppers (visual footprint, shown in metres)
  const f = HP.footprint(it);
  if (it.type === 'treehouse') {
    treehouseControlsUI(s, def, it.v || 0, f.w, f.h,
      vi => { HP.pushUndo(); for (const m of HP.groupOf(it)) m.v = vi; HP.markDirty(); HP.saveState(); itemUI(it); },
      (nw, nh) => { HP.resizeItem(it, nw - f.w, nh - f.h); }
    );
  }
  const sizeF = document.createElement('div');
  sizeF.className = 'field';
  sizeF.innerHTML = `<label>Size — ${(f.w / 2).toFixed(1)}m × ${(f.h / 2).toFixed(1)}m</label>`;
  const sr = document.createElement('div'); sr.className = 'size-row';
  const mkStep = (label, dw, dh) => {
    const sp = document.createElement('span'); sp.className = 'sv'; sp.textContent = label;
    sr.appendChild(sp);
    sr.appendChild(btn('−', '', () => HP.resizeItem(it, dw, dh)));
    sr.appendChild(btn('+', '', () => HP.resizeItem(it, -dw, -dh)));
  };
  mkStep('W', -1, 0);
  mkStep('H', 0, -1);
  const defW = it.rot % 2 === 0 ? def.w : def.h;
  const defH = it.rot % 2 === 0 ? def.h : def.w;
  if (f.w !== defW || f.h !== defH) {
    const rs = btn(ic('reset'), '', () => {
      HP.resizeItem(it, defW - f.w, defH - f.h);
    });
    rs.title = 'Reset size to ' + (defW / 2).toFixed(1) + 'm × ' + (defH / 2).toFixed(1) + 'm';
    rs.setAttribute('aria-label', 'Reset size');
    sr.appendChild(rs);
  }
  sizeF.appendChild(sr);
  s.appendChild(sizeF);
  if (HP.isCabinet && HP.isCabinet(it)) {
    cabinetControlsUI(s, it, HP.groupOf(it), false, () => itemUI(it));
  } else if (def.colors.length > 1) {
    const cf = document.createElement('div'); cf.className = 'field';
    cf.innerHTML = '<label>Colour Variant</label>';
    const sw = document.createElement('div'); sw.className = 'swatches';
    def.colors.forEach((c, vi) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sw' + (vi === (it.v || 0) ? ' active' : '');
      b.style.background = c;
      b.title = 'Variant ' + (vi + 1);
      b.setAttribute('aria-label', 'Colour variant ' + (vi + 1));
      b.onclick = () => { HP.pushUndo(); for (const m of HP.groupOf(it)) m.v = vi; HP.markDirty(); HP.saveState(); itemUI(it); };
      sw.appendChild(b);
    });
    cf.appendChild(sw);
    s.appendChild(cf);
  }
  top.appendChild(s);
}

function roomSegCounts(r) {
  let walls = 0, doors = 0, wins = 0;
  const inR = new Set(r.cells.map(([x, y]) => x + ',' + y));
  const seen = {};
  for (const [x, y] of r.cells) {
    const edges = [['h', x, y], ['h', x, y + 1], ['v', x, y], ['v', x + 1, y]];
    for (const [d, ex, ey] of edges) {
      const k = d + ',' + ex + ',' + ey;
      if (seen[k] || !HP.cur().walls[k]) continue;
      seen[k] = 1; walls++;
      const f = HP.cur().walls[k].f;
      if (f === 'door') doors++; else if (f === 'window') wins++;
    }
  }
  return { walls, doors, wins };
}

function outdoorUI(cx, cy) {
  const top = $('#insp-top');
  top.innerHTML = '';
  const curLvl = HP.cur();
  curLvl.ceilings = curLvl.ceilings || {};
  const cellKey = HP.cellKey(cx, cy);
  const cellCeil = curLvl.ceilings[cellKey] || {};
  let curCeilStyle = (typeof cellCeil === 'string' ? cellCeil : (cellCeil.style || 'none')).toLowerCase();
  let curCeilColor = typeof cellCeil === 'object' ? (cellCeil.color || '') : '';
  const cellFloor = (curLvl.floors && curLvl.floors[cellKey]) || null;

  $('#edit-title').textContent = 'Outdoor Patio & Canopy';
  const s = document.createElement('div');
  s.className = 'insp-section';
  s.innerHTML = `
    <div class="field"><label>Location</label>
      <div style="font-size:12px;color:var(--text-dim)">Cell (${cx}, ${cy})${cellFloor ? ' · ' + cellFloor : ''}</div>
    </div>
    <div class="field"><label>Outdoor Flooring — click to apply</label><div class="fam-list" id="room-sw"></div></div>
    <div class="field"><label>Outdoor Canopy / Ceiling Style</label>
      <div class="seg wrap" id="outdoor-ceil-style-seg">
        <button class="seg-btn ${curCeilStyle === 'none' ? 'on' : ''}" data-style="none">Open Sky (None)</button>
        <button class="seg-btn ${curCeilStyle === 'pergola' ? 'on' : ''}" data-style="pergola">Pergola</button>
        <button class="seg-btn ${curCeilStyle === 'porch' ? 'on' : ''}" data-style="porch">Porch Soffit</button>
        <button class="seg-btn ${curCeilStyle === 'glass' ? 'on' : ''}" data-style="glass">Glass Canopy</button>
        <button class="seg-btn ${curCeilStyle === 'metal' ? 'on' : ''}" data-style="metal">Metal Awning</button>
        <button class="seg-btn ${curCeilStyle === 'sail' ? 'on' : ''}" data-style="sail">Sun Sail</button>
        <button class="seg-btn ${curCeilStyle === 'wood' ? 'on' : ''}" data-style="wood">Wood Beams</button>
      </div>
    </div>
    <div class="field"><label>Canopy Paint / Finish — click to apply</label><div class="swatches" id="room-ceil-sw"></div></div>
  `;
  top.appendChild(s);

  // Hook up outdoor flooring picker:
  floorSwatches($('#room-sw'), cellFloor, fam => {
    HP.pushUndo();
    curLvl.floors = curLvl.floors || {};
    curLvl.floors[cellKey] = fam;
    if (HP.invalidateFloors) HP.invalidateFloors(); else HP.invalidateRegions();
    HP.saveState(); HP.markDirty();
    if (HP.in3D && HP.world3d && HP.world3d.updateFloors) HP.world3d.updateFloors();
    outdoorUI(cx, cy);
    HP.status('Outdoor flooring set to ' + fam);
  });

  // Hook up outdoor canopy style seg:
  s.querySelectorAll('#outdoor-ceil-style-seg .seg-btn').forEach(b => {
    b.onclick = () => {
      HP.pushUndo();
      const st = b.dataset.style;
      if (st === 'none') {
        delete curLvl.ceilings[cellKey];
      } else {
        curLvl.ceilings[cellKey] = { style: st, color: curCeilColor || null };
      }
      HP.saveState(); HP.markDirty();
      if (HP.in3D && HP.world3d && HP.world3d.buildLevel) HP.world3d.buildLevel();
      outdoorUI(cx, cy);
      HP.status('Canopy style set to ' + st);
    };
  });

  // Hook up outdoor canopy swatches:
  ceilingSwatches($('#room-ceil-sw'), curCeilColor, col => {
    HP.pushUndo();
    if (curCeilStyle === 'none') curCeilStyle = 'pergola';
    curLvl.ceilings[cellKey] = { style: curCeilStyle, color: col };
    HP.saveState(); HP.markDirty();
    if (HP.in3D && HP.world3d && HP.world3d.buildLevel) HP.world3d.buildLevel();
    outdoorUI(cx, cy);
    HP.status(col ? 'Canopy painted: ' + col : 'Canopy color reset');
  });
}

function roomUI() {
  const top = $('#insp-top');
  const r = HP.regionAt(HP.selectedRoom.cx, HP.selectedRoom.cy);
  top.innerHTML = '';
  if (!r) {
    if (HP.selectedRoom && HP.selectedRoom.cx !== undefined && HP.selectedRoom.cy !== undefined) {
      outdoorUI(HP.selectedRoom.cx, HP.selectedRoom.cy);
      return;
    }
    HP.selectedRoom = null; projectUI(); return;
  }
  const cnt = roomSegCounts(r);
  const s = document.createElement('div');
  s.className = 'insp-section';
  $('#edit-title').textContent = 'Room Properties';
  const curWallScope = HP.roomWallScope = HP.roomWallScope || 'inside';
  const curWallStyle = HP.roomWallStyle ? HP.roomWallStyle(r, curWallScope) : 'plaster';
  const curLvl = HP.cur();
  curLvl.ceilings = curLvl.ceilings || {};
  curLvl.roomCeilings = curLvl.roomCeilings || {};
  const firstCellKey = HP.cellKey(r.cells[0][0], r.cells[0][1]);
  const curName = r.name || (curLvl.roomNames && r.cells.map(([cx, cy]) => curLvl.roomNames[HP.cellKey(cx, cy)]).find(Boolean)) || '';
  const cellCeil = curLvl.ceilings[firstCellKey];
  const roomCeil = (r.id !== undefined && curLvl.roomCeilings[r.id]) || cellCeil || {};
  let curCeilStyle = (typeof roomCeil === 'string' ? roomCeil : (roomCeil.style || 'plaster')).toLowerCase();
  let curCeilColor = typeof roomCeil === 'object' ? (roomCeil.color || '') : '';

  const CEIL_STYLE_DEFS = [
    ['plaster', 'Plaster', '#f4efe4'], ['coffered', 'Coffered', '#e8e2d5'],
    ['wood', 'Wood Planks', '#c49c71'], ['beams', 'Beams', '#8c5835'],
    ['tray', 'Tray', '#f5f0e6'], ['tin', 'Tin Tiles', '#d8dee6'],
    ['concrete', 'Concrete', '#a6adb5'], ['pergola', 'Pergola', '#9b6b43'],
    ['porch', 'Porch Soffit', '#cbe3eb'], ['glass', 'Glass', '#bae6fd'],
    ['metal', 'Metal', '#94a3b8'], ['sail', 'Sun Sail', '#f8fafc']
  ];
  const wallPreviewChip = k => (typeof WALL_MATERIAL_DEFS !== 'undefined' && WALL_MATERIAL_DEFS[k]) ? WALL_MATERIAL_DEFS[k].svg : '';

  s.innerHTML = `<div class="field"><label for="room-name-i">Room Name</label>
      <input type="text" id="room-name-i" value="${curName.replace(/"/g, '&quot;')}" placeholder="e.g. Bedroom">
      <button type="button" class="ibtn primary" id="room-name-apply" style="display:none;margin-top:8px">Apply Name</button></div>
    <div class="field"><label>Flooring — click to apply</label><div class="fam-list" id="room-sw"></div></div>
    <div class="field"><label>Apply Wall Changes To</label>
      <div class="seg" id="room-wall-scope-seg">
        <button type="button" class="seg-btn ${curWallScope === 'inside' ? 'on' : ''}" data-scope="inside">Only Inside</button>
        <button type="button" class="seg-btn ${curWallScope === 'exterior' ? 'on' : ''}" data-scope="exterior">Only Exterior</button>
        <button type="button" class="seg-btn ${curWallScope === 'both' ? 'on' : ''}" data-scope="both">Both Sides</button>
      </div>
    </div>
    <div class="field"><label>Wall Style / Material</label>
      <div class="finish-chip-grid" id="room-wall-style-seg">
        ${Object.keys(WALL_MATERIAL_DEFS).map(st => `
          <button type="button" class="finish-chip ${curWallStyle === st ? 'on' : ''}" data-style="${st}">
            <span class="fc-swatch">${wallPreviewChip(st)}</span>
            <span>${WALL_MATERIAL_DEFS[st].name}</span>
          </button>`).join('')}
      </div>
    </div>
    <div class="field"><label>Wall Paint — click to apply</label><div class="swatches" id="room-wall-sw"></div></div>
    <div class="field"><label>Ceiling Style &amp; Design</label>
      <div class="finish-chip-grid" id="room-ceil-style-seg">
        ${CEIL_STYLE_DEFS.map(([st, nm, col]) => `
          <button type="button" class="finish-chip ${curCeilStyle === st ? 'on' : ''}" data-style="${st}">
            <span class="fc-swatch" style="background:${col}"></span>
            <span>${nm}</span>
          </button>`).join('')}
      </div>
    </div>
    <div class="field"><label>Ceiling Paint / Finish — click to apply</label><div class="swatches" id="room-ceil-sw"></div></div>
    <div class="stat-row"><span class="k">Area</span><span class="v accent">${r.m2.toFixed(1)} m²</span></div>
    <div class="stat-row"><span class="k">Wall segments</span><span class="v">${cnt.walls}</span></div>
    <div class="stat-row"><span class="k">Doors</span><span class="v">${cnt.doors}</span></div>
    <div class="stat-row"><span class="k">Windows</span><span class="v">${cnt.wins}</span></div>
    <div class="btn-row" style="margin-top:8px"><button type="button" class="ibtn" id="room-sel-items">${ic('box')}Select Items in Room</button></div>`;
  top.appendChild(s);

  const selItemsBtn = $('#room-sel-items');
  if (selItemsBtn) {
    selItemsBtn.onclick = () => {
      const cellSet = new Set(r.cells.map(([cx, cy]) => cx + ',' + cy));
      const found = (HP.cur().furniture || []).filter(it => {
        const f = HP.footprint(it);
        const mx = Math.floor(f.x + f.w / 2), my = Math.floor(f.y + f.h / 2);
        return cellSet.has(mx + ',' + my);
      });
      if (!found.length) { HP.status('No items in this room'); return; }
      HP.selectedRoom = null;
      HP.selectedSet = found;
      HP.selected = found[0];
      HP.refreshContext(); HP.markDirty();
      HP.status('Selected ' + found.length + ' items in room');
    };
  }

  const roomScopeSeg = $('#room-wall-scope-seg');
  if (roomScopeSeg) {
    roomScopeSeg.querySelectorAll('.seg-btn').forEach(b => {
      b.onclick = () => {
        HP.roomWallScope = b.dataset.scope === 'both' ? 'both' : (b.dataset.scope === 'exterior' ? 'exterior' : 'inside');
        HP.status(
          HP.roomWallScope === 'both' ? 'Wall edits will apply inside & outside' :
          HP.roomWallScope === 'exterior' ? 'Wall edits will apply ONLY to exterior outside faces' :
          'Wall edits will apply only inside this room'
        );
        roomUI();
      };
    });
  }

  const roomStyleSeg = $('#room-wall-style-seg');
  if (roomStyleSeg) {
    roomStyleSeg.querySelectorAll('.finish-chip').forEach(b => {
      b.onclick = () => {
        HP.pushUndo();
        const st = b.dataset.style;
        const scope = HP.roomWallScope || 'inside';
        const n = HP.setRoomWallStyle(r, st, scope, { resetPaint: true });
        HP.invalidateRegions(); HP.saveState(); HP.markDirty();
        roomUI();
        if (scope === 'exterior' && n === 0) {
          HP.status('This room has no exterior walls');
        } else {
          const scopeTxt = scope === 'both' ? 'inside & outside' : scope === 'exterior' ? 'only exterior' : 'only inside';
          HP.status('Room walls (' + scopeTxt + ') set to ' + st);
        }
      };
    });
  }

  const roomCeilSeg = $('#room-ceil-style-seg');
  if (roomCeilSeg) {
    roomCeilSeg.querySelectorAll('.finish-chip').forEach(b => {
      b.onclick = () => {
        HP.pushUndo();
        const st = b.dataset.style;
        HP.setRoomCeilingStyle(r, st);
        HP.saveState(); HP.markDirty();
        roomUI();
        HP.status('Ceiling style set to ' + st);
      };
    });
  }

  const sw = $('#room-sw');
  const curFloor = HP.cur().floors[HP.cellKey(r.cells[0][0], r.cells[0][1])];
  floorSwatches(sw, curFloor, id => {         // floor applies instantly
    HP.pushUndo();
    for (const [x, y] of r.cells) HP.cur().floors[HP.cellKey(x, y)] = id;
    if (HP.invalidateFloors) HP.invalidateFloors(); else HP.invalidateRegions();
    HP.saveState();
    if (HP.in3D && HP.world3d && HP.world3d.updateFloors) {
      HP.world3d.updateFloors();
    }
  });
  wallSwatches($('#room-wall-sw'), HP.roomWallColor(r, curWallScope), col => {
    HP.pushUndo();
    const scope = HP.roomWallScope || 'inside';
    const n = HP.paintRoomWalls(r, col, scope);
    HP.invalidateRegions(); HP.saveState(); HP.markDirty();
    if (HP.in3D && HP.world3d && HP.world3d.buildLevel) HP.world3d.buildLevel();
    roomUI();
    if (scope === 'exterior' && n === 0) {
      HP.status('This room has no exterior walls');
    } else {
      const scopeTxt = scope === 'both' ? 'inside & outside' : scope === 'exterior' ? 'only exterior' : 'only inside';
      HP.status((col ? 'Room walls painted' : 'Room walls reset to default') + ' (' + scopeTxt + ')');
    }
  });
  ceilingSwatches($('#room-ceil-sw'), curCeilColor, col => {
    HP.pushUndo();
    HP.paintRoomCeiling(r, col);
    HP.saveState(); HP.markDirty();
    roomUI();
    HP.status(col ? 'Ceiling painted: ' + col : 'Ceiling reset to default');
  });

  const nameI = $('#room-name-i'), applyB = $('#room-name-apply');
  const origName = curName;
  nameI.addEventListener('input', () => {
    applyB.style.display = nameI.value.trim() !== origName ? 'inline-block' : 'none';
  });
  applyB.onclick = () => {
    HP.pushUndo();
    const name = nameI.value.trim();
    for (const [x, y] of r.cells) {
      const k = HP.cellKey(x, y);
      if (name) HP.cur().roomNames[k] = name; else delete HP.cur().roomNames[k];
    }
    HP.invalidateRegions(); HP.saveState(); HP.status('Room renamed');
    applyB.style.display = 'none';
  };

  const del = document.createElement('button');
  del.className = 'btn-danger'; del.textContent = 'Delete Room';
  del.onclick = () => HP.askDeleteRoom(r);
  s.appendChild(del);
}

/* delete-room: user picks the kind of deletion */
HP.askDeleteRoom = function (r) {
  showDialog({
    title: 'Delete Room',
    desc: `"${r.name || 'This room'}" (${r.m2.toFixed(1)} m²) — choose what to delete:`,
    buttons: [
      { label: 'Clear flooring & name only', cls: 'primary', fn: () => HP.deleteRoom(r, 'clear') },
      { label: 'Merge into neighbours (remove partition walls)', fn: () => HP.deleteRoom(r, 'merge') },
      { label: 'Cancel', fn: null },
    ],
  });
};
HP.deleteRoom = function (r, mode) {
  HP.pushUndo();
  if (mode === 'clear') {
    for (const [x, y] of r.cells) {
      const k = HP.cellKey(x, y);
      delete HP.cur().floors[k]; delete HP.cur().roomNames[k];
    }
  } else {
    const inR = new Set(r.cells.map(([x, y]) => x + ',' + y));
    for (const [x, y] of r.cells) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (inR.has(nx + ',' + ny)) continue;
        if (!HP.regionAt(nx, ny)) continue;          // outside → keep exterior wall
        const k = dx !== 0 ? HP.wallKey('v', Math.max(x, nx), y)
                           : HP.wallKey('h', x, Math.max(y, ny));
        delete HP.cur().walls[k];
      }
    }
  }
  HP.selectedRoom = null;
  if (mode === 'clear' && HP.invalidateFloors) HP.invalidateFloors();
  else HP.invalidateRegions();
  HP.saveState(); refreshInspector();
  if (HP.in3D && HP.world3d && HP.world3d.updateFloors) {
    HP.world3d.updateFloors();
  }
};

/* settings panel (gear tool) */
function settingsUI() {
  const top = $('#settings-panel');
  top.innerHTML = '';
  const s = document.createElement('div');
  s.innerHTML = `<div class="field"><label>Background colour</label><div class="swatches" id="bg-sw"></div></div>`;
  top.appendChild(s);

  const sw = $('#bg-sw');
  ['#aebfa0', '#8fb573', '#6f9e4e', '#4f7f39', '#c9bd8f', '#e8ecf1', '#333a45', '#20242a'].forEach(col => {
    const c = document.createElement('button');
    c.className = 'sw' + (HP.state.bg === col ? ' active' : '');
    c.style.background = col;
    c.onclick = () => { HP.state.bg = col; HP.invalidateRegions(); HP.saveState(); settingsUI(); };
    sw.appendChild(c);
  });
  const bgI = document.createElement('input');
  bgI.type = 'color';
  bgI.value = /^#/.test(HP.state.bg || '') ? HP.state.bg : '#aebfa0';
  bgI.style.cssText = 'width:34px;height:34px;border:2px solid var(--border);border-radius:7px;background:none;padding:0;cursor:pointer';
  bgI.oninput = () => { HP.state.bg = bgI.value; HP.invalidateRegions(); };
  bgI.onchange = () => { HP.saveState(); settingsUI(); };
  sw.appendChild(bgI);

  const thF = document.createElement('div'); thF.className = 'field';
  const curTheme = getThemePref();
  thF.innerHTML = `<label>Editor Theme</label>
    <div class="seg" id="ui-theme-seg">
      <button type="button" class="seg-btn ${curTheme === 'light' ? 'on' : ''}" data-th="light">Paper Light</button>
      <button type="button" class="seg-btn ${curTheme === 'dark' ? 'on' : ''}" data-th="dark">Blueprint Dark</button>
      <button type="button" class="seg-btn ${curTheme === 'auto' ? 'on' : ''}" data-th="auto">System</button>
    </div>`;
  thF.querySelectorAll('.seg-btn').forEach(b => {
    b.onclick = () => { applyTheme(b.dataset.th); settingsUI(); HP.markDirty(); };
  });
  s.insertBefore(thF, s.firstChild);

  const mkTog = (label, on, fn) => {
    const f = document.createElement('div'); f.className = 'field';
    f.innerHTML = `<label>${label}</label>`;
    const b = btn(on ? 'ON' : 'OFF', on ? 'primary' : '', () => { fn(); settingsUI(); });
    f.appendChild(b); s.appendChild(f);
  };
  mkTog('Grid lines', HP.showGrid, () => { HP.toggleGrid(); HP.saveState(); });

  const fStyle = document.createElement('div'); fStyle.className = 'field';
  const curFloorStyle = (HP.graphics3d && HP.graphics3d.getFloorStyle) ? HP.graphics3d.getFloorStyle() : (localStorage.getItem('hp_floor_style') || '3d');
  const styleDescText = st => st === 'photo'
    ? 'Smooth flat photographic slabs in 3D view.'
    : 'Physical beveled tiles, recessed grout seams, and tactile relief in 3D view.';
  fStyle.innerHTML = `
    <label for="ui-floor-style">Floor material style</label>
    <select id="ui-floor-style" class="insp-select">
      <option value="3d"${curFloorStyle === '3d' ? ' selected' : ''}>3D Relief (Beveled Pavers &amp; Planks)</option>
      <option value="photo"${curFloorStyle === 'photo' ? ' selected' : ''}>Photographic (Smooth Slabs)</option>
    </select>
    <div class="hint" id="ui-floor-style-desc" style="margin-top:4px">${styleDescText(curFloorStyle)}</div>
  `;
  const fStyleSel = fStyle.querySelector('#ui-floor-style');
  fStyleSel.onchange = () => {
    if (HP.graphics3d && HP.graphics3d.setFloorStyle) {
      HP.graphics3d.setFloorStyle(fStyleSel.value);
    } else {
      try { localStorage.setItem('hp_floor_style', fStyleSel.value); } catch (_) {}
    }
    const d = fStyle.querySelector('#ui-floor-style-desc');
    if (d) d.textContent = styleDescText(fStyleSel.value);
    const fs3 = $('#floor-style'), fs3d = $('#floor-style-desc');
    if (fs3) fs3.value = fStyleSel.value;
    if (fs3d) fs3d.textContent = styleDescText(fStyleSel.value);
  };
  s.appendChild(fStyle);
  if (HP.state.level > 0)
    mkTog('Ghost of floor below', HP.showUnderlay !== false,
      () => { HP.showUnderlay = HP.showUnderlay === false; HP.invalidateRegions(); HP.saveState(); });

  const helpRow = document.createElement('div'); helpRow.className = 'field';
  helpRow.innerHTML = '<label>Shortcuts &amp; Touch Guide</label>';
  helpRow.appendChild(btn(ic('help') + 'View Shortcuts &amp; Gestures', '', () => HP.openHelp && HP.openHelp()));
  s.appendChild(helpRow);

  if (HP.state.levels.length > 1) {
    const d = document.createElement('button');
    d.type = 'button';
    d.className = 'btn-danger'; d.textContent = 'Delete Floor ' + (HP.state.level + 1);
    d.onclick = () => showDialog({
      title: 'Delete Floor ' + (HP.state.level + 1) + '?',
      desc: 'All walls, flooring and furniture on this floor will be removed.',
      buttons: [
        { label: 'Delete floor', cls: 'danger', fn: () => { HP.removeLevel(); refreshInspector(); } },
        { label: 'Cancel', fn: null },
      ],
    });
    s.appendChild(d);
  }

  const v = document.createElement('div');
  v.className = 'hint';
  v.style.marginTop = '14px';
  const badgeVer = (document.getElementById('btn-ver')?.textContent || '').replace(/\s*✓.*/, '').trim();
  v.textContent = 'Build ' + (badgeVer || HP.VERSION || '?') + ' — House Designer';
  s.appendChild(v);
}

const FLOOR_GRP_CAT = {
  wood: 'wood', walnut: 'wood', parquet: 'wood', bamboo: 'wood', laminate: 'wood', whitewash: 'wood', herring: 'wood', cork: 'wood',
  tile: 'tile', checker: 'tile', terracotta: 'tile', mosaic: 'tile', hextile: 'tile', vinyl: 'tile', lino: 'tile', terrazzo: 'tile',
  marble: 'stone', concrete: 'stone', slate: 'stone', pebble: 'stone', travertine: 'stone', granite: 'stone', brick: 'stone', onyx: 'stone',
  carpet: 'carpet', tatami: 'carpet', foam: 'carpet', gym: 'carpet',
  deck: 'outdoor', grass: 'outdoor', gravel: 'outdoor', sand: 'outdoor', dirt: 'outdoor', mulch: 'outdoor', flagstone: 'outdoor'
};
let floorCatFilter = 'all', floorTextFilter = '';

/* grouped floor swatches — filterable by category & query, plus Recent strip */
function floorSwatches(wrap, activeId, onPick) {
  if (!wrap) return;
  if (wrap._io) { wrap._io.disconnect(); wrap._io = null; }
  wrap.innerHTML = '';

  const pickMat = id => {
    pushRecent('hp_recent_floors', id, 6);
    onPick(id);
    wrap.querySelectorAll('.sw').forEach(x => x.classList.toggle('active', x.dataset.mat === id));
  };

  const ctrl = document.createElement('div');
  const qWrap = document.createElement('div'); qWrap.className = 'cat-search-wrap';
  const inp = document.createElement('input');
  inp.type = 'search'; inp.className = 'cat-search';
  inp.placeholder = `Filter ${HP.FLOOR_MATS.length} floors (oak, marble, tile…)`;
  inp.setAttribute('aria-label', 'Filter flooring materials');
  inp.value = floorTextFilter;
  const clrBtn = document.createElement('button');
  clrBtn.type = 'button'; clrBtn.className = 'cat-search-clear' + (floorTextFilter ? '' : ' hidden');
  clrBtn.setAttribute('aria-label', 'Clear floor filter');
  clrBtn.innerHTML = ic('close');
  qWrap.appendChild(inp); qWrap.appendChild(clrBtn);
  ctrl.appendChild(qWrap);

  const tabs = document.createElement('div'); tabs.className = 'cat-tabs';
  for (const [cid, cname] of [['all', 'All'], ['wood', 'Wood'], ['tile', 'Tile'], ['stone', 'Stone'], ['carpet', 'Carpet'], ['outdoor', 'Outdoor']]) {
    const tb = document.createElement('button');
    tb.type = 'button';
    tb.className = 'cat-tab' + (floorCatFilter === cid ? ' active' : '');
    tb.textContent = cname;
    tb.onclick = () => { floorCatFilter = cid; renderList(); };
    tabs.appendChild(tb);
  }
  ctrl.appendChild(tabs);
  wrap.appendChild(ctrl);

  const listWrap = document.createElement('div');
  wrap.appendChild(listWrap);

  const renderList = () => {
    if (wrap._io) { wrap._io.disconnect(); wrap._io = null; }
    listWrap.innerHTML = '';
    tabs.querySelectorAll('.cat-tab').forEach(tb => {
      tb.classList.toggle('active', tb.textContent.toLowerCase() === floorCatFilter || (floorCatFilter === 'all' && tb.textContent === 'All'));
    });
    const q = (floorTextFilter || '').trim().toLowerCase();
    clrBtn.classList.toggle('hidden', !q);

    if (!q && floorCatFilter === 'all') {
      const recents = readList('hp_recent_floors').filter(id => HP.FLOOR_MATS.some(m => m.id === id));
      if (recents.length) {
        const rh = document.createElement('div'); rh.className = 'fam-h'; rh.textContent = 'Recently Used';
        listWrap.appendChild(rh);
        const rrow = document.createElement('div'); rrow.className = 'swatches fam-row';
        for (const id of recents) {
          const m = HP.FLOOR_MATS.find(x => x.id === id);
          if (!m) continue;
          const c = document.createElement('button');
          c.type = 'button'; c.dataset.mat = m.id;
          c.className = 'sw' + (m.id === activeId ? ' active' : '');
          c.style.background = m.col || '#e8e2d6';
          const img = document.createElement('img');
          img.draggable = false; img.alt = ''; img.decoding = 'async';
          img.src = 'textures/' + m.id + '.jpg';
          c.appendChild(img);
          const i = document.createElement('i'); i.textContent = m.name; c.appendChild(i);
          c.onclick = () => pickMat(m.id);
          rrow.appendChild(c);
        }
        listWrap.appendChild(rrow);
      }
    }

    let totalShown = 0;
    for (const base of HP.FLOOR_MATS) {
      if (base.fam || base.grp) continue;
      if (floorCatFilter !== 'all' && (FLOOR_GRP_CAT[base.id] || 'stone') !== floorCatFilter) continue;
      const allFam = [base, ...HP.FLOOR_MATS.filter(m => (m.grp || m.fam) === base.id)];
      const fam = q
        ? (base.name.toLowerCase().includes(q) ? allFam : allFam.filter(m => m.name.toLowerCase().includes(q)))
        : allFam;
      if (!fam.length) continue;
      totalShown += fam.length;
      const h = document.createElement('div');
      h.className = 'fam-h'; h.textContent = base.name;
      listWrap.appendChild(h);
      const row = document.createElement('div');
      row.className = 'swatches fam-row';
      listWrap.appendChild(row);
      for (const m of fam) {
        const c = document.createElement('button');
        c.type = 'button'; c.dataset.mat = m.id;
        c.className = 'sw' + (m.id === activeId ? ' active' : '');
        c.style.background = m.col || '#e8e2d6';
        const img = document.createElement('img');
        img.draggable = false; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
        img.src = 'textures/' + m.id + '.jpg';
        c.appendChild(img);
        const i = document.createElement('i'); i.textContent = m.name; c.appendChild(i);
        c.onclick = () => pickMat(m.id);
        row.appendChild(c);
      }
    }
    if (!totalShown) {
      const em = document.createElement('div'); em.className = 'cat-empty';
      em.innerHTML = '<span>No matching floor material.</span>';
      const rb = btn('Show All Floors', 'primary', () => {
        floorCatFilter = 'all'; floorTextFilter = ''; inp.value = ''; renderList();
      });
      em.appendChild(rb);
      listWrap.appendChild(em);
    }
  };
  let fTimer = null;
  inp.addEventListener('input', () => {
    clearTimeout(fTimer);
    fTimer = setTimeout(() => { floorTextFilter = inp.value; renderList(); }, 70);
  });
  clrBtn.onclick = () => { floorTextFilter = ''; inp.value = ''; renderList(); inp.focus(); };
  renderList();
}

/* wall paint swatches + custom colour picker */
function wallSwatches(wrap, activeCol, onPick) {
  if (!wrap) return;
  wrap.innerHTML = '';
  for (const p of (HP.WALL_PAINTS || [])) {
    const b = document.createElement('button');
    b.className = 'sw' + ((activeCol || '') === p.id ? ' active' : '');
    b.style.background = p.col;
    b.title = p.name;
    const nm = document.createElement('i'); nm.textContent = p.name; b.appendChild(nm);
    b.onclick = () => {
      onPick(p.id);
      wrap.querySelectorAll('.sw').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
    };
    wrap.appendChild(b);
  }
  const cust = document.createElement('div');
  const isCust = /^#[0-9a-f]{6}$/i.test(activeCol || '');
  cust.className = 'sw sw-custom' + (isCust ? ' active' : '');
  cust.style.background = isCust ? activeCol : '#d6dfd4';
  cust.title = 'Custom wall colour';
  const ci = document.createElement('input');
  ci.type = 'color';
  ci.setAttribute('aria-label', 'Custom wall colour');
  ci.value = isCust ? activeCol : '#d6dfd4';
  ci.oninput = () => {
    wrap.querySelectorAll('.sw').forEach(x => x.classList.remove('active'));
    cust.style.background = ci.value;
    cust.classList.add('active');
    onPick(ci.value);
  };
  const cl = document.createElement('i'); cl.textContent = 'Custom';
  cust.appendChild(ci); cust.appendChild(cl);
  wrap.appendChild(cust);
}

const CEILING_PAINTS = [
  { id: '#ffffff', col: '#ffffff', name: 'Pure White' },
  { id: '#f8fafc', col: '#f8fafc', name: 'Bright Off-White' },
  { id: '#f4efe4', col: '#f4efe4', name: 'Warm Plaster' },
  { id: '#fdf6e2', col: '#fdf6e2', name: 'Antique Cream' },
  { id: '#f5ede1', col: '#f5ede1', name: 'Soft Linen' },
  { id: '#cbd5e1', col: '#cbd5e1', name: 'Light Slate' },
  { id: '#94a3b8', col: '#94a3b8', name: 'Architectural Gray' },
  { id: '#334155', col: '#334155', name: 'Dark Charcoal' },
  { id: '#0f172a', col: '#0f172a', name: 'Matte Black' },
  { id: '#d4b28c', col: '#d4b28c', name: 'Natural Oak' },
  { id: '#6e4726', col: '#6e4726', name: 'Rich Walnut' },
  { id: '#3e2715', col: '#3e2715', name: 'Dark Espresso' },
  { id: '#cbe3eb', col: '#cbe3eb', name: 'Porch Blue' },
  { id: '#dcfce7', col: '#dcfce7', name: 'Sage Tint' },
  { id: '#c26d53', col: '#c26d53', name: 'Warm Terracotta' },
];

function ceilingSwatches(wrap, activeCol, onPick) {
  if (!wrap) return;
  wrap.innerHTML = '';
  for (const p of CEILING_PAINTS) {
    const b = document.createElement('button');
    b.className = 'sw' + ((activeCol || '').toLowerCase() === p.id.toLowerCase() ? ' active' : '');
    b.style.background = p.col;
    b.title = p.name;
    const nm = document.createElement('i'); nm.textContent = p.name; b.appendChild(nm);
    b.onclick = () => {
      onPick(p.id);
      wrap.querySelectorAll('.sw').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
    };
    wrap.appendChild(b);
  }
  const cust = document.createElement('div');
  const isCust = /^#[0-9a-f]{6}$/i.test(activeCol || '') && !CEILING_PAINTS.some(p => p.id.toLowerCase() === (activeCol || '').toLowerCase());
  cust.className = 'sw sw-custom' + (isCust ? ' active' : '');
  cust.style.background = /^#[0-9a-f]{6}$/i.test(activeCol || '') ? activeCol : '#ffffff';
  cust.title = 'Custom ceiling colour';
  const ci = document.createElement('input');
  ci.type = 'color';
  ci.setAttribute('aria-label', 'Custom ceiling colour');
  ci.value = /^#[0-9a-f]{6}$/i.test(activeCol || '') ? activeCol : '#ffffff';
  ci.oninput = () => {
    wrap.querySelectorAll('.sw').forEach(x => x.classList.remove('active'));
    cust.style.background = ci.value;
    cust.classList.add('active');
    onPick(ci.value);
  };
  const cl = document.createElement('i'); cl.textContent = 'Custom';
  cust.appendChild(ci); cust.appendChild(cl);
  wrap.appendChild(cust);
}

HP.setRoomCeilingStyle = function (r, style) {
  if (!r || !r.cells) return;
  const lvl = HP.cur();
  lvl.ceilings = lvl.ceilings || {};
  lvl.roomCeilings = lvl.roomCeilings || {};
  const firstKey = HP.cellKey(r.cells[0][0], r.cells[0][1]);
  const cur = (r.id !== undefined && lvl.roomCeilings[r.id]) || lvl.ceilings[firstKey] || {};
  const col = typeof cur === 'object' ? (cur.color || null) : null;
  const conf = { style, color: col };
  if (r.id !== undefined) lvl.roomCeilings[r.id] = conf;
  for (const [x, y] of r.cells) lvl.ceilings[HP.cellKey(x, y)] = conf;
  if (HP.in3D && HP.world3d && HP.world3d.buildLevel) HP.world3d.buildLevel();
};

HP.paintRoomCeiling = function (r, color) {
  if (!r || !r.cells) return;
  const lvl = HP.cur();
  lvl.ceilings = lvl.ceilings || {};
  lvl.roomCeilings = lvl.roomCeilings || {};
  const firstKey = HP.cellKey(r.cells[0][0], r.cells[0][1]);
  const cur = (r.id !== undefined && lvl.roomCeilings[r.id]) || lvl.ceilings[firstKey] || {};
  const st = typeof cur === 'object' ? (cur.style || 'plaster') : (cur || 'plaster');
  const conf = { style: st, color };
  if (r.id !== undefined) lvl.roomCeilings[r.id] = conf;
  for (const [x, y] of r.cells) lvl.ceilings[HP.cellKey(x, y)] = conf;
  if (HP.in3D && HP.world3d && HP.world3d.buildLevel) HP.world3d.buildLevel();
};

/* Wall and Door style definitions with rich visual preview cards */
const WALL_MATERIAL_DEFS = {
  plaster: {
    name: 'Plaster',
    desc: 'Smooth painted architectural plaster',
    svg: `<svg width="100%" height="100%" viewBox="0 0 80 40"><rect width="80" height="40" fill="#f5f0e6"/><circle cx="20" cy="15" r="1.2" fill="#e2dcd2"/><circle cx="55" cy="28" r="1.5" fill="#e2dcd2"/><circle cx="68" cy="10" r="1.2" fill="#e2dcd2"/><circle cx="35" cy="30" r="1.2" fill="#e2dcd2"/></svg>`
  },
  brick: {
    name: 'Brick',
    desc: 'Kiln-fired running bond clay brick',
    svg: `<svg width="100%" height="100%" viewBox="0 0 80 40"><rect width="80" height="40" fill="#c5beaf"/><rect x="2" y="2" width="22" height="7" rx="1.5" fill="#833223"/><rect x="28" y="2" width="22" height="7" rx="1.5" fill="#973e2d"/><rect x="54" y="2" width="24" height="7" rx="1.5" fill="#782a1d"/><rect x="0" y="11" width="13" height="7" rx="1.5" fill="#883424"/><rect x="17" y="11" width="22" height="7" rx="1.5" fill="#51190f"/><rect x="43" y="11" width="22" height="7" rx="1.5" fill="#a04533"/><rect x="69" y="11" width="11" height="7" rx="1.5" fill="#833223"/><rect x="2" y="20" width="22" height="7" rx="1.5" fill="#933b2b"/><rect x="28" y="20" width="22" height="7" rx="1.5" fill="#592116"/><rect x="54" y="20" width="24" height="7" rx="1.5" fill="#8d3727"/><rect x="0" y="29" width="13" height="7" rx="1.5" fill="#a8523e"/><rect x="17" y="29" width="22" height="7" rx="1.5" fill="#833223"/><rect x="43" y="29" width="22" height="7" rx="1.5" fill="#702519"/><rect x="69" y="29" width="11" height="7" rx="1.5" fill="#883424"/></svg>`
  },
  stone: {
    name: 'Stone',
    desc: 'Stacked ashlar limestone & slate',
    svg: `<svg width="100%" height="100%" viewBox="0 0 80 40"><rect width="80" height="40" fill="#2d2822"/><rect x="2" y="2" width="34" height="9" rx="1.5" fill="#8d867a"/><rect x="40" y="2" width="38" height="9" rx="1.5" fill="#77736b"/><rect x="2" y="14" width="22" height="10" rx="1.5" fill="#a3998a"/><rect x="27" y="14" width="30" height="10" rx="1.5" fill="#68655e"/><rect x="60" y="14" width="18" height="10" rx="1.5" fill="#9b9284"/><rect x="2" y="27" width="45" height="11" rx="1.5" fill="#77736b"/><rect x="50" y="27" width="28" height="11" rx="1.5" fill="#8d867a"/></svg>`
  },
  wood: {
    name: 'Wood',
    desc: 'Vertical timber slat cladding',
    svg: `<svg width="100%" height="100%" viewBox="0 0 80 40"><rect width="80" height="40" fill="#2a1a0c"/><rect x="0" y="0" width="18" height="40" fill="#b7956f"/><line x1="9" y1="0" x2="9" y2="40" stroke="rgba(0,0,0,0.15)" stroke-width="1"/><rect x="20" y="0" width="18" height="40" fill="#c19f79"/><line x1="29" y1="0" x2="29" y2="40" stroke="rgba(0,0,0,0.15)" stroke-width="1"/><rect x="40" y="0" width="18" height="40" fill="#ab8a64"/><line x1="49" y1="0" x2="49" y2="40" stroke="rgba(0,0,0,0.15)" stroke-width="1"/><rect x="60" y="0" width="20" height="40" fill="#bd9c75"/><line x1="70" y1="0" x2="70" y2="40" stroke="rgba(0,0,0,0.15)" stroke-width="1"/></svg>`
  },
  tile: {
    name: 'Tile',
    desc: 'Glossy ceramic subway tiles',
    svg: `<svg width="100%" height="100%" viewBox="0 0 80 40"><rect width="80" height="40" fill="#b6b0a4"/><rect x="2" y="2" width="23" height="16" fill="#f4efe6"/><rect x="28" y="2" width="23" height="16" fill="#f4efe6"/><rect x="54" y="2" width="24" height="16" fill="#f4efe6"/><rect x="2" y="21" width="23" height="17" fill="#f4efe6"/><rect x="28" y="21" width="23" height="17" fill="#f4efe6"/><rect x="54" y="21" width="24" height="17" fill="#f4efe6"/></svg>`
  },
  concrete: {
    name: 'Concrete',
    desc: 'Board-formed modern architectural concrete',
    svg: `<svg width="100%" height="100%" viewBox="0 0 80 40"><rect width="80" height="40" fill="#b8bcbe"/><line x1="0" y1="13" x2="80" y2="13" stroke="#8a9094" stroke-width="1.2"/><line x1="0" y1="27" x2="80" y2="27" stroke="#8a9094" stroke-width="1.2"/><circle cx="15" cy="7" r="1.8" fill="#5a6064"/><circle cx="65" cy="7" r="1.8" fill="#5a6064"/><circle cx="15" cy="20" r="1.8" fill="#5a6064"/><circle cx="65" cy="20" r="1.8" fill="#5a6064"/><circle cx="15" cy="33" r="1.8" fill="#5a6064"/><circle cx="65" cy="33" r="1.8" fill="#5a6064"/></svg>`
  },
  marble: {
    name: 'Marble',
    desc: 'Polished Calacatta marble with gold veins',
    svg: `<svg width="100%" height="100%" viewBox="0 0 80 40"><rect width="80" height="40" fill="#f8fafc"/><path d="M0,8 Q25,12 45,28 T80,32" stroke="#94a3b8" stroke-width="1.4" fill="none"/><path d="M20,0 Q35,18 60,22 T80,10" stroke="#cbd5e1" stroke-width="1.2" fill="none"/><path d="M40,24 Q55,26 80,38" stroke="#d97706" stroke-width="0.8" fill="none" opacity="0.6"/></svg>`
  },
  shiplap: {
    name: 'Shiplap',
    desc: 'Horizontal painted farmhouse wood siding',
    svg: `<svg width="100%" height="100%" viewBox="0 0 80 40"><rect width="80" height="40" fill="#f5f5f2"/><line x1="0" y1="8" x2="80" y2="8" stroke="#262626" stroke-width="1.2"/><line x1="0" y1="16" x2="80" y2="16" stroke="#262626" stroke-width="1.2"/><line x1="0" y1="24" x2="80" y2="24" stroke="#262626" stroke-width="1.2"/><line x1="0" y1="32" x2="80" y2="32" stroke="#262626" stroke-width="1.2"/></svg>`
  },
  brick_white: {
    name: 'White Brick',
    desc: 'Whitewashed heritage running bond brick',
    svg: `<svg width="100%" height="100%" viewBox="0 0 80 40"><rect width="80" height="40" fill="#d8d3c8"/><rect x="2" y="2" width="22" height="7" rx="1.5" fill="#f4f1ea"/><rect x="28" y="2" width="22" height="7" rx="1.5" fill="#ede8df"/><rect x="54" y="2" width="24" height="7" rx="1.5" fill="#f8f5ee"/><rect x="0" y="11" width="13" height="7" rx="1.5" fill="#ece6dd"/><rect x="17" y="11" width="22" height="7" rx="1.5" fill="#f5f2eb"/><rect x="43" y="11" width="22" height="7" rx="1.5" fill="#eae3d8"/><rect x="69" y="11" width="11" height="7" rx="1.5" fill="#f2ede4"/><rect x="2" y="20" width="22" height="7" rx="1.5" fill="#f6f3ec"/><rect x="28" y="20" width="22" height="7" rx="1.5" fill="#ece6dd"/><rect x="54" y="20" width="24" height="7" rx="1.5" fill="#f0eae0"/><rect x="0" y="29" width="13" height="7" rx="1.5" fill="#f4f0e8"/><rect x="17" y="29" width="22" height="7" rx="1.5" fill="#e8e2d6"/><rect x="43" y="29" width="22" height="7" rx="1.5" fill="#f7f4ed"/><rect x="69" y="29" width="11" height="7" rx="1.5" fill="#ede7dc"/></svg>`
  },
  glass: {
    name: 'Glass',
    desc: 'Architectural curtain partition',
    svg: `<svg width="100%" height="100%" viewBox="0 0 80 40"><rect width="80" height="40" fill="#1e2023"/><rect x="2" y="3" width="76" height="34" fill="#cde5eb" fill-opacity="0.55"/><polygon points="20,3 32,3 12,37 0,37" fill="#ffffff" fill-opacity="0.35"/><line x1="40" y1="0" x2="40" y2="40" stroke="#1e2023" stroke-width="2"/></svg>`
  }
};

const DOOR_STYLE_DEFS = {
  panel: {
    name: 'Classic',
    desc: '4-panel stile & rail with brass lever',
    svg: `<svg width="100%" height="100%" viewBox="0 0 60 40"><rect x="18" y="2" width="24" height="36" rx="1.5" fill="#f2ece2" stroke="#4a3e35" stroke-width="1.2"/><rect x="21" y="5" width="8" height="12" rx="1" fill="#ded7ca" stroke="#b0a89a" stroke-width="0.8"/><rect x="31" y="5" width="8" height="12" rx="1" fill="#ded7ca" stroke="#b0a89a" stroke-width="0.8"/><rect x="21" y="20" width="8" height="15" rx="1" fill="#ded7ca" stroke="#b0a89a" stroke-width="0.8"/><rect x="31" y="20" width="8" height="15" rx="1" fill="#ded7ca" stroke="#b0a89a" stroke-width="0.8"/><circle cx="39" cy="20" r="1.4" fill="#c89d46"/><line x1="39" y1="20" x2="35" y2="20" stroke="#c89d46" stroke-width="1.2"/></svg>`
  },
  slide: {
    name: 'Sliding Barn',
    desc: 'Timber slab with Z-brace & track rollers',
    svg: `<svg width="100%" height="100%" viewBox="0 0 60 40"><line x1="4" y1="4" x2="56" y2="4" stroke="#1a1b1d" stroke-width="2.5"/><circle cx="24" cy="4" r="2.2" fill="#1a1b1d"/><circle cx="44" cy="4" r="2.2" fill="#1a1b1d"/><rect x="16" y="7" width="34" height="31" rx="1" fill="#6a4c33" stroke="#422e1e" stroke-width="1"/><line x1="16" y1="22" x2="50" y2="22" stroke="#583e29" stroke-width="2"/><line x1="16" y1="7" x2="50" y2="22" stroke="#583e29" stroke-width="1.8"/><line x1="50" y1="22" x2="16" y2="38" stroke="#583e29" stroke-width="1.8"/><rect x="44" y="20" width="2" height="6" rx="0.5" fill="#1a1b1d"/></svg>`
  },
  glass: {
    name: 'Glass French',
    desc: 'Dark bronze frame & 8 divided lites',
    svg: `<svg width="100%" height="100%" viewBox="0 0 60 40"><rect x="18" y="2" width="24" height="36" rx="1.5" fill="#1f2124"/><rect x="21" y="5" width="18" height="30" fill="#bfe3ea" fill-opacity="0.6"/><line x1="30" y1="5" x2="30" y2="35" stroke="#1f2124" stroke-width="1.2"/><line x1="21" y1="13" x2="39" y2="13" stroke="#1f2124" stroke-width="1"/><line x1="21" y1="21" x2="39" y2="21" stroke="#1f2124" stroke-width="1"/><line x1="21" y1="29" x2="39" y2="29" stroke="#1f2124" stroke-width="1"/><circle cx="38" cy="21" r="1.2" fill="#1a1c1e"/></svg>`
  },
  modern: {
    name: 'Modern',
    desc: 'Flush walnut slab with metallic inlays',
    svg: `<svg width="100%" height="100%" viewBox="0 0 60 40"><rect x="18" y="2" width="24" height="36" rx="1.5" fill="#2d2e32" stroke="#1c1d1f" stroke-width="1.2"/><line x1="20" y1="10" x2="40" y2="10" stroke="#dce0e5" stroke-width="1"/><line x1="20" y1="17" x2="40" y2="17" stroke="#dce0e5" stroke-width="1"/><line x1="20" y1="24" x2="40" y2="24" stroke="#dce0e5" stroke-width="1"/><line x1="20" y1="31" x2="40" y2="31" stroke="#dce0e5" stroke-width="1"/><line x1="38" y1="14" x2="38" y2="28" stroke="#dce0e5" stroke-width="1.8"/></svg>`
  },
  slideglass: {
    name: 'Slide Glass',
    desc: 'Aluminum patio slider with clear glass',
    svg: `<svg width="100%" height="100%" viewBox="0 0 60 40"><rect x="10" y="3" width="40" height="34" fill="#282b30" stroke="#1c1d1f" stroke-width="1"/><rect x="13" y="6" width="16" height="28" fill="#bfe3ea" fill-opacity="0.6"/><rect x="31" y="6" width="16" height="28" fill="#bfe3ea" fill-opacity="0.6"/><line x1="29" y1="3" x2="29" y2="37" stroke="#282b30" stroke-width="2"/><line x1="27" y1="15" x2="27" y2="25" stroke="#d0d3d8" stroke-width="1.4"/></svg>`
  },
  archway: {
    name: 'Archway',
    desc: 'Cased architectural walkthrough archway without a door leaf',
    svg: `<svg width="100%" height="100%" viewBox="0 0 60 40"><rect x="16" y="2" width="28" height="36" rx="1" fill="#ede8df" stroke="#4a3e35" stroke-width="1.2"/><path d="M 21 38 L 21 16 A 9 9 0 0 1 39 16 L 39 38 Z" fill="#2d3035"/><path d="M 21 16 A 9 9 0 0 1 39 16" stroke="#f8fafc" stroke-width="1.4" fill="none"/><line x1="16" y1="16" x2="21" y2="16" stroke="#4a3e35" stroke-width="1"/><line x1="39" y1="16" x2="44" y2="16" stroke="#4a3e35" stroke-width="1"/></svg>`
  },
  arched: {
    name: 'Arched Door',
    desc: 'Classic raised 4-panel door leaf with an arched top frame',
    svg: `<svg width="100%" height="100%" viewBox="0 0 60 40"><rect x="16" y="2" width="28" height="36" rx="1" fill="#4a3e35" stroke="#332a22" stroke-width="1.2"/><path d="M 20 38 L 20 15 A 10 10 0 0 1 40 15 L 40 38 Z" fill="#f2ece2" stroke="#4a3e35" stroke-width="1.2"/><path d="M 23 18 A 7 7 0 0 1 37 18 L 37 22 L 23 22 Z" fill="#ded7ca" stroke="#b0a89a" stroke-width="0.8"/><rect x="23" y="24" width="6" height="12" rx="0.8" fill="#ded7ca" stroke="#b0a89a" stroke-width="0.8"/><rect x="31" y="24" width="6" height="12" rx="0.8" fill="#ded7ca" stroke="#b0a89a" stroke-width="0.8"/><circle cx="38" cy="24" r="1.3" fill="#c89d46"/></svg>`
  }
};
HP.DOOR_STYLE_DEFS = DOOR_STYLE_DEFS;

const WINDOW_STYLE_DEFS = {
  casement: {
    name: 'Casement',
    desc: 'Side-hinged casement leaf swinging inward or outward',
    svg: `<svg width="100%" height="100%" viewBox="0 0 60 40"><rect x="14" y="4" width="32" height="32" fill="#22252a" stroke="#181a1d" stroke-width="1.2"/><rect x="18" y="8" width="24" height="24" fill="#bfe3ea" fill-opacity="0.6"/><line x1="30" y1="8" x2="30" y2="32" stroke="#22252a" stroke-width="1.5"/><line x1="18" y1="20" x2="42" y2="20" stroke="#22252a" stroke-width="1.2"/><circle cx="28" cy="20" r="1.2" fill="#c9a44e"/></svg>`
  },
  awning: {
    name: 'Awning',
    desc: 'Top-hinged sash tilting outward from the bottom with stay arms',
    svg: `<svg width="100%" height="100%" viewBox="0 0 60 40"><rect x="14" y="4" width="32" height="32" fill="#22252a" stroke="#181a1d" stroke-width="1.2"/><polygon points="18,8 42,8 44,28 16,28" fill="#bfe3ea" fill-opacity="0.6"/><line x1="14" y1="6" x2="46" y2="6" stroke="#c9a44e" stroke-width="2"/><line x1="18" y1="8" x2="16" y2="28" stroke="#cbd5e1" stroke-width="1.2"/><line x1="42" y1="8" x2="44" y2="28" stroke="#cbd5e1" stroke-width="1.2"/><circle cx="30" cy="27" r="1.4" fill="#c9a44e"/></svg>`
  },
  hopper: {
    name: 'Hopper',
    desc: 'Bottom-hinged transom sash tilting inward from the top',
    svg: `<svg width="100%" height="100%" viewBox="0 0 60 40"><rect x="14" y="4" width="32" height="32" fill="#22252a" stroke="#181a1d" stroke-width="1.2"/><polygon points="16,12 44,12 42,32 18,32" fill="#bfe3ea" fill-opacity="0.6"/><line x1="14" y1="34" x2="46" y2="34" stroke="#c9a44e" stroke-width="2"/><line x1="16" y1="12" x2="18" y2="32" stroke="#cbd5e1" stroke-width="1.2"/><line x1="44" y1="12" x2="42" y2="32" stroke="#cbd5e1" stroke-width="1.2"/><circle cx="30" cy="13" r="1.4" fill="#c9a44e"/></svg>`
  },
  slider: {
    name: 'Gliding Slider',
    desc: 'Horizontal bypass sashes sliding smoothly along dual tracks',
    svg: `<svg width="100%" height="100%" viewBox="0 0 60 40"><rect x="12" y="5" width="36" height="30" fill="#22252a" stroke="#181a1d" stroke-width="1.2"/><rect x="15" y="8" width="14" height="24" fill="#bfe3ea" fill-opacity="0.5"/><rect x="29" y="8" width="16" height="24" fill="#bfe3ea" fill-opacity="0.7" stroke="#334155" stroke-width="1"/><line x1="12" y1="5" x2="48" y2="5" stroke="#94a3b8" stroke-width="1.5"/><line x1="12" y1="35" x2="48" y2="35" stroke="#94a3b8" stroke-width="1.5"/><line x1="31" y1="16" x2="31" y2="24" stroke="#c9a44e" stroke-width="1.4"/></svg>`
  },
  single_hung: {
    name: 'Single Hung',
    desc: 'Traditional vertical sliding sash counterbalanced to glide up',
    svg: `<svg width="100%" height="100%" viewBox="0 0 60 40"><rect x="16" y="4" width="28" height="32" fill="#22252a" stroke="#181a1d" stroke-width="1.2"/><rect x="19" y="7" width="22" height="12" fill="#bfe3ea" fill-opacity="0.5"/><rect x="19" y="19" width="22" height="14" fill="#bfe3ea" fill-opacity="0.75" stroke="#334155" stroke-width="1"/><line x1="19" y1="19" x2="41" y2="19" stroke="#94a3b8" stroke-width="2"/><line x1="28" y1="21" x2="32" y2="21" stroke="#c9a44e" stroke-width="1.4"/></svg>`
  }
};

function renderWallStylePicker(container, curStyle, onSelect) {
  let html = '<div class="style-grid">';
  for (const k in WALL_MATERIAL_DEFS) {
    const def = WALL_MATERIAL_DEFS[k];
    const on = k === curStyle ? 'on' : '';
    html += `
      <div class="style-card ${on}" data-style="${k}">
        <div class="style-thumb">${def.svg}</div>
        <div class="style-name">${def.name}</div>
        <div class="style-desc">${def.desc}</div>
      </div>
    `;
  }
  html += '</div>';
  const curDef = WALL_MATERIAL_DEFS[curStyle] || WALL_MATERIAL_DEFS.plaster;
  html += `
    <div class="style-live-preview">
      <div class="style-live-thumb">${curDef.svg}</div>
      <div class="style-live-info">
        <b>${curDef.name} Material</b>
        <span>${curDef.desc}</span>
      </div>
    </div>
  `;
  container.innerHTML = html;
  container.querySelectorAll('.style-card').forEach(c => {
    c.onclick = () => onSelect(c.dataset.style);
  });
}

function renderDoorStylePicker(container, curStyle, onSelect) {
  let html = '<div class="style-grid">';
  for (const k in DOOR_STYLE_DEFS) {
    const def = DOOR_STYLE_DEFS[k];
    const on = k === curStyle ? 'on' : '';
    html += `
      <div class="style-card ${on}" data-style="${k}">
        <div class="style-thumb">${def.svg}</div>
        <div class="style-name">${def.name}</div>
        <div class="style-desc">${def.desc}</div>
      </div>
    `;
  }
  html += '</div>';
  const curDef = DOOR_STYLE_DEFS[curStyle] || DOOR_STYLE_DEFS.panel;
  html += `
    <div class="style-live-preview">
      <div class="style-live-thumb">${curDef.svg}</div>
      <div class="style-live-info">
        <b>${curDef.name} Door</b>
        <span>${curDef.desc}</span>
      </div>
    </div>
  `;
  container.innerHTML = html;
  container.querySelectorAll('.style-card').forEach(c => {
    c.onclick = () => onSelect(c.dataset.style);
  });
}

function renderWindowStylePicker(container, curStyle, onSelect) {
  let html = '<div class="style-grid">';
  for (const k in WINDOW_STYLE_DEFS) {
    const def = WINDOW_STYLE_DEFS[k];
    const on = k === curStyle ? 'on' : '';
    html += `
      <div class="style-card ${on}" data-style="${k}">
        <div class="style-thumb">${def.svg}</div>
        <div class="style-name">${def.name}</div>
        <div class="style-desc">${def.desc}</div>
      </div>
    `;
  }
  html += '</div>';
  const curDef = WINDOW_STYLE_DEFS[curStyle] || WINDOW_STYLE_DEFS.casement;
  html += `
    <div class="style-live-preview">
      <div class="style-live-thumb">${curDef.svg}</div>
      <div class="style-live-info">
        <b>${curDef.name} Window</b>
        <span>${curDef.desc}</span>
      </div>
    </div>
  `;
  container.innerHTML = html;
  container.querySelectorAll('.style-card').forEach(c => {
    c.onclick = () => onSelect(c.dataset.style);
  });
}

/* wall-tool mode & paint picker */
function wallUI() {
  const top = $('#wall-panel'); if (!top) return;
  top.innerHTML = '';
  const brushWhat = HP.wallBrushWhat || 'both';
  const mode = HP.wallMode || 'draw';
  const s = document.createElement('div');
  s.innerHTML = `<div class="seg" id="wall-mode">
      <button type="button" class="seg-btn" data-m="draw">Draw</button>
      <button type="button" class="seg-btn" data-m="wall">Paint Wall</button>
      <button type="button" class="seg-btn" data-m="room">Paint Room</button>
    </div>
    <div class="field" id="wall-brush-field" style="${mode === 'draw' ? 'display:none;' : ''}margin-top:8px">
      <label>Brush Applies</label>
      <div class="seg" id="wall-brush-what">
        <button type="button" class="seg-btn ${brushWhat === 'both' ? 'on' : ''}" data-w="both">Style + Paint</button>
        <button type="button" class="seg-btn ${brushWhat === 'style' ? 'on' : ''}" data-w="style">Only Style</button>
        <button type="button" class="seg-btn ${brushWhat === 'color' ? 'on' : ''}" data-w="color">Only Paint</button>
      </div>
    </div>
    <div class="field"><label>Wall Material / Style</label>
      <div id="wall-style-picker-wrap"></div>
    </div>
    <div class="field" style="margin-top:10px"><label>Wall Paint Colour (optional tint)</label><div class="swatches" id="wall-sw"></div></div>
    <div class="field" style="margin-top:10px">
      <button type="button" class="ibtn primary" id="wall-apply-ext" style="width:100%">
        ${ic('home')}Apply to All Exterior Walls
      </button>
      <div class="hint" style="margin-top:5px">Updates ONLY the outside faces of exterior walls — inside rooms stay untouched.</div>
    </div>
    <div class="hint" id="wall-mode-hint"></div>`;
  top.appendChild(s);
  const pWrap = $('#wall-style-picker-wrap');
  if (pWrap) {
    const onPickWallStyle = st => {
      HP.wallStyle = st;
      renderWallStylePicker(pWrap, st, onPickWallStyle);
      HP.status('Wall material set to: ' + st);
    };
    renderWallStylePicker(pWrap, HP.wallStyle || 'plaster', onPickWallStyle);
  }
  const brushSeg = $('#wall-brush-what');
  if (brushSeg) {
    brushSeg.querySelectorAll('.seg-btn').forEach(b => b.onclick = () => {
      HP.wallBrushWhat = b.dataset.w;
      if (HP.wallBrushWhat === 'color' && !HP.wallColor) HP.wallColor = '#9cb29b';
      wallUI();
      HP.status(
        HP.wallBrushWhat === 'style' ? 'Brush will apply Material / Style only' :
        HP.wallBrushWhat === 'color' ? 'Brush will apply Paint Colour only' :
        'Brush will apply both Material & Paint Colour'
      );
    });
  }
  const mseg = $('#wall-mode'), mhint = $('#wall-mode-hint'), brushField = $('#wall-brush-field');
  const HINTS = {
    draw: 'Drag between grid intersections to build walls.',
    wall: 'Hover to preview Inside vs Outside, then tap or drag along a wall face. Dragging locks to Inside or Outside automatically.',
    room: 'Tap inside any enclosed room to update all of its interior walls at once.',
  };
  const mmark = () => {
    const curM = HP.wallMode || 'draw';
    mseg.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('on', b.dataset.m === curM));
    if (brushField) brushField.style.display = curM === 'draw' ? 'none' : '';
    if (mhint) mhint.textContent = HINTS[curM] || '';
    if (curM !== 'wall' && HP.wallHover) { HP.wallHover = null; HP.markDirty(); }
  };
  mseg.querySelectorAll('.seg-btn').forEach(b => b.onclick = () => {
    HP.wallMode = b.dataset.m;
    if (HP.wallMode !== 'draw' && (HP.wallBrushWhat || 'both') === 'color' && !HP.wallColor) HP.wallColor = '#9cb29b';
    mmark();
    wallSwatches($('#wall-sw'), HP.wallColor, col => { HP.wallColor = col; });
    HP.status(HINTS[HP.wallMode]);
  });
  mmark();
  wallSwatches($('#wall-sw'), HP.wallColor, col => {
    HP.wallColor = col;
    if ((HP.wallMode || 'draw') === 'draw' && col) {
      HP.status('New walls will use this colour — switch to Paint Wall / Paint Room or click "Apply to All Exterior Walls"');
    }
  });
  const extBtn = $('#wall-apply-ext');
  if (extBtn) {
    extBtn.onclick = () => {
      HP.pushUndo();
      const what = HP.wallBrushWhat || 'both';
      const st = HP.wallStyle || 'plaster';
      let n = 0;
      if (what === 'style' || what === 'both') {
        n = HP.setExteriorWallStyle(st, { resetPaint: what === 'style' || !HP.wallColor });
      }
      if (what === 'color' || (what === 'both' && HP.wallColor)) {
        n = HP.paintExteriorWalls(HP.wallColor);
      }
      if (!n) {
        HP.status('No enclosed exterior walls found — enclose rooms with walls first, or use Paint Wall');
        return;
      }
      HP.saveState(); HP.invalidateRegions(); HP.markDirty();
      HP.status('Updated ' + n + ' exterior wall faces (outside only)');
    };
  }
}

function wallSelectedUI(selWall) {
  const top = $('#insp-top'); if (!top) return;
  top.innerHTML = '';
  const lvl = HP.cur();
  const wk = typeof selWall === 'string' ? selWall : selWall.k;
  const w = lvl && lvl.walls && lvl.walls[wk];
  if (!w) { HP.selectedWall = null; return; }
  $('#edit-title').textContent = 'Wall Properties';

  const seg = HP.parseWallKey(wk);
  const isH = seg.d === 'h';
  const rA = isH ? HP.regionAt(seg.x, seg.y - 1) : HP.regionAt(seg.x - 1, seg.y);
  const rB = HP.regionAt(seg.x, seg.y);
  const isExtWall = (rA && !rB) || (!rA && rB);
  const inSide = rA ? 'a' : (rB ? 'b' : null);
  const outSide = rA ? 'b' : (rB ? 'a' : null);
  const activeSide = (typeof selWall === 'object' && selWall.side)
    || (typeof selWall === 'object' && selWall.clickedSide)
    || inSide || 'a';
  if (typeof selWall === 'object') selWall.side = activeSide;

  let sideBtns;
  if (isExtWall) {
    sideBtns = [
      { side: inSide, label: 'Only Inside' },
      { side: outSide, label: 'Only Outside' },
      { side: 'both', label: 'Both Sides' }
    ];
  } else if (rA && rB) {
    sideBtns = [
      { side: 'a', label: rA.name || (isH ? 'Top Room' : 'Left Room') },
      { side: 'b', label: rB.name || (isH ? 'Bottom Room' : 'Right Room') },
      { side: 'both', label: 'Both Sides' }
    ];
  } else {
    sideBtns = [
      { side: 'a', label: isH ? 'Top Side' : 'Left Side' },
      { side: 'b', label: isH ? 'Bottom Side' : 'Right Side' },
      { side: 'both', label: 'Both Sides' }
    ];
  }

  const sideDesc = isExtWall
    ? (activeSide === outSide
        ? 'Editing ONLY the <b>OUTSIDE</b> face (inside room wall stays unchanged).'
        : activeSide === inSide
          ? 'Editing ONLY the <b>INSIDE</b> face (outside wall stays unchanged).'
          : 'Editing <b>BOTH</b> inside &amp; outside faces.')
    : (activeSide === 'both'
        ? 'Editing <b>BOTH</b> sides of this wall.'
        : 'Editing ONLY the <b>' + (HP.wallSideLabel ? HP.wallSideLabel(wk, activeSide) : activeSide) + '</b> face.');

  const curStyle = activeSide === 'both'
    ? (w.style || w.sa || w.sb || 'plaster')
    : (HP.wallSideStyle ? HP.wallSideStyle(w, activeSide) : (w.style || 'plaster'));
  const curColor = activeSide === 'both'
    ? (w.ca || w.cb || w.c || '')
    : (w[activeSide === 'a' ? 'ca' : 'cb'] || '');

  const isOutSelected = isExtWall && activeSide === outSide;
  const targetRoom = activeSide === 'a' ? rA : (activeSide === 'b' ? rB : (rA || rB));

  const s = document.createElement('div');
  s.className = 'insp-section';
  s.innerHTML = `
    <div class="field">
      <label>Apply Wall Changes To</label>
      <div class="seg" id="selwall-side-seg">
        ${sideBtns.map(b => `<button type="button" class="seg-btn ${activeSide === b.side ? 'on' : ''}" data-side="${b.side}">${b.label}</button>`).join('')}
      </div>
      <div class="hint" style="margin-top:5px">${sideDesc}</div>
    </div>
    <div class="field" style="margin-top:10px">
      <label>Wall Material / Style</label>
      <div id="selwall-style-picker-wrap"></div>
    </div>
    <div class="field" style="margin-top:10px">
      <label>Wall Paint Colour (optional tint)</label>
      <div class="swatches" id="selwall-sw"></div>
    </div>
    <div class="field" style="margin-top:10px">
      <button type="button" class="ibtn" id="selwall-run-btn" style="width:100%;margin-bottom:8px">
        ${ic('wall')}Apply to Whole Wall Line (${isOutSelected ? 'Outside' : activeSide === 'both' ? 'Both' : (HP.wallSideLabel ? HP.wallSideLabel(wk, activeSide) : 'This Side')})
      </button>
      ${isOutSelected || (isExtWall && activeSide === 'both') ? `
      <button type="button" class="ibtn primary" id="selwall-ext-btn" style="width:100%;margin-bottom:8px">
        ${ic('home')}Apply to All Exterior Walls (Outside Only)
      </button>` : ''}
      ${!isOutSelected && targetRoom ? `
      <button type="button" class="ibtn" id="selwall-room-btn" style="width:100%;margin-bottom:8px">
        ${ic('home')}Apply to Entire ${targetRoom.name || 'Room'} (${activeSide === 'both' ? 'Both Sides' : 'Inside Only'})
      </button>` : ''}
      <button type="button" class="btn-danger" id="selwall-del-btn" style="width:100%">
        Delete Wall
      </button>
    </div>
  `;
  top.appendChild(s);

  const sideSeg = $('#selwall-side-seg');
  if (sideSeg) {
    sideSeg.querySelectorAll('.seg-btn').forEach(b => {
      b.onclick = () => {
        if (typeof selWall === 'object') selWall.side = b.dataset.side;
        HP.markDirty();
        wallSelectedUI(selWall);
        HP.status('Wall edit scope: ' + b.textContent);
      };
    });
  }

  const pWrap = $('#selwall-style-picker-wrap');
  if (pWrap) {
    renderWallStylePicker(pWrap, curStyle, st => {
      HP.pushUndo();
      if (HP.setWallSideStyle) HP.setWallSideStyle(w, activeSide, st, { resetPaint: true });
      else w.style = st;
      HP.invalidateRegions();
      HP.saveState();
      HP.markDirty();
      if (HP.in3D && HP.world3d && HP.world3d.buildLevel) HP.world3d.buildLevel();
      wallSelectedUI(selWall);
      HP.status('Wall style (' + (HP.wallSideLabel ? HP.wallSideLabel(wk, activeSide) : activeSide) + ') set to: ' + st);
    });
  }

  wallSwatches($('#selwall-sw'), curColor, col => {
    HP.pushUndo();
    if (HP.setWallSideColor) HP.setWallSideColor(w, activeSide, col);
    else { w.c = col; w.ca = col; w.cb = col; }
    HP.invalidateRegions();
    HP.saveState();
    HP.markDirty();
    if (HP.in3D && HP.world3d && HP.world3d.buildLevel) HP.world3d.buildLevel();
    wallSelectedUI(selWall);
    HP.status((col ? 'Wall painted: ' + col : 'Wall paint reset') + ' (' + (HP.wallSideLabel ? HP.wallSideLabel(wk, activeSide) : activeSide) + ')');
  });

  const runBtn = $('#selwall-run-btn');
  if (runBtn) {
    runBtn.onclick = () => {
      const segs = HP.wallRunSegments ? HP.wallRunSegments(wk, activeSide) : [{ k: wk, side: activeSide, w }];
      if (!segs.length) return;
      HP.pushUndo();
      for (const item of segs) {
        HP.setWallSideStyle(item.w, item.side, curStyle);
        HP.setWallSideColor(item.w, item.side, curColor);
      }
      HP.invalidateRegions();
      HP.saveState();
      HP.markDirty();
      if (HP.in3D && HP.world3d && HP.world3d.buildLevel) HP.world3d.buildLevel();
      wallSelectedUI(selWall);
      HP.status('Applied ' + curStyle + ' to ' + segs.length + ' wall segments (' + (HP.wallSideLabel ? HP.wallSideLabel(wk, activeSide) : activeSide) + ')');
    };
  }

  const extBtn = $('#selwall-ext-btn');
  if (extBtn) {
    extBtn.onclick = () => {
      HP.pushUndo();
      const n = HP.forEachExteriorWall((ek, eSide, ew) => {
        HP.setWallSideStyle(ew, eSide, curStyle);
        HP.setWallSideColor(ew, eSide, curColor);
      });
      HP.invalidateRegions();
      HP.saveState();
      HP.markDirty();
      if (HP.in3D && HP.world3d && HP.world3d.buildLevel) HP.world3d.buildLevel();
      wallSelectedUI(selWall);
      HP.status('Applied ' + curStyle + ' to all ' + n + ' exterior wall faces (outside only)');
    };
  }

  const roomBtn = $('#selwall-room-btn');
  if (roomBtn && targetRoom) {
    roomBtn.onclick = () => {
      HP.pushUndo();
      const scope = activeSide === 'both' ? 'both' : 'inside';
      HP.setRoomWallStyle(targetRoom, curStyle, scope);
      HP.paintRoomWalls(targetRoom, curColor, scope);
      HP.invalidateRegions();
      HP.saveState();
      HP.markDirty();
      if (HP.in3D && HP.world3d && HP.world3d.buildLevel) HP.world3d.buildLevel();
      wallSelectedUI(selWall);
      HP.status('Applied ' + curStyle + ' to ' + (scope === 'both' ? 'both sides of ' : 'inside of ') + (targetRoom.name || 'room'));
    };
  }

  const delBtn = $('#selwall-del-btn');
  if (delBtn) {
    delBtn.onclick = () => {
      HP.pushUndo();
      delete lvl.walls[wk];
      HP.selectedWall = null;
      HP.invalidateRegions();
      HP.saveState();
      HP.markDirty();
      if (HP.in3D && HP.world3d && HP.world3d.buildLevel) HP.world3d.buildLevel();
      HP.refreshContext();
      HP.status('Wall deleted.');
    };
  }
}
HP.wallSelectedUI = wallSelectedUI;

/* floor-tool material picker */
function floorUI() {
  const top = $('#floor-panel');
  top.innerHTML = '';

  const s = document.createElement('div');
  s.innerHTML = `<div class="seg" id="floor-mode">
      <button type="button" class="seg-btn" data-v="0">Room</button>
      <button type="button" class="seg-btn" data-v="1">Path</button>
    </div>
    <div class="field"><label>Material</label><div class="fam-list" id="mat-sw"></div></div>
    <div class="field"><label>Also name the room (optional)</label>
      <input type="text" id="mat-name" value="" placeholder="leave empty to keep name"></div>
    <div class="hint">Then tap a room on the plan.</div>`;
  top.appendChild(s);
  const mseg = $('#floor-mode');
  const mmark = () => mseg.querySelectorAll('.seg-btn').forEach(b =>
    b.classList.toggle('on', (b.dataset.v === '1') === !!HP.floorBrush));
  mseg.querySelectorAll('.seg-btn').forEach(b => b.onclick = () => {
    HP.floorBrush = b.dataset.v === '1'; mmark();
    HP.status(HP.floorBrush
      ? 'Path brush: drag anywhere to paint a walkway — inside or outside'
      : 'Room paint: tap a room to repaint its floor');
  });
  mmark();
  const sw = $('#mat-sw');
  floorSwatches(sw, HP.floorMat, id => { HP.floorMat = id; });
  const nameEl = $('#mat-name');
  nameEl.value = HP.floorName || '';
  nameEl.oninput = e => { HP.floorName = e.target.value.trim(); };
}

/* fence-tool type picker — fences are drawn like walls: drag a run of any length */
function fenceUI() {
  const top = $('#fence-panel');
  top.innerHTML = '';
  const s = document.createElement('div');
  s.innerHTML = `<div class="field"><label>Fence type</label><div class="swatches" id="fence-sw"></div></div>
    <div class="hint">Drag on the plan to draw a fence — any length, along grid lines.<br>
    Gates are openings you can walk through. Delete tool removes fence segments.</div>`;
  top.appendChild(s);
  const sw = $('#fence-sw');
  for (const id in HP.FENCE_TYPES) {
    const f = HP.FENCE_TYPES[id];
    const b = document.createElement('button');
    b.className = 'sw fence-sw' + (HP.fenceType === id ? ' active' : '');
    b.title = f.name;
    const nm = document.createElement('i');
    nm.textContent = f.name;
    b.appendChild(nm);
    b.onclick = () => {
      HP.fenceType = id;
      sw.querySelectorAll('.sw').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
    };
    sw.appendChild(b);
    lazyThumb(sw, b, id, fid => {
      const cv = document.createElement('canvas');
      cv.width = 108; cv.height = 66;
      const g = cv.getContext('2d');
      const fd = HP.FENCE_TYPES[fid];
      g.translate(6, 40); g.scale(3.4, 3.4);            // draw a 1-cell sample run
      HP.drawFenceSeg(g, { d: 'h', x: 0, y: 0 }, { t: fid, c: fd.c, post: fd.post });
      return cv;
    });
  }
}

function setFeatureSwing(k, swing) {
  const lvl = HP.cur();
  if (!lvl || !lvl.walls) return;
  const w = lvl.walls[k];
  if (!w || !w.f) return;
  const s = HP.parseWallKey(k);
  w.swing = swing;
  if (w.f === 'door') {
    const adjKeys = [
      s.d === 'h' ? 'h,' + (s.x + 1) + ',' + s.y : 'v,' + s.x + ',' + (s.y + 1),
      s.d === 'h' ? 'h,' + (s.x - 1) + ',' + s.y : 'v,' + s.x + ',' + (s.y - 1)
    ];
    for (const ak of adjKeys) {
      if (lvl.walls[ak] && lvl.walls[ak].f === 'door') {
        lvl.walls[ak].swing = swing;
      }
    }
  } else if (w.f === 'window') {
    let pos = s.d === 'h' ? s.x + 1 : s.y + 1;
    while (true) {
      const ak = s.d === 'h' ? 'h,' + pos + ',' + s.y : 'v,' + s.x + ',' + pos;
      if (lvl.walls[ak] && lvl.walls[ak].f === 'window') {
        lvl.walls[ak].swing = swing;
        pos++;
      } else break;
    }
    pos = s.d === 'h' ? s.x - 1 : s.y - 1;
    while (true) {
      const ak = s.d === 'h' ? 'h,' + pos + ',' + s.y : 'v,' + s.x + ',' + pos;
      if (lvl.walls[ak] && lvl.walls[ak].f === 'window') {
        lvl.walls[ak].swing = swing;
        pos--;
      } else break;
    }
  }
  if (HP.in3D && HP.world3d && HP.world3d.updateApertures) {
    HP.world3d.updateApertures();
  }
}
HP.setFeatureSwing = setFeatureSwing;

HP.defaultDoorStyle = HP.defaultDoorStyle || 'panel';
HP.wallStyle = HP.wallStyle || 'plaster';

function setDoorStyle(k, style) {
  const lvl = HP.cur();
  if (!lvl || !lvl.walls) return;
  const w = lvl.walls[k];
  if (!w || w.f !== 'door') return;
  const s = HP.parseWallKey(k);
  w.doorStyle = style;
  const adjKeys = [
    s.d === 'h' ? 'h,' + (s.x + 1) + ',' + s.y : 'v,' + s.x + ',' + (s.y + 1),
    s.d === 'h' ? 'h,' + (s.x - 1) + ',' + s.y : 'v,' + s.x + ',' + (s.y - 1)
  ];
  for (const ak of adjKeys) {
    if (lvl.walls[ak] && lvl.walls[ak].f === 'door') {
      lvl.walls[ak].doorStyle = style;
    }
  }
  if (HP.in3D && HP.world3d && HP.world3d.updateApertures) {
    HP.world3d.updateApertures();
  }
}
HP.setDoorStyle = setDoorStyle;

function setDoorWallStyle(k, style, side) {
  const lvl = HP.cur();
  if (!lvl || !lvl.walls) return;
  const w = lvl.walls[k];
  if (!w) return;
  const s = HP.parseWallKey(k);
  const featType = w.f;
  const targetSide = side || 'both';
  if (HP.setWallSideStyle) HP.setWallSideStyle(w, targetSide, style, { resetPaint: true });
  else w.style = style;
  const isH = s.d === 'h';
  for (const dir of [-1, 1]) {
    for (let step = 1; step <= 6; step++) {
      const ak = isH ? 'h,' + (s.x + dir * step) + ',' + s.y : 'v,' + s.x + ',' + (s.y + dir * step);
      const aw = lvl.walls[ak];
      if (!aw || aw.f !== featType) break;
      if (HP.setWallSideStyle) HP.setWallSideStyle(aw, targetSide, style, { resetPaint: true });
      else aw.style = style;
    }
  }
  if (HP.invalidateRegions) HP.invalidateRegions();
  if (HP.markDirty) HP.markDirty();
  if (HP.in3D && HP.world3d && HP.world3d.buildLevel) {
    HP.world3d.buildLevel();
  }
}
HP.setDoorWallStyle = setDoorWallStyle;

HP.defaultWinStyle = HP.defaultWinStyle || 'casement';

function setWindowStyle(k, style) {
  const lvl = HP.cur();
  if (!lvl || !lvl.walls) return;
  const w = lvl.walls[k];
  if (!w || w.f !== 'window') return;
  const s = HP.parseWallKey(k);
  w.winStyle = style;
  let pos = s.d === 'h' ? s.x + 1 : s.y + 1;
  while (true) {
    const ak = s.d === 'h' ? 'h,' + pos + ',' + s.y : 'v,' + s.x + ',' + pos;
    if (lvl.walls[ak] && lvl.walls[ak].f === 'window') {
      lvl.walls[ak].winStyle = style;
      pos++;
    } else break;
  }
  pos = s.d === 'h' ? s.x - 1 : s.y - 1;
  while (true) {
    const ak = s.d === 'h' ? 'h,' + pos + ',' + s.y : 'v,' + s.x + ',' + pos;
    if (lvl.walls[ak] && lvl.walls[ak].f === 'window') {
      lvl.walls[ak].winStyle = style;
      pos--;
    } else break;
  }
  if (HP.in3D && HP.world3d && HP.world3d.updateApertures) {
    HP.world3d.updateApertures();
  }
}
HP.setWindowStyle = setWindowStyle;

function doorUI() {
  const top = $('#door-panel'); if (!top) return;
  top.innerHTML = '';
  const s = document.createElement('div');
  const curDef = HP.defaultDoorSwing || 'in';
  const curStyle = HP.defaultDoorStyle || 'panel';
  s.innerHTML = `
    <div class="field">
      <label>Default Door Opening</label>
      <div class="seg" id="door-tool-seg">
        <button type="button" class="seg-btn ${curDef === 'in' ? 'on' : ''}" data-s="in">${ic('door')}Inside</button>
        <button type="button" class="seg-btn ${curDef === 'out' ? 'on' : ''}" data-s="out">${ic('door')}Outside</button>
      </div>
    </div>
    <div class="field" style="margin-top:10px">
      <label>Default Door Style</label>
      <div id="door-tool-style-picker-wrap"></div>
    </div>
    <div class="hint" style="margin-top:10px;line-height:1.45">
      <b>Tips:</b><br>
      • Tap any wall to place a door.<br>
      • Tap an existing door on the plan to flip its swing inside ⇄ outside.<br>
      • Two adjacent doors merge into a double door.
    </div>
  `;
  top.appendChild(s);
  const seg = $('#door-tool-seg');
  if (seg) {
    seg.querySelectorAll('.seg-btn').forEach(b => {
      b.onclick = () => {
        HP.defaultDoorSwing = b.dataset.s;
        HP.status('New doors will open: ' + (HP.defaultDoorSwing === 'out' ? 'Outside (Outward)' : 'Inside (Inward)'));
        doorUI();
      };
    });
  }
  const dWrap = $('#door-tool-style-picker-wrap');
  if (dWrap) {
    renderDoorStylePicker(dWrap, curStyle, st => {
      HP.defaultDoorStyle = st;
      HP.status('New doors style: ' + st);
      doorUI();
    });
  }
}

function windowUI() {
  const top = $('#window-panel'); if (!top) return;
  top.innerHTML = '';
  const s = document.createElement('div');
  const curDef = HP.defaultWindowSwing || 'in';
  const curWinStyle = HP.defaultWinStyle || 'casement';
  s.innerHTML = `
    <div class="field">
      <label>Default Window Opening</label>
      <div class="seg" id="window-tool-seg">
        <button type="button" class="seg-btn ${curDef === 'in' ? 'on' : ''}" data-s="in">${ic('window')}Inside</button>
        <button type="button" class="seg-btn ${curDef === 'out' ? 'on' : ''}" data-s="out">${ic('window')}Outside</button>
      </div>
    </div>
    <div class="field" style="margin-top:10px">
      <label>Default Window Style &amp; Animation</label>
      <div id="window-tool-style-picker-wrap"></div>
    </div>
    <div class="hint" style="margin-top:10px;line-height:1.45">
      <b>Tips:</b><br>
      • Tap any wall to place a window.<br>
      • Tap an existing window on the plan to inspect or change its style &amp; swing.<br>
      • Choose Casement, Awning, Hopper, Gliding Slider, or Single Hung.
    </div>
  `;
  top.appendChild(s);
  const seg = $('#window-tool-seg');
  if (seg) {
    seg.querySelectorAll('.seg-btn').forEach(b => {
      b.onclick = () => {
        HP.defaultWindowSwing = b.dataset.s;
        HP.status('New windows will open: ' + (HP.defaultWindowSwing === 'out' ? 'Outside (Outward)' : 'Inside (Inward)'));
        windowUI();
      };
    });
  }
  const wWrap = $('#window-tool-style-picker-wrap');
  if (wWrap) {
    renderWindowStylePicker(wWrap, curWinStyle, st => {
      HP.defaultWinStyle = st;
      HP.status('New windows style: ' + st);
      windowUI();
    });
  }
}

function featureSelectedUI(feat) {
  const top = $('#insp-top');
  top.innerHTML = '';
  const w = HP.cur() && HP.cur().walls && HP.cur().walls[feat.k];
  if (!w || !w.f) { HP.selectedFeature = null; return; }
  const isDoor = w.f === 'door';
  const kindName = isDoor ? 'Door' : 'Window';
  $('#edit-title').textContent = kindName + ' Properties';
  
  const curSwing = w.swing || 'in';
  const featIc = ic(isDoor ? 'door' : 'window');
  const s = document.createElement('div');
  s.className = 'insp-section';
  s.innerHTML = `
    <div class="field">
      <label>Opening Direction</label>
      <div class="seg" id="feat-swing-seg">
        <button type="button" class="seg-btn ${curSwing === 'in' ? 'on' : ''}" data-s="in">${featIc}Inside</button>
        <button type="button" class="seg-btn ${curSwing === 'out' ? 'on' : ''}" data-s="out">${featIc}Outside</button>
      </div>
    </div>
    ${isDoor ? `
    <div class="field" style="margin-top:10px">
      <label>Door Style</label>
      <div id="feat-doorstyle-picker-wrap"></div>
    </div>
    ` : `
    <div class="field" style="margin-top:10px">
      <label>Window Style &amp; Animation</label>
      <div id="feat-windowstyle-picker-wrap"></div>
    </div>
    `}
    <div class="field" style="margin-top:10px">
      <label>Surrounding Wall Material</label>
      <div class="seg" id="feat-wallside-seg" style="margin-bottom:8px"></div>
      <div id="feat-wallstyle-picker-wrap"></div>
    </div>
    <div class="field" style="margin-top:10px">
      <button type="button" class="ibtn" id="feat-flip-btn" style="width:100%;margin-bottom:8px">
        ${ic('flip')}Flip Inside / Outside
      </button>
      ${isDoor ? `
      <button type="button" class="ibtn" id="feat-toggle-closed" style="width:100%;margin-bottom:8px">
        ${w.c ? (ic('eye') + 'Show Open Leaf in 2D') : (ic('lock') + 'Show Closed Leaf in 2D')}
      </button>
      ` : ''}
      <button type="button" class="btn-danger" id="feat-del-btn" style="width:100%">
        Remove ${kindName}
      </button>
    </div>
    <div class="hint" style="margin-top:10px;line-height:1.4">
      ${isDoor 
        ? (curSwing === 'out' ? 'Opens <b>Outside</b> (outward swing).' : 'Opens <b>Inside</b> (inward swing).')
        : (curSwing === 'out' ? 'Casement hinges <b>Outside</b> (exterior opening).' : 'Casement hinges <b>Inside</b> (room opening).')}
    </div>
  `;
  top.appendChild(s);
  
  const seg = $('#feat-swing-seg');
  if (seg) {
    seg.querySelectorAll('.seg-btn').forEach(b => {
      b.onclick = () => {
        HP.pushUndo();
        const sw = b.dataset.s;
        setFeatureSwing(feat.k, sw);
        HP.saveState();
        HP.markDirty();
        featureSelectedUI(feat);
        HP.status(kindName + ' set to open: ' + (sw === 'out' ? 'Outside' : 'Inside'));
      };
    });
  }
  
  const dWrap = $('#feat-doorstyle-picker-wrap');
  if (dWrap) {
    renderDoorStylePicker(dWrap, w.doorStyle || 'panel', st => {
      HP.pushUndo();
      setDoorStyle(feat.k, st);
      HP.defaultDoorStyle = st;
      HP.saveState();
      HP.markDirty();
      featureSelectedUI(feat);
      HP.status('Door style set to: ' + st);
    });
  }

  const wWrap = $('#feat-wallstyle-picker-wrap');
  const wSideSeg = $('#feat-wallside-seg');
  if (wWrap) {
    const extSide = HP.wallExteriorSide ? HP.wallExteriorSide(feat.k) : null;
    const intSide = HP.wallInteriorSide ? HP.wallInteriorSide(feat.k) : null;
    const fSideBtns = extSide
      ? [{ s: intSide, l: 'Only Inside' }, { s: extSide, l: 'Only Outside' }, { s: 'both', l: 'Both Sides' }]
      : [{ s: 'a', l: HP.wallSideLabel ? HP.wallSideLabel(feat.k, 'a') : 'Side A' },
         { s: 'b', l: HP.wallSideLabel ? HP.wallSideLabel(feat.k, 'b') : 'Side B' },
         { s: 'both', l: 'Both Sides' }];
    const wallSide = feat.wallSide || (extSide && feat.clickedSide === extSide ? extSide : (extSide ? 'both' : (feat.clickedSide || 'both')));
    feat.wallSide = wallSide;
    if (wSideSeg) {
      wSideSeg.innerHTML = fSideBtns.map(b =>
        `<button type="button" class="seg-btn ${wallSide === b.s ? 'on' : ''}" data-ws="${b.s}">${b.l}</button>`
      ).join('');
      wSideSeg.querySelectorAll('.seg-btn').forEach(b => {
        b.onclick = () => {
          feat.wallSide = b.dataset.ws;
          featureSelectedUI(feat);
        };
      });
    }
    const resolved = HP.world3d && HP.world3d.resolveDoorWallStyle && HP.world3d.resolveDoorWallStyle(HP.cur(), { k: feat.k, d: feat.k.split(',')[0], dbl: false });
    const curWallStyle = wallSide === 'both'
      ? (w.style || w.sa || w.sb || (resolved && resolved.style) || 'plaster')
      : (HP.wallSideStyle ? HP.wallSideStyle(w, wallSide) : (w.style || 'plaster'));
    renderWallStylePicker(wWrap, curWallStyle, st => {
      HP.pushUndo();
      setDoorWallStyle(feat.k, st, wallSide);
      HP.saveState();
      HP.markDirty();
      featureSelectedUI(feat);
      HP.status('Wall style (' + (HP.wallSideLabel ? HP.wallSideLabel(feat.k, wallSide) : wallSide) + ') set to: ' + st);
    });
  }

  const winWrap = $('#feat-windowstyle-picker-wrap');
  if (winWrap) {
    renderWindowStylePicker(winWrap, w.winStyle || (w.style === 'awning' || w.style === 'hopper' || w.style === 'slider' || w.style === 'single_hung' ? w.style : 'casement'), st => {
      HP.pushUndo();
      setWindowStyle(feat.k, st);
      HP.defaultWinStyle = st;
      HP.saveState();
      HP.markDirty();
      featureSelectedUI(feat);
      HP.status('Window style set to: ' + st);
    });
  }

  const flipBtn = $('#feat-flip-btn');
  if (flipBtn) {
    flipBtn.onclick = () => {
      HP.pushUndo();
      const newSwing = curSwing === 'out' ? 'in' : 'out';
      setFeatureSwing(feat.k, newSwing);
      HP.saveState();
      HP.markDirty();
      featureSelectedUI(feat);
      HP.status(kindName + ' flipped to open ' + (newSwing === 'out' ? 'Outside' : 'Inside'));
    };
  }
  
  const closedBtn = $('#feat-toggle-closed');
  if (closedBtn) {
    closedBtn.onclick = () => {
      HP.pushUndo();
      const nextC = !w.c;
      w.c = nextC;
      const s = HP.parseWallKey(feat.k);
      const adjKeys = [
        s.d === 'h' ? 'h,' + (s.x + 1) + ',' + s.y : 'v,' + s.x + ',' + (s.y + 1),
        s.d === 'h' ? 'h,' + (s.x - 1) + ',' + s.y : 'v,' + s.x + ',' + (s.y - 1)
      ];
      const lvl = HP.cur();
      for (const ak of adjKeys) {
        if (lvl.walls[ak] && lvl.walls[ak].f === 'door') {
          lvl.walls[ak].c = nextC;
        }
      }
      HP.saveState();
      HP.markDirty();
      featureSelectedUI(feat);
      HP.status('Door leaf in 2D: ' + (nextC ? 'Closed' : 'Open'));
    };
  }
  
  const delBtn = $('#feat-del-btn');
  if (delBtn) {
    delBtn.onclick = () => {
      HP.pushUndo();
      w.f = null;
      delete w.swing;
      delete w.c;
      HP.selectedFeature = null;
      HP.invalidateRegions();
      HP.saveState();
      HP.status(kindName + ' removed');
      refreshInspector();
      HP.markDirty();
    };
  }
}

function projectStats() {
  const el = $('#insp-project'); if (!el) return;
  const m2 = HP.M2_PER_CELL;
  const gw = HP.state.w || HP.GRID_W, gh = HP.state.h || HP.GRID_H;
  let rooms = 0, pieces = 0;
  const interiors = [];
  const curReg = HP.editingInterior ? null : (HP.regions || (HP.computeRegions && HP.computeRegions()));
  let curCount = 0;
  if (curReg && curReg.regionOf) {
    for (let j = 0; j < curReg.regionOf.length; j++) if (curReg.regionOf[j] >= 0) curCount++;
  }
  for (let i = 0; i < HP.state.levels.length; i++) {
    const lvl = HP.state.levels[i];
    let floorArea = 0;
    if (!HP.editingInterior && i === HP.state.level) {
      floorArea = curCount * m2;
    } else {
      floorArea = HP.interiorCells ? HP.interiorCells(i) * m2 : 0;
    }
    interiors.push(floorArea);
    rooms += new Set(Object.values(lvl.roomNames || {})).size;
    pieces += (lvl.furniture || []).length;
  }
  const intBannerRow = HP.editingInterior
    ? `<div class="stat-row"><span class="k">Editing ${HP.editingInterior.item?.type === 'greenhouse' ? 'Glasshouse' : 'Treehouse'}</span><span class="v accent">${(HP.editingInterior.item?.w || 6) * (HP.editingInterior.item?.h || 6) * m2} m²</span></div>`
    : '';
  const areaRows = interiors.length > 1
    ? interiors.map((a, i) =>
        `<div class="stat-row"><span class="k">Interior · Floor ${i + 1}</span><span class="v${!HP.editingInterior && i === HP.state.level ? ' accent' : ''}">${a.toFixed(1)} m²</span></div>`).join('')
    : `<div class="stat-row"><span class="k">Interior area</span><span class="v accent">${interiors[0].toFixed(1)} m²</span></div>`;
  el.innerHTML = `
    <div class="stat-row"><span class="k">Floors</span><span class="v">${HP.state.levels.length}</span></div>
    <div class="stat-row"><span class="k">Plot</span><span class="v">${(gw * 0.5).toFixed(0)}×${(gh * 0.5).toFixed(0)} m (${(gw * gh * m2).toFixed(0)} m²)</span></div>
    ${intBannerRow}
    ${areaRows}
    <div class="stat-row"><span class="k">Named rooms</span><span class="v">${rooms}</span></div>
    <div class="stat-row"><span class="k">Furniture pieces</span><span class="v">${pieces}</span></div>`;
}
HP.projectStats = projectStats;

/* sidebar shows active tool options + docked selection inspector; desktop quick actions float near selection */
const SEC_FOR = { wall: 'wall', floor: 'floor', furniture: 'furniture', fence: 'fence', door: 'door', window: 'window' };
function getActiveTargetRect() {
  if (HP.pending) {
    if (HP.ghost) return HP.ghost;
    return null;
  }
  if (HP.selected) {
    const members = HP.selSet ? HP.selSet() : [HP.selected];
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const m of members) {
      const f = HP.footprint(m);
      x0 = Math.min(x0, f.x); y0 = Math.min(y0, f.y);
      x1 = Math.max(x1, f.x + f.w); y1 = Math.max(y1, f.y + f.h);
    }
    if (x0 < 1e8) return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  if (HP.selectedFeature && HP.parseWallKey) {
    const s = HP.parseWallKey(HP.selectedFeature.k);
    if (s) return s.d === 'h' ? { x: s.x, y: s.y - 0.25, w: 1, h: 0.5 } : { x: s.x - 0.25, y: s.y, w: 0.5, h: 1 };
  }
  return null;
}

function positionFloatBar() {
  const bar = $('#sel-floatbar');
  if (!bar) return;
  const isCompact = window.innerWidth <= 820 || (HP.graphics3d && HP.graphics3d.touch && window.innerHeight <= 540);
  if (isCompact || bar.classList.contains('hidden') || !bar.childElementCount || !HP.canvas) {
    bar.style.left = '-9999px';
    return;
  }
  const rect = getActiveTargetRect();
  if (!rect) { bar.classList.add('hidden'); return; }
  const C = HP.CELL, cam = HP.camera;
  const vw = HP.canvas.clientWidth, vh = HP.canvas.clientHeight;
  if (!vw || !vh) return;
  const sx0 = (rect.x * C - cam.x) * cam.zoom + vw / 2;
  const sy0 = (rect.y * C - cam.y) * cam.zoom + vh / 2;
  const sx1 = ((rect.x + rect.w) * C - cam.x) * cam.zoom + vw / 2;
  const sy1 = ((rect.y + rect.h) * C - cam.y) * cam.zoom + vh / 2;
  const bw = bar.offsetWidth || 180, bh = bar.offsetHeight || 40;
  let minTop = 10;
  const banner = $('#interior-banner');
  if (banner && !banner.classList.contains('hidden')) {
    minTop = Math.max(minTop, banner.offsetTop + banner.offsetHeight + 8);
  }
  let left = Math.round((sx0 + sx1) / 2 - bw / 2);
  left = Math.max(10, Math.min(vw - bw - 10, left));
  let top = Math.round(sy0 - bh - 12);
  if (top < minTop) top = Math.round(sy1 + 12);
  top = Math.max(minTop, Math.min(vh - bh - 10, top));
  bar.style.left = left + 'px';
  bar.style.top = top + 'px';
}
HP.positionFloatBar = positionFloatBar;

function renderSelectionFloatBar() {
  const bar = $('#sel-floatbar');
  if (!bar) return;
  const isCompact = window.innerWidth <= 820 || (HP.graphics3d && HP.graphics3d.touch && window.innerHeight <= 540);
  bar.innerHTML = '';
  const show = !isCompact && !HP.playing && !!(HP.pending || HP.selected || HP.selectedFeature);
  if (!show) { bar.classList.add('hidden'); return; }

  const addBtn = (id, label, icon, cls, fn, title) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sf-btn' + (cls ? ' ' + cls : '');
    if (id) b.id = id;
    if (title) b.title = title;
    b.innerHTML = (icon ? ic(icon) : '') + (label ? `<span>${label}</span>` : '');
    b.onclick = e => { e.stopPropagation(); fn(); };
    bar.appendChild(b);
  };
  const addSep = () => {
    const s = document.createElement('span');
    s.className = 'sf-sep';
    s.setAttribute('aria-hidden', 'true');
    bar.appendChild(s);
  };

  if (HP.pending) {
    const def = HP.pending.def;
    if (def.rotatable !== false) addBtn('sf-rot', 'Rotate', 'rotate', '', () => { HP.rotateActive(); refreshInspector(); }, 'Rotate 90° (R)');
    if (def.colors && def.colors.length > 1) addBtn('sf-col', 'Color', null, '', () => { HP.cycleVariant(); refreshInspector(); }, 'Next color/variant');
    addSep();
    addBtn('sf-cancel', 'Cancel', 'close', 'danger', () => HP.cancelPending(), 'Cancel placement (Esc)');
  } else if (HP.selected) {
    const members = HP.selSet ? HP.selSet() : [HP.selected];
    const def = HP.itemDef(HP.selected.type);
    if (members.length > 1 || def.rotatable !== false) {
      addBtn('sf-rot', 'Rotate', 'rotate', '', () => HP.rotateActive(), 'Rotate 90° (R)');
    }
    addBtn('sf-dup', 'Duplicate', 'copy', '', () => HP.duplicateSelected(), 'Duplicate (Ctrl+D)');
    if (members.length === 1 && def.colors && def.colors.length > 1) {
      addBtn('sf-col', 'Style', null, '', () => { HP.cycleVariant(); refreshInspector(); }, 'Next color/variant');
    }
    if (members.length > 1 && HP.alignSelected) {
      addBtn('sf-align', 'Align C', null, '', () => HP.alignSelected('cx'), 'Align horizontal centers');
    }
    addSep();
    addBtn('sf-del', 'Delete', 'trash', 'danger', () => HP.deleteSelected(), 'Delete (Del)');
  } else if (HP.selectedFeature) {
    const isDoor = HP.selectedFeature.w && HP.selectedFeature.w.f === 'door';
    addBtn('sf-flip', 'Flip', 'flip', '', () => { const b = $('#feat-flip-btn'); if (b) b.click(); }, 'Flip Inside / Outside');
    if (isDoor) {
      const closed = !!(HP.selectedFeature.w && HP.selectedFeature.w.c);
      addBtn('sf-door-open', closed ? 'Show Open' : 'Show Closed', closed ? 'eye' : 'lock', '', () => {
        const b = $('#feat-toggle-closed'); if (b) b.click();
      });
    }
    addSep();
    addBtn('sf-del', 'Remove', 'trash', 'danger', () => { const b = $('#feat-del-btn'); if (b) b.click(); });
  }
  bar.classList.toggle('hidden', !bar.childElementCount);
  positionFloatBar();
}

let touchNudgeMode = false;
let lastTouchSelId = null;

function syncTouchDock() {
  const curId = HP.selected ? (HP.selected.id || HP.selected.type) : null;
  if (curId !== lastTouchSelId) { touchNudgeMode = false; lastTouchSelId = curId; }
  const boxBtn = $('#td-box');
  if (boxBtn) {
    boxBtn.classList.toggle('on', !!HP.touchBoxMode);
    boxBtn.setAttribute('aria-pressed', HP.touchBoxMode ? 'true' : 'false');
  }
  const snapBtn = $('#td-snap');
  if (snapBtn) {
    const fine = HP.snapStep !== 1;
    const sp = snapBtn.querySelector('span');
    if (sp) sp.textContent = fine ? '0.25m' : '0.5m';
    snapBtn.classList.toggle('on', fine);
    snapBtn.setAttribute('aria-pressed', fine ? 'true' : 'false');
  }
  const fab = $('#catalog-fab');
  if (fab) {
    const hasSel = !!(HP.pending || HP.selected || HP.selectedFeature || HP.selectedWall || HP.selectedRoom);
    const secLabels = { furniture: 'Catalog', floor: 'Floors', wall: 'Walls', door: 'Doors', window: 'Windows', fence: 'Fences', settings: 'Setup' };
    const inspSec = ($('#inspector') && $('#inspector').dataset.sec) || 'generic';
    const sp = fab.querySelector('span');
    if (sp) sp.textContent = hasSel ? 'Options' : (secLabels[inspSec] || 'Catalog');
  }

  const row = $('#touch-ctx-row');
  if (!row) return;
  row.innerHTML = '';
  const addTd = (label, icon, cls, fn, ariaLabel) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'td-btn' + (cls ? ' ' + cls : '');
    if (ariaLabel) b.setAttribute('aria-label', ariaLabel);
    b.innerHTML = (icon ? ic(icon) : '') + (label ? `<span>${label}</span>` : '');
    b.onclick = fn;
    row.appendChild(b);
  };

  if (HP.pending) {
    const def = HP.pending.def;
    if (def.rotatable !== false) addTd('Rotate', 'rotate', '', () => { HP.rotateActive(); refreshInspector(); });
    if (def.colors && def.colors.length > 1) addTd('Color', null, '', () => { HP.cycleVariant(); refreshInspector(); });
    addTd('Options', 'settings', '', () => openInspector());
    addTd('Cancel', 'close', 'danger', () => HP.cancelPending());
  } else if (HP.selected) {
    const members = HP.selSet ? HP.selSet() : [HP.selected];
    const def = HP.itemDef(HP.selected.type);
    const step = HP.snapStep || 0.5;
    if (touchNudgeMode) {
      addTd('', 'chev-l', '', () => HP.nudgeSelected && HP.nudgeSelected(-step, 0), 'Nudge left');
      addTd('', 'up', '', () => HP.nudgeSelected && HP.nudgeSelected(0, -step), 'Nudge up');
      addTd('', 'down', '', () => HP.nudgeSelected && HP.nudgeSelected(0, step), 'Nudge down');
      addTd('', 'chev-r', '', () => HP.nudgeSelected && HP.nudgeSelected(step, 0), 'Nudge right');
      addTd('Done', 'check', 'primary', () => { touchNudgeMode = false; syncTouchDock(); });
    } else {
      if (members.length > 1 || def.rotatable !== false) addTd('Rot', 'rotate', '', () => HP.rotateActive(), 'Rotate 90°');
      addTd('Nudge', 'expand', '', () => { touchNudgeMode = true; syncTouchDock(); }, 'Nudge step controls');
      addTd('Copy', 'copy', '', () => HP.duplicateSelected(), 'Duplicate');
      addTd('Props', 'settings', '', () => openInspector(), 'Open properties');
      addTd('', 'trash', 'danger', () => HP.deleteSelected(), 'Delete selected');
    }
  } else if (HP.selectedFeature) {
    const isDoor = HP.selectedFeature.w && HP.selectedFeature.w.f === 'door';
    addTd('Flip', 'flip', '', () => { const b = $('#feat-flip-btn'); if (b) b.click(); });
    if (isDoor) {
      const closed = !!(HP.selectedFeature.w && HP.selectedFeature.w.c);
      addTd(closed ? 'Open' : 'Close', closed ? 'eye' : 'lock', '', () => { const b = $('#feat-toggle-closed'); if (b) b.click(); });
    }
    addTd('Options', 'settings', '', () => openInspector());
    addTd('Delete', 'trash', 'danger', () => { const b = $('#feat-del-btn'); if (b) b.click(); });
  } else if (HP.selectedWall || HP.selectedRoom) {
    addTd(HP.selectedRoom ? 'Edit Room' : 'Edit Wall', 'settings', 'primary', () => openInspector());
  }
  row.classList.toggle('hidden', !row.childElementCount);
}

function refreshInspector(force) {
  const insp = $('#inspector');
  if (force === 'settings') { insp.dataset.sec = 'settings'; settingsUI(); }
  else insp.dataset.sec = SEC_FOR[HP.tool] ||            // keep Settings visible
    (insp.dataset.sec === 'settings' ? 'settings' : 'generic');   // while it's open
  syncToolRailActive();
  const h = $('#tool-hint'); if (h) h.textContent = TOOL_HINTS[HP.tool] || '';
  const top = $('#insp-top');
  top.innerHTML = '';
  if (HP.pending) placingUI();
  else if (HP.selected) itemUI(HP.selected);
  else if (HP.selectedFeature) featureSelectedUI(HP.selectedFeature);
  else if (HP.selectedWall) wallSelectedUI(HP.selectedWall);
  else if (HP.selectedRoom) roomUI();
  const ep = $('#edit-panel');
  const showEp = !!top.firstChild;
  ep.classList.toggle('hidden', !showEp);
  ep.style.left = ''; ep.style.top = ''; ep.style.right = '';
  insp.dataset.hasSel = showEp ? '1' : '0';
  let viewKey = 'sec:' + insp.dataset.sec;
  if (HP.pending) viewKey = 'p:' + HP.pending.def.id;
  else if (HP.selected) viewKey = 'i:' + HP.selected.id;
  else if (HP.selectedFeature) viewKey = 'f:' + HP.selectedFeature.k;
  else if (HP.selectedWall) viewKey = 'w:' + HP.selectedWall.k;
  else if (HP.selectedRoom) {
    const reg = HP.regionAt && HP.regionAt(HP.selectedRoom.cx, HP.selectedRoom.cy);
    viewKey = 'r:' + (reg ? reg.id : (HP.selectedRoom.cx + ',' + HP.selectedRoom.cy));
  }
  if (insp._lastViewKey !== viewKey) {
    insp._lastViewKey = viewKey;
    insp.scrollTop = 0;
  }
  const hasDoorWinSel = !!(HP.selectedFeature && (HP.tool === 'door' || HP.tool === 'window'));
  if (insp.dataset.sec === 'wall') wallUI();
  if (insp.dataset.sec === 'floor') floorUI();
  if (insp.dataset.sec === 'fence') fenceUI();
  if (insp.dataset.sec === 'door') {
    if (hasDoorWinSel) $('#door-panel').innerHTML = '<div class="hint">Editing selected door in the inspector above. Tap an empty wall to place another.</div>';
    else doorUI();
  }
  if (insp.dataset.sec === 'window') {
    if (hasDoorWinSel) $('#window-panel').innerHTML = '<div class="hint">Editing selected window in the inspector above. Tap an empty wall to place another.</div>';
    else windowUI();
  }
  updateSheetHeaderTitle();
  renderSelectionFloatBar();
  syncTouchDock();
  projectStats();
}
HP.refreshContext = refreshInspector;
HP.refreshInspector = refreshInspector;

/* ---------- lazy previews ----------
   Mobile browsers blank canvas elements inside scroll/transformed panels.
   Render previews to <img> only when a tile scrolls into view — fewer live
   canvases (iOS/Android purge canvas memory) and images always composite. */
function lazyThumb(listWrap, el, id, make, immediate) {
  const slot = el.querySelector('.cat-thumb') || el;
  const paint = () => {
    try {
      const img = document.createElement('img');
      img.draggable = false; img.alt = '';
      img.src = make(id).toDataURL();
      if (slot === el) el.prepend(img);
      else slot.appendChild(img);
    } catch (e) { /* leave the tile empty rather than breaking the list */ }
  };
  if (immediate || !('IntersectionObserver' in window)) { paint(); return; }
  if (!listWrap._io) {
    const root = listWrap.closest('#edit-panel, #inspector') || null;
    listWrap._io = new IntersectionObserver(entries => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        listWrap._io.unobserve(en.target);
        en.target._paint && en.target._paint();
      }
    }, { root, rootMargin: '500px' });
  }
  el._paint = paint;
  listWrap._io.observe(el);
}

/* ---------- catalog ---------- */
let catViewMode = 'room';
try {
  const savedMode = localStorage.getItem('hp_cat_view');
  if (savedMode === 'room' || savedMode === 'type') catViewMode = savedMode;
} catch (_) {}
const catSelected = { room: 'All', type: 'All' };

function catMatches(def, terms) {
  if (!terms.length) return true;
  const hay = [
    def.name, def.cat, def.subcat, def.typeCat, def.typeSub, def.brand, def.tags,
  ].filter(Boolean).join(' ').toLowerCase();
  return terms.every(t => hay.includes(t));
}

function catTag(def) {
  if (def.hangs) return 'Wall';
  if (def.onTop) return 'Top';
  if (def.ceiling) return 'Ceil';
  return '';
}

function buildCatalog(filter) {
  const wrap = $('#catalog-items');
  if (!wrap) return;
  if (wrap._io) { wrap._io.disconnect(); wrap._io = null; }
  wrap.innerHTML = '';

  const mode = catViewMode === 'type' ? 'type' : 'room';
  const isType = mode === 'type';
  const catKey = isType ? 'typeCat' : 'cat';
  const subKey = isType ? 'typeSub' : 'subcat';
  const viewSpec = (HP.CATALOG_VIEWS && HP.CATALOG_VIEWS[mode]) || [];
  const orderMap = HP.CATALOG_VIEWS && (isType ? HP.CATALOG_VIEWS.typeOrder : HP.CATALOG_VIEWS.roomOrder);

  const q = (filter != null ? filter : ($('#cat-search')?.value || '')).trim().toLowerCase();
  const clr = $('#cat-search-clear');
  if (clr) clr.classList.toggle('hidden', !q);
  const terms = q ? q.split(/\s+/).filter(Boolean) : [];

  const catalogById = new Map();
  for (const c of HP.CATALOG) catalogById.set(c.id, c);

  const items = HP.CATALOG
    .filter(def => catMatches(def, terms))
    .sort((a, b) => (orderMap ? ((orderMap.get(a.id) ?? 9999) - (orderMap.get(b.id) ?? 9999)) : 0));

  const byCat = Object.create(null);
  const catCounts = Object.create(null);
  for (const def of items) {
    const c = def[catKey] || def.cat || 'Other';
    const s = def[subKey] || 'General';
    if (!byCat[c]) { byCat[c] = Object.create(null); catCounts[c] = 0; }
    if (!byCat[c][s]) byCat[c][s] = [];
    byCat[c][s].push(def);
    catCounts[c]++;
  }

  const orderedCats = [];
  for (const entry of viewSpec) {
    if (byCat[entry.cat]) orderedCats.push(entry.cat);
  }
  for (const c of Object.keys(byCat)) {
    if (!orderedCats.includes(c)) orderedCats.push(c);
  }

  if (!terms.length && orderedCats.length > 1) {
    const tabs = document.createElement('div');
    tabs.className = 'cat-tabs';
    const activeCat = catSelected[mode] && byCat[catSelected[mode]] ? catSelected[mode] : 'All';
    catSelected[mode] = activeCat;

    const makePill = (label, count, isAll) => {
      const tb = document.createElement('button');
      tb.className = 'cat-tab' + (activeCat === label ? ' active' : '');
      tb.type = 'button';
      tb.title = `${label} (${count})`;
      tb.innerHTML = `${label}<span class="cnt">${count}</span>`;
      tb.onclick = () => {
        catSelected[mode] = (activeCat === label && !isAll) ? 'All' : label;
        buildCatalog();
      };
      return tb;
    };

    tabs.appendChild(makePill('All', items.length, true));
    for (const cat of orderedCats) {
      tabs.appendChild(makePill(cat, catCounts[cat], false));
    }
    wrap.appendChild(tabs);
  } else if (terms.length) {
    const info = document.createElement('div');
    info.className = 'cat-search-info';
    info.textContent = items.length
      ? `${items.length} ${items.length === 1 ? 'item' : 'items'} across all categories`
      : '';
    if (info.textContent) wrap.appendChild(info);
  }

  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'cat-empty';
    empty.innerHTML = '<span>No matching furniture found. Try "sofa", "lamp", "rug", "plant", or "wall".</span>';
    const clrBtn = document.createElement('button');
    clrBtn.type = 'button';
    clrBtn.className = 'ibtn';
    clrBtn.textContent = 'Clear search';
    clrBtn.onclick = () => {
      const inp = $('#cat-search');
      if (inp) inp.value = '';
      buildCatalog('');
      if (inp) inp.focus();
    };
    empty.appendChild(clrBtn);
    wrap.appendChild(empty);
    return;
  }

  let itemIdx = 0;
  const makeCatCard = (def, immediate) => {
    const card = document.createElement('div');
    card.className = 'cat-card';

    const d = document.createElement('button');
    d.type = 'button';
    d.className = 'cat-item';
    const th = document.createElement('div'); th.className = 'cat-thumb';
    d.appendChild(th);
    const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = def.name;
    d.appendChild(nm);
    const tag = catTag(def);
    const meta = document.createElement('div'); meta.className = 'meta';
    meta.textContent = `${(def.w * 0.5).toFixed(1)}×${(def.h * 0.5).toFixed(1)}m` + (tag ? ` · ${tag}` : '');
    d.appendChild(meta);
    if (def.brand) {
      const br = document.createElement('div'); br.className = 'br'; br.textContent = def.brand;
      d.appendChild(br);
    }
    d.onclick = () => {
      pushRecent('hp_recent_items', def.id, 6);
      HP.selectedRoom = null; HP.selected = null; HP.selectedSet = [];
      HP.pending = { def, rot: 0, v: 0 };
      HP.ghost = null;
      HP.setTool('furniture');
      closeInspector();
      HP.status('Placing ' + def.name + ' — tap the plan');
      refreshInspector();
      HP.markDirty();
    };
    card.appendChild(d);

    const fav = favItems.has(def.id);
    const fb = document.createElement('button');
    fb.type = 'button';
    fb.className = 'cat-fav-btn' + (fav ? ' on' : '');
    fb.setAttribute('aria-label', (fav ? 'Remove favorite ' : 'Favorite ') + def.name);
    fb.setAttribute('aria-pressed', fav ? 'true' : 'false');
    fb.title = fav ? 'Remove favorite' : 'Favorite item';
    fb.innerHTML = ic('star');
    fb.onclick = e => {
      e.stopPropagation();
      toggleFavItem(def.id);
      buildCatalog();
    };
    card.appendChild(fb);

    lazyThumb(wrap, d, def.id, id => HP.itemPreview(id, 112, 80), immediate);
    itemIdx++;
    return card;
  };

  const activeCat = !terms.length ? (catSelected[mode] || 'All') : 'All';
  if (!terms.length && activeCat === 'All') {
    const favDefs = [...favItems].map(id => catalogById.get(id)).filter(Boolean);
    if (favDefs.length) {
      const fh = document.createElement('div');
      fh.className = 'cat-title';
      fh.innerHTML = `<span>Favorites</span><span class="cnt">${favDefs.length}</span>`;
      wrap.appendChild(fh);
      const fg = document.createElement('div');
      fg.className = 'cat-grid';
      for (const def of favDefs) fg.appendChild(makeCatCard(def, true));
      wrap.appendChild(fg);
    }
    const recDefs = readList('hp_recent_items').map(id => catalogById.get(id)).filter(Boolean);
    if (recDefs.length) {
      const rh = document.createElement('div');
      rh.className = 'cat-title';
      rh.innerHTML = `<span>Recent</span><span class="cnt">${recDefs.length}</span>`;
      wrap.appendChild(rh);
      const rg = document.createElement('div');
      rg.className = 'cat-grid';
      for (const def of recDefs) rg.appendChild(makeCatCard(def, true));
      wrap.appendChild(rg);
    }
  }

  const visibleCats = activeCat !== 'All' && byCat[activeCat] ? [activeCat] : orderedCats;

  for (const cat of visibleCats) {
    const h = document.createElement('div');
    h.className = 'cat-title';
    h.dataset.cat = cat;
    h.innerHTML = `<span>${cat}</span><span class="cnt">${catCounts[cat]}</span>`;
    wrap.appendChild(h);

    const specSubs = (viewSpec.find(e => e.cat === cat)?.subs) || [];
    const subKeys = [];
    for (const s of specSubs) if (byCat[cat][s]) subKeys.push(s);
    for (const s of Object.keys(byCat[cat])) if (!subKeys.includes(s)) subKeys.push(s);

    for (const sub of subKeys) {
      if (subKeys.length > 1 || activeCat !== 'All') {
        const sh = document.createElement('div');
        sh.className = 'cat-sub';
        sh.innerHTML = `<span>${sub}</span><span>${byCat[cat][sub].length}</span>`;
        wrap.appendChild(sh);
      }

      const grid = document.createElement('div');
      grid.className = 'cat-grid';
      wrap.appendChild(grid);

      for (const def of byCat[cat][sub]) {
        grid.appendChild(makeCatCard(def, itemIdx < 36 || !!terms.length));
      }
    }
  }
}

/* ---------- preset picker ---------- */
function presetCard(p) {
  const d = document.createElement('div');
  d.className = 'preset-card';

  const mainBtn = document.createElement('button');
  mainBtn.type = 'button';
  mainBtn.className = 'pc-main';
  const cv = document.createElement('canvas');
  cv.width = 240; cv.height = 168;
  HP.presetPreview(cv, p.build());
  mainBtn.appendChild(cv);
  const tx = document.createElement('div');
  tx.innerHTML = `<div class="pc-name">${p.name}</div><div class="pc-desc">${p.desc}</div>`;
  mainBtn.appendChild(tx);
  mainBtn.onclick = () => {
    HP.loadPreset(p.id);
    HP.updateFloorUI();
    closeModal($('#preset-overlay'));
  };
  d.appendChild(mainBtn);

  if (p.sizes) {                                   // Empty Plot → pick lot size
    const row = document.createElement('div');
    row.className = 'pc-sizes';
    p.sizes.forEach(s => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pc-chip';
      b.innerHTML = `<b>${s.label}</b> ${s.w * 0.5}×${s.h * 0.5} m` +
        (s.label === 'XL' ? ' <i>best on PC</i>' : '');
      b.onclick = () => {
        HP.newSizedPlot(s.w, s.h);
        closeModal($('#preset-overlay'));
      };
      row.appendChild(b);
    });
    d.appendChild(row);
  }
  return d;
}

/* ---------- wiring ---------- */
HP.focusCatalogSearch = function () {
  if (HP.tool !== 'furniture') setTool('furniture');
  else openInspector();
  const inp = $('#cat-search');
  if (inp) { inp.focus(); inp.select(); }
};

HP.focusRoomName = function () {
  openInspector();
  const inp = $('#room-name-i');
  if (inp) { inp.focus(); inp.select(); }
};

HP.initUI = function () {
  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onScheme = () => { if (getThemePref() === 'auto') applyTheme('auto'); };
    if (mq.addEventListener) mq.addEventListener('change', onScheme);
    else if (mq.addListener) mq.addListener(onScheme);
  }

  const modeBar = $('#cat-mode-bar');
  const syncModeButtons = () => {
    if (!modeBar) return;
    modeBar.querySelectorAll('.cat-mode-btn').forEach(b => {
      const on = b.dataset.mode === catViewMode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  };
  if (modeBar) {
    syncModeButtons();
    modeBar.querySelectorAll('.cat-mode-btn').forEach(b => {
      b.onclick = () => {
        const next = b.dataset.mode === 'type' ? 'type' : 'room';
        if (next === catViewMode) return;
        catViewMode = next;
        try { localStorage.setItem('hp_cat_view', catViewMode); } catch (_) {}
        syncModeButtons();
        buildCatalog();
      };
    });
  }
  buildCatalog();
  let catSearchTimer = 0;
  const catSearch = $('#cat-search');
  if (catSearch) {
    catSearch.addEventListener('input', e => {
      const val = e.target.value;
      const clr = $('#cat-search-clear');
      if (clr) clr.classList.toggle('hidden', !val.trim());
      clearTimeout(catSearchTimer);
      catSearchTimer = setTimeout(() => buildCatalog(val), 80);
    });
  }
  const catClear = $('#cat-search-clear');
  if (catClear) {
    catClear.onclick = () => {
      if (catSearch) { catSearch.value = ''; catSearch.focus(); }
      buildCatalog('');
    };
  }

  const rail = $('#toolrail');
  document.querySelectorAll('#toolrail .tool').forEach(b => {
    b.onclick = () => setTool(b.dataset.tool);
  });
  if (rail && !('focusGroup' in HTMLElement.prototype)) {
    rail.addEventListener('keydown', e => {
      const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];
      if (!keys.includes(e.key)) return;
      const btns = [...rail.querySelectorAll('.tool:not(:disabled)')];
      const idx = btns.indexOf(document.activeElement);
      if (idx < 0 || !btns.length) return;
      e.preventDefault();
      let next = idx;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = (idx + 1) % btns.length;
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = (idx - 1 + btns.length) % btns.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = btns.length - 1;
      btns[next].focus();
    });
  }

  const overflow = $('#tb-overflow');
  const moreBtn = $('#btn-more');
  const closeOverflow = () => {
    if (overflow) overflow.classList.remove('open');
    if (moreBtn) moreBtn.setAttribute('aria-expanded', 'false');
  };
  if (moreBtn && overflow) {
    moreBtn.onclick = e => {
      e.stopPropagation();
      const open = overflow.classList.toggle('open');
      moreBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    overflow.querySelectorAll('button').forEach(b => {
      b.addEventListener('click', () => closeOverflow());
    });
  }

  $('#btn-new').onclick = () => {
    const l = $('#preset-list');
    l.innerHTML = '';
    HP.PRESETS.forEach(p => l.appendChild(presetCard(p)));
    openModal($('#preset-overlay'));
  };
  $('#preset-cancel').onclick = () => closeModal($('#preset-overlay'));
  const px = $('#preset-x');
  if (px) px.onclick = () => closeModal($('#preset-overlay'));
  $('#preset-open').onclick = () => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = () => { if (inp.files[0]) HP.importFile(inp.files[0]); };
    inp.click();
  };

  const helpBtn = $('#btn-help');
  if (helpBtn) helpBtn.onclick = () => HP.openHelp();
  const helpMenuBtn = $('#btn-help-menu');
  if (helpMenuBtn) helpMenuBtn.onclick = () => { closeOverflow(); HP.openHelp(); };
  const helpClose = $('#help-close');
  if (helpClose) helpClose.onclick = () => closeModal($('#help-dialog'));
  const helpOk = $('#help-ok');
  if (helpOk) helpOk.onclick = () => closeModal($('#help-dialog'));

  $('#btn-undo').onclick = () => HP.undo();
  $('#btn-redo').onclick = () => HP.redo();
  $('#btn-snap').onclick = () => HP.toggleSnap();
  const stSnap = $('#st-snap');
  if (stSnap) stSnap.onclick = () => HP.toggleSnap();
  const tdSnap = $('#td-snap');
  if (tdSnap) tdSnap.onclick = () => HP.toggleSnap();

  const btnGrid = $('#btn-grid');
  if (btnGrid) btnGrid.onclick = () => HP.toggleGrid();
  const stGrid = $('#st-grid');
  if (stGrid) stGrid.onclick = () => HP.toggleGrid();
  const gridMenuBtn = $('#btn-grid-menu');
  if (gridMenuBtn) gridMenuBtn.onclick = () => { closeOverflow(); HP.toggleGrid(); };
  const walkMenuBtn = $('#btn-walk-menu');
  if (walkMenuBtn) walkMenuBtn.onclick = () => { closeOverflow(); HP.togglePlay(); };

  $('#btn-save').onclick = () => HP.exportFile();
  $('#btn-export').onclick = () => HP.exportPNG();
  $('#btn-coop').onclick = () => HP.coop && HP.coop.show();
  $('#coop-x').onclick = () => HP.coop && HP.coop.hide();

  $('#btn-zoomin').onclick = () => HP.zoomBtn(1);
  $('#btn-zoomout').onclick = () => HP.zoomBtn(-1);
  const zv = $('#zoom-val');
  const zm = $('#zoom-menu');
  const closeZoomMenu = () => {
    if (zm) zm.classList.add('hidden');
    if (zv) zv.setAttribute('aria-expanded', 'false');
  };
  const fm = $('#floor-menu');
  const fv = $('#floor-val');
  const closeFloorMenu = () => {
    if (fm) fm.classList.add('hidden');
    if (fv) fv.setAttribute('aria-expanded', 'false');
  };
  if (zv && zm) {
    zv.onclick = e => {
      e.stopPropagation();
      closeOverflow();
      closeFloorMenu();
      const willOpen = zm.classList.contains('hidden');
      if (willOpen) {
        const r = zv.getBoundingClientRect();
        zm.style.left = Math.max(8, Math.min(window.innerWidth - 130, Math.round(r.left - 24))) + 'px';
        zm.style.top = Math.round(r.bottom + 6) + 'px';
        zm.classList.remove('hidden');
        zv.setAttribute('aria-expanded', 'true');
      } else {
        closeZoomMenu();
      }
    };
    zm.querySelectorAll('button[data-zoom]').forEach(b => {
      b.onclick = () => {
        const val = b.dataset.zoom;
        closeZoomMenu();
        if (val === 'fit') { HP.fitHouse(); return; }
        const z = parseFloat(val);
        if (z > 0) {
          HP.camera.zoom = Math.max(HP.MIN_ZOOM, Math.min(HP.MAX_ZOOM, z));
          (HP.markCamDirty || HP.markDirty)();
          HP.updateZoomUI();
          HP.status('Zoom ' + Math.round(z * 100) + '%');
        }
      };
    });
  } else if (zv) {
    zv.onclick = () => HP.fitHouse();
  }

  if (fv && fm) {
    fv.onclick = e => {
      e.stopPropagation();
      closeOverflow();
      closeZoomMenu();
      const willOpen = fm.classList.contains('hidden');
      if (willOpen) {
        HP.updateFloorUI();
        const r = fv.getBoundingClientRect();
        fm.style.left = Math.max(8, Math.min(window.innerWidth - 174, Math.round(r.left - 36))) + 'px';
        fm.style.top = Math.round(r.bottom + 6) + 'px';
        fm.classList.remove('hidden');
        fv.setAttribute('aria-expanded', 'true');
      } else {
        closeFloorMenu();
      }
    };
  }

  document.addEventListener('pointerdown', e => {
    if (zm && !zm.classList.contains('hidden') && !e.target.closest('#zoom-menu, #zoom-val')) closeZoomMenu();
    if (fm && !fm.classList.contains('hidden') && !e.target.closest('#floor-menu, #floor-val')) closeFloorMenu();
    if (overflow && overflow.classList.contains('open') && !e.target.closest('#tb-overflow, #btn-more')) closeOverflow();
  });

  $('#floor-up').onclick = () => HP.setLevel(HP.state.level + 1);
  $('#floor-down').onclick = () => HP.setLevel(HP.state.level - 1);
  $('#floor-add').onclick = () => { closeFloorMenu(); HP.addLevel(); };
  $('#floor-del').onclick = () => {
    closeFloorMenu();
    if (HP.state.levels.length <= 1) return;
    showDialog({
      title: 'Delete Floor ' + (HP.state.level + 1) + '?',
      desc: 'All walls, flooring and furniture on this floor will be removed.',
      buttons: [
        { label: 'Delete floor', cls: 'danger', fn: () => { HP.removeLevel(); refreshInspector(); } },
        { label: 'Cancel', fn: null },
      ],
    });
  };

  $('#btn-play').onclick = () => HP.togglePlay();

  const tdUndo = $('#td-undo'); if (tdUndo) tdUndo.onclick = () => HP.undo();
  const tdRedo = $('#td-redo'); if (tdRedo) tdRedo.onclick = () => HP.redo();
  const tdFit = $('#td-fit'); if (tdFit) tdFit.onclick = () => HP.fitHouse();
  const tdBox = $('#td-box');
  if (tdBox) {
    tdBox.onclick = () => {
      HP.touchBoxMode = !HP.touchBoxMode;
      if (HP.touchBoxMode && HP.tool !== 'select') setTool('select');
      else syncTouchDock();
      HP.status(HP.touchBoxMode ? 'Box select ON — drag a rectangle around items' : 'Box select OFF');
    };
  }

  const fab = $('#catalog-fab');
  if (fab) {
    fab.onclick = () => {
      const insp = $('#inspector');
      if (insp.classList.contains('open')) { closeInspector(); return; }
      const hasSel = !!(HP.pending || HP.selected || HP.selectedFeature || HP.selectedWall || HP.selectedRoom);
      if (!hasSel && !SEC_FOR[HP.tool]) setTool('furniture');
      else openInspector();
    };
  }
  $('#insp-grabber').onclick = () => closeInspector();
  const inspClose = $('#insp-close-btn');
  if (inspClose) inspClose.onclick = () => closeInspector();
  const inspExpand = $('#insp-expand-btn');
  if (inspExpand) {
    inspExpand.onclick = () => {
      const on = $('#inspector').classList.toggle('expanded');
      inspExpand.setAttribute('aria-pressed', on ? 'true' : 'false');
    };
  }

  const sheetBar = $('#insp-sheet-bar');
  if (sheetBar) {
    let sheetSwipeY = null;
    sheetBar.addEventListener('pointerdown', e => {
      if (e.target.closest('.sheet-bar-btn')) return;
      sheetSwipeY = e.clientY;
    });
    sheetBar.addEventListener('pointerup', e => {
      if (sheetSwipeY == null) return;
      const dy = e.clientY - sheetSwipeY;
      sheetSwipeY = null;
      if (dy > 48) closeInspector();
      else if (dy < -48) {
        const on = $('#inspector').classList.toggle('expanded');
        if (inspExpand) inspExpand.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    });
  }

  $('#edit-close').onclick = () => {
    if (HP.pending) HP.cancelPending();
    else {
      HP.selected = null; HP.selectedSet = []; HP.selectedRoom = null;
      HP.selectedFeature = null; HP.selectedWall = null;
      HP.markDirty();
    }
    refreshInspector();
  };

  const ibDone = $('#ib-done');
  if (ibDone) ibDone.onclick = () => HP.exitInterior();
  const ibReset = $('#ib-reset');
  if (ibReset) ibReset.onclick = () => {
    if (!HP.editingInterior) return;
    HP.pushUndo();
    const it = HP.editingInterior.item;
    it.interior = HP.createDefaultInterior(it);
    HP.editingInterior.interior = it.interior;
    HP.selected = null; HP.selectedSet = [];
    HP.invalidateRegions();
    if (HP.resetLayers) HP.resetLayers();
    HP.markDirty();
    refreshInspector();
    HP.status('Interior layout reset to default');
  };
  const ibClear = $('#ib-clear');
  if (ibClear) ibClear.onclick = () => {
    if (!HP.editingInterior) return;
    HP.pushUndo();
    HP.cur().furniture = [];
    HP.cur().floors = {};
    HP.selected = null; HP.selectedSet = [];
    HP.invalidateRegions();
    if (HP.resetLayers) HP.resetLayers();
    HP.markDirty();
    refreshInspector();
    HP.status('Interior furniture and floors cleared');
  };

  window.addEventListener('resize', () => {
    syncToolRailActive();
    renderSelectionFloatBar();
    syncTouchDock();
  });

  syncGridUI();
  HP.updateFloorUI();
  HP.updateZoomUI();
  HP.updateUndoButtons();
  refreshInspector();
  markAutosaved();
};

HP.showInteriorUI = function (it) {
  const banner = $('#interior-banner');
  const flCtrl = $('#floor-ctrl');
  if (flCtrl) flCtrl.style.display = 'none';
  if (banner) {
    banner.classList.remove('hidden');
    const isGH = it.type === 'greenhouse';
    const titleEl = $('#ib-title');
    const iconEl = $('#ib-icon');
    if (titleEl) titleEl.textContent = isGH ? 'Editing Greenhouse Interior' : 'Editing Treehouse Cabin & Deck';
    if (iconEl) iconEl.innerHTML = ic('home');
  }
};

HP.hideInteriorUI = function () {
  const banner = $('#interior-banner');
  const flCtrl = $('#floor-ctrl');
  if (flCtrl) flCtrl.style.display = '';
  if (banner) banner.classList.add('hidden');
};
})();
