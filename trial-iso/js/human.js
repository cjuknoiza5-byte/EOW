// Procedural people: joints, clothes, faces and the pose-based animation used by hero and bandits.
import * as T from 'three';
import { clamp, lerp, sstep, damp, merge, mat4, loft, canvasTex, rng } from './util.js';
import { Cloth } from './cloth.js';
import { SUN_GLSL } from './shade.js';

const V = (x, y, z) => new T.Vector3(x, y, z), sph = (r, a = 14, b = 10) => new T.SphereGeometry(r, a, b);
const box = (w, h, d) => new T.BoxGeometry(w, h, d);

// Rim light keeps characters readable against the bright field
function charMat(o, key = 'c', rim = .35) {
  const m = new T.MeshStandardMaterial(o), u = m.userData.u = { uFlash: { value: 0 }, uFade: { value: 0 }, uRim: { value: rim } };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.fragmentShader = 'uniform float uFlash,uFade,uRim;\n' + s.fragmentShader
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { float f=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.); vec3 sd=(viewMatrix*vec4(${SUN_GLSL},0.)).xyz; totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.2,1.,.75)*f*uRim*(1.+2.*max(dot(normal,sd)+.4,0.)); totalEmissiveRadiance+=vec3(1.,.9,.75)*uFlash; }`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        if(uFade>0.&&fract(52.98*fract(dot(floor(gl_FragCoord.xy),vec2(.06711,.00584))))<uFade) discard;`);
  };
  m.customProgramCacheKey = () => 'char' + key; return m;
}

const shade = (c, w, h, a = .16, n = 26, seed = 4) => { const r = rng(seed); for (let i = 0; i < n; i++) { const x = r() * w, k = 6 + r() * 26, g = c.createLinearGradient(x - k, 0, x + k, 0), d = r() < .5 ? '0,10,25' : '255,255,255'; g.addColorStop(0, `rgba(${d},0)`); g.addColorStop(.5, `rgba(${d},${a * (.4 + r() * .6)})`); g.addColorStop(1, `rgba(${d},0)`); c.fillStyle = g; c.fillRect(x - k, 0, k * 2, h); } };
// Robe cloth: vertical folds, colour gradient and an embroidered hem
function robeTex(top, mid, hem, trim, motif = true) {
  return canvasTex(1024, 512, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, top); g.addColorStop(.55, mid); g.addColorStop(1, hem); c.fillStyle = g; c.fillRect(0, 0, w, h); shade(c, w, h);
    c.fillStyle = trim; c.fillRect(0, h - 40, w, 8); c.fillRect(0, h - 10, w, 10); c.fillRect(0, 0, 14, h); c.fillRect(w - 14, 0, 14, h);
    if (motif) { c.strokeStyle = trim; c.lineWidth = 4; for (let x = 32; x < w; x += 64) { c.beginPath(); c.arc(x, h - 62, 15, Math.PI, 0); c.arc(x + 7, h - 62, 8, 0, Math.PI); c.stroke(); } c.globalAlpha = .5; c.lineWidth = 3; for (let x = 60; x < w; x += 190) { const y = h - 150; for (const [a, b, r] of [[0, 0, 26], [30, 8, 20], [-28, 10, 18]]) { c.beginPath(); c.arc(x + a, y + b, r, Math.PI * .9, Math.PI * 2.2); c.stroke(); } } c.globalAlpha = 1; }
  });
}
const hairTex = (a, b) => canvasTex(256, 256, (c, w, h) => { c.fillStyle = a; c.fillRect(0, 0, w, h); const r = rng(8); for (let i = 0; i < 220; i++) { c.strokeStyle = r() < .5 ? b : '#05060a'; c.globalAlpha = .12 + r() * .35; c.lineWidth = .7 + r() * 2; const x = r() * w; c.beginPath(); c.moveTo(x, 0); c.bezierCurveTo(x + 6, h * .3, x - 6, h * .6, x + (r() - .5) * 18, h); c.stroke(); } });

function faceTex({ skin, eye, brow, lip, mask, fierce }) {
  return canvasTex(1024, 512, (c, w, h) => {
    c.fillStyle = skin; c.fillRect(0, 0, w, h);
    const cx = w * .25, ey = h * .515;
    for (const s of [-1, 1]) {
      let g = c.createRadialGradient(cx + s * 62, ey + 48, 4, cx + s * 62, ey + 48, 40); g.addColorStop(0, 'rgba(235,110,90,.28)'); g.addColorStop(1, 'rgba(235,110,90,0)'); c.fillStyle = g; c.fillRect(cx + s * 62 - 40, ey, 80, 90);
      c.save(); c.translate(cx + s * 41, ey); c.scale(s, 1); if (fierce) c.rotate(.16);
      c.beginPath(); c.moveTo(-23, 5); c.quadraticCurveTo(-4, -17, 26, -8); c.quadraticCurveTo(12, 13, -10, 11); c.closePath(); c.fillStyle = '#fdf7f0'; c.fill(); c.save(); c.clip();
      c.fillStyle = eye; c.beginPath(); c.ellipse(1, -1, 11, 13, 0, 0, 7); c.fill(); c.fillStyle = '#0c0a0c'; c.beginPath(); c.arc(1, 0, 6, 0, 7); c.fill(); c.fillStyle = 'rgba(20,10,10,.35)'; c.fillRect(-30, -20, 70, 12); c.restore();
      c.fillStyle = '#fff'; c.beginPath(); c.arc(4 * s + 1, -5, 3, 0, 7); c.fill();
      c.strokeStyle = '#1a1012'; c.lineWidth = 5; c.lineCap = 'round'; c.beginPath(); c.moveTo(-23, 5); c.quadraticCurveTo(-4, -18, 27, -9); c.lineTo(34, -14); c.stroke();
      c.lineWidth = 1.6; c.beginPath(); c.moveTo(-10, 12); c.quadraticCurveTo(12, 14, 25, -6); c.stroke();
      c.strokeStyle = brow; c.lineWidth = fierce ? 10 : 7; c.beginPath(); c.moveTo(-24, -24); c.quadraticCurveTo(4, -38, 38, -34); c.stroke(); c.restore();
    }
    c.strokeStyle = 'rgba(150,80,60,.5)'; c.lineWidth = 3; c.beginPath(); c.moveTo(cx - 9, ey + 58); c.quadraticCurveTo(cx, ey + 64, cx + 9, ey + 58); c.stroke();
    c.fillStyle = lip; c.beginPath(); c.moveTo(cx - 19, ey + 90); c.quadraticCurveTo(cx - 6, ey + 83, cx, ey + 87); c.quadraticCurveTo(cx + 6, ey + 83, cx + 19, ey + 90); c.quadraticCurveTo(cx, ey + 103, cx - 19, ey + 90); c.fill(); c.strokeStyle = 'rgba(90,20,20,.7)'; c.lineWidth = 2; c.beginPath(); c.moveTo(cx - 19, ey + 90); c.quadraticCurveTo(cx, ey + 93, cx + 19, ey + 90); c.stroke();
    if (mask) { c.fillStyle = mask; c.beginPath(); c.moveTo(0, ey + 30); c.quadraticCurveTo(cx, ey + 42, cx * 2, ey + 30); c.lineTo(w, ey + 30); c.lineTo(w, h); c.lineTo(0, h); c.fill(); c.strokeStyle = 'rgba(0,0,0,.3)'; c.lineWidth = 3; for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(cx - 100, ey + 60 + i * 22); c.quadraticCurveTo(cx, ey + 75 + i * 25, cx + 100, ey + 58 + i * 22); c.stroke(); } }
  });
}
function headGeo() {
  const g = new T.SphereGeometry(.118, 36, 28), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const low = sstep(.02, -.118, y);
    x *= .90 - .34 * low; y *= 1.16; if (z > 0) { z *= .96 - .06 * low; const nose = Math.exp(-(x * x) / .00016) * Math.exp(-((y + .030) ** 2) / .0007) * .020; z += nose * sstep(.06, .1, z); z += Math.exp(-(x * x) / .0008) * Math.exp(-((y + .118) ** 2) / .0004) * .012; } else z *= 1.05 - .25 * low;
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals(); return g;
}
function hairCap(back = 1) {      // shell over the skull, open at the face
  const g = new T.SphereGeometry(.130, 36, 24), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const f = sstep(.02, .10, z), line = .062 - Math.abs(x) * .55 + (Math.abs(x) < .012 ? .012 : 0);
    if (z > .0 && y < line) { const k = sstep(line, line - .03, y) * f; x *= 1 - .3 * k; z *= 1 - .45 * k; }
    if (y < -.03) { const k = sstep(-.03, -.13, y); x *= 1 - .30 * k; z = z * (1 - .2 * k); }
    p.setXYZ(i, x * .97, y * 1.13 + .006, z * (z < 0 ? 1.08 : 1.0));
  }
  g.computeVertexNormals(); return g;
}
const lock = (pts, w, th = .5) => { // tapered strand
  const c = new T.CatmullRomCurve3(pts.map(p => V(...p))), pos = [], idx = [], n = 8, uv = [];
  for (let i = 0; i <= n; i++) { const t = i / n, p = c.getPoint(t), r = w * Math.sin(Math.PI * (.22 + t * .78)) ** .8, d = c.getTangent(t), s = V(-d.y, d.x, 0).normalize(), o = V(p.x, 0, p.z).normalize(); if (s.lengthSq() < .1) s.set(1, 0, 0); s.crossVectors(d, o).normalize(); for (const [a, b] of [[-1, 0], [0, th], [1, 0], [0, -th]]) { pos.push(p.x + s.x * a * r + o.x * b * r, p.y + s.y * a * r, p.z + s.z * a * r + o.z * b * r); uv.push((a + 1) / 2, t); } }
  for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) { const a = i * 4 + j, b = i * 4 + (j + 1) % 4; idx.push(a, b, a + 4, b, b + 4, a + 4); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
};

const JOINTS = ['hip', 'sp', 'ch', 'nk', 'ra', 're', 'rh', 'la', 'le', 'lh', 'rt', 'rk', 'rf', 'lt', 'lk', 'lf', 'sw'];
const PARENT = { sp: 'hip', ch: 'sp', nk: 'ch', ra: 'ch', re: 'ra', rh: 're', la: 'ch', le: 'la', lh: 'le', rt: 'hip', rk: 'rt', rf: 'rk', lt: 'hip', lk: 'lt', lf: 'lk', sw: 'rh' };
const OFFSET = { hip: [0, .96, 0], sp: [0, .10, 0], ch: [0, .17, 0], nk: [0, .27, 0], ra: [-.185, .205, 0], re: [0, -.285, 0], rh: [0, -.265, 0], la: [.185, .205, 0], le: [0, -.285, 0], lh: [0, -.265, 0], rt: [-.092, -.02, 0], rk: [0, -.445, 0], rf: [0, -.43, 0], lt: [.092, -.02, 0], lk: [0, -.445, 0], lf: [0, -.43, 0], sw: [0, -.075, .02] };

// A pose maps joint -> [x,y,z] or a number for x. y = hip height offset, z = hip forward offset, spin = whole-body turn.
export function pose(o) { const a = new Float32Array(JOINTS.length * 3 + 3); JOINTS.forEach((j, i) => { const v = o[j]; if (v !== undefined) a.set(typeof v === 'number' ? [v, 0, 0] : v, i * 3); }); const n = JOINTS.length * 3; a[n] = o.y || 0; a[n + 1] = o.z || 0; a[n + 2] = o.spin || 0; return a; }
const N = JOINTS.length * 3 + 3;

export const P = {
  idle: pose({ hip: [0, .35, 0], sp: [.02, -.1, 0], ch: [-.02, -.15, 0], nk: [.03, -.12, 0], ra: [.18, 0, -.28], re: -.38, la: [.35, .2, .22], le: -.95, rt: [-.12, -.1, -.10], rk: .16, lt: [.12, .1, .12], lk: .1, sw: -.35, y: -.025 }),
  guard: pose({ hip: [0, .55, 0], sp: [.1, -.15, 0], ch: [.02, -.2, 0], nk: [-.05, -.25, 0], ra: [-.75, -.15, -.35], re: -.9, la: [-.5, .3, .55], le: -1.25, rt: [-.5, -.25, -.14], rk: .7, lt: [.38, .2, .16], lk: .5, lf: .1, sw: -1.0, y: -.12 }),
  a0: pose({ hip: [0, -.4, 0], ch: [-.12, -.75, 0], nk: [0, .7, 0], ra: [-2.5, -.75, -.25], re: -.8, la: [-.9, .3, .3], le: -.8, rt: [.35, 0, -.1], rk: .4, lt: [-.55, 0, .1], lk: .6, sw: -.9, y: -.08 }),
  a1: pose({ hip: [.05, .45, 0], sp: [.22, .3, 0], ch: [.22, .75, 0], nk: [-.2, -.8, 0], ra: [-.85, .95, .1], re: -.2, la: [.7, .1, .7], le: -.5, rt: [-.95, 0, -.08], rk: .95, lt: [.7, 0, .1], lk: .35, sw: -.25, y: -.2, z: .1 }),
  b0: pose({ hip: [0, .5, 0], ch: [.1, 1.0, 0], nk: [0, -.9, 0], ra: [-1.1, 1.15, .1], re: -.7, la: [.4, .2, .5], le: -1.1, rt: [-.6, 0, -.1], rk: .7, lt: [.45, 0, .1], lk: .5, sw: -.5, y: -.16 }),
  b1: pose({ hip: [0, -.55, 0], sp: [.05, -.35, 0], ch: [.05, -.9, 0], nk: [0, 1.0, 0], ra: [-1.5, -1.0, -.2], re: -.1, la: [-1.2, .7, .2], le: -.7, rt: [.6, 0, -.1], rk: .35, lt: [-.95, 0, .1], lk: .95, sw: -.1, y: -.2, z: .1 }),
  c0: pose({ sp: [-.25, 0, 0], ch: [-.35, 0, 0], ra: [-2.95, .1, -.15], re: -.75, la: [-2.8, -.2, .1], le: -.95, rt: [-1.2, 0, -.1], rk: 1.6, lt: [.15, 0, .1], lk: .9, sw: -.7, y: .45 }),
  c1: pose({ sp: [.5, 0, 0], ch: [.4, 0, 0], nk: -.6, ra: [-1.05, .25, 0], re: -.12, la: [-.95, -.2, 0], le: -.35, rt: [-1.35, 0, -.15], rk: 1.75, lt: [.6, 0, .15], lk: .95, sw: -.35, y: -.38, z: .1 }),
  cast: pose({ hip: [0, .15, 0], sp: [-.06, 0, 0], ch: [-.12, 0, 0], nk: -.15, ra: [-2.9, 0, -.2], re: -.15, la: [-1.45, .15, .1], le: -1.5, rt: [-.35, -.1, -.12], rk: .5, lt: [.25, 0, .15], lk: .25, sw: -.1, y: -.05 }),
  point: pose({ hip: [0, -.5, 0], sp: [.15, -.3, 0], ch: [.1, -.5, 0], nk: [-.1, .75, 0], ra: [-1.55, .45, 0], re: 0, la: [.8, .1, .9], le: -.4, rt: [.55, 0, -.12], rk: .3, lt: [-.95, 0, .12], lk: 1.0, sw: 0, y: -.2, z: .1 }),
  float: pose({ sp: [-.12, 0, 0], ch: [-.22, 0, 0], nk: .05, ra: [-.5, 0, -1.25], re: -.35, la: [-.5, 0, 1.25], le: -.35, rt: [-.55, 0, -.08], rk: 1.15, lt: [.12, 0, .08], lk: .35, rf: .5, lf: .6, sw: -.6, y: 0 }),
  air: pose({ sp: .18, ch: .05, nk: -.2, ra: [.7, 0, -.75], re: -.4, la: [.6, 0, .85], le: -.4, rt: [-1.15, 0, -.08], rk: 1.5, lt: [.35, 0, .08], lk: .6, rf: .5, lf: .7, sw: .5 }),
  dash: pose({ sp: .5, ch: .25, nk: -.6, ra: [1.15, 0, -.35], re: -.12, la: [1.05, 0, .4], le: -.2, rt: [-1.25, 0, -.08], rk: 1.1, lt: [.85, 0, .08], lk: .3, lf: .6, sw: .9, y: -.18 }),
  hurt: pose({ sp: [-.35, .2, 0], ch: [-.3, .35, 0], nk: .4, ra: [.5, 0, -.9], re: -.8, la: [.3, 0, .9], le: -.9, rt: [.35, 0, -.1], rk: .4, lt: [-.55, 0, .1], lk: .8, sw: -.6, y: -.1, z: -.1 }),
  sit: pose({ sp: .04, nk: .1, ra: [-.55, .2, -.25], re: -1.1, la: [-.55, -.2, .25], le: -1.1, rt: [-1.45, -.85, 0], rk: 2.25, lt: [-1.45, .85, 0], lk: 2.25, sw: -1.2, y: -.74 }),
  spin: pose({ sp: [.1, 0, 0], ch: [.05, .3, 0], ra: [-1.5, -1.35, 0], re: -.05, la: [-1.4, 1.2, 0], le: -.2, rt: [-.7, 0, -.2], rk: 1.1, lt: [.3, 0, .2], lk: .5, sw: 0, y: -.1 }),
  dead: pose({ hip: [-1.5, .3, 0], sp: [-.1, 0, 0], ch: [-.08, .2, 0], nk: [.2, .5, 0], ra: [-.3, 0, -1.2], re: -.4, la: [-.2, 0, 1.0], le: -.6, rt: [-.25, 0, -.2], rk: .5, lt: [.05, 0, .25], lk: .15, sw: -.6, y: -.80 }),
};
const buf = new Float32Array(N);
export function mix(a, b, t, out = buf) { for (let i = 0; i < N; i++) out[i] = a[i] + (b[i] - a[i]) * t; return out; }
// keys: [[time, pose, easing?]...]
export function track(keys, t, out = buf) { let i = 0; while (i < keys.length - 1 && t >= keys[i + 1][0]) i++; if (i === keys.length - 1) { out.set(keys[i][1]); return out; } const [t0, a] = keys[i], [t1, b, e] = keys[i + 1]; let k = (t - t0) / (t1 - t0); k = e === 'snap' ? 1 - (1 - k) ** 3 : k * k * (3 - 2 * k); return mix(a, b, k, out); }

const runP = new Float32Array(N), I = Object.fromEntries(JOINTS.map((j, i) => [j, i * 3]));
export function runPose(ph, k, style, sideways = 0) {     // k: 0 walk .. 1 sprint
  const o = runP; o.fill(0); const s = Math.sin(ph), c = Math.cos(ph), A = lerp(.5, .95, k);
  const leg = (T_, K_, F_, q, z) => { const u = Math.sin(q), w = Math.cos(q); o[T_] = -u * A - .12 - .2 * k; o[T_ + 2] = z; o[K_] = .2 + (.35 + 1.25 * k) * Math.max(0, w) ** 1.4 + .15 * Math.max(0, -u); o[F_] = .15 - .4 * Math.max(0, u) + .5 * Math.max(0, -u); };
  leg(I.rt, I.rk, I.rf, ph, -.05); leg(I.lt, I.lk, I.lf, ph + Math.PI, .05);
  o[I.hip + 1] = s * .18; o[I.hip] = .06 * k; o[I.sp] = .1 + .16 * k; o[I.ch + 1] = -s * .32; o[I.ch] = .06 * k; o[I.nk] = -.2 * k; o[I.nk + 1] = s * .14; o[I.ch + 2] = sideways;
  if (style === 'hero') { o[I.ra] = lerp(.2, .85, k) + s * .16; o[I.ra + 2] = -.32; o[I.re] = -.22; o[I.sw] = .55; o[I.la] = -s * .95 - .05; o[I.la + 2] = .22; o[I.le] = -1.05 - s * .3; }
  else { o[I.ra] = s * .5 - .4; o[I.ra + 2] = -.35; o[I.re] = -1.2; o[I.sw] = -.8; o[I.la] = -s * .8; o[I.la + 2] = .25; o[I.le] = -1; }
  o[N - 3] = -.05 - .05 * k + Math.abs(c) * .075 * (.5 + k * .6);
  return o;
}

export class Human {
  constructor(scene, spec) {
    this.root = new T.Group(); this.root.rotation.order = 'YXZ'; scene.add(this.root); this.scene = scene; this.spec = spec;
    this.body = new T.Group(); this.root.add(this.body); this.j = {};
    for (const n of JOINTS) { const g = this.j[n] = new T.Group(); g.rotation.order = 'YXZ'; g.position.set(...OFFSET[n]); (PARENT[n] ? this.j[PARENT[n]] : this.body).add(g); }
    this.cur = new Float32Array(N); this.cur.set(P.idle); this.cloths = []; this.mats = []; this.caps = [];
    this.root.scale.setScalar(spec.scale || 1);
    spec.build(this);
    this.apply(); this.root.updateMatrixWorld(true);
  }
  mat(o, key, rim) { const m = charMat(o, key, rim); this.mats.push(m); return m; }
  put(joint, geo, mat) { const m = new T.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; this.j[joint].add(m); return m; }
  legCaps(r = .105) { for (const s of ['r', 'l']) { this.caps.push({ a: V(), b: V(), r: r * 1.12, j: [s + 't', s + 'k'] }, { a: V(), b: V(), r, j: [s + 'k', s + 'f'] }); } }
  toward(target, rate, dt) { const k = damp(rate, dt), c = this.cur; for (let i = 0; i < N; i++) c[i] += (target[i] - c[i]) * k; }
  apply() { const c = this.cur; JOINTS.forEach((n, i) => this.j[n].rotation.set(c[i * 3], c[i * 3 + 1], c[i * 3 + 2])); this.j.hip.position.set(0, OFFSET.hip[1] + c[N - 3], c[N - 2]); this.body.rotation.y = c[N - 1]; }
  update(dt, t) {
    this.apply(); this.root.updateMatrixWorld(true);
    for (const q of this.caps) { q.a.setFromMatrixPosition(this.j[q.j[0]].matrixWorld); q.b.setFromMatrixPosition(this.j[q.j[1]].matrixWorld); }
    const d = clamp(dt, .004, .04); for (const c of this.cloths) c.update(d, t);
  }
  flash(v) { for (const m of this.mats) m.userData.u.uFlash.value = v; }
  fade(v) { for (const m of this.mats) m.userData.u.uFade.value = v; }
  resetCloth() { for (const c of this.cloths) c.reset(); }
  show(v) { this.root.visible = v; for (const c of this.cloths) c.mesh.visible = v; }
  dispose() { this.root.removeFromParent(); this.cloths.forEach(c => c.dispose()); }
}

// ---------- shared clothing pieces ----------
const ringRest = (rows, cols, f, a0 = 0, a1 = Math.PI * 2, closed = true) => Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, i) => f(a0 + (a1 - a0) * i / (closed ? cols : cols - 1), r / (rows - 1))));
const arm = (r0, r1, len) => loft([[.036, r0 * .6], [.018, r0 * .95], [-.06, r0], [-len * .6, r1 * 1.06], [-len, r1]], 12);
const leg = (r0, r1, len) => loft([[.04, r0], [-len * .35, r0 * .98], [-len * .8, r1 * 1.05], [-len, r1]], 12);
const fist = (skin) => [{ g: loft([[.01, .028, .024], [-.03, .038, .028], [-.07, .042, .034], [-.105, .032, .032]], 10), c: skin }, ...[0, 1, 2, 3].map(i => ({ g: new T.CapsuleGeometry(.0125, .035, 3, 6), m: mat4(-.026 + i * .0175, -.086, .036, 0, 0, Math.PI / 2 * .0 + .0), c: skin })), { g: new T.CapsuleGeometry(.013, .035, 3, 6), m: mat4(.036, -.05, .03, .5, 0, .3), c: skin }];
const boot = (c, sole, trim) => [{ g: loft([[.16, .062, .066], [.06, .058, .062], [-.01, .056, .07, 0, .012], [-.05, .054, .105, 0, .045], [-.082, .052, .122, 0, .058]], 14), c }, { g: loft([[-.078, .056, .128, 0, .058], [-.1, .054, .124, 0, .056]], 14), c: sole }, { g: loft([[.175, .070, .074], [.145, .070, .074]], 14), c: trim }];

function sabre() {
  const s = new T.Shape(); s.moveTo(-.02, 0); s.lineTo(-.022, -.35); s.quadraticCurveTo(-.03, -.62, .035, -.86); s.quadraticCurveTo(.075, -.6, .055, -.42); s.lineTo(.02, 0); 
  const g = new T.ExtrudeGeometry(s, { depth: .008, bevelEnabled: true, bevelSize: .006, bevelThickness: .004, bevelSegments: 1, steps: 1 }); g.translate(0, 0, -.004); g.rotateY(-Math.PI / 2); return g;
}
export function jianGeo(len = .92) { // straight sword pointing down -y
  const w = .021, th = .006, pos = [], P2 = [[0, w], [-len * .93, w * .78], [-len, .001]], idx = [];
  P2.forEach(([y, a]) => pos.push(-a, y, 0, 0, y, th * a / w + .0005, a, y, 0, 0, y, -th * a / w - .0005)); for (let r = 0; r < 2; r++) for (let i = 0; i < 4; i++) { const a = r * 4 + i, b = r * 4 + (i + 1) % 4; idx.push(a, a + 4, b, b, a + 4, b + 4); }
  let g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g = g.toNonIndexed(); g.computeVertexNormals(); g.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g;
}

// ---------- hero: azure swordsman of the Willow Mist sect ----------
export const heroSpec = {
  scale: 1.2,
  build(h) {
    const S = h.scene, skin = '#f3cdb2', white = '#f1efe6', az = '#2d7fa6', deep = '#1d3f7c', gold = '#dcae55';
    const cloth = h.mat({ vertexColors: true, roughness: .78 }, 'c'), metal = h.mat({ vertexColors: true, roughness: .28, metalness: .85 }, 'c', .2);
    const hair = h.mat({ map: hairTex('#16151d', '#4a4a62'), roughness: .42, side: T.DoubleSide }, 'm', .5);
    // torso and crossed collar
    h.put('sp', merge([{ g: loft([[.22, .150, .108], [.12, .138, .100], [.0, .128, .096], [-.08, .142, .108], [-.17, .155, .120]], 20), c: white }, { g: loft([[.055, .143, .110], [.03, .150, .117], [-.045, .150, .117], [-.07, .144, .111]], 20), c: deep }, { g: loft([[.012, .1535, .1205], [-.028, .1535, .1205]], 20), c: gold }, { g: loft([[.034, .034, .018], [.02, .045, .024], [-.036, .045, .024], [-.05, .034, .018]], 12), m: mat4(0, 0, .118), c: '#6fd1ae' }]), cloth);
    const band = (s, c, r0, w) => { const pos = [], idx = [], n = 14; for (let i = 0; i <= n; i++) { const t = i / n, x = s * lerp(.085, -.075, t), y = lerp(.265, -.05, t), rx = lerp(.12, .172, sstep(0, .5, t)) * r0, rz = lerp(.075, .118, sstep(0, .45, t)) * r0, z = Math.sqrt(Math.max(0, 1 - (x / rx) ** 2)) * rz + .006; pos.push(x - w * .7, y - w * .35 * s * s, z, x + w * .7, y + w * .35, z); if (i < n) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); g.setIndex(idx); g.computeVertexNormals(); return { g, c }; };
    const cm2 = h.mat({ vertexColors: true, roughness: .75, side: T.DoubleSide }, 'c');
    h.put('ch', merge([{ g: loft([[.285, .05, .052], [.262, .085, .066], [.235, .150, .082], [.19, .182, .100], [.10, .178, .116], [.0, .158, .110], [-.08, .142, .102]], 22), c: '#7298d0' }, { g: loft([[.37, .052, .056], [.24, .058, .062]], 14), c: skin }, { g: loft([[.335, .068, .070, 0, -.012], [.27, .082, .074, 0, -.006]], 18, false), c: white }]), cm2);
    h.put('ch', merge([band(1, white, 1.0, .036), band(-1, white, 1.02, .036), band(-1, gold, 1.035, .010)]), cm2);
    // shoulder mantle
    h.put('ch', merge([{ g: loft([[.292, .070, .066], [.268, .135, .092], [.250, .215, .112], [.205, .254, .138], [.135, .262, .150]], 26, false), c: deep }, { g: loft([[.139, .2635, .1515], [.122, .2645, .1525]], 26, false), c: gold }]), cm2);
    for (const s of ['r', 'l']) {
      h.put(s + 'a', merge([{ g: arm(.062, .05, .29), c: '#8fb0dc' }]), cloth); h.put(s + 'e', merge([{ g: arm(.048, .036, .262), c: white }, { g: loft([[-.13, .044], [-.14, .050], [-.235, .043], [-.245, .038]], 12), c: deep }, { g: loft([[-.175, .0485], [-.195, .0475]], 12), c: gold }]), cloth);
      h.put(s + 'h', merge(fist(skin)), cloth); h.put(s + 't', merge([{ g: leg(.092, .066, .45), c: white }]), cloth); h.put(s + 'k', merge([{ g: leg(.066, .05, .3), c: white }, { g: loft([[-.12, .058, .062], [-.15, .064, .07], [-.30, .056, .062], [-.40, .054, .06]], 14), c: '#263a4a' }]), cloth); h.put(s + 'f', merge(boot('#263a4a', '#e6ddc8', gold)), cloth);
    }
    // head
    h.put('nk', headGeo().translate(0, .115, .012), h.mat({ map: faceTex({ skin, eye: '#3f6e7d', brow: '#241a1c', lip: '#cf7466' }), roughness: .62 }, 'm', .25));
    h.put('nk', merge([{ g: sph(.02, 8, 6), m: mat4(-.103, .1, .0, 0, 0, 0, .6, 1.5, 1), c: skin }, { g: sph(.02, 8, 6), m: mat4(.103, .1, .0, 0, 0, 0, .6, 1.5, 1), c: skin }]), cloth);
    const locks = [[[.0, .235, .085], [-.045, .205, .128], [-.082, .13, .118], [-.092, .05, .105]], [[.0, .235, .085], [.045, .205, .128], [.082, .13, .118], [.092, .05, .105]], [[.005, .24, .08], [-.022, .215, .135], [-.05, .165, .137], [-.066, .115, .128]], [[-.005, .24, .08], [.03, .215, .134], [.06, .17, .134], [.074, .12, .122]]].map((p, i) => ({ g: lock(p, i < 2 ? .02 : .015) }));
    h.put('nk', merge([{ g: hairCap(), m: mat4(0, .118, .0) }, ...locks, { g: sph(.05, 14, 12), m: mat4(0, .285, -.035, 0, 0, 0, 1, 1.05, 1) }, { g: new T.TorusGeometry(.036, .018, 8, 16), m: mat4(0, .25, -.03, Math.PI / 2) }]), hair);
    h.put('nk', merge([{ g: loft([[.052, .012, .010], [.035, .034, .026], [.0, .043, .040], [-.012, .046, .042]], 14, false), m: mat4(0, .272, -.034), c: '#8fe3c4' }, { g: new T.TorusGeometry(.044, .006, 6, 18), m: mat4(0, .262, -.034, Math.PI / 2), c: gold }, { g: new T.CylinderGeometry(.004, .003, .23, 6), m: mat4(0, .283, -.034, 0, 0, Math.PI / 2), c: gold }, { g: sph(.011, 8, 8), m: mat4(.115, .283, -.034), c: '#8fe3c4' }, { g: loft([[.21, .122, .134], [.196, .1255, .1375]], 24, false), m: mat4(0, -.0, 0), c: gold }]), h.mat({ vertexColors: true, roughness: .3, metalness: .5, side: T.DoubleSide }, 'c', .2));
    // sword
    const sw = h.put('sw', merge([{ g: jianGeo(.94), m: mat4(0, -.07, 0, 0, Math.PI / 2), c: '#e8f4f6' }, { g: loft([[.01, .012, .03], [-.02, .02, .062], [-.05, .012, .05], [-.075, .008, .016]], 12), c: gold }, { g: new T.CylinderGeometry(.0135, .0135, .16, 10), m: mat4(0, .08, 0), c: '#1f5f5a' }, { g: sph(.022, 10, 8), m: mat4(0, .17, 0, 0, 0, 0, 1, .8, 1), c: gold }]), metal); sw.castShadow = true;
    h.tip = new T.Object3D(); h.tip.position.set(0, -1.02, 0); h.base = new T.Object3D(); h.base.position.set(0, -.22, 0); h.j.sw.add(h.tip, h.base);
    // moving cloth
    h.legCaps(.13);
    const coat = h.mat({ map: robeTex('#7fa6d8', '#3f6fb4', '#1c3f7e', '#f0c465'), roughness: .72, side: T.DoubleSide }, 'm');
    const inner = h.mat({ map: robeTex('#f4f2ea', '#eceae0', '#c5dbe2', '#6fa9bd', false), roughness: .8, side: T.DoubleSide }, 'm');
    const rib = h.mat({ map: robeTex('#e8c477', '#dcae55', '#c48f34', '#fff0c0', false), roughness: .55, side: T.DoubleSide }, 'm');
    const coatR = ringRest(8, 19, (a, v) => { const f = 1 + .045 * Math.sin(a * 9) * v; return V(Math.sin(a) * lerp(.158, .40, v ** .85) * f, .065 - v * .86, Math.cos(a) * lerp(.124, .37, v ** .85) * f - .03 * v); }, .42, Math.PI * 2 - .42, false);
    h.cloths.push(new Cloth(S, h.j.hip, coatR, coat, { stiff: 26, soft: 5.5, colliders: h.caps, up: 3 }));
    const inR = ringRest(6, 14, (a, v) => V(Math.sin(a) * lerp(.15, .245, v), .04 - v * .60, Math.cos(a) * lerp(.115, .235, v)));
    h.cloths.push(new Cloth(S, h.j.hip, inR, inner, { closed: true, stiff: 30, soft: 9, colliders: h.caps, up: 2 }));
    const slv = h.mat({ map: robeTex('#a9c3e6', '#5f8cca', '#27519a', '#f0c465'), roughness: .75, side: T.DoubleSide }, 'm');
    for (const s of ['r', 'l']) h.cloths.push(new Cloth(S, h.j[s + 'e'], ringRest(5, 10, (a, v) => V(Math.sin(a) * lerp(.052, .115, v), .05 - v * .27, Math.cos(a) * lerp(.054, .15, v) - v * .09)), slv, { closed: true, stiff: 32, soft: 13, grav: 9, up: 2 }));
    h.cloths.push(new Cloth(S, h.j.nk, ringRest(9, 8, (a, v) => V(Math.sin(a) * lerp(.118, .125, v) * (1 - .55 * v ** 3), .10 - v * .72, Math.cos(a) * lerp(.128, .10, v) - .05 * v - .015), Math.PI * .56, Math.PI * 1.44, false), hair, { stiff: 24, soft: 5, up: 3, drag: 3.6 }));
    const strip = (j, x, y, z, w, l, m, o = {}) => h.cloths.push(new Cloth(S, h.j[j], Array.from({ length: 9 }, (_, r) => [V(x - w / 2, y - l * r / 8, z - (o.out || 0) * r / 8), V(x + w / 2, y - l * r / 8, z - (o.out || 0) * r / 8)].reverse()), m, { stiff: 9, soft: 2.2, drag: 2.4, grav: 4.5, up: 1, wind: 1.8, ...o }));
    strip('nk', -.03, .262, -.075, .026, .78, rib); strip('nk', .03, .262, -.075, .026, .72, rib);
    strip('hip', .05, .06, -.165, .06, .74, rib, { stiff: 16, soft: 6, out: .27 }); strip('hip', -.05, .06, -.165, .06, .66, rib, { stiff: 16, soft: 6, out: .27 });
    h.cloths.push(new Cloth(S, h.j.hip, Array.from({ length: 7 }, (_, r) => [V(-.052, .05 - r * .105, .14 + r * .02), V(0, .05 - r * .105, .148 + r * .02), V(.052, .05 - r * .105, .14 + r * .02)]), coat, { stiff: 18, soft: 6, colliders: h.caps }));
  }
};

// ---------- bandits of the black cliff ----------
export function banditSpec(kind) {
  const red = kind % 3 === 1, c1 = ['#5b4634', '#8a2f22', '#3f4a44'][kind % 3], c2 = ['#3a2c22', '#4d1812', '#252d2a'][kind % 3], strap = '#2a1c14', skin = '#c99570';
  return { scale: red ? 1.26 : 1.14, build(h) {
    const S = h.scene, cl = h.mat({ vertexColors: true, roughness: .85, side: T.DoubleSide }, 'c'), metal = h.mat({ vertexColors: true, roughness: .35, metalness: .8 }, 'c');
    h.put('sp', merge([{ g: loft([[.22, .165, .125], [.1, .152, .12], [0, .148, .118], [-.17, .165, .13]], 16), c: c1 }, { g: loft([[.07, .158, .127], [.05, .166, .135], [-.06, .166, .135], [-.08, .158, .127]], 16), c: strap }, { g: box(.09, .07, .02), m: mat4(0, 0, .137), c: '#b98b3e' }]), cl);
    h.put('ch', merge([{ g: loft([[.285, .055, .056], [.255, .11, .076], [.21, .19, .104], [.1, .196, .13], [-.08, .162, .118]], 18), c: c1 }, { g: loft([[.36, .058, .062], [.24, .062, .066]], 12), c: skin }, { g: loft([[.345, .085, .085], [.30, .105, .098], [.255, .112, .096]], 16, false), c: red ? '#d8a23e' : '#a8321f' }, { g: box(.055, .46, .012), m: mat4(.01, .08, .125, -.12, 0, .62), c: strap }, { g: box(.055, .5, .012), m: mat4(-.01, .08, -.122, .1, 0, -.62), c: strap },
      ...[-1, 1].flatMap(s => [{ g: loft([[.05, .02, .02], [.035, .07, .075], [0, .092, .098], [-.05, .096, .10]], 12), m: mat4(s * .205, .2, 0, 0, 0, s * .35), c: '#4a3a30' }, { g: loft([[-.0, .094, .1], [-.05, .108, .112], [-.09, .104, .108]], 12, false), m: mat4(s * .215, .17, 0, 0, 0, s * .3), c: '#6d5742' }])]), cl);
    for (const s of ['r', 'l']) { h.put(s + 'a', merge([{ g: arm(.066, .054, .29), c: c2 }]), cl); h.put(s + 'e', merge([{ g: arm(.05, .04, .262), c: skin }, ...[0, 1, 2, 3, 4].map(i => ({ g: loft([[-.07 - i * .036, .049 - i * .0015], [-.085 - i * .036, .054 - i * .0015], [-.105 - i * .036, .049 - i * .0015]], 10), c: i % 2 ? '#8c7a62' : '#9c8a70' }))]), cl); h.put(s + 'h', merge(fist(skin)), cl); h.put(s + 't', merge([{ g: leg(.1, .078, .45), c: c2 }]), cl); h.put(s + 'k', merge([{ g: leg(.078, .055, .43), c: c2 }, ...[0, 1, 2, 3, 4, 5].map(i => ({ g: loft([[-.12 - i * .045, .070 - i * .002], [-.14 - i * .045, .075 - i * .002], [-.165 - i * .045, .070 - i * .002]], 10), c: i % 2 ? '#8c7a62' : '#9c8a70' }))]), cl); h.put(s + 'f', merge(boot('#2c211a', '#191210', strap)), cl); }
    h.put('nk', headGeo().translate(0, .115, .012), h.mat({ map: faceTex({ skin, eye: '#5a3a1c', brow: '#1a1210', lip: '#9a5648', mask: red ? '#6e1c14' : '#2f2a28', fierce: true }), roughness: .7 }, 'm', .2));
    if (red) { h.put('nk', merge([{ g: hairCap(), m: mat4(0, .118, 0), c: '#17120f' }, { g: loft([[.165, .126, .138], [.15, .132, .144], [.12, .132, .142], [.105, .126, .136]], 18, false), m: mat4(0, .035, .002), c: '#b3261a' }, { g: sph(.06), m: mat4(0, .28, -.05), c: '#17120f' }]), cl); }
    else { const hat = loft([[.115, .012], [.10, .03], [.0, .245], [-.035, .315], [-.045, .318]], 28, false), rib = Array.from({ length: 18 }, (_, i) => { const a = i / 18 * 6.283; return { g: new T.CylinderGeometry(.0035, .0035, .335, 4), m: mat4(Math.sin(a) * .165, .035, Math.cos(a) * .165, 0, a, 0).multiply(mat4(0, 0, 0, Math.PI / 2 + .435)), c: '#7d5c2a' }; });
      h.put('nk', merge([{ g: hairCap(), m: mat4(0, .118, 0), c: '#17120f' }, { g: hat, m: mat4(0, .225, 0, .1), c: '#c79a52' }, ...rib.map(p => ({ ...p, m: mat4(0, .222, 0, .1).multiply(p.m) })), ...[.1, .19, .305].map(r => ({ g: new T.TorusGeometry(r, .006, 5, 28), m: mat4(0, .225 + .106 - r * .455, 0, .1).multiply(mat4(0, 0, 0, Math.PI / 2)), c: '#8a642c' }))]), cl); }
    const big = red ? 1.25 : 1; h.put('sw', merge([{ g: sabre(), m: mat4(0, -.05, 0, 0, 0, 0, big), c: '#cfd3d6' }, { g: new T.CylinderGeometry(.055, .055, .016, 14), m: mat4(0, -.045, 0), c: '#a57b34' }, { g: new T.CylinderGeometry(.015, .015, .2, 8), m: mat4(0, .06, 0), c: '#5e1c14' }, { g: new T.TorusGeometry(.024, .007, 6, 12), m: mat4(0, .18, 0), c: '#a57b34' }]), metal);
    h.tip = new T.Object3D(); h.tip.position.set(0, -.92 * big, 0); h.base = new T.Object3D(); h.base.position.set(0, -.25, 0); h.j.sw.add(h.tip, h.base);
    h.legCaps(.11); const sk = h.mat({ map: robeTex(c1, c1, c2, red ? '#d8a23e' : '#8c7a62', false), roughness: .85, side: T.DoubleSide }, 'm');
    h.cloths.push(new Cloth(S, h.j.hip, ringRest(5, 13, (a, v) => V(Math.sin(a) * lerp(.168, .29, v), .05 - v * .5, Math.cos(a) * lerp(.136, .27, v)), .3, Math.PI * 2 - .3, false), sk, { stiff: 26, soft: 8, colliders: h.caps }));
    const rb = h.mat({ color: red ? '#d8a23e' : '#a8321f', roughness: .8, side: T.DoubleSide }, 'n'); h.cloths.push(new Cloth(S, h.j.ch, Array.from({ length: 7 }, (_, r) => [V(.09, .29 - r * .09, -.10), V(.02, .29 - r * .09, -.11)]), rb, { stiff: 10, soft: 2.5, drag: 2.4, grav: 5, up: 1, wind: 1.6 }));
  } };
}
