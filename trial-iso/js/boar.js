// Quilled boar: the field monster. All boars share one set of geometry.
import * as T from 'three';
import { merge, mat4, loft, rng, damp, clamp } from './util.js';
import { FADE_GLSL } from './shade.js';

let parts;
function build() {
  const r = rng(3), X = Math.PI / 2, br = '#7a5233', dk = '#3b281b', lt = '#a57a50', cream = '#ecd9ae', cone = new T.ConeGeometry(.022, 1, 4); cone.translate(0, .5, 0);
  const tube = (rings, c, m) => ({ g: loft(rings, 18), m, c }), UP = new T.Vector3(0, 1, 0), q = new T.Quaternion(), d = new T.Vector3();
  const body = [tube([[.62, .22, .24], [.45, .33, .36], [.1, .40, .43], [-.3, .38, .40], [-.6, .27, .30], [-.72, .12, .14]], br, mat4(0, 0, 0, X)), tube([[.5, .2, .1], [0, .3, .14], [-.45, .2, .1]], lt, mat4(0, -.33, 0, X))];
  for (let i = 0; i < 330; i++) { const z = -.68 + r() * 1.2, a = (r() - .5) * 3.0, R = .40 * Math.sqrt(Math.max(.1, 1 - (z / .86) ** 2)), l = .24 + r() * .24; d.set(Math.sin(a) * .8, Math.cos(a) * .85, -.95 - r() * .4).normalize(); q.setFromUnitVectors(UP, d); const m = new T.Matrix4().compose(new T.Vector3(Math.sin(a) * R, Math.cos(a) * R * 1.05, z), q, new T.Vector3(1, l, 1)); body.push({ g: cone, m, c: r() < .3 ? '#5a3c26' : dk }); if (r() < .6) body.push({ g: cone, m: new T.Matrix4().compose(new T.Vector3(Math.sin(a) * R, Math.cos(a) * R * 1.05, z).addScaledVector(d, l * .72), q, new T.Vector3(.75, l * .36, .75)), c: cream }); }
  const head = [tube([[.52, .10, .09, 0, .05], [.42, .12, .11, 0, .04], [.2, .19, .19], [0, .27, .29], [-.16, .22, .25]], br, mat4(0, 0, 0, X)), { g: loft([[.05, .105, .09], [0, .125, .11], [-.03, .11, .1]], 14), m: mat4(0, -.05, .53, X), c: '#c98f78' }, ...[-1, 1].flatMap(s => [{ g: new T.SphereGeometry(.022, 6, 6), m: mat4(s * .045, -.04, .585), c: '#3b1c16' }, { g: new T.SphereGeometry(.034, 8, 8), m: mat4(s * .155, .10, .22), c: '#120c08' }, { g: new T.SphereGeometry(.012, 6, 6), m: mat4(s * .172, .115, .243), c: '#ffffff' }, { g: new T.ConeGeometry(.09, .22, 4), m: mat4(s * .2, .25, -.04, -.3, 0, -s * .5, 1, 1, .45), c: dk }, { g: new T.TubeGeometry(new T.CatmullRomCurve3([[.10, -.11, .38], [.19, -.10, .46], [.22, .02, .50], [.18, .13, .49]].map(p => new T.Vector3(p[0] * s, p[1], p[2]))), 8, .026, 6), c: '#fff3d2' }, { g: new T.ConeGeometry(.026, .07, 6), m: mat4(s * .165, .155, .485, 0, 0, s * .4), c: '#fff3d2' }])];
  for (let i = 0; i < 60; i++) { const a = (r() - .5) * 1.6, z = -.15 + r() * .28; d.set(Math.sin(a) * .5, .9, -1).normalize(); q.setFromUnitVectors(UP, d); head.push({ g: cone, m: new T.Matrix4().compose(new T.Vector3(Math.sin(a) * .24, Math.cos(a) * .27, z), q, new T.Vector3(1, .2 + r() * .12, 1)), c: dk }); }
  const leg = [tube([[.1, .11, .13], [-.12, .085, .10], [-.28, .05, .06], [-.36, .055, .065]], '#5f4029'), tube([[-.35, .058, .07], [-.42, .065, .08]], '#241811')];
  parts = { body: merge(body), head: merge(head), leg: merge(leg) };
}
export class Boar {
  constructor(scene) {
    if (!parts) build(); this.u = { uFlash: { value: 0 }, uFade: { value: 0 } }; const m = this.mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: .8 });
    m.onBeforeCompile = s => { Object.assign(s.uniforms, this.u); s.fragmentShader = 'uniform float uFlash,uFade;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=vec3(1.,.9,.75)*uFlash;').replace('#include <clipping_planes_fragment>', 'if(uFade>0.&&fract(52.98*fract(dot(floor(gl_FragCoord.xy),vec2(.06711,.00584))))<uFade) discard;'); }; m.customProgramCacheKey = () => 'boar';
    const M = g => { const o = new T.Mesh(g, m); o.castShadow = o.receiveShadow = true; return o; }; this.root = new T.Group(); this.b = new T.Group(); this.b.position.y = .62; this.b.add(M(parts.body)); this.h = new T.Group(); this.h.position.set(0, .02, .62); this.h.add(M(parts.head)); this.b.add(this.h); this.root.add(this.b);
    this.l = [[-.2, .38], [.2, .38], [-.2, -.42], [.2, -.42]].map(([x, z]) => { const g = new T.Group(); g.position.set(x, .42, z); g.add(M(parts.leg)); this.root.add(g); return g; }); this.root.scale.setScalar(1.15); scene.add(this.root); this.c = { bx: 0, by: .62, hx: 0, rz: 0 };
  }
  update(dt, t, mode, ph) {
    const c = this.c, w = { bx: 0, by: .62 + Math.sin(t * 2.2) * .008, hx: Math.sin(t * .9) > .3 ? .35 : 0, rz: 0 }, L = [0, 0, 0, 0];
    if (mode === 'run') { [0, 3.4, 3.1, .3].forEach((o, i) => L[i] = Math.sin(ph + o) * .75); w.bx = Math.sin(ph) * .06; w.by += Math.abs(Math.cos(ph)) * .05; w.hx = .1; }
    if (mode === 'wind') { w.bx = .16; w.by = .56; w.hx = .5 + Math.sin(t * 18) * .06; L[0] = Math.sin(t * 14) * .6; } if (mode === 'ram') { w.bx = -.12; w.hx = -.35; L[0] = L[1] = -.9; L[2] = L[3] = .8; w.by = .7; }
    if (mode === 'hurt') { w.bx = -.2; w.hx = -.4; } if (mode === 'dead') { w.rz = 1.45; w.by = .36; }
    const k = damp(14, dt); for (const n in w) c[n] += (w[n] - c[n]) * k; this.b.rotation.x = c.bx; this.b.position.y = c.by; this.h.rotation.x = c.hx; this.root.rotation.z = c.rz; this.l.forEach((g, i) => g.rotation.x += (L[i] - g.rotation.x) * damp(20, dt));
  }
  show(v) { this.root.visible = v; }
}
