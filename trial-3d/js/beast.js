// Stone tiger: a rock-bodied boss with glowing seams and a small quadruped rig.
import * as T from 'three';
import { merge, mat4, loft, clamp, damp, lerp } from './util.js';
import { sceneMat } from './shade.js';
import { rockGeo } from './world.js';

export class Beast {
  constructor(scene) {
    this.root = new T.Group(); scene.add(this.root); const j = this.j = {};
    this.m1 = sceneMat({ key: 'beast', local: true, glow: '#ff6a1a', scale: .42, bump: .5, rough: .8 }); this.m2 = new T.MeshStandardMaterial({ vertexColors: true, emissive: '#ff7a20', emissiveIntensity: 2.4 }); this.m3 = sceneMat({ key: 'beast3', local: true, scale: .8, bump: .3, rough: .5 });
    const J = (n, p, x, y, z) => { const g = j[n] = new T.Group(); g.rotation.order = 'YXZ'; g.position.set(x, y, z); (p ? j[p] : this.root).add(g); return g; };
    const R = (seed, x, y, z, sx, sy, sz, c = '#8d8272', rx = 0, ry = 0, rz = 0) => ({ g: rockGeo(seed, { cuts: 9, detail: 3, rough: .09, sx, sy, sz }), m: mat4(x, y, z, rx, ry, rz), c });
    const put = (n, parts, m = this.m1) => { const o = new T.Mesh(merge(parts), m); o.castShadow = o.receiveShadow = true; j[n].add(o); };
    const dk = '#5b5148', lt = '#a4967f', ivory = '#f0e2c0';
    J('body', 0, 0, 1.45, 0); J('hind', 'body', 0, 0, -.35); J('chest', 'body', 0, .05, .35); J('neck', 'chest', 0, .3, .75); J('head', 'neck', 0, .22, .5); J('jaw', 'head', 0, -.14, .15);
    put('hind', [R(1, 0, .02, -.25, .58, .56, .78), R(2, 0, .1, -.85, .54, .52, .5, lt), R(3, 0, .46, -.5, .2, .24, .42, dk, .2)]);
    put('chest', [R(4, 0, 0, .15, .68, .68, .78), R(5, 0, .5, -.05, .26, .34, .42, dk, -.3), R(6, 0, .56, .42, .3, .36, .4, dk, -.2), R(7, 0, -.4, .3, .42, .3, .5, lt)]);
    put('neck', [R(8, 0, 0, .1, .46, .48, .5), R(9, .36, .02, .1, .22, .46, .32, dk, 0, 0, -.4), R(10, -.36, .02, .1, .22, .46, .32, dk, 0, 0, .4), R(11, 0, .36, .02, .34, .26, .34, dk)]);
    put('head', [R(12, 0, .04, .12, .40, .34, .40), R(13, 0, -.06, .48, .235, .18, .28, lt), R(14, .19, .2, .3, .17, .08, .2, dk, .2, 0, -.35), R(15, -.19, .2, .3, .17, .08, .2, dk, .2, 0, .35), R(16, .3, .36, -.02, .12, .2, .09, dk, 0, 0, -.35), R(17, -.3, .36, -.02, .12, .2, .09, dk, 0, 0, .35), R(18, 0, .3, .1, .1, .1, .3, dk), R(19, .34, -.1, .12, .15, .22, .24, lt), R(20, -.34, -.1, .12, .15, .22, .24, lt), R(27, 0, .03, .72, .09, .06, .07, '#2b2522')]);
    put('jaw', [R(21, 0, -.06, .26, .19, .09, .3, lt), R(22, 0, -.16, .46, .1, .1, .1, dk)]);
    const cone = (x, y, z, r, l, up) => ({ g: new T.ConeGeometry(r, l, 7), m: mat4(x, y, z, up ? 0 : Math.PI), c: ivory });
    put('head', [cone(.13, -.26, .62, .04, .28), cone(-.13, -.26, .62, .04, .28), cone(.06, -.2, .7, .02, .1), cone(-.06, -.2, .7, .02, .1)], this.m3); put('jaw', [cone(.1, .06, .48, .03, .17, 1), cone(-.1, .06, .48, .03, .17, 1)], this.m3);
    put('head', [-1, 1].map(s => ({ g: new T.SphereGeometry(.058, 10, 8), m: mat4(s * .185, .105, .43, 0, s * .4, s * .3, 1.25, .62, .7), c: '#ffc46a' })), this.m2);
    for (const [n, p, x, z, f] of [['fr', 'chest', -.5, .42, 1], ['fl', 'chest', .5, .42, 1], ['hr', 'hind', -.44, -.75, 0], ['hl', 'hind', .44, -.75, 0]]) {
      const s = Math.sign(x), sd = x * 7 + z * 3; J(n, p, x, f ? -.08 : 0, z); J(n + 'k', n, 0, -.66, f ? .02 : .1); J(n + 'p', n + 'k', 0, -.58, f ? .04 : -.06);
      put(n, [R(23 + sd, s * .04, -.18, 0, .27, .48, .34), R(24 + sd, s * .12, .1, 0, .2, .26, .28, dk)]); put(n + 'k', [R(25 + sd, 0, -.24, 0, .18, .42, .2, lt), R(28 + sd, 0, -.02, f ? .1 : -.08, .15, .16, .14, dk)]); put(n + 'p', [R(26 + sd, 0, -.03, .12, .24, .14, .32)]);
      put(n + 'p', [-1, 0, 1].map(k => ({ g: new T.ConeGeometry(.045, .22, 6), m: mat4(k * .12, -.06, .44, Math.PI / 2 + .35), c: ivory })), this.m3);
    }
    let q = 'hind'; for (let i = 0; i < 7; i++) { J('t' + i, q, 0, i ? .0 : .22, i ? -.32 : -1.2); q = 't' + i; put(q, [R(40 + i, 0, 0, -.14, .15 - i * .009, .14 - i * .009, .24, i % 2 ? dk : '#8d8272')]); } put('t6', [R(50, 0, 0, -.34, .17, .17, .26, dk)]);
    this.cur = {}; this.want = {}; this.root.scale.setScalar(1.12);
    this.k = { mode: 'idle', t: 0 };
  }
  // mode: idle | run | crouch | leap | slam | swipe | roar | dead
  update(dt, t, mode, ph, speed) {
    const w = this.want, S = Math.sin, s = (n, x, y = 0, z = 0) => w[n] = [x, y, z], br = S(t * 1.8) * .03;
    s('body', 0); s('hind', 0); s('chest', br); s('neck', -.1 + br); s('head', .1, S(t * .7) * .15); s('jaw', .1);
    for (const n of ['fr', 'fl']) { s(n, .1, 0, 0); s(n + 'k', -.2); s(n + 'p', .1); } for (const n of ['hr', 'hl']) { s(n, -.35); s(n + 'k', .75); s(n + 'p', -.4); }
    for (let i = 0; i < 7; i++) s('t' + i, (i < 3 ? .32 : -.24) + S(t * 2 - i * .5) * .06, S(t * 1.6 - i * .6) * .16);
    let y = 1.45;
    if (mode === 'run') { const run = clamp(speed / 6), A = lerp(.45, .85, run); const L = (n, q, f) => { const u = S(q), c = Math.max(0, Math.cos(q)); s(n, -u * A + (f ? .1 : -.3)); s(n + 'k', f ? -.15 - c * .9 : .7 + c * .5); s(n + 'p', f ? c * .8 : -.4 + c * .3); }; const g = run > .7; L('fr', ph, 1); L('fl', ph + (g ? .5 : 3.14), 1); L('hr', ph + (g ? 3.3 : 3.14), 0); L('hl', ph + (g ? 3.8 : 0), 0); w.body = [g ? S(ph) * .12 : 0, 0, g ? 0 : S(ph) * .04]; w.hind = [g ? S(ph + 1) * .22 : 0, 0, 0]; y += g ? Math.cos(ph) * .1 : Math.abs(S(ph)) * .04; w.neck = [.1 - (g ? S(ph) * .15 : 0), 0, 0]; }
    if (mode === 'crouch') { y = 1.02; w.body = [-.06, 0, 0]; for (const n of ['fr', 'fl']) { s(n, .75); s(n + 'k', -1.4); s(n + 'p', .65); } for (const n of ['hr', 'hl']) { s(n, -1.05); s(n + 'k', 1.7); s(n + 'p', -.7); } w.neck = [.25, 0, 0]; w.head = [-.15, 0, 0]; w.jaw = [.35, 0, 0]; }
    if (mode === 'leap') { w.body = [-.25, 0, 0]; for (const n of ['fr', 'fl']) { s(n, -1.3); s(n + 'k', -.35); s(n + 'p', -.3); } for (const n of ['hr', 'hl']) { s(n, .8); s(n + 'k', .3); s(n + 'p', .3); } w.jaw = [.7, 0, 0]; w.neck = [-.3, 0, 0]; }
    if (mode === 'slam') { y = 1.1; w.body = [.16, 0, 0]; for (const n of ['fr', 'fl']) { s(n, -.55, 0, n === 'fr' ? -.3 : .3); s(n + 'k', -.35); s(n + 'p', .8); } for (const n of ['hr', 'hl']) { s(n, -.7); s(n + 'k', 1.1); s(n + 'p', -.4); } w.jaw = [.6, 0, 0]; w.head = [-.2, 0, 0]; }
    if (mode === 'raise') { w.body = [-.18, .2, 0]; w.chest = [-.15, .35, -.15]; s('fr', -1.9, -.3, -.5); s('frk', -.7); s('frp', -.4); w.jaw = [.5, 0, 0]; }
    if (mode === 'swipe') { w.body = [.05, -.2, 0]; w.chest = [.1, -.4, .1]; s('fr', -.85, .75, 0); s('frk', -.15); s('frp', .2); w.jaw = [.6, 0, 0]; }
    if (mode === 'roar') { y = 1.4; w.chest = [-.22, 0, 0]; w.neck = [-.55, S(t * 9) * .06, 0]; w.head = [-.15, S(t * 23) * .05, 0]; w.jaw = [.85 + S(t * 31) * .06, 0, 0]; }
    if (mode === 'dead') { y = .55; w.body = [0, 0, .25]; w.neck = [.75, .2, 0]; w.head = [.3, 0, 0]; for (const n of ['fr', 'fl']) { s(n, -1.35); s(n + 'k', -.1); s(n + 'p', 0); } for (const n of ['hr', 'hl']) { s(n, -1.4); s(n + 'k', 1.8); s(n + 'p', -.4); } }
    const k = damp(mode === 'swipe' || mode === 'slam' ? 26 : 13, dt); for (const n in w) { const c = this.cur[n] ||= [...w[n]], o = this.j[n]; for (let i = 0; i < 3; i++) c[i] += (w[n][i] - c[i]) * k; o.rotation.set(c[0], c[1], c[2]); }
    this.j.body.position.y += (y - this.j.body.position.y) * k; this.root.updateMatrixWorld(true);
  }
  flash(v) { this.m1.userData.u.uFlash.value = v; }
  show(v) { this.root.visible = v; }
}
