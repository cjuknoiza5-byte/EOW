// Light cloth used for robes, sleeves, hair and ribbons: a grid pinned at its top row that chases a rest shape.
import * as T from 'three';
import { clamp } from './util.js';
import { H } from './world.js';

const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
export class Cloth {
  // rest: rows x cols of Vector3 in the parent's local space
  constructor(scene, parent, rest, mat, { closed = false, stiff = 14, soft = 5, drag = 3.2, grav = 7, up = 2, colliders = null, wind = 1 } = {}) {
    Object.assign(this, { parent, closed, stiff, soft, drag, grav, up, colliders, wind, R: rest.length, C: rest[0].length });
    this.rest = rest.flat(); const n = this.rest.length;
    this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3); this.first = true;
    this.len = this.rest.map((q, i) => i < this.C ? 0 : q.distanceTo(this.rest[i - this.C]));
    this.W = closed ? this.C * up + 1 : (this.C - 1) * up + 1;
    const m = this.W * this.R, uv = new Float32Array(m * 2), idx = [];
    for (let r = 0; r < this.R; r++) for (let i = 0; i < this.W; i++) uv.set([i / (this.W - 1), 1 - r / (this.R - 1)], (r * this.W + i) * 2);
    for (let r = 0; r < this.R - 1; r++) for (let i = 0; i < this.W - 1; i++) { const q = r * this.W + i, s = q + this.W; idx.push(q, s, q + 1, q + 1, s, s + 1); }
    this.g = new T.BufferGeometry();
    this.pa = new T.BufferAttribute(new Float32Array(m * 3), 3); this.na = new T.BufferAttribute(new Float32Array(m * 3), 3); this.pa.usage = this.na.usage = T.DynamicDrawUsage;
    this.g.setAttribute('position', this.pa); this.g.setAttribute('normal', this.na); this.g.setAttribute('uv', new T.BufferAttribute(uv, 2)); this.g.setIndex(idx);
    this.mesh = new T.Mesh(this.g, mat); this.mesh.frustumCulled = false; this.mesh.castShadow = this.mesh.receiveShadow = true; scene.add(this.mesh);
  }
  update(dt, t) {
    const { p, v, R, C, rest } = this, M = this.parent.matrixWorld, inv = 1 / dt, dr = Math.exp(-this.drag * dt);
    for (let i = 0; i < rest.length; i++) {
      const r = i / C | 0, k = i * 3; a.copy(rest[i]).applyMatrix4(M);
      if (r === 0 || this.first || Math.abs(p[k] - a.x) + Math.abs(p[k + 1] - a.y) + Math.abs(p[k + 2] - a.z) > 4) { p[k] = a.x; p[k + 1] = a.y; p[k + 2] = a.z; v[k] = v[k + 1] = v[k + 2] = 0; continue; }
      const f = r / (R - 1), s = 1 - Math.exp(-(this.stiff + (this.soft - this.stiff) * Math.sqrt(f)) * dt), ox = p[k], oy = p[k + 1], oz = p[k + 2];
      const gu = Math.sin(t * 2.1 + ox * .7 + i * .35) * .5 + Math.sin(t * 3.7 + oz) * .3 + .45;
      v[k] = v[k] * dr + this.wind * gu * 2.2 * dt * f; v[k + 1] = v[k + 1] * dr - this.grav * dt; v[k + 2] = v[k + 2] * dr + this.wind * gu * 1.6 * dt * f;
      b.set(ox + v[k] * dt, oy + v[k + 1] * dt, oz + v[k + 2] * dt).lerp(a, s);
      if (this.colliders) for (const q of this.colliders) { // capsules: a, b, radius
        c.subVectors(q.b, q.a); const u = clamp(((b.x - q.a.x) * c.x + (b.y - q.a.y) * c.y + (b.z - q.a.z) * c.z) / c.lengthSq()); c.multiplyScalar(u).add(q.a);
        const dx = b.x - c.x, dy = b.y - c.y, dz = b.z - c.z, d = Math.hypot(dx, dy, dz) || .001; if (d < q.r) { const e = q.r / d; b.set(c.x + dx * e, c.y + dy * e, c.z + dz * e); }
      }
      const u = k - C * 3, dx = b.x - p[u], dy = b.y - p[u + 1], dz = b.z - p[u + 2], d = Math.hypot(dx, dy, dz) || .001, L = this.len[i], e = d > L * 1.06 ? L * 1.06 / d : d < L * .8 ? L * .8 / d : 1;
      p[k] = p[u] + dx * e; p[k + 1] = Math.max(p[u + 1] + dy * e, H(b.x, b.z) + .03); p[k + 2] = p[u + 2] + dz * e;
      v[k] = clamp((p[k] - ox) * inv, -14, 14); v[k + 1] = clamp((p[k + 1] - oy) * inv, -14, 14); v[k + 2] = clamp((p[k + 2] - oz) * inv, -14, 14);
    }
    this.first = false; this.skin();
  }
  skin() {
    const { p, C, R, W, up, closed } = this, P = this.pa.array, N = this.na.array, ix = i => closed ? (i + C) % C : i < 0 ? 0 : i >= C ? C - 1 : i;
    for (let r = 0; r < R; r++) for (let i = 0; i < W; i++) {
      const j = i / up | 0, t = (i % up) / up, o = (r * W + i) * 3, q = r * C, A = (q + ix(j - 1)) * 3, B = (q + ix(j)) * 3, D = (q + ix(j + 1)) * 3, E = (q + ix(j + 2)) * 3, t2 = t * t, t3 = t2 * t;
      const w0 = -.5 * t3 + t2 - .5 * t, w1 = 1.5 * t3 - 2.5 * t2 + 1, w2 = -1.5 * t3 + 2 * t2 + .5 * t, w3 = .5 * t3 - .5 * t2;
      for (let k = 0; k < 3; k++) P[o + k] = p[A + k] * w0 + p[B + k] * w1 + p[D + k] * w2 + p[E + k] * w3;
    }
    for (let r = 0; r < R; r++) for (let i = 0; i < W; i++) {
      const l = (r * W + (i ? i - 1 : closed ? W - 2 : 0)) * 3, h = (r * W + (i < W - 1 ? i + 1 : closed ? 1 : W - 1)) * 3, u = (Math.max(r - 1, 0) * W + i) * 3, d = (Math.min(r + 1, R - 1) * W + i) * 3, o = (r * W + i) * 3;
      const cx = P[h] - P[l], cy = P[h + 1] - P[l + 1], cz = P[h + 2] - P[l + 2], rx = P[d] - P[u], ry = P[d + 1] - P[u + 1], rz = P[d + 2] - P[u + 2];
      let x = ry * cz - rz * cy, y = rz * cx - rx * cz, z = rx * cy - ry * cx; const n = Math.hypot(x, y, z) || 1; N[o] = x / n; N[o + 1] = y / n; N[o + 2] = z / n;
    }
    this.pa.needsUpdate = this.na.needsUpdate = true;
  }
  reset() { this.first = true; }
  dispose() { this.mesh.removeFromParent(); this.g.dispose(); }
}
