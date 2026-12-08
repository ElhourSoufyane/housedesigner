/* life3d.js — the living layer: birds, butterflies, fireflies, and
   furniture that actually works (fan spins, clock tells game time,
   fish swim, fire flickers, TV/lamps toggle with E).
   All procedural — no assets, per-frame cost is a handful of small
   meshes; creatures are skipped entirely on the Low tier.          */
window.HP = window.HP || {};
(function () {
const L = HP.life3d = {};
const C = () => HP.CELL;
let group = null;            // one group per level, dies with levelGroup
const spinners = [];         // {obj, speed}
const clockHands = [];       // {hour, min} hand meshes
const fish = [];             // {mesh, cx, cz, rx, rz, ph, sp, y}
const fires = [];            // {cones[], light, on, base}
const screens = [];          // {mat, on, mesh}
const lampBulbs = [];        // {mesh, src, on}
const birds = [];
const flies = [];            // butterflies
const shoeCabinets = [];
const openables = [];
let fireflies = null, fireflySeed = null;
let dog = null;              // the pet

L.interactables = [];
L.openableRoots = [];
L.dogState = () => dog && { x: dog.x, z: dog.z, state: dog.state };
Object.defineProperty(L, 'dog', { get: () => dog, enumerable: true });

/* ---------- helpers ---------- */
const _matCache = new Map();
function std(color, opts) {
  opts = opts || {};
  const k = 's|' + color + '|' + (opts.roughness ?? 0.8) + '|' + (opts.metalness ?? 0) + '|' +
    (opts.transparent ? 1 : 0) + '|' + (opts.opacity ?? 1) + '|' + (opts.side ?? THREE.FrontSide);
  let m = _matCache.get(k);
  if (!m) {
    m = new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.8, metalness: 0 }, opts));
    m.userData.shared3d = true;
    if (HP.graphics3d && HP.graphics3d.track) HP.graphics3d.track(m);
    _matCache.set(k, m);
  }
  return m;
}
function glowMat(color, opts) {
  opts = opts || {};
  const k = 'g|' + color + '|' + (opts.transparent ? 1 : 0) + '|' + (opts.opacity ?? 1) + '|' + (opts.side ?? THREE.FrontSide);
  let m = _matCache.get(k);
  if (!m) {
    m = new THREE.MeshBasicMaterial(Object.assign({ color }, opts));
    m.userData.shared3d = true;
    if (HP.graphics3d && HP.graphics3d.track) HP.graphics3d.track(m);
    _matCache.set(k, m);
  }
  return m;
}
function cullAdd(obj, x, z, r, baseY, far) {
  if (!HP.cull3d || !HP.cull3d.add) return;
  const wh = (HP.geom3d && HP.geom3d.WALL_H) || 74;
  HP.cull3d.add(obj, x - r, z - r, x + r, z + r, { lvlIdx: Math.max(0, Math.round((baseY || 0) / wh)), far: far || 0 });
}
const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);

/* ---------- per-item working parts ---------- */
function addFan(cx, cz, baseY) {
  const g = new THREE.Group();
  const m = std('#1e293b', { roughness: 0.4, metalness: 0.3 });
  const wood = std('#8a6844', { roughness: 0.6 });
  const glow = glowMat('#fef08a');

  // 1. Flush ceiling canopy
  const canopy = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.8, 1.2, 16), m);
  canopy.position.y = 1.0;
  g.add(canopy);

  // 2. Downrod
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 7, 10), m);
  rod.position.y = -2.6;
  g.add(rod);

  // 3. Stationary Motor Housing & Warm LED Light Disc
  const housing = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 1.8, 18), m);
  housing.position.y = -6.5;
  g.add(housing);

  const lightDisc = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 0.35, 16), glow);
  lightDisc.position.y = -7.5;
  g.add(lightDisc);

  // 4. Aerodynamic Spinning Blades
  const blades = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const b = box(25, 0.6, 4.2, wood);
    b.position.set(13.5, 0, 0);
    const holder = new THREE.Group();
    holder.add(b); holder.rotation.y = i * Math.PI / 2;
    blades.add(holder);
  }
  blades.position.y = -6.5;
  g.add(blades);

  g.position.set(cx, (baseY || 0) + HP.geom3d.WALL_H - 2, cz);
  group.add(g);
  cullAdd(g, cx, cz, 24, baseY, 1.3);
  spinners.push({ obj: blades, speed: 7 });
}
function addClock(cx, cz, rot, w, off, isHung, customR, baseY, dialY) {
  const g = new THREE.Group();
  const r = customR !== undefined ? customR : Math.min(w, 26) * 0.42;
  const darkCase = std('#2c221e');
  const woodCase = std('#5c3e26', { roughness: 0.5 });
  const goldMetal = std('#c9a44e', { metalness: 0.8, roughness: 0.25 });
  const faceMat = std('#fcfaf2', { roughness: 0.4 });
  const handMat = std('#1a1a1a', { roughness: 0.2 });
  const secMat = std('#dc2626', { roughness: 0.3 });

  const darkParts = [], goldParts = [], handParts = [];
  // 1. Backing case / bezel mounting box for wall clock
  if (isHung) {
    const bezel = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.9, r + 0.9, 1.4, 28), woodCase);
    bezel.rotation.x = Math.PI / 2;
    bezel.position.z = 0.7;
    g.add(bezel);
    // Inner brass accent ring
    const bGeo = new THREE.TorusGeometry(r + 0.2, 0.35, 8, 28);
    bGeo.translate(0, 0, 1.35);
    goldParts.push(bGeo);
  }

  // 2. Clock dial face
  const face = new THREE.Mesh(new THREE.CircleGeometry(r, 28), faceMat);
  face.position.z = isHung ? 1.4 : 0;

  // Outer rim
  const rimGeo = new THREE.TorusGeometry(r, r * 0.08, 8, 28);
  rimGeo.translate(0, 0, isHung ? 1.4 : 0);
  darkParts.push(rimGeo);

  // 3. 12 Hour Marker studs around the perimeter (batched by material)
  for (let h = 0; h < 12; h++) {
    const ang = h * (Math.PI / 6);
    const isMajor = h % 3 === 0;
    const dotR = isMajor ? 0.45 : 0.25;
    const mg = new THREE.CircleGeometry(dotR, 8);
    mg.translate(Math.sin(ang) * (r * 0.82), Math.cos(ang) * (r * 0.82), isHung ? 1.41 : 0.01);
    (isMajor ? goldParts : handParts).push(mg);
  }

  // 4. Center brass spindle cap
  const capGeo = new THREE.CylinderGeometry(0.8, 0.8, 0.6, 12);
  capGeo.rotateX(Math.PI / 2);
  capGeo.translate(0, 0, isHung ? 1.8 : 0.4);
  goldParts.push(capGeo);

  const mergeClockParts = (geos) => {
    if (geos.length === 1) return geos[0];
    let nv = 0, ni = 0;
    for (const cg of geos) { nv += cg.attributes.position.count; ni += cg.index.count; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idx = new Uint16Array(ni);
    let vo = 0, io = 0;
    for (const cg of geos) {
      const P = cg.attributes.position.array, N = cg.attributes.normal.array, I = cg.index.array;
      pos.set(P, vo * 3); nor.set(N, vo * 3);
      for (let i = 0; i < I.length; i++) idx[io + i] = I[i] + vo;
      vo += cg.attributes.position.count; io += I.length;
      cg.dispose();
    }
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    mg.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    mg.setIndex(new THREE.BufferAttribute(idx, 1));
    return mg;
  };
  if (darkParts.length) g.add(new THREE.Mesh(mergeClockParts(darkParts), darkCase));
  if (goldParts.length) g.add(new THREE.Mesh(mergeClockParts(goldParts), goldMetal));
  if (handParts.length) g.add(new THREE.Mesh(mergeClockParts(handParts), handMat));

  // 5. Hour, minute & second hands
  const hour = box(r * 0.55, r * 0.09, 0.3, handMat);
  const minute = box(r * 0.82, r * 0.06, 0.3, handMat);
  const second = box(r * 0.88, r * 0.03, 0.2, secMat);
  hour.geometry.translate(r * 0.27, 0, 0); hour.position.z = isHung ? 1.6 : 0.2;
  minute.geometry.translate(r * 0.41, 0, 0); minute.position.z = isHung ? 1.7 : 0.3;
  second.geometry.translate(r * 0.38, 0, 0); second.position.z = isHung ? 1.8 : 0.4;

  g.add(face, hour, minute, second);
  g.position.set(cx, (baseY || 0) + (dialY !== undefined ? dialY : (isHung ? 46 : 44)), cz);
  g.rotation.y = -rot * Math.PI / 2;

  const fwd = new THREE.Vector3(0, 0, off === undefined ? 2.6 : off).applyEuler(g.rotation);
  g.position.add(fwd);
  group.add(g);
  cullAdd(g, g.position.x, g.position.z, 12, baseY, 1.0);
  clockHands.push({ hour, minute, second });
}
function addFish(cx, cz, w, dep, tankY) {
  const species = [
    { name: 'clownfish', body: '#ff6914', fin: '#ff8533', tail: '#ff6914', stripes: true, sp: 0.65, rx: w * 0.28, rz: dep * 0.22, yOff: 0, sc: 1.1 },
    { name: 'bluetang', body: '#1963d2', fin: '#ffce1f', tail: '#ffce1f', stripes: false, sp: 0.82, rx: w * 0.25, rz: dep * 0.20, yOff: 2.2, sc: 1.0 },
    { name: 'guppy', body: '#ffa812', fin: '#ff771a', tail: '#ff4422', stripes: false, sp: 0.92, rx: w * 0.29, rz: dep * 0.24, yOff: -2.0, sc: 0.95 }
  ];
  for (let i = 0; i < species.length; i++) {
    const s = species[i];
    const holder = new THREE.Group();
    // 1. Sleek hydrodynamic fish body
    const bodyGeo = new THREE.SphereGeometry(1.0, 10, 8);
    bodyGeo.scale(1.5 * s.sc, 0.72 * s.sc, 0.36 * s.sc);
    const bodyMesh = new THREE.Mesh(bodyGeo, std(s.body, { roughness: 0.35, metalness: 0.05 }));
    holder.add(bodyMesh);

    // 2. White clownfish stripes
    if (s.stripes) {
      for (const sx of [-0.25 * s.sc, 0.35 * s.sc]) {
        const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.72 * s.sc, 0.72 * s.sc, 0.28 * s.sc, 10), std('#ffffff', { roughness: 0.4 }));
        ring.rotation.z = Math.PI / 2;
        ring.scale.set(1.0, 0.96, 0.46);
        ring.position.x = sx;
        holder.add(ring);
      }
    } else if (s.name === 'bluetang') {
      const mark = new THREE.Mesh(new THREE.BoxGeometry(0.7 * s.sc, 0.12 * s.sc, 0.38 * s.sc), std('#0d1117'));
      mark.position.set(-0.25 * s.sc, 0.18 * s.sc, 0);
      holder.add(mark);
    }

    // 3. Realistic fish eyes on left and right sides of head
    for (const side of [-1, 1]) {
      const eyeW = new THREE.Mesh(new THREE.SphereGeometry(0.18 * s.sc, 6, 6), std('#ffffff', { roughness: 0.2 }));
      eyeW.position.set(1.05 * s.sc, 0.14 * s.sc, side * 0.33 * s.sc);
      eyeW.scale.set(0.8, 0.8, 0.4);
      const eyeP = new THREE.Mesh(new THREE.SphereGeometry(0.10 * s.sc, 6, 6), std('#101214', { roughness: 0.1 }));
      eyeP.position.set(1.12 * s.sc, 0.14 * s.sc, side * 0.36 * s.sc);
      eyeP.scale.set(0.6, 0.6, 0.4);
      holder.add(eyeW, eyeP);
    }

    // 4. Dorsal fin on top
    const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.4 * s.sc, 1.2 * s.sc, 4), std(s.fin, { roughness: 0.5 }));
    dorsal.rotation.z = -Math.PI / 3;
    dorsal.scale.set(1.0, 1.0, 0.12);
    dorsal.position.set(-0.15 * s.sc, 0.82 * s.sc, 0);
    holder.add(dorsal);

    // 5. Left & right pectoral fins
    for (const side of [-1, 1]) {
      const pec = new THREE.Mesh(new THREE.BoxGeometry(0.55 * s.sc, 0.08 * s.sc, 0.35 * s.sc), std(s.fin, { roughness: 0.5, transparent: true, opacity: 0.85 }));
      pec.position.set(0.35 * s.sc, -0.12 * s.sc, side * 0.38 * s.sc);
      pec.rotation.y = side * 0.35;
      pec.rotation.z = -0.2;
      holder.add(pec);
    }

    // 6. Waggling Tail & Caudal fin on animated pivot
    const tailPivot = new THREE.Group();
    tailPivot.position.set(-1.3 * s.sc, 0, 0);
    const caudal = new THREE.Mesh(new THREE.ConeGeometry(0.72 * s.sc, 1.4 * s.sc, 3), std(s.tail, { roughness: 0.4 }));
    caudal.rotation.z = Math.PI / 2;
    caudal.scale.set(1.0, 1.0, 0.12);
    caudal.position.set(-0.70 * s.sc, 0, 0);
    tailPivot.add(caudal);
    holder.add(tailPivot);

    group.add(holder);
    cullAdd(holder, cx, cz, Math.max(w, dep) * 0.5, tankY - 20, 1.1);
    fish.push({
      mesh: holder,
      tail: tailPivot,
      cx,
      cz,
      rx: Math.min(s.rx, w * 0.32),
      rz: Math.min(s.rz, dep * 0.24),
      ph: i * 2.09,
      sp: s.sp,
      y: tankY + s.yOff
    });
  }
}
/* flames sit at the firebox mouth — offset toward the facing side  */
function addFire(cx, cz, rot, dep, h, baseY, it) {
  const a = -rot * Math.PI / 2;
  // Place flames right over the grate logs at center of open firebox (z = +0.06 * dep)
  const ox = Math.sin(a) * dep * 0.06, oz = Math.cos(a) * dep * 0.06;
  const fy = (baseY || 0) + Math.min(9.5, Math.max(4, h * 0.17));
  const cones = [];
  const cols = ['#ff5a1f', '#ffa03d', '#ffe08a'];
  const fg = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const c = new THREE.Mesh(new THREE.ConeGeometry(2.4 - i * 0.5, 7.5 - i * 1.5, 6), glowMat(cols[i]));
    c.position.set(cx + ox + (i - 1) * 1.6 * Math.cos(a), fy,
                   cz + oz - (i - 1) * 1.6 * Math.sin(a));
    fg.add(c); cones.push(c);
  }
  group.add(fg);
  cullAdd(fg, cx, cz, 14, baseY, 1.3);
  // Use the fixed PointLight pool instead of adding extra dynamic PointLights (avoids shader recompilation)
  const lightSrc = {
    id: (it && it.id !== undefined) ? 'fire_' + it.id : undefined,
    it: null,
    x: cx + Math.sin(a) * dep * 0.35,
    y: fy + 6,
    z: cz + Math.cos(a) * dep * 0.35,
    power: 0.9,
    on: true,
    isFire: true
  };
  if (HP.world3d && Array.isArray(HP.world3d.lamps)) {
    HP.world3d.lamps.push(lightSrc);
  }
  const f = { cones, lightSrc, on: true, x: cx, z: cz, y: fy };
  fires.push(f);
  // Interaction prompt placed cleanly in front of the hearth opening
  L.interactables.push({ x: cx + Math.sin(a) * dep * 0.45, y: baseY || 0, z: cz + Math.cos(a) * dep * 0.45, kind: 'fire', ref: f });
}
let _tvTex = null;
function getTvScreenTexture() {
  if (_tvTex || typeof document === 'undefined') return _tvTex;
  try {
    const cv = document.createElement('canvas');
    cv.width = 160; cv.height = 90;
    const ctx = cv.getContext('2d');
    if (!ctx) return null;
    // Cinema broadcast frame: twilight mountain vista & glowing cyan/amber horizon
    const sky = ctx.createLinearGradient(0, 0, 0, 60);
    sky.addColorStop(0, '#0b1d4a');
    sky.addColorStop(0.55, '#1d5fa7');
    sky.addColorStop(1, '#38bdf8');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 160, 90);
    // Warm setting sun / cinema highlight
    const sun = ctx.createRadialGradient(112, 34, 2, 112, 34, 30);
    sun.addColorStop(0, '#fef08a');
    sun.addColorStop(0.45, 'rgba(251, 146, 60, 0.75)');
    sun.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = sun;
    ctx.fillRect(72, 4, 80, 62);
    // Layered silhouette peaks
    ctx.fillStyle = '#1e3a5f';
    ctx.beginPath(); ctx.moveTo(0, 62); ctx.lineTo(28, 42); ctx.lineTo(56, 56); ctx.lineTo(94, 36); ctx.lineTo(132, 54); ctx.lineTo(160, 44); ctx.lineTo(160, 90); ctx.lineTo(0, 90); ctx.closePath(); ctx.fill();
    // Lake reflection water band
    const lake = ctx.createLinearGradient(0, 60, 0, 90);
    lake.addColorStop(0, '#0f4c81');
    lake.addColorStop(0.5, '#22d3ee');
    lake.addColorStop(1, '#082f49');
    ctx.fillStyle = lake;
    ctx.fillRect(0, 60, 160, 30);
    // Shimmering sun reflection streaks on water
    ctx.fillStyle = 'rgba(254, 240, 138, 0.85)';
    for (let i = 0; i < 6; i++) {
      ctx.fillRect(98 + (i % 2) * 4, 62 + i * 4, 26 - i * 3, 2);
    }
    // Crisp broadcast live pill in corner
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(10, 8, 18, 7);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(13, 10, 12, 3);
    const tex = new THREE.CanvasTexture(cv);
    tex.encoding = THREE.sRGBEncoding;
    tex.wrapS = THREE.RepeatWrapping;
    _tvTex = tex;
  } catch (_) {}
  return _tvTex;
}
function applyTvScreenState(sc, t) {
  if (!sc || !sc.mat) return;
  if (!sc.on) {
    if (sc.mat.map) { sc.mat.map = null; sc.mat.needsUpdate = true; }
    sc.mat.color.set(0x0b0e14);
    return;
  }
  const tex = getTvScreenTexture();
  if (tex && sc.mat.map !== tex) { sc.mat.map = tex; sc.mat.needsUpdate = true; }
  const n = Math.sin((t || 0) * 8) * 0.5 + Math.sin((t || 0) * 3.1) * 0.5;
  if (tex) {
    const g = 0.92 + n * 0.08;
    sc.mat.color.setRGB(g, g + 0.03, 1.0);
  } else {
    sc.mat.color.setRGB(0.50 + n * 0.14, 0.68 + n * 0.14, 0.95);
  }
}
function addScreen(cx, cz, rot, screenW, screenH, offZ, iy, baseY) {
  const m = new THREE.MeshBasicMaterial({
    color: 0x0b0e14,
    side: THREE.DoubleSide,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const s = new THREE.Mesh(new THREE.PlaneGeometry(screenW, screenH), m);
  s.position.set(cx, (baseY || 0) + (iy !== undefined ? iy : 25), cz);
  s.rotation.y = -rot * Math.PI / 2;
  const fwd = new THREE.Vector3(0, 0, offZ !== undefined ? offZ : 0.8).applyEuler(s.rotation);
  s.position.add(fwd);
  s.renderOrder = 1;
  group.add(s);
  cullAdd(s, s.position.x, s.position.z, screenW * 0.5, baseY, 1.4);
  const sc = { mat: m, on: false, mesh: s, x: cx, z: cz };
  screens.push(sc);
  L.interactables.push({ x: cx, y: baseY || 0, z: cz, kind: 'tv', ref: sc });
}
function addLampBulb(cx, cy, cz, it, cfg) {
  /* nearest world light source → this lamp's switch controls it */
  let src = null;
  if (it && it.id !== undefined) {
    src = (HP.world3d.lamps || []).find(s => s.id === it.id);
  }
  if (!src) {
    let bd = 10 * 10;
    for (const s of (HP.world3d.lamps || [])) {
      if (Math.abs((s.y || 0) - cy) > 40) continue;
      const d = (s.x - cx) ** 2 + (s.z - cz) ** 2;
      if (d < bd) { bd = d; src = s; }
    }
  }
  const col = (cfg && cfg.color) || '#ffe3a8';
  const itType = ((it && it.type) || '').toLowerCase();
  const isCeil = !!(HP.isCeilingLight && HP.isCeilingLight(it));
  let mesh;
  if (isCeil && HP.itemDef && /^chandeliersputnik|chandelierrglobe|chandeliercrystal|cascadestd|cascadetall$/i.test(itType)) {
    const def = HP.itemDef(it.type) || {};
    const f = HP.footprint ? HP.footprint(it) : { w: it.w || def.w || 2, h: it.h || def.h || 2 };
    const C = HP.CELL || 28;
    const width = Math.max(3, (it.w || def.w || 2) * C - 3);
    const depth = Math.max(3, (it.h || def.h || 2) * C - 3);
    const height = HP.itemH3D ? HP.itemH3D(def, it) : 74;
    const bY = (it && it._baseY !== undefined) ? it._baseY : 0;
    const rot = (it && it.rot) || 0;
    const g = new THREE.Group();
    g.position.set((f.x + f.w / 2) * C, bY, (f.y + f.h / 2) * C);
    g.rotation.y = -rot * Math.PI / 2;
    const gm = glowMat(col);
    const addBulb = (nx, ny, nz, rad) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(rad, 8, 6), gm);
      m.position.set(nx * width, ny * height, nz * depth);
      g.add(m);
    };
    if (/^chandeliersputnik$/i.test(itType)) {
      for (const [ax, ay, az] of [[-0.36, 0.78, -0.06], [0.36, 0.79, 0.04], [-0.22, 0.73, 0.22], [0.22, 0.74, -0.22], [-0.08, 0.82, -0.26], [0.10, 0.77, 0.24]]) {
        addBulb(ax, ay, az, 0.072 * Math.min(width, depth));
      }
    } else if (/^chandelierrglobe$/i.test(itType)) {
      for (const [gx, gy, gz, gd] of [[-0.34, 0.78, -0.06, 0.13], [-0.22, 0.83, -0.24, 0.12], [0.02, 0.85, -0.30, 0.13], [0.24, 0.80, -0.20, 0.12], [0.34, 0.77, 0.04, 0.13], [0.20, 0.74, 0.24, 0.12], [-0.04, 0.72, 0.28, 0.13], [-0.24, 0.74, 0.18, 0.12], [-0.12, 0.76, -0.06, 0.11], [0.12, 0.75, 0.06, 0.11]]) {
        addBulb(gx, gy, gz, gd * 0.52 * Math.min(width, depth));
      }
    } else if (/^chandeliercrystal$/i.test(itType)) {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        addBulb(Math.cos(a) * 0.28, 0.825, Math.sin(a) * 0.28, 1.0);
      }
    } else if (/^cascadestd$/i.test(itType)) {
      for (let i = 0; i < 12; i++) {
        const colI = (i % 4) - 1.5, rowI = Math.floor(i / 4) - 1;
        addBulb(colI * 0.13 + (rowI % 2) * 0.03, 0.70 + ((i * 5) % 7) * 0.032, rowI * 0.10 + (colI % 2) * 0.02, 1.9);
      }
    } else {
      const isSingleStory = height <= 90;
      for (let i = 0; i < 16; i++) {
        const a = i * 0.78, rad = 0.08 + (i % 4) * 0.065;
        const dropY = isSingleStory ? (0.54 + (i / 15) * 0.38) : (0.38 + (i / 15) * 0.52);
        addBulb(Math.cos(a) * rad, dropY, Math.sin(a) * rad * 0.72, isSingleStory ? 1.85 : 2.0);
      }
    }
    mesh = g;
  } else if (cfg && cfg.geo === 'updown') {
    const g = new THREE.Group();
    const dGeo = new THREE.CylinderGeometry(cfg.r || 1.2, cfg.r || 1.2, 0.35, 10);
    const gm = glowMat(col);
    const topD = new THREE.Mesh(dGeo, gm);
    topD.position.y = (cfg.len || 11) / 2;
    const botD = new THREE.Mesh(dGeo, gm);
    botD.position.y = -(cfg.len || 11) / 2;
    g.add(topD, botD);
    g.position.set(cx, cy, cz);
    mesh = g;
  } else {
    let geom;
    if (cfg && cfg.geo === 'cylinder') {
      // Sconce: slender vertical filament inside glass cylinder
      geom = new THREE.CylinderGeometry(cfg.r || 0.38, cfg.r || 0.38, cfg.len || 12, 8);
    } else if (cfg && cfg.geo === 'cylinderX') {
      // Banker lamp / horizontal sconce: horizontal tubular bulb
      geom = new THREE.CylinderGeometry(cfg.r || 0.35, cfg.r || 0.35, cfg.len || 5, 8).rotateZ(Math.PI / 2);
      if (cfg.rot) geom.rotateY(-cfg.rot * Math.PI / 2);
    } else {
      const rad = (cfg && cfg.r) || 0.9;
      geom = new THREE.SphereGeometry(rad, 8, 6);
    }
    mesh = new THREE.Mesh(geom, glowMat(col));
    mesh.position.set(cx, cy, cz);
  }
  mesh.visible = false;
  const holder = new THREE.Group();
  holder.add(mesh);
  let shadeMesh = null;
  if (it && /^floorlamp$/i.test(it.type)) {
    shadeMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(5.1, 6.0, 15.8, 12, 1, true),
      glowMat(0xffdf9e, { transparent: true, opacity: 0.42, side: THREE.DoubleSide })
    );
    shadeMesh.position.set(cx, cy + 2.1, cz);
    shadeMesh.visible = false;
    holder.add(shadeMesh);
  }
  group.add(holder);
  cullAdd(holder, cx, cz, 14, cy - 10, 1.3);
  const isOn = it ? (it.on !== false) : true;
  const lp = { mesh, shadeMesh, src, on: isOn, x: cx, z: cz, it };
  if (src) src.lampRef = lp;
  lampBulbs.push(lp);
}

function addWallSwitch(mx, mz, rot, it, baseY) {
  const g = new THREE.Group();
  g.position.set(mx, baseY || 0, mz);
  g.rotation.y = -rot * Math.PI / 2;
  group.add(g);
  cullAdd(g, mx, mz, 8, baseY, 0.8);
  const isOn = it ? (it.on !== false) : true;
  const def = HP.itemDef ? HP.itemDef(it.type) : {};
  const plateCol = (def && def.colors && def.colors[(it.v || 0) % def.colors.length]) || '#f8fafc';
  const paddle = box(1.25, 2.5, 0.45, std(HP.shade(plateCol, 0.92), { roughness: 0.35 }));
  paddle.position.set(0, 32, 0.68);
  paddle.rotation.x = isOn ? -0.22 : 0.22;
  g.add(paddle);
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), glowMat('#22c55e'));
  led.position.set(0, 30.1, 0.72);
  led.visible = isOn;
  g.add(led);
  const swRef = { it, paddle, led, on: isOn };
  L.interactables.push({ x: mx, y: (baseY || 0) + 32, z: mz, kind: 'switch', ref: swRef });
}

function addShoeCabinet(cx, cz, rot, w, dep, h, color, it, baseY) {
  const g = new THREE.Group();
  g.position.set(cx, baseY || 0, cz);
  g.rotation.y = -rot * Math.PI / 2;
  group.add(g);

  const cab = (HP.cabinetColors && it) ? HP.cabinetColors(it) : {
    door: color || '#8a6844', doorWood: true, hw: { hex: '#c9a44e', metalness: 0.82, roughness: 0.24 }
  };
  const cabCol = cab.door;
  const woodMat = cabMat(cabCol, cab.doorWood);
  const flutedMat = cabMat(HP.shade(cabCol, 0.90), cab.doorWood);
  const brassMat = std(cab.hw.hex, { roughness: cab.hw.roughness, metalness: cab.hw.metalness });
  const darkMat = std('#181b1e', { roughness: 0.9 });

  const slimDep = Math.max(6, dep * 0.48);
  const frontZ = slimDep / 2;

  // 2 columns x 2 tiers of tilt-out compartments
  const colW = (w * 0.90 - 1.6) / 2;
  const tierH = (h * 0.72 - 1.8) / 2;

  const pivots = [], inners = [];
  const shoeStyles = [
    { shoe: '#f8fafc', sole: '#cbd5e1' }, // white sneaker
    { shoe: '#1e2124', sole: '#475569' }, // black dress shoe
    { shoe: '#78350f', sole: '#451a03' }, // brown oxford
    { shoe: '#1e3a8a', sole: '#f8fafc' }, // navy casual
  ];

  const isOpen0 = !!(it && it.open);
  let shoeIdx = 0;
  for (const dx of [-colW / 2 - 0.8, colW / 2 + 0.8]) {
    for (const dy0 of [h * 0.165 + 0.6, h * 0.165 + tierH + 1.4]) {
      const p = new THREE.Group();
      p.position.set(dx, dy0, frontZ);
      g.add(p);
      pivots.push(p);

      // 1. Raised door panel with perimeter margin (leaves crisp dark reveals)
      const doorPanel = box(colW - 0.6, tierH - 0.6, 1.0, woodMat);
      doorPanel.position.set(0, tierH / 2, 0.5);
      p.add(doorPanel);

      // 2. Framed vertical fluting in center of door
      const flutedW = colW - 3.2;
      const flutedH = tierH - 3.0;
      const nRibs = 4;
      for (let i = 0; i < nRibs; i++) {
        const rx = -flutedW / 2 + (i + 0.5) * (flutedW / nRibs);
        const rib = box(flutedW / nRibs * 0.55, flutedH, 0.4, flutedMat);
        rib.position.set(rx, tierH / 2, 1.1);
        p.add(rib);
      }

      // 3. PROMINENT BOLD BRUSHED BRASS HORIZONTAL BAR HANDLE
      const handleW = Math.max(7.5, colW * 0.48);
      for (const px of [-handleW / 2 + 0.8, handleW / 2 - 0.8]) {
        const post = box(0.8, 0.8, 1.4, brassMat);
        post.position.set(px, tierH - 1.8, 1.6);
        p.add(post);
      }
      const bar = box(handleW, 1.2, 1.0, brassMat);
      bar.position.set(0, tierH - 1.8, 2.4);
      p.add(bar);

      // 4. Internal shoe rack shelf & shoes inside compartment (hidden when closed)
      const inner = new THREE.Group();
      inner.visible = isOpen0;
      p.add(inner);
      inners.push(inner);

      const shelf = box(colW - 1.6, 0.6, 5.2, darkMat);
      shelf.position.set(0, 0.6, -2.4);
      shelf.rotation.x = -0.22;
      inner.add(shelf);

      // Pair of shoes on the shelf
      const style = shoeStyles[shoeIdx++ % shoeStyles.length];
      const sMat = std(style.shoe, { roughness: 0.6 });
      const bMat = std(style.sole, { roughness: 0.8 });
      for (const sx of [-colW * 0.22, colW * 0.22]) {
        const sole = box(2.6, 0.5, 4.2, bMat);
        sole.position.set(sx, 1.0, -2.4);
        sole.rotation.x = -0.22;
        inner.add(sole);
        const upper = box(2.4, 1.2, 3.8, sMat);
        upper.position.set(sx, 1.7, -2.4);
        upper.rotation.x = -0.22;
        inner.add(upper);
        const toe = box(2.2, 0.8, 1.8, sMat);
        toe.position.set(sx, 1.5, -0.9);
        toe.rotation.x = -0.22;
        inner.add(toe);
      }
    }
  }

  const isOpen = isOpen0;
  if (isOpen) {
    for (const p of pivots) p.rotation.x = 1.16;
  }

  cullAdd(g, cx, cz, Math.max(w, dep) * 0.5, baseY, 1.2);
  const sc = {
    g,
    pivots,
    inners,
    open: isOpen,
    curOpen: isOpen ? 1 : 0,
    x: cx,
    z: cz,
    rot: rot,
    it
  };
  shoeCabinets.push(sc);

  const fwd = new THREE.Vector3(0, 0, frontZ + 4).applyEuler(new THREE.Euler(0, -rot * Math.PI / 2, 0));
  const scInteractable = {
    x: cx + fwd.x,
    z: cz + fwd.z,
    y: (baseY || 0) + h * 0.5,
    kind: 'shoecab',
    ref: sc
  };
  for (const p of pivots) {
    p.userData.interactable = scInteractable;
    L.openableRoots.push(p);
  }
  L.interactables.push(scInteractable);
}

function resolveItemColor(it, def, fallback) {
  return (it && it.colors && it.colors[0]) ||
    (def && def.colors && def.colors[(it && it.v ? it.v : 0) % def.colors.length]) ||
    fallback || '#c8bfae';
}

function cabMat(col, isWood) {
  const k = col || '#c8bfae';
  const G = HP.graphics3d;
  const kind = isWood ? 'cab_wood' : 'cab_paint';
  if (G && G.material) return G.material(kind, k);
  return std(k, { roughness: isWood ? 0.48 : 0.40 });
}

function addOpenable(cx, cz, rot, w, dep, h, col, it, baseY, kind) {
  if (!group) return;
  const g = new THREE.Group();
  g.position.set(cx, baseY || 0, cz);
  const rotRad = -rot * Math.PI / 2;
  g.rotation.y = rotRad;
  group.add(g);

  const cab = (HP.cabinetColors && it && HP.isCabinet && HP.isCabinet(it)) ? HP.cabinetColors(it) : null;
  const doorCol = cab ? cab.door : (col || '#c8bfae');
  const doorWood = cab ? cab.doorWood : (HP.isWoodHex ? HP.isWoodHex(doorCol) : false);
  const woodMat = cabMat(doorCol, doorWood);
  const woodAltMat = woodMat;
  const hwMat = cab ? std(cab.hw.hex, { metalness: cab.hw.metalness, roughness: cab.hw.roughness }) : null;
  const brassMat = hwMat || std('#c9a44e', { metalness: 0.78, roughness: 0.25 });
  const metalMat = hwMat || std('#c5ccd2', { metalness: 0.75, roughness: 0.28 });
  const darkMetal = hwMat || std('#3a3f47', { metalness: 0.7, roughness: 0.35 });
  const darkMat = std('#1a1d20', { roughness: 0.7 });
  const glassMat = std('#1a2632', { roughness: 0.15, metalness: 0.25, transparent: true, opacity: 0.76 });
  const clearGlassMat = std('#92bbc0', { roughness: 0.12, metalness: 0.2, transparent: true, opacity: 0.55 });
  const mirrorMat = std('#d8e6f0', { roughness: 0.08, metalness: 0.85 });
  const ceramicMat = std('#f8fafc', { roughness: 0.3 });
  const drawerSideMat = std('#d8c7af', { roughness: 0.65 });

  const openMap = (it && it._openParts) ? it._openParts : (it ? (it._openParts = {}) : {});
  let partIdx = 0;

  const regPart = (partSpec, lx, ly, lz, partLabel, bayInners) => {
    const idx = partIdx++;
    const isOpen = !!(openMap[idx]);
    if (isOpen) {
      if (partSpec.axis === 'y') partSpec.pivot.rotation.y = partSpec.amount;
      else if (partSpec.axis === 'x') partSpec.pivot.rotation.x = partSpec.amount;
      else if (partSpec.axis === 'z') partSpec.pivot.position.z = partSpec.basePos + partSpec.amount;
    }
    const op = {
      g,
      parts: [partSpec],
      inners: bayInners || null,
      open: isOpen,
      curOpen: isOpen ? 1 : 0,
      label: partLabel,
      it,
      idx
    };
    openables.push(op);
    const wp = new THREE.Vector3(lx, ly, lz).applyEuler(new THREE.Euler(0, rotRad, 0));
    const g2 = {
      x: cx + wp.x,
      z: cz + wp.z,
      y: (baseY || 0) + ly,
      kind: 'openable',
      ref: op
    };
    partSpec.pivot.userData.interactable = g2;
    L.openableRoots.push(partSpec.pivot);
    L.interactables.push(g2);
    return op;
  };

  const addHingedDoor = (hingeX, y, z, dw, dh, dt, dir, mat, handleMat, handleSide, partLabel) => {
    const p = new THREE.Group();
    p.position.set(hingeX, y, z);
    g.add(p);
    const door = box(dw, dh, dt, mat);
    door.position.set(dir * dw / 2, 0, 0);
    p.add(door);
    if (handleMat) {
      const hBar = box(0.55, Math.min(dh * 0.40, 5.8), 0.65, handleMat);
      hBar.position.set(dir * dw * (handleSide === 'near' ? 0.14 : 0.86), 0, dt / 2 + 0.42);
      p.add(hBar);
    }
    const maxAngle = dir > 0 ? -1.42 : 1.42;
    const spec = { pivot: p, axis: 'y', amount: maxAngle };
    if (partLabel !== null) regPart(spec, hingeX + dir * dw / 2, y, z + dt / 2 + 0.4, partLabel || 'cabinet door');
    return { p, spec };
  };

  const addDropDoor = (x, hingeY, z, dw, dh, dt, mat, handleMat, addGlass, partLabel) => {
    const p = new THREE.Group();
    p.position.set(x, hingeY, z);
    g.add(p);
    const door = box(dw, dh, dt, mat);
    door.position.set(0, dh / 2, 0);
    p.add(door);
    if (addGlass) {
      const gl = box(dw * 0.72, dh * 0.62, dt + 0.2, glassMat);
      gl.position.set(0, dh * 0.5, 0.12);
      p.add(gl);
    }
    if (handleMat) {
      const hBar = box(dw * 0.74, 0.7, 0.85, handleMat);
      hBar.position.set(0, dh * 0.86, dt / 2 + 0.5);
      p.add(hBar);
    }
    const maxAngle = 1.22;
    const spec = { pivot: p, axis: 'x', amount: maxAngle };
    if (partLabel !== null) regPart(spec, x, hingeY + dh / 2, z + dt / 2 + 0.4, partLabel || 'door');
    return { p, spec };
  };

  const addDrawer = (x, y, z, dw, dh, dt, mat, handleMat, slideDist, partLabel, addContents) => {
    const p = new THREE.Group();
    p.position.set(x, y, z);
    g.add(p);
    const front = box(dw, dh, dt, mat);
    p.add(front);
    // Real deep hollow 3D drawer box (left, right, back, bottom walls)
    const boxD = Math.min(dep * 0.80, Math.max(13.0, dep * 0.76));
    const bw = Math.max(2, dw - 1.4);
    const bh = Math.max(1.4, dh * 0.74);
    const bot = box(bw, 0.4, boxD, drawerSideMat);
    bot.position.set(0, -dh * 0.34, -boxD / 2 - dt / 2);
    const back = box(bw, bh, 0.4, drawerSideMat);
    back.position.set(0, 0, -boxD - dt / 2);
    const lSide = box(0.4, bh, boxD, drawerSideMat);
    lSide.position.set(-bw / 2 + 0.2, 0, -boxD / 2 - dt / 2);
    const rSide = box(0.4, bh, boxD, drawerSideMat);
    rSide.position.set(bw / 2 - 0.2, 0, -boxD / 2 - dt / 2);
    p.add(bot, back, lSide, rSide);
    if (addContents) addContents(p, bw, bh, boxD, dt);
    if (handleMat) {
      const hBar = box(Math.min(dw * 0.50, 12.0), 0.5, 0.65, handleMat);
      hBar.position.set(0, dh * 0.22, dt / 2 + 0.38);
      p.add(hBar);
    }
    const sd = slideDist || Math.min(boxD * 0.78, Math.max(11.5, dep * 0.54));
    const spec = { pivot: p, axis: 'z', amount: sd, basePos: z };
    regPart(spec, x, y, z + dt / 2 + 0.4, partLabel || 'drawer');
    return { p, spec };
  };

  const addCutleryInside = (p, bw, bh, boxD, dt) => {
    const trayCol = HP.shade((cab && cab.box) || col || '#c8bfae', 0.90);
    const tray = box(bw * 0.86, 0.28, boxD * 0.84, cabMat(trayCol, true));
    tray.position.set(0, -bh * 0.28, -boxD * 0.5 - dt / 2);
    p.add(tray);
    for (let i = -2; i <= 2; i++) {
      const u = box(0.5, 0.28, boxD * 0.66, metalMat);
      u.position.set(i * Math.min(2.4, bw * 0.16), -bh * 0.16, -boxD * 0.5 - dt / 2);
      p.add(u);
    }
  };
  const addFoldersInside = (p, bw, bh, boxD, dt) => {
    const fCols = ['#e2e8f0', '#93c5fd', '#fde68a', '#fca5a5'];
    for (let i = 0; i < 4; i++) {
      const f = box(bw * 0.85, bh * 0.65, 0.4, std(fCols[i], { roughness: 0.7 }));
      f.position.set(0, -bh * 0.05, -boxD * (0.25 + i * 0.18) - dt / 2);
      p.add(f);
    }
  };

  if (kind === 'wallcab') {
    const numDoors = Math.max(2, Math.round(w / 24));
    const doorW = (w - (numDoors - 1) * 0.4) / numDoors;
    const wlay = HP.wallCabLayout ? HP.wallCabLayout(it) : { yCab: 62, hCab: 22 };
    const Y_CAB = wlay.yCab;
    const H_CAB = wlay.hCab;
    const doorH = H_CAB - 0.2;
    for (let di = 0; di < numDoors; di++) {
      const dx = -w / 2 + di * (doorW + 0.4);
      const isRight = (di % 2 === 1) || (di === numDoors - 1 && di > 0);
      const hingeX = isRight ? dx + doorW : dx;
      const dir = isRight ? -1 : 1;
      const { p } = addHingedDoor(hingeX, Y_CAB, 9.6, doorW - 0.3, doorH, 0.7, dir, woodMat, null, null, numDoors === 2 ? (isRight ? 'right cabinet door' : 'left cabinet door') : 'cabinet door');
      const lip = box(doorW - 0.8, 0.35, 0.45, metalMat);
      lip.position.set(dir * (doorW - 0.3) / 2, -(doorH / 2 + 0.1), 0);
      // Sleek vertical handle near lower inner edge of each wall cabinet door
      const handle = box(0.55, 5.0, 0.65, metalMat);
      handle.position.set(dir * (doorW - 0.3) * 0.84, -doorH * 0.24, 0.72);
      p.add(lip, handle);
      const bayX = dx + doorW / 2;
      const pl = new THREE.Mesh(new THREE.CylinderGeometry(Math.min(3.2, doorW * 0.26), Math.min(3.2, doorW * 0.26), 1.8, 12), ceramicMat);
      pl.position.set(bayX, Y_CAB - H_CAB * 0.39, 4.8);
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(Math.min(2.4, doorW * 0.2), Math.min(1.6, doorW * 0.14), 1.6, 12), ceramicMat);
      bowl.position.set(bayX, Y_CAB + H_CAB * 0.06, 4.8);
      g.add(pl, bowl);
    }
  } else if (kind === 'mirrorcab') {
    addHingedDoor(-w / 2 + 0.6, 40, 3.3, w - 1.2, 18.5, 0.5, 1, mirrorMat, metalMat, 'far', 'medicine cabinet');
    for (const bx of [-w * 0.2, w * 0.2]) {
      const bot = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 3.2, 10), ceramicMat);
      bot.position.set(bx, 41.8, 1.8);
      g.add(bot);
    }
  } else if (kind === 'counter' || kind === 'counter3') {
    const fz = dep * 0.465;
    if (kind === 'counter3') {
      const nBays = Math.max(3, Math.round(w / 26));
      const bayW = (w * 0.96) / nBays;
      const dBayX = -w * 0.48 + bayW / 2;
      addDrawer(dBayX, h * 0.77, fz, bayW - 0.6, h * 0.18, 0.75, woodMat, metalMat, null, 'top drawer', addCutleryInside);
      addDrawer(dBayX, h * 0.52, fz, bayW - 0.6, h * 0.26, 0.75, woodMat, metalMat, null, 'middle drawer');
      addDrawer(dBayX, h * 0.23, fz, bayW - 0.6, h * 0.26, 0.75, woodMat, metalMat, null, 'bottom drawer');
      for (let b = 1; b < nBays; b++) {
        const bx = -w * 0.48 + (b + 0.5) * bayW;
        const dw = (bayW - 0.8) / 2;
        addHingedDoor(bx - dw - 0.15, h * 0.48, fz, dw, h * 0.79, 0.75, 1, woodMat, metalMat, 'far', 'left cabinet door');
        addHingedDoor(bx + dw + 0.15, h * 0.48, fz, dw, h * 0.79, 0.75, -1, woodMat, metalMat, 'far', 'right cabinet door');
        const st = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 2.0, 12), ceramicMat);
        st.position.set(bx, h * 0.48 + 1.1, -2.5);
        g.add(st);
      }
    } else {
      const nBays = Math.max(2, Math.round(w / 26));
      const bayW = (w * 0.94) / nBays;
      for (let b = 0; b < nBays; b++) {
        const bx = -w * 0.47 + (b + 0.5) * bayW;
        addDrawer(bx, h * 0.75, fz, bayW - 0.6, h * 0.22, 0.75, woodMat, metalMat, null, 'drawer', addCutleryInside);
        const dw = (bayW - 0.8) / 2;
        addHingedDoor(bx - dw - 0.15, h * 0.35, fz, dw, h * 0.51, 0.75, 1, woodMat, metalMat, 'far', 'left cabinet door');
        addHingedDoor(bx + dw + 0.15, h * 0.35, fz, dw, h * 0.51, 0.75, -1, woodMat, metalMat, 'far', 'right cabinet door');
        const item = b % 2 === 0
          ? new THREE.Mesh(new THREE.CylinderGeometry(3.0, 2.8, 3.0, 12), metalMat)
          : new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.8, 2.0, 12), ceramicMat);
        item.position.set(bx, h * 0.37 + 1.6, 0);
        g.add(item);
      }
    }
  } else if (kind === 'island') {
    const fz = dep * 0.46;
    addHingedDoor(-w * 0.455, h * 0.41, fz, w * 0.225, h * 0.48, 0.75, 1, woodMat, metalMat, 'far', 'left sink door');
    addHingedDoor(-w * 0.005, h * 0.41, fz, w * 0.225, h * 0.48, 0.75, -1, woodMat, metalMat, 'far', 'right sink door');
    if (w >= 96) {
      for (const rx of [w * 0.12, w * 0.35]) {
        addDrawer(rx, h * 0.77, fz, w * 0.22, h * 0.20, 0.75, woodMat, metalMat, null, 'top drawer', addCutleryInside);
        addDrawer(rx, h * 0.52, fz, w * 0.22, h * 0.26, 0.75, woodMat, metalMat, null, 'middle drawer');
        addDrawer(rx, h * 0.23, fz, w * 0.22, h * 0.26, 0.75, woodMat, metalMat, null, 'bottom drawer');
      }
    } else {
      addDrawer(w * 0.23, h * 0.77, fz, w * 0.455, h * 0.20, 0.75, woodMat, metalMat, null, 'top drawer', addCutleryInside);
      addDrawer(w * 0.23, h * 0.52, fz, w * 0.455, h * 0.26, 0.75, woodMat, metalMat, null, 'middle drawer');
      addDrawer(w * 0.23, h * 0.23, fz, w * 0.455, h * 0.26, 0.75, woodMat, metalMat, null, 'bottom drawer');
    }
  } else if (kind === 'ksink') {
    const fz = dep * 0.465;
    addHingedDoor(-w * 0.465, h * 0.41, fz, w * 0.46, h * 0.48, 0.75, 1, woodMat, metalMat, 'far', 'left sink door');
    addHingedDoor(w * 0.465, h * 0.41, fz, w * 0.46, h * 0.48, 0.75, -1, woodMat, metalMat, 'far', 'right sink door');
    const bottle = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 4.5, 10), std('#38bdf8', { roughness: 0.35 }));
    bottle.position.set(w * 0.16, h * 0.12 + 2.2, 0);
    g.add(bottle);
  } else if (kind === 'pantry') {
    const fz = dep * 0.46;
    addHingedDoor(-w * 0.47, h * 0.505, fz, w * 0.46, h * 0.90, 0.8, 1, woodMat, darkMetal, 'far', 'left pantry door');
    addHingedDoor(w * 0.47, h * 0.505, fz, w * 0.46, h * 0.90, 0.8, -1, woodMat, darkMetal, 'far', 'right pantry door');
    for (const sy of [0.24, 0.44, 0.64, 0.82]) {
      const bx = box(4.2, 3.8, 3.2, ceramicMat);
      bx.position.set(-w * 0.2, h * sy + 2.4, 0);
      const jar = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 3.6, 10), std('#e07a4a', { roughness: 0.4 }));
      jar.position.set(w * 0.18, h * sy + 2.3, 0);
      g.add(bx, jar);
    }
  } else if (kind === 'fridge') {
    const fz = dep * 0.345;
    const fMat = std(col || '#c8bfae', { metalness: 0.65, roughness: 0.32 });
    addHingedDoor(-w * 0.32, h * 0.795, fz, w * 0.64, h * 0.35, 0.9, 1, fMat, darkMetal, 'far', 'freezer door');
    addHingedDoor(-w * 0.32, h * 0.325, fz, w * 0.64, h * 0.53, 0.9, 1, fMat, darkMetal, 'far', 'fridge door');
    for (const sy of [0.24, 0.42, 0.72]) {
      const sh = box(w * 0.52, 0.45, dep * 0.52, clearGlassMat);
      sh.position.set(0, h * sy, 0);
      const carton = box(2.4, 4.2, 2.4, std('#38bdf8', { roughness: 0.4 }));
      carton.position.set(-w * 0.12, h * sy + 2.4, 0);
      g.add(sh, carton);
    }
  } else if (kind === 'fridgeXL') {
    const fz = dep * 0.355;
    const fMat = std(col || '#c8bfae', { metalness: 0.65, roughness: 0.32 });
    const lDoor = addHingedDoor(-w * 0.39, h * 0.685, fz, w * 0.385, h * 0.59, 0.9, 1, fMat, darkMetal, 'far', 'left fridge door');
    const disp = box(w * 0.16, h * 0.20, 0.6, darkMat);
    disp.position.set(w * 0.19, 0, 0.35);
    lDoor.p.add(disp);
    addHingedDoor(w * 0.39, h * 0.685, fz, w * 0.385, h * 0.59, 0.9, -1, fMat, darkMetal, 'far', 'right fridge door');
    addDrawer(0, h * 0.21, fz, w * 0.79, h * 0.30, 0.9, fMat, darkMetal, 9.0, 'freezer drawer');
    for (const sy of [0.50, 0.68, 0.84]) {
      const sh = box(w * 0.66, 0.45, dep * 0.54, clearGlassMat);
      sh.position.set(0, h * sy, 0);
      const carton = box(2.4, 4.0, 2.4, std('#f59e0b', { roughness: 0.4 }));
      carton.position.set(w * 0.14, h * sy + 2.3, 0);
      g.add(sh, carton);
    }
  } else if (kind === 'stove') {
    const fz = dep * 0.47;
    const sMat = std(col || '#c8bfae', { metalness: 0.6, roughness: 0.35 });
    addDropDoor(0, h * 0.22, fz, w * 0.96, h * 0.52, 0.9, sMat, metalMat, true, 'oven');
    const rack = box(w * 0.76, 0.35, dep * 0.64, metalMat);
    rack.position.set(0, h * 0.44, 0);
    g.add(rack);
  } else if (kind === 'oven') {
    const fz = dep * 0.46;
    const sMat = std(col || '#3a3f47', { metalness: 0.65, roughness: 0.32 });
    addDropDoor(0, h * 0.51, fz, w * 0.92, h * 0.30, 0.9, sMat, metalMat, true, 'upper oven');
    addDropDoor(0, h * 0.13, fz, w * 0.92, h * 0.30, 0.9, sMat, metalMat, true, 'lower oven');
    for (const sy of [0.24, 0.62]) {
      const rack = box(w * 0.76, 0.35, dep * 0.64, metalMat);
      rack.position.set(0, h * sy, 0);
      g.add(rack);
    }
  } else if (kind === 'dishwash') {
    const fz = dep * 0.46;
    const sMat = std(col || '#c8bfae', { metalness: 0.6, roughness: 0.35 });
    const dDoor = addDropDoor(0, h * 0.08, fz, w * 0.95, h * 0.79, 0.9, sMat, metalMat, false, 'dishwasher');
    const ctrl = box(w * 0.93, h * 0.09, 0.4, darkMat);
    ctrl.position.set(0, h * 0.76, 0.4);
    dDoor.p.add(ctrl);
    const rack = box(w * 0.78, 0.4, dep * 0.64, metalMat);
    rack.position.set(0, h * 0.36, 1.5);
    g.add(rack);
    for (let i = -2; i <= 2; i++) {
      const pl = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 0.35, 10), ceramicMat);
      pl.rotation.z = Math.PI / 2;
      pl.position.set(i * 2.8, h * 0.36 + 2.4, 1.5);
      g.add(pl);
    }
  } else if (kind === 'microwave') {
    const mW = w * 0.74, mH = h * 0.88, mD = dep * 0.54;
    addHingedDoor(-mW * 0.46, mH * 0.52, mD * 0.5, mW * 0.66, mH * 0.82, 0.55, 1, glassMat, metalMat, 'far', 'microwave');
  } else if (kind === 'wardrobe' || kind === 'wardrobeBig') {
    const fz = dep * 0.45;
    const n = kind === 'wardrobeBig' ? 4 : 3;
    const dw = (w * 0.90) / n;
    for (let d = 0; d < n; d++) {
      const dx = (n === 4 ? (-0.36 + d * 0.24) : (-0.31 + d * 0.31)) * w;
      const isRight = (n === 4) ? (d % 2 === 1) : (d === 2);
      const hingeX = isRight ? dx + dw / 2 : dx - dw / 2;
      const dir = isRight ? -1 : 1;
      addHingedDoor(hingeX, h * 0.51, fz, dw * 0.95, h * 0.84, 0.8, dir, woodMat, brassMat, 'far', 'wardrobe door');
      const shirt = box(dw * 0.55, h * 0.28, 1.6, std(['#3b82f6', '#e2e8f0', '#94a3b8', '#c47d52'][d % 4], { roughness: 0.75 }));
      shirt.position.set(dx, h * 0.55, 0);
      g.add(shirt);
    }
  } else if (kind === 'dresser') {
    const fz = dep * 0.44;
    for (const cIdx of [-0.23, 0.23]) {
      for (let row = 0; row < 3; row++) {
        const dy = 0.27 + row * 0.25;
        addDrawer(cIdx * w, dy * h, fz, w * 0.42, h * 0.22, 0.75, woodAltMat, brassMat, 7.5, 'dresser drawer');
      }
    }
  } else if (kind === 'nightstand') {
    addDrawer(0, h * 0.74, dep * 0.43, w * 0.80, h * 0.28, 0.7, woodAltMat, brassMat, 6.5, 'nightstand drawer');
  } else if (kind === 'buffet') {
    const fz = dep * 0.46;
    const cols = [-0.34, -0.11, 0.11, 0.34];
    for (let i = 0; i < 4; i++) {
      const dx = cols[i] * w;
      const dw = w * 0.21;
      const isRight = i % 2 === 1;
      addHingedDoor(isRight ? dx + dw / 2 : dx - dw / 2, h * 0.54, fz, dw, h * 0.72, 0.75, isRight ? -1 : 1, woodAltMat, brassMat, 'far', 'sideboard door');
    }
    const st = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 2.2, 12), ceramicMat);
    st.position.set(0, h * 0.56 + 1.4, 0);
    g.add(st);
  } else if (kind === 'credenza') {
    const fz = dep * 0.435;
    for (let d = 0; d < 3; d++) {
      const dx = (-0.31 + d * 0.31) * w;
      const dw = w * 0.29;
      const isRight = d === 2;
      addHingedDoor(isRight ? dx + dw / 2 : dx - dw / 2, h * 0.50, fz, dw, h * 0.80, 0.75, isRight ? -1 : 1, woodMat, brassMat, 'far', 'credenza door');
    }
  } else if (kind === 'china') {
    const fz = dep * 0.455;
    for (const dx of [-0.28, 0, 0.28]) {
      addDrawer(dx * w, h * 0.18, fz, w * 0.26, h * 0.23, 0.75, woodMat, metalMat, 7.0, 'china drawer');
    }
    addHingedDoor(-w * 0.44, h * 0.65, fz, w * 0.43, h * 0.64, 0.45, 1, clearGlassMat, metalMat, 'far', 'display cabinet door');
    addHingedDoor(w * 0.44, h * 0.65, fz, w * 0.43, h * 0.64, 0.45, -1, clearGlassMat, metalMat, 'far', 'display cabinet door');
  } else if (kind === 'winecab') {
    addHingedDoor(-w * 0.46, h * 0.51, dep * 0.46, w * 0.92, h * 0.88, 0.7, 1, glassMat, metalMat, 'far', 'wine cooler');
  } else if (kind === 'linen') {
    addHingedDoor(-w * 0.44, h * 0.26, dep * 0.44, w * 0.88, h * 0.44, 0.75, 1, woodMat, brassMat, 'far', 'linen cabinet');
    const tw = box(w * 0.56, 2.2, dep * 0.5, ceramicMat);
    tw.position.set(0, h * 0.29 + 1.3, 0);
    g.add(tw);
  } else if (kind === 'filecab') {
    const fcMat = cabMat(doorCol || '#64748b', doorWood);
    for (let r = 0; r < 2; r++) {
      const dy = 0.30 + r * 0.44;
      addDrawer(0, dy * h, dep * 0.44, w * 0.84, h * 0.40, 0.75, fcMat, metalMat, 9.0, 'file drawer', addFoldersInside);
    }
  } else if (kind === 'safe') {
    const sfDoor = addHingedDoor(-w * 0.38, h * 0.52, dep * 0.43, w * 0.76, h * 0.80, 1.0, 1, std('#0f172a', { metalness: 0.7, roughness: 0.3 }), metalMat, 'far', 'safe');
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.0, 0.6, 12), metalMat);
    wheel.rotation.x = Math.PI / 2;
    wheel.position.set(w * 0.48, 0, 0.8);
    sfDoor.p.add(wheel);
    for (let i = -1; i <= 1; i++) {
      const gold = box(3.2, 1.4, 5.2, brassMat);
      gold.position.set(i * 4.2, h * 0.54 + 0.9, 0);
      g.add(gold);
    }
  }

  cullAdd(g, cx, cz, Math.max(w, dep) * 0.5, baseY, 1.2);
}

/* ---------- creatures ---------- */
function addBirds() {
  const bodyMat = std('#e2e8f0', { roughness: 0.9 });
  const wingMat = new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.9, side: THREE.DoubleSide });
  const mkWing = (dir) => {
    const sh = new THREE.Shape();
    sh.moveTo(0, -0.70);
    sh.lineTo(1.8 * dir, -0.42);
    sh.lineTo(4.0 * dir, 0.55);
    sh.lineTo(2.0 * dir, 0.85);
    sh.lineTo(0, 0.65);
    sh.closePath();
    const g = new THREE.ShapeGeometry(sh);
    g.rotateX(-Math.PI / 2);
    return g;
  };
  const lwGeo = mkWing(-1), rwGeo = mkWing(1);
  const tailSh = new THREE.Shape();
  tailSh.moveTo(0, 0.8); tailSh.lineTo(-0.7, 2.2); tailSh.lineTo(0.7, 2.2); tailSh.closePath();
  const tailGeo = new THREE.ShapeGeometry(tailSh); tailGeo.rotateX(-Math.PI / 2);
  const bodyGeo = new THREE.SphereGeometry(0.62, 6, 5);
  bodyGeo.scale(0.85, 0.72, 2.3);
  const beakGeo = new THREE.ConeGeometry(0.22, 0.75, 5);
  beakGeo.rotateX(Math.PI / 2);
  for (let i = 0; i < 6; i++) {
    const b = new THREE.Group();
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    const beak = new THREE.Mesh(beakGeo, wingMat); beak.position.z = 1.65;
    const tail = new THREE.Mesh(tailGeo, wingMat);
    const wl = new THREE.Mesh(lwGeo, wingMat);
    const wr = new THREE.Mesh(rwGeo, wingMat);
    b.add(body, beak, tail, wl, wr);
    group.add(b);
    birds.push({ g: b, wl, wr, r: 230 + i * 42, h: 175 + (i % 3) * 24,
      ph: i * 1.05, sp: (0.05 + (i % 3) * 0.012) * (i % 2 ? 1 : -1) });
  }
}
function addButterflies(spots) {
  const cols = ['#ff8f2b', '#9d65ff', '#ffd166', '#67d4f2', '#f78fb3', '#a3e635'];
  // Shared lobed butterfly wing silhouette lying flat in XZ so Z-rotation flaps wings upward & downward
  const wingGeo = new THREE.ShapeGeometry(new THREE.Shape()
    .moveTo(0, -0.55)
    .bezierCurveTo(0.55, -0.75, 1.35, -0.25, 1.45, 0.35)
    .bezierCurveTo(1.50, 0.85, 0.85, 1.05, 0.25, 0.65)
    .bezierCurveTo(0.85, 0.55, 1.15, 0.15, 0.95, -0.45)
    .bezierCurveTo(0.75, -0.95, 0.20, -0.95, 0, -0.55));
  wingGeo.rotateX(-Math.PI / 2);
  const bodyGeo = new THREE.BoxGeometry(0.22, 0.20, 1.45);
  const bodyMat = std('#1e1b18', { roughness: 0.7 });
  const beeBodyMat = std('#eab308', { roughness: 0.6 });
  const beeWingMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', transparent: true, opacity: 0.55, side: THREE.DoubleSide });
  const beeWingGeo = new THREE.PlaneGeometry(0.75, 0.45);
  beeWingGeo.rotateX(-Math.PI / 2);

  const count = Math.min(10, spots.length * 2);
  for (let i = 0; i < count; i++) {
    const sp = spots[i % spots.length];
    const isBee = i % 3 === 2;
    const b = new THREE.Group();
    if (isBee) {
      const bod = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.32, 0.70), beeBodyMat);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.34, 0.24), bodyMat);
      const wl = new THREE.Mesh(beeWingGeo, beeWingMat); wl.position.set(-0.36, 0.12, 0);
      const wr = wl.clone(); wr.position.set(0.36, 0.12, 0); wr.scale.x = -1;
      b.add(bod, stripe, wl, wr);
      flies.push({ g: b, wl, wr, ax: sp.x, az: sp.z, ph: i * 1.9, wph: i * 2.5, r: 9, yBase: 17, speed: 0.95, flapSp: 32, lx: sp.x, lz: sp.z });
    } else {
      const wm = new THREE.MeshStandardMaterial({ color: cols[i % cols.length], side: THREE.DoubleSide, roughness: 0.55 });
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      const wr = new THREE.Mesh(wingGeo, wm);
      const wl = wr.clone(); wl.scale.x = -1;
      b.add(body, wl, wr);
      flies.push({ g: b, wl, wr, ax: sp.x, az: sp.z, ph: i * 1.7, wph: i * 2.3, r: 15, yBase: 20, speed: 0.45, flapSp: 15, lx: sp.x, lz: sp.z });
    }
    group.add(b);
  }
}
/* ---------- the dog ---------- */
function addDog(home) {
  const fur = std('#a8763e'), dark = std('#7d5527'), pink = std('#d98a8a');
  const g = new THREE.Group();
  const body = box(9, 7, 16, fur); body.position.y = 8.5;
  const chest = box(8.5, 6, 5, fur); chest.position.set(0, 8, 7);
  const head = new THREE.Group();
  const skull = box(6, 5.5, 6, fur);
  const snout = box(3.5, 3, 4, dark); snout.position.set(0, -1, 4.5);
  const nose = box(1.6, 1.4, 1, new THREE.MeshBasicMaterial({ color: 0x1a1512 }));
  nose.position.set(0, -0.8, 6.6);
  const eL = new THREE.Mesh(new THREE.ConeGeometry(1.4, 3, 4), dark);
  eL.position.set(-2, 3.4, -0.5); eL.rotation.z = 0.25;
  const eR = eL.clone(); eR.position.x = 2; eR.rotation.z = -0.25;
  const tongue = box(1.4, 0.5, 2.5, pink); tongue.position.set(0, -2.2, 5); tongue.visible = false;
  head.add(skull, snout, nose, eL, eR, tongue);
  head.position.set(0, 12, 9.5);
  const legs = [];
  for (const [lx, lz] of [[-3, 5.5], [3, 5.5], [-3, -5.5], [3, -5.5]]) {
    const leg = box(2.2, 6.5, 2.2, dark);
    leg.geometry.translate(0, -3.25, 0);            // pivot at hip
    leg.position.set(lx, 6.5, lz);
    g.add(leg); legs.push(leg);
  }
  const tail = box(1.5, 1.5, 6, dark);
  tail.geometry.translate(0, 0, -3);
  tail.position.set(0, 10.5, -8); tail.rotation.x = 0.7;
  g.add(body, chest, head, tail);
  g.position.set(home.x, 0, home.z);
  group.add(g);
  dog = { g, head, legs, tail, tongue, home,
    x: home.x, z: home.z, tx: home.x, tz: home.z,
    state: 'idle', t: 2 + Math.random() * 3, yaw: 0, napUntil: 0 };
}
/* tiny circle-vs-box step — same colliders as the player, so the dog
   can't ghost through walls/furniture (doors block it too)          */
function dogStep(nx, nz) {
  const R = 5;
  for (const b of (HP.world3d.colliders || [])) {
    if (nx < b.x0 - R || nx > b.x1 + R || nz < b.z0 - R || nz > b.z1 + R) continue;
    if (b.y0 > 26) continue;                      // above dog height
    const lx = Math.max(b.x0, Math.min(nx, b.x1)), lz = Math.max(b.z0, Math.min(nz, b.z1));
    const dx = nx - lx, dz = nz - lz, d2 = dx * dx + dz * dz;
    if (d2 >= R * R) continue;
    if (d2 > 1e-6) { const d = Math.sqrt(d2); nx = lx + dx / d * R; nz = lz + dz / d * R; }
    else {
      const exL = nx - b.x0 + R, exR = b.x1 - nx + R, exT = nz - b.z0 + R, exB = b.z1 - nz + R;
      const m = Math.min(exL, exR, exT, exB);
      if (m === exL) nx = b.x0 - R; else if (m === exR) nx = b.x1 + R;
      else if (m === exT) nz = b.z0 - R; else nz = b.z1 + R;
    }
  }
  /* the dog doesn't swim — pool water reads as an obstacle           */
  for (const a of (HP.world3d.waterAreas || [])) {
    if (nx > a.x0 - R && nx < a.x1 + R && nz > a.z0 - R && nz < a.z1 + R) {
      const dl = nx - a.x0 + R, dr = a.x1 - nx + R, dtp = nz - a.z0 + R, db = a.z1 - nz + R;
      const m = Math.min(dl, dr, dtp, db);
      if (m === dl) nx = a.x0 - R; else if (m === dr) nx = a.x1 + R;
      else if (m === dtp) nz = a.z0 - R; else nz = a.z1 + R;
    }
  }
  for (const gd of (HP.world3d.garageDoors || [])) {
    if (gd.open > 0.5 || !gd.box) continue;
    const b = gd.box;
    if (nx > b.x0 - R && nx < b.x1 + R && nz > b.z0 - R && nz < b.z1 + R) {
      if ((b.x1 - b.x0) >= (b.z1 - b.z0)) nz = nz < gd.cz ? b.z0 - R : b.z1 + R;
      else nx = nx < gd.cx ? b.x0 - R : b.x1 + R;
    }
  }
  return [nx, nz];
}
/* closed door leaves also block the dog */
function dogDoorBlock(nx, nz) {
  const R = 5;
  for (const d of (HP.world3d.doorPivots || [])) {
    if (d.window || d.open > 0.5) continue;
    const a = d.a;
    if (nx > a.x0 - R && nx < a.x1 + R && nz > a.z0 - R && nz < a.z1 + R) {
      if (a.d === 'h') nz = nz < a.cz ? a.z0 - R : a.z1 + R;
      else nx = nx < a.cx ? a.x0 - R : a.x1 + R;
    }
  }
  for (const gd of (HP.world3d.garageDoors || [])) {
    if (gd.open > 0.5 || !gd.box) continue;
    const b = gd.box;
    if (nx > b.x0 - R && nx < b.x1 + R && nz > b.z0 - R && nz < b.z1 + R) {
      if ((b.x1 - b.x0) >= (b.z1 - b.z0)) nz = nz < gd.cz ? b.z0 - R : b.z1 + R;
      else nx = nx < gd.cx ? b.x0 - R : b.x1 + R;
    }
  }
  return [nx, nz];
}
function dogTick(dt, t, s, cam) {
  if (!dog) return;
  const px = cam ? cam.x : 1e9, pz = cam ? cam.z : 1e9;
  const dp = Math.hypot(px - dog.x, pz - dog.z);
  const night = (s && s.night) || 0;
  /* state */
  dog.t -= dt;
  if (dog.state === 'nap') {
    if (night < 0.4 && dog.t <= 0) { dog.state = 'idle'; dog.t = 1; }
  } else if (dp < 120 && dog.state !== 'follow') {          // see the player → join
    dog.state = 'follow'; dog.t = 20;
  } else if (dog.state === 'follow' && (dp > 220 || dog.t <= 0)) {
    dog.state = 'idle'; dog.t = 0;
  } else if (dog.state === 'idle' && dog.t <= 0) {
    /* night → nap at the dog house; day → wander or nap sometimes    */
    if (night > 0.5 || Math.random() < 0.2) {
      dog.state = 'gonap'; dog.tx = dog.home.x; dog.tz = dog.home.z;
    } else {
      dog.state = 'walk';
      dog.tx = dog.home.x + (Math.random() - 0.5) * 420;
      dog.tz = dog.home.z + (Math.random() - 0.5) * 420;
    }
  } else if (dog.state === 'walk' || dog.state === 'gonap' || dog.state === 'follow') {
    /* steer */
    if (dog.state === 'follow') { dog.tx = px; dog.tz = pz; }
    const dx = dog.tx - dog.x, dz = dog.tz - dog.z, dist = Math.hypot(dx, dz);
    const arrive = dog.state === 'follow' ? 26 : 12;
    if (dist < arrive) {
      if (dog.state === 'gonap') { dog.state = 'nap'; dog.t = 14 + Math.random() * 20; }
      else if (dog.state === 'walk') { dog.state = 'idle'; dog.t = 1.5 + Math.random() * 4; }
      /* follow: just stand and look at the player                    */
    } else {
      const sp = dog.state === 'follow' ? 120 : 55;         // hurry to catch up!
      let nx = dog.x + dx / dist * sp * dt, nz = dog.z + dz / dist * sp * dt;
      [nx, nz] = dogStep(nx, nz); [nx, nz] = dogDoorBlock(nx, nz);
      const moved = Math.hypot(nx - dog.x, nz - dog.z);
      dog.x = nx; dog.z = nz;
      dog.yaw = Math.atan2(dx, dz);
      /* stuck → give up on this target                               */
      if (moved < sp * dt * 0.2) {
        if (dog.state === 'follow') { dog.state = 'idle'; dog.t = 0; }
        else { dog.state = 'idle'; dog.t = 1 + Math.random() * 2; }
      }
    }
  }
  /* pose */
  const walking = dog.state === 'walk' || dog.state === 'gonap' ||
    (dog.state === 'follow' && Math.hypot(dog.tx - dog.x, dog.tz - dog.z) > 26);
  const napping = dog.state === 'nap';
  const g = dog.g;
  g.position.set(dog.x, napping ? -1.5 : 0, dog.z);
  if (!napping) g.rotation.y += (((dog.yaw - g.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * Math.min(1, dt * 8);
  g.rotation.z = napping ? 0.5 : g.rotation.z * 0.9;
  for (let i = 0; i < 4; i++) {
    const ph = walking ? t * 11 + (i % 2 ? Math.PI : 0) : 0;
    dog.legs[i].rotation.x = walking ? Math.sin(ph) * 0.55 : 0;
    dog.legs[i].scale.y = napping ? 0.35 : 1;
  }
  /* tail wag: excited when following or being approached             */
  dog.tail.rotation.y = (dog.state === 'follow' || dp < 60) ? Math.sin(t * 14) * 0.5 : Math.sin(t * 4) * 0.15;
  /* head looks at the player when close, down when napping           */
  const wantY = dp < 150 ? Math.atan2(px - dog.x, pz - dog.z) - g.rotation.y : 0;
  dog.head.rotation.y += (((wantY + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * Math.min(1, dt * 5);
  dog.head.rotation.x = napping ? 0.5 : (dp < 60 ? -0.15 : 0);
  dog.tongue.visible = dog.state === 'follow' && dp < 60;
}
function addFireflies() {
  const n = 22, pos = new Float32Array(n * 3);
  fireflySeed = [];
  const gw = (HP.GRID_W || 62) * C(), gh = (HP.GRID_H || 40) * C();
  for (let i = 0; i < n; i++) {
    const x = (0.05 + Math.random() * 0.90) * gw, z = (0.05 + Math.random() * 0.90) * gh;
    fireflySeed.push({ x, z, ph: Math.random() * 9, sp: 0.3 + Math.random() * 0.5 });
    pos[i * 3] = x; pos[i * 3 + 1] = 10 + Math.random() * 14; pos[i * 3 + 2] = z;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  let map = null;
  try {
    const cv = document.createElement('canvas'); cv.width = cv.height = 32;
    const cx2 = cv.getContext && cv.getContext('2d');
    if (cx2) {
      const gr = cx2.createRadialGradient(16, 16, 0, 16, 16, 16);
      gr.addColorStop(0, 'rgba(255,240,160,1)'); gr.addColorStop(0.4, 'rgba(200,220,90,.6)');
      gr.addColorStop(1, 'rgba(200,220,90,0)');
      cx2.fillStyle = gr; cx2.fillRect(0, 0, 32, 32);
      map = new THREE.CanvasTexture(cv);
    }
  } catch (_) {}
  fireflies = new THREE.Points(geo, new THREE.PointsMaterial({
    size: 4, map, color: 0xf0e68c, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true }));
  fireflies.visible = false;
  group.add(fireflies);
}

/* ---------- build ---------- */
/* entries: [{it, f(ootprint px cells), h(px height), hangs}] — all
   furniture, hung pieces included (clock lives on the wall)        */
L.build = function (g, entries) {
  group = g;
  spinners.length = clockHands.length = fish.length = fires.length =
    screens.length = lampBulbs.length = birds.length = flies.length = shoeCabinets.length = openables.length = 0;
  fireflies = null; fireflySeed = null;
  L.interactables = [];
  L.openableRoots = [];
  const hi = HP.graphics3d && HP.graphics3d.tier !== 'low';
  const spots = [];
  L.ambience = { water: [], fire: [], fan: [] };
  let dogHome = null, dogHomePriority = 0;
  const allLevels = (HP.state && HP.state.levels && HP.state.levels.length) ? HP.state.levels : [HP.cur()];
  const envCache = new Map();
  const getLvlInfo = (it) => {
    const lIdx = (it && it._levelIdx !== undefined) ? it._levelIdx : ((HP.state && HP.state.level) || 0);
    const itemLvl = (allLevels && allLevels[lIdx]) || (HP.cur && HP.cur()) || null;
    const itemWalls = (itemLvl && itemLvl.walls) || {};
    if (!envCache.has(lIdx)) {
      let ge = null;
      if (HP.state && HP.computeRegions && itemLvl) {
        try {
          const cr = HP.computeRegions(itemLvl);
          if (cr && cr.regionOf && cr.regions) {
            ge = {
              C: C(),
              rAt: (x, y) => (x < 0 || y < 0 || x >= HP.GRID_W || y >= HP.GRID_H) ? -1 : cr.regionOf[y * HP.GRID_W + x],
              rsz: id => id >= 0 && cr.regions[id] ? cr.regions[id].cells.length : 1e9
            };
          }
        } catch (err) {}
      }
      envCache.set(lIdx, ge);
    }
    return { itemLvl, itemWalls, geomEnv: envCache.get(lIdx) };
  };
  for (const e of entries) {
    const it = e.it, f = e.f;
    const bY = e.baseY !== undefined ? e.baseY : (it._baseY || 0);
    const { itemWalls: lvlWalls, geomEnv } = getLvlInfo(it);
    const cx = (f.x + f.w / 2) * C(), cz = (f.y + f.h / 2) * C();
    const t = it.type.toLowerCase();
    const w = Math.max(3, f.w * C() - 3);
    const dep = Math.max(3, f.h * C() - 3);
    if (/ceilingfan/.test(t)) { addFan(cx, cz, bY); L.ambience.fan.push({ x: cx, y: bY, z: cz }); }
    else if (/clock|^clk/.test(t)) {
      /* hung clocks face out of the wall they hang on */
      const isHung = (HP.state && HP.itemDef(it.type).hangs) || it.hang;
      const hang = it.hang || (HP.state && isHung &&
        HP.hangSide(it.type, it.x, it.y, it.rot || 0, { w: it.w || f.w, h: it.h || f.h }, lvlWalls));
      const rot = hang === 'n' ? 0 : hang === 's' ? 2 :
        hang === 'w' ? 3 : hang === 'e' ? 1 : it.rot || 0;
      if (hang) {
        const IN = HP.geom3d && HP.geom3d.wallInset ? HP.geom3d.wallInset(hang, f, lvlWalls, geomEnv) : 7.0;
        let mx = cx, mz = cz;
        if (hang === 'n') mz = f.y * C() + IN;
        else if (hang === 's') mz = (f.y + f.h) * C() - IN;
        else if (hang === 'w') mx = f.x * C() + IN;
        else if (hang === 'e') mx = (f.x + f.w) * C() - IN;
        addClock(mx, mz, rot, w, 0.4, true, undefined, bY);
      } else {
        const def = HP.itemDef ? HP.itemDef(it.type) : null;
        const unrotW = Math.max(3, ((it.w || (def && def.w) || 1)) * C() - 3);
        const unrotH = Math.max(3, ((it.h || (def && def.h) || 1)) * C() - 3);
        const isGrand = /^clock$|clkgrand|grandfather/i.test(t);
        const dialRadius = isGrand ? Math.min(unrotW * 0.20, 4.2) : Math.min(unrotW, 26) * 0.42;
        const dialOffset = isGrand ? unrotH * 0.235 : unrotH * 0.275 + 0.3;
        addClock(cx, cz, it.rot || 0, unrotW, dialOffset, false, dialRadius, bY, isGrand ? 44.7 : undefined);
      }
    }
    else if (/walltv|sconce|wallswitch|wallcab|mirrorcab/.test(t)) {
      /* wall-mounted screen / sconce / switch / cabinets — mount on the wall face */
      const hang = it.hang || (HP.state && HP.hangSide(it.type, it.x, it.y,
        it.rot || 0, { w: it.w || f.w, h: it.h || f.h }, lvlWalls));
      const rot = hang === 'n' ? 0 : hang === 's' ? 2 :
        hang === 'w' ? 3 : hang === 'e' ? 1 : it.rot || 0;
      const IN = HP.geom3d && HP.geom3d.wallInset ? HP.geom3d.wallInset(hang, f, lvlWalls, geomEnv) : 7.0;
      let mx = cx, mz = cz;
      if (hang === 'n') mz = f.y * C() + IN;
      else if (hang === 's') mz = (f.y + f.h) * C() - IN;
      else if (hang === 'w') mx = f.x * C() + IN;
      else if (hang === 'e') mx = (f.x + f.w) * C() - IN;
      if (/walltv/.test(t)) addScreen(mx, mz, rot, 47.6, 26.4, 2.52, 42.0, bY);
      else if (/wallswitch/.test(t)) addWallSwitch(mx, mz, rot, it, bY);
      else if (/wallcab|mirrorcab/.test(t)) {
        const def = HP.itemDef ? HP.itemDef(it.type) : null;
        const unrotW = Math.max(4, (hang === 'w' || hang === 'e' ? f.h : f.w) * C() - 3);
        const col = resolveItemColor(it, def, '#c8bfae');
        const isMirror = /mirrorcab/.test(t);
        const wcH = isMirror ? 20 : (HP.wallCabLayout ? HP.wallCabLayout(it).hCab : 22);
        addOpenable(mx, mz, rot, unrotW, 10, wcH, col, it, bY, isMirror ? 'mirrorcab' : 'wallcab');
      }
      else {
        const def = HP.itemDef ? HP.itemDef(it.type) : null;
        const lt = HP.getLampLightTransform ? HP.getLampLightTransform(it, def, f, C(), lvlWalls, geomEnv) : null;
        if (lt) addLampBulb(lt.x, lt.y, lt.z, it, lt);
        else addLampBulb(mx, bY + 38, mz, it);
      }
    }
    else if (/aquarium/.test(t)) addFish(cx, cz, w, dep, bY + e.h * 0.73);
    else if (/fireplace/.test(t)) { addFire(cx, cz, it.rot || 0, dep, e.h, bY, it); L.ambience.fire.push({ x: cx, y: bY, z: cz }); }
    else if (/pool$|pond|jacuzzi|hottub/.test(t)) L.ambience.water.push({ x: cx, y: bY, z: cz });
    else if (/tvwall/.test(t)) {
      const def = HP.itemDef ? HP.itemDef(it.type) : null;
      let cw = Math.max(3, (it.w || (def && def.w) || 5) * C() - 3);
      let cd = Math.max(3, (it.h || (def && def.h) || 1) * C() - 3);
      let mx = cx, mz = cz;
      if (HP.geom3d && HP.geom3d.floorClearance) {
        const cl = HP.geom3d.floorClearance(f, lvlWalls, geomEnv, cw, cd, it.rot || 0);
        mx += cl.dx; mz += cl.dz; cw = cl.w; cd = cl.d;
      }
      const ch = e.h || 52;
      addScreen(mx, mz, it.rot || 0, 0.77 * cw, 0.47 * ch, -0.35 * cd + 0.25, 0.64 * ch, bY);
    }
    else if (/tvstand|media.*console/.test(t)) {
      const def = HP.itemDef ? HP.itemDef(it.type) : null;
      let cw = Math.max(3, (it.w || (def && def.w) || 3) * C() - 3);
      let cd = Math.max(3, (it.h || (def && def.h) || 1) * C() - 3);
      let mx = cx, mz = cz;
      if (HP.geom3d && HP.geom3d.floorClearance) {
        const cl = HP.geom3d.floorClearance(f, lvlWalls, geomEnv, cw, cd, it.rot || 0);
        mx += cl.dx; mz += cl.dz; cw = cl.w; cd = cl.d;
      }
      const ch = e.h || 36;
      addScreen(mx, mz, it.rot || 0, 0.395 * cw, 0.495 * ch, -0.020 * cd + 0.35, 0.70 * ch, bY);
    }
    else if (/^shoecab$/i.test(t)) {
      const def = HP.itemDef ? HP.itemDef(it.type) : null;
      const unrotW = Math.max(3, (it.w || (def && def.w) || 2) * C() - 3);
      const unrotDep = Math.max(3, (it.h || (def && def.h) || 1) * C() - 3);
      const col = (it.colors && it.colors[0]) || (def && def.colors && def.colors[0]) || '#8a6844';
      addShoeCabinet(cx, cz, it.rot || 0, unrotW, unrotDep, e.h || 32, col, it, bY);
    }
    else if (/^(counter3|counter|island|ksink|pantry|fridgexl|fridge|stove|oven|dishwash|microwave|wardrobebig|wardrobe|dresser|nightstand|buffet|credenza|china|winecab|linen|filecab|safe)$/i.test(t)) {
      const def = HP.itemDef ? HP.itemDef(it.type) : null;
      let cw = Math.max(3, (it.w || (def && def.w) || 2) * C() - 3);
      let cd = Math.max(3, (it.h || (def && def.h) || 1) * C() - 3);
      let mx = cx, mz = cz;
      if (!def?.onTop && HP.geom3d && HP.geom3d.floorClearance) {
        const cl = HP.geom3d.floorClearance(f, lvlWalls, geomEnv, cw, cd, it.rot || 0);
        mx += cl.dx; mz += cl.dz; cw = cl.w; cd = cl.d;
      }
      const col = resolveItemColor(it, def, '#c8bfae');
      const kind = /counter3/i.test(t) ? 'counter3'
        : /counter/i.test(t) ? 'counter'
        : /island/i.test(t) ? 'island'
        : /ksink/i.test(t) ? 'ksink'
        : /pantry/i.test(t) ? 'pantry'
        : /fridgexl/i.test(t) ? 'fridgeXL'
        : /fridge/i.test(t) ? 'fridge'
        : /^oven$/i.test(t) ? 'oven'
        : /stove/i.test(t) ? 'stove'
        : /dishwash/i.test(t) ? 'dishwash'
        : /microwave/i.test(t) ? 'microwave'
        : /wardrobebig/i.test(t) ? 'wardrobeBig'
        : /wardrobe/i.test(t) ? 'wardrobe'
        : /dresser/i.test(t) ? 'dresser'
        : /nightstand/i.test(t) ? 'nightstand'
        : /buffet/i.test(t) ? 'buffet'
        : /credenza/i.test(t) ? 'credenza'
        : /china/i.test(t) ? 'china'
        : /winecab/i.test(t) ? 'winecab'
        : /linen/i.test(t) ? 'linen'
        : /filecab/i.test(t) ? 'filecab'
        : 'safe';
      addOpenable(mx, mz, it.rot || 0, cw, cd, e.h || 25, col, it, bY, kind);
    }
    else if ((HP.isCeilingLight && HP.isCeilingLight(it)) || /lamp|torch|candle|lantern|light/i.test(t)) {
      const def = HP.itemDef ? HP.itemDef(it.type) : null;
      const lt = HP.getLampLightTransform ? HP.getLampLightTransform(it, def, f, C(), lvlWalls, geomEnv) : null;
      if (lt) {
        addLampBulb(lt.x, lt.y, lt.z, it, lt);
      } else {
        const bulbY = bY + (/torch/i.test(t) ? 30 : (/nightlight/i.test(t) ? 6 : Math.max(12, e.h * 0.8)));
        addLampBulb(cx, bulbY, cz, it);
      }
    }
    if (hi && /flower|planter|veggie|tomato|seedling|rose/i.test(t)) spots.push({ x: cx, z: cz });
    if (bY < 20 && (/doghouse|kennel/.test(t) || /petbed/.test(t))) {
      const prio = /doghouse|kennel/.test(t) ? 2 : 1;
      if (prio >= dogHomePriority) {
        dogHomePriority = prio;
        dogHome = { x: cx, z: cz + (f.h * C()) / 2 + 14 };
      }
    }
  }
  if (hi) {
    addBirds();
    addButterflies(spots.slice(0, 6));
  }
  addFireflies();
  /* the dog — lives at the dog house, else wanders the yard          */
  dog = null;
  if (HP.world3d) {
    const rawHome = dogHome || { x: HP.GRID_W * C() / 2, z: HP.GRID_H * C() * 0.75 };
    const [sx, sz] = HP.world3d.colliders ? dogStep(rawHome.x, rawHome.z) : [rawHome.x, rawHome.z];
    addDog({ x: sx, z: sz });
  }
};

/* ---------- per-frame ---------- */
const _v = new THREE.Vector3();
L.tick = function (dt, t, s, cam) {
  if (!group) return;
  for (const o of spinners) o.obj.rotation.y += dt * o.speed;
  const hour = s.hour !== undefined ? s.hour : (HP.world3d.time ? HP.world3d.time.hour : 12);
  for (const ch of clockHands) {
    const hFrac = (hour % 12) / 12, mFrac = (hour % 1);
    ch.hour.rotation.z = -hFrac * Math.PI * 2;
    ch.minute.rotation.z = -mFrac * Math.PI * 2;
    if (ch.second) {
      const sFrac = (t % 60) / 60;
      ch.second.rotation.z = -sFrac * Math.PI * 2;
    }
  }
  for (const f of fish) {
    const a = t * f.sp + f.ph;
    const px = f.cx + Math.cos(a) * f.rx;
    const pz = f.cz + Math.sin(a) * f.rz;
    f.mesh.position.set(px, f.y + Math.sin(t * 1.5 + f.ph) * 1.0, pz);
    const dx = -Math.sin(a) * f.rx;
    const dz = Math.cos(a) * f.rz;
    f.mesh.rotation.y = Math.atan2(-dz, dx);
    if (f.tail) f.tail.rotation.y = Math.sin(t * 9 * f.sp + f.ph) * 0.45;
  }
  for (const f of fires) {
    if (f.light) f.light.intensity = f.on ? 0.65 + Math.sin(t * 11 + f.x) * 0.15 + Math.sin(t * 23) * 0.08 : 0;
    if (f.lightSrc) {
      f.lightSrc.on = f.on;
      f.lightSrc.power = f.on ? 0.85 + Math.sin(t * 11 + f.x) * 0.12 : 0;
    }
    for (let i = 0; i < f.cones.length; i++) {
      const c = f.cones[i];
      c.visible = f.on;
      if (f.on) c.scale.y = 0.8 + Math.abs(Math.sin(t * (7 + i * 3) + i)) * 0.5;
    }
  }
  for (const sc of screens) {
    applyTvScreenState(sc, t);
  }
  const night = s.night || 0;
  for (const lp of lampBulbs) {
    if (lp.src) lp.src.on = lp.on;
    const isCeil = !!(lp.it && HP.isCeilingLight && HP.isCeilingLight(lp.it));
    const hasSw = !!(lp.it && HP.lightSwitches && HP.lightSwitches(lp.it).length);
    const vis = lp.on && (night > 0.15 || isCeil || hasSw);
    lp.mesh.visible = vis;
    if (lp.shadeMesh) lp.shadeMesh.visible = vis;
  }
  for (const sc of shoeCabinets) {
    const target = sc.open ? 1 : 0;
    if (Math.abs(target - sc.curOpen) > 0.001) {
      sc.curOpen += (target - sc.curOpen) * Math.min(1, dt * 8);
      if (Math.abs(target - sc.curOpen) <= 0.001) sc.curOpen = target;
      const tilt = sc.curOpen * 1.16;
      for (const p of sc.pivots) {
        p.rotation.x = tilt;
      }
      if (sc.inners) {
        const vis = sc.curOpen > 0.01;
        for (const inn of sc.inners) inn.visible = vis;
      }
    }
  }
  for (const op of openables) {
    const target = op.open ? 1 : 0;
    if (Math.abs(target - op.curOpen) > 0.001) {
      op.curOpen += (target - op.curOpen) * Math.min(1, dt * 8);
      if (Math.abs(target - op.curOpen) <= 0.001) op.curOpen = target;
      for (const part of op.parts) {
        if (part.axis === 'y') part.pivot.rotation.y = op.curOpen * part.amount;
        else if (part.axis === 'x') part.pivot.rotation.x = op.curOpen * part.amount;
        else if (part.axis === 'z') part.pivot.position.z = part.basePos + op.curOpen * part.amount;
      }
      if (op.inners) {
        const vis = op.curOpen > 0.01;
        for (const inn of op.inners) inn.visible = vis;
      }
    }
  }
  /* creatures */
  const camX = cam ? cam.x : 0, camZ = cam ? cam.z : 0;
  if (birds.length) {
    const show = (s.day || 0) > 0.2;
    for (const b of birds) {
      b.g.visible = show;
      if (!show) continue;
      const a = t * b.sp + b.ph;
      b.g.position.set(camX + Math.cos(a) * b.r, b.h + Math.sin(t * 0.4 + b.ph) * 4,
        camZ + Math.sin(a) * b.r);
      b.g.rotation.y = -a + (b.sp > 0 ? 0 : Math.PI);
      b.g.rotation.z = b.sp > 0 ? 0.14 : -0.14;
      const flap = Math.sin(t * 7.5 + b.ph) * 0.42 - 0.12;
      b.wl.rotation.z = flap; b.wr.rotation.z = -flap;
    }
  }
  for (const f of flies) {
    const show = (s.day || 0) > 0.25;
    f.g.visible = show;
    if (!show) continue;
    const a = t * f.speed + f.wph;
    const nx = f.ax + Math.cos(a) * f.r + Math.sin(t * 1.4 + f.ph) * 5;
    const nz = f.az + Math.sin(a * 1.35) * (f.r * 0.72) + Math.cos(t * 1.1 + f.ph) * 4;
    const ny = f.yBase + Math.sin(t * 2.1 + f.ph) * 4.5;
    const dx = nx - f.lx, dz = nz - f.lz;
    if (dx * dx + dz * dz > 1e-6) f.g.rotation.y = Math.atan2(dx, dz);
    f.lx = nx; f.lz = nz;
    f.g.position.set(nx, ny, nz);
    const flap = Math.sin(t * f.flapSp + f.ph) * 0.95;
    f.wl.rotation.z = -flap; f.wr.rotation.z = flap;
  }
  if (fireflies) {
    fireflies.visible = night > 0.25;
    if (fireflies.visible) {
      const p = fireflies.geometry.attributes.position;
      for (let i = 0; i < fireflySeed.length; i++) {
        const sd = fireflySeed[i];
        p.array[i * 3] = sd.x + Math.sin(t * sd.sp + sd.ph) * 12;
        p.array[i * 3 + 1] = 10 + Math.sin(t * 0.6 + sd.ph * 2) * 5;
        p.array[i * 3 + 2] = sd.z + Math.cos(t * sd.sp * 0.8 + sd.ph) * 12;
      }
      p.needsUpdate = true;
      fireflies.material.opacity = 0.55 + Math.sin(t * 3) * 0.3;
    }
  }
  dogTick(dt, t, s, cam);
};

/* ---------- E interaction ---------- */
L.label = function (g2) {
  if (g2.kind === 'shoecab') {
    return (g2.ref.open ? 'close ' : 'open ') + 'shoe cabinet';
  }
  if (g2.kind === 'openable') {
    return (g2.ref.open ? 'close ' : 'open ') + g2.ref.label;
  }
  if (g2.kind === 'switch') {
    const linked = (HP.switchLinks && g2.ref.it) ? HP.switchLinks(g2.ref.it) : [];
    if (!linked.length) return 'light switch (no lights linked)';
    const n = linked.length;
    return (g2.ref.on ? 'turn off ' : 'turn on ') + (n === 1 ? 'light' : n + ' lights');
  }
  const on = g2.kind === 'tv' ? g2.ref.on : g2.ref.on;
  const name = g2.kind === 'lamp' ? 'lamp' : g2.kind === 'tv' ? 'TV' : 'fireplace';
  return (on ? 'turn off ' : 'turn on ') + name;
};
L.toggle = function (g2) {
  const r = g2.ref;
  if (g2.kind === 'shoecab') {
    r.open = !r.open;
    if (r.it) r.it.open = r.open;
    if (HP.sound3d && HP.sound3d.door) HP.sound3d.door(r.open);
    return;
  }
  if (g2.kind === 'openable') {
    r.open = !r.open;
    if (r.it) {
      if (!r.it._openParts) r.it._openParts = {};
      r.it._openParts[r.idx] = r.open;
    }
    if (HP.sound3d && HP.sound3d.door) HP.sound3d.door(r.open);
    return;
  }
  if (g2.kind === 'switch') {
    r.on = !r.on;
    if (r.it) r.it.on = r.on;
    if (r.paddle) r.paddle.rotation.x = r.on ? -0.22 : 0.22;
    if (r.led) r.led.visible = r.on;
    if (HP.sound3d && HP.sound3d.lightSwitch) HP.sound3d.lightSwitch(r.on);
    const linked = (HP.switchLinks && r.it) ? HP.switchLinks(r.it) : [];
    const ids = new Set(linked.map(l => l.id));
    for (const lt of linked) lt.on = r.on;
    for (const s of (HP.world3d.lamps || [])) {
      if (s.id !== undefined && ids.has(s.id)) {
        s.on = r.on;
        if (s.it) s.it.on = r.on;
      }
    }
    for (const lb of lampBulbs) {
      if (lb.it && lb.it.id !== undefined && ids.has(lb.it.id)) {
        lb.on = r.on;
        if (lb.mesh) lb.mesh.visible = r.on;
        if (lb.src) lb.src.on = r.on;
        if (lb.it) lb.it.on = r.on;
      }
    }
    if (HP.world3d && HP.world3d.syncLamps) HP.world3d.syncLamps();
    if (HP.saveState) HP.saveState();
    return;
  }
  r.on = !r.on;
  if (g2.kind === 'fire') {
    if (r.light) r.light.intensity = r.on ? 1 : 0;
    if (r.lightSrc) r.lightSrc.on = r.on;
    if (r.cones) for (const c of r.cones) c.visible = r.on;
    if (HP.world3d && HP.world3d.syncLamps) HP.world3d.syncLamps();
  } else if (g2.kind === 'lamp') {
    if (r.it) r.it.on = r.on;
    if (r.src) {
      r.src.on = r.on;
      if (r.src.it) r.src.it.on = r.on;
    }
    if (r.mesh) r.mesh.visible = r.on;
    for (const s of (HP.world3d.lamps || [])) {
      if (s === r.src || (r.it && r.it.id !== undefined && s.id === r.it.id)) {
        s.on = r.on;
        if (s.it) s.it.on = r.on;
      }
    }
    for (const lb of lampBulbs) {
      if (lb === r || (r.it && r.it.id !== undefined && lb.it && lb.it.id === r.it.id)) {
        lb.on = r.on;
        if (lb.mesh) lb.mesh.visible = r.on;
        if (lb.src) lb.src.on = r.on;
        if (lb.it) lb.it.on = r.on;
      }
    }
    if (!r.on && HP.world3d && HP.world3d.turnOffLamp) HP.world3d.turnOffLamp(r);
    if (HP.world3d && HP.world3d.syncLamps) HP.world3d.syncLamps();
  } else if (g2.kind === 'tv') {
    applyTvScreenState(r, performance.now ? performance.now() / 1000 : 0);
  }
};
})();
