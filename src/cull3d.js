/* cull3d.js — draw only what the player can actually see.
   1. Spatial tiles: static instances are bucketed into TILE×TILE-cell
      chunks, each with real instance bounds, so Three's frustum culling
      (main camera AND shadow camera) finally works for instanced meshes
      — r149 tests instanced meshes against the unit geometry at origin.
   2. Occlusion: 2D ray cast over the wall grid from the player. Rays
      stop at solid walls and closed doors, pass windows and open doors.
      Tiles no ray reached (rooms behind walls) are not drawn at all.
   3. Distance: small furniture beyond the quality tier's range is skipped. */
window.HP = window.HP || {};
(function () {
const V = HP.cull3d = {};
V.TILE = 8;                                   // cells per tile edge
const RAYS = 1024;
let nx = 1, nz = 1, tileVis = new Uint8Array(1), entries = [];
let vEdge = null, hEdge = null, gw = 0, gh = 0, doorEdges = [], levelWalls = [], ceilMasks = [], stairHoles = [], roofCeils = [];
let wallOccBytes = null, wallOccTex = null;
let lastCell = -1, lastDoorSig = '', lastCamFloor = -1, dirty = true;
let lastVx = 1e9, lastVz = 1e9, lastFx = 1e9, lastFz = 1e9, lastFy = 1e9, lastFov = 0, lastShNeed = false;
let lastRayFx = 0, lastRayFz = 0, lastUnderSolidCeil = false;
const box3 = new THREE.Box3(), tmpBox = new THREE.Box3();
const _frustum = THREE.Frustum ? new THREE.Frustum() : null;
const _projMat = new THREE.Matrix4(), _viewDir = new THREE.Vector3();

V.setCeilings = (m, sh, rc) => {
  ceilMasks = m || []; stairHoles = sh || []; roofCeils = rc || [];
  dirty = true;
  if (levelWalls && levelWalls.length && gw > 0 && gh > 0) syncWallOccTexture();
};
V.reset = function () {
  gw = HP.GRID_W; gh = HP.GRID_H;
  nx = Math.ceil(gw / V.TILE) + 1; nz = Math.ceil(gh / V.TILE) + 1;
  tileVis = new Uint8Array(nx * nz);
  entries = []; doorEdges = []; levelWalls = []; ceilMasks = []; stairHoles = []; roofCeils = []; dirty = true; lastCell = -1; lastCamFloor = -1;
  lastVx = 1e9; lastShNeed = false; lastRayFx = 0; lastRayFz = 0; lastUnderSolidCeil = false;
  if (wallOccTex) { wallOccTex.dispose(); wallOccTex = null; }
  wallOccBytes = null;
  if (HP.graphics3d && HP.graphics3d._resetWallOcc) HP.graphics3d._resetWallOcc();
};
const tilePx = () => V.TILE * HP.CELL;
const clampT = (t, n) => Math.max(0, Math.min(n - 1, t));
V.tileOf = (x, z) => clampT(Math.floor(z / tilePx()), nz) * nx + clampT(Math.floor(x / tilePx()), nx);
function cover(x0, z0, x1, z1) {
  const P = tilePx(), out = [];
  const a = clampT(Math.floor(x0 / P), nx), b = clampT(Math.floor((x1 - 0.01) / P), nx);
  const c = clampT(Math.floor(z0 / P), nz), d = clampT(Math.floor((z1 - 0.01) / P), nz);
  for (let tz = c; tz <= d; tz++) for (let tx = a; tx <= b; tx++) out.push(tz * nx + tx);
  return out;
}

/* register any object (door pivot, single mesh) for occlusion         */
V.add = function (obj, x0, z0, x1, z1, opts) {
  const entry = { obj, tiles: cover(x0, z0, x1, z1), x0, z0, x1, z1,
    cx: (x0 + x1) / 2, cz: (z0 + z1) / 2,
    far: opts && opts.far, detail: opts && opts.detail,
    lod: opts && opts.lod, lodCount: (opts && opts.lodCount) || 0, lodIdx: 0, baseVis: true,
    isWall: !!(opts && opts.isWall),
    noFrustum: !!(opts && (opts.isRoof || opts.isCeil || opts.noFrustum)),
    lvlIdx: opts && opts.lvlIdx, isRoof: opts && opts.isRoof, isCeil: opts && opts.isCeil, isFloor: opts && opts.isFloor };
  entries.push(entry);
  dirty = true;
  return entry;
};

/* remove all objects belonging to a group from culling entries */
V.removeGroup = function (group) {
  if (!group || !entries.length) return;
  const dead = new Set();
  group.traverse(o => dead.add(o));
  entries = entries.filter(e => !dead.has(e.obj));
  dirty = true;
};

/* split boxes at tile lines so a long wall run is not culled as a whole
   just because its centre sits in a hidden tile                       */
V.splitBoxes = function (boxes) {
  const P = tilePx(), out = [];
  for (const b of boxes) {
    const xs = [b.x0], zs = [b.z0];
    for (let x = (Math.floor(b.x0 / P) + 1) * P; x < b.x1 - 0.5; x += P) if (x > b.x0 + 0.5) xs.push(x);
    for (let z = (Math.floor(b.z0 / P) + 1) * P; z < b.z1 - 0.5; z += P) if (z > b.z0 + 0.5) zs.push(z);
    xs.push(b.x1); zs.push(b.z1);
    for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < zs.length; j++)
      out.push({ ...b, x0: xs[i], x1: xs[i + 1], z0: zs[j], z1: zs[j + 1] });
  }
  return out;
};

/* parts: [{ m: Matrix4, c?: colour, x0, z0, x1, z1 }] — bucketed per tile.
   Returns where[k] = { mesh, i } so movers can rewrite their instance.  */
V.instanced = function (group, geometry, material, parts, opts) {
  if (!entries || nx * nz !== tileVis.length || gw !== HP.GRID_W) V.reset();
  opts = opts || {};
  const buckets = new Map(), where = new Array(parts.length);
  const mp = opts.macro ? opts.macro * tilePx() : 0;
  parts.forEach((p, k) => {
    const mx = (p.x0 + p.x1) * 0.5, mz = (p.z0 + p.z1) * 0.5;
    const t = mp ? Math.floor(mx / mp) * 4096 + Math.floor(mz / mp) : V.tileOf(mx, mz);
    if (!buckets.has(t)) buckets.set(t, []);
    buckets.get(t).push(k);
  });
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const col = new THREE.Color();
  for (const ks of buckets.values()) {
    const geo = geometry.clone();           // own bounds per chunk (tiny attrs)
    const mesh = new THREE.InstancedMesh(geo, material, ks.length);
    box3.makeEmpty();
    const tiles = new Set();
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    ks.forEach((k, i) => {
      const p = parts[k];
      mesh.setMatrixAt(i, p.m);
      if (p.c !== undefined && p.c !== null) mesh.setColorAt(i, col.set(p.c));
      tmpBox.copy(geometry.boundingBox).applyMatrix4(p.m);
      box3.union(tmpBox);
      for (const t of cover(p.x0, p.z0, p.x1, p.z1)) tiles.add(t);
      x0 = Math.min(x0, p.x0); z0 = Math.min(z0, p.z0); x1 = Math.max(x1, p.x1); z1 = Math.max(z1, p.z1);
      where[k] = { mesh, i };
    });
    if (opts.lod) box3.expandByScalar(2.0);
    geo.boundingBox = box3.clone();
    geo.boundingSphere = box3.getBoundingSphere(new THREE.Sphere());
    let chunkLods = null;
    if (opts.lod && opts.lod.length > 1) {
      chunkLods = [geo];
      for (let li = 1; li < opts.lod.length; li++) {
        const lg = opts.lod[li].clone();
        lg.boundingBox = geo.boundingBox;
        lg.boundingSphere = geo.boundingSphere;
        chunkLods.push(lg);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = !!opts.cast; mesh.receiveShadow = !!opts.receive;
    mesh.frustumCulled = !(opts.noFrustum || opts.isRoof || opts.isCeil);
    if (opts.userData) Object.assign(mesh.userData, opts.userData);
    group.add(mesh);
    entries.push({ obj: mesh, tiles: [...tiles], x0, z0, x1, z1,
      cx: (x0 + x1) / 2, cz: (z0 + z1) / 2,
      far: opts.far, detail: opts.detail,
      lod: chunkLods, lodIdx: 0, baseVis: true, isWall: !!opts.isWall,
      noFrustum: !!(opts.isRoof || opts.isCeil || opts.noFrustum),
      lvlIdx: opts.lvlIdx, isRoof: opts.isRoof, isCeil: opts.isCeil, isFloor: opts.isFloor });
  }
  dirty = true;
  return where;
};

function buildWallEdges(walls, pivots) {
  const v = new Uint8Array((gw + 2) * (gh + 2));
  const h = new Uint8Array((gw + 2) * (gh + 2));
  for (const k in walls) {
    const w = walls[k];
    if (w.f === 'window' || w.style === 'glass' || w.doorStyle === 'glass' || w.doorStyle === 'slideglass' || w.doorStyle === 'archway') continue;          // glass/archway: see straight through
    const s = HP.parseWallKey(k);
    if (s.x < 0 || s.y < 0 || s.x > gw || s.y > gh) continue;
    (s.d === 'v' ? v : h)[s.y * (gw + 2) + s.x] = w.f === 'door' ? 2 : 1;
  }
  /* door families: transparency follows the leaf, recomputed on change */
  const dEdges = [];
  const seen = new Set();
  for (const d of pivots || []) {
    if (d.doorStyle === 'glass' || d.doorStyle === 'slideglass' || d.doorStyle === 'archway') {
      const s = HP.parseWallKey(d.a.k), n = d.a.dbl ? 2 : 1;
      const arr = s.d === 'v' ? v : h;
      for (let i = 0; i < n; i++) {
        const x = s.d === 'h' ? s.x + i : s.x, y = s.d === 'h' ? s.y : s.y + i;
        arr[y * (gw + 2) + x] = 0;
      }
      continue;
    }
    if (d.gate || d.window || seen.has(d.a)) continue;
    seen.add(d.a);
    const s = HP.parseWallKey(d.a.k), n = d.a.dbl ? 2 : 1, idx = [];
    for (let i = 0; i < n; i++) {
      const x = s.d === 'h' ? s.x + i : s.x, y = s.d === 'h' ? s.y : s.y + i;
      idx.push(y * (gw + 2) + x);
    }
    dEdges.push({ arr: s.d === 'v' ? v : h, isV: s.d === 'v', idx,
      fam: pivots.filter(o => o.a === d.a) });
  }
  return { vEdge: v, hEdge: h, doorEdges: dEdges };
}

function syncWallOccTexture() {
  const texW = gw + 2, texStepZ = gh + 2;
  const lvlCount = Math.max(1, levelWalls.length);
  const texH = texStepZ * lvlCount;
  const needed = texW * texH * 4;
  if (!wallOccBytes || wallOccBytes.length !== needed) {
    wallOccBytes = new Uint8Array(needed);
    if (wallOccTex) { wallOccTex.dispose(); wallOccTex = null; }
  }
  for (let lIdx = 0; lIdx < lvlCount; lIdx++) {
    const lw = levelWalls[lIdx] || {};
    const v = lw.vEdge, h = lw.hEdge;
    const base = lIdx * texStepZ * texW;
    for (let i = 0; i < texW * texStepZ; i++) {
      const o = (base + i) * 4;
      wallOccBytes[o] = v && v[i] ? 255 : 0;
      wallOccBytes[o + 1] = h && h[i] ? 255 : 0;
      wallOccBytes[o + 2] = 0;
      wallOccBytes[o + 3] = 255;
    }
    for (let z = 0; z < gh; z++) {
      for (let x = 0; x < gw; x++) {
        let covered = 0;
        for (let up = lIdx; up < lvlCount; up++) {
          const rc = (roofCeils && roofCeils[up]) || (ceilMasks && ceilMasks[up]);
          if (rc && rc[z * gw + x]) { covered = 255; break; }
        }
        wallOccBytes[(base + z * texW + x) * 4 + 2] = covered;
      }
    }
  }
  if (!wallOccTex && typeof THREE !== 'undefined' && THREE.DataTexture) {
    wallOccTex = new THREE.DataTexture(wallOccBytes, texW, texH, THREE.RGBAFormat);
    wallOccTex.magFilter = THREE.NearestFilter;
    wallOccTex.minFilter = THREE.NearestFilter;
    wallOccTex.needsUpdate = true;
  } else if (wallOccTex) {
    wallOccTex.needsUpdate = true;
  }
  const G = HP.graphics3d;
  if (G && G._occUniforms && wallOccTex) {
    G._occUniforms.uWallOccTex.value = wallOccTex;
    G._occUniforms.uWallInfo.value.set(HP.CELL || 28, texW, texH, texStepZ);
  }
}

/* opaque wall edges: supports single-level dictionary or multi-level array */
V.setWalls = function (wallsOrLevels, pivots) {
  const WALL_H = (HP.geom3d && HP.geom3d.WALL_H) || 74;
  if (Array.isArray(wallsOrLevels)) {
    levelWalls = wallsOrLevels.map((lvl, lIdx) => {
      const bY = lIdx * WALL_H;
      const lvlPivots = (pivots || []).filter(p => p && (p.ly0 === undefined || Math.abs(p.ly0 - bY) < WALL_H * 0.5));
      return buildWallEdges((lvl && lvl.walls) || lvl || {}, lvlPivots);
    });
  } else {
    levelWalls = [buildWallEdges(wallsOrLevels || {}, pivots)];
  }
  const cur = levelWalls[0] || { vEdge: new Uint8Array((gw + 2) * (gh + 2)), hEdge: new Uint8Array((gw + 2) * (gh + 2)), doorEdges: [] };
  vEdge = cur.vEdge; hEdge = cur.hEdge; doorEdges = cur.doorEdges;
  syncWallOccTexture();
  dirty = true;
};

function doorSig() {
  let s = '';
  const list = levelWalls && levelWalls.length ? levelWalls : [{ doorEdges }];
  const texW = gw + 2, texStepZ = gh + 2;
  let texChanged = false;
  for (let lIdx = 0; lIdx < list.length; lIdx++) {
    const lvl = list[lIdx];
    const base = lIdx * texStepZ * texW;
    for (const e of lvl.doorEdges) {
      const open = e.fam.some(o => o.open > 0.02);
      s += open ? '1' : '0';
      const val = open ? 0 : 2;
      const byteVal = open ? 0 : 255;
      const ch = e.isV ? 0 : 1;
      for (const i of e.idx) {
        if (e.arr[i] !== val) {
          e.arr[i] = val;
          if (wallOccBytes && (base + i) * 4 + ch < wallOccBytes.length) {
            wallOccBytes[(base + i) * 4 + ch] = byteVal;
            texChanged = true;
          }
        }
      }
    }
  }
  if (texChanged && wallOccTex) wallOccTex.needsUpdate = true;
  return s;
}

const cellVis = { a: new Uint8Array(1) };
function castRays(px, pz, viewFx, viewFz, halfCone) {
  const C = HP.CELL, W = gw + 2;
  if (cellVis.a.length !== gw * gh) cellVis.a = new Uint8Array(gw * gh);
  const cv = cellVis.a; cv.fill(0);
  const fullRays = (HP.graphics3d && HP.graphics3d.touch) ? 512 : RAYS;
  const useCone = halfCone !== undefined && halfCone < Math.PI - 0.05 && (viewFx || viewFz);
  const a0 = useCone ? (Math.atan2(viewFz, viewFx) - halfCone) : 0;
  const aSpan = useCone ? (halfCone * 2) : (Math.PI * 2);
  const rays = useCone ? Math.max(160, Math.round(fullRays * (aSpan / (Math.PI * 2)) * 1.35)) : fullRays;
  const sx = px / C, sz = pz / C, maxSteps = gw + gh;
  const mark = (x, z) => { if (x >= 0 && z >= 0 && x < gw && z < gh) cv[z * gw + x] = 1; };
  const pcx = Math.floor(sx), pcz = Math.floor(sz);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) mark(pcx + dx, pcz + dz);
  for (let r = 0; r < rays; r++) {
    const a = a0 + (r / rays) * aSpan, dx = Math.cos(a), dz = Math.sin(a);
    let cx = pcx, cz = pcz;
    const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
    const tdx = Math.abs(1 / (dx || 1e-9)), tdz = Math.abs(1 / (dz || 1e-9));
    let tx = (dx > 0 ? cx + 1 - sx : sx - cx) * tdx;
    let tz = (dz > 0 ? cz + 1 - sz : sz - cz) * tdz;
    mark(cx, cz);
    for (let s = 0; s < maxSteps; s++) {
      if (tx < tz) {
        const ex = stepX > 0 ? cx + 1 : cx;
        if (ex >= 0 && ex <= gw && cz >= 0 && cz < gh && vEdge[cz * W + ex]) break;
        cx += stepX; tx += tdx;
      } else {
        const ez = stepZ > 0 ? cz + 1 : cz;
        if (ez >= 0 && ez <= gh && cx >= 0 && cx < gw && hEdge[ez * W + cx]) break;
        cz += stepZ; tz += tdz;
      }
      if (cx < -1 || cz < -1 || cx > gw || cz > gh) break;
      mark(cx, cz);
    }
  }
  /* 1-cell dilation → tiles: walls on a visible cell's edge always show */
  tileVis.fill(0);
  const P = V.TILE;
  for (let z = 0; z < gh; z++) for (let x = 0; x < gw; x++) {
    if (!cv[z * gw + x]) continue;
    for (let tz = Math.floor(Math.max(0, z - 1) / P); tz <= Math.floor((z + 1) / P); tz++)
      for (let tx = Math.floor(Math.max(0, x - 1) / P); tx <= Math.floor((x + 1) / P); tx++)
        if (tx < nx && tz < nz) tileVis[tz * nx + tx] = 1;
  }
  /* outside the lot, nothing occludes unless looking forward within cone */
  if (sx < 0 || sz < 0 || sx >= gw || sz >= gh) {
    if (!useCone) tileVis.fill(1);
    else {
      const midZ = Math.sin(a0 + halfCone), midX = Math.cos(a0 + halfCone), cosLim = Math.cos(halfCone);
      for (let tz = 0; tz < nz; tz++) for (let tx = 0; tx < nx; tx++) {
        const tcx = (tx + 0.5) * P * C - px, tcz = (tz + 0.5) * P * C - pz;
        const dist = Math.hypot(tcx, tcz);
        if (dist < P * C * 1.5 || (tcx * midX + tcz * midZ) / dist >= cosLim) tileVis[tz * nx + tx] = 1;
      }
    }
  }
}

V.stats = { tiles: 0, drawn: 0, total: 0, casts: 0 };
V.update = function (px, pz, force, camFloor) {
  if (!vEdge && !levelWalls.length) return;
  const C = HP.CELL;
  const WALL_H = (HP.geom3d && HP.geom3d.WALL_H) || 74;
  if (camFloor === undefined) {
    const camY = (HP.world3d && HP.world3d.camera) ? HP.world3d.camera.position.y :
                 ((HP.walk3d && HP.walk3d.player) ? HP.walk3d.player.feetY : 0);
    camFloor = Math.max(0, Math.floor(((camY || 0) + 0.1) / WALL_H));
  }
  if (camFloor !== lastCamFloor) {
    dirty = true;
    lastCamFloor = camFloor;
  }
  const curLevel = levelWalls[camFloor] || levelWalls[0];
  if (curLevel) {
    vEdge = curLevel.vEdge;
    hEdge = curLevel.hEdge;
    doorEdges = curLevel.doorEdges;
  }
  const cell = Math.floor(pz / C) * 4096 + Math.floor(px / C);
  const sig = doorSig();
  const G = HP.graphics3d, q = G && G.current;
  const detail = !q || q.detail, farScale = q ? (G && G.touch ? Math.min(q.far, 680) : q.far) : 1e9;
  const W3 = HP.world3d;
  const cam = W3 && W3.camera;
  const ren = W3 && W3.renderer;
  const hasFrustum = !!(cam && _frustum && cam.projectionMatrix && cam.matrixWorldInverse && cam.getWorldDirection);
  let rayFx = 0, rayFz = 0, rayCone = undefined;
  if (hasFrustum) {
    cam.getWorldDirection(_viewDir);
    const hl = Math.hypot(_viewDir.x, _viewDir.z);
    if (hl > 0.15) {
      rayFx = _viewDir.x / hl; rayFz = _viewDir.z / hl;
      const vHalf = (cam.fov || 65) * Math.PI / 360;
      const hHalf = Math.atan(Math.tan(vHalf) * (cam.aspect || 1.6));
      rayCone = Math.min(Math.PI, hHalf + 0.35);
    }
  }
  const rotDirty = !!(rayCone !== undefined && (!lastRayFx && !lastRayFz || rayFx * lastRayFx + rayFz * lastRayFz < 0.985));
  const occDirty = !!(force || dirty || cell !== lastCell || sig !== lastDoorSig || rotDirty);

  if (occDirty) {
    lastCell = cell; lastDoorSig = sig; dirty = false;
    lastRayFx = rayFx; lastRayFz = rayFz;
    castRays(px, pz, rayFx, rayFz, rayCone);
    V.stats.casts++;
    const cm = ceilMasks && ceilMasks[camFloor];
    const rc = roofCeils && roofCeils[camFloor];
    let underSolidCeil = false, seesOpeningAbove = false, seesStairHoleAbove = false;
    if (cm) {
      const cx0 = Math.floor(px / C), cz0 = Math.floor(pz / C);
      if (cx0 >= 1 && cz0 >= 1 && cx0 + 1 < gw && cz0 + 1 < gh) {
        underSolidCeil = true;
        for (let dz = -1; dz <= 1 && underSolidCeil; dz++)
          for (let dx = -1; dx <= 1; dx++)
            if (!cm[(cz0 + dz) * gw + (cx0 + dx)]) { underSolidCeil = false; break; }
      }
      const cv = cellVis.a;
      if (underSolidCeil && cv && cv.length === gw * gh) {
        const shUp = stairHoles && stairHoles[camFloor + 1];
        if (shUp && shUp.length) {
          for (let i = 0; i < shUp.length; i++) {
            if (cv[shUp[i]]) { seesStairHoleAbove = true; break; }
          }
        }
        for (let i = 0; i < cv.length; i++) {
          if (cv[i] && !cm[i]) {
            if (rc && rc[i]) { seesStairHoleAbove = true; break; }
            seesOpeningAbove = true;
          }
        }
      }
    }
    lastUnderSolidCeil = underSolidCeil && !seesStairHoleAbove && !seesOpeningAbove;
    const cmBelow = camFloor > 0 && ceilMasks ? ceilMasks[camFloor - 1] : null;
    let overSolidFloor = false, seesOpeningBelow = false, seesStairHole = false;
    if (cmBelow) {
      const cx0 = Math.floor(px / C), cz0 = Math.floor(pz / C);
      if (cx0 >= 1 && cz0 >= 1 && cx0 + 1 < gw && cz0 + 1 < gh) {
        overSolidFloor = true;
        for (let dz = -1; dz <= 1 && overSolidFloor; dz++)
          for (let dx = -1; dx <= 1; dx++)
            if (!cmBelow[(cz0 + dz) * gw + (cx0 + dx)]) { overSolidFloor = false; break; }
      }
      const cv = cellVis.a;
      if (overSolidFloor && cv && cv.length === gw * gh) {
        const sh = stairHoles && stairHoles[camFloor];
        if (sh && sh.length) {
          for (let i = 0; i < sh.length; i++) {
            if (cv[sh[i]]) { seesStairHole = true; break; }
          }
        }
        if (!seesStairHole) {
          for (let i = 0; i < cv.length; i++) {
            if (cv[i] && !cmBelow[i]) { seesOpeningBelow = true; break; }
          }
        }
      }
    }
    for (const e of entries) {
      if (e.isRoof || e.isCeil) { e.baseVis = true; continue; }
      if (e.isFloor && e.lvlIdx !== undefined && e.lvlIdx !== camFloor) { e.baseVis = false; continue; }
      if (e.lvlIdx !== undefined && e.lvlIdx !== camFloor) {
        if (e.lvlIdx > camFloor && underSolidCeil && !seesStairHoleAbove) {
          if (!seesOpeningAbove) { e.baseVis = false; continue; }
          if (e.tiles && e.tiles.length) {
            let tv = false;
            for (const t of e.tiles) if (tileVis[t]) { tv = true; break; }
            if (!tv) { e.baseVis = false; continue; }
          }
        }
        if (e.lvlIdx < camFloor && overSolidFloor && !seesStairHole) {
          if (!seesOpeningBelow) { e.baseVis = false; continue; }
          if (e.tiles && e.tiles.length) {
            let tv = false;
            for (const t of e.tiles) if (tileVis[t]) { tv = true; break; }
            if (!tv) { e.baseVis = false; continue; }
          }
        }
        let vis = !(e.detail && !detail);
        if (vis && e.far && Math.hypot(e.cx - px, e.cz - pz) > e.far * farScale) vis = false;
        e.baseVis = vis;
        continue;
      }
      let vis = false;
      for (const t of e.tiles) if (tileVis[t]) { vis = true; break; }
      if (vis && e.detail && (!detail || (farScale < 1400 && Math.hypot(e.cx - px, e.cz - pz) > farScale * 0.85))) vis = false;
      if (vis && e.far && Math.hypot(e.cx - px, e.cz - pz) > e.far * farScale) vis = false;
      e.baseVis = vis;
    }
    let tv = 0; for (const t of tileVis) tv += t;
    V.stats.tiles = tv;
  }

  const shNeed = !!(ren && ren.shadowMap && ren.shadowMap.enabled && ren.shadowMap.needsUpdate);
  const shRad = (G && G.touch)
    ? Math.min((HP.graphics3d && HP.graphics3d.tier === 'high') ? 300 : 240, (q && q.shadowRadius) || 400)
    : ((q && q.shadowRadius) || 400);
  const shRange = shRad + (G && G.touch ? 40 : 150);
  let camMoved = occDirty || shNeed !== lastShNeed;
  if (!camMoved && cam && cam.getWorldDirection) {
    if (Math.abs(px - lastVx) + Math.abs(pz - lastVz) > 8 ||
        Math.abs(_viewDir.x - lastFx) + Math.abs(_viewDir.y - lastFy) + Math.abs(_viewDir.z - lastFz) > 0.025 ||
        cam.fov !== lastFov) {
      camMoved = true;
    }
  }
  if (!camMoved) return;

  if (hasFrustum) {
    if (cam.updateMatrixWorld) cam.updateMatrixWorld();
    _projMat.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_projMat);
    lastVx = px; lastVz = pz; lastFx = _viewDir.x; lastFy = _viewDir.y; lastFz = _viewDir.z; lastFov = cam.fov;
  }
  lastShNeed = shNeed;

  let drawn = 0;
  for (const e of entries) {
    const shCast = !!(shNeed && e.obj.castShadow && !e.far && e.x0 !== undefined &&
      Math.abs(e.cx - px) < shRange + (e.x1 - e.x0) * 0.5 &&
      Math.abs(e.cz - pz) < shRange + (e.z1 - e.z0) * 0.5 &&
      (e.lvlIdx === undefined || e.lvlIdx <= camFloor || !lastUnderSolidCeil));
    if (!e.baseVis && !shCast) { e.obj.visible = false; continue; }
    let vis = true;
    if (hasFrustum && !e.noFrustum && e.x0 !== undefined) {
      const ey0 = (e.lvlIdx || 0) * WALL_H - 36;
      const pad = e.isWall ? 16 : 8;
      tmpBox.min.set(e.x0 - pad, ey0, e.z0 - pad);
      tmpBox.max.set(e.x1 + pad, ey0 + WALL_H + 80, e.z1 + pad);
      if (!_frustum.intersectsBox(tmpBox) && !shCast) {
        vis = false;
      }
    }
    e.obj.visible = vis;
    if (!vis) continue;
    drawn++;
    if (e.lod && e.lod.length > 1) {
      const dx = px < e.x0 ? e.x0 - px : (px > e.x1 ? px - e.x1 : 0);
      const dz = pz < e.z0 ? e.z0 - pz : (pz > e.z1 ? pz - e.z1 : 0);
      const dEdge = Math.hypot(dx, dz);
      const tight = !detail || (G && G.touch);
      const d1 = tight ? 115 : 215, d1Back = tight ? 95 : 190;
      const d2 = tight ? 245 : 460, d2Back = tight ? 215 : 420;
      let li = e.lodIdx || 0;
      if (li === 0 && dEdge > d1) li = dEdge > d2 ? 2 : 1;
      else if (li === 1) { if (dEdge < d1Back) li = 0; else if (dEdge > d2) li = 2; }
      else if (li === 2 && dEdge < d2Back) li = dEdge < d1Back ? 0 : 1;
      if (e.lod[li] && e.obj.geometry !== e.lod[li]) {
        e.obj.geometry = e.lod[li];
        e.lodIdx = li;
        if (G && G.touch && e.lodCount && e.obj.isInstancedMesh) {
          const frac = li === 0 ? 1 : (li === 1 ? 0.68 : 0.42);
          e.obj.count = Math.max(1, Math.round(e.lodCount * frac));
        }
      }
    }
  }
  V.stats.drawn = drawn; V.stats.total = entries.length;
};
V.invalidate = () => { dirty = true; };
V.visibleCell = function (cx, cz) {
  if (cx < 0 || cz < 0 || cx >= gw || cz >= gh) return true;
  return cellVis.a && cellVis.a.length === gw * gh ? !!cellVis.a[cz * gw + cx] : true;
};
V.hasLineOfSight = function (x0, z0, x1, z1, floor) {
  let v = vEdge, h = hEdge;
  if (floor !== undefined && levelWalls[floor]) {
    v = levelWalls[floor].vEdge;
    h = levelWalls[floor].hEdge;
  }
  if (!v || !h) return true;
  const C = HP.CELL;
  const sx = x0 / C, sz = z0 / C;
  const ex = x1 / C, ez = z1 / C;
  const dx = ex - sx, dz = ez - sz;
  if (Math.abs(dx) < 1e-6 && Math.abs(dz) < 1e-6) return true;

  let cx = Math.floor(sx), cz = Math.floor(sz);
  const stepX = dx > 0 ? 1 : (dx < 0 ? -1 : 0);
  const stepZ = dz > 0 ? 1 : (dz < 0 ? -1 : 0);
  const tdx = dx !== 0 ? Math.abs(1 / dx) : 1e9;
  const tdz = dz !== 0 ? Math.abs(1 / dz) : 1e9;
  let tx = dx > 0 ? (cx + 1 - sx) * tdx : (dx < 0 ? (sx - cx) * tdx : 1e9);
  let tz = dz > 0 ? (cz + 1 - sz) * tdz : (dz < 0 ? (sz - cz) * tdz : 1e9);

  const W = gw + 2;
  const maxSteps = Math.abs(Math.floor(ex) - cx) + Math.abs(Math.floor(ez) - cz) + 8;
  for (let s = 0; s < maxSteps; s++) {
    // Any remaining grid crossings lie at or past the target endpoint (t >= 1),
    // which prevents false occlusion when 2x2 fixtures sit on integer grid intersections.
    if (Math.min(tx, tz) >= 1 - 1e-6) return true;
    if (Math.abs(tx - tz) < 1e-6) {
      const edgeX = stepX > 0 ? cx + 1 : cx;
      const edgeZ = stepZ > 0 ? cz + 1 : cz;
      if (edgeX >= 0 && edgeX <= gw && cz >= 0 && cz < gh && v[cz * W + edgeX]) return false;
      if (edgeZ >= 0 && edgeZ <= gh && cx >= 0 && cx < gw && h[edgeZ * W + cx]) return false;
      const ncx = cx + stepX, ncz = cz + stepZ;
      if (edgeX >= 0 && edgeX <= gw && ncz >= 0 && ncz < gh &&
          edgeZ >= 0 && edgeZ <= gh && ncx >= 0 && ncx < gw &&
          v[ncz * W + edgeX] && h[edgeZ * W + ncx]) return false;
      cx = ncx; tx += tdx;
      cz = ncz; tz += tdz;
    } else if (tx < tz) {
      const edgeX = stepX > 0 ? cx + 1 : cx;
      if (edgeX >= 0 && edgeX <= gw && cz >= 0 && cz < gh && v[cz * W + edgeX]) return false;
      cx += stepX;
      tx += tdx;
    } else {
      const edgeZ = stepZ > 0 ? cz + 1 : cz;
      if (edgeZ >= 0 && edgeZ <= gh && cx >= 0 && cx < gw && h[edgeZ * W + cx]) return false;
      cz += stepZ;
      tz += tdz;
    }
  }
  return true;
};
V.visibleAt = function (x, z) {
  const C = HP.CELL;
  const cx = Math.floor(x / C), cz = Math.floor(z / C);
  if (cx < 0 || cz < 0 || cx >= gw || cz >= gh) return true;
  if (cellVis.a && cellVis.a.length === gw * gh && cellVis.a[cz * gw + cx]) return true;
  return !!tileVis[V.tileOf(x, z)];
};
})();
