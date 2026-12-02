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
let vEdge = null, hEdge = null, gw = 0, gh = 0, doorEdges = [], levelWalls = [];
let wallOccBytes = null, wallOccTex = null;
let lastCell = -1, lastDoorSig = '', lastCamFloor = -1, dirty = true;
const box3 = new THREE.Box3(), tmpBox = new THREE.Box3();

V.reset = function () {
  gw = HP.GRID_W; gh = HP.GRID_H;
  nx = Math.ceil(gw / V.TILE) + 1; nz = Math.ceil(gh / V.TILE) + 1;
  tileVis = new Uint8Array(nx * nz);
  entries = []; doorEdges = []; levelWalls = []; dirty = true; lastCell = -1; lastCamFloor = -1;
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
  entries.push({ obj, tiles: cover(x0, z0, x1, z1), cx: (x0 + x1) / 2, cz: (z0 + z1) / 2,
    far: opts && opts.far, detail: opts && opts.detail,
    lvlIdx: opts && opts.lvlIdx, isRoof: opts && opts.isRoof, isCeil: opts && opts.isCeil, isFloor: opts && opts.isFloor });
  dirty = true;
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
  parts.forEach((p, k) => {
    const t = V.tileOf((p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2);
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
    geo.boundingBox = box3.clone();
    geo.boundingSphere = box3.getBoundingSphere(new THREE.Sphere());
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = !!opts.cast; mesh.receiveShadow = !!opts.receive;
    if (opts.userData) Object.assign(mesh.userData, opts.userData);
    group.add(mesh);
    entries.push({ obj: mesh, tiles: [...tiles], cx: (x0 + x1) / 2, cz: (z0 + z1) / 2,
      far: opts.far, detail: opts.detail,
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
function castRays(px, pz) {
  const C = HP.CELL, W = gw + 2;
  if (cellVis.a.length !== gw * gh) cellVis.a = new Uint8Array(gw * gh);
  const cv = cellVis.a; cv.fill(0);
  const sx = px / C, sz = pz / C, maxSteps = gw + gh;
  const mark = (x, z) => { if (x >= 0 && z >= 0 && x < gw && z < gh) cv[z * gw + x] = 1; };
  for (let r = 0; r < RAYS; r++) {
    const a = r / RAYS * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
    let cx = Math.floor(sx), cz = Math.floor(sz);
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
  /* outside the lot, nothing occludes: border tiles follow their edge */
  if (sx < 0 || sz < 0 || sx >= gw || sz >= gh) tileVis.fill(1);
}

V.stats = { tiles: 0, drawn: 0, total: 0, casts: 0 };
V.update = function (px, pz, force, camFloor) {
  if (!vEdge && !levelWalls.length) return;
  const C = HP.CELL;
  if (camFloor === undefined) {
    const camY = (HP.world3d && HP.world3d.camera) ? HP.world3d.camera.position.y :
                 ((HP.walk3d && HP.walk3d.player) ? HP.walk3d.player.feetY : 0);
    const WALL_H = (HP.geom3d && HP.geom3d.WALL_H) || 74;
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
  if (!force && !dirty && cell === lastCell && sig === lastDoorSig) return;
  lastCell = cell; lastDoorSig = sig; dirty = false;
  castRays(px, pz);

  V.stats.casts++;
  const G = HP.graphics3d, q = G && G.current;
  const detail = !q || q.detail, farScale = q ? q.far : 1e9;
  let drawn = 0;
  for (const e of entries) {
    if (e.isRoof || e.isCeil) {
      e.obj.visible = true;
      drawn++;
      continue;
    }
    if (e.isFloor && e.lvlIdx !== undefined && e.lvlIdx !== camFloor) {
      e.obj.visible = false;
      continue;
    }
    if (e.lvlIdx !== undefined && e.lvlIdx !== camFloor) {
      e.obj.visible = true;
      drawn++;
      continue;
    }
    let vis = false;
    for (const t of e.tiles) if (tileVis[t]) { vis = true; break; }
    if (vis && e.detail && !detail) vis = false;
    if (vis && e.far && Math.hypot(e.cx - px, e.cz - pz) > e.far * farScale) vis = false;
    e.obj.visible = vis;
    if (vis) drawn++;
  }
  let tv = 0; for (const t of tileVis) tv += t;
  V.stats.tiles = tv; V.stats.drawn = drawn; V.stats.total = entries.length;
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
