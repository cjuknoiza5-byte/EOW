// Skill effects: sword trails, crescent qi, falling swords, the jade dragon, debris, sparks, cracks and warnings.
import * as T from 'three';
import { clamp, lerp, sstep, merge, mat4, loft, canvasTex, rng } from './util.js';
import { NOISE, time } from './shade.js';
import { H, rockGeo, cut } from './world.js';
import { jianGeo } from './human.js';

const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), R = Math.random, UP = V(0, 1, 0), DOWN = V(0, -1, 0);
const JADE = new T.Color(.25, 1.9, 1.35), PALE = new T.Color(1.3, 2.6, 2.2), AMBER = new T.Color(3, 1.1, .25), GOLD = new T.Color(2.6, 1.7, .55), DUST = new T.Color('#cdb58c');
const NOISE_FS = 'uniform float uT; uniform sampler2D uN;';
const U = o => ({ uT: time, uN: NOISE, ...o });

class Particles {
  constructor(scene, n, add) {
    this.n = n; this.i = 0; this.add = add; this.d = Array.from({ length: n }, () => ({ life: 0, p: V(), v: V(), c: new T.Color() }));
    const g = this.g = new T.InstancedBufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const A = (k, s) => { const a = new T.InstancedBufferAttribute(new Float32Array(n * s), s); a.usage = T.DynamicDrawUsage; g.setAttribute(k, a); return a.array; };
    this.a = A('a', 4); this.b = A('b', 4); this.c = A('c', 4); g.instanceCount = 0;
    const tex = canvasTex(256, 64, c => { const G = (x, s) => { const g = c.createRadialGradient(x, 32, 0, x, 32, 31); s.forEach(([k, a]) => g.addColorStop(k, `rgba(255,255,255,${a})`)); c.fillStyle = g; c.fillRect(x - 32, 0, 64, 64); }; G(32, [[0, 1], [.25, .55], [1, 0]]); G(96, [[0, 1], [.5, 1], [1, 0]]); for (let i = 0; i < 26; i++) { const a = R() * 6.28, d = R() * 14, x = 160 + Math.cos(a) * d, y = 32 + Math.sin(a) * d, r = 7 + R() * 9, g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(255,255,255,.28)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(128, 0, 64, 64); } c.fillStyle = '#fff'; c.beginPath(); c.ellipse(224, 32, 28, 15, 0, 0, 7); c.fill(); }, false);
    this.mesh = new T.Mesh(g, new T.ShaderMaterial({ uniforms: { t: { value: tex } }, transparent: true, depthWrite: false, side: T.DoubleSide, blending: add ? T.AdditiveBlending : T.NormalBlending,
      vertexShader: `attribute vec4 a,b,c; varying vec2 v; varying vec4 k; void main(){ k=c; vec2 q=position.xy; v=vec2((q.x*.5+.5+b.w)*.25,q.y*.5+.5); vec4 m=viewMatrix*vec4(a.xyz,1.); float s=sin(b.x),o=cos(b.x); vec2 e=q*vec2(a.w*b.y,a.w*b.z); m.xy+=mat2(o,s,-s,o)*e; gl_Position=projectionMatrix*m; }`,
      fragmentShader: 'uniform sampler2D t; varying vec2 v; varying vec4 k; void main(){ float a=texture2D(t,v).a*k.a; if(a<.004) discard; gl_FragColor=vec4(k.rgb,a); }' }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = add ? 6 : 5; scene.add(this.mesh);
  }
  // kind: 0 glow, 1 disc, 2 smoke, 3 petal/leaf
  emit(p, v, o) { const q = this.d[this.i = (this.i + 1) % this.n]; q.p.copy(p); q.v.copy(v); q.c.copy(o.c); q.max = q.life = o.life; q.s0 = o.s0; q.s1 = o.s1 ?? o.s0; q.g = o.g || 0; q.dr = o.dr ?? 1; q.kind = o.kind || 0; q.al = o.a ?? 1; q.rot = R() * 6.28; q.vr = o.vr || 0; q.streak = o.streak || 0; q.flut = o.flut || 0; }
  update(dt, cam) {
    let n = 0; const { a, b, c } = this, vx = V(), M = cam.matrixWorldInverse.elements;
    for (const q of this.d) { if (q.life <= 0) continue; q.life -= dt; if (q.life <= 0) continue;
      const k = 1 - q.life / q.max; q.v.multiplyScalar(Math.exp(-q.dr * dt)); q.v.y -= q.g * dt; if (q.flut) { q.v.x += Math.sin(q.life * 4 + q.rot) * q.flut * dt; q.v.z += Math.cos(q.life * 3.3 + q.rot) * q.flut * dt; } q.p.addScaledVector(q.v, dt); q.rot += q.vr * dt;
      let sx = 1, sy = 1, rot = q.rot; if (q.streak) { const x = M[0] * q.v.x + M[4] * q.v.y + M[8] * q.v.z, y = M[1] * q.v.x + M[5] * q.v.y + M[9] * q.v.z, l = Math.hypot(x, y); rot = Math.atan2(y, x); sx = 1 + l * q.streak; sy = .55; } else if (q.kind === 3) sy = .25 + .75 * Math.abs(Math.sin(q.rot * 1.7));
      a.set([q.p.x, q.p.y, q.p.z, lerp(q.s0, q.s1, k)], n * 4); b.set([rot, sx, sy, q.kind], n * 4); c.set([q.c.r, q.c.g, q.c.b, q.al * (q.kind === 2 ? sstep(0, .12, k) * (1 - k) : Math.min(1, (1 - k) * 2.5) * Math.min(1, k * 12))], n * 4); n++; }
    this.g.instanceCount = n; for (const k of ['a', 'b', 'c']) this.g.attributes[k].needsUpdate = true;
  }
}

class Trail { // ribbon swept by a blade
  constructor(scene, color, n = 26) {
    this.n = n; this.h = []; this.on = 0; const g = this.g = new T.BufferGeometry(), idx = []; this.p = new T.BufferAttribute(new Float32Array(n * 6), 3); this.p.usage = T.DynamicDrawUsage;
    const uv = new Float32Array(n * 4); for (let i = 0; i < n; i++) { uv.set([i / (n - 1), 0, i / (n - 1), 1], i * 4); if (i < n - 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
    g.setAttribute('position', this.p); g.setAttribute('uv', new T.BufferAttribute(uv, 2)); g.setIndex(idx); this.u = U({ c: { value: color }, k: { value: 0 } });
    this.mesh = new T.Mesh(g, new T.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, vertexShader: 'varying vec2 v; void main(){v=uv; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}', fragmentShader: `${NOISE_FS} varying vec2 v; uniform vec3 c; uniform float k; void main(){ float n=texture2D(uN,vec2(v.x*.6-uT*.7,v.y*.35)).b; float a=pow(1.-v.x,1.5)*smoothstep(0.,.55,v.y)*(smoothstep(1.,.93,v.y)*.6+.4); a*=smoothstep(v.x*.9,v.x*.9+.3,n+.25); vec3 q=mix(c,vec3(2.4),smoothstep(.80,.97,v.y)*.7); gl_FragColor=vec4(q*a*k,a*k); }` })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 7; scene.add(this.mesh);
  }
  push(base, tip, active, dt) {
    this.on = active ? 1 : Math.max(0, this.on - dt * 5); this.mesh.visible = this.on > 0; const h = this.h; const nb = base.clone(), nt = tip.clone();
    if (!active && this.on <= 0) { h.length = 0; return; }
    if (h.length && active) { const o = h[0]; for (const k of [.33, .66]) h.unshift([o[0].clone().lerp(nb, k), o[1].clone().lerp(nt, k).sub(nb).setLength(lerp(o[1].distanceTo(o[0]), nt.distanceTo(nb), k)).add(nb)]); }
    h.unshift([nb, nt]); if (h.length > this.n) h.length = this.n; const a = this.p.array;
    for (let i = 0; i < this.n; i++) { const q = h[Math.min(i, h.length - 1)]; a.set([q[0].x, q[0].y, q[0].z, q[1].x, q[1].y, q[1].z], i * 6); } this.p.needsUpdate = true; this.u.k.value = this.on * .9;
  }
}

// Ground patch that follows the terrain; used for cracks, warnings and shockwaves
class Patch {
  constructor(scene, mat, n = 14) { this.n = n; const g = new T.PlaneGeometry(2, 2, n, n); g.rotateX(-Math.PI / 2); this.base = g.attributes.position.array.slice(); this.mesh = new T.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 3; scene.add(this.mesh); }
  place(x, z, sx, sz, ry, lift = .06) { const p = this.mesh.geometry.attributes.position, b = this.base, c = Math.cos(ry), s = Math.sin(ry); for (let i = 0; i < p.count; i++) { const a = b[i * 3] * sx, q = b[i * 3 + 2] * sz, wx = x + a * c + q * s, wz = z - a * s + q * c; p.setXYZ(i, wx, H(wx, wz) + lift, wz); } p.needsUpdate = true; this.mesh.visible = true; }
}
const groundVS = 'varying vec2 v; varying vec3 w; void main(){v=uv*2.-1.; w=position; vec4 m=viewMatrix*vec4(position,1.); m.z+=.04; gl_Position=projectionMatrix*m;}';
const groundMat = (u, fs, add) => new T.ShaderMaterial({ uniforms: U(u), transparent: true, depthWrite: false, blending: add ? T.AdditiveBlending : T.NormalBlending, vertexShader: groundVS, fragmentShader: `${NOISE_FS} varying vec2 v; varying vec3 w; ${fs}` });

function crackTex() {
  return canvasTex(512, 512, (c, w) => { const r = rng(17); c.fillStyle = '#000'; c.fillRect(0, 0, w, w); c.lineCap = 'round'; const go = (x, y, a, l, t) => { if (t < .8 || l < 8) return; let X = x, Y = y; for (let i = 0; i < 5; i++) { a += (r() - .5) * .8; const nx = X + Math.cos(a) * l * .25, ny = Y + Math.sin(a) * l * .25; c.strokeStyle = `rgba(255,255,255,${clamp(t / 7, .25, 1)})`; c.lineWidth = t; c.beginPath(); c.moveTo(X, Y); c.lineTo(nx, ny); c.stroke(); X = nx; Y = ny; t *= .88; if (r() < .5) go(X, Y, a + (r() < .5 ? -1 : 1) * (.6 + r() * .6), l * .55, t * .6); } }; for (let i = 0; i < 11; i++) go(256, 256, i / 11 * 6.28 + r() * .3, 200 + r() * 40, 9); }, false);
}

export class FX {
  constructor(scene, mobile) {
    this.s = scene; this.jobs = []; this.shake = 0; this.qi = 0; this.slow = 0; this.cam = null;
    this.glow = new Particles(scene, mobile ? 700 : 1100, true); this.dust = new Particles(scene, mobile ? 420 : 700, false);
    this.trail = new Trail(scene, new T.Color(.35, 1.7, 1.45));
    this.foeTrails = Array.from({ length: 4 }, () => new Trail(scene, new T.Color(1.5, .55, .2), 18));
    this.light = new T.PointLight('#6affd8', 0, 16, 1.6); scene.add(this.light);
    // debris
    this.dbN = mobile ? 90 : 150; this.dbG = rockGeo(7, { cuts: 12, detail: 1 }); this.db = new T.InstancedMesh(this.dbG, new T.MeshStandardMaterial({ roughness: .95, color: '#a08d6e' }), this.dbN); this.db.frustumCulled = false; this.db.castShadow = true; scene.add(this.db);
    this.dbs = Array.from({ length: this.dbN }, () => ({ life: 0, p: V(), v: V(), r: new T.Euler(), w: V(), s: 0 })); this.dbi = 0; const O = new T.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < this.dbN; i++) this.db.setMatrixAt(i, O);
    // rising stone shards with glowing veins
    const sh = this.shG = rockGeo(31, { cuts: 14, detail: 3, sx: .42, sy: 1.25, sz: .3 }); this.shN = 44; const shm = new T.MeshStandardMaterial({ color: '#8d8371', roughness: .9 }); this.shU = U({});
    shm.onBeforeCompile = s => { Object.assign(s.uniforms, this.shU); s.vertexShader = 'varying vec3 vL; varying vec3 vC2;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vL=position+instanceMatrix[3].xyz*.3;\n vC2=instanceColor;').replace('#include <color_vertex>', ''); s.fragmentShader = 'varying vec3 vL; varying vec3 vC2; uniform float uT; uniform sampler2D uN;\n' + s.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.rgb*=.6+.6*texture2D(uN,vL.xy*.6+vL.z).b;').replace('#include <emissivemap_fragment>', 'float q=texture2D(uN,vL.xy*.28+vL.zz*.3).g; float l=1.-smoothstep(0.,.045,abs(q-.5)); totalEmissiveRadiance+=vC2*(l*3.+.05);'); };
    this.sh = new T.InstancedMesh(sh, shm, this.shN); this.sh.frustumCulled = false; this.sh.castShadow = true; for (let i = 0; i < this.shN; i++) { this.sh.setMatrixAt(i, O); this.sh.setColorAt(i, JADE); } scene.add(this.sh); this.shs = Array.from({ length: this.shN }, () => ({ t: 9, life: 1 })); this.shi = 0;
    // ground patches
    const ct = crackTex(); this.cracks = Array.from({ length: 7 }, () => { const u = { t: { value: ct }, k: { value: 0 }, h: { value: 0 }, c: { value: JADE.clone() } }; const q = new Patch(scene, groundMat(u, 'uniform sampler2D t; uniform float k,h; uniform vec3 c; void main(){ float r=length(v); float m=texture2D(t,v*.5+.5).r; float n=texture2D(uN,w.xz*.3).g; float s=smoothstep(1.,.2,r+n*.35)*.55; float a=max(s,m)*k*smoothstep(1.,.8,r); vec3 q=mix(vec3(.05,.035,.02),c*2.2,m*h); gl_FragColor=vec4(q,a); }')); q.u = u; return q; }); this.ci = 0;
    this.waves = Array.from({ length: 6 }, () => { const u = { k: { value: 0 }, c: { value: JADE.clone() } }; const q = new Patch(scene, groundMat(u, 'uniform float k; uniform vec3 c; void main(){ float r=length(v); float n=texture2D(uN,vec2(atan(v.y,v.x)*.955,r*.4-k*.5)).b; float a=smoothstep(k-.38,k,r)*smoothstep(k+.02,k-.01,r)*(1.-k*k); a*=.45+n; gl_FragColor=vec4(c*a*1.5,a); }', true), 22); q.u = u; return q; }); this.wi = 0;
    this.warns = Array.from({ length: 5 }, () => { const u = { k: { value: 0 }, line: { value: 0 } }; const q = new Patch(scene, groundMat(u, 'uniform float k,line; void main(){ float r=line>.5?max(abs(v.x),abs(v.y)):length(v); if(r>1.) discard; float f=line>.5?step(v.y*.5+.5,k):step(r,k); float e=smoothstep(.93,.97,r); float n=texture2D(uN,w.xz*.25+uT*.1).b; gl_FragColor=vec4(vec3(1.1,.13,.05)*(1.+e),(.17+f*.25)*(.7+.6*n)+e*.75); }')); q.u = u; return q; });
    this.buildCrescents(); this.buildSwords(); this.buildDragon();
  }
  after(t, fn) { this.jobs.push({ t: 0, at: t, fn }); }
  run(dur, step, end) { this.jobs.push({ t: 0, dur, step, end }); }

  sparks(p, n, c = PALE, sp = 7, o = {}) { const v = V(); for (let i = 0; i < n; i++) { v.set(R() - .5, R() * .8 - .1, R() - .5).normalize().multiplyScalar(sp * (.35 + R())); if (o.dir) v.addScaledVector(o.dir, sp * .7); this.glow.emit(p, v, { c, life: .22 + R() * .35, s0: .05 + R() * .04, s1: .01, g: 9, dr: 2.5, streak: .16, ...o.p }); } }
  flare(p, s, c = PALE, life = .16) { this.glow.emit(p, V(), { c, life, s0: s * .5, s1: s, a: .5 }); }
  smoke(p, n, spread = 1, s = .9, c = DUST, up = 1.2) { const v = V(), q = V(); for (let i = 0; i < n; i++) { const a = R() * 6.28, d = R() * spread; q.set(p.x + Math.cos(a) * d, 0, p.z + Math.sin(a) * d); q.y = H(q.x, q.z) + .15 + R() * .3; v.set(Math.cos(a) * spread * 1.6, up * (.4 + R()), Math.sin(a) * spread * 1.6); this.dust.emit(q, v, { c, life: .8 + R() * .8, s0: s * .5, s1: s * (1.6 + R()), a: .42, dr: 2.6, kind: 2, vr: (R() - .5) }); } }
  chaff(p, n, spread = 1, power = 5) { const v = V(), cs = this._cs ||= ['#e9b843', '#f6d572', '#a8b93e', '#e2622a', '#f4a6bb'].map(c => new T.Color(c)); for (let i = 0; i < n; i++) { const a = R() * 6.28; v.set(Math.cos(a) * power * R(), power * (.5 + R() * .8), Math.sin(a) * power * R()); this.dust.emit(V(p.x + (R() - .5) * spread * 2, p.y + R() * .6, p.z + (R() - .5) * spread * 2), v, { c: cs[R() * 5 | 0], life: 1.2 + R() * 1.3, s0: .05 + R() * .06, kind: 3, g: 5, dr: 1.6, vr: 4 + R() * 6, flut: 7 }); } }
  debris(p, n, power = 6, size = .16, dir) { for (let i = 0; i < n; i++) { const q = this.dbs[this.dbi = (this.dbi + 1) % this.dbN], a = R() * 6.28; q.life = 1.5 + R() * 1.2; q.p.set(p.x + Math.cos(a) * R() * .8, H(p.x, p.z) + .1, p.z + Math.sin(a) * R() * .8); q.v.set(Math.cos(a) * power * .55 * R(), power * (.55 + R() * .8), Math.sin(a) * power * .55 * R()); if (dir) q.v.addScaledVector(dir, power * .5); q.w.set(R() * 12 - 6, R() * 12 - 6, R() * 12 - 6); q.s = size * (.35 + R() ** 2 * 1.5); } }
  shard(x, z, h, lean, ang, c = JADE, life = 1.3) { const q = this.shs[this.shi = (this.shi + 1) % this.shN]; Object.assign(q, { t: 0, life, x, z, h, lean, ang, y: H(x, z), tw: R() * 6 }); this.sh.setColorAt(this.shi, c); this.sh.instanceColor.needsUpdate = true; }
  crack(x, z, r, c = JADE, life = 5) { const q = this.cracks[this.ci = (this.ci + 1) % this.cracks.length], id = q.id = (q.id || 0) + 1; q.place(x, z, r, r, R() * 6.28, .035 + this.ci * .004); q.u.c.value.copy(c); this.run(life, k => { if (q.id !== id) return; q.u.k.value = 1 - sstep(.65, 1, k); q.u.h.value = (1 - sstep(.05, .6, k)) * .95; }, () => { if (q.id === id) q.mesh.visible = false; }); }
  wave(x, z, r, c = JADE, dur = .6) { const q = this.waves[this.wi = (this.wi + 1) % this.waves.length], id = q.id = (q.id || 0) + 1; q.place(x, z, r, r, 0, .12); q.u.c.value.copy(c); this.run(dur, k => { if (q.id === id) q.u.k.value = 1 - (1 - k) ** 2; }, () => { if (q.id === id) q.mesh.visible = false; }); }
  warn(x, z, sx, sz, ry, dur, line = 0) { const q = this.warns.find(w => !w.mesh.visible) || this.warns[0]; q.place(x, z, sx, sz, ry, .09); q.u.line.value = line; this.run(dur, k => q.u.k.value = k, () => q.mesh.visible = false); }
  light1(p, c, i, dur = .35) { this.light.position.copy(p); this.light.color.copy(c).multiplyScalar(.5); this.run(dur, k => this.light.intensity = i * (1 - k) ** 2, () => this.light.intensity = 0); }
  impact(p, big = 1, c = JADE) { this.flare(p, .7 * Math.min(big, 1.3), PALE, .1); this.sparks(p, 12 * big | 0, c === JADE ? PALE : AMBER, 6 + 2 * big); this.shake = Math.max(this.shake, .10 * big); }
  burst(x, z, r, c = JADE) { const p = V(x, H(x, z) + .4, z); this.crack(x, z, r * 1.1, c); this.wave(x, z, r * 1.7, c); this.smoke(p, 14, r * .7, 1.3); this.debris(p, 16, 7, .2); this.chaff(p, 20, r * .6, 6); this.sparks(p, 26, c === JADE ? PALE : AMBER, 10); this.flare(p, r * .8, c, .2); cut(x, z, r * .9); this.shake = Math.max(this.shake, .3); this.light1(p.setY(p.y + 1), c, 60); }

  buildCrescents() {
    const n = 56, m = 8, pos = [], uv = [], idx = []; for (let i = 0; i <= n; i++) { const u = i / n, a = (u - .5) * 2.75, w = Math.sin(Math.PI * u) ** .8; for (let j = 0; j <= m; j++) { const v = j / m, r = 1 - (1 - v) * .40 * w; pos.push(Math.sin(a) * r, (Math.sin(v * Math.PI) * .10) * w, Math.cos(a) * r - .72); uv.push(u, v); } }
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j, b = a + m + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    this.cres = Array.from({ length: 4 }, () => { const u = U({ k: { value: 1 }, c: { value: JADE.clone() } }); const o = new T.Mesh(g, new T.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, vertexShader: `${NOISE_FS} varying vec2 v; varying vec3 n,e; void main(){ v=uv; vec3 p=position; float q=texture2D(uN,vec2(uv.x*.9,uT*.6)).b-.5; p+=normal*q*.09*uv.y; p.z+=q*.1*(1.-uv.y); vec4 m=modelViewMatrix*vec4(p,1.); n=normalMatrix*normal; e=-m.xyz; gl_Position=projectionMatrix*m; }`, fragmentShader: `${NOISE_FS} varying vec2 v; varying vec3 n,e; uniform float k; uniform vec3 c; void main(){ float f=texture2D(uN,vec2(v.x*1.3,v.y*.35+uT*1.1)).b, g=texture2D(uN,vec2(v.x*2.6+uT*.2,v.y*.6+uT*1.7)).g; float veins=1.-smoothstep(0.,.10,abs(f-.5)); float edge=smoothstep(.72,.98,v.y); float body=smoothstep(0.,.5,v.y)*smoothstep(0.,.08,v.x)*smoothstep(1.,.92,v.x); float er=smoothstep(k-.15,k+.05,.35+g*.7+edge*.2); float fr=pow(1.-abs(dot(normalize(n),normalize(e))),2.); vec3 q=c*(.22+.5*g+1.5*veins*v.y+fr*.7)+vec3(1.5,2.4,2.1)*edge*edge*1.4; float a=body*er; gl_FragColor=vec4(q*a,a*(.55+.35*edge)); }` })); o.visible = false; o.frustumCulled = false; o.renderOrder = 7; o.u = u; this.s.add(o); return o; });
  }
  // Moon-crescent wave: tears along the ground, mowing the field and lifting slabs
  crescent(from, yaw, { len = 13, size = 2.6, tilt = .5, dur = .62, onStep, c = JADE, ground = true } = {}) {
    const o = this.cres.find(x => !x.visible) || this.cres[0], d = V(Math.sin(yaw), 0, Math.cos(yaw)); o.visible = true; o.rotation.set(0, yaw, tilt, 'YXZ'); o.u.c.value.copy(c); let last = 0;
    this.run(dur, k => { const s = (1 - (1 - k) ** 1.6) * len, x = from.x + d.x * s, z = from.z + d.z * s; o.position.set(x, H(x, z) + .95, z); o.scale.setScalar(size * (.55 + .6 * sstep(0, .35, k))); o.u.k.value = sstep(.6, 1, k) * 1.2 - .1; this.light.position.copy(o.position); this.light.color.setRGB(.3, 1, .8); this.light.intensity = 30 * (1 - k);
      while (last < s) { last += .75; const px = from.x + d.x * last, pz = from.z + d.z * last, w = size * .75; cut(px, pz, w); if (ground && last > 1.2) { const side = R() < .5 ? -1 : 1, off = side * (.45 + R() * .7) * size * .45, sx = px + d.z * off, sz = pz - d.x * off; this.shard(sx, sz, .55 + R() * .75, .5 + R() * .4, yaw + side * (.6 + R() * .5), c, .9 + R() * .5); const p = V(px, H(px, pz) + .2, pz); this.smoke(p, 2, .8, .9); this.debris(p, 2, 5, .15, d); this.chaff(p, 5, 1, 4.5); if ((last / .75 | 0) % 5 === 2) this.crack(px, pz, size * .85, c, 3.5); } onStep?.(px, pz, w); } }, () => { o.visible = false; this.light.intensity = 0; });
  }

  buildSwords() {
    const g = merge([{ g: jianGeo(1.5), m: mat4(0, 0, 0, 0, 0, 0, 1.9, 1, 1.9) }, { g: loft([[.03, .02, .02], [0, .13, .03], [-.05, .03, .03]], 8) }, { g: new T.CylinderGeometry(.022, .022, .3, 6), m: mat4(0, .17, 0) }]); this.swN = 26;
    this.sw = new T.InstancedMesh(g, new T.ShaderMaterial({ uniforms: U({}), transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, vertexShader: 'varying vec3 n,e,l; varying float a; void main(){ l=position; a=instanceColor.r; vec4 m=modelViewMatrix*instanceMatrix*vec4(position,1.); n=normalMatrix*mat3(instanceMatrix)*normal; e=-m.xyz; gl_Position=projectionMatrix*m; }', fragmentShader: `${NOISE_FS} varying vec3 n,e,l; varying float a; void main(){ float f=pow(1.-abs(dot(normalize(n),normalize(e))),1.5); float s=texture2D(uN,vec2(l.x*2.,l.y*.4+uT*.8)).b; vec3 c=vec3(.25,1.25,1.)*(.55+s)+vec3(1.4,2.1,1.9)*f; gl_FragColor=vec4(c*a,a*.55); }` }), this.swN);
    this.sw.setColorAt(0, JADE); this.sw.frustumCulled = false; this.sw.visible = false; this.sw.renderOrder = 7; this.s.add(this.sw); this.sws = [];
  }
  // Ten thousand swords: blades rise behind the hero, turn toward the target circle and fall one by one
  swordRain(from, yaw, aim, radius, onHit) { // aim() returns where the fight is right now
    const target = aim().clone();
    this.sw.visible = true; const N = this.swN, back = V(-Math.sin(yaw), 0, -Math.cos(yaw)), side = V(Math.cos(yaw), 0, -Math.sin(yaw)); const m = new T.Matrix4(), q = new T.Quaternion(), q2 = new T.Quaternion(), one = V(1, 1, 1), col = new T.Color();
    const S = Array.from({ length: N }, (_, i) => { const u = i / (N - 1) - .5, ring = i % 2, a = u * 3.0, rr = 2.3 + ring * .8, h = V().copy(from).addScaledVector(back, 1.0 + ring * .5).addScaledVector(side, Math.sin(a) * rr); h.y = from.y + 1.6 + Math.cos(a) * rr * .85; const b = R() * 6.28, d = Math.sqrt(R()) * radius, e = V(target.x + Math.cos(b) * d, 0, target.z + Math.sin(b) * d); e.y = H(e.x, e.z) + .95; return { h, e, up: V(e.x + (R() - .5) * 2, e.y + 8 + R() * 2, e.z + (R() - .5) * 2), fall: 1.05 + i * .035 + R() * .04, hit: 0, ox: Math.cos(b) * d, oz: Math.sin(b) * d, tilt: (R() - .5) * .35 }; });
    this.warnJade(target, radius, 1.1);
    this.run(3.1, (k, dt) => { const t = k * 3.1; S.forEach((s, i) => { const p = V(); let al = 1; const born = i * .012;
      if (t < s.fall - .42) { const r = sstep(born, born + .4, t); p.copy(s.h); p.y -= (1 - r) * 1.6; p.y += Math.sin(t * 5 + i) * .05; al = r; q.setFromUnitVectors(DOWN, UP); q2.setFromAxisAngle(back, (i / (N - 1) - .5) * 1.5); q.premultiply(q2); }
      else if (t < s.fall) { if (!s.aimed) { s.aimed = 1; target.copy(aim()); s.e.set(target.x + s.ox, 0, target.z + s.oz); s.e.y = H(s.e.x, s.e.z) + .95; s.up.set(s.e.x + (R() - .5) * 2, s.e.y + 8 + R() * 2, s.e.z + (R() - .5) * 2); } const r = sstep(0, 1, (t - s.fall + .42) / .42); p.lerpVectors(s.h, s.up, r); p.y += Math.sin(r * Math.PI) * 2; q.setFromUnitVectors(DOWN, V().subVectors(s.e, s.up).normalize().lerp(UP, 1 - r).normalize()); }
      else { const r = clamp((t - s.fall) / .13); p.lerpVectors(s.up, s.e, r); q.setFromUnitVectors(DOWN, V().subVectors(s.e, s.up).normalize()); if (r >= 1 && !s.hit) { s.hit = 1; const g = V(s.e.x, s.e.y - .8, s.e.z); this.sparks(g, 6, PALE, 6); this.smoke(g, 2, .5, .8); this.debris(g, 2, 4.5, .12); this.chaff(g, 4, .5, 4); this.flare(g, .9); cut(g.x, g.z, .9); this.shake = Math.max(this.shake, .11); if (i % 7 === 0) this.crack(g.x, g.z, 1.5, JADE, 3); onHit?.(g, 1.5, 0); } if (r < 1) this.glow.emit(p, V(0, 3, 0), { c: JADE, life: .22, s0: .3, s1: .05, a: .6 }); al = 1 - sstep(2.65, 3.05, t); }
      m.compose(p, q, one); this.sw.setMatrixAt(i, m); this.sw.setColorAt(i, col.setRGB(al, al, al)); }); this.sw.instanceMatrix.needsUpdate = this.sw.instanceColor.needsUpdate = true;
      if (t > 2.35 && !S.done) { S.done = 1; this.burst(target.x, target.z, radius); this.qi = .7; onHit?.(target, radius + .8, 1); } }, () => this.sw.visible = false);
  }
  warnJade(p, r, dur) { this.wave(p.x, p.z, r, JADE, dur); }

  buildDragon() {
    const L = this.dL = 110, S = this.dS = 14, g = this.dg = new T.BufferGeometry(), n = (L + 1) * (S + 1) + (L + 1) * 2, idx = [], uv = new Float32Array(n * 2); this.dp = new T.BufferAttribute(new Float32Array(n * 3), 3); this.dn = new T.BufferAttribute(new Float32Array(n * 3), 3); this.dp.usage = this.dn.usage = T.DynamicDrawUsage;
    for (let i = 0; i <= L; i++) for (let j = 0; j <= S; j++) { uv.set([i / L, j / S], (i * (S + 1) + j) * 2); if (i < L && j < S) { const a = i * (S + 1) + j, b = a + S + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); } }
    const f = this.dF = (L + 1) * (S + 1); for (let i = 0; i <= L; i++) { uv.set([i / L, 2, i / L, 3], (f + i * 2) * 2); if (i < L) { const a = f + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
    g.setAttribute('position', this.dp); g.setAttribute('normal', this.dn); g.setAttribute('uv', new T.BufferAttribute(uv, 2)); g.setIndex(idx);
    const fs = `${NOISE_FS} varying vec2 v; varying vec3 n,e; uniform float k,head; void main(){ vec3 N=normalize(n),E=normalize(e); if(dot(N,E)<0.) N=-N; float fr=pow(1.-dot(N,E),2.2); vec3 c; float a=1.;
      if(head>.5){ float s=texture2D(uN,v*3.).b; c=mix(vec3(.03,.34,.27),vec3(.10,.85,.62),s)*(.5+.6*max(N.y,0.)); }
      else if(v.y>1.5){ float s=v.y-2.; float spk=abs(fract(v.x*46.)-.5)*2.; if(s>.35+.65*spk) discard; c=mix(vec3(.9,.62,.18),vec3(2.2,1.7,.7),s); }
      else { vec2 p=vec2(v.x*120.,v.y*16.); p.y+=mod(floor(p.x),2.)*.5; vec2 q=fract(p)-.5; float sc=length(q*vec2(.8,1.)+vec2(.28,0.)); float rim=smoothstep(.45,.75,sc); float belly=smoothstep(.13,.06,abs(v.y-.5)); c=mix(vec3(.03,.42,.33),vec3(.12,1.05,.75),1.-rim)*(.45+.7*max(N.y,0.)); c+=vec3(.2,1.4,1.05)*rim*.35; c=mix(c,vec3(.95,.86,.5)*(.55+.35*step(.5,fract(v.x*90.))),belly); }
      float fl=texture2D(uN,vec2(v.x*2.-uT*.9,v.y*.5+uT*.2)).b; c+=vec3(.25,1.6,1.25)*fr*1.5+vec3(.2,1.2,.9)*smoothstep(.62,.8,fl)*.8;
      float t=v.x*(1.-head); float gd=fract(52.98*fract(dot(floor(gl_FragCoord.xy),vec2(.06711,.00584)))); if(gd>k*(1.-smoothstep(.86,1.,t)*.9)) discard; gl_FragColor=vec4(c,1.); }`;
    this.dU = U({ k: { value: 0 }, head: { value: 0 } }); this.dH = U({ k: this.dU.k, head: { value: 1 } }); const mt = u => new T.ShaderMaterial({ uniforms: u, side: T.DoubleSide, vertexShader: 'varying vec2 v; varying vec3 n,e; void main(){ v=uv; vec4 m=modelViewMatrix*vec4(position,1.); n=normalMatrix*normal; e=-m.xyz; gl_Position=projectionMatrix*m; }', fragmentShader: fs });
    this.dm = new T.Mesh(g, mt(this.dU)); this.dm.frustumCulled = false; this.dm.castShadow = true;
    // head, looking along +z
    const horn = s => new T.TubeGeometry(new T.CatmullRomCurve3([V(s * .16, .2, -.1), V(s * .28, .48, -.4), V(s * .26, .66, -.85), V(s * .38, .95, -1.15)]), 14, .05, 6), br = s => new T.TubeGeometry(new T.CatmullRomCurve3([V(s * .27, .6, -.6), V(s * .5, .72, -.75), V(s * .58, .95, -.8)]), 8, .032, 5), whisk = s => new T.TubeGeometry(new T.CatmullRomCurve3([V(s * .17, .02, .95), V(s * .6, .16, 1.0), V(s * .95, -.05, .5), V(s * 1.1, .1, -.3), V(s * 1.4, 0, -1.1)]), 22, .018, 5);
    const X = Math.PI / 2, skull = merge([{ g: loft([[1.1, .10, .07, 0, -.10], [.98, .19, .12, 0, -.10], [.7, .17, .12, 0, -.08], [.4, .24, .18, 0, -.10], [.1, .34, .28, 0, -.03], [-.2, .36, .33], [-.5, .30, .30]], 18), m: mat4(0, 0, 0, X) }, ...[-1, 1].flatMap(s => [{ g: new T.SphereGeometry(.13, 10, 8), m: mat4(s * .19, .22, .3, 0, 0, s * -.4, 1, .6, 1.6) }, { g: new T.SphereGeometry(.07, 8, 8), m: mat4(s * .09, .17, .98) }])]);
    const jaw = merge([{ g: loft([[.92, .08, .04, 0, .08], [.7, .13, .06, 0, .06], [.3, .20, .08, 0, .03], [-.1, .24, .1]], 14), m: mat4(0, 0, 0, X) }]); const hm = mt(this.dH), gold = new T.MeshBasicMaterial({ color: new T.Color(1.5, 1.05, .35) }), eye = new T.MeshBasicMaterial({ color: new T.Color(6, 4, 1) }), white = new T.MeshBasicMaterial({ color: '#fff3d0' });
    const D = this.dh = new T.Group(); D.add(new T.Mesh(skull, hm)); const J = this.dj = new T.Mesh(jaw, hm); J.position.set(0, -.2, .0); J.rotation.x = .42; D.add(J);
    D.add(new T.Mesh(merge([horn(1), horn(-1), br(1), br(-1), whisk(1), whisk(-1)].map(g => ({ g }))), gold)); D.add(new T.Mesh(merge([-1, 1].map(s => ({ g: new T.SphereGeometry(.055, 8, 8), m: mat4(s * .24, .17, .38) }))), eye));
    const teeth = []; for (const s of [-1, 1]) for (let i = 0; i < 6; i++) teeth.push({ g: new T.ConeGeometry(.026, i === 5 ? .22 : .11, 5), m: mat4(s * (.17 - i * .006), .0 - (i === 5 ? .04 : 0), .4 + i * .11, Math.PI) }); D.add(new T.Mesh(merge(teeth), white));
    const mane = []; for (let i = 0; i < 34; i++) { const a = -2.3 + i / 33 * 4.6, r = .3, c = V(Math.sin(a) * r, Math.cos(a) * r, -.35), l = .6 + (i * 7 % 5) * .14; mane.push({ g: new T.ConeGeometry(.055, l, 5), m: mat4(c.x * 1.35, c.y * 1.35, -.4 - l * .35).multiply(new T.Matrix4().makeRotationFromQuaternion(new T.Quaternion().setFromUnitVectors(UP, V(Math.sin(a) * .55, Math.cos(a) * .55, -1).normalize()))) }); } D.add(new T.Mesh(merge(mane), gold));
    D.scale.setScalar(1.25); this.dg0 = new T.Group(); this.dg0.add(this.dm, D); this.dg0.visible = false; this.s.add(this.dg0);
  }
  skinDragon(path, headD, rad) {  // path(d) gives a point d metres along the flight; the body trails behind the head
    const { dL: L, dS: S, dF: F } = this, P = this.dp.array, Nn = this.dn.array, len = 13, p = V(), a = V(), b = V(), t = V(), u = V(), w = V(), up = this._up ||= V(); up.set(0, 1, 0);
    for (let i = 0; i <= L; i++) { const k = i / L, d = headD - k * len; path(d, p); path(d + .08, a); path(d - .08, b); t.subVectors(a, b).normalize(); u.crossVectors(up, t).normalize(); w.crossVectors(t, u); up.copy(w).lerp(UP, .06).normalize();
      const r = rad * (k < .08 ? lerp(.72, 1, k / .08) : 1) * (1 - .88 * sstep(.35, 1, k)); for (let j = 0; j <= S; j++) { const q = j / S * 6.2832, x = Math.sin(q), y = Math.cos(q), o = (i * (S + 1) + j) * 3; for (let c = 0; c < 3; c++) { const N = u.getComponent(c) * x + w.getComponent(c) * y; P[o + c] = p.getComponent(c) + N * r; Nn[o + c] = N; } }
      const o = (F + i * 2) * 3; for (let c = 0; c < 3; c++) { P[o + c] = p.getComponent(c) + w.getComponent(c) * r * .92; P[o + 3 + c] = p.getComponent(c) + w.getComponent(c) * r * 1.95 - t.getComponent(c) * r * .5; Nn[o + c] = Nn[o + 3 + c] = u.getComponent(c); }
      if (i === 0) { this.dh.position.copy(p).addScaledVector(t, .35); this.dh.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(u.clone(), w.clone(), t.clone())); } }
    this.dp.needsUpdate = this.dn.needsUpdate = true;
  }
  // Jade dragon: coils up around the hero, soars, then dives into the target
  dragon(from, yaw, target, onHit) {
    const f = V(Math.sin(yaw), 0, Math.cos(yaw)), s = V(f.z, 0, -f.x), pts = [], add = (a, r, h, fw = 0) => pts.push(V(from.x, from.y + h, from.z).addScaledVector(f, Math.cos(a) * r + fw).addScaledVector(s, Math.sin(a) * r));
    for (let i = 0; i < 6; i++) add(-9 + i * .3, 1.2, -6 + i); for (let i = 0; i <= 20; i++) { const a = -7.5 + i * .52; add(a, 1.5 + i * .075, .3 + i * .24); }
    const tp = V(target.x, H(target.x, target.z), target.z), hi = V(from.x, from.y + 7.6, from.z).addScaledVector(s, -2.5).lerp(tp.clone().setY(from.y + 7.8), .35); pts.push(hi, tp.clone().addScaledVector(f, -2.6).setY(tp.y + 7.4), tp.clone().addScaledVector(f, -.6).setY(tp.y + 3.6)); const e = tp.clone(); pts.push(e); for (let i = 1; i < 9; i++) pts.push(e.clone().addScaledVector(f, i * .25).setY(e.y - i * 1.7));
    const curve = new T.CatmullRomCurve3(pts, false, 'centripetal'); curve.arcLengthDivisions = 400; const total = curve.getLength(), hitD = total * (() => { let k = 0; for (let i = 0; i < 400; i++) { const p = curve.getPointAt(i / 400); if (i > 200 && p.y < tp.y + .3) { k = i / 400; break; } } return k; })();
    const path = (d, o) => curve.getPointAt(clamp(d / total, .0001, .9999), o), dur = 3.2, start = 6.5; this.dg0.visible = true; let hit = 0, em = 0; this.qi = .35;
    this.wave(from.x, from.z, 5, JADE, .8); this.crack(from.x, from.z, 2.6, JADE, 4); this.smoke(from, 14, 1.6, 1.2); this.chaff(from, 26, 1.8, 6); this.shake = .25;
    this.run(dur, (k, dt) => { const t = k * dur, d = start + (hitD - start) * sstep(0, 1, Math.min(t / 1.95, 1)) ** 1.12 + Math.max(0, t - 1.95) * 13; this.dU.k.value = sstep(0, .25, t) * (1 - sstep(2.5, 3.15, t)); this.skinDragon(path, Math.min(d, total - .2), .46); this.dh.visible = d < hitD + 1; const hp = this.dh.position; this.light.position.copy(hp); this.light.color.setRGB(.35, 1, .8); this.light.intensity = 55 * this.dU.k.value;
      for (em += dt * 90; em > 1; em--) { const q = path(d - R() * 12, V()); if (q.y > H(q.x, q.z)) { q.x += (R() - .5) * 1.2; q.y += (R() - .5) * 1.2; q.z += (R() - .5) * 1.2; this.glow.emit(q, V((R() - .5) * 2, R() * 1.5, (R() - .5) * 2), { c: R() < .3 ? GOLD : JADE, life: .5 + R() * .5, s0: .08 + R() * .1, s1: .01 }); } }
      if (!hit && d >= hitD) { hit = 1; this.burst(tp.x, tp.z, 4.6); this.crack(tp.x, tp.z, 6.5, JADE, 6); this.debris(tp, 34, 11, .3); this.smoke(tp, 18, 3, 2, DUST, 3); for (let i = 0; i < 15; i++) { const a = i / 15 * 6.28 + R() * .2, r = 2.1 + (i % 3) * 1.0; this.after(.02 * (i % 5), () => this.shard(tp.x + Math.cos(a) * r, tp.z + Math.sin(a) * r, 1.2 + R() * 1.1, .55, Math.PI / 2 - a, JADE, 1.9)); } cut(tp.x, tp.z, 5.5); this.shake = .8; this.qi = 1.4; this.slow = .35; onHit?.(tp, 5.6); } }, () => { this.dg0.visible = false; this.light.intensity = 0; });
  }
  update(dt, cam, focus) {
    for (let i = this.jobs.length - 1; i >= 0; i--) { const j = this.jobs[i]; j.t += dt; if (j.fn) { if (j.t >= j.at) { this.jobs.splice(i, 1); j.fn(); } } else { j.step(Math.min(j.t / j.dur, 1), dt); if (j.t >= j.dur) { this.jobs.splice(this.jobs.indexOf(j), 1); j.end?.(); } } }
    // ambient petals and sunlit motes
    if (focus) { this.amb = (this.amb || 0) + dt * 16; while (this.amb > 1) { this.amb--; const p = V(focus.x + (R() - .5) * 30, focus.y + .3 + R() * 6, focus.z + (R() - .3) * 28); if (R() < .45) this.dust.emit(p, V(.9, -.35, .6), { c: (this._pt ||= ['#f7b4c4', '#ffd8dd', '#ee7a35', '#ffcf55'].map(c => new T.Color(c)))[R() * 4 | 0], life: 5, s0: .045 + R() * .035, kind: 3, g: .12, dr: .2, vr: 2 + R() * 2, flut: 1.6 }); else this.glow.emit(p, V(.25, .1, .15), { c: (this._mt ||= new T.Color(1.5, 1.15, .55)), life: 4, s0: .022 + R() * .02, a: .55, dr: .1, flut: .5 }); } }
    this.glow.update(dt, cam); this.dust.update(dt, cam);
    const m = this._m ||= new T.Matrix4(), q = this._q ||= new T.Quaternion(), s = this._s ||= V(), e = this._e ||= new T.Euler(), p = this._p ||= V();
    this.dbs.forEach((d, i) => { if (d.life < -1) return; d.life -= dt; d.v.y -= 17 * dt; d.p.addScaledVector(d.v, dt); const g = H(d.p.x, d.p.z) + d.s * .4; if (d.p.y < g) { d.p.y = g; d.v.y *= -.35; d.v.x *= .6; d.v.z *= .6; d.w.multiplyScalar(.5); } d.r.x += d.w.x * dt; d.r.y += d.w.y * dt; const k = d.s * clamp(d.life * 3); if (d.life <= 0) d.life = -2; m.compose(d.p, q.setFromEuler(d.r), s.setScalar(k)); this.db.setMatrixAt(i, m); }); this.db.instanceMatrix.needsUpdate = true;
    this.shs.forEach((d, i) => { if (d.t > 5) return; d.t += dt; const k = d.t / d.life, up = k >= 1 ? 0 : sstep(0, .1, k) * (1 - sstep(.72, 1, k)); e.set(d.lean, d.ang, 0, 'YXZ'); q.setFromEuler(e); p.set(d.x, d.y - d.h * 1.3 * (1 - up) + d.h * .35, d.z); m.compose(p, q, s.setScalar(up > 0 ? d.h : 0)); this.sh.setMatrixAt(i, m); if (k >= 1) d.t = 9; }); this.sh.instanceMatrix.needsUpdate = true;
    this.shake *= Math.exp(-6.5 * dt); this.qi *= Math.exp(-3.2 * dt);
  }
  clear() { this.jobs.length = 0; for (const o of [...this.cres, ...this.cracks.map(c => c.mesh), ...this.waves.map(c => c.mesh), ...this.warns.map(c => c.mesh)]) o.visible = false; this.sw.visible = this.dg0.visible = false; this.light.intensity = 0; }
}
export { JADE, AMBER, PALE, GOLD };
