import * as T from 'three';

export const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const sstep = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
export const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
export const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const hash = (x, y, z) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const f = t => t * t * (3 - 2 * t);
export function noise3(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = f(x - i), v = f(y - j), w = f(z - k);
  const L = (dj, dk) => lerp(hash(i, j + dj, k + dk), hash(i + 1, j + dj, k + dk), u);
  return lerp(lerp(L(0, 0), L(1, 0), v), lerp(L(0, 1), L(1, 1), v), w);
}
export const noise2 = (x, y) => noise3(x, y, 7);
export const fbm2 = (x, y, o = 4) => { let s = 0, a = .5, n = 0; for (let i = 0; i < o; i++) { s += a * noise2(x, y); n += a; a *= .5; x = x * 2.03 + 11; y = y * 2.03 + 5; } return s / n; };

// Join coloured pieces into one mesh so that a whole building costs one draw call.
// Each piece: { g: geometry, c: colour, m: Matrix4 }
export function merge(list) {
  const parts = list.map(p => {
    let g = p.g.index ? p.g.toNonIndexed() : p.g.clone();
    if (p.m) g.applyMatrix4(p.m);
    return { g, c: new T.Color(p.c ?? '#ffffff'), own: !p.c && g.attributes.color };
  });
  const n = parts.reduce((s, p) => s + p.g.attributes.position.count, 0);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let o = 0;
  for (const { g, c, own } of parts) {
    const k = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    if (own) col.set(own.array, o * 3);
    else for (let i = 0; i < k; i++) col.set([c.r, c.g, c.b], (o + i) * 3);
    o += k;
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3));
  g.setAttribute('color', new T.BufferAttribute(col, 3)); g.setAttribute('uv', new T.BufferAttribute(uv, 2));
  return g;
}
export const mat4 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
  new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz, 'YXZ')), new T.Vector3(sx, sy, sz));

// Smooth tube through rings listed from top to bottom: [y, radiusX, radiusZ, offsetX, offsetZ]
export function loft(rings, seg = 14, capped = true) {
  const pos = [], uv = [], idx = [], R = capped ? [[rings[0][0], .001, .001, rings[0][3], rings[0][4]], ...rings, [rings.at(-1)[0], .001, .001, rings.at(-1)[3], rings.at(-1)[4]]] : rings;
  R.forEach(([y, rx, rz = rx, ox = 0, oz = 0], r) => { for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2; pos.push((ox || 0) + Math.sin(a) * rx, y, (oz || 0) + Math.cos(a) * rz); uv.push(i / seg, 1 - r / (R.length - 1)); } });
  for (let r = 0; r < R.length - 1; r++) for (let i = 0; i < seg; i++) { const a = r * (seg + 1) + i, b = a + seg + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  g.computeVertexNormals();
  // weld the seam
  const n = g.attributes.normal;
  for (let r = 0; r < R.length; r++) { const a = r * (seg + 1), b = a + seg, v = new T.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize(); n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z); }
  return g;
}

export function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c); if (srgb) t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
