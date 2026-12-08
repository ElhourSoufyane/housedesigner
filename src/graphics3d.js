/* Shared, bounded textures and adaptive rendering. No external asset service. */
window.HP = window.HP || {};
(function () {
const G = HP.graphics3d = {};
/* lite = cheap Lambert shading, no shadows/IBL (phones, weak iGPUs).
   far = draw distance (px) for small furniture; big items always draw. */
const presets = G.presets = {
  low: { label: 'Low', dpr: 0.85, mobileDpr: 1.0, texture: 128, anisotropy: 1, detail: false,
         lite: true, shadow: 0, shadowRadius: 0, env: false, far: 520, lamps: 3 },
  medium: { label: 'Balanced', dpr: 1, mobileDpr: 1.5, texture: 256, anisotropy: 2, detail: true,
            lite: false, shadow: 1024, shadowRadius: 380, env: true, far: 950, lamps: 5 },
  high: { label: 'High', dpr: 1.5, mobileDpr: 1.5, texture: 512, anisotropy: 4, detail: true,
          lite: false, shadow: 2048, shadowRadius: 560, env: true, far: 1700, lamps: 5 },
};
const ORDER = ['low', 'medium', 'high'];
const textures = new Map(), materials = new Map();
const liteOf = new WeakMap(), fullOf = new WeakMap();
const wallOccApplied = new WeakSet();
const pomUniform = { value: 0 };
const defaultCacheKey = THREE.Material && THREE.Material.prototype && THREE.Material.prototype.customProgramCacheKey;
function chainCacheKey(prevKey, tag) {
  return function () {
    const prev = prevKey && prevKey !== defaultCacheKey ? prevKey.call(this) : '';
    return prev ? prev + '|' + tag : tag;
  };
}
const MAX_OCC_LIGHTS = 5;
const fallbackOccTex = (typeof THREE !== 'undefined' && THREE.DataTexture)
  ? new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat)
  : null;
if (fallbackOccTex) fallbackOccTex.needsUpdate = true;
const occUniforms = G._occUniforms = {
  uWallOccTex: { value: fallbackOccTex },
  uWallInfo: { value: new THREE.Vector4(28, 1, 1, 1) },
  uLightWorld: { value: Array.from({ length: MAX_OCC_LIGHTS }, () => new THREE.Vector4(0, -1000, 0, -1)) },
};
G._resetWallOcc = function () {
  occUniforms.uWallOccTex.value = fallbackOccTex;
  occUniforms.uWallInfo.value.set(HP.CELL || 28, 1, 1, 1);
};
const OCC_FRAG_PARS = `
varying vec3 vLightWorldP;
varying vec3 vLightWorldN;
uniform sampler2D uWallOccTex;
uniform vec4 uWallInfo;
uniform vec4 uLightWorld[${MAX_OCC_LIGHTS}];
float hpPointLightVis(vec4 lightInfo, vec3 worldP, vec3 worldN) {
  if (lightInfo.w < -0.5 || uWallInfo.z <= 2.0) return 1.0;
  float floorIdx = floor(lightInfo.w + 0.1);
  float isTall = lightInfo.w - floorIdx;
  float vertVis = 1.0;
  if (isTall < 0.25) {
    float floorBase = floorIdx * 74.0;
    float ceilLim = floorBase + 74.0;
    vertVis = smoothstep(floorBase - 14.0, floorBase, worldP.y) * (1.0 - smoothstep(ceilLim, ceilLim + 14.0, worldP.y));
    if (vertVis <= 0.001) return 0.0;
  }
  vec2 nXZ = worldN.xz;
  float nLen = length(nXZ);
  vec2 p0 = worldP.xz + (nLen > 0.05 ? (nXZ / nLen) * 0.85 : vec2(0.0));
  float C = uWallInfo.x;
  vec2 s = p0 / C;
  vec2 d = (lightInfo.xz / C) - s;
  if (dot(d, d) < 1e-6) return vertVis;
  float cx = floor(s.x);
  float cz = floor(s.y);
  float stepX = d.x > 0.0 ? 1.0 : -1.0;
  float stepZ = d.y > 0.0 ? 1.0 : -1.0;
  float tdx = abs(d.x) > 1e-4 ? abs(1.0 / d.x) : 1e6;
  float tdz = abs(d.y) > 1e-4 ? abs(1.0 / d.y) : 1e6;
  float tx = d.x > 1e-4 ? (cx + 1.0 - s.x) * tdx : (d.x < -1e-4 ? (s.x - cx) * tdx : 1e6);
  float tz = d.y > 1e-4 ? (cz + 1.0 - s.y) * tdz : (d.y < -1e-4 ? (s.y - cz) * tdz : 1e6);
  float rowBase = floorIdx * uWallInfo.w;
  float vis = vertVis;
  for (int k = 0; k < 10; k++) {
    if (float(k) > uWallInfo.y + 999.0) break;
    if (min(tx, tz) >= 1.0 - 1e-4) break;
    bool xStep = tx <= tz;
    float qx = xStep ? (d.x > 0.0 ? cx + 1.0 : cx) : cx;
    float qz = xStep ? cz : (d.y > 0.0 ? cz + 1.0 : cz);
    float row = rowBase + qz;
    if (qx >= 0.0 && qz >= 0.0 && qx < uWallInfo.y - 0.5 && qz < uWallInfo.w - 0.5 && row >= 0.0 && row < uWallInfo.z - 0.5) {
      vec4 t = texture2DLodEXT(uWallOccTex, vec2((qx + 0.5) / uWallInfo.y, (row + 0.5) / uWallInfo.z), 0.0);
      if ((xStep ? t.r : t.g) > 0.5) { vis = 0.0; break; }
    }
    if (xStep) { cx += stepX; tx += tdx; }
    else { cz += stepZ; tz += tdz; }
  }
  return vis;
}
float hpIndoors(vec3 worldP, vec3 worldN) {
  if (uWallInfo.z <= 2.0) return 0.0;
  float checkY = worldP.y + worldN.y * 0.6;
  if (checkY < 0.0) return 0.0;
  float floorIdx = floor(checkY / 74.0);
  float lvlCount = floor(uWallInfo.z / uWallInfo.w + 0.5);
  if (floorIdx >= lvlCount) return 0.0;
  vec2 nXZ = worldN.xz;
  float nLen = length(nXZ);
  vec2 p0 = worldP.xz + (nLen > 0.05 ? (nXZ / nLen) * 0.85 : vec2(0.0));
  float C = uWallInfo.x;
  float qx = floor(p0.x / C);
  float qz = floor(p0.y / C);
  float row = floorIdx * uWallInfo.w + qz;
  if (qx < 0.0 || qz < 0.0 || qx >= uWallInfo.y - 0.5 || qz >= uWallInfo.w - 0.5 || row < 0.0 || row >= uWallInfo.z - 0.5) return 0.0;
  return texture2DLodEXT(uWallOccTex, vec2((qx + 0.5) / uWallInfo.y, (row + 0.5) / uWallInfo.z), 0.0).b;
}`;
G._patchWallOcclusion = function (shader) {
  shader.uniforms.uWallOccTex = occUniforms.uWallOccTex;
  shader.uniforms.uWallInfo = occUniforms.uWallInfo;
  shader.uniforms.uLightWorld = occUniforms.uLightWorld;
  shader.vertexShader = 'varying vec3 vLightWorldP;\nvarying vec3 vLightWorldN;\n' +
    shader.vertexShader.replace('#include <worldpos_vertex>', `
      #include <worldpos_vertex>
      vec4 _hpOccP = vec4(transformed, 1.0);
      vec3 _hpOccN = normal;
      #ifdef USE_INSTANCING
        _hpOccP = instanceMatrix * _hpOccP;
        _hpOccN = mat3(instanceMatrix) * _hpOccN;
      #endif
      vLightWorldP = (modelMatrix * _hpOccP).xyz;
      vec3 _hpOccWN = mat3(modelMatrix) * _hpOccN;
      float _hpOccLen = length(_hpOccWN);
      vLightWorldN = _hpOccLen > 1e-6 ? _hpOccWN / _hpOccLen : vec3(0.0, 1.0, 0.0);
    `);
  let lightsChunk = THREE.ShaderChunk && THREE.ShaderChunk.lights_fragment_begin
    ? THREE.ShaderChunk.lights_fragment_begin
    : '#include <lights_fragment_begin>';
  const indInit = `vec3 _hpSurfN = vLightWorldN;
  #ifdef DOUBLE_SIDED
    if ( ! gl_FrontFacing ) _hpSurfN = -_hpSurfN;
  #endif
  float _hpInd = hpIndoors( vLightWorldP, _hpSurfN );\n`;
  if (lightsChunk.includes('IncidentLight directLight;')) {
    lightsChunk = lightsChunk.replace('IncidentLight directLight;', 'IncidentLight directLight;\n' + indInit);
  } else {
    lightsChunk = indInit + lightsChunk;
  }
  if (lightsChunk.includes('getPointLightInfo')) {
    const injectOcc = `getPointLightInfo( pointLight, geometry, directLight );
        if ( directLight.visible && dot( geometry.normal, directLight.direction ) > 0.0 ) {
          if ( uLightWorld[ i ].w >= -0.5 && (directLight.color.r + directLight.color.g + directLight.color.b) > 0.015 ) {
            directLight.color *= hpPointLightVis( uLightWorld[ i ], vLightWorldP, _hpSurfN );
            directLight.visible = any( greaterThan( directLight.color, vec3( 0.0 ) ) );
          }
        }`;
    // Use a real GLSL loop for point lights (zero point-light shadow maps in HP) so HLSL FXC
    // compiles hpPointLightVis once instead of unrolling 6x copies per shader variant.
    const ptRe = /#pragma unroll_loop_start\s*for\s*\(\s*int\s+i\s*=\s*0\s*;\s*i\s*<\s*NUM_POINT_LIGHTS\s*;\s*i\s*\+\+\s*\)\s*\{([\s\S]*?)#pragma unroll_loop_end/;
    if (ptRe.test(lightsChunk)) {
      lightsChunk = lightsChunk.replace(ptRe, (_, body) => {
        const cleanBody = body
          .replace(/#if defined\( USE_SHADOWMAP \) && \( UNROLLED_LOOP_INDEX < NUM_POINT_LIGHT_SHADOWS \)[\s\S]*?#endif/g, '')
          .replace('getPointLightInfo( pointLight, geometry, directLight );', 'if (float(i) > uWallInfo.x + 999.0) break;\n        ' + injectOcc);
        return 'for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {' + cleanBody;
      });
    } else {
      lightsChunk = lightsChunk.replace('getPointLightInfo( pointLight, geometry, directLight );', injectOcc);
    }
  }
  const dirRe = /(getDirectionalLightInfo[\s\S]*?)(RE_Direct\(\s*directLight,\s*geometry,\s*material,\s*reflectedLight\s*\);)/;
  if (dirRe.test(lightsChunk)) {
    lightsChunk = lightsChunk.replace(dirRe, (_, pre, reCall) => `${pre}if ( _hpInd > 0.5 ) {
      #if defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 0 )
        vec3 _sc = vDirectionalShadowCoord[ UNROLLED_LOOP_INDEX ].xyz / max( vDirectionalShadowCoord[ UNROLLED_LOOP_INDEX ].w, 1e-5 );
        if ( ! ( _sc.x >= 0.01 && _sc.x <= 0.99 && _sc.y >= 0.01 && _sc.y <= 0.99 && _sc.z <= 1.0 ) ) {
          directLight.color = vec3( 0.0 );
          directLight.visible = false;
        }
      #else
        directLight.color *= 0.14;
      #endif
    }
    ${reCall}`);
  }
  const lodCompat = '#ifndef texture2DLodEXT\n  #ifdef TEXTURE_LOD_EXT\n    #define texture2DLodEXT texture2DLodEXT\n  #else\n    #define texture2DLodEXT(s, u, l) texture2D(s, u)\n  #endif\n#endif\n';
  let frag = lodCompat + OCC_FRAG_PARS + '\n' +
    shader.fragmentShader.replace('#include <lights_fragment_begin>', lightsChunk);
  if (frag.includes('_hpInd') && frag.includes('#include <lights_fragment_maps>')) {
    frag = frag.replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
      if ( _hpInd > 0.5 ) {
        #if defined( RE_IndirectDiffuse )
          iblIrradiance *= 0.14;
        #endif
        #if defined( RE_IndirectSpecular )
          radiance *= 0.14;
        #endif
      }`);
  }
  shader.fragmentShader = frag;
};
G.withWallOcclusion = function (m) {
  if (!m || wallOccApplied.has(m)) return m;
  if (m.userData && m.userData.fastFoliage) return m;
  if (!m.isMeshStandardMaterial && !m.isMeshLambertMaterial && !m.isMeshPhongMaterial) return m;
  const prevCompile = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey;
  m.onBeforeCompile = function (shader, r) {
    if (prevCompile) prevCompile.call(this, shader, r);
    G._patchWallOcclusion(shader);
  };
  m.customProgramCacheKey = chainCacheKey(prevKey, 'wall-occ');
  wallOccApplied.add(m);
  return m;
};
let renderer, mode = 'auto', tier, slow = 0, fast = 0, settle = 5, resize, photoCount = 0;
let drs = 1, drsSlow = 0, drsFast = 0;
G.isMobile = function (nav, coarse) {
  nav = nav || (typeof navigator === 'undefined' ? {} : navigator);
  return !!(coarse || (nav.userAgentData && nav.userAgentData.mobile) ||
    /Android|iPhone|iPad|iPod/i.test(nav.userAgent || '') ||
    (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1));
};
G.deviceTier = function (nav, coarse) {
  const small = (nav.deviceMemory && nav.deviceMemory <= 4) ||
    (nav.hardwareConcurrency && nav.hardwareConcurrency <= 4);
  return G.isMobile(nav, coarse) || small ? 'low' : 'high';
};
/* Auto starts one step below the device ceiling and earns its way up —
   a weak laptop never opens at 8 fps on High                         */
const startTier = cap => cap === 'high' ? 'medium' : 'low';
G.init = function (r, onResize) {
  renderer = r; resize = onResize;
  const nav = typeof navigator === 'undefined' ? {} : navigator;
  const coarse = matchMedia('(pointer:coarse)').matches;
  G.touch = G.isMobile(nav, coarse);
  if (document.documentElement) document.documentElement.classList.toggle('touch-controls', G.touch);
  G.initialTier = G.deviceTier(nav, coarse);
  /* which GPU actually renders? Software rasterizers (browser
     hardware acceleration off) can't run shadows/PBR at all         */
  G.gpu = '';
  try {
    const gl = renderer.getContext && renderer.getContext();
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    G.gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
  } catch (_) {}
  G.software = /swiftshader|llvmpipe|software|basic render/i.test(G.gpu);
  if (G.software) G.initialTier = 'low';
  // Cap Auto promotion on mobile/tablet WebViews at Balanced ('medium') to avoid thermal throttling & iOS WebGL memory spikes
  G.ceilingTier = G.software ? 'low' : (G.touch ? 'medium' : 'high');
  try { mode = localStorage.getItem('hp_3d_quality') || 'auto'; } catch (_) {}
  if (mode !== 'auto' && !presets[mode]) mode = 'auto';
  apply(mode === 'auto' ? startTier(G.initialTier) : mode);
};
function apply(next) {
  const prev = G.current;
  tier = next; G.current = presets[tier]; G.tier = tier; G.mode = mode;
  pomUniform.value = G.current.lite ? 0.0 : (G.touch ? (tier === 'high' ? 1.0 : 0.0) : (tier === 'high' ? 1.0 : 0.75));
  const maxDpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
  const targetDpr = G.touch && G.current.mobileDpr ? G.current.mobileDpr : G.current.dpr;
  renderer.setPixelRatio(Math.min(maxDpr, targetDpr));
  if (renderer.shadowMap) {
    renderer.shadowMap.enabled = G.current.shadow > 0;
    renderer.shadowMap.type = G.touch ? THREE.BasicShadowMap : THREE.PCFShadowMap;
  }
  /* shadow on/off changes shader variants → recompile on next frame  */
  G.shadowChanged = !prev || (prev.shadow > 0) !== (G.current.shadow > 0) || prev.lite !== G.current.lite;
  for (const t of textures.values()) {
    if (t.image) {
      if (!t._origImage) t._origImage = t.image;
      const origW = t._origImage.width || G.current.texture;
      const targetSize = Math.min(origW, G.current.texture);
      if (t.image.width !== targetSize) {
        const c = canvas(targetSize);
        if (c) {
          c.getContext('2d').drawImage(t._origImage, 0, 0, c.width, c.height);
          t.image = c;
        }
      }
    }
    const maxAniso = renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1;
    t.anisotropy = Math.min(G.touch ? 2 : G.current.anisotropy, G.current.anisotropy, maxAniso);
    t.needsUpdate = true;
  }
  if (resize) resize();
  slow = fast = 0; settle = 2;
  drs = 1; drsSlow = drsFast = 0;
  if (G.onChange) G.onChange();
}
G.setQuality = function (value) {
  mode = value === 'auto' || presets[value] ? value : 'auto';
  try { localStorage.setItem('hp_3d_quality', mode); } catch (_) {}
  apply(mode === 'auto' ? startTier(G.initialTier) : mode);
};
// Called with a half-second FPS sample, never with individual noisy frames.
G.sample = function (fps, seconds) {
  if (typeof document !== 'undefined' && document.hidden) return;
  if (settle > 0) { settle -= seconds; return; }
  // Dynamic Resolution Scaling on phones (all tiers, including Low)
  if (G.touch && G.current && renderer && renderer.setPixelRatio) {
    const maxDpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
    const baseDpr = Math.min(maxDpr, G.current.mobileDpr || G.current.dpr);
    let nextDrs = drs;
    const cutFps = tier === 'high' ? 42 : 48;
    if (fps < cutFps) {
      drsFast = 0;
      if ((drsSlow += seconds) >= 1.0) {
        drsSlow = 0;
        nextDrs = Math.max(0.55, +(drs * 0.85).toFixed(2));
      }
    } else if (fps > 55 && drs < 1.0) {
      drsSlow = 0;
      if ((drsFast += seconds) >= 4.0) {
        drsFast = 0;
        nextDrs = Math.min(1.0, +(drs * 1.15).toFixed(2));
      }
    } else {
      drsSlow = drsFast = 0;
    }
    if (nextDrs !== drs) {
      drs = nextDrs;
      const minDpr = G.current.lite ? 0.55 : (tier === 'high' ? 1.25 : 1.0);
      renderer.setPixelRatio(Math.max(minDpr, baseDpr * drs));
      if (resize) resize();
    }
  }
  if (mode !== 'auto') return;
  const lowFpsCutoff = G.touch ? 42 : 40;
  const promoteSecs = 6;
  slow = fps < lowFpsCutoff ? slow + seconds : 0;
  fast = fps > (G.touch ? 55 : 57) ? fast + seconds : 0;
  const index = ORDER.indexOf(tier);
  const ceiling = G.ceilingTier || 'high';
  if (slow >= 2 && index > 0 && (!G.touch || G.current.lite || drs <= 0.6)) apply(ORDER[index - 1]);
  // Earns higher tier on sustained 60 fps (phones start Low and promote to Balanced; software stays Low).
  else if (fast >= promoteSecs && index < ORDER.indexOf(ceiling)) apply(ORDER[index + 1]);
};
/* cheap Lambert twin of a PBR material — same maps/colour/transparency;
   swapped in on Low so phones skip the PBR fragment shader entirely   */
G.lite = function (full) {
  if (liteOf.has(full)) return liteOf.get(full);
  const skipOcc = !!(full.userData && full.userData.fastFoliage);
  if (!skipOcc && !wallOccApplied.has(full)) G.withWallOcclusion(full);
  const l = new THREE.MeshLambertMaterial({
    color: full.color, map: full.map, transparent: full.transparent, opacity: full.opacity,
    alphaTest: full.alphaTest, depthWrite: full.depthWrite, side: full.side, vertexColors: full.vertexColors });
  if (skipOcc) {
    l.onBeforeCompile = function (shader) {
      patchMirroredInstancing(shader);
      // Spherical normals + subtle subsurface backlight lift + lightweight 1-sine wind sway
      shader.uniforms.uWind = G.wind;
      shader.vertexShader = 'uniform float uWind;\n' + shader.vertexShader.replace('#include <beginnormal_vertex>', `
        #include <beginnormal_vertex>
        objectNormal = normalize(mix(objectNormal, normalize(position + vec3(0.0, 0.25, 0.0)), 0.50));`)
        .replace('#include <project_vertex>', `
          vec4 mvPosition = vec4( transformed, 1.0 );
          #ifdef USE_INSTANCING
            mvPosition = instanceMatrix * mvPosition;
          #endif
          float hw = clamp(mvPosition.y / 28., 0., 1.);
          mvPosition.x += sin(uWind * 1.8 + mvPosition.x * .05 + mvPosition.z * .04) * 1.15 * hw * hw;
          mvPosition = modelViewMatrix * mvPosition;
          gl_Position = projectionMatrix * mvPosition;`);
      if (THREE.ShaderChunk && THREE.ShaderChunk.lights_fragment_begin) {
        shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>',
          THREE.ShaderChunk.lights_fragment_begin.replace('#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )', '#if 0'));
      }
      shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>', `
        #include <aomap_fragment>
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.11, 0.14, 0.05);`);
    };
    l.customProgramCacheKey = () => 'fast-foliage-lite-sss';
  } else {
    if (full.onBeforeCompile) l.onBeforeCompile = full.onBeforeCompile;
    if (full.customProgramCacheKey) l.customProgramCacheKey = full.customProgramCacheKey;
  }
  l.userData.shared3d = full.userData.shared3d;
  if (full.userData.worldScale !== undefined) l.userData.worldScale = full.userData.worldScale;
  if (full.userData.fastFoliage) l.userData.fastFoliage = true;
  if (!skipOcc && wallOccApplied.has(full)) wallOccApplied.add(l);
  liteOf.set(full, l); fullOf.set(l, full);
  return l;
};
G.companion = m => liteOf.get(m) || fullOf.get(m) || null;
G.setMap = function (m, t) {
  for (const x of [m, liteOf.get(m)]) if (x) { x.map = t; x.color.set(0xffffff); x.needsUpdate = true; }
};
/* swap every PBR material ↔ its lite twin for the current tier        */
G.applyMaterials = function (root) {
  const lite = G.current.lite, recompile = G.shadowChanged;
  const fixMat = m => {
    if (!m) return m;
    if (!(m.userData && m.userData.fastFoliage) && !wallOccApplied.has(m) && !fullOf.has(m)) G.withWallOcclusion(m);
    const useLite = lite || (G.touch && !(m.userData && m.userData.keepPBR));
    if (useLite && m.isMeshStandardMaterial) m = G.lite(m);
    else if (!useLite && fullOf.has(m)) m = fullOf.get(m);
    if (recompile) m.needsUpdate = true;
    return m;
  };
  root.traverse(o => {
    if (!o.isMesh || !o.material) return;
    o.material = Array.isArray(o.material) ? o.material.map(fixMat) : fixMat(o.material);
  });
};
/* image-based lighting: prefiltered sky so PBR surfaces pick up soft
   sky light and subtle reflections (built once, rebuilt on lighting)  */
G.environment = function (horizon, zenith, ground) {
  if (!renderer || typeof renderer.getContext !== 'function') return null;
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { h: { value: new THREE.Color(horizon) }, z: { value: new THREE.Color(zenith) },
                g: { value: new THREE.Color(ground) } },
    vertexShader: 'varying vec3 p; void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 p; uniform vec3 h; uniform vec3 z; uniform vec3 g; void main(){
      float y = normalize(p).y;
      vec3 c = y > 0. ? mix(h, z, smoothstep(0., .6, y)) : mix(h, g, smoothstep(0., .25, -y));
      gl_FragColor = vec4(c, 1.); }` })));
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(s, 0.035);
  pm.dispose();
  s.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  if (G.envRT) G.envRT.dispose();
  G.envRT = rt;
  return rt.texture;
};
G.status = () => (mode === 'auto' ? 'Auto / ' : '') + presets[tier || 'low'].label;
G.resetTiming = () => { slow = fast = 0; settle = 5; };
G.animate = function (time) {
  G.wind.value = time * 0.001;
  if (G.waterMap && G.current.detail) {
    G.waterMap.offset.set(Math.sin(time * 0.0003) * 0.06, time * 0.00004 % 1);
  }
  if (G._waterN && G.current.detail) {
    G._waterN.offset.set(time * 0.000021 % 1, Math.sin(time * 0.00022) * 0.05);
  }
};
function canvas(size) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  return c.getContext && c.getContext('2d') ? c : null;
}
function texture(kind) {
  if (textures.has(kind)) return textures.get(kind);
  const size = Math.max(256, G.current ? G.current.texture : 256), c = canvas(size);
  if (!c) return null; // Headless physics tests do not need a canvas.
  const ctx = c.getContext('2d');
  let seed = 129;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  if (kind === 'brick') {
    // Ultra-realistic architectural running-bond clay brick masonry
    // 1. Natural coarse sandy cementitious mortar bed
    ctx.fillStyle = '#c5beaf';
    ctx.fillRect(0, 0, size, size);
    // Sandy aggregate particles & mineral specks in mortar bed
    for (let i = 0; i < size * 16; i++) {
      const gRand = rand();
      ctx.fillStyle = gRand > 0.65 ? 'rgba(255,255,255,0.32)'
        : (gRand > 0.3 ? 'rgba(65,55,45,0.16)' : 'rgba(150,140,125,0.22)');
      ctx.fillRect(rand() * size, rand() * size, 1.2, 1.2);
    }

    // 2. 26 courses of architectural stretcher bricks (8 bricks across = 2.0m x 2.0m wall repeat)
    // 8 bricks across & 26 rows ensures 100% mathematically seamless tiling horizontally & vertically!
    const cols = 8, rows = 26;
    const brickW = size / cols;
    const rowH = size / rows;
    const mortarY = Math.max(2.5, rowH * 0.125);
    const mortarX = Math.max(2.8, brickW * 0.045);
    const bw = brickW - mortarX;
    const bh = rowH - mortarY;
    const cr = Math.min(3.0, bh * 0.12);

    // Rich, authentic kiln-fired clay & shale brick palette
    const brickPal = [
      '#833223', '#8d3727', '#973e2d', '#782a1d', '#a04533',
      '#883424', '#702519', '#933b2b', '#a64b37', '#622014',
      '#51190f', '#41130c', '#592116', // prized kiln-flashed / iron-burnt clinkers
      '#a8523e', '#954331', '#853525'  // weathered warm terracotta
    ];

    const drawBrick = (bx, by, col, bRand) => {
      // Ambient occlusion in joint around brick perimeter
      ctx.fillStyle = 'rgba(30,22,15,0.25)';
      ctx.fillRect(bx - mortarX * 0.35, by - mortarY * 0.3, bw + mortarX * 0.7, bh + mortarY * 0.6);

      // Base brick face with organic rounded corners
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, cr);
      else ctx.rect(bx, by, bw, bh);

      // Subtle kiln firing gradient across brick face
      let num = parseInt(col.slice(1), 16);
      let r0 = (num >> 16) & 255, g0 = (num >> 8) & 255, b0 = num & 255;
      const shadeFact = 0.82 + bRand() * 0.36;
      let r1 = Math.min(255, Math.max(0, Math.round(r0 * shadeFact)));
      let g1 = Math.min(255, Math.max(0, Math.round(g0 * shadeFact)));
      let b1 = Math.min(255, Math.max(0, Math.round(b0 * shadeFact)));

      const grad = ctx.createLinearGradient(bx, by, bx + bw, by + (bRand() - 0.5) * bh);
      grad.addColorStop(0, col);
      grad.addColorStop(1, `rgb(${r1},${g1},${b1})`);
      ctx.fillStyle = grad;
      ctx.fill();

      // Subtle clay extrusion stratification flow lines
      ctx.fillStyle = bRand() > 0.5 ? 'rgba(0,0,0,0.035)' : 'rgba(255,255,255,0.035)';
      for (let k = 0; k < 2; k++) {
        const sy = by + (k + 1) * (bh / 3) + (bRand() - 0.5) * 1.5;
        ctx.fillRect(bx, sy, bw, 1.2);
      }

      // Natural porous clay grain and sand specks
      for (let k = 0; k < bw * 0.3; k++) {
        const pRand = bRand();
        ctx.fillStyle = pRand > 0.6 ? 'rgba(255,255,255,0.14)'
          : (pRand > 0.25 ? 'rgba(40,20,12,0.12)' : 'rgba(180,100,60,0.15)');
        ctx.fillRect(bx + bRand() * bw, by + bRand() * bh, 1.2, 1.2);
      }

      // Occasional dark iron kiln flecks
      if (bRand() > 0.4) {
        ctx.fillStyle = 'rgba(25,10,6,0.35)';
        const spots = Math.floor(1 + bRand() * 4);
        for (let s = 0; s < spots; s++) {
          ctx.fillRect(bx + bRand() * bw, by + bRand() * bh, 1.4, 1.4);
        }
      }

      // Soft perimeter edge feathering (gentle organic pillowed relief, NO fake harsh 3D bevels!)
      ctx.strokeStyle = 'rgba(0,0,0,0.08)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(bx + 0.5, by + 0.5, bw - 1, bh - 1, cr);
      else ctx.rect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
      ctx.stroke();
    };

    for (let r = 0; r < rows; r++) {
      const y = r * rowH + mortarY / 2;
      const offset = (r % 2) * (brickW / 2);
      for (let x = offset - brickW; x < size + brickW; x += brickW) {
        // Deterministic seed per brick grid index ensuring 100% seamless tile wraps
        const colIndex = ((Math.round((x - offset) / brickW) % cols) + cols) % cols;
        let bSeed = (r * 7919 + colIndex * 6271 + 3821) >>> 0;
        const bRand = () => { bSeed = (bSeed * 1664525 + 1013904223) >>> 0; return bSeed / 4294967296; };
        const col = brickPal[Math.floor(bRand() * brickPal.length)];

        drawBrick(x, y, col, bRand);

        // Seamless wrap handling
        if (x < 0) {
          let wrapSeed = (r * 7919 + colIndex * 6271 + 3821) >>> 0;
          const wrapRand = () => { wrapSeed = (wrapSeed * 1664525 + 1013904223) >>> 0; return wrapSeed / 4294967296; };
          wrapRand(); // advance past col pick
          drawBrick(x + size, y, col, wrapRand);
        } else if (x + bw > size) {
          let wrapSeed = (r * 7919 + colIndex * 6271 + 3821) >>> 0;
          const wrapRand = () => { wrapSeed = (wrapSeed * 1664525 + 1013904223) >>> 0; return wrapSeed / 4294967296; };
          wrapRand(); // advance past col pick
          drawBrick(x - size, y, col, wrapRand);
        }
      }
    }
  } else if (kind === 'stone') {
    // Ultra-realistic luxury architectural ashlar limestone / quarried stacked masonry
    // 1. Sandy limestone mortar background bed
    ctx.fillStyle = '#d8d2c6';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < size * 10; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(70,58,45,0.08)';
      ctx.fillRect(rand() * size, rand() * size, 1.2, 1.2);
    }

    // 2. 6 architectural courses of quarried ashlar stones with natural varied widths
    const rows = 6, rowH = size / rows, mortar = 2.0;
    // Rich, warm, luminous natural stone palette (limestone, sandstone, soft warm travertine)
    // High luminosity (avg ~0.90) so multiplying with any object color produces rich, natural stone tones!
    const stonePal = [
      '#f2ece1', '#ede6dc', '#e6dfd3', '#f5efe5',
      '#ded6c9', '#e9e2d5', '#e3dbce', '#ebd8c9'
    ];

    for (let r = 0; r < rows; r++) {
      const y = r * rowH + mortar / 2;
      const h = rowH - mortar;
      let x = -((r * 73) % 90);
      while (x < size + 120) {
        // Vary stone widths naturally (some long stretchers, some shorter headers)
        const sw = (size / 3.4) * (0.65 + rand() * 0.75);
        const col = stonePal[Math.floor(rand() * stonePal.length)];
        const bw = sw - mortar;

        // Base stone block with subtle rounded dressed edges
        ctx.fillStyle = col;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x, y, bw, h, 2.5);
        else ctx.rect(x, y, bw, h);
        ctx.fill();

        // Delicate organic sedimentary strata (wavy horizontal mineral veins)
        for (let v = 0; v < 3; v++) {
          const vy = y + (v + 1) * (h / 4) + (rand() - 0.5) * 4;
          ctx.strokeStyle = rand() > 0.5 ? 'rgba(80,65,45,0.05)' : 'rgba(255,255,255,0.10)';
          ctx.lineWidth = 1.0 + rand() * 1.5;
          ctx.beginPath();
          ctx.moveTo(x, vy);
          ctx.quadraticCurveTo(x + bw * 0.5, vy + (rand() - 0.5) * 3, x + bw, vy);
          ctx.stroke();
        }

        // Microscopic stone pore and mineral grain
        for (let g = 0; g < bw * 0.35; g++) {
          ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(50,38,25,0.06)';
          ctx.fillRect(x + rand() * bw, y + rand() * h, 1.2, 1.2);
        }

        // Soft dressed stone top/left edge light reflection
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.fillRect(x, y, bw, 1.2);
        ctx.fillRect(x, y, 1.2, h);

        // Soft natural bottom/right joint ambient occlusion
        ctx.fillStyle = 'rgba(40,30,20,0.16)';
        ctx.fillRect(x, y + h - 1.2, bw, 1.2);
        ctx.fillRect(x + bw - 1.2, y, 1.2, h);

        x += sw;
      }
    }
  } else if (kind === 'wood') {
    // Clean, smooth architectural timber cladding
    const planks = 8, pW = size / planks;
    const woodPal = ['#b99771', '#bf9d77', '#b2906a', '#bc9a74', '#b08e68', '#ba9872'];
    for (let p = 0; p < planks; p++) {
      const px = p * pW;
      ctx.fillStyle = woodPal[p % woodPal.length];
      ctx.fillRect(px, 0, pW, size);
      // Soft, natural wood grain fibers
      for (let g = 0; g < 28; g++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(70,45,22,0.055)' : 'rgba(255,255,255,0.04)';
        ctx.fillRect(px + rand() * pW, 0, 1.5, size);
      }
      // Subtle seam between planks
      ctx.fillStyle = 'rgba(45,28,14,0.28)';
      ctx.fillRect(px + pW - 1.2, 0, 1.2, size);
      // Soft edge bevel
      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      ctx.fillRect(px, 0, 1.0, size);
    }
  } else if (kind === 'cab_wood') {
    // Neutral-base architectural cabinet wood grain (preserves exact swatch hue when tinted)
    ctx.fillStyle = '#f5f4f2';
    ctx.fillRect(0, 0, size, size);
    const planks = 6, pW = size / planks;
    for (let p = 0; p < planks; p++) {
      const px = p * pW;
      ctx.fillStyle = p % 2 === 0 ? 'rgba(0,0,0,0.015)' : 'rgba(255,255,255,0.025)';
      ctx.fillRect(px, 0, pW, size);
      for (let g = 0; g < 36; g++) {
        ctx.fillStyle = rand() > 0.45 ? 'rgba(20,16,12,0.065)' : 'rgba(255,255,255,0.05)';
        ctx.fillRect(px + rand() * pW, 0, 1.0 + rand() * 1.4, size);
      }
      ctx.fillStyle = 'rgba(20,16,12,0.08)';
      ctx.fillRect(px + pW - 0.8, 0, 0.8, size);
    }
  } else if (kind === 'tile') {
    // Architectural square ceramic floor tiles
    ctx.fillStyle = '#b6b0a4'; // Grout bed
    ctx.fillRect(0, 0, size, size);
    const cols = 4, rows = 4, tW = size / cols, tH = size / rows, grout = 2.4;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = c * tW + grout / 2, y = r * tH + grout / 2;
        const w = tW - grout, h = tH - grout;
        ctx.fillStyle = '#f4efe6';
        ctx.fillRect(x, y, w, h);
        // Glossy bevel highlight
        ctx.fillStyle = 'rgba(255,255,255,0.40)';
        ctx.fillRect(x, y, w, 1.4);
        ctx.fillRect(x, y, 1.4, h);
        ctx.fillStyle = 'rgba(0,0,0,0.10)';
        ctx.fillRect(x, y + h - 1.4, w, 1.4);
        ctx.fillRect(x + w - 1.4, y, 1.4, h);
      }
    }
  } else if (kind === 'art') {
    ctx.fillStyle = '#dfd2b5'; ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#a85f40'; ctx.beginPath();
    ctx.arc(size * 0.65, size * 0.28, size * 0.19, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#566b58'; ctx.beginPath();
    ctx.moveTo(0, size); ctx.lineTo(0, size * 0.7);
    ctx.quadraticCurveTo(size * 0.5, size * 0.2, size, size * 0.65);
    ctx.lineTo(size, size); ctx.fill();
    ctx.fillStyle = '#bda782'; ctx.beginPath();
    ctx.moveTo(0, size); ctx.lineTo(0, size * 0.84);
    ctx.quadraticCurveTo(size * 0.7, size * 0.43, size, size);
    ctx.fill();
  } else if (kind === 'water') {
    ctx.fillStyle = '#82c3c8'; ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(239,255,241,.38)'; ctx.lineWidth = 1.4;
    for (let j = -1; j < 14; j++) {
      ctx.beginPath();
      for (let x = 0; x <= size; x += 3) {
        const y = j * size / 12 + Math.sin(x / size * Math.PI * 4 + j) * size / 48;
        if (!x) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  } else if (kind === 'concrete') {
    // Clean, smooth troweled architectural concrete
    ctx.fillStyle = '#c4c7c9';
    ctx.fillRect(0, 0, size, size);
    // Soft troweled mottling
    for (let i = 0; i < 42; i++) {
      const cx = rand() * size, cy = rand() * size;
      const r = size * (0.08 + rand() * 0.14);
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(60,66,72,0.04)';
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      if (cx + r > size) { ctx.beginPath(); ctx.arc(cx - size, cy, r, 0, Math.PI * 2); ctx.fill(); }
      if (cx - r < 0) { ctx.beginPath(); ctx.arc(cx + size, cy, r, 0, Math.PI * 2); ctx.fill(); }
      if (cy + r > size) { ctx.beginPath(); ctx.arc(cx, cy - size, r, 0, Math.PI * 2); ctx.fill(); }
      if (cy - r < 0) { ctx.beginPath(); ctx.arc(cx, cy + size, r, 0, Math.PI * 2); ctx.fill(); }
    }
    // Fine mineral micro-speckle
    for (let i = 0; i < size * 8; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.09)' : 'rgba(50,55,60,0.06)';
      ctx.fillRect(rand() * size, rand() * size, 1.2, 1.2);
    }
  } else if (kind === 'marble') {
    // Ultra-luxurious Calacatta White Marble with delicate branching grey/gold veins & beveled paver seams
    ctx.fillStyle = '#f8f9fa';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < size * 8; i++) {
      ctx.fillStyle = rand() > 0.6 ? 'rgba(255,255,255,0.5)' : 'rgba(220,225,230,0.25)';
      ctx.fillRect(rand() * size, rand() * size, 2, 2);
    }
    const drawVein = (x0, y0, x1, y1, width, color) => {
      ctx.strokeStyle = color; ctx.lineWidth = width;
      ctx.beginPath(); ctx.moveTo(x0, y0);
      const steps = 14;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const nx = x0 + (x1 - x0) * t + (rand() - 0.5) * 32;
        const ny = y0 + (y1 - y0) * t + (rand() - 0.5) * 24;
        ctx.lineTo(nx, ny);
      }
      ctx.stroke();
    };
    drawVein(0, size * 0.2, size, size * 0.8, 4.0, 'rgba(148,163,184,0.18)');
    drawVein(0, size * 0.2, size, size * 0.8, 1.8, 'rgba(100,116,139,0.25)');
    drawVein(0, size * 0.22, size, size * 0.82, 0.8, 'rgba(217,119,6,0.16)');
    drawVein(size * 0.3, 0, size * 0.8, size, 3.0, 'rgba(148,163,184,0.14)');
    drawVein(size * 0.3, 0, size * 0.8, size, 1.2, 'rgba(71,85,105,0.20)');
    drawVein(size * 0.1, size, size * 0.9, 0, 2.5, 'rgba(148,163,184,0.15)');
  } else if (kind === 'fabric') {
    // Silky woven upholstery & velvet micro-grain (no coarse gravel speckles)
    ctx.fillStyle = '#ece9e2';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 2) {
      ctx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.035)';
      ctx.fillRect(0, y, size, 1);
    }
    for (let x = 0; x < size; x += 2) {
      ctx.fillStyle = x % 4 === 0 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.025)';
      ctx.fillRect(x, 0, 1, size);
    }
    for (let i = 0; i < size * 10; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(20,18,15,0.04)';
      ctx.fillRect(rand() * size, rand() * size, 1.0, 1.0);
    }
  } else if (kind === 'shiplap') {
    // Modern Farmhouse Horizontal Painted White Shiplap Siding
    ctx.fillStyle = '#f5f5f2';
    ctx.fillRect(0, 0, size, size);
    const boards = 10, bH = size / boards;
    for (let b = 0; b < boards; b++) {
      const by = b * bH;
      for (let g = 0; g < 15; g++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(0,0,0,0.015)' : 'rgba(255,255,255,0.035)';
        ctx.fillRect(0, by + rand() * bH, size, 1.0);
      }
      ctx.fillStyle = 'rgba(25,25,25,0.72)';
      ctx.fillRect(0, by + bH - 2.2, size, 2.2);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(0, by, size, 1.2);
    }
  } else if (kind === 'brick_white') {
    // Painted Whitewashed Heritage Brick
    ctx.fillStyle = '#e5dfd5';
    ctx.fillRect(0, 0, size, size);
    const cols = 8, rows = 26;
    const brickW = size / cols, rowH = size / rows;
    const mortarY = Math.max(2.5, rowH * 0.125), mortarX = Math.max(2.8, brickW * 0.045);
    const bw = brickW - mortarX, bh = rowH - mortarY, cr = Math.min(3.0, bh * 0.12);
    const whiteBrickPal = ['#f4f1ea', '#eee9df', '#f7f4ee', '#e8e2d6', '#f2ece2', '#e5ded1'];
    for (let r = 0; r < rows; r++) {
      const y = r * rowH + mortarY / 2;
      const offset = (r % 2) * (brickW / 2);
      for (let x = offset - brickW; x < size + brickW; x += brickW) {
        const col = whiteBrickPal[Math.floor(rand() * whiteBrickPal.length)];
        ctx.fillStyle = 'rgba(40,35,30,0.18)';
        ctx.fillRect(x - mortarX * 0.35, y - mortarY * 0.3, bw + mortarX * 0.7, bh + mortarY * 0.6);
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x, y, bw, bh, cr);
        else ctx.rect(x, y, bw, bh);
        ctx.fillStyle = col;
        ctx.fill();
        if (rand() > 0.75) {
          ctx.fillStyle = 'rgba(165,85,60,0.06)';
          ctx.fillRect(x + rand() * bw * 0.5, y + rand() * bh * 0.5, bw * 0.4, bh * 0.4);
        }
      }
    }
  } else if (kind === 'grass') {
    // Lush Kentucky bluegrass & fine fescue architectural lawn
    // Base rich fertile loam soil / deep turf bed
    ctx.fillStyle = '#4a6834';
    ctx.fillRect(0, 0, size, size);

    // Micro-clusters of grass blades and organic tone variations
    const grassPal = [
      '#5c8240', '#699148', '#76a051', '#82ae59', '#507036',
      '#628b42', '#709b4b', '#7fa954', '#8cba5f', '#486530',
      '#6b9549', '#79a553', '#567a39', '#93bf66', '#648d44'
    ];

    // 1. Organic lawn color mottling (sun-dappled and moisture patches)
    if (ctx.createRadialGradient) {
      for (let i = 0; i < 36; i++) {
        const gx = rand() * size, gy = rand() * size, rad = 30 + rand() * 60;
        try {
          const grad = ctx.createRadialGradient(gx, gy, 4, gx, gy, rad);
          const col = grassPal[Math.floor(rand() * grassPal.length)];
          grad.addColorStop(0, col);
          grad.addColorStop(1, 'transparent');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(gx, gy, rad, 0, Math.PI * 2);
          ctx.fill();
        } catch (_) {}
      }
    }

    // 2. High-density grass blade strokes for authentic turf texture
    const bladeCount = Math.min(size * 18, 9000);
    for (let i = 0; i < bladeCount; i++) {
      const bx = rand() * size;
      const by = rand() * size;
      const blen = 3.5 + rand() * 5.5;
      const col = grassPal[Math.floor(rand() * grassPal.length)];
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.0 + rand() * 0.8;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + (rand() - 0.5) * 3, by - blen);
      ctx.stroke();
    }

    // 3. Fine golden sun glints & thatch flecks
    for (let i = 0; i < size * 3; i++) {
      ctx.fillStyle = rand() > 0.7 ? 'rgba(215, 230, 140, 0.45)' : 'rgba(38, 52, 24, 0.35)';
      ctx.fillRect(rand() * size, rand() * size, 1.2, 1.8);
    }
  } else if (kind === 'gravel') {
    // Architectural river pebble & crushed limestone gravel walkway
    ctx.fillStyle = '#b8b4aa'; // Sandy aggregate bed
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < size * 16; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(50,45,40,0.14)';
      ctx.fillRect(rand() * size, rand() * size, 1.2, 1.2);
    }
    const pebblePal = [
      '#ded9cf', '#cfcac0', '#c2bcb0', '#b5afa3', '#e8e4dc',
      '#a39d91', '#928c80', '#c8c2b7', '#ded8cd', '#b8b1a4'
    ];
    const pebbleCount = Math.min(size * 1.8, 1200);
    for (let i = 0; i < pebbleCount; i++) {
      const px = rand() * size, py = rand() * size;
      const rx = 3.5 + rand() * 5.5, ry = rx * (0.7 + rand() * 0.5);
      const rot = rand() * Math.PI;
      const col = pebblePal[Math.floor(rand() * pebblePal.length)];
      // Contact shadow
      ctx.fillStyle = 'rgba(25,20,15,0.32)';
      ctx.beginPath();
      if (ctx.ellipse) ctx.ellipse(px + 1.2, py + 1.5, rx, ry, rot, 0, Math.PI * 2);
      else ctx.arc(px + 1.2, py + 1.5, rx, 0, Math.PI * 2);
      ctx.fill();
      // Stone body
      ctx.fillStyle = col;
      ctx.beginPath();
      if (ctx.ellipse) ctx.ellipse(px, py, rx, ry, rot, 0, Math.PI * 2);
      else ctx.arc(px, py, rx, 0, Math.PI * 2);
      ctx.fill();
      // Highlight crest
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      if (ctx.ellipse) ctx.ellipse(px - rx * 0.25, py - ry * 0.25, rx * 0.55, ry * 0.5, rot, 0, Math.PI * 2);
      else ctx.arc(px - rx * 0.25, py - ry * 0.25, rx * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'dirt') {
    // Rich fertile dark landscaping soil / garden earth / tilth
    ctx.fillStyle = '#4c3826';
    ctx.fillRect(0, 0, size, size);
    const dirtPal = ['#5a432f', '#6b5038', '#3e2d1d', '#533c29', '#322316', '#5e4632'];
    if (ctx.createRadialGradient) {
      for (let i = 0; i < 40; i++) {
        const gx = rand() * size, gy = rand() * size, rad = 25 + rand() * 55;
        try {
          const grad = ctx.createRadialGradient(gx, gy, 3, gx, gy, rad);
          grad.addColorStop(0, dirtPal[Math.floor(rand() * dirtPal.length)]);
          grad.addColorStop(1, 'transparent');
          ctx.fillStyle = grad;
          ctx.beginPath(); ctx.arc(gx, gy, rad, 0, Math.PI * 2); ctx.fill();
        } catch (_) {}
      }
    }
    // Granular soil clods and organic particles
    for (let i = 0; i < size * 22; i++) {
      const gRand = rand();
      ctx.fillStyle = gRand > 0.65 ? 'rgba(110,82,55,0.40)' : (gRand > 0.3 ? 'rgba(30,20,12,0.45)' : 'rgba(150,120,85,0.25)');
      ctx.fillRect(rand() * size, rand() * size, 1.2 + rand() * 1.8, 1.2 + rand() * 1.8);
    }
    // Occasional tiny soil pebbles
    for (let i = 0; i < size * 0.25; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(180,170,155,0.5)' : 'rgba(120,110,95,0.5)';
      ctx.beginPath(); ctx.arc(rand() * size, rand() * size, 1.2 + rand() * 1.8, 0, Math.PI * 2); ctx.fill();
    }
  } else if (kind === 'leaf_cards') {
    // Solid curved boxwood leaf cuticle zones (no alphaTest discard -> preserves Early-Z/HSR on mobile TBDR GPUs)
    ctx.fillStyle = '#b4c986';
    ctx.fillRect(size * 0.10, 0, size * 0.45, size);
    ctx.fillStyle = '#97b268';
    ctx.fillRect(size * 0.55, 0, size * 0.45, size);
    // u [0.00..0.10]: solid matte olive-tan twig bark (vertical grain only, never striped)
    ctx.fillStyle = '#8b8f62';
    ctx.fillRect(0, 0, size * 0.10, size);
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(220,230,175,0.12)' : 'rgba(30,42,18,0.14)';
      ctx.fillRect(rand() * size * 0.09, 0, 1.4, size);
    }
    const drawSingleCuticle = (cxN, wN, bodyCol, rimCol, midCol) => {
      const cx = cxN * size, hw = wN * size * 0.5;
      const yTop = size * 0.06, yBot = size * 0.94, h = yBot - yTop;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx, yBot);
      ctx.bezierCurveTo(cx - hw * 1.05, yBot - h * 0.25, cx - hw * 1.02, yTop + h * 0.26, cx - hw * 0.16, yTop + h * 0.03);
      ctx.quadraticCurveTo(cx, yTop - h * 0.01, cx + hw * 0.16, yTop + h * 0.03);
      ctx.bezierCurveTo(cx + hw * 1.02, yTop + h * 0.26, cx + hw * 1.05, yBot - h * 0.25, cx, yBot);
      ctx.closePath();
      const grad = ctx.createRadialGradient(cx - hw * 0.15, yTop + h * 0.42, hw * 0.08, cx, yTop + h * 0.50, hw * 1.15);
      grad.addColorStop(0, bodyCol);
      grad.addColorStop(0.75, bodyCol);
      grad.addColorStop(1, rimCol);
      ctx.fillStyle = grad;
      ctx.fill();
      // Subtle midrib groove
      ctx.beginPath();
      ctx.moveTo(cx, yBot - h * 0.04);
      ctx.lineTo(cx, yTop + h * 0.12);
      ctx.strokeStyle = midCol;
      ctx.lineWidth = Math.max(1.5, size * 0.009);
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    };
    // Zone 1 (u 0.14..0.52): young fresh boxwood oval
    drawSingleCuticle(0.33, 0.36, '#dae8b4', '#b4c986', 'rgba(242, 252, 206, 0.45)');
    // Zone 2 (u 0.58..0.96): deeper mature boxwood oval
    drawSingleCuticle(0.77, 0.36, '#bfd494', '#97b268', 'rgba(226, 240, 180, 0.38)');
  } else if (kind === 'sprig_card') {
    // Two painted botanical boxwood sprig clusters (left u:0..0.5, right u:0.5..1) with crisp alpha cutout
    ctx.clearRect(0, 0, size, size);
    const drawSprigCluster = (cxN, flipBias) => {
      const cx = cxN * size, w = size * 0.44, h = size * 0.90;
      const yBot = size * 0.94, yTop = size * 0.08;
      // Slender woody main stem + 2 side forks
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#7c8256';
      ctx.lineWidth = Math.max(1.4, size * 0.016);
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.04 * flipBias, yBot);
      ctx.quadraticCurveTo(cx + w * 0.06 * flipBias, size * 0.52, cx, yTop + h * 0.08);
      ctx.stroke();
      ctx.lineWidth = Math.max(1.0, size * 0.011);
      ctx.beginPath();
      ctx.moveTo(cx + w * 0.02 * flipBias, size * 0.62);
      ctx.quadraticCurveTo(cx + w * 0.18 * flipBias, size * 0.48, cx + w * 0.25 * flipBias, size * 0.36);
      ctx.moveTo(cx - w * 0.01 * flipBias, size * 0.45);
      ctx.quadraticCurveTo(cx - w * 0.16 * flipBias, size * 0.34, cx - w * 0.24 * flipBias, size * 0.22);
      ctx.stroke();

      const drawLeaf = (lx, ly, ang, len, wid, tone) => {
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(ang);
        // Subtle occlusion shadow beneath leaf
        ctx.beginPath();
        ctx.moveTo(0, len * 0.05);
        ctx.bezierCurveTo(-wid * 0.95, -len * 0.28, -wid * 0.85, -len * 0.78, 0, -len);
        ctx.bezierCurveTo(wid * 0.85, -len * 0.78, wid * 0.95, -len * 0.28, 0, len * 0.05);
        ctx.closePath();
        ctx.fillStyle = tone === 0 ? '#9ab66e' : (tone === 1 ? '#bdd492' : '#dceab8');
        ctx.fill();
        ctx.strokeStyle = 'rgba(58, 78, 34, 0.42)';
        ctx.lineWidth = Math.max(0.7, size * 0.005);
        ctx.stroke();
        // Bright central rib highlight
        ctx.beginPath();
        ctx.moveTo(0, -len * 0.08);
        ctx.lineTo(0, -len * 0.84);
        ctx.strokeStyle = 'rgba(248, 255, 224, 0.45)';
        ctx.lineWidth = Math.max(0.7, size * 0.0045);
        ctx.stroke();
        ctx.restore();
      };
      const leaves = [
        [cx - w * 0.06, size * 0.80, -0.75, h * 0.22, w * 0.15, 0],
        [cx + w * 0.07, size * 0.78,  0.72, h * 0.22, w * 0.15, 0],
        [cx - w * 0.10, size * 0.64, -0.92, h * 0.23, w * 0.16, 0],
        [cx + w * 0.11, size * 0.61,  0.88, h * 0.23, w * 0.16, 1],
        [cx + w * 0.22 * flipBias, size * 0.46, 0.95 * flipBias, h * 0.21, w * 0.14, 1],
        [cx + w * 0.24 * flipBias, size * 0.36, 0.48 * flipBias, h * 0.19, w * 0.13, 2],
        [cx - w * 0.18 * flipBias, size * 0.38, -0.85 * flipBias, h * 0.21, w * 0.14, 1],
        [cx - w * 0.22 * flipBias, size * 0.25, -0.45 * flipBias, h * 0.19, w * 0.13, 2],
        [cx - w * 0.04, size * 0.48, -0.35, h * 0.22, w * 0.15, 1],
        [cx + w * 0.05, size * 0.42,  0.42, h * 0.22, w * 0.15, 1],
        [cx - w * 0.07, size * 0.30, -0.58, h * 0.21, w * 0.14, 2],
        [cx + w * 0.08, size * 0.27,  0.55, h * 0.21, w * 0.14, 2],
        [cx - w * 0.02, size * 0.19, -0.24, h * 0.18, w * 0.12, 2],
        [cx + w * 0.03, size * 0.17,  0.22, h * 0.17, w * 0.11, 2],
      ];
      for (const [lx, ly, ang, len, wid, tone] of leaves) drawLeaf(lx, ly, ang, len, wid, tone);
    };
    drawSprigCluster(0.25, 1);
    drawSprigCluster(0.75, -1);
    // RGB color bleed: fill transparent texels with foliage green (alpha=0) so mipmaps never get dark fringes
    try {
      const id = ctx.getImageData(0, 0, size, size), px = id.data;
      for (let i = 0; i < px.length; i += 4) {
        if (px[i + 3] === 0) { px[i] = 110; px[i + 1] = 148; px[i + 2] = 62; }
      }
      ctx.putImageData(id, 0, 0);
    } catch (_) {}
  } else if (kind === 'petal') {
    // Velvety botanical flower petal mask with delicate radial veins and soft rounded rim
    ctx.clearRect(0, 0, size, size);
    const cx = size * 0.5, yBot = size * 0.96, yTop = size * 0.04, h = yBot - yTop;
    ctx.beginPath();
    ctx.moveTo(cx - size * 0.08, yBot);
    ctx.bezierCurveTo(size * 0.04, yBot - h * 0.32, size * 0.02, yTop + h * 0.18, cx - size * 0.18, yTop + h * 0.05);
    ctx.quadraticCurveTo(cx, yTop - h * 0.02, cx + size * 0.18, yTop + h * 0.05);
    ctx.bezierCurveTo(size * 0.98, yTop + h * 0.18, size * 0.96, yBot - h * 0.32, cx + size * 0.08, yBot);
    ctx.closePath();
    const grad = ctx.createRadialGradient(cx, yBot - h * 0.25, size * 0.04, cx, yBot - h * 0.45, size * 0.55);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.55, '#faf7f4');
    grad.addColorStop(1, '#e8e2de');
    ctx.fillStyle = grad;
    ctx.fill();
    for (let v = -3; v <= 3; v++) {
      ctx.beginPath();
      ctx.moveTo(cx + v * size * 0.015, yBot - h * 0.04);
      ctx.quadraticCurveTo(cx + v * size * 0.06, yBot - h * 0.45, cx + v * size * 0.11, yTop + h * 0.08);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
      ctx.lineWidth = Math.max(1.0, size * 0.005);
      ctx.stroke();
    }
  } else if (kind === 'foliage') {
    // Bright neutral botanical boxwood/oak leaf mosaic (never darkens foliage colors)
    ctx.fillStyle = '#b4beac';
    ctx.fillRect(0, 0, size, size);
    const leafCount = Math.min(size * 6, 3600);
    for (let i = 0; i < leafCount; i++) {
      const lx = rand() * size, ly = rand() * size;
      const rx = 3.0 + rand() * 4.8, ry = rx * (0.55 + rand() * 0.28);
      const ang = rand() * Math.PI * 2;
      const tone = Math.floor(195 + rand() * 60);
      const col = `rgb(${tone},${Math.min(255, tone + 6)},${Math.max(0, tone - 8)})`;
      for (const ox of [0, -size, size]) {
        if (lx + ox < -14 || lx + ox > size + 14) continue;
        for (const oy of [0, -size, size]) {
          if (ly + oy < -14 || ly + oy > size + 14) continue;
          ctx.fillStyle = 'rgba(55, 68, 48, 0.28)';
          ctx.beginPath();
          if (ctx.ellipse) ctx.ellipse(lx + ox + 1.0, ly + oy + 1.2, rx, ry, ang, 0, Math.PI * 2);
          else ctx.arc(lx + ox + 1.0, ly + oy + 1.2, rx * 0.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = col;
          ctx.beginPath();
          if (ctx.ellipse) ctx.ellipse(lx + ox, ly + oy, rx, ry, ang, 0, Math.PI * 2);
          else ctx.arc(lx + ox, ly + oy, rx * 0.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  } else {
    // Plaster / Default wall
    ctx.fillStyle = '#f5f0e6';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < size * 18; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,.14)' : 'rgba(40,32,22,.06)';
      ctx.fillRect(rand() * size, rand() * size, 1.5, 1.5);
    }
  }

  const t = new THREE.CanvasTexture(c);
  t._origImage = c;
  t.wrapS = t.wrapT = kind === 'sprig_card' ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.encoding = THREE.sRGBEncoding;
  t.anisotropy = G.current ? G.current.anisotropy : 1;
  textures.set(kind, t); return t;
}

function bumpTexture(kind) {
  const key = 'bump_' + kind;
  if (textures.has(key)) return textures.get(key);
  const size = (kind === 'brick' || kind === 'stone' || kind === 'tile') ? 256 : Math.min(256, Math.max(128, G.current ? G.current.texture : 256)), c = canvas(size);
  if (!c) return null;
  const ctx = c.getContext('2d');
  let seed = 129;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  if (kind === 'brick') {
    // Ultra-smooth architectural bump map: soft recessed mortar (#4a4a4a), raised tactile brick face (#c8c8c8)
    ctx.fillStyle = '#4a4a4a';
    ctx.fillRect(0, 0, size, size);

    // Sandy aggregate micro-roughness in mortar joints
    for (let i = 0; i < size * 10; i++) {
      ctx.fillStyle = rand() > 0.5 ? '#585858' : '#3e3e3e';
      ctx.fillRect(rand() * size, rand() * size, 1.2, 1.2);
    }

    const cols = 8, rows = 26;
    const brickW = size / cols;
    const rowH = size / rows;
    const mortarY = Math.max(2.5, rowH * 0.125);
    const mortarX = Math.max(2.8, brickW * 0.045);
    const bw = brickW - mortarX;
    const bh = rowH - mortarY;
    const cr = Math.min(3.0, bh * 0.12);

    const drawBumpBrick = (bx, by, bRand) => {
      // Base raised brick face with soft chamfered transition
      ctx.fillStyle = '#b6b6b6';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, cr);
      else ctx.rect(bx, by, bw, bh);
      ctx.fill();

      // Raised plateau
      const pad = Math.min(2.0, Math.min(bw, bh) * 0.08);
      ctx.fillStyle = '#cccccc';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(bx + pad, by + pad, bw - pad * 2, bh - pad * 2, cr * 0.7);
      else ctx.rect(bx + pad, by + pad, bw - pad * 2, bh - pad * 2);
      ctx.fill();

      // Gentle organic clay surface clefts
      for (let k = 0; k < 2; k++) {
        const cy = by + pad + bRand() * (bh - pad * 2);
        ctx.fillStyle = 'rgba(140,140,140,0.22)';
        ctx.fillRect(bx + pad, cy, bw - pad * 2, 1.2);
      }

      // Micro surface clay pores
      for (let k = 0; k < 12; k++) {
        ctx.fillStyle = bRand() > 0.5 ? '#dedede' : '#9a9a9a';
        ctx.fillRect(bx + bRand() * bw, by + bRand() * bh, 1.2, 1.2);
      }
    };

    for (let r = 0; r < rows; r++) {
      const y = r * rowH + mortarY / 2;
      const offset = (r % 2) * (brickW / 2);
      for (let x = offset - brickW; x < size + brickW; x += brickW) {
        const colIndex = ((Math.round((x - offset) / brickW) % cols) + cols) % cols;
        let bSeed = (r * 7919 + colIndex * 6271 + 3821) >>> 0;
        const bRand = () => { bSeed = (bSeed * 1664525 + 1013904223) >>> 0; return bSeed / 4294967296; };

        drawBumpBrick(x, y, bRand);

        if (x < 0) {
          let wrapSeed = (r * 7919 + colIndex * 6271 + 3821) >>> 0;
          const wrapRand = () => { wrapSeed = (wrapSeed * 1664525 + 1013904223) >>> 0; return wrapSeed / 4294967296; };
          drawBumpBrick(x + size, y, wrapRand);
        } else if (x + bw > size) {
          let wrapSeed = (r * 7919 + colIndex * 6271 + 3821) >>> 0;
          const wrapRand = () => { wrapSeed = (wrapSeed * 1664525 + 1013904223) >>> 0; return wrapSeed / 4294967296; };
          drawBumpBrick(x - size, y, wrapRand);
        }
      }
    }
  } else if (kind === 'stone') {
    // Ultra-crisp architectural stone pavers: deep recessed mortar joints (#151515), raised dressed stone face (#ffffff)
    ctx.fillStyle = '#151515';
    ctx.fillRect(0, 0, size, size);
    const rows = 6, rowH = size / rows, mortar = 2.0;
    for (let r = 0; r < rows; r++) {
      const y = r * rowH + mortar / 2, h = rowH - mortar;
      let x = -((r * 73) % 90);
      while (x < size + 120) {
        const sw = (size / 3.4) * (0.65 + rand() * 0.75);
        const bw = sw - mortar;

        // Base stone height with subtle chamfered edge falloff
        ctx.fillStyle = '#b8b8b8';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x, y, bw, h, 2.5);
        else ctx.rect(x, y, bw, h);
        ctx.fill();

        // Raised plateau
        const pad = Math.min(3, Math.min(bw, h) * 0.12);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x + pad, y + pad, bw - pad * 2, h - pad * 2, 2);
        else ctx.rect(x + pad, y + pad, bw - pad * 2, h - pad * 2);
        ctx.fill();

        // Subtle organic surface cleft variation
        for (let k = 0; k < 2; k++) {
          const cy = y + pad + rand() * (h - pad * 2);
          ctx.fillStyle = 'rgba(125,125,125,0.25)';
          ctx.fillRect(x + pad, cy, bw - pad * 2, 1.2);
        }

        x += sw;
      }
    }
  } else if (kind === 'wood') {
    ctx.fillStyle = '#d0d0d0';
    ctx.fillRect(0, 0, size, size);
    const planks = 8, pW = size / planks;
    for (let p = 0; p < planks; p++) {
      const px = p * pW;
      ctx.fillStyle = '#606060';
      ctx.fillRect(px + pW - 1.5, 0, 1.5, size);
      ctx.fillStyle = '#e0e0e0';
      ctx.fillRect(px, 0, 1.0, size);
    }
  } else if (kind === 'tile') {
    // Square floor tile heightmap: dark recessed grout, beveled chamfer, raised face
    ctx.fillStyle = '#101010';
    ctx.fillRect(0, 0, size, size);
    const cols = 4, rows = 4, tW = size / cols, tH = size / rows, grout = 2.4;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = c * tW + grout / 2, y = r * tH + grout / 2;
        const w = tW - grout, h = tH - grout;
        ctx.fillStyle = '#d8d8d8';
        ctx.fillRect(x, y, w, h);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x + 1.5, y + 1.5, w - 3, h - 3);
      }
    }
  } else if (kind === 'concrete') {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < size * 5; i++) {
      ctx.fillStyle = rand() > 0.5 ? '#888888' : '#787878';
      ctx.fillRect(rand() * size, rand() * size, 2.0, 2.0);
    }
  } else if (kind === 'marble') {
    // Smooth polished marble slab with subtle natural micro-relief
    ctx.fillStyle = '#d8d8d8';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < size * 6; i++) {
      ctx.fillStyle = rand() > 0.5 ? '#e2e2e2' : '#cecece';
      ctx.fillRect(rand() * size, rand() * size, 3.0, 3.0);
    }
  } else if (kind === 'fabric') {
    // Fine woven textile micro-bump (velvet/upholstery grain, not coarse pebbles)
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 2) {
      ctx.fillStyle = y % 4 === 0 ? '#8c8c8c' : '#747474';
      ctx.fillRect(0, y, size, 1);
    }
    for (let x = 0; x < size; x += 2) {
      ctx.fillStyle = x % 4 === 0 ? '#8a8a8a' : '#767676';
      ctx.fillRect(x, 0, 1, size);
    }
  } else if (kind === 'shiplap') {
    ctx.fillStyle = '#e8e8e8';
    ctx.fillRect(0, 0, size, size);
    const boards = 10, bH = size / boards;
    for (let b = 0; b < boards; b++) {
      const by = b * bH;
      ctx.fillStyle = '#050505';
      ctx.fillRect(0, by + bH - 2.5, size, 2.5);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, by, size, 1.2);
    }
  } else if (kind === 'grass') {
    ctx.fillStyle = '#606060';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < size * 16; i++) {
      ctx.fillStyle = rand() > 0.5 ? '#808080' : '#454545';
      ctx.fillRect(rand() * size, rand() * size, 1.4, 2.5);
    }
  } else if (kind === 'gravel') {
    // Heightmap for pebbles: dark mortar/ground (#404040), bright curved pebble domes (#c8c8c8)
    ctx.fillStyle = '#404040';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < size * 10; i++) {
      ctx.fillStyle = rand() > 0.5 ? '#555555' : '#333333';
      ctx.fillRect(rand() * size, rand() * size, 1.4, 1.4);
    }
    const pebbleCount = Math.min(size * 1.8, 1200);
    for (let i = 0; i < pebbleCount; i++) {
      const px = rand() * size, py = rand() * size;
      const rx = 3.5 + rand() * 5.5, ry = rx * (0.7 + rand() * 0.5);
      const rot = rand() * Math.PI;
      if (ctx.createRadialGradient) {
        try {
          const grad = ctx.createRadialGradient(px, py, 0, px, py, rx);
          grad.addColorStop(0, '#e5e5e5');
          grad.addColorStop(0.7, '#a0a0a0');
          grad.addColorStop(1, '#404040');
          ctx.fillStyle = grad;
          ctx.beginPath();
          if (ctx.ellipse) ctx.ellipse(px, py, rx, ry, rot, 0, Math.PI * 2);
          else ctx.arc(px, py, rx, 0, Math.PI * 2);
          ctx.fill();
        } catch (_) {}
      } else {
        ctx.fillStyle = '#b0b0b0';
        ctx.beginPath(); ctx.arc(px, py, rx, 0, Math.PI * 2); ctx.fill();
      }
    }
  } else if (kind === 'dirt') {
    // Soil granular roughness
    ctx.fillStyle = '#707070';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < size * 24; i++) {
      const v = Math.floor(40 + rand() * 140).toString(16).padStart(2, '0');
      ctx.fillStyle = '#' + v + v + v;
      ctx.fillRect(rand() * size, rand() * size, 1.4 + rand() * 1.8, 1.4 + rand() * 1.8);
    }
  } else if (kind === 'foliage') {
    // Crisp botanical leaf relief bump map
    ctx.fillStyle = '#555555';
    ctx.fillRect(0, 0, size, size);
    const leafCount = Math.min(size * 5, 3000);
    for (let i = 0; i < leafCount; i++) {
      const lx = rand() * size, ly = rand() * size;
      const rx = 3.2 + rand() * 5.0, ry = rx * 0.65;
      const ang = rand() * Math.PI * 2;
      const v = Math.floor(130 + rand() * 115);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.beginPath();
      if (ctx.ellipse) ctx.ellipse(lx, ly, rx, ry, ang, 0, Math.PI * 2);
      else ctx.arc(lx, ly, rx * 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'brick_white') {
    return bumpTexture('brick');
  } else {
    // Plaster subtle stipple
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < size * 12; i++) {
      ctx.fillStyle = rand() > 0.5 ? '#999999' : '#666666';
      ctx.fillRect(rand() * size, rand() * size, 1.5, 1.5);
    }
  }

  const t = new THREE.CanvasTexture(c);
  t._origImage = c;
  t.wrapS = t.wrapT = kind === 'sprig_card' ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.encoding = THREE.sRGBEncoding;
  t.anisotropy = G.current ? G.current.anisotropy : 1;
  textures.set(key, t); return t;
}

const shouldKeepPBR = kind =>
  /metal|glass|water|ceramic|marble/.test(kind) || kind === 'glow' || kind === 'led_red' || kind === 'led_white';

G.material = function (kind, color) {
  const key = kind + ':' + (color || '');
  if (materials.has(key)) return materials.get(key);
  const smooth = /metal|glass|water|ceramic|marble/.test(kind);
  const m = new THREE.MeshStandardMaterial({
    color: color || 0xffffff,
    roughness: kind === 'glass' ? 0.04 : (kind === 'marble' ? 0.14 : (kind === 'cab_paint' ? 0.40 : (kind === 'cab_wood' ? 0.48 : (smooth ? 0.22 : (kind === 'concrete' ? 0.88 : (kind === 'dirt' ? 0.94 : (kind === 'gravel' ? 0.86 : (kind === 'stone' ? 0.76 : (kind === 'brick' || kind === 'brick_white' ? 0.90 : (kind === 'wood' || kind === 'shiplap' ? 0.58 : 0.82)))))))))),
    metalness: kind === 'metal' ? 0.55 : (kind === 'glass' ? 0.12 : (kind === 'marble' ? 0.05 : (kind === 'cab_paint' ? 0.02 : 0))),
    map: (kind === 'glass' || kind === 'cab_paint') ? null : texture(kind === 'art' ? 'art' : kind === 'water' ? 'water' :
      kind === 'wood' ? 'wood' : kind === 'cab_wood' ? 'cab_wood' : kind === 'fabric' ? 'fabric' :
      kind === 'grass' ? 'grass' : kind === 'tile' ? 'tile' :
      kind === 'concrete' ? 'concrete' : kind === 'marble' ? 'marble' :
      kind === 'shiplap' ? 'shiplap' : kind === 'brick_white' ? 'brick_white' :
      kind === 'brick' ? 'brick' : kind === 'stone' ? 'stone' :
      kind === 'gravel' ? 'gravel' : kind === 'dirt' ? 'dirt' : kind === 'foliage' ? 'foliage' : kind === 'leaf_cards' ? 'leaf_cards' : kind === 'sprig_card' ? 'sprig_card' : kind === 'petal' ? 'petal' : 'plaster'),
  });
  /* sky IBL is a fill, not a second sun — keeps shadows readable      */
  m.envMapIntensity = kind === 'glass' ? 1.4 : (smooth ? 0.95 : (kind === 'cab_paint' ? 0.55 : (kind === 'cab_wood' ? 0.50 : (kind === 'stone' || kind === 'gravel' ? 0.60 : (kind === 'dirt' ? 0.35 : (kind === 'concrete' ? 0.55 : (kind === 'brick' || kind === 'brick_white' ? 0.45 : 0.5)))))));
  m.userData.envBase = m.envMapIntensity;
  if (kind === 'leaf_cards' || kind === 'sprig_card') {
    m.side = THREE.DoubleSide;
    m.roughness = 0.72;
    m.envMapIntensity = G.touch ? 0 : 0.28;
    m.userData.envBase = m.envMapIntensity;
    m.userData.fastFoliage = true;
    if (kind === 'sprig_card') m.alphaTest = 0.45;
    G.windify(m);
  }
  if (kind === 'petal') {
    m.alphaTest = 0.42;
    m.side = THREE.DoubleSide;
    m.roughness = 0.44;
    m.envMapIntensity = 0.36;
    m.userData.envBase = m.envMapIntensity;
  }
  const isMasonry = kind === 'brick' || kind === 'brick_white' || kind === 'stone' || kind === 'tile';
  if (isMasonry || (!G.touch && (kind === 'wood' || kind === 'cab_wood' || kind === 'concrete' || kind === 'shiplap' || kind === 'grass' || kind === 'gravel' || kind === 'dirt' || kind === 'marble' || kind === 'fabric' || kind === 'foliage'))) {
    m.bumpMap = bumpTexture(kind === 'brick_white' ? 'brick' : (kind === 'cab_wood' ? 'wood' : kind));
    m.bumpScale = kind === 'foliage' ? 0.28 : (kind === 'grass' ? 0.12 : (kind === 'gravel' ? 0.26 : (kind === 'dirt' ? 0.24 : (kind === 'stone' ? 0.22 : (kind === 'marble' ? 0.18 : (kind === 'fabric' ? 0.028 : (kind === 'concrete' ? 0.06 : (kind === 'shiplap' ? 0.22 : (kind === 'brick' || kind === 'brick_white' ? 0.10 : (kind === 'wood' ? 0.10 : (kind === 'cab_wood' ? 0.05 : 0.25)))))))))));
    if (kind === 'grass' || kind === 'dirt' || kind === 'gravel' || kind === 'fabric' || kind === 'foliage' || kind === 'shiplap' || kind === 'wood' || kind === 'cab_wood' || kind === 'concrete' || kind === 'marble') m.userData.noPom = true;
  }
  if (kind === 'glass') {
    m.transparent = true; m.opacity = 0.26; m.depthWrite = false;
    m.side = THREE.DoubleSide;
    m.emissive.set(0xffc27a); m.emissiveIntensity = 0;   // warm glow at night
    m.userData.nightGlow = 0.55;
  }
  if (kind === 'glow') {                                  // lamp shades
    m.emissive.set(0xffa64d); m.emissiveIntensity = 0;
    m.userData.nightGlow = 1.3;
  }
  if (kind === 'led_red') {
    m.emissive.set(0xdc0000); m.emissiveIntensity = 0.25;
    m.userData.nightGlow = 0.85;
  }
  if (kind === 'led_white') {
    m.emissive.set(0xf8fafc); m.emissiveIntensity = 0.15;
    m.userData.nightGlow = 1.25;
  }
  if (kind === 'water') {
    G.waterMap = m.map;
    m.bumpMap = m.map; m.bumpScale = 0.8; m.roughness = 0.08;   // moving sun glints
  }
  if (shouldKeepPBR(kind)) m.userData.keepPBR = true;
  m.userData.shared3d = true;
  G.withWallOcclusion(m);
  materials.set(key, m); return m;
};
/* tileable ripple normal map — a few integer-frequency sine waves so
   the edges wrap; the gradient of that heightfield becomes RGB         */
function waterNormal() {
  const key = 'waterNormal';
  if (textures.has(key)) return textures.get(key);
  const size = 128, c = canvas(size);
  if (!c) return null;
  const ctx = c.getContext('2d'), img = ctx.createImageData(size, size);
  const H = (x, y) =>
    Math.sin(x / size * Math.PI * 6) * Math.cos(y / size * Math.PI * 4) * 0.55 +
    Math.sin(x / size * Math.PI * 10 + y / size * Math.PI * 4) * 0.3 +
    Math.cos(x / size * Math.PI * 4 - y / size * Math.PI * 12) * 0.35;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = H((x + 1) % size, y) - H((x + size - 1) % size, y);
    const dy = H(x, (y + 1) % size) - H(x, (y + size - 1) % size);
    const i = (y * size + x) * 4;
    img.data[i]     = Math.max(0, Math.min(255, 128 - dx * 700));
    img.data[i + 1] = Math.max(0, Math.min(255, 128 - dy * 700));
    img.data[i + 2] = 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  G._waterN = t;
  textures.set(key, t); return t;
}
/* pool caustics — the dancing light-web on the floor is a Voronoi edge
   field: bright where the 1st/2nd nearest feature points are tied      */
function causticTexture() {
  const key = 'caustics';
  if (textures.has(key)) return textures.get(key);
  const size = 256, c = canvas(size);
  if (!c) return null;
  const ctx = c.getContext('2d'), img = ctx.createImageData(size, size);
  let seed = 77;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const pts = [];
  for (let i = 0; i < 34; i++) pts.push([rand(), rand()]);
  /* toroidal distance so the tile wraps */
  const d2 = (x, y, p) => {
    let dx = Math.abs(x - p[0]); if (dx > 0.5) dx = 1 - dx;
    let dy = Math.abs(y - p[1]); if (dy > 0.5) dy = 1 - dy;
    return dx * dx + dy * dy;
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    let f1 = 9, f2 = 9;
    for (const p of pts) { const d = d2(u, v, p); if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d; }
    const edge = Math.sqrt(f2) - Math.sqrt(f1);            // ≈0 at cell borders
    const w = Math.max(0, 1 - edge * 9);
    const b = Math.min(255, Math.pow(w, 5) * 255);
    const i = (y * size + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = b; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.center.set(0.5, 0.5);                          // rotate around the tile centre
  G._caustics = t;
  textures.set(key, t); return t;
}
/* pool water surface: transparent so the tiled floor shows through,
   normal-map ripples + env glints on PBR tiers; Lambert fallback still
   gets vertex waves + transparency so it reads as water on Low        */
G.poolWater = function () {
  const surf = G.current.lite ?
    new THREE.MeshLambertMaterial({ color: 0x1b96c4, transparent: true, opacity: 0.58 }) :
    new THREE.MeshStandardMaterial({
      color: 0x1a94c2, transparent: true, opacity: 0.55, roughness: 0.08, metalness: 0.04,
      normalMap: waterNormal(), envMapIntensity: 1.0,
    });
  if (surf.normalScale) surf.normalScale.set(0.45, 0.45);
  surf.depthWrite = false; surf.side = THREE.DoubleSide;
  surf.userData.shared3d = false;
  surf.userData.keepPBR = true;
  G.withWallOcclusion(surf);
  const caustic = new THREE.MeshBasicMaterial({
    map: causticTexture(), transparent: true, opacity: 0.45,
    blending: THREE.AdditiveBlending, depthWrite: false, color: 0xa6e3ff,
  });
  caustic.userData.shared3d = false;
  const basin = G.worldUV(G.material('tile', '#6ec4d8').clone(), 7);
  basin.userData.shared3d = false;
  basin.side = THREE.DoubleSide;                   // basin wall planes face inward
  return { surf, caustic, basin };
};
/* same look as G.material, but tinted per vertex — used by baked
   (merged) furniture where each part carries its own colour           */
G.vertexColorMaterial = function (kind, color) {
  const key = 'vc:' + kind + ':' + (color || '');
  if (materials.has(key)) return materials.get(key);
  const m = G.material(kind, color).clone();
  m.vertexColors = true;
  if (shouldKeepPBR(kind)) m.userData.keepPBR = true;
  m.userData.shared3d = true;
  if (kind === 'leaf_cards' || kind === 'sprig_card') m.userData.fastFoliage = true;
  G.withWallOcclusion(m);
  if (kind === 'foliage' || kind === 'leaf_cards' || kind === 'sprig_card' || kind === 'petal') G.windify(m);
  materials.set(key, m); return m;
};
/* ---------- living-world hooks ---------- */
G.wind = { value: 0 };
/* leaves sway: displacement grows with height above the ground, phase
   varies across the yard so plants don't move in lockstep            */
function patchMirroredInstancing(shader) {
  shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', `
    #include <beginnormal_vertex>
    #ifdef USE_INSTANCING
      if (dot(cross(instanceMatrix[0].xyz, instanceMatrix[1].xyz), instanceMatrix[2].xyz) < 0.0) objectNormal = -objectNormal;
    #endif`);
}
G.windify = function (m) {
  G.withWallOcclusion(m);
  const prevCompile = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey;
  m.onBeforeCompile = function (shader, r) {
    if (prevCompile) prevCompile.call(this, shader, r);
    patchMirroredInstancing(shader);
    if (G.touch && this && this.userData && this.userData.fastFoliage && THREE.ShaderChunk && THREE.ShaderChunk.lights_fragment_begin) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>',
        THREE.ShaderChunk.lights_fragment_begin.replace('#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )', '#if 0'));
    }
    // Cheap 1-sine sway on mobile/Lambert, full multi-harmonic sway on desktop PBR
    const cheapWind = G.touch || (this && this.isMeshLambertMaterial);
    shader.uniforms.uWind = G.wind;
    shader.vertexShader = 'uniform float uWind;\n' + shader.vertexShader.replace('#include <project_vertex>', cheapWind ? `
      vec4 mvPosition = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
      #endif
      float hw = clamp(mvPosition.y / 28., 0., 1.);
      mvPosition.x += sin(uWind * 1.8 + mvPosition.x * .05 + mvPosition.z * .04) * 1.15 * hw * hw;
      mvPosition = modelViewMatrix * mvPosition;
      gl_Position = projectionMatrix * mvPosition;` : `
      vec4 mvPosition = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
      #endif
      float hw = clamp(mvPosition.y / 28., 0., 1.); hw *= hw;
      mvPosition.x += (sin(uWind * 1.6 + mvPosition.x * .045 + mvPosition.z * .03) + .5 * sin(uWind * 2.9 + mvPosition.z * .08)) * 1.3 * hw;
      mvPosition.z += cos(uWind * 1.3 + mvPosition.x * .05) * .9 * hw;
      mvPosition = modelViewMatrix * mvPosition;
      gl_Position = projectionMatrix * mvPosition;`);
  };
  m.customProgramCacheKey = chainCacheKey(prevKey, 'wind');
  return m;
};
const tracked = new Set();          // per-level clones (walls, ground…) — cleared each build
G.track = m => { tracked.add(m); return m; };
G.untrackAll = () => tracked.clear();
const eachPBR = fn => { for (const m of materials.values()) fn(m); for (const m of tracked) fn(m); };
/* sky reflections fade with daylight — no environment rebuild needed  */
G.setEnvScale = f => eachPBR(m => {
  if (m.userData.envBase !== undefined) m.envMapIntensity = m.userData.envBase * f;
});
/* lamp shades and window glass glow after dark                        */
G.setNight = n => eachPBR(m => {
  if (!m.userData.nightGlow) return;
  m.emissiveIntensity = m.userData.nightGlow * n;
  const l = liteOf.get(m);
  if (l) { l.emissive.copy(m.emissive); l.emissiveIntensity = m.emissiveIntensity; }
});
// World-space UVs keep grain and plaster the same scale on long wall instances.
G.worldUV = function (mat, scale, opts) {
  G.withWallOcclusion(mat);
  const sVal = Number(scale) || 1;
  const isOrganic = !!(opts && opts.organic) || !!(mat && mat.userData && mat.userData.organicTile);
  const usePom = !isOrganic && !(mat && mat.userData && mat.userData.noPom);
  mat.userData.worldScale = sVal;
  if (isOrganic) mat.userData.organicTile = true;
  const prevCompile = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = function (shader, r) {
    if (prevCompile) prevCompile.call(this, shader, r);
    const ws = (this && this.userData && this.userData.worldScale) || sVal;
    shader.uniforms.uWorldScale = { value: ws };
    shader.uniforms.uPomEnabled = pomUniform;
    shader.vertexShader = 'varying vec3 vSurfaceP; varying vec3 vSurfaceN;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <worldpos_vertex>', `
      #include <worldpos_vertex>
      vec4 surfaceP = vec4(transformed, 1.0);
      vec3 surfaceN = normal;
      #ifdef USE_INSTANCING
        surfaceP = instanceMatrix * surfaceP;
        surfaceN = mat3(instanceMatrix) * surfaceN;
      #endif
      vSurfaceP = (modelMatrix * surfaceP).xyz;
      vSurfaceN = normalize(mat3(modelMatrix) * surfaceN);
    `);
    const organicHelpers = isOrganic ? `
      float orgHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float orgNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(orgHash(i), orgHash(i + vec2(1.0, 0.0)), u.x),
          mix(orgHash(i + vec2(0.0, 1.0)), orgHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      vec2 orgTileUV(vec2 uv, vec2 cell, float layerId) {
        float h1 = orgHash(cell + vec2(layerId * 17.3, layerId * 31.7));
        float h2 = orgHash(cell * 1.37 + vec2(5.2 + layerId * 11.1, 9.8));
        float rot = floor(h1 * 4.0);
        vec2 c = uv - 0.5;
        vec2 r = c;
        if (rot > 2.5) r = vec2(-c.y, c.x);
        else if (rot > 1.5) r = vec2(-c.x, -c.y);
        else if (rot > 0.5) r = vec2(c.y, -c.x);
        return r + 0.5 + vec2(h1 * 0.43, h2 * 0.43);
      }
      vec4 sampleOrganicMap(sampler2D tex, vec2 uv) {
        vec2 uv00 = uv;
        vec2 uv10 = uv + vec2(0.5, 0.0);
        vec2 uv01 = uv + vec2(0.0, 0.5);
        vec2 uv11 = uv + vec2(0.5, 0.5);
        vec2 f = fract(uv);
        float sx = sin(3.14159265 * f.x); sx *= sx;
        float cx = 1.0 - sx;
        float sy = sin(3.14159265 * f.y); sy *= sy;
        float cy = 1.0 - sy;
        float w00 = sx * sy; w00 *= w00;
        float w10 = cx * sy; w10 *= w10;
        float w01 = sx * cy; w01 *= w01;
        float w11 = cx * cy; w11 *= w11;
        float wSum = max(w00 + w10 + w01 + w11, 0.0001);
        vec4 s00 = texture2D(tex, orgTileUV(fract(uv00), floor(uv00), 1.0));
        vec4 s10 = texture2D(tex, orgTileUV(fract(uv10), floor(uv10), 2.0));
        vec4 s01 = texture2D(tex, orgTileUV(fract(uv01), floor(uv01), 3.0));
        vec4 s11 = texture2D(tex, orgTileUV(fract(uv11), floor(uv11), 4.0));
        return (s00 * w00 + s10 * w10 + s01 * w01 + s11 * w11) / wSum;
      }
    ` : '';
    shader.fragmentShader = 'varying vec3 vSurfaceP; varying vec3 vSurfaceN;\nuniform float uWorldScale;\nuniform float uPomEnabled;\nvec2 gBaseUV = vec2(0.0);\nvec2 gPomUV = vec2(0.0);\n' + organicHelpers + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <bumpmap_pars_fragment>', `
      #ifdef USE_BUMPMAP
        uniform sampler2D bumpMap;
        uniform float bumpScale;
        vec2 dHdxy_fwd() {
          vec2 dSTdx = dFdx(gBaseUV);
          vec2 dSTdy = dFdy(gBaseUV);
          float Hll = bumpScale * texture2D(bumpMap, gPomUV).x;
          float dBx = bumpScale * texture2D(bumpMap, gPomUV + dSTdx).x - Hll;
          float dBy = bumpScale * texture2D(bumpMap, gPomUV + dSTdy).x - Hll;
          return vec2(dBx, dBy);
        }
        vec3 perturbNormalArb(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection) {
          vec3 vSigmaX = dFdx(surf_pos);
          vec3 vSigmaY = dFdy(surf_pos);
          vec3 vN = surf_norm;
          vec3 R1 = cross(vSigmaY, vN);
          vec3 R2 = cross(vN, vSigmaX);
          float fDet = dot(vSigmaX, R1) * faceDirection;
          vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
          return normalize(abs(fDet) * surf_norm - vGrad);
        }
      #endif
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      vec3 wN = abs(vSurfaceN);
      vec3 wV = normalize(cameraPosition - vSurfaceP);
      vec2 wProj;
      vec2 wView2;
      float wVAxis;
      if (wN.y > wN.x && wN.y > wN.z) {
        wProj = vSurfaceP.xz;
        wView2 = wV.xz;
        wVAxis = abs(wV.y);
      } else if (wN.x > wN.z) {
        wProj = vSurfaceP.zy;
        wView2 = wV.zy;
        wVAxis = abs(wV.x);
      } else {
        wProj = vSurfaceP.xy;
        wView2 = wV.xy;
        wVAxis = abs(wV.z);
      }
      gBaseUV = wProj / max(uWorldScale, 0.001);
      gPomUV = gBaseUV;
      ${usePom ? `#ifdef USE_BUMPMAP
        float distFade = clamp(1.0 - (length(cameraPosition - vSurfaceP) - 160.0) / 180.0, 0.0, 1.0);
        float pomDepth = clamp(bumpScale * 0.16, 0.0, 0.024) * uPomEnabled * distFade;
        if (pomDepth > 0.0005) {
          vec2 maxOffset = -(wView2 / max(wVAxis, 0.28)) * pomDepth;
          float layerStep = 1.0 / ${G.touch ? '6.0' : '12.0'};
          vec2 deltaUV = maxOffset * layerStep;
          float layerD = 0.0;
          vec2 curUV = gBaseUV;
          float curH = 1.0 - texture2D(bumpMap, curUV).x;
          float prevD = 0.0;
          float prevH = curH;
          for (int i = 0; i < ${G.touch ? '6' : '12'}; i++) {
            if (curH <= layerD) break;
            prevD = layerD;
            prevH = curH;
            curUV += deltaUV;
            layerD += layerStep;
            curH = 1.0 - texture2D(bumpMap, curUV).x;
          }
          if (layerD > 0.0) {
            float afterD = curH - layerD;
            float beforeD = prevH - prevD;
            float w = afterD / min(afterD - beforeD, -0.0001);
            gPomUV = curUV - deltaUV * clamp(w, 0.0, 1.0);
          } else {
            gPomUV = curUV;
          }
        }
      #endif` : ''}
      #ifdef USE_MAP
        diffuseColor *= ${isOrganic ? 'sampleOrganicMap(map, gPomUV)' : 'texture2D(map, gPomUV)'};
      #endif${isOrganic ? `
      float macroN = orgNoise(wProj / (max(uWorldScale, 0.001) * 3.5));
      diffuseColor.rgb *= mix(vec3(0.93, 0.95, 0.91), vec3(1.06, 1.04, 0.97), macroN);` : ''}
      ${usePom ? `#ifdef USE_BUMPMAP
        if (uPomEnabled > 0.01 && distFade > 0.01) {
          float pomH = texture2D(bumpMap, gPomUV).x;
          float creviceAO = mix(0.80, 1.0, smoothstep(0.22, 0.72, pomH));
          diffuseColor.rgb *= mix(1.0, creviceAO, distFade * uPomEnabled);
        }
      #endif` : ''}
    `);
  };
  const uvTag = (isOrganic ? 'world-uv-organic' : 'world-uv') + (usePom ? '-pom' : '');
  mat.customProgramCacheKey = chainCacheKey(prevKey, uvTag);
  return mat;
};
let floorStyle = '3d'; // '3d' (Architectural 3D Relief) | 'photo' (Photographic Slabs)
try {
  const p = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
  const urlPref = p ? p.get('floor') : null;
  if (urlPref === '3d' || urlPref === 'photo') {
    floorStyle = urlPref;
  } else {
    const saved = localStorage.getItem('hp_floor_style');
    if (saved === '3d' || saved === 'photo') floorStyle = saved;
  }
} catch (_) {}
G.getFloorStyle = () => floorStyle;
G.setFloorStyle = function (val) {
  if (val !== '3d' && val !== 'photo') val = '3d';
  floorStyle = val;
  try { localStorage.setItem('hp_floor_style', val); } catch (_) {}
  for (const k of Array.from(materials.keys())) {
    if (k.startsWith('floor:')) materials.delete(k);
  }
  photoCount = 0;
  if (HP.world3d && HP.world3d.updateFloors) HP.world3d.updateFloors();
  const sel = document.getElementById('floor-style');
  if (sel && sel.value !== floorStyle) sel.value = floorStyle;
  const uiSel = document.getElementById('ui-floor-style');
  if (uiSel && uiSel.value !== floorStyle) uiSel.value = floorStyle;
};

const _photoBumpCache = new Map();
function makePhotoBump(image, kind, cacheKey) {
  if (typeof document === 'undefined') return null;
  const key = cacheKey || (image.src || (image._origImage && image._origImage.src) || kind);
  if (_photoBumpCache.has(key)) return _photoBumpCache.get(key);
  const size = Math.min(image.width || 256, 256);
  const c = canvas(size);
  if (!c) return null;
  const ctx = c.getContext('2d');
  ctx.drawImage(image, 0, 0, size, size);
  let imgData;
  try {
    imgData = ctx.getImageData(0, 0, size, size);
  } catch (_) {
    return null;
  }
  const d = imgData.data;
  const len = d.length;
  for (let i = 0; i < len; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    let h;
    if (kind === 'marble') {
      h = 180 + (lum - 128) * 0.12;
    } else if (kind === 'fabric') {
      h = 128 + (lum - 128) * 0.35;
    } else {
      if (lum < 95) {
        h = lum * 0.55;
      } else {
        h = Math.min(255, 95 + (lum - 95) * 1.25);
      }
    }
    d[i] = d[i + 1] = d[i + 2] = Math.max(0, Math.min(255, h));
  }
  ctx.putImageData(imgData, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = G.current ? G.current.anisotropy : 1;
  _photoBumpCache.set(key, tex);
  return tex;
}

G.setMapAndBump = function (m, t, bTex, bScale, roughness) {
  for (const x of [m, liteOf.get(m)]) {
    if (!x) continue;
    const prevMap = x.map;
    const prevBump = x.bumpMap;
    x.map = t;
    x.color.set(0xffffff);
    if (bTex && floorStyle === '3d') {
      x.bumpMap = bTex;
      x.bumpScale = bScale || 0.16;
    } else {
      x.bumpMap = null;
    }
    if (typeof roughness === 'number' && x.isMeshStandardMaterial) {
      x.roughness = roughness;
    }
    // In Three.js, swapping an existing Texture for another CanvasTexture only updates the texture uniform.
    // Setting needsUpdate = true forces WebGL to recompile the shader pipeline on that frame, causing severe frame drops.
    // Only recompile if map or bumpMap presence actually changed between null and non-null.
    if ((!prevMap && t) || (prevBump === null) !== (x.bumpMap === null)) {
      x.needsUpdate = true;
    }
  }
};

G.floorMaterial = function (id, opts) {
  const def = HP.FLOOR_MATS.find(m => m.id === id);
  const family = def ? def.fam || def.grp || id : id;
  const kind = /wood|walnut|parquet|deck|bamboo|laminate|herring|whitewash/.test(family) ? 'wood' :
    /grass/.test(family) ? 'grass' :
    /carpet|tatami|gym|foam/.test(family) ? 'fabric' :
    /marble|onyx/.test(family) ? 'marble' :
    /concrete/.test(family) ? 'concrete' :
    /brick|terracotta/.test(family) ? 'brick' :
    /stone|flagstone|slate|travertine|granite|pebble/.test(family) ? 'stone' :
    /gravel/.test(family) ? 'gravel' :
    /dirt|mulch|earth|sand|soil/.test(family) ? 'dirt' : 'tile';
  const key = 'floor:' + floorStyle + ':' + id;
  if (materials.has(key)) return materials.get(key);
  const m = G.material(kind, (def && def.col) || '#c9a877').clone();
  m.side = THREE.FrontSide;
  if (shouldKeepPBR(kind)) m.userData.keepPBR = true;
  m.userData.shared3d = true;
  if (floorStyle === 'photo') {
    m.bumpMap = null;
  }

  const floorScales = HP.FLOOR_SCALES || {
    marble: 168, flagstone: 160, grass: 150, grassE: 150, gravel: 140, dirt: 140, sand: 140,
    wood: 112, walnut: 112, concrete: 112, granite: 112, deck: 112, tatami: 112,
    laminate: 112, whitewash: 112, herring: 112, onyx: 112, carpet: 112, brick: 112,
    slate: 112, checker: 96, checker2: 48, checker3: 448, checker4: 168,
    tile: 84, parquet: 84, pebble: 84, travertine: 84, vinyl: 84, lino: 84, mulch: 84,
    terrazzo: 84, terracotta: 56, hextile: 112, cork: 56, gym: 56, foam: 56, bamboo: 56, mosaic: 42,
  };
  const scale = floorScales[id] || floorScales[family] || (/wood|fabric/.test(kind) ? HP.CELL * 2 : HP.CELL);
  const isOrganic = /^(grass|dirt|sand|gravel|mulch|pebble)$/.test(kind) || /^(grass|dirt|sand|gravel|mulch|pebble)/.test(family);
  G.worldUV(m, scale, { organic: isOrganic });
  materials.set(key, m);

  // Calibrated PBR roughness for authentic real-life surface finishes
  const pbrRoughness = /marble|onyx/.test(family) ? 0.16 :
    /tile|mosaic|checker/.test(family) ? 0.28 :
    /wood|walnut|parquet|deck|bamboo|laminate|herring|whitewash/.test(family) ? 0.45 :
    /stone|flagstone|slate|travertine|granite|terracotta|concrete/.test(family) ? 0.72 :
    /gravel|dirt|mulch|sand/.test(family) ? 0.88 :
    /carpet|tatami|gym|foam/.test(family) ? 0.96 : 0.75;
  m.roughness = pbrRoughness;

  // Use local photos, downsample before GPU upload; base color remains until loaded.
  if (typeof Image !== 'undefined' && photoCount < 512) {
    const applyLoaded = (img, imgKey) => {
      let t = textures.get(key);
      if (!t || t._origImage !== img) {
        const c = canvas(G.current.texture);
        if (!c) return;
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        t = new THREE.CanvasTexture(c);
        t._origImage = img;
        t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding;
        t.anisotropy = G.current.anisotropy;
        textures.set(key, t);
      }

      const bTex = floorStyle === '3d' ? makePhotoBump(img, kind, imgKey || key) : null;
      const bScale = (/gravel|pebble/.test(kind) ? 0.18 :
        /stone|flagstone|slate|travertine|granite/.test(kind) ? 0.12 :
        /tile|terracotta|mosaic|checker/.test(kind) ? 0.08 :
        /wood/.test(kind) ? 0.06 :
        /concrete/.test(kind) ? 0.08 :
        /fabric/.test(kind) ? 0.06 :
        /marble/.test(kind) ? 0.02 : 0.08);
      G.setMapAndBump(m, t, bTex, bScale, pbrRoughness);
    };

    const isActive = !opts || opts.activeLevel !== false;
    const cachedImg = HP._texImg && (HP._texImg[id] || (family && HP._texImg[family]));
    if (isActive && cachedImg && (cachedImg.width || cachedImg.naturalWidth)) {
      applyLoaded(cachedImg, id);
    } else if (isActive) {
      photoCount++;
      const image = new Image();
      image.onload = () => {
        if (HP._texImg) HP._texImg[id] = image;
        applyLoaded(image, id);
        image.onload = image.onerror = null;
      };
      image.onerror = () => {
        if (family && family !== id) {
          const famImg = new Image();
          famImg.onload = () => {
            if (HP._texImg) HP._texImg[family] = famImg;
            applyLoaded(famImg, family);
            famImg.onload = famImg.onerror = null;
          };
          famImg.onerror = () => { famImg.onload = famImg.onerror = null; };
          famImg.src = 'textures/' + family + '.jpg';
        }
        image.onload = image.onerror = null;
      };
      image.src = 'textures/' + (id === 'grassE' ? 'grassE' : id) + '.jpg';
    } else {
      // For unvisited background levels (e.g. upstairs 145-material showroom), load lazily on idle
      const scheduleLazy = (typeof requestIdleCallback !== 'undefined') ? requestIdleCallback : (fn => setTimeout(fn, 1500));
      scheduleLazy(() => {
        if (photoCount >= 512) return;
        photoCount++;
        const image = new Image();
        image.onload = () => {
          if (HP._texImg) HP._texImg[id] = image;
          applyLoaded(image, id);
          image.onload = image.onerror = null;
        };
        image.src = 'textures/' + (id === 'grassE' ? 'grassE' : id) + '.jpg';
      });
    }
  }
  return m;
};

HP.preloadFloorTextures = function (targetLevel) {
  if (typeof Image === 'undefined') return;
  const activeLvlIdx = targetLevel !== undefined ? targetLevel : ((HP.state && HP.state.level) || 0);
  const curLvl = (HP.state && HP.state.levels && HP.state.levels[activeLvlIdx]) || (HP.cur ? HP.cur() : null);
  if (!curLvl || !curLvl.floors) return;
  for (const id of Object.values(curLvl.floors)) {
    if (!id || /^grass([A-DF])?$/.test(id)) continue;
    if (HP._texImg && HP._texImg[id]) continue;
    const im = new Image();
    im.onload = () => {
      if (HP._texImg) HP._texImg[id] = im;
    };
    im.src = 'textures/' + id + '.jpg';
  }
};
G.ceilingMaterial = function (style, color) {
  const s = (style || 'plaster').toLowerCase();
  let kind = 'plaster';
  let defaultCol = '#f3ecdc';
  if (s === 'wood') { kind = 'wood'; defaultCol = '#c49c71'; }
  else if (s === 'concrete') { kind = 'concrete'; defaultCol = '#9ca3af'; }
  else if (s === 'glass') { kind = 'glass'; defaultCol = '#cde5eb'; }
  else if (s === 'metal') { kind = 'metal'; defaultCol = '#94a3b8'; }
  else if (s === 'tin') { kind = 'metal'; defaultCol = '#e2e8f0'; }
  else if (s === 'porch') { kind = 'wood'; defaultCol = '#cbe3eb'; }
  else if (s === 'pergola') { kind = 'wood'; defaultCol = '#8c5835'; }
  else if (s === 'sail') { kind = 'fabric'; defaultCol = '#f8fafc'; }
  else if (s === 'beams' || s === 'coffered') { kind = 'plaster'; defaultCol = '#f8fafc'; }
  else if (s === 'tray') { kind = 'plaster'; defaultCol = '#f4efe4'; }

  const col = color || defaultCol;
  const key = 'ceil:' + s + ':' + col;
  if (materials.has(key)) return materials.get(key);
  const m = G.material(kind, col).clone();
  m.side = THREE.FrontSide;
  m.shadowSide = THREE.DoubleSide;
  m.roughness = 0.95;
  m.metalness = 0.0;
  if (shouldKeepPBR(kind)) m.userData.keepPBR = true;
  m.userData.shared3d = true;
  G.worldUV(m, HP.CELL * 2);
  materials.set(key, m);
  return m;
};
G.contactMaterial = function () {
  if (G._contact) return G._contact;
  const c = canvas(64);
  let map = null;
  if (c) {
    const ctx = c.getContext('2d'), grad = ctx.createRadialGradient(32, 32, 3, 32, 32, 32);
    grad.addColorStop(0, 'rgba(32,25,16,.38)');
    grad.addColorStop(0.55, 'rgba(32,25,16,.18)');
    grad.addColorStop(1, 'rgba(32,25,16,0)');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, 64, 64);
    map = new THREE.CanvasTexture(c);
  }
  G._contact = new THREE.MeshBasicMaterial({ map, color: 0x514333,
    transparent: true, opacity: map ? 0.65 : 0, depthWrite: false, polygonOffset: true,
    polygonOffsetFactor: -1 });
  G._contact.userData.shared3d = true;
  return G._contact;
};
})();
