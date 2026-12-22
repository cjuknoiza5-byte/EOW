// The scene: terrain, golden fields, flowers, stone walls, trees, gate, pavilion, karst peaks and sky.
import * as T from 'three';
import { clamp, lerp, sstep, rng, noise2, noise3, fbm2, merge, mat4, loft, canvasTex } from './util.js';
import { SUN, SUN_GLSL, FOG, FOG_SUN, NOISE, time, makeNoise, patch, sceneMat } from './shade.js';

const SIZE = 256, RES = 512, HALF = SIZE / 2;
export const ARENA = { x: 0, z: 24, r: 14 };
export const pathX = z => z > 24 ? 0 : 6 * Math.sin((z + 46) * .045);
export const obstacles = [];                       // circles {x,z,r} that characters cannot enter
const block = (x, z, r) => obstacles.push({ x, z, r });

function pathMask(x, z) {
  const w = 2.5 + (noise2(x * .35, z * .35) - .5) * 1.5;
  let p = z < 46 ? 1 - sstep(w - .5, w + 1.1, Math.abs(x - pathX(z))) : 0;
  return p;
}
const arenaD = (x, z) => Math.hypot(x - ARENA.x, z - ARENA.z);
function wheatMask(x, z) {
  const lx = x - pathX(z), a = Math.abs(lx);
  if (a < 7.2 || a > 58 || z < -62 || z > (Math.abs(x) > 24 ? 40 : 2)) return 0;
  if (Math.hypot(x + 9, z + 34) < 6.5) return 0;
  const wob = (noise2(x * .2, z * .2) - .5) * 1.6;
  const gx = ((a - 7.2) % 25 + wob), gz = (((z + 80) % 21) + wob);
  return sstep(.2, 1, gx) * sstep(25, 23.6, gx + 1) * sstep(.2, 1, gz) * sstep(20.4, 19.4, gz);
}
function rawHeight(x, z) {
  const r = Math.hypot(x, z * .9);
  let h = (fbm2(x * .022 + 9, z * .022 + 4, 3) - .5) * 5;
  const near = Math.min(Math.abs(x - pathX(z)) / 11, 1), ar = sstep(ARENA.r + 1, ARENA.r + 14, arenaD(x, z));
  h *= lerp(.35, 1, near * near) * ar;
  h += sstep(26, 4, Math.hypot(x, z - 56)) * 1.6;                  // rise under the pavilion
  h += wheatMask(x, z) * .12 - pathMask(x, z) * .16 * ar;
  const hill = sstep(62, 135, r) * 24 * (.45 + 1.1 * noise2(x * .02 + 3, z * .02));
  if (hill > 0) { const s = 1.9, q = hill / s, f = q - Math.floor(q); h += (Math.floor(q) + sstep(.72, 1, f)) * s; }
  return h;
}
const HM = new Float32Array(RES * RES);
export function H(x, z) {
  const u = (x + HALF) / SIZE * RES - .5, v = (z + HALF) / SIZE * RES - .5;
  if (u < 0 || v < 0 || u >= RES - 1 || v >= RES - 1) return rawHeight(x, z);
  const i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * RES + i;
  return (HM[k] * (1 - a) + HM[k + 1] * a) * (1 - b) + (HM[k + RES] * (1 - a) + HM[k + RES + 1] * a) * b;
}

// --- uniforms shared by everything that grows ---
export const flora = {
  uMap: { value: null }, uCut: { value: null }, uCam: { value: new T.Vector2() },
  uPush: { value: Array.from({ length: 6 }, () => new T.Vector4(0, 0, 1, 0)) }
};
const cutData = new Uint8Array(RES * RES);
let cutTex;
// Mow a circle of field; used by sword waves and shockwaves.
export function cut(x, z, r, amount = 1) {
  const s = RES / SIZE, ci = (x + HALF) * s, cj = (z + HALF) * s, R = r * s;
  for (let j = Math.max(0, cj - R | 0); j <= Math.min(RES - 1, cj + R); j++) for (let i = Math.max(0, ci - R | 0); i <= Math.min(RES - 1, ci + R); i++) {
    const d = Math.hypot(i - ci, j - cj) / R; if (d < 1) { const k = j * RES + i, v = 255 * amount * sstep(1, .6, d); if (v > cutData[k]) cutData[k] = v; }
  }
  cutTex.needsUpdate = true;
}
export function resetCuts() { cutData.fill(0); cutTex.needsUpdate = true; }

function buildMaps() {
  const m = new Uint16Array(RES * RES * 4), hf = T.DataUtils.toHalfFloat;
  for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) {
    const x = (i + .5) / RES * SIZE - HALF, z = (j + .5) / RES * SIZE - HALF, k = j * RES + i;
    HM[k] = rawHeight(x, z);
    const bare = 1 - sstep(ARENA.r - 1.5, ARENA.r + .3, arenaD(x, z) + (noise2(x * .8, z * .8) - .5) * 1.6);
    m[k * 4] = hf(HM[k]); m[k * 4 + 1] = hf(pathMask(x, z)); m[k * 4 + 2] = hf(wheatMask(x, z)); m[k * 4 + 3] = hf(bare);
  }
  const t = new T.DataTexture(m, RES, RES, T.RGBAFormat, T.HalfFloatType);
  t.magFilter = t.minFilter = T.LinearFilter; t.needsUpdate = true; flora.uMap.value = t;
  cutTex = new T.DataTexture(cutData, RES, RES, T.RedFormat, T.UnsignedByteType); cutTex.magFilter = cutTex.minFilter = T.LinearFilter; cutTex.needsUpdate = true; flora.uCut.value = cutTex;
}

function buildGround(scene) {
  const n = 230, pos = [], col = [], idx = [], warp = s => Math.sign(s) * (84 * Math.abs(s) + 240 * Math.abs(s) ** 4);
  const c = new T.Color(), g1 = new T.Color('#7d9438'), g2 = new T.Color('#a9ad48'), gold = new T.Color('#dba93a'), dark = new T.Color('#54703a');
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const x = warp(i / n * 2 - 1), z = warp(j / n * 2 - 1), h = H(x, z), r = Math.hypot(x, z * .9);
    pos.push(x, h, z);
    c.lerpColors(g1, g2, noise2(x * .05, z * .05));
    if (r > 60) { const b = noise3(Math.floor(h / 1.9) * 1.7, Math.floor(Math.atan2(z, x) * 14), 3); c.lerp(b > .42 ? gold : dark, sstep(60, 74, r) * .85); }
    col.push(c.r, c.g, c.b);
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + n + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  const mat = patch(new T.MeshStandardMaterial({ vertexColors: true, roughness: .95 }), 'ground', {
    uniforms: flora, vp: 'varying vec3 vWP;', vEnd: 'vWP=position;',
    fp: `varying vec3 vWP; uniform sampler2D uMap,uCut; vec2 gr;
      float h1(vec2 p){return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5);}`,
    color: `vec2 p=vWP.xz; vec4 mk=texture2D(uMap,(p+128.)/256.); if(abs(p.x)>126.||abs(p.y)>126.) mk=vec4(0.);
      vec4 a=texture2D(uN,p*.045),b=texture2D(uN,p*.31),d=texture2D(uN,p*1.1); float ct=texture2D(uCut,(p+128.)/256.).r;
      vec3 gc=diffuseColor.rgb*(.55+.55*b.g+.25*d.a);
      vec3 wc=mix(S(.62,.42,.13),S(.86,.64,.24),b.g)*(.7+.5*d.b);
      vec3 dirt=mix(S(.55,.40,.25),S(.80,.64,.43),clamp(a.g*.7+b.g*.5,0.,1.))*(.72+.5*d.b);
      float peb=smoothstep(.72,.80,d.g)*smoothstep(.45,.6,b.a); dirt=mix(dirt,S(.74,.68,.58)*(.7+.5*d.a),peb*.8);
      dirt*=1.-.35*smoothstep(.55,.8,a.b)*b.r;
      float e=mk.g+(b.g-.5)*.55; float pm=smoothstep(.38,.62,e)*step(.02,mk.g);
      vec3 c=mix(gc,wc,mk.b); c=mix(c,mix(S(.50,.37,.18),S(.78,.62,.30),d.g),ct*.8*(1.-pm)); c=mix(c,dirt,pm);
      // flagstones of the duelling ground
      float rr=length(p-vec2(0.,24.)); float ring=floor(rr/1.55); float cnt=max(1.,floor(6.2832*(ring+.5)*1.55/2.1)); float an=atan(p.y-24.,p.x)/6.2832*cnt+ring*.37;
      vec2 q=vec2(fract(an),fract(rr/1.55)); vec2 id=vec2(floor(an),ring); if(rr<1.55){q=vec2(.5);id=vec2(0.);}
      vec2 eg=min(q,1.-q)*vec2(2.1,1.55); float gt=smoothstep(.02,.09,min(eg.x,eg.y)+(d.b-.5)*.06);
      vec3 st=mix(S(.60,.56,.48),S(.80,.75,.63),h1(id))*(.72+.30*b.g+.22*d.a); st=mix(S(.33,.36,.18),st,gt); st=mix(st,S(.42,.47,.20),smoothstep(.62,.8,a.b+b.g*.25)*.7);
      if(rr>4.4&&rr<4.75||rr>12.1&&rr<12.45) st=mix(st,S(.36,.44,.40),.75*gt);
      float sm=smoothstep(.35,.65,mk.a+(b.g-.5)*.4); c=mix(c,st,sm);
      c*=.80+.34*smoothstep(.35,.65,texture2D(uN,p*.006+uT*.004).r);
      diffuseColor.rgb=c;
      vec2 ep=vec2(.012,0.); float bs=mix(.9,1.5,pm); gr=vec2(d.g-texture2D(uN,p*1.1+ep).g,d.g-texture2D(uN,p*1.1+ep.yx).g)*bs*3.+vec2(b.g-texture2D(uN,p*.31+ep).g,b.g-texture2D(uN,p*.31+ep.yx).g)*4.;`,
    normal: 'normal=normalize(normal+(viewMatrix*vec4(gr.x,0.,gr.y,0.)).xyz);'
  });
  const m = new T.Mesh(g, mat); m.receiveShadow = true; m.frustumCulled = false; scene.add(m);
}

// --- grass, wheat, flowers: one draw call each, wrapped around the camera on the GPU ---
function bladeGeo(kind, r) {
  const pos = [], tint = [], idx = [];
  const quadStrip = (bx, bz, ang, pts, t) => {      // pts: [height, halfWidth, lean]
    const s = pos.length / 3, cx = Math.cos(ang), cz = Math.sin(ang), lx = -cz, lz = cx;
    pts.forEach(([y, w, l]) => { for (const k of w ? [-1, 1] : [0]) { pos.push(bx + cx * w * k + lx * l, y, bz + cz * w * k + lz * l); tint.push(y, t); } });
    let o = s; for (let i = 0; i < pts.length - 1; i++) { if (pts[i + 1][1]) { idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); o += 2; } else idx.push(o, o + 1, o + 2); }
  };
  if (kind === 'grass') for (let i = 0; i < 6; i++) { const h = .6 + r() * .5, l = .12 + r() * .3; quadStrip((r() - .5) * .34, (r() - .5) * .34, r() * 6.28, [[0, .022, 0], [h * .5, .019, l * .3], [h, 0, l]], r()); }
  if (kind === 'wheat' || kind === 'far') for (let i = 0, n = kind === 'far' ? 6 : 5; i < n; i++) {
    const far = kind === 'far', sp = far ? 1.5 : .42, x = (r() - .5) * sp, z = (r() - .5) * sp, a = r() * 6.28, h = .82 + r() * .3, w = far ? .035 : .011, l = .05 + r() * .1, t = r();
    quadStrip(x, z, a, [[0, w, 0], [h * .78, w, l]], t);
    quadStrip(x, z, a, [[h * .74, w * .8, l * .9], [h * .88, w * 3.2, l * 1.5], [h * 1.12, 0, l * 3.4]], t + 2);
    if (!far) quadStrip(x, z, a + 1.6, [[h * .76, w, 0], [h * .9, w * 2.6, .01], [h * 1.1, 0, .03]], t + 2);
  }
  if (kind === 'flower') for (let i = 0; i < 3; i++) {
    const x = (r() - .5) * .4, z = (r() - .5) * .4, h = .45 + r() * .4, a0 = r() * 6; quadStrip(x, z, r() * 6, [[0, .009, 0], [h, .007, 0]], r());
    for (let k = 0; k < 5; k++) { const a = a0 + k * 1.2566, s = pos.length / 3, c = Math.cos(a), d = Math.sin(a), R = .085;
      for (const [u, v, y] of [[0, 0, 0], [.6, -.42, .035], [1, 0, .02], [.6, .42, .035]]) { pos.push(x + (c * u - d * v) * R, h + y, z + (d * u + c * v) * R); tint.push(h + y * 6, 4 + u); }
      idx.push(s, s + 1, s + 2, s, s + 2, s + 3); }
  }
  const g = new T.InstancedBufferGeometry(), n = pos.length / 3;
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('tint', new T.Float32BufferAttribute(tint, 2));
  g.setAttribute('normal', new T.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setIndex(idx);
  return g;
}
const layers = [];
function growLayer(scene, kind, L, count, size, seed) {
  const r = rng(seed), g = bladeGeo(kind, r), off = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) off.set([r() * L, r() * L, r(), size * (.75 + r() * .5)], i * 4);
  g.setAttribute('aOff', new T.InstancedBufferAttribute(off, 4)); g.instanceCount = count;
  const grass = kind === 'grass', wheat = kind === 'wheat' || kind === 'far', flower = kind === 'flower';
  const mat = patch(new T.MeshLambertMaterial({ side: T.DoubleSide }), 'flora' + kind + L, {
    uniforms: { ...flora, uL: { value: L } }, flatNormal: true,
    vp: `attribute vec4 aOff; attribute vec2 tint; uniform float uL; uniform vec2 uCam; uniform sampler2D uMap,uCut; uniform vec4 uPush[6]; varying vec3 vCol; varying vec3 vVW; varying float vH;
      vec3 S(float r,float g,float b){return pow(vec3(r,g,b),vec3(2.2));}
      vec2 wp; float keep; vec4 mk;`,
    vNormal: `wp=uCam+mod(aOff.xy-uCam+.5*uL,uL)-.5*uL; mk=texture2D(uMap,(wp+128.)/256.);
      { float d=length(wp-uCam)/(.5*uL); keep=1.-smoothstep(.72,1.,d);
        float n=texture2D(uN,wp*.045).g, n2=texture2D(uN,wp*.013).r;
        ${grass ? `keep*=smoothstep(.55,.15,mk.g)*smoothstep(.5,.2,mk.a)*(1.-.92*smoothstep(.2,.6,mk.b))*(.5+.8*n);` : ''}
        ${wheat ? `keep*=smoothstep(.35,.8,mk.b); ${kind === 'far' ? 'keep*=smoothstep(.20,.34,d);' : ''}` : ''}
        ${flower ? `float edge=smoothstep(.01,.10,mk.g)*smoothstep(.5,.25,mk.g); float hd=smoothstep(.02,.25,mk.b)*smoothstep(.8,.4,mk.b); keep*=step(aOff.z,max(max(edge*.75,hd*.6),smoothstep(.55,.72,n)*.8))*smoothstep(.5,.2,mk.g)*smoothstep(.4,.1,mk.a)*(1.-smoothstep(.5,.9,mk.b));` : ''}
        keep*=1.-.84*texture2D(uCut,(wp+128.)/256.).r;
        objectNormal=normalize(vec3((n-.5)*.5,1.,(n2-.5)*.5)); }`,
    vBegin: `{ float an=aOff.z*6.2832; float c=cos(an),s=sin(an); transformed.xz=mat2(c,s,-s,c)*transformed.xz; float hh=tint.x; 
        transformed*=aOff.w*vec3(max(keep,.0),keep,max(keep,.0));
        float y2=hh*hh; vec2 wd=vec2(.8,.6);
        float gust=texture2D(uN,wp*.016-wd*uT*.055).g; float fl=sin(uT*(2.2+aOff.z*2.)+aOff.z*40.)*.05;
        vec2 bend=wd*((gust-.38)*${wheat ? '.62' : '.5'}+fl)*y2*keep;
        float crush=0.;
        for(int i=0;i<6;i++){ vec2 v=wp-uPush[i].xy; float l=length(v)+.001; float f=uPush[i].w*(1.-smoothstep(uPush[i].z*.25,uPush[i].z,l)); bend+=v/l*f*.75*hh*keep; crush=max(crush,f); }
        transformed.xz+=bend; transformed.y*=1.-.5*crush; transformed.y-=dot(bend,bend)*.35;
        transformed+=vec3(wp.x,mk.r-.02,wp.y); 
        float cd=length(cameraPosition-transformed); transformed.y-=(1.-smoothstep(.8,2.2,cd))*1.2;
        float v=texture2D(uN,wp*.02).b, cl=.80+.34*smoothstep(.35,.65,texture2D(uN,wp*.006+uT*.004).r);
        vH=clamp(hh,0.,1.1);
        ${grass ? `vec3 lo=mix(S(.34,.46,.13),S(.47,.53,.17),v), hi=mix(S(.62,.76,.22),S(.93,.88,.38),clamp(v*.9+tint.y*.35-.1,0.,1.)); vCol=mix(lo,hi,vH*vH)*(.85+.3*tint.y);` : ''}
        ${wheat ? `float ear=step(1.5,tint.y); vec3 st=mix(S(.50,.42,.13),S(.88,.70,.27),vH); vec3 er=mix(S(.93,.68,.20),S(1.,.86,.42),fract(tint.y)); vCol=mix(st,er,ear)*(.55+.55*vH)*(.84+.42*gust);` : ''}
        ${flower ? `float pt=step(3.5,tint.y); float k=fract(aOff.z*37.7+floor(v*5.)*.31); vec3 pc=k<.42?S(.93,.17,.13):k<.62?S(1.,.95,.88):k<.80?S(.70,.45,.92):S(1.,.62,.72); pc=mix(S(1.,.80,.22),pc,smoothstep(4.15,4.5,tint.y)); vCol=mix(S(.40,.55,.17),pc,pt);` : ''}
        vCol*=cl; }`,
    vEnd: 'vVW=transformed-cameraPosition;',
    fp: 'varying vec3 vCol; varying vec3 vVW; varying float vH;',
    color: 'diffuseColor.rgb=vCol*mix(.68,1.,smoothstep(0.,.5,vH));',
    emissive: `totalEmissiveRadiance+=vCol*vH*(.10+1.0*pow(max(dot(normalize(vVW),${SUN_GLSL}),0.),3.));`
  });
  const m = new T.Mesh(g, mat); m.frustumCulled = false; m.receiveShadow = true; scene.add(m);
  layers.push({ g, count, L }); return m;
}
export function setFloraDensity(k) { for (const l of layers) l.g.instanceCount = Math.floor(l.count * k); }

// --- rocks and dry-stone walls ---
export function rockGeo(seed, { cuts = 11, sx = 1, sy = 1, sz = 1, boxy = 0, detail = 3, rough = .07 } = {}) {
  const r = rng(seed), g = new T.IcosahedronGeometry(1, detail), p = g.attributes.position, v = new T.Vector3();
  const planes = Array.from({ length: cuts }, () => [new T.Vector3(r() - .5, (r() - .5) * .9, r() - .5).normalize(), .62 + r() * .26]);
  if (boxy) for (const a of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) planes.push([new T.Vector3(...a).add(new T.Vector3(r() - .5, r() - .5, r() - .5).multiplyScalar(.22)).normalize(), boxy]);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (const [n, d] of planes) { const k = v.dot(n) - d; if (k > 0) v.addScaledVector(n, -k); }
    v.multiplyScalar(1 + (noise3(v.x * 3 + seed, v.y * 3, v.z * 3) - .5) * rough * 2);
    p.setXYZ(i, v.x * sx, v.y * sy, v.z * sz);
  }
  g.computeVertexNormals(); g.deleteAttribute('uv');
  g.setAttribute('uv', new T.BufferAttribute(new Float32Array(p.count * 2), 2));
  return g;
}
function instanced(scene, geo, mat, list, { cast = true } = {}) {
  if (!geo.attributes.color) geo.setAttribute('color', new T.BufferAttribute(new Float32Array(geo.attributes.position.count * 3).fill(1), 3));
  const m = new T.InstancedMesh(geo, mat, list.length), c = new T.Color();
  list.forEach((o, i) => { m.setMatrixAt(i, o.m); m.setColorAt(i, c.set(o.c || '#ffffff')); });
  m.castShadow = cast; m.receiveShadow = true; m.computeBoundingSphere(); scene.add(m); return m;
}
function buildRocks(scene, mats) {
  const r = rng(5), wall = [[], [], []], tones = ['#c9bda2', '#b8ae98', '#d6cbb0', '#a89f8c', '#c4b48f'];
  const line = (z0, z1, side) => {
    for (let c = 0; c < 4; c++) for (let z = z0 + (c % 2) * .3; z < z1;) {
      const l = .5 + r() * .5, end = Math.min(z - z0, z1 - z); if (end < c * .5) { z += l; continue; }
      const x = pathX(z) + side * (5.5 + (r() - .5) * .16) , top = c === 3;
      if (!(top && r() < .12)) wall[r() * 3 | 0].push({ m: mat4(x, H(x, z) + .1 + c * .27, z + l / 2, (r() - .5) * .18, Math.PI / 2 + (r() - .5) * .25, (r() - .5) * .14, l * .66, .2 + r() * .04, (.36 - c * .035) * (1 + r() * .2)), c: tones[r() * 5 | 0] });
      z += l * .98;
    }
    for (let z = z0; z < z1; z += .8) block(pathX(z) + side * 5.5, z, .55);
  };
  line(-43, -12, 1); line(-26, -12, -1); line(-2, 7, 1); line(-2, 6, -1);
  wall.forEach((l, i) => instanced(scene, rockGeo(40 + i, { boxy: .74, cuts: 5, detail: 2 }), mats.stone, l));
  const boul = [[], [], []];
  const put = (x, z, s, sy = .7) => { boul[r() * 3 | 0].push({ m: mat4(x, H(x, z) + s * sy * .3, z, (r() - .5) * .3, r() * 6, (r() - .5) * .3, s, s * sy, s * (.75 + r() * .4)), c: tones[r() * 5 | 0] }); if (s > .6) block(x, z, s * .85); };
  [[4.6, -45, 1.3, .45], [3.9, -43.2, .7, .5], [-4.4, -20, 1.1, .6], [-5.4, -19, .6], [9.4, 5, 1.6, .8], [10.8, 6.4, .9], [-10, 8.6, 1.3], [-12, 10, 2.1, .9], [15.5, 30, 2.2, 1], [17, 27.6, 1.2], [-15.6, 33, 1.8, 1], [-14.4, 35.4, .9], [12.5, 38, 1.5], [-9, 41, 1.2], [20, 14, 2.6, 1.1], [-21, 20, 2.8, 1.2]].forEach(a => put(...a));
  for (let i = 0; i < 70; i++) { const z = -56 + r() * 66, s = r() < .5 ? -1 : 1; put(pathX(z) + s * (2.7 + r() * 1.6), z, .1 + r() * .25, .6); }
  for (let i = 0; i < 26; i++) { const a = r() * 6.28, d = 46 + r() * 24; if (Math.abs(Math.cos(a) * d) > 15) put(Math.cos(a) * d, Math.sin(a) * d, 1.4 + r() * 2.8, .8); }
  boul.forEach((l, i) => instanced(scene, rockGeo(60 + i), mats.stone, l));
}

// --- trees ---
const leafMats = {};
function leafMat(key, attr = '') {
  return leafMats[key] ||= (() => {
    const body = {
      vp: `attribute vec4 lOff; attribute vec3 lNor; attribute vec3 lCol; varying vec3 vCol,vVW;
        mat3 rot(float a,float b){float c=cos(a),s=sin(a),d=cos(b),e=sin(b);return mat3(c,0.,-s,0.,1.,0.,s,0.,c)*mat3(1.,0.,0.,0.,d,e,0.,-e,d);}`,
      vNormal: 'objectNormal=lNor;',
      vBegin: `{ float k=fract(lOff.x*7.3+lOff.y*3.1+lOff.z*5.7); transformed=rot(k*6.28,(k*13.-floor(k*13.))*2.4-1.2)*transformed*lOff.w;
        float g=texture2D(uN,lOff.xz*.03+modelMatrix[3].xz*.02-uT*.05).g-.4; float f=sin(uT*(2.5+k*2.)+k*50.)*.04;
        transformed+=lOff.xyz+vec3(.8,-.15,.6)*(g*.28+f); vCol=lCol; }`,
      vEnd: 'vVW=(modelMatrix*vec4(transformed,1.)).xyz-cameraPosition;'
    };
    const m = patch(new T.MeshLambertMaterial({ side: T.DoubleSide }), 'leaf', { ...body, flatNormal: true, fp: 'varying vec3 vCol,vVW;', color: 'diffuseColor.rgb=vCol;', emissive: `totalEmissiveRadiance+=vCol*(.06+.75*pow(max(dot(normalize(vVW),${SUN_GLSL}),0.),2.));` });
    const d = patch(new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, side: T.DoubleSide }), 'leafd', { ...body, vNormal: '', vp: body.vp });
    return { m, d };
  })();
}
function sprayGeo(kind) {
  const pos = [], idx = [], leaf = (x, y, a, l, w, z = 0) => { const s = pos.length / 3, c = Math.cos(a), d = Math.sin(a); for (const [u, v, q] of [[0, 0, 0], [.45, -w, .12], [1, 0, 0], [.45, w, .12]]) pos.push(x + (c * u - d * v) * l, y + (d * u + c * v) * l, z + q * l); idx.push(s, s + 1, s + 2, s, s + 2, s + 3); };
  if (kind === 'bamboo') for (let i = 0; i < 5; i++) leaf(0, 0, -2.4 + i * .5, 1.1, .09, i * .1);
  else for (let i = 0; i < 5; i++) leaf((i % 2) * .15, 0, i * 1.26 + .3, .62, .34, (i % 3) * .12 - .1);
  const g = new T.InstancedBufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(new Float32Array(pos.length).fill(.57), 3)); g.setIndex(idx); return g;
}
// blobs: [x,y,z,r]; leaves sit on the shells of the blobs with outward normals so foliage shades as soft volumes
let leafy = 1;                                      // phones get fewer, larger leaves
function foliage(blobs, count, size, cols, seed, kind) {
  count *= leafy; size *= leafy ** -.45;
  const r = rng(seed), g = sprayGeo(kind), off = [], nor = [], col = [], C = cols.map(c => new T.Color(c)), t = new T.Color(), n = new T.Vector3();
  const vol = blobs.map(b => b[3] ** 2), sum = vol.reduce((a, b) => a + b, 0);
  let cx = 0, cy = 0, cz = 0; blobs.forEach(b => { cx += b[0] / blobs.length; cy += b[1] / blobs.length; cz += b[2] / blobs.length; });
  blobs.forEach((b, bi) => { const tone = r(); for (let i = 0, k = Math.ceil(count * vol[bi] / sum); i < k; i++) {
    n.set(r() - .5, r() - .5, r() - .5).normalize(); if (n.y < -.3) n.y *= -.6; const d = b[3] * (.62 + .42 * Math.sqrt(r()));
    const x = b[0] + n.x * d, y = b[1] + n.y * d * .72, z = b[2] + n.z * d; off.push(x, y, z, size * (.7 + r() * .6));
    n.set(n.x + (x - cx) * .12, n.y + .35 + (y - cy) * .1, n.z + (z - cz) * .12).normalize(); nor.push(n.x, n.y, n.z);
    const q = clamp(.25 + tone * .4 + n.y * .3 + (r() - .5) * .5) * (C.length - 1), j = Math.min(q | 0, C.length - 2); t.lerpColors(C[j], C[j + 1], q - j).multiplyScalar(.72 + .3 * clamp((y - b[1]) / b[3] + .6)); col.push(t.r, t.g, t.b);
  } });
  const I = (a, k) => new T.InstancedBufferAttribute(new Float32Array(a), k);
  g.setAttribute('lOff', I(off, 4)); g.setAttribute('lNor', I(nor, 3)); g.setAttribute('lCol', I(col, 3)); g.instanceCount = off.length / 4;
  const box = new T.Box3(); for (const b of blobs) box.expandByPoint(n.set(b[0] - b[3] - 1, b[1] - b[3] - 1, b[2] - b[3] - 1)).expandByPoint(n.set(b[0] + b[3] + 1, b[1] + b[3] + 1, b[2] + b[3] + 1));
  g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new T.Sphere());
  return g;
}
function limb(a, b, r0, r1, bow, seg = 7, sides = 9) {
  const c = new T.QuadraticBezierCurve3(a, a.clone().lerp(b, .5).add(bow), b), pos = [], idx = [], up = new T.Vector3(.3, 0, 1).normalize(), t = new T.Vector3(), u = new T.Vector3(), w = new T.Vector3(), p = new T.Vector3(), uv = [];
  for (let i = 0; i <= seg; i++) { const k = i / seg; c.getPoint(k, p); c.getTangent(k, t); u.crossVectors(t, up).normalize(); w.crossVectors(u, t); const R = lerp(r0, r1, k);
    for (let j = 0; j <= sides; j++) { const q = j / sides * 6.2832, R2 = R * (1 + .16 * Math.sin(q * 3 + k * 3) + .08 * Math.sin(q * 5 - k * 5)); pos.push(p.x + (u.x * Math.cos(q) + w.x * Math.sin(q)) * R2, p.y + (u.y * Math.cos(q) + w.y * Math.sin(q)) * R2, p.z + (u.z * Math.cos(q) + w.z * Math.sin(q)) * R2); uv.push(j, k); } }
  for (let i = 0; i < seg; i++) for (let j = 0; j < sides; j++) { const q = i * (sides + 1) + j, s = q + sides + 1; idx.push(q, q + 1, s, q + 1, s + 1, s); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function treeVariant({ seed, trunk = 3, girth = .42, spread = 3.4, crown = 1.9, leaves = 2200, size = .5, cols, bark = '#6d4f3c' }) {
  const r = rng(seed), V = (x, y, z) => new T.Vector3(x, y, z), parts = [], blobs = [];
  const top = V((r() - .5) * .9, trunk, (r() - .5) * .9);
  parts.push({ g: limb(V(0, -.4, 0), top, girth * 1.25, girth * .72, V((r() - .5) * .7, 0, (r() - .5) * .7), 9, 12), c: bark });
  for (let i = 0; i < 5; i++) { const a = i * 1.2566 + r() * .6; parts.push({ g: limb(V(0, .45, 0), V(Math.cos(a) * girth * 3, -.25, Math.sin(a) * girth * 3), girth * .6, .05, V(Math.cos(a) * .2, .12, Math.sin(a) * .2), 5, 6), c: bark }); }
  const n = 5; for (let i = 0; i < n; i++) {
    const a = i / n * 6.28 + r() * .7, d = spread * (.5 + r() * .5), e = V(top.x + Math.cos(a) * d, trunk + 1.1 + r() * 1.9, top.z + Math.sin(a) * d);
    parts.push({ g: limb(top.clone().add(V(0, -.25, 0)), e, girth * .52, girth * .16, V(Math.cos(a) * .3, -.35 + r() * .3, Math.sin(a) * .3)), c: bark });
    blobs.push([e.x, e.y + .5, e.z, crown * (.75 + r() * .45)]);
    for (let k = 0; k < 2; k++) { const b = a + (r() - .5) * 2, f = V(e.x + Math.cos(b) * 1.4, e.y + .5 + r() * 1.4, e.z + Math.sin(b) * 1.4); parts.push({ g: limb(e, f, girth * .17, .03, V(0, -.15, 0), 4, 5), c: bark }); blobs.push([f.x, f.y + .2, f.z, crown * (.5 + r() * .35)]); }
  }
  blobs.push([top.x, trunk + 3.2, top.z, crown]);
  return { wood: merge(parts), leaf: foliage(blobs, leaves, size, cols, seed + 1), girth };
}
function plant(scene, v, mats, x, z, s, ry) {
  const L = leafMat('leaf'), y = H(x, z) - .1;
  for (const [g, m] of [[v.wood, mats.wood], [v.leaf, L.m]]) { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.rotation.y = ry; o.scale.setScalar(s); o.castShadow = o.receiveShadow = true; if (g === v.leaf) o.customDepthMaterial = L.d; scene.add(o); }
  block(x, z, v.girth * s * 1.5);
}
function buildTrees(scene, mats) {
  const maple = ['#7e1a12', '#c93a1c', '#ee6a26', '#ffa544'], pink = ['#c96a8c', '#f0a0b8', '#ffd0da', '#fff0ee'], green = ['#38551c', '#64832b', '#9bae42', '#cfd06a'], gold = ['#a8701a', '#dc9c24', '#ffc940', '#ffe384'];
  const big = treeVariant({ seed: 21, trunk: 3.9, girth: .62, spread: 4.6, crown: 2.3, leaves: 4200, size: .56, cols: maple });
  const m2 = treeVariant({ seed: 33, cols: maple, leaves: 1700 }), p1 = treeVariant({ seed: 41, cols: pink, trunk: 2.3, girth: .32, spread: 3.2, crown: 1.7, leaves: 2300, size: .42, bark: '#4d3a36' }), p2 = treeVariant({ seed: 47, cols: pink, trunk: 2, girth: .3, spread: 3.6, crown: 1.6, leaves: 2000, size: .42, bark: '#4d3a36' });
  const g1 = treeVariant({ seed: 52, cols: green, leaves: 1900, size: .55 }), y1 = treeVariant({ seed: 58, cols: gold, trunk: 4, leaves: 2000 });
  plant(scene, big, mats, -8.6, -34.5, 1, .4);
  plant(scene, p1, mats, 11.5, 9.5, 1.15, 1); plant(scene, p2, mats, -16.5, 14, 1.25, 2); plant(scene, p1, mats, -14, 40, 1.2, 4); plant(scene, p2, mats, 14.5, 42, 1.3, 5); plant(scene, p2, mats, 19, 21, 1.1, .5);
  plant(scene, y1, mats, 13, -24, 1.05, 0); plant(scene, g1, mats, 24, -36, 1.2, 2); plant(scene, g1, mats, -26, -12, 1.2, 3); plant(scene, m2, mats, 30, 2, 1.3, 1); plant(scene, m2, mats, -31, 26, 1.4, 5); plant(scene, y1, mats, -19, 52, 1.2, 1); plant(scene, g1, mats, 20, 54, 1.3, 4); plant(scene, g1, mats, -14, -54, 1.2, 1);
  // distant woods, baked into one draw call
  const r = rng(77), blobs = [], trunks = [];
  for (let i = 0; i < 120; i++) { const a = r() * 6.28, d = 62 + r() * 55, x = Math.cos(a) * d, z = Math.sin(a) * d * 1.05, y = H(x, z), s = 2 + r() * 1.8; blobs.push([x, y + s * 1.5, z, s], [x + s * .6, y + s * 1.1, z + (r() - .5) * s, s * .7]); trunks.push({ g: new T.CylinderGeometry(.15, .3, s * 1.6, 5), m: mat4(x, y + s * .6, z), c: '#5d4636' }); }
  scene.add(new T.Mesh(merge(trunks), mats.wood));
  const k = 60; for (let i = 0; i < 4; i++) { const part = blobs.filter((_, j) => j % 8 < 4 ? (j >> 2) % 4 === i : (j >> 2) % 4 === i); const m = new T.Mesh(foliage(part, 2300, 1.35, i === 1 ? gold : i === 2 ? maple : green, 80 + i), leafMat('leaf').m); m.frustumCulled = false; scene.add(m); }
  // bamboo grove on the right
  const culms = [], tufts = []; const br = rng(91);
  for (let i = 0; i < 150; i++) {
    const side = br() < .62 ? 1 : -1, z = side > 0 ? 6 + br() * 50 : -50 + br() * 40, x = side * (side > 0 ? 26 + br() * 13 : 30 + br() * 12), h = 8 + br() * 5, y = H(x, z) - .2, lx = (br() - .5) * 2.4, lz = (br() - .5) * 2.4;
    if (wheatMask(x, z) > .3) continue;
    culms.push({ g: limb(new T.Vector3(x, y, z), new T.Vector3(x + lx, y + h, z + lz), .085, .03, new T.Vector3(-lx * .25, 0, -lz * .25), 6, 6), c: br() < .3 ? '#a9b04e' : '#6f8f3a' });
    for (let k = 0; k < 5; k++) { const q = .45 + k * .13; tufts.push([x + lx * q * q, y + h * q, z + lz * q * q, .75 + br() * .5]); }
    if (i % 3 === 0) block(x, z, .3);
  }
  const cm = new T.Mesh(merge(culms), mats.smooth); cm.castShadow = cm.receiveShadow = true; scene.add(cm);
  const bm = new T.Mesh(foliage(tufts, 9000, .8, ['#48681f', '#7c9a34', '#b9c55a', '#e0dc84'], 95, 'bamboo'), leafMat('leaf').m); bm.castShadow = true; bm.customDepthMaterial = leafMat('leaf').d; bm.receiveShadow = true; bm.frustumCulled = false; scene.add(bm);
}

// --- architecture ---
const RED = '#a8321f', REDD = '#7e2217', TILE = '#2f5f5c', GOLD = '#d9a441', STONE = '#cfc6b2', WOOD = '#6b4630', JADE = '#3d7a66';
const box = (w, h, d) => new T.BoxGeometry(w, h, d);
// Swept hip roof with lifted corners and rounded tile ribs
function roof(w, d, hgt, ridge, lift = .5, col = TILE) {
  const out = [];
  const side = (halfEave, halfRidge, depth, ry, topIn) => {
    const nu = Math.max(24, Math.round(halfEave * 2 / .055)), nv = 9, pos = [], idx = [], uv = [], colr = [], C = new T.Color();
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu * 2 - 1, v = j / nv, hw = lerp(halfEave, halfRidge, v), x = u * hw, z = lerp(depth, topIn, v);
      const rib = Math.max(0, Math.cos(x * 6.2832 / .30)), y = hgt * (v ** 1.45) + lift * (1 - v) ** 2 * Math.abs(u) ** 5 + rib * .055;
      pos.push(x * (1 + (1 - v) ** 3 * Math.abs(u) ** 6 * .05), y, z * (1 + (1 - v) ** 3 * Math.abs(u) ** 6 * .08)); uv.push(u, v); C.set(col).multiplyScalar(.55 + .75 * rib); if (j === 0) C.set(GOLD).multiplyScalar(.8); colr.push(C.r, C.g, C.b);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + nu + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new T.Float32BufferAttribute(colr, 3)); g.setIndex(idx); g.computeVertexNormals();
    out.push({ g, m: mat4(0, 0, 0, 0, ry) });
  };
  side(w / 2, ridge / 2, d / 2, 0, 0); side(w / 2, ridge / 2, d / 2, Math.PI, 0); side(d / 2, .001, w / 2, Math.PI / 2, ridge / 2); side(d / 2, .001, w / 2, -Math.PI / 2, ridge / 2);
  // underside, ridge beam and corner ridges
  out.push({ g: box(w * .93, .12, d * .93), m: mat4(0, -.02, 0), c: REDD });
  if (ridge > .1) { out.push({ g: box(ridge + .3, .26, .2), m: mat4(0, hgt + .1, 0), c: '#24494a' }); for (const s of [-1, 1]) out.push({ g: loft([[.55, .03, .03, 0, .16], [.3, .09, .07, 0, .02], [0, .14, .1, 0, 0]], 8), m: mat4(s * (ridge / 2 + .12), hgt + .1, 0, 0, s * Math.PI / 2), c: GOLD }); }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const pts = []; for (let k = 0; k <= 8; k++) { const v = k / 8; pts.push(new T.Vector3(sx * lerp(w / 2 * 1.05, ridge / 2, v), hgt * v ** 1.45 + lift * (1 - v) ** 2 + .07, sz * lerp(d / 2 * 1.08, 0, v))); }
    pts.unshift(pts[0].clone().add(new T.Vector3(sx * .16, .16, sz * .16)));
    out.push({ g: new T.TubeGeometry(new T.CatmullRomCurve3(pts), 18, .075, 6), c: '#24494a' });
  }
  return out;
}
const at = (list, m) => list.map(p => ({ ...p, m: p.m ? m.clone().multiply(p.m) : m }));
const column = (x, z, y0, h, r) => [{ g: new T.CylinderGeometry(r * .92, r, h, 16), m: mat4(x, y0 + h / 2, z), c: RED }, { g: loft([[.34, r * 1.05], [.24, r * 1.5], [.1, r * 1.65], [0, r * 1.6]], 16), m: mat4(x, y0, z), c: STONE }, { g: new T.CylinderGeometry(r * .97, r * .97, .16, 16), m: mat4(x, y0 + h - .3, z), c: GOLD }];
const brackets = (x0, x1, y, z, n, ry = 0) => Array.from({ length: n }, (_, i) => { const x = lerp(x0, x1, i / (n - 1)); return [[.5, .1, .14, 0], [.34, .1, .3, -.12], [.18, .12, .16, -.24]].map(([w, h, d, dy], k) => ({ g: box(w, h, d), m: ry ? mat4(z, y + dy, x, 0, ry) : mat4(x, y + dy, z), c: k % 2 ? GOLD : JADE })); }).flat();

function lantern(x, y, z, s = 1) { return at([{ g: loft([[.6, .06], [.55, .2], [.35, .29], [.15, .26], [0, .12], [-.05, .06]], 12), c: '#ff5a2a' }, { g: new T.CylinderGeometry(.13, .13, .06, 10), m: mat4(0, .6, 0), c: GOLD }, { g: new T.CylinderGeometry(.1, .1, .05, 10), m: mat4(0, -.04, 0), c: GOLD }, { g: new T.CylinderGeometry(.045, .015, .35, 6), m: mat4(0, -.25, 0), c: '#c4281c' }], mat4(x, y, z, 0, 0, 0, s)); }

function buildHouses(scene, mats, sign) {
  const add = (parts, x, z, ry, mat = mats.paint) => { const m = new T.Mesh(merge(parts), mat); m.position.set(x, H(x, z), z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; scene.add(m); return m; };
  // mountain gate over the road
  const gz = -8, gx = pathX(gz), P = [], glow = [];
  for (const x of [-3.7, 3.7]) { P.push(...column(x, 0, -.2, 5.6, .27)); for (const s of [-1, 1]) P.push({ g: limb(new T.Vector3(x, 2.4, s * .2), new T.Vector3(x, 0, s * 1.25), .1, .12, new T.Vector3(0, 0, 0), 3, 7), c: REDD }); P.push({ g: box(1, .5, 2.9), m: mat4(x, .05, 0), c: STONE }); }
  for (const x of [-6.3, 6.3]) { P.push(...column(x, 0, -.2, 4, .2), { g: box(.8, .45, 1.6), m: mat4(x, .02, 0), c: STONE }); }
  P.push({ g: box(8.9, .42, .3), m: mat4(0, 4.35, 0), c: RED }, { g: box(8.9, .07, .34), m: mat4(0, 4.6, 0), c: GOLD }, { g: box(8.9, .07, .34), m: mat4(0, 4.12, 0), c: GOLD }, { g: box(8.6, .36, .32), m: mat4(0, 5.55, 0), c: JADE });
  for (const s of [-1, 1]) P.push({ g: box(2.8, .32, .26), m: mat4(s * 5, 3.3, 0), c: RED }, { g: box(2.6, .06, .3), m: mat4(s * 5, 3.5, 0), c: GOLD }, ...brackets(s * 3.95, s * 6.3, 4.02, 0, 4), ...at(roof(3.7, 2.2, .95, 2.2, .4), mat4(s * 5.25, 4.08, 0)));
  P.push(...brackets(-3.9, 3.9, 6, 0, 8), ...at(roof(9.8, 2.9, 1.35, 7, .62), mat4(0, 6.08, 0)));
  for (const x of [-2.3, 2.3]) glow.push(...lantern(x, 3.3, 0, 1.05), { g: new T.CylinderGeometry(.012, .012, .35, 4), m: mat4(x, 4.05, 0), c: '#3a2418' });
  add(P, gx, gz, 0); add(glow, gx, gz, 0, mats.lamp);
  for (const s of [-1, 1]) { const b = new T.Mesh(box(2.9, .95, .1), [mats.wood2, mats.wood2, mats.wood2, mats.wood2, sign, sign]); b.position.set(gx, H(gx, gz) + 5.02, gz + s * .2); b.rotation.y = s > 0 ? 0 : Math.PI; b.castShadow = true; if (s < 0) b.position.z = gz - .2; scene.add(b); }
  for (const [x, r] of [[-3.7, .8], [3.7, .8], [-6.3, .6], [6.3, .6]]) block(gx + x, gz, r);

  // pavilion behind the duelling ground
  const Q = [], G2 = []; Q.push({ g: new T.CylinderGeometry(5.6, 5.9, .9, 8), m: mat4(0, .3, 0, 0, Math.PI / 8), c: STONE }, { g: new T.CylinderGeometry(5.1, 5.1, .1, 8), m: mat4(0, .78, 0, 0, Math.PI / 8), c: '#a99c86' });
  for (let i = 0; i < 4; i++) Q.push({ g: box(3, .24, .5), m: mat4(0, .62 - i * .22, -5.4 - i * .48), c: STONE });
  for (const x of [-3, 3]) for (const z of [-3, 3]) Q.push(...column(x, z, .8, 3.6, .22));
  for (const s of [-1, 1]) { Q.push({ g: box(6.4, .34, .24), m: mat4(0, 4.05, s * 3), c: RED }, { g: box(.24, .34, 6.4), m: mat4(s * 3, 4.05, 0), c: RED }, { g: box(6.4, .06, .28), m: mat4(0, 4.26, s * 3), c: GOLD }, ...brackets(-3, 3, 4.6, s * 3.05, 6), ...brackets(-3, 3, 4.6, s * 3.05, 6, Math.PI / 2), { g: box(.12, .1, 5.8), m: mat4(s * 3, 1.6, 0), c: RED }, { g: box(5.8, .1, .12), m: mat4(0, 1.6, 3), c: RED });
    for (let i = 0; i < 9; i++) Q.push({ g: box(.06, .75, .06), m: mat4(s * 3, 1.2, -2.6 + i * .65), c: REDD }, { g: box(.06, .75, .06), m: mat4(-2.6 + i * .65, 1.2, 3), c: REDD }); }
  Q.push(...at(roof(9.6, 9.6, 1.5, 4.4, .85), mat4(0, 4.68, 0)), { g: box(4, 1.1, 4), m: mat4(0, 6.4, 0), c: RED }, { g: box(4.1, .1, 4.1), m: mat4(0, 6.9, 0), c: GOLD }, ...at(roof(6.6, 6.6, 2, .12, .7), mat4(0, 6.95, 0)), { g: loft([[1.3, .02], [1, .08], [.8, .2], [.55, .1], [.35, .28], [.1, .16], [0, .3]], 12), m: mat4(0, 8.9, 0), c: GOLD });
  for (const x of [-2.2, 2.2]) G2.push(...lantern(x, 3.2, -3, .9));
  add(Q, 0, 52, 0); add(G2, 0, 52, 0, mats.lamp); block(0, 52, 6.2);

  // stone lamps around the arena, banners, and a farm cart with straw
  const S = [{ g: box(.7, .22, .7), m: mat4(0, .05, 0) }, { g: loft([[1.1, .14], [.6, .13], [.15, .2], [0, .26]], 8), m: mat4(0, .12, 0) }, { g: box(.62, .12, .62), m: mat4(0, 1.26, 0) }, ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => ({ g: box(.1, .4, .1), m: mat4(a * .2, 1.5, b * .2) })), { g: loft([[.34, .05], [.24, .14], [.08, .4], [0, .52]], 4), m: mat4(0, 1.7, 0, 0, Math.PI / 4) }, { g: new T.SphereGeometry(.09, 8, 6), m: mat4(0, 2.08, 0) }].map(p => ({ ...p, c: STONE }));
  const L = [{ g: new T.SphereGeometry(.15, 10, 8), m: mat4(0, 1.5, 0), c: '#ffb44a' }];
  for (const a of [.5, 1.1, 2.04, 2.64, 3.7, 4.3, 5.13, 5.73]) { const x = Math.cos(a) * 13.4, z = 24 + Math.sin(a) * 13.4; add(S, x, z, -a, mats.stone); add(L, x, z, 0, mats.lamp); block(x, z, .5); }
  const cart = [...[-.75, .75].flatMap(x => [{ g: new T.TorusGeometry(.62, .055, 6, 22), m: mat4(x, .62, 0, 0, Math.PI / 2), c: WOOD }, ...[0, 1, 2, 3].map(i => ({ g: box(.05, 1.2, .05), m: mat4(x, .62, 0, i * Math.PI / 4), c: WOOD })), { g: new T.CylinderGeometry(.11, .11, .2, 10), m: mat4(x, .62, 0, 0, 0, Math.PI / 2), c: '#4a3022' }]),
    { g: box(1.3, .08, 2.6), m: mat4(0, .86, 0), c: '#8a5f3e' }, ...[-.62, .62].map(x => ({ g: box(.06, .4, 2.6), m: mat4(x, 1.06, 0), c: WOOD })), ...[-.5, .5].map(x => ({ g: box(.08, .08, 1.8), m: mat4(x, .78, 2, .16), c: WOOD }))];
  add(cart, -5.9, -41, .5, mats.wood); block(-5.9, -41, 1.2);
  const straw = (R, HH, n, seed) => { const r = rng(seed), q = [{ g: loft([[HH, R * .1], [HH * .8, R * .5], [HH * .45, R * .86], [0, R * .95]], 16), c: '#b98a35' }]; for (let i = 0; i < n; i++) { const a = r() * 6.28, k = Math.sqrt(r()), y = HH * (1 - k) + .05, d = R * (.12 + .9 * k ** .8), g = new T.PlaneGeometry(.035, .8 + r() * .4); q.push({ g, m: mat4(Math.cos(a) * d, y, Math.sin(a) * d, .75 * (1.1 - k) + (r() - .5) * .5, Math.PI / 2 - a, (r() - .5) * .8), c: ['#e6bd5a', '#cf9f3e', '#f3d681', '#a87a2c'][r() * 4 | 0] }); } return q; };
  add(at(straw(.75, .9, 260, 3), mat4(0, .85, -.1)), -5.9, -41, .5, mats.straw);
  for (const [x, z, s] of [[-6.6, -45.6, 1.5], [8.6, -30, 1.9], [10.4, -28, 1.4], [-10, -6, 1.8], [-24, 6, 2.2], [26, -16, 2], [-18, -26, 1.9]]) { add(straw(s, s * 1.15, 420, 9), x, z, x, mats.straw); block(x, z, s); }
  // far pagoda on the hill
  const F = []; let y = 0; for (let i = 0; i < 7; i++) { const w = 7.5 - i * .75; F.push({ g: new T.CylinderGeometry(w * .42, w * .44, 2.6, 8), m: mat4(0, y + 1.3, 0), c: i % 2 ? '#b8452c' : '#c9512f' }, ...at(roof(w * 1.25, w * 1.25, .95, w * .5, .5), mat4(0, y + 2.5, 0))); y += 3.1; }
  F.push({ g: loft([[4, .03], [2.4, .16], [1.6, .4], [1, .16], [0, .7]], 8), m: mat4(0, y - .1, 0), c: GOLD });
  const pg = new T.Mesh(merge(F), mats.paint); pg.position.set(-52, H(-52, 92) - .6, 92); pg.scale.setScalar(1.45); scene.add(pg);
}

function banners(scene) {
  const tex = canvasTex(128, 512, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#13584f'); g.addColorStop(1, '#0c3a3a'); c.fillStyle = g; c.fillRect(0, 0, w, h); c.strokeStyle = '#e3b559'; c.lineWidth = 5; c.strokeRect(9, 9, w - 18, h - 18); c.lineWidth = 6; for (let i = 0; i < 3; i++) { c.beginPath(); const y = 110 + i * 130; c.arc(64, y, 26, .4, 5.6); c.stroke(); c.beginPath(); c.arc(64, y, 11, 2, 7.4); c.stroke(); c.beginPath(); c.moveTo(86, y + 12); c.quadraticCurveTo(104, y + 40, 60, y + 52); c.stroke(); } });
  const g = new T.PlaneGeometry(1, 4.2, 6, 24); g.translate(.5, -2.1, 0);
  const mat = patch(new T.MeshStandardMaterial({ map: tex, side: T.DoubleSide, roughness: .8 }), 'banner', { vBegin: `{ float k=uv.x*(.35+.65*(1.-uv.y)); float p=uT*3.+modelMatrix[3].x; transformed.z+=sin(p-uv.x*3.+uv.y*4.)*.28*k; transformed.x+=sin(p*.7+uv.y*3.)*.06*k; }` });
  const pole = merge([{ g: new T.CylinderGeometry(.05, .07, 6.2, 8), m: mat4(0, 3, 0), c: WOOD }, { g: new T.CylinderGeometry(.03, .03, 1.25, 6), m: mat4(.5, 5.7, 0, 0, 0, Math.PI / 2), c: WOOD }, { g: new T.SphereGeometry(.12, 8, 8), m: mat4(0, 6.2, 0), c: GOLD }]);
  const pm = new T.MeshStandardMaterial({ vertexColors: true, roughness: .7 });
  for (const [x, z, r] of [[-6.6, 12, 0], [6.6, 12, Math.PI], [-8, 40.5, 0], [8, 40.5, Math.PI]]) { const o = new T.Group(), a = new T.Mesh(pole, pm), b = new T.Mesh(g, mat); b.position.set(.02, 5.68, 0); o.add(a, b); a.castShadow = b.castShadow = true; o.position.set(x, H(x, z), z); o.rotation.y = r; scene.add(o); block(x, z, .3); }
}

function buildMountains(scene) {
  const r = rng(12), parts = [], c = new T.Color(), rock = new T.Color('#c0a27a'), dark = new T.Color('#5a4c42'), veg = new T.Color('#7f9a2e'), veg2 = new T.Color('#345a26');
  const pillar = (x, z, R, HH, seed) => {
    const seg = 64, rows = 48, pos = [], col = [], idx = [];
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= seg; i++) {
      const v = j / rows, a = i / seg * 6.2832, ca = Math.cos(a), sa = Math.sin(a), n = noise3(ca * 1.7 + seed, v * 3.2, sa * 1.7), n2 = noise3(ca * 5 + seed, v * 2.2, sa * 5);
      let k = lerp(1.35, .62, v ** .7) * (v > .82 ? Math.sqrt(Math.max(0, 1 - ((v - .82) / .18) ** 2)) : 1) * (.62 + .75 * n) * (.78 + .44 * n2) * (.9 + .2 * noise3(ca * 13 + seed, v * 9, sa * 13)) * (1 + .10 * (((v * 9 + n * 3) % 1) - .5));
      const y = v * HH * (.9 + .2 * noise2(ca * 2 + seed, sa * 2)) + (n2 - .5) * 3; pos.push(x + ca * R * k, y - 6, z + sa * R * k);
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + seg + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); g.setIndex(idx); g.computeVertexNormals();
    for (let i = 0; i < pos.length / 3; i++) { const ny = g.attributes.normal.getY(i), y = pos[i * 3 + 1], n = noise3(pos[i * 3] * .13, y * .09, pos[i * 3 + 2] * .13) * .7 + noise3(pos[i * 3] * .5, y * .4, pos[i * 3 + 2] * .5) * .3; c.lerpColors(dark, rock, sstep(.2, .7, noise3(pos[i * 3] * .4, y * .06, pos[i * 3 + 2] * .4))); c.lerp(n > .5 ? veg : veg2, sstep(.05, .28, ny + (n - .42) * .9)); col.push(c.r, c.g, c.b); }
    g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); parts.push({ g });
  };
  [[-34, 150, 15, 88], [-8, 185, 13, 116], [26, 165, 17, 96], [54, 178, 13, 74], [-64, 168, 18, 72], [-96, 140, 16, 92], [92, 140, 20, 84], [122, 96, 15, 98], [8, 230, 22, 138], [-50, 225, 20, 118], [66, 232, 22, 128], [-135, 60, 20, 80], [146, 20, 22, 86], [-140, -30, 20, 72], [130, -60, 20, 70], [-90, -130, 24, 70], [60, -150, 26, 78], [-10, -170, 24, 64], [-120, 190, 26, 124], [128, 196, 26, 118]].forEach((p, i) => pillar(...p, i * 7.7));
  const m = new T.Mesh(merge(parts), new T.MeshLambertMaterial({ vertexColors: true })); m.frustumCulled = false; scene.add(m);
  // waterfall on the central peak
  const wf = new T.Mesh(new T.PlaneGeometry(3.2, 62, 1, 1), new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uT: time, uN: NOISE }, vertexShader: 'varying vec2 v; void main(){v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform float uT; uniform sampler2D uN; varying vec2 v; void main(){ float n=texture2D(uN,vec2(v.x*.5,v.y*.8+uT*.12)).b; float a=smoothstep(0.,.25,v.x)*smoothstep(1.,.75,v.x)*smoothstep(1.,.97,v.y)*smoothstep(0.,.35,v.y)*(.35+.65*n); gl_FragColor=vec4(vec3(1.05,1.05,1.),a*.8);}' }));
  wf.position.set(20, 38, 143); wf.rotation.y = Math.PI; wf.rotation.x = -.05; scene.add(wf);
  // drifting banks of mist
  const mg = new T.PlaneGeometry(1, 1), mm = new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uT: time, uN: NOISE }, vertexShader: 'varying vec2 v; varying float s; void main(){v=uv; s=modelMatrix[3].x; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform float uT; uniform sampler2D uN; varying vec2 v; varying float s; void main(){ float n=texture2D(uN,vec2(v.x*.7+s*.013+uT*.003,v.y*.35+s*.07)).r; float e=smoothstep(0.,.25,v.x)*smoothstep(1.,.75,v.x)*smoothstep(0.,.4,v.y)*smoothstep(1.,.45,v.y); gl_FragColor=vec4(1.,.93,.80,smoothstep(.25,.8,n)*e*.85);}' });
  for (const [x, y, z, w, h] of [[-40, 24, 132, 150, 30], [50, 28, 138, 150, 30], [0, 42, 172, 200, 34], [-90, 30, 112, 130, 30], [100, 32, 88, 120, 32], [20, 66, 208, 220, 36]]) { const o = new T.Mesh(mg, mm); o.position.set(x, y, z); o.scale.set(w, h, 1); o.lookAt(0, y, 0); scene.add(o); }
}

const skyShader = {
  uniforms: { uT: time, uN: NOISE }, side: T.BackSide, depthWrite: false, fog: false,
  vertexShader: 'varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }',
  fragmentShader: `varying vec3 d; uniform float uT; uniform sampler2D uN; vec3 S(float r,float g,float b){return pow(vec3(r,g,b),vec3(2.2));}
   void main(){ vec3 v=normalize(d); float y=max(v.y,0.); float s=max(dot(v,${SUN_GLSL}),0.);
    vec3 c=mix(S(.95,.88,.74),S(.55,.76,.86),smoothstep(0.,.28,y)); c=mix(c,S(.20,.47,.72),smoothstep(.2,.85,y));
    c+=S(1.,.74,.40)*(pow(s,6.)*.55+pow(s,60.)*.9); c+=vec3(1.,.9,.7)*pow(s,1800.)*14.;
    vec2 p=v.xz/(y+.16); float a=texture2D(uN,p*.055+uT*.0008).r,b=texture2D(uN,p*.16-uT*.0012).g,k=texture2D(uN,p*.5).b; float m=a*.65+b*.32+k*.10; float cl=smoothstep(.50,.78,m)*smoothstep(.02,.18,y);
    float lit=smoothstep(.95,.45,m); c=mix(c,mix(S(.80,.80,.84),S(1.,.97,.90)*1.12,lit)+S(1.,.8,.5)*pow(s,4.)*.5,cl*.92);
    if(v.y<0.) c=mix(c,S(.62,.56,.34),smoothstep(0.,-.15,v.y));
    gl_FragColor=vec4(c,1.); }`
};

export function buildWorld(scene, renderer, { mobile }) {
  leafy = mobile ? .55 : 1; NOISE.value = makeNoise(); buildMaps();
  scene.fog = new T.FogExp2(FOG, .0050);
  const sky = new T.Mesh(new T.SphereGeometry(1, 48, 32), new T.ShaderMaterial(skyShader)); sky.frustumCulled = false; sky.renderOrder = -1; sky.scale.setScalar(1);
  const envScene = new T.Scene(), es = sky.clone(); envScene.add(es);
  const pm = new T.PMREMGenerator(renderer); scene.environment = pm.fromScene(envScene, .02, .1, 10).texture; scene.environmentIntensity = .62;
  scene.add(sky);
  const hemi = new T.HemisphereLight('#c4dcf2', '#a08a4c', 1.35); scene.add(hemi);
  const sun = new T.DirectionalLight('#ffdfad', 3.6); sun.castShadow = true; sun.shadow.mapSize.setScalar(mobile ? 1536 : 2048);
  Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 110 }); sun.shadow.bias = -.0006; sun.shadow.normalBias = .035; sun.shadow.radius = 2.2; scene.add(sun, sun.target);
  const mats = {
    stone: sceneMat({ key: 'stone', moss: .85, bump: .6, scale: .55 }), wood: sceneMat({ key: 'wood', bump: .8, scale: .9, moss: .25 }), smooth: sceneMat({ key: 'smooth', bump: 0, scale: .4, rough: .6 }),
    paint: sceneMat({ key: 'paint', bump: .18, scale: .7, rough: .62, side: T.DoubleSide }), straw: sceneMat({ key: 'straw', bump: 0, scale: .6, side: T.DoubleSide }), wood2: new T.MeshStandardMaterial({ color: '#5a2418', roughness: .6 }),
    lamp: new T.MeshStandardMaterial({ vertexColors: true, emissive: '#ff7a30', emissiveIntensity: .9, roughness: .6 })
  };
  const signTex = canvasTex(768, 256, (c, w, h) => { c.fillStyle = '#123f3b'; c.fillRect(0, 0, w, h); c.strokeStyle = '#e8bc62'; c.lineWidth = 14; c.strokeRect(12, 12, w - 24, h - 24); c.lineWidth = 3; c.strokeRect(32, 32, w - 64, h - 64); c.fillStyle = '#ffdc8c'; c.font = '700 128px Charm, serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('ทุ่งรวงทอง', w / 2, h / 2 + 8); });
  buildGround(scene); buildRocks(scene, mats); buildTrees(scene, mats);
  buildHouses(scene, mats, new T.MeshStandardMaterial({ map: signTex, roughness: .5 })); banners(scene); buildMountains(scene);
  const q = mobile ? .6 : 1;
  growLayer(scene, 'grass', 34, 16000 * q | 0, .52, 1); growLayer(scene, 'grass', 96, 13000 * q | 0, 1.0, 2);
  growLayer(scene, 'wheat', 50, 14500 * q | 0, 1.12, 3); growLayer(scene, 'far', 160, 12500 * q | 0, 1.12, 4); growLayer(scene, 'flower', 60, 6500 * q | 0, .85, 5);
  return { sky, sun, mats };
}
const _v = new T.Vector3();
export function updateWorld(w, camera, focus) {
  const f = camera.getWorldDirection(_v), l = Math.hypot(f.x, f.z) || 1;
  flora.uCam.value.set(camera.position.x + f.x / l * 11, camera.position.z + f.z / l * 11);
  const s = 52 / w.sun.shadow.mapSize.x; const cx = focus.x + f.x / l * 9, cz = focus.z + f.z / l * 9;
  // snap to shadow texels so that shadows do not shimmer while running
  w.sun.target.position.set(Math.round(cx / s) * s, 0, Math.round(cz / s) * s); w.sun.position.copy(w.sun.target.position).addScaledVector(SUN, 60);
}
