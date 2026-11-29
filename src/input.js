/* input.js — unified mouse/touch (Pointer Events): tool routing, pan, pinch
   zoom, wheel zoom, furniture placement mode, keyboard shortcuts. */
(function () {
const pointers = new Map();          // id -> {x,y}
let pinch = null;
let pinchActive = false;
let placing = false;                 // pointer gesture inside placement mode
let midPan = null;
HP.spaceDown = false;

function evtPoint(e) {
  const w = HP.s2w(e.clientX, e.clientY);
  const c = HP.w2c(w);
  return { wx: w.x, wy: w.y, cx: c.x, cy: c.y,
           fx: HP.snapCoord(w.x / HP.CELL), fy: HP.snapCoord(w.y / HP.CELL),
           sx: e.clientX, sy: e.clientY, e };
}

function updateGhost(p) {
  if (!HP.pending) return;
  const def = HP.pending.def;
  const pw = HP.pending.w || def.w, ph = HP.pending.h || def.h;
  const w = (HP.pending.rot % 2 === 0) ? pw : ph;
  const h = (HP.pending.rot % 2 === 0) ? ph : pw;
  const px = def.hangs ? p.cx : p.fx, py = def.hangs ? p.cy : p.fy;
  const x = px - Math.floor(w / 2), y = py - Math.floor(h / 2);
  const sizeOverride = (HP.pending.w || HP.pending.h) ? { w: pw, h: ph } : undefined;
  HP.ghost = { x, y, valid: HP.canPlace(def.id, x, y, HP.pending.rot, null, sizeOverride) };
  HP.markDirty();
}

HP.initInput = function () {
  const cv = HP.canvas;

  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('pointerdown', onDown);
  cv.addEventListener('pointermove', onMove);
  cv.addEventListener('pointerup', onUp);
  cv.addEventListener('pointercancel', onUp);
  cv.addEventListener('wheel', onWheel, { passive: false });
  cv.addEventListener('pointerleave', () => { HP.ghost = null; HP.markDirty(); });
  document.addEventListener('keydown', onKey);
  document.addEventListener('keyup', e => {
    if (e.code === 'Space') {
      HP.spaceDown = false;
      if (!midPan) cv.style.cursor = '';
    }
  });
  window.addEventListener('blur', () => { HP.spaceDown = false; midPan = null; cv.style.cursor = ''; });

  function onDown(e) {
    if (HP.playing) return;                       // walk.js owns input in play mode
    cv.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {                       // begin pinch
      midPan = null;
      pinchActive = true;
      const [a, b] = [...pointers.values()];
      pinch = {
        d0: Math.hypot(a.x - b.x, a.y - b.y),
        zoom0: HP.camera.zoom,
        mid0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        cam0: { ...HP.camera }
      };
      HP.tools[HP.tool].cancel(); placing = false;
      return;
    }
    if (e.button === 1 || (e.button === 0 && HP.spaceDown)) {
      e.preventDefault();
      midPan = { sx: e.clientX, sy: e.clientY, cam: { ...HP.camera } };
      cv.style.cursor = 'grabbing';
      return;
    }
    if (e.button === 2) {                            // right click: cancel
      if (HP.pending) HP.cancelPending();
      else if (HP.linkPick) { HP.linkPick = null; HP.refreshContext(); HP.markDirty(); HP.status('Finished picking'); }
      else { HP.selected = null; HP.selectedSet = []; HP.refreshContext(); HP.markDirty(); }
      return;
    }
    if (HP.pending) { placing = true; updateGhost(evtPoint(e)); return; }
    HP.tools[HP.tool].down(evtPoint(e));
  }

  function onMove(e) {
    if (HP.playing) return;
    const rec = pointers.get(e.pointerId);
    if (rec) { rec.x = e.clientX; rec.y = e.clientY; }
    if (midPan) {
      HP.camera.x = midPan.cam.x - (e.clientX - midPan.sx) / HP.camera.zoom;
      HP.camera.y = midPan.cam.y - (e.clientY - midPan.sy) / HP.camera.zoom;
      (HP.markCamDirty || HP.markDirty)();
      return;
    }
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const r = HP.canvas.getBoundingClientRect();
      // zoom around the pinch midpoint
      const z = Math.max(HP.MIN_ZOOM, Math.min(HP.MAX_ZOOM, pinch.zoom0 * d / pinch.d0));
      const wMid0 = HP.s2wWith(pinch.cam0, pinch.mid0.x, pinch.mid0.y);
      HP.camera.zoom = z;
      HP.camera.x = wMid0.x - (mid.x - r.left - r.width / 2) / z;
      HP.camera.y = wMid0.y - (mid.y - r.top - r.height / 2) / z;
      (HP.markCamDirty || HP.markDirty)();
      if (HP.updateZoomUI) HP.updateZoomUI();
      return;
    }
    if (pinchActive) return;
    const p = evtPoint(e);
    if (HP.pending) { updateGhost(p); HP.trackPointer(p); return; }
    HP.tools[HP.tool].move(p);
    HP.trackPointer(p);
  }

  function onUp(e) {
    if (HP.playing) return;
    pointers.delete(e.pointerId);
    try { cv.releasePointerCapture(e.pointerId); } catch (_) {}
    if (midPan) { midPan = null; cv.style.cursor = HP.spaceDown ? 'grab' : ''; return; }
    if (pinchActive) {
      if (pointers.size < 2) pinch = null;
      if (pointers.size === 0) pinchActive = false;
      return;
    }
    const p = evtPoint(e);
    if (HP.pending) {
      if (placing) {
        updateGhost(p);
        if (HP.ghost && HP.ghost.valid) {
          HP.pushUndo();
          const it = {
            id: HP.nextId++, type: HP.pending.def.id,
            x: HP.ghost.x, y: HP.ghost.y,
            rot: HP.pending.rot, v: HP.pending.v || 0, oid: HP.oid
          };
          if (HP.pending.w && HP.pending.w !== HP.pending.def.w) it.w = HP.pending.w;
          if (HP.pending.h && HP.pending.h !== HP.pending.def.h) it.h = HP.pending.h;
          if (HP.pending.def.hangs) it.hang = HP.hangSide(it.type, it.x, it.y, it.rot);
          HP.cur().furniture.push(it);
          HP.autoConnect(it);                        // modular pieces join what they touch
          HP.selected = it;
          if (/^garagedoor/i.test(it.type)) HP.invalidateRegions();
          HP.saveState(); HP.status('Placed ' + HP.pending.def.name + ' — tap again for more, or Esc/right-click to stop');
          HP.refreshContext();
        } else if (HP.ghost) {
          if (HP.pending && HP.pending.def.id === 'rangehood') {
            HP.status('Range Hood must be placed over a stove');
          } else {
            HP.status('Can\'t place here — blocked or out of bounds');
          }
        }
        placing = false;
      }
      return;
    }
    HP.tools[HP.tool].up(p);
  }

  function onWheel(e) {
    e.preventDefault();
    const p = HP.s2w(e.clientX, e.clientY);
    const z0 = HP.camera.zoom;
    const z = Math.max(HP.MIN_ZOOM, Math.min(HP.MAX_ZOOM, z0 * (e.deltaY < 0 ? 1.12 : 0.89)));
    HP.camera.zoom = z;
    // keep world point under cursor
    const r = HP.canvas.getBoundingClientRect();
    HP.camera.x = p.x - (e.clientX - r.left - r.width / 2) / z;
    HP.camera.y = p.y - (e.clientY - r.top - r.height / 2) / z;
    (HP.markCamDirty || HP.markDirty)();
    if (HP.updateZoomUI) HP.updateZoomUI();
  }

  function onKey(e) {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
    if (HP.in3D) {
      if (e.key === 'Escape' && HP.exit3D) HP.exit3D();
      return;
    }
    if (e.code === 'Space' && !HP.playing) {
      e.preventDefault();
      if (!HP.spaceDown) { HP.spaceDown = true; if (!midPan) cv.style.cursor = 'grab'; }
      return;
    }
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? HP.redo() : HP.undo(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); HP.redo(); return; }
    if (HP.playing) { if (k === 'escape') HP.togglePlay(); return; }
    switch (k) {
      case 'r': HP.rotateActive(); break;
      case 'h': HP.toggleSnap(); break;
      case 'delete': case 'backspace': HP.deleteSelected(); break;
      case 'escape': {
        const dlg = document.getElementById('dialog-overlay');
        const pre = document.getElementById('preset-overlay');
        const coop = document.getElementById('coop-panel');
        const insp = document.getElementById('inspector');
        if (dlg && !dlg.classList.contains('hidden')) { dlg.classList.add('hidden'); break; }
        if (pre && !pre.classList.contains('hidden')) { pre.classList.add('hidden'); break; }
        if (coop && !coop.classList.contains('hidden')) { if (HP.coop && HP.coop.hide) HP.coop.hide(); else coop.classList.add('hidden'); break; }
        if (insp && insp.dataset.sec === 'settings') { insp.dataset.sec = 'generic'; HP.refreshContext(); break; }
        if (HP.pending) HP.cancelPending();
        else if (HP.linkPick) { HP.linkPick = null; HP.refreshContext(); HP.markDirty(); HP.status('Finished picking'); }
        else if (HP.selected || (HP.selectedSet && HP.selectedSet.length) || HP.selectedRoom || HP.selectedFeature || HP.selectedWall || HP.measureLine) {
          HP.selected = null; HP.selectedRoom = null; HP.selectedSet = []; HP.selectedFeature = null; HP.selectedWall = null; HP.measureLine = null; HP.refreshContext(); HP.markDirty();
        } else if (HP.editingInterior) {
          HP.exitInterior();
        }
        break;
      }
      case 'v': HP.setTool('select'); break;
      case 'w': HP.setTool('wall'); break;
      case 'd': HP.setTool('door'); break;
      case 'n': HP.setTool('window'); break;
      case 'f': HP.setTool('floor'); break;
      case 'b': HP.setTool('fence'); break;
      case 'e': HP.setTool('furniture'); break;
      case 't': HP.setTool('label'); break;
      case 'm': HP.setTool('measure'); break;
      case 'g': HP.toggleGrid(); break;
    }
  }
};

/* s2w with an explicit camera (for pinch anchor math) */
HP.s2wWith = function (cam, sx, sy) {
  const r = HP.canvas.getBoundingClientRect();
  return {
    x: (sx - r.left - r.width / 2) / cam.zoom + cam.x,
    y: (sy - r.top - r.height / 2) / cam.zoom + cam.y
  };
};

/* status-bar pointer readout */
HP.trackPointer = function (p) {
  if (!p) return;
  const el = document.getElementById('st-cursor');
  if (el) el.textContent = 'Cursor: ' + (p.fx * 0.5).toFixed(2) + 'm, ' + (p.fy * 0.5).toFixed(2) + 'm';
};
})();
