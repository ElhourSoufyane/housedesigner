/* tools.js — editing tools. input.js routes pointer events here.
   Each tool gets {wx,wy,cx,cy,sx,sy,e} — world px, cell, screen px, event. */
(function () {

let drag = null;          // per-gesture tool state

/* fine-snap toggle: 1 cell (0.5m) <-> half cell (0.25m) */
HP.toggleSnap = function () {
  HP.snapStep = HP.snapStep === 1 ? 0.5 : 1;
  const fine = HP.snapStep !== 1;
  const label = fine ? '0.25m' : '0.5m';
  const b = typeof document !== 'undefined' && document.getElementById('btn-snap');
  if (b) {
    b.textContent = 'Snap ' + label;
    b.classList.toggle('on', fine);
    b.setAttribute('aria-pressed', fine ? 'true' : 'false');
  }
  const st = typeof document !== 'undefined' && document.getElementById('st-snap');
  if (st) {
    st.textContent = 'Snap: ' + label;
    st.setAttribute('aria-pressed', fine ? 'true' : 'false');
  }
  const td = typeof document !== 'undefined' && document.getElementById('td-snap');
  if (td) {
    const sp = td.querySelector('span');
    if (sp) sp.textContent = label;
    else td.textContent = label;
    td.classList.toggle('on', fine);
    td.setAttribute('aria-pressed', fine ? 'true' : 'false');
  }
  HP.status(fine
    ? 'Fine snap 0.25m — nudge items half a cell (wall items stay on grid)'
    : 'Snap 0.5m — items place on whole cells');
  HP.markDirty();
};

/* smart alignment guides & wall-clearance calculation for a moving/ghost bbox */
HP.computeDragGuides = function (box, ignoreList) {
  HP._dragGuides = null;
  HP._dragClearances = null;
  if (!box || !HP.cur) return;
  const C = HP.CELL;
  const x0 = box.x, y0 = box.y, x1 = box.x + box.w, y1 = box.y + box.h;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const guides = [];
  const tol = 0.06;
  const items = HP.cur().furniture || [];
  let bestDx = 1e9, bestDy = 1e9, gxLine = null, gyLine = null;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (ignoreList && ignoreList.includes(it)) continue;
    const f = HP.footprint(it);
    const ix0 = f.x, iy0 = f.y, ix1 = f.x + f.w, iy1 = f.y + f.h;
    const icx = (ix0 + ix1) / 2, icy = (iy0 + iy1) / 2;
    if (Math.hypot(icx - cx, icy - cy) > 22) continue;
    for (const ax of [x0, cx, x1]) {
      for (const tx of [ix0, icx, ix1]) {
        const d = Math.abs(ax - tx);
        if (d < tol && d < bestDx) {
          bestDx = d;
          gxLine = { axis: 'x', pos: tx * C, a: Math.min(y0, iy0) * C - 8, b: Math.max(y1, iy1) * C + 8 };
        }
      }
    }
    for (const ay of [y0, cy, y1]) {
      for (const ty of [iy0, icy, iy1]) {
        const d = Math.abs(ay - ty);
        if (d < tol && d < bestDy) {
          bestDy = d;
          gyLine = { axis: 'y', pos: ty * C, a: Math.min(x0, ix0) * C - 8, b: Math.max(x1, ix1) * C + 8 };
        }
      }
    }
  }
  if (gxLine) guides.push(gxLine);
  if (gyLine) guides.push(gyLine);
  HP._dragGuides = guides.length ? guides : null;

  // nearest walls along N/S/W/E from box edges (capped at 10 cells)
  const walls = HP.cur().walls || {};
  const mx = Math.floor(cx), my = Math.floor(cy);
  const clr = [];
  for (let gx = Math.floor(x0); gx >= Math.max(0, Math.floor(x0) - 10); gx--) {
    if (walls['v,' + gx + ',' + my]) {
      if (x0 - gx > 0.05) clr.push({ x0: gx * C, y0: cy * C, x1: x0 * C, y1: cy * C, m: (x0 - gx) * 0.5 });
      break;
    }
  }
  for (let gx = Math.ceil(x1); gx <= Math.min(HP.GRID_W, Math.ceil(x1) + 10); gx++) {
    if (walls['v,' + gx + ',' + my]) {
      if (gx - x1 > 0.05) clr.push({ x0: x1 * C, y0: cy * C, x1: gx * C, y1: cy * C, m: (gx - x1) * 0.5 });
      break;
    }
  }
  for (let gy = Math.floor(y0); gy >= Math.max(0, Math.floor(y0) - 10); gy--) {
    if (walls['h,' + mx + ',' + gy]) {
      if (y0 - gy > 0.05) clr.push({ x0: cx * C, y0: gy * C, x1: cx * C, y1: y0 * C, m: (y0 - gy) * 0.5 });
      break;
    }
  }
  for (let gy = Math.ceil(y1); gy <= Math.min(HP.GRID_H, Math.ceil(y1) + 10); gy++) {
    if (walls['h,' + mx + ',' + gy]) {
      if (gy - y1 > 0.05) clr.push({ x0: cx * C, y0: y1 * C, x1: cx * C, y1: gy * C, m: (gy - y1) * 0.5 });
      break;
    }
  }
  HP._dragClearances = clr.length ? clr : null;
};

/* the working selection: marquee set (each expanded to its connected
   group), else the selected item's group — used by move/copy/delete/rotate */
HP.selSet = function () {
  const out = new Set();
  if (HP.selectedSet && HP.selectedSet.length) {
    /* undo restores fresh item objects — re-find set members by id     */
    const cur = HP.cur().furniture;
    HP.selectedSet = HP.selectedSet
      .map(m => cur.find(f => f === m || f.id === m.id))
      .filter(Boolean);
    for (const m of HP.selectedSet) for (const g of HP.groupOf(m)) out.add(g);
    return [...out];
  }
  return HP.groupOf(HP.selected);
};

/* ---------------- select / move ---------------- */
const selectTool = {
  down(p) {
    if (HP.linkPick) {
      const lp = HP.linkPick;
      const src = HP.cur().furniture.find(f => f === lp.source || f.id === lp.source.id);
      if (!src) { HP.linkPick = null; HP.refreshContext(); HP.markDirty(); }
      else {
        const fx = p.wx / HP.CELL, fy = p.wy / HP.CELL;
        const isTarget = lp.kind === 'pick-lights' ? (HP.isSwitchableLight || HP.isCeilingLight) : HP.isWallSwitch;
        const targets = HP.cur().furniture.filter(isTarget);
        const hit = targets.find(t => {
          const f = HP.footprint(t);
          return fx >= f.x && fx < f.x + f.w && fy >= f.y && fy < f.y + f.h;
        });
        if (hit) {
          const sw = lp.kind === 'pick-lights' ? src : hit;
          const lt = lp.kind === 'pick-lights' ? hit : src;
          const added = HP.toggleSwitchLink(sw, lt);
          const def = HP.itemDef(hit.type);
          HP.status((added ? 'Linked ' : 'Unlinked ') + ((def && def.name) || hit.type) + ' — tap more or Esc to finish');
          drag = null;
          return;
        }
        // Clicking empty space or non-target exits pick mode cleanly
        HP.linkPick = null;
        HP.refreshContext(); HP.markDirty();
      }
    }
    const it = HP.itemAt(p.cx, p.cy, p.wx, p.wy);
    const mouse = !p.e || p.e.pointerType === 'mouse';
    if (it) {
      HP.selectedFeature = null;
      HP.selectedWall = null;
      /* clicking a member of the marquee set moves the whole set        */
      const inSet = HP.selectedSet && HP.selectedSet.length && HP.selectedSet.includes(it);
      const members = inSet ? HP.selSet() : HP.groupOf(it);
      HP.selected = it;
      HP.selectedRoom = null;
      const f = HP.footprint(it);
      const fine = !HP.itemDef(it.type).hangs;   // wall items stay cell-snapped
      drag = {
        kind: 'move', item: it, members, snap: HP.snap(), fine,
        ox: (fine ? p.fx : p.cx) - f.x, oy: (fine ? p.fy : p.cy) - f.y,
        origs: members.map(m => ({ m, x: m.x, y: m.y })), moved: false, valid: true
      };
    } else {
      const wk = HP.nearestWallSeg(p.wx, p.wy, 0.65);
      const wRec = wk && HP.cur().walls && HP.cur().walls[wk];
      if (wRec && (wRec.f === 'door' || wRec.f === 'window')) {
        HP.selected = null; HP.selectedSet = []; HP.selectedRoom = null; HP.selectedWall = null;
        const wsF = HP.parseWallKey(wk);
        const clickedSideF = wsF.d === 'h' ? (p.wy < wsF.y * HP.CELL ? 'a' : 'b')
                                            : (p.wx < wsF.x * HP.CELL ? 'a' : 'b');
        HP.selectedFeature = { k: wk, kind: wRec.f, wall: wRec, clickedSide: clickedSideF };
        drag = null;
        HP.status((wRec.f === 'door' ? 'Door' : 'Window') + ' selected — opens ' + (wRec.swing === 'out' ? 'Outside' : 'Inside'));
        HP.refreshContext(); HP.markDirty();
        return;
      }
      if (wRec) {
        HP.selected = null; HP.selectedSet = []; HP.selectedRoom = null; HP.selectedFeature = null;
        const ws = HP.parseWallKey(wk);
        const clickedSide = ws.d === 'h' ? (p.wy < ws.y * HP.CELL ? 'a' : 'b')
                                          : (p.wx < ws.x * HP.CELL ? 'a' : 'b');
        const rA = ws.d === 'h' ? HP.regionAt(ws.x, ws.y - 1) : HP.regionAt(ws.x - 1, ws.y);
        const rB = HP.regionAt(ws.x, ws.y);
        const defSide = clickedSide;
        HP.selectedWall = { k: wk, wall: wRec, side: defSide, rA, rB, clickedSide };
        drag = null;
        const st = HP.wallSideStyle ? HP.wallSideStyle(wRec, defSide) : (wRec.style || 'plaster');
        const sideLbl = HP.wallSideLabel ? HP.wallSideLabel(wk, defSide) : defSide;
        HP.status('Wall selected (' + sideLbl + ') — Style: ' + st);
        HP.refreshContext(); HP.markDirty();
        return;
      }
      HP.selectedFeature = null;
      HP.selectedWall = null;
      const isTouch = p.e && p.e.pointerType === 'touch';
      const touchBox = isTouch && HP.touchBoxMode && !HP.spaceDown;
      const wantPan = (isTouch && !touchBox) || HP.spaceDown || (p.e && p.e.button === 1);
      if (!wantPan) {
        /* Desktop mouse Left-drag (or Touch Box-Select mode) on empty space = box select; Touch / Middle / Space+drag = pan */
        HP.selected = null;
        drag = { kind: 'marquee', ax: p.wx, ay: p.wy, sx: p.sx, sy: p.sy,
                 fromTouchBox: !!touchBox,
                 roomCell: HP.regionAt(p.cx, p.cy) ? { cx: p.cx, cy: p.cy } : null };
      } else {
        HP.selected = null; HP.selectedSet = [];
        drag = { kind: 'pan', sx: p.sx, sy: p.sy, cam: { ...HP.camera },
                 roomCell: HP.regionAt(p.cx, p.cy) ? { cx: p.cx, cy: p.cy } : null };
      }
    }
    HP.refreshContext(); HP.markDirty();
  },
  move(p) {
    if (!drag) return;
    if (drag.kind === 'move') {
      const nx = (drag.fine ? p.fx : p.cx) - drag.ox;
      const ny = (drag.fine ? p.fy : p.cy) - drag.oy;
      const dx = nx - drag.item.x, dy = ny - drag.item.y;
      if (dx || dy) {
        for (const m of drag.members) { m.x += dx; m.y += dy; }
        drag.moved = true;
        drag.valid = drag.members.every(m =>
          HP.canPlace(m.type, m.x, m.y, m.rot, drag.members, m.w ? { w: m.w, h: m.h } : null));
        if (HP.syncDrag) HP.syncDrag(drag.members);
        if (HP.computeDragGuides) {
          let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
          for (const m of drag.members) {
            const f = HP.footprint(m);
            x0 = Math.min(x0, f.x); y0 = Math.min(y0, f.y);
            x1 = Math.max(x1, f.x + f.w); y1 = Math.max(y1, f.y + f.h);
          }
          HP.computeDragGuides({ x: x0, y: y0, w: x1 - x0, h: y1 - y0, valid: drag.valid }, drag.members);
        }
        HP.markDirty();
      }
    } else if (drag.kind === 'marquee') {
      HP.marquee = { x0: Math.min(drag.ax, p.wx), y0: Math.min(drag.ay, p.wy),
                     x1: Math.max(drag.ax, p.wx), y1: Math.max(drag.ay, p.wy) };
      (HP.markCamDirty || HP.markDirty)();
    } else if (drag.kind === 'pan') {
      HP.camera.x = drag.cam.x - (p.sx - drag.sx) / HP.camera.zoom;
      HP.camera.y = drag.cam.y - (p.sy - drag.sy) / HP.camera.zoom;
      (HP.markCamDirty || HP.markDirty)();
    }
  },
  up(p) {
    if (!drag) return;
    HP._dragGuides = null;
    HP._dragClearances = null;
    if (drag.kind === 'move') {
      if (!drag.valid || !drag.members.every(m =>
        HP.canPlace(m.type, m.x, m.y, m.rot, drag.members, m.w ? { w: m.w, h: m.h } : null))) {
        for (const o of drag.origs) { o.m.x = o.x; o.m.y = o.y; }   // revert all
      } else if (drag.moved) {
        HP.pushUndoSnap(drag.snap);
        for (const m of drag.members)
          if (HP.itemDef(m.type).hangs)
            m.hang = HP.hangSide(m.type, m.x, m.y, m.rot, m.w ? { w: m.w, h: m.h } : null);
        if (drag.members.some(m => /^garagedoor/i.test(m.type))) HP.invalidateRegions();
        HP.saveState();
      }
    } else if (drag.kind === 'marquee') {
      const m = HP.marquee;
      if (m && (m.x1 - m.x0 > 4 || m.y1 - m.y0 > 4)) {
        /* every item whose footprint centre falls inside the box        */
        HP.selectedSet = HP.cur().furniture.filter(it => {
          const f = HP.footprint(it);
          const cx = (f.x + f.w / 2) * HP.CELL, cy = (f.y + f.h / 2) * HP.CELL;
          return cx >= m.x0 && cx <= m.x1 && cy >= m.y0 && cy <= m.y1;
        });
        HP.selected = HP.selectedSet[0] || null;
        HP.status(HP.selectedSet.length
          ? HP.selectedSet.length + ' items selected — drag to move, Del to remove, Copy to duplicate'
          : 'Nothing in the box');
      } else {
        HP.selectedSet = [];
        HP.selectedRoom = drag.roomCell;         // plain click → room
      }
      HP.marquee = null;
      if (drag.fromTouchBox) HP.touchBoxMode = false;
    } else if (drag.kind === 'pan' &&
               Math.hypot(p.sx - drag.sx, p.sy - drag.sy) < 6) {
      HP.selectedRoom = drag.roomCell;           // plain click → tap a room → edit it
    }
    drag = null; HP.refreshContext(); HP.markDirty();
  },
  cancel() { HP.marquee = null; HP._dragGuides = null; HP._dragClearances = null; drag = null; }
};

/* ---------------- wall draw / paint ---------------- */
function applyWallBrush(w, side) {
  const what = HP.wallBrushWhat || 'both';
  const targetStyle = HP.wallStyle || 'plaster';
  if (what === 'style' || what === 'both') {
    HP.setWallSideStyle(w, side, targetStyle, { resetPaint: what === 'style' || !HP.wallColor });
  }
  if (what === 'color' || (what === 'both' && HP.wallColor)) {
    HP.setWallSideColor(w, side, HP.wallColor);
  }
}

const wallTool = {
  down(p) {
    if (HP.wallMode === 'room') {
      const r = HP.regionAt(p.cx, p.cy);
      if (!r) { HP.status('That area is outside — use Paint Wall or "Apply to All Exterior Walls" for outside faces'); return; }
      HP.pushUndo();
      const what = HP.wallBrushWhat || 'both';
      let n = 0;
      if (what === 'style' || what === 'both') {
        n = HP.setRoomWallStyle(r, HP.wallStyle || 'plaster', 'inside', { resetPaint: what === 'style' || !HP.wallColor });
      }
      if (what === 'color' || (what === 'both' && HP.wallColor)) {
        n = HP.paintRoomWalls(r, HP.wallColor, 'inside');
      }
      HP.saveState(); HP.invalidateRegions();
      HP.status('Room interior walls updated (' + n + ' faces)');
      return;
    }
    if (HP.wallMode === 'wall') {
      drag = { kind: 'paint', pushed: false, seen: new Set(), lockKind: null, lockRoomId: undefined };
      wallTool.move(p);
      return;
    }
    HP.wallHover = null;
    drag = { kind: 'draw', a: HP.nearestVertex(p.wx, p.wy), b: null };
  },
  move(p) {
    if (!drag) {
      if (HP.wallMode === 'wall') {
        const k = HP.nearestWallSeg(p.wx, p.wy, 0.75);
        if (k) {
          const s = HP.parseWallKey(k);
          const side = s.d === 'h' ? (p.wy < s.y * HP.CELL ? 'a' : 'b')
                                   : (p.wx < s.x * HP.CELL ? 'a' : 'b');
          HP.wallHover = { k, side };
        } else {
          HP.wallHover = null;
        }
        HP.markDirty();
      } else if (HP.wallHover) {
        HP.wallHover = null;
        HP.markDirty();
      }
      return;
    }
    if (drag.kind === 'paint') {
      const k = HP.nearestWallSeg(p.wx, p.wy, 0.75);
      if (!k) { HP.wallHover = null; HP.markDirty(); return; }
      const s = HP.parseWallKey(k), w = HP.cur().walls[k];
      const clickedSide = s.d === 'h' ? (p.wy < s.y * HP.CELL ? 'a' : 'b')
                                      : (p.wx < s.x * HP.CELL ? 'a' : 'b');
      if (!drag.lockKind && drag.lockRoomId === undefined) {
        const extSide0 = HP.wallExteriorSide ? HP.wallExteriorSide(k) : null;
        const { rA, rB } = HP.wallRegions ? HP.wallRegions(k) : { rA: null, rB: null };
        const reg0 = clickedSide === 'a' ? rA : rB;
        drag.lockRoomId = reg0 ? reg0.id : null;
        if (extSide0) drag.lockKind = (clickedSide === extSide0) ? 'exterior' : 'interior';
      }
      let side = clickedSide;
      if (drag.lockKind === 'exterior') {
        const extSide = HP.wallExteriorSide ? HP.wallExteriorSide(k) : null;
        if (!extSide) { HP.wallHover = null; HP.markDirty(); return; }
        side = extSide;
      } else if (drag.lockKind === 'interior') {
        const intSide = HP.wallInteriorSide ? HP.wallInteriorSide(k) : null;
        if (intSide) {
          side = intSide;
        } else {
          const { rA, rB } = HP.wallRegions(k);
          if (drag.lockRoomId != null && rA && rA.id === drag.lockRoomId) side = 'a';
          else if (drag.lockRoomId != null && rB && rB.id === drag.lockRoomId) side = 'b';
          else { HP.wallHover = null; HP.markDirty(); return; }
        }
      } else if (drag.lockRoomId != null && HP.wallRegions) {
        const { rA, rB } = HP.wallRegions(k);
        if (rA && rA.id === drag.lockRoomId) side = 'a';
        else if (rB && rB.id === drag.lockRoomId) side = 'b';
        else { HP.wallHover = null; HP.markDirty(); return; }
      }
      HP.wallHover = { k, side };
      const tag = k + ':' + side;
      if (drag.seen.has(tag)) { HP.markDirty(); return; }
      if (!drag.pushed) { HP.pushUndo(); drag.pushed = true; }
      drag.seen.add(tag);
      applyWallBrush(w, side);
      HP.invalidateRegions();
      return;
    }
    drag.b = HP.nearestVertex(p.wx, p.wy);
    HP.wallPreview = HP.segmentsBetween(drag.a, drag.b);
    const n = HP.wallPreview.length;
    if (n) {
      const fresh = HP.wallPreview.filter(k => !HP.cur().walls[k]).length;
      HP.status('Wall: ' + n + ' segments · ' + (n * 0.5).toFixed(1) + ' m of material' +
                (fresh < n ? ' (' + fresh + ' new)' : ''));
    }
    HP.markDirty();
  },
  up() {
    if (drag && drag.kind === 'paint') {
      if (drag.pushed) {
        HP.saveState();
        HP.status('Updated ' + drag.seen.size + ' wall face(s)' +
          (drag.lockKind === 'exterior' ? ' (outside only)' : drag.lockKind === 'interior' ? ' (inside only)' : ''));
      } else {
        HP.status('No wall there — tap or drag along a wall to edit that side');
      }
      drag = null;
      return;
    }
    if (drag && HP.wallPreview && HP.wallPreview.length) {
      HP.pushUndo();
      for (const k of HP.wallPreview) {
        if (!HP.cur().walls[k]) HP.cur().walls[k] = { f: null };
        if (HP.wallStyle) HP.cur().walls[k].style = HP.wallStyle;
        if (HP.wallColor) {
          HP.cur().walls[k].ca = HP.wallColor;
          HP.cur().walls[k].cb = HP.wallColor;
        }
      }
      HP.saveState();
      HP.status('Wall added — ' + HP.wallPreview.length + ' segments');
    }
    HP.wallPreview = null; HP.wallHover = null; drag = null;
    HP.invalidateRegions();
  },
  cancel() { HP.wallPreview = null; HP.wallHover = null; drag = null; }
};

/* ---------------- fence draw (edge-based, like walls — drag for any length) ---------------- */
const fenceTool = {
  down(p) { drag = { a: HP.nearestVertex(p.wx, p.wy), b: null }; },
  move(p) {
    if (!drag) return;
    drag.b = HP.nearestVertex(p.wx, p.wy);
    HP.fencePreview = HP.segmentsBetween(drag.a, drag.b);
    const n = HP.fencePreview.length;
    if (n) {
      const fresh = HP.fencePreview.filter(k => !HP.cur().fences[k]).length;
      HP.status('Fence: ' + n + ' segments · ' + (n * 0.5).toFixed(1) + ' m' +
                (fresh < n ? ' (' + fresh + ' new)' : ''));
    }
    HP.markDirty();
  },
  up() {
    if (drag && HP.fencePreview && HP.fencePreview.length) {
      HP.pushUndo();
      for (const k of HP.fencePreview)
        HP.cur().fences[k] = { t: HP.fenceType };          // re-typing is fine — redraw over old fence
      HP.saveState();
      HP.status('Fence added — ' + HP.fencePreview.length + ' segments');
    }
    HP.fencePreview = null; drag = null;
    HP.invalidateRegions();
  },
  cancel() { HP.fencePreview = null; drag = null; }
};

/* ---------------- door / window ---------------- */
function featureTool(kind) {
  return {
    down(p) {
      const k = HP.nearestWallSeg(p.wx, p.wy, 0.8);
      if (!k) { HP.status('No wall here — draw a wall first'); return; }
      HP.pushUndo();
      const w = HP.cur().walls[k];
      if (w.f === kind) {
        // Tapping existing door/window flips its swing direction between Inside and Outside
        const newSwing = (w.swing === 'out') ? 'in' : 'out';
        if (HP.setFeatureSwing) HP.setFeatureSwing(k, newSwing);
        else w.swing = newSwing;
        HP.selectedFeature = { k, kind, wall: w };
        HP.saveState();
        HP.status((kind === 'door' ? 'Door' : 'Window') + ' swing flipped: opens ' + (newSwing === 'out' ? 'Outside' : 'Inside'));
      } else {
        w.f = kind;
        const defSwing = (kind === 'door' ? HP.defaultDoorSwing : HP.defaultWindowSwing) || 'in';
        if (HP.setFeatureSwing) HP.setFeatureSwing(k, defSwing);
        else w.swing = defSwing;
        if (kind === 'door') {
          const defStyle = HP.defaultDoorStyle || 'panel';
          if (HP.setDoorStyle) HP.setDoorStyle(k, defStyle);
          else w.doorStyle = defStyle;
        }
        HP.selectedFeature = { k, kind, wall: w };
        HP.saveState(); HP.invalidateRegions();
        HP.status((kind === 'door' ? 'Door' : 'Window') + ' placed (opens ' + (defSwing === 'out' ? 'Outside' : 'Inside') + ') — click again to flip');
      }
      HP.refreshContext(); HP.markDirty();
    },
    move() {}, up() {}, cancel() {}
  };
}

/* ---------------- floor painter ---------------- */
const floorTool = {
  paintCell(x, y) {
    if (!HP.cellIn(x, y)) return;
    const k = HP.cellKey(x, y);
    if (HP.cur().floors[k] !== HP.floorMat) {
      HP.cur().floors[k] = HP.floorMat;
      drag.n++;
      if (HP.invalidateFloors) HP.invalidateFloors(); else HP.invalidateRegions();
    }
    drag.lx = x; drag.ly = y;
  },
  down(p) {
    if (HP.floorBrush) {                             // path mode: paint cells as you drag
      drag = { n: 0, lx: null, ly: null };
      HP.pushUndo();
      floorTool.paintCell(p.cx, p.cy);
      return;
    }
    const r = HP.regionAt(p.cx, p.cy);
    if (!r) { HP.status('That area is outside — switch to Path brush or enclose a room first'); return; }
    HP.pushUndo();
    for (const [x, y] of r.cells) {
      const k = HP.cellKey(x, y);
      HP.cur().floors[k] = HP.floorMat;
      if (HP.floorName) HP.cur().roomNames[k] = HP.floorName;
    }
    HP.saveState();
    if (HP.invalidateFloors) HP.invalidateFloors(); else HP.invalidateRegions();
    if (HP.in3D && HP.world3d && HP.world3d.updateFloors) {
      HP.world3d.updateFloors();
    }
    HP.status('Room painted: ' + (HP.floorName || 'Room') + ' — ' + r.m2.toFixed(1) + ' m²');
  },
  move(p) {
    if (!drag) return;
    const { lx, ly } = drag;
    if (lx === null) { floorTool.paintCell(p.cx, p.cy); return; }
    const dx = p.cx - lx, dy = p.cy - ly, steps = Math.max(Math.abs(dx), Math.abs(dy));
    if (!steps) return;
    for (let i = 1; i <= steps; i++)                 // fill gaps on fast drags
      floorTool.paintCell(lx + Math.round(dx * i / steps), ly + Math.round(dy * i / steps));
  },
  up() {
    if (drag) {
      HP.saveState();
      HP.status('Path painted — ' + drag.n + ' cells · ' + (drag.n * 0.25).toFixed(1) + ' m²');
      if (HP.in3D && HP.world3d && HP.world3d.updateFloors) {
        HP.world3d.updateFloors();
      }
    }
    drag = null;
  },
  cancel() { drag = null; }
};

/* ---------------- eraser ---------------- */
const eraseTool = {
  down(p) { drag = { pushed: false }; eraseTool.move(p); },
  move(p) {
    if (!drag) return;
    const it = HP.itemAt(p.cx, p.cy, p.wx, p.wy);
    const k = HP.nearestWallSeg(p.wx, p.wy, 0.55);
    const fk = HP.nearestWallSeg(p.wx, p.wy, 0.65, HP.cur().fences);
    // floor paint on a non-room cell = outdoor path — erasable
    const ck = HP.cellKey(p.cx, p.cy);
    const pathK = (HP.cur().floors[ck] && !HP.regionAt(p.cx, p.cy)) ? ck : null;
    if (!it && !k && !fk && !pathK) return;
    if (!drag.pushed) { HP.pushUndo(); drag.pushed = true; }
    if (it) {
      const members = HP.groupOf(it);               // connected pieces erase as one
      const removedIds = new Set(members.map(m => m.id).filter(id => id !== undefined));
      HP.cur().furniture = HP.cur().furniture.filter(f => !members.includes(f));
      if (HP.pruneSwitchLinks) HP.pruneSwitchLinks(removedIds, null, members);
      if (members.includes(HP.selected)) { HP.selected = null; HP.linkPick = null; }
    }
    if (k && !HP.editingInterior) {
      delete HP.cur().walls[k];
      if (HP.selectedFeature && HP.selectedFeature.k === k) HP.selectedFeature = null;
    }
    if (fk && HP.cur().fences) delete HP.cur().fences[fk];
    if (pathK) {
      delete HP.cur().floors[pathK];
      if (HP.invalidateFloors) HP.invalidateFloors();
      if (HP.in3D && HP.world3d && HP.world3d.updateFloors) HP.world3d.updateFloors();
    }
    HP.saveState(); HP.invalidateRegions(); HP.markDirty(); HP.refreshContext();
  },
  up() { drag = null; },
  cancel() { drag = null; }
};

/* ---------------- measure ---------------- */
const measureTool = {
  down(p) { drag = { ax: p.wx, ay: p.wy, bx: p.wx, by: p.wy }; HP.measureLine = drag; HP.markDirty(); },
  move(p) {
    if (!drag) return;
    drag.bx = p.wx; drag.by = p.wy;
    const m = Math.hypot(drag.bx - drag.ax, drag.by - drag.ay) / HP.CELL * 0.5;
    HP.status('Measure: ' + m.toFixed(2) + ' m');
    HP.markDirty();
  },
  up() { drag = null; },
  cancel() { drag = null; HP.measureLine = null; }
};

/* ---------------- room label (tap → rename via inspector) ---------------- */
const labelTool = {
  down(p) {
    const r = HP.regionAt(p.cx, p.cy);
    if (!r) { HP.status('No room here'); return; }
    HP.selected = null;
    HP.selectedRoom = { cx: p.cx, cy: p.cy };
    HP.refreshContext(); HP.markDirty();
    setTimeout(() => {
      const i = document.getElementById('room-name-i');
      if (i) { i.focus(); i.select(); }
    }, 60);
  },
  move() {}, up() {}, cancel() {}
};

HP.tools = { select: selectTool, wall: wallTool, door: featureTool('door'),
             window: featureTool('window'), fence: fenceTool, floor: floorTool,
             erase: eraseTool, furniture: selectTool, label: labelTool, measure: measureTool };

/* rotating selected/pending furniture */
HP.rotateActive = function () {
  if (HP.pending) { HP.pending.rot = (HP.pending.rot + 1) % 4; HP.markDirty(); return; }
  if (!HP.selected) return;
  const membersAll = HP.selSet();
  if (membersAll.length > 1) {                       // rotate the whole selection
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const m of membersAll) {
      const f = HP.footprint(m);
      x0 = Math.min(x0, f.x); y0 = Math.min(y0, f.y);
      x1 = Math.max(x1, f.x + f.w); y1 = Math.max(y1, f.y + f.h);
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, snap = HP.snap();
    const backup = membersAll.map(m => ({ m, x: m.x, y: m.y, rot: m.rot, hang: m.hang }));
    for (const m of membersAll) {
      const f = HP.footprint(m);
      const mx = f.x + f.w / 2, my = f.y + f.h / 2;
      m.rot = (m.rot + 1) % 4;
      const step = HP.itemDef(m.type).hangs ? 1 : 0.5;
      m.x = Math.round((cx - (my - cy) - f.h / 2) / step) * step;
      m.y = Math.round((cy + (mx - cx) - f.w / 2) / step) * step;
    }
    let bx = 0, by = 0;
    for (const m of membersAll) {
      const f = HP.footprint(m);
      if (f.x < 0) bx = Math.max(bx, -f.x);
      if (f.y < 0) by = Math.max(by, -f.y);
      if (f.x + f.w > HP.GRID_W) bx = Math.min(bx, HP.GRID_W - f.x - f.w);
      if (f.y + f.h > HP.GRID_H) by = Math.min(by, HP.GRID_H - f.y - f.h);
    }
    for (const m of membersAll) { m.x += bx; m.y += by; }
    let clash = false;
    for (let i = 0; i < membersAll.length && !clash; i++)
      for (let j = i + 1; j < membersAll.length; j++) {
        /* tabletop items legitimately overlap their surface            */
        if (HP.itemDef(membersAll[i].type).onTop || HP.itemDef(membersAll[j].type).onTop) continue;
        const A = HP.footprint(membersAll[i]), B = HP.footprint(membersAll[j]);
        if (A.x < B.x + B.w && B.x < A.x + A.w && A.y < B.y + B.h && B.y < A.y + A.h) { clash = true; break; }
      }
    const ok = !clash && membersAll.every(m =>
      HP.canPlace(m.type, m.x, m.y, m.rot, membersAll, m.w ? { w: m.w, h: m.h } : null));
    if (!ok) {
      for (const b of backup) { b.m.x = b.x; b.m.y = b.y; b.m.rot = b.rot; b.m.hang = b.hang; }
      HP.status('No room to rotate the selection');
    } else {
      for (const m of membersAll) {
        if (HP.itemDef(m.type).hangs) m.hang = HP.hangSide(m.type, m.x, m.y, m.rot, m.w ? { w: m.w, h: m.h } : null);
      }
      HP.pushUndoSnap(snap);
    }
    HP.saveState(); HP.markDirty(); if (HP.refreshContext) HP.refreshContext(); HP.refreshContext();
    return;
  }
  const it = HP.selected, oldRot = it.rot, ox = it.x, oy = it.y, snap = HP.snap();
  it.rot = (it.rot + 1) % 4;
  // keep inside grid: nudge position if rotated footprint overflows
  const f = HP.footprint(it);
  if (f.x + f.w > HP.GRID_W) it.x = HP.GRID_W - f.w;
  if (f.y + f.h > HP.GRID_H) it.y = HP.GRID_H - f.h;
  if (!HP.canPlace(it.type, it.x, it.y, it.rot, it)) {
    it.rot = oldRot; it.x = ox; it.y = oy;
    HP.status('No room to rotate here');
  } else {
    HP.pushUndoSnap(snap);
    if (HP.itemDef(it.type).hangs) it.hang = HP.hangSide(it.type, it.x, it.y, it.rot);
    if (/^garagedoor/i.test(it.type)) HP.invalidateRegions();
  }
  HP.saveState(); HP.markDirty(); if (HP.refreshContext) HP.refreshContext(); HP.refreshContext();
};

HP.duplicateSelected = function () {
  const it = HP.selected; if (!it) return;
  const members = HP.selSet();
  const sz = m => (m.w ? { w: m.w, h: m.h } : null);
  const fits = (dx, dy) => {                     // trial-move so tabletop items
    for (const m of members) { m.x += dx; m.y += dy; }   // find their host at the new spot
    const ok = members.every(m =>
      HP.canPlace(m.type, m.x, m.y, m.rot, members, sz(m)));
    for (const m of members) { m.x -= dx; m.y -= dy; }
    return ok;
  };
  let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;   // group bbox for offsets
  for (const m of members) {
    const f = HP.footprint(m);
    bx0 = Math.min(bx0, f.x); by0 = Math.min(by0, f.y);
    bx1 = Math.max(bx1, f.x + f.w); by1 = Math.max(by1, f.y + f.h);
  }
  let dx = bx1 - bx0, dy = 0;                        // try right, then below
  if (!fits(dx, 0)) { dx = 0; dy = by1 - by0; }
  if (!fits(dx, dy)) { HP.status('No space to duplicate'); return; }
  HP.pushUndo();
  const gid = (it.g || members.length > 1) ? HP.maxGroup() + 1 : 0;
  let anchor = null;
  for (const m of members) {
    const copy = { id: HP.nextId++, type: m.type, x: m.x + dx, y: m.y + dy, rot: m.rot, v: m.v, oid: HP.oid };
    if (m.w) { copy.w = m.w; copy.h = m.h; }
    if (HP.copyItemProps) HP.copyItemProps(m, copy);
    if (HP.itemDef(m.type).hangs) copy.hang = HP.hangSide(copy.type, copy.x, copy.y, copy.rot);
    if (gid) copy.g = gid;
    if (HP.initLightState) HP.initLightState(copy);
    HP.cur().furniture.push(copy);
    if (m === it) anchor = copy;
  }
  HP.selected = anchor; HP.saveState(); HP.markDirty(); HP.refreshContext();
};

/* grow/shrink the selected item by whole cells (visual footprint axes) */
HP.resizeItem = function (it, dw, dh) {
  const def = HP.itemDef(it.type);
  const snap = HP.snap(), ox = it.x, oy = it.y, ow = it.w, oh = it.h;
  const f = HP.footprint(it);
  const isTH = it.type === 'treehouse';
  const minS = isTH ? 3 : 1;
  const maxS = isTH ? 12 : 10;
  const nw = Math.max(minS, Math.min(maxS, f.w + dw));
  const nh = Math.max(minS, Math.min(maxS, f.h + dh));
  if (nw === f.w && nh === f.h) return;
  it.w = (it.rot % 2 === 0) ? nw : nh;               // stored unrotated
  it.h = (it.rot % 2 === 0) ? nh : nw;
  const f2 = HP.footprint(it);                       // keep inside grid
  if (f2.x + f2.w > HP.GRID_W) it.x = HP.GRID_W - f2.w;
  if (f2.y + f2.h > HP.GRID_H) it.y = HP.GRID_H - f2.h;
  if (it.x < 0) it.x = 0;
  if (it.y < 0) it.y = 0;
  if (!HP.canPlace(it.type, it.x, it.y, it.rot, it, { w: it.w, h: it.h })) {
    it.w = ow; it.h = oh; it.x = ox; it.y = oy;
    HP.status('No room to resize');
    return;
  }
  if (it.w === def.w && it.h === def.h) { delete it.w; delete it.h; }  // back to default
  if (isTH && it.interior) {
    const bw = it.w || def.w, bh = it.h || def.h;
    const prevItems = (it.interior.furniture || []).filter(s => s.x >= 1 && s.y >= 1 && s.x < 1 + bw && s.y < 1 + bh);
    const prevCustom = it.interior.customized;
    it.interior = HP.createDefaultInterior(it);
    if (prevCustom && prevItems.length) {
      it.interior.furniture = prevItems;
    }
  }
  HP.pushUndoSnap(snap);
  HP.saveState(); HP.markDirty(); if (HP.refreshContext) HP.refreshContext(); HP.refreshContext();
};

HP.deleteSelected = function () {
  const it = HP.selected; if (!it) return;
  HP.pushUndo();
  const members = HP.selSet();                      // marquee set or connected piece
  const removedIds = new Set(members.map(m => m.id).filter(id => id !== undefined));
  HP.cur().furniture = HP.cur().furniture.filter(f => !members.includes(f));
  if (HP.pruneSwitchLinks) HP.pruneSwitchLinks(removedIds, null, members);
  HP.selected = null; HP.selectedSet = []; HP.linkPick = null;
  if (members.some(m => /^garagedoor/i.test(m.type))) HP.invalidateRegions();
  HP.saveState(); HP.markDirty(); if (HP.refreshContext) HP.refreshContext(); HP.refreshContext();
};

HP.cycleVariant = function () {
  const target = HP.pending || HP.selected; if (!target) return;
  const clearCab = m => { delete m.boxCol; delete m.doorCol; delete m.boxFinish; delete m.doorFinish; };
  if (HP.pending) { clearCab(HP.pending); HP.pending.v = (HP.pending.v + 1) % HP.pending.def.colors.length; HP.markDirty(); return; }
  HP.pushUndo();
  for (const m of HP.groupOf(HP.selected)) {       // recolour the whole connected piece
    const def = HP.itemDef(m.type);
    clearCab(m);
    m.v = ((m.v || 0) + 1) % def.colors.length;
  }
  HP.saveState(); HP.markDirty(); if (HP.refreshContext) HP.refreshContext();
};

HP.cancelPending = function () {
  if (HP.pending) {
    HP.pending = null; HP.ghost = null; HP._dragGuides = null; HP._dragClearances = null; HP._touchCrosshair = null;
    HP.markDirty(); HP.refreshContext();
    HP.status('Placement cancelled');
  }
};

/* ---------------- keyboard & touch CAD helpers ---------------- */
HP.nudgeSelected = function (dx, dy) {
  if (!HP.selected) return false;
  const members = HP.selSet();
  const sz = m => (m.w ? { w: m.w, h: m.h } : null);
  const stepFix = m => HP.itemDef(m.type).hangs;
  // Wall-hung items only nudge cleanly by whole cells; skip sub-cell nudge if a hangs item cannot snap
  const orig = members.map(m => ({ m, x: m.x, y: m.y, hang: m.hang }));
  for (const m of members) {
    if (stepFix(m)) {
      m.x = Math.round(m.x + dx);
      m.y = Math.round(m.y + dy);
    } else {
      m.x += dx;
      m.y += dy;
    }
  }
  const ok = members.every(m => HP.canPlace(m.type, m.x, m.y, m.rot, members, sz(m)));
  if (!ok) {
    for (const o of orig) { o.m.x = o.x; o.m.y = o.y; o.m.hang = o.hang; }
    HP.status('Blocked — cannot move further that way');
    return false;
  }
  HP.pushUndoSnap(HP.snap());
  for (const m of members) if (stepFix(m)) m.hang = HP.hangSide(m.type, m.x, m.y, m.rot, sz(m));
  if (members.some(m => /^garagedoor/i.test(m.type))) HP.invalidateRegions();
  HP.saveState(); HP.markDirty(); if (HP.refreshContext) HP.refreshContext(); HP.refreshContext();
  return true;
};

HP._clipboard = null;
HP.copySelected = function () {
  if (!HP.selected) return false;
  const members = HP.selSet();
  let bx0 = 1e9, by0 = 1e9;
  for (const m of members) {
    const f = HP.footprint(m);
    bx0 = Math.min(bx0, f.x); by0 = Math.min(by0, f.y);
  }
  HP._clipboard = members.map(m => {
    const clip = {
      type: m.type, rot: m.rot || 0, v: m.v || 0, w: m.w, h: m.h,
      rx: m.x - bx0, ry: m.y - by0, g: m.g || 0
    };
    if (HP.copyItemProps) HP.copyItemProps(m, clip);
    return clip;
  });
  HP.status('Copied ' + members.length + (members.length === 1 ? ' item' : ' items') + ' — press Ctrl+V to paste');
  return true;
};

HP.pasteSelected = function () {
  if (!HP._clipboard || !HP._clipboard.length) {
    HP.status('Nothing copied yet');
    return false;
  }
  const items = HP._clipboard;
  const anchorX = Math.max(1, Math.min(HP.GRID_W - 4, Math.round(HP.camera.x / HP.CELL)));
  const anchorY = Math.max(1, Math.min(HP.GRID_H - 4, Math.round(HP.camera.y / HP.CELL)));
  const candidates = [[0, 0]];
  for (let r = 1; r <= 8; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) === r || Math.abs(dy) === r) candidates.push([dx, dy]);
      }
    }
  }
  const probe = items.map(it => ({
    id: -1, type: it.type, rot: it.rot, v: it.v, w: it.w, h: it.h, x: 0, y: 0
  }));
  let placedOffset = null;
  for (const [ox, oy] of candidates) {
    for (let i = 0; i < items.length; i++) {
      probe[i].x = anchorX + ox + items[i].rx;
      probe[i].y = anchorY + oy + items[i].ry;
    }
    const ok = probe.every(p => HP.canPlace(p.type, p.x, p.y, p.rot, probe, p.w ? { w: p.w, h: p.h } : null));
    if (ok) { placedOffset = [anchorX + ox, anchorY + oy]; break; }
  }
  if (!placedOffset) { HP.status('No clear space near view to paste'); return false; }
  HP.pushUndo();
  const baseG = HP.maxGroup ? HP.maxGroup() : 0;
  const gMap = new Map();
  const created = [];
  for (const src of items) {
    const copy = {
      id: HP.nextId++, type: src.type,
      x: placedOffset[0] + src.rx, y: placedOffset[1] + src.ry,
      rot: src.rot, v: src.v, oid: HP.oid
    };
    if (src.w) { copy.w = src.w; copy.h = src.h; }
    if (HP.copyItemProps) HP.copyItemProps(src, copy);
    if (HP.itemDef(copy.type).hangs) copy.hang = HP.hangSide(copy.type, copy.x, copy.y, copy.rot);
    if (src.g || items.length > 1) {
      const key = src.g || 0;
      if (!gMap.has(key)) gMap.set(key, baseG + gMap.size + 1);
      copy.g = gMap.get(key);
    }
    if (HP.initLightState) HP.initLightState(copy);
    HP.cur().furniture.push(copy);
    created.push(copy);
  }
  HP.selectedSet = created.length > 1 ? created : [];
  HP.selected = created[0] || null;
  HP.selectedRoom = null; HP.selectedWall = null; HP.selectedFeature = null;
  if (created.some(m => /^garagedoor/i.test(m.type))) HP.invalidateRegions();
  HP.saveState(); HP.markDirty(); if (HP.refreshContext) HP.refreshContext(); HP.refreshContext();
  HP.status('Pasted ' + created.length + (created.length === 1 ? ' item' : ' items'));
  return true;
};

HP.selectAllOnFloor = function () {
  const list = (HP.cur() && HP.cur().furniture) || [];
  if (!list.length) { HP.status('No furniture on this floor'); return false; }
  HP.selectedFeature = null; HP.selectedWall = null; HP.selectedRoom = null;
  HP.selectedSet = [...list];
  HP.selected = list[0];
  HP.refreshContext(); HP.markDirty();
  HP.status('Selected all ' + list.length + ' items on this floor');
  return true;
};

HP.alignSelected = function (mode) {
  const members = HP.selSet();
  if (members.length < 2) return false;
  let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
  for (const m of members) {
    const f = HP.footprint(m);
    bx0 = Math.min(bx0, f.x); by0 = Math.min(by0, f.y);
    bx1 = Math.max(bx1, f.x + f.w); by1 = Math.max(by1, f.y + f.h);
  }
  const orig = members.map(m => ({ m, x: m.x, y: m.y, hang: m.hang }));
  const bCx = (bx0 + bx1) / 2, bCy = (by0 + by1) / 2;
  const stepOf = m => (HP.itemDef(m.type).hangs ? 1 : (HP.snapStep || 0.5));
  const snapV = (v, st) => Math.round(v / st) * st;
  if (mode === 'distH' || mode === 'distV') {
    if (members.length < 3) return false;
    const isH = mode === 'distH';
    const sorted = [...members].sort((a, b) => {
      const fa = HP.footprint(a), fb = HP.footprint(b);
      return isH ? (fa.x - fb.x) : (fa.y - fb.y);
    });
    const first = HP.footprint(sorted[0]), last = HP.footprint(sorted[sorted.length - 1]);
    const span = isH ? ((last.x + last.w / 2) - (first.x + first.w / 2)) : ((last.y + last.h / 2) - (first.y + first.h / 2));
    for (let i = 1; i < sorted.length - 1; i++) {
      const m = sorted[i], f = HP.footprint(m), st = stepOf(m);
      const t = (isH ? (first.x + first.w / 2) : (first.y + first.h / 2)) + span * (i / (sorted.length - 1));
      if (isH) m.x = snapV(t - f.w / 2, st);
      else m.y = snapV(t - f.h / 2, st);
    }
  } else {
    for (const m of members) {
      const f = HP.footprint(m), st = stepOf(m);
      if (mode === 'left') m.x = snapV(bx0, st);
      else if (mode === 'cx') m.x = snapV(bCx - f.w / 2, st);
      else if (mode === 'right') m.x = snapV(bx1 - f.w, st);
      else if (mode === 'top') m.y = snapV(by0, st);
      else if (mode === 'cy') m.y = snapV(bCy - f.h / 2, st);
      else if (mode === 'bottom') m.y = snapV(by1 - f.h, st);
    }
  }
  const sz = m => (m.w ? { w: m.w, h: m.h } : null);
  const ok = members.every(m => HP.canPlace(m.type, m.x, m.y, m.rot, members, sz(m)));
  if (!ok) {
    for (const o of orig) { o.m.x = o.x; o.m.y = o.y; o.m.hang = o.hang; }
    HP.status('Could not align without overlap or walls');
    return false;
  }
  HP.pushUndoSnap(HP.snap());
  for (const m of members) if (HP.itemDef(m.type).hangs) m.hang = HP.hangSide(m.type, m.x, m.y, m.rot, sz(m));
  HP.saveState(); HP.markDirty(); if (HP.refreshContext) HP.refreshContext(); HP.refreshContext();
  HP.status('Aligned ' + members.length + ' items');
  return true;
};
})();
