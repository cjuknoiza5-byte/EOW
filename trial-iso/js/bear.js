// Bears, black and brown: the wandering monsters of the valley. Each colour shares one set of geometry.
import * as T from 'three';
import { merge, mat4, loft, rng, damp, clamp } from './util.js';
import { FADE_GLSL } from './shade.js';

const sets = {};
const COATS = { black: ['#1b1b20', '#2c2c33', '#0c0c10', '#8a6f52'], brown: ['#8a4a22', '#a9683a', '#5b2f16', '#c99a68'] };
function build(coat) {
  const r = rng(3), X = Math.PI / 2, [base, lt, dk, muz] = COATS[coat], tuft = new T.ConeGeometry(.034, 1, 3); tuft.translate(0, .5, 0);
  const tube = (rings, c, m) => ({ g: loft(rings, 18), m, c }), UP = new T.Vector3(0, 1, 0), q = new T.Quaternion(), d = new T.Vector3();
  const fur = (out, n, z0, z1, rad, ry) => { for (let i = 0; i < n; i++) { const z = z0 + r() * (z1 - z0), a = r() * 6.28, R = rad(z); d.set(Math.sin(a) * .22, Math.cos(a) * .22 - .12, -1).normalize(); q.setFromUnitVectors(UP, d); out.push({ g: tuft, m: new T.Matrix4().compose(new T.Vector3(Math.sin(a) * R, Math.cos(a) * R * ry, z), q, new T.Vector3(1, .10 + r() * .07, .5)), c: r() < .4 ? lt : r() < .6 ? dk : base }); } };
  const body = [tube([[.74, .2, .22], [.55, .31, .34], [.28, .37, .44, 0, -.05], [-.05, .38, .40], [-.4, .42, .43, 0, -.04], [-.68, .33, .34], [-.84, .12, .14]], base, mat4(0, 0, 0, X)), { g: new T.SphereGeometry(.08, 8, 6), m: mat4(0, .1, -.86), c: base }];
  fur(body, 560, -.72, .62, z => z > .3 ? .37 - (z - .3) * .5 : z < -.45 ? .42 - (-.45 - z) * .6 : .385, 1.06);
  const head = [tube([[.46, .06, .05, 0, .05], [.40, .10, .09, 0, .05], [.24, .125, .115, 0, .03], [.14, .20, .19], [0, .25, .25], [-.18, .23, .26]], base, mat4(0, 0, 0, X)), tube([[.475, .05, .045, 0, .05], [.42, .105, .095, 0, .05], [.27, .13, .118, 0, .03]], muz, mat4(0, 0, 0, X)), { g: new T.SphereGeometry(.05, 8, 6), m: mat4(0, -.01, .47, 0, 0, 0, 1.1, .8, .7), c: '#0a0808' }, ...[-1, 1].flatMap(s => [{ g: new T.SphereGeometry(.028, 8, 8), m: mat4(s * .10, .10, .20), c: '#050404' }, { g: new T.SphereGeometry(.01, 6, 6), m: mat4(s * .108, .115, .222), c: '#ffffff' }, { g: new T.SphereGeometry(.085, 10, 8), m: mat4(s * .18, .21, -.03, 0, 0, 0, 1, 1, .5), c: dk }, { g: new T.SphereGeometry(.05, 8, 6), m: mat4(s * .18, .205, .015, 0, 0, 0, 1, 1, .4), c: muz }])];
  fur(head, 110, -.16, .1, () => .24, 1.02);
  const leg = [tube([[.14, .15, .18], [-.1, .13, .15], [-.28, .10, .11], [-.36, .11, .13, 0, .02]], base), tube([[-.34, .115, .15, 0, .03], [-.42, .12, .16, 0, .04]], dk)];
  return sets[coat] = { body: merge(body), head: merge(head), leg: merge(leg) };
}
export class Bear {
  constructor(scene, coat = 'black') {
    const parts = sets[coat] || build(coat); this.u = { uFlash: { value: 0 }, uFade: { value: 0 } }; const m = this.mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: .8 });
    m.onBeforeCompile = s => { Object.assign(s.uniforms, this.u); s.fragmentShader = 'uniform float uFlash,uFade;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=vec3(1.,.9,.75)*uFlash;').replace('#include <clipping_planes_fragment>', 'if(uFade>0.&&fract(52.98*fract(dot(floor(gl_FragCoord.xy),vec2(.06711,.00584))))<uFade) discard;'); }; m.customProgramCacheKey = () => 'bear';
    const M = g => { const o = new T.Mesh(g, m); o.castShadow = o.receiveShadow = true; return o; }; this.root = new T.Group(); this.b = new T.Group(); this.b.position.y = .62; this.b.add(M(parts.body)); this.h = new T.Group(); this.h.position.set(0, .02, .62); this.h.add(M(parts.head)); this.b.add(this.h); this.root.add(this.b);
    this.l = [[-.2, .38], [.2, .38], [-.2, -.42], [.2, -.42]].map(([x, z]) => { const g = new T.Group(); g.position.set(x, .42, z); g.add(M(parts.leg)); this.root.add(g); return g; }); this.root.scale.setScalar(1.14); scene.add(this.root); this.c = { bx: 0, by: .62, hx: 0, rz: 0 };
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
