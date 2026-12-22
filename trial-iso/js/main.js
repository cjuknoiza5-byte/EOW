import * as T from 'three';
import { clamp, lerp, sstep, damp, angDiff } from './util.js';
import { time, HERO } from './shade.js';
import { buildWorld, updateWorld, setFloraDensity, resetCuts, flora, H, pathX, obstacles, ARENA, cut } from './world.js';
import { Post } from './post.js';
import { Human, heroSpec, banditSpec, P, track, runPose } from './human.js';
import { Beast } from './beast.js';
import { Bear } from './bear.js';
import { FX, JADE, AMBER, PALE, GOLD } from './fx.js';
import { buildNav, findPath, clear } from './nav.js';
import { icon } from './icons.js';
import { sfx, startAudio, setSound, pauseAudio } from './audio.js';

const $ = id => document.getElementById(id), V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), R = Math.random, TEST = location.hash === '#test';
const touch = matchMedia('(pointer:coarse)').matches, mobile = touch || innerWidth < 700;
const renderer = new T.WebGLRenderer({ canvas: $('view'), antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: TEST });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap; renderer.info.autoReset = false;
const scene = new T.Scene(), cam = new T.PerspectiveCamera(15, 1, 20, 260), post = new Post(renderer);
let world, fx, hero, beast, squad = [], bears = [], playing = false, ended = false, now = 0;

// ---------- screen size and automatic quality ----------
const Q = { pr: Math.min(devicePixelRatio || 1, mobile ? 1.7 : 1.5), den: 1, ema: 16, wait: 0 }; Q.max = Q.pr;
function resize() {
  const w = innerWidth || 1, h = innerHeight || 1, port = w < h; renderer.setPixelRatio(Q.pr); renderer.setSize(w, h, false); post.size(Math.round(w * Q.pr), Math.round(h * Q.pr));
  cam.aspect = w / h; cam.updateProjectionMatrix(); view.base = port ? 106 : h < 460 ? 76 : 94; flora.uL.value.set(port ? 40 : 66 * Math.max(1, w / h / 1.8), port ? 62 : 56);
}
addEventListener('resize', resize);
function tune(ms) { // drop resolution and plant density when frames run long
  Q.ema += (Math.min(ms, 80) - Q.ema) * .04; if ((Q.wait -= ms) > 0) return;
  if (Q.ema > 23 && (Q.pr > .8 || Q.den > .45)) { Q.pr = Math.max(.8, Q.pr * .87); Q.den = Math.max(.45, Q.den * .84); Q.wait = 1600; setFloraDensity(Q.den); resize(); }
}

// ---------- input: click or tap the ground to walk, a monster to fight ----------
const inp = { x: 0, y: 0, keys: new Set(), atk: false, want: null, wantT: 0 }, nav = { path: [], tgt: null, hold: 0, re: 0, sx: 0, sy: 0 };
const view = { zoom: 1, base: 94, at: V(), d: 94, shakeT: 0, pitch: .76 };
const press = n => { inp.want = n; inp.wantT = .4; };
const ray = new T.Raycaster(), _p = V(), _q = V();
function ground(sx, sy) { ray.setFromCamera({ x: sx / innerWidth * 2 - 1, y: 1 - sy / innerHeight * 2 }, cam); const o = ray.ray.origin, d = ray.ray.direction; let y = S.pos.y; for (let i = 0; i < 6; i++) { _q.copy(d).multiplyScalar((y - o.y) / d.y).add(o); y = H(_q.x, _q.z); } return _q; }
function pickFoe(sx, sy) { let b = null, m = touch ? 62 : 48; for (const f of foes()) { _p.set(f.pos.x, f.pos.y + (f === boss ? 1.6 : .8), f.pos.z).project(cam); const d = Math.hypot((_p.x * .5 + .5) * innerWidth - sx, (.5 - _p.y * .5) * innerHeight - sy) / (f === boss ? 2 : 1); if (d < m) { m = d; b = f; } } return b; }
function goTo(x, z) { nav.path = findPath(S.pos.x, S.pos.z, x, z); }
function point(sx, sy, first) { if (S.dead) return; const f = first ? pickFoe(sx, sy) : null; if (f) { nav.tgt = f; nav.path = []; return; } if (first) nav.tgt = null; if (nav.tgt) return; const g = ground(sx, sy); goTo(g.x, g.z); if (first) { mark.position.set(g.x, H(g.x, g.z) + .1, g.z); mark.t = .5; } }
let stickId = null, sx0 = 0, sy0 = 0;
$('view').addEventListener('pointerdown', e => { if (!playing || e.button > 0) return; $('view').setPointerCapture(e.pointerId);
  if (e.pointerType !== 'mouse' && stickId === null) { const r = $('stick').getBoundingClientRect(); if (Math.hypot(e.clientX - r.x - r.width / 2, e.clientY - r.y - r.height / 2) < r.width * .8) { stickId = e.pointerId; sx0 = r.x + r.width / 2; sy0 = r.y + r.height / 2; nav.tgt = null; nav.path = []; stick(e); return; } }
  nav.hold = e.pointerId; nav.down = 1; nav.sx = e.clientX; nav.sy = e.clientY; nav.re = .18; point(e.clientX, e.clientY, true); });
const stick = e => { const r = $('stick').offsetWidth / 2, dx = (e.clientX - sx0) / r, dy = (e.clientY - sy0) / r, l = Math.max(1, Math.hypot(dx, dy)); inp.x = dx / l; inp.y = -dy / l; $('stick').firstElementChild.style.transform = `translate(${inp.x * r * .7}px,${-inp.y * r * .7}px)`; };
$('view').addEventListener('pointermove', e => { if (e.pointerId === stickId) stick(e); else if (nav.down && e.pointerId === nav.hold) { nav.sx = e.clientX; nav.sy = e.clientY; } else if (e.pointerType === 'mouse' && playing) $('view').style.cursor = pickFoe(e.clientX, e.clientY) ? 'crosshair' : 'default'; });
for (const n of ['pointerup', 'pointercancel']) $('view').addEventListener(n, e => { if (e.pointerId === stickId) { stickId = null; inp.x = inp.y = 0; $('stick').firstElementChild.style.transform = ''; } else if (e.pointerId === nav.hold) nav.down = 0; });
$('view').addEventListener('wheel', e => { view.zoom = clamp(view.zoom * (e.deltaY > 0 ? 1.08 : .926), .5, 1.25); e.preventDefault(); }, { passive: false });
document.addEventListener('touchmove', e => e.preventDefault(), { passive: false }); document.addEventListener('contextmenu', e => e.preventDefault());

const SK = [['crescent', 'blue', 'คลื่นกระบี่', 3.5, 12], ['swords', 'blue', 'หมื่นกระบี่', 9, 26], ['whirl', 'gold', 'วายุทอง', 5, 16], ['dash', 'gold', 'พุ่งตัว', 1, 0], ['fan', 'blue', 'ไตรคลื่น', 7, 22], ['lotus', 'gold', 'บัวทอง', 11, 24], ['calm', 'blue', 'เดินลมปราณ', 14, 0], ['dragon', 'blue', 'มังกรหยก', 15, 45]];
const CD = Object.fromEntries(SK.map(s => [s[0], s[3]])), COST = Object.fromEntries(SK.map(s => [s[0], s[4]])), BTN = {};
function buildDock() {
  SK.forEach(([n, tone, name], i) => { if (i === 4) { const o = document.createElement('button'); o.id = 'orb'; o.setAttribute('aria-label', 'โจมตี'); o.innerHTML = `<svg viewBox="0 0 124 170"><g fill="#d99a2b" stroke="#7a4a10" stroke-width="2"><path d="M62 0C74 14 76 30 62 46C48 30 50 14 62 0Z" fill="#ffd36a"/><path d="M62 46C44 42 34 30 36 12C52 18 60 30 62 46ZM62 46C80 42 90 30 88 12C72 18 64 30 62 46Z"/><path d="M58 48C38 50 22 42 16 28C34 26 50 34 58 48ZM66 48C86 50 102 42 108 28C90 26 74 34 66 48Z" fill="#b87718"/><path d="M62 172C50 162 46 152 62 142C78 152 74 162 62 172Z" fill="#ffd36a"/></g></svg><span class="g"><canvas></canvas><u></u></span>`; $('slots').append(o); icon(o.querySelector('canvas'), 'strike', 'violet'); o.onpointerdown = e => { e.preventDefault(); o.setPointerCapture(e.pointerId); inp.atk = true; }; o.onpointerup = o.onpointercancel = () => inp.atk = false; BTN.orb = o; }
    const b = document.createElement('button'); b.className = 'k'; b.title = name; b.setAttribute('aria-label', name); b.innerHTML = `<canvas></canvas><s></s><em></em><b>${i + 1}</b>`; icon(b.querySelector('canvas'), n, tone); b.onpointerdown = e => { e.preventDefault(); press(n); }; b.onclick = e => { if (!e.detail) press(n); }; $('slots').append(b); BTN[n] = b; });
}
addEventListener('keydown', e => { if (!playing) return; if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault(); if (e.repeat) return; inp.keys.add(e.code); const m = /^Digit([1-8])$/.exec(e.code); if (m) press(SK[m[1] - 1][0]); if (e.code === 'Space') press('jump'); if (e.code === 'ShiftLeft') press('dash'); });
addEventListener('keyup', e => inp.keys.delete(e.code)); addEventListener('blur', () => { inp.keys.clear(); inp.atk = false; nav.down = 0; });
$('how').textContent = touch ? 'แตะพื้นเพื่อเดิน แตะมอนสเตอร์เพื่อโจมตี หรือลากจอยด้านซ้าย กดไอคอนด้านล่างเพื่อใช้วิชา' : 'คลิกพื้นเพื่อเดิน คลิกมอนสเตอร์เพื่อโจมตี ปุ่ม 1 ถึง 8 ใช้วิชา Space เหินตัว ลูกกลิ้งเมาส์ซูมเข้าออก';
let auto = false; const setAuto = v => { auto = v; nav.path = []; $('auto').setAttribute('aria-pressed', v); }; $('auto').onclick = () => setAuto(!auto);
let sound = true; $('snd').onclick = () => { sound = !sound; setSound(sound); $('snd').setAttribute('aria-pressed', sound); };
const mark = new T.Mesh(new T.RingGeometry(.3, .42, 28).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: new T.Color(1.6, 1.3, .5), transparent: true, depthWrite: false })); mark.t = 0; mark.visible = false;
const ring = new T.Mesh(new T.RingGeometry(.86, 1, 40).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: new T.Color(1.8, .25, .1), transparent: true, depthWrite: false, opacity: .85 })); ring.visible = false; scene.add(mark, ring);

const lines = []; let said = '';
function log(t, c = '') { lines.push(`<p class="${c}">${t}</p>`); if (lines.length > 6) lines.shift(); $('log').innerHTML = lines.join(''); }

// ---------- floating numbers and name tags ----------
const nums = Array.from({ length: 28 }, () => { const e = document.createElement('span'); $('nums').append(e); return { e, t: 9, p: V() }; }); let ni = 0;
function num(p, v, cls = '') { const n = nums[ni = (ni + 1) % nums.length]; n.t = 0; n.p.copy(p); n.p.x += (R() - .5) * .8; n.p.y += R() * .4; n.vx = (R() - .5) * 60; n.e.textContent = v; n.e.className = cls; }
function drawNums(dt) { for (const n of nums) { if (n.t > .9) { if (n.live) { n.e.style.opacity = 0; n.live = 0; } continue; } n.live = 1; n.t += dt; _p.copy(n.p).project(cam); const k = n.t / .9, s = 1 + .7 * Math.max(0, 1 - n.t * 8); n.e.style.opacity = 1 - sstep(.6, 1, k); n.e.style.transform = `translate(${(_p.x * .5 + .5) * innerWidth + n.vx * k}px,${(.5 - _p.y * .5) * innerHeight - 55 * (1 - (1 - k) ** 2)}px) translate(-50%,-50%) scale(${s})`; } }
const tags = new Map();
function drawTags() { const seen = new Set(); const put = (o, name, y, hp, mine) => { _p.set(o.pos.x, o.pos.y + y, o.pos.z).project(cam); if (Math.abs(_p.x) > 1.1 || Math.abs(_p.y) > 1.1) return; seen.add(o); let e = tags.get(o); if (!e) { e = document.createElement('div'); e.innerHTML = '<span></span><i><u></u></i>'; if (mine) e.className = 'mine'; $('tags').append(e); tags.set(o, e); e.firstChild.textContent = name; } e.hidden = false; e.style.transform = `translate(${(_p.x * .5 + .5) * innerWidth | 0}px,${(.5 - _p.y * .5) * innerHeight - 30 | 0}px)`; e.querySelector('u').style.transform = `scaleX(${clamp(hp)})`; };
  if (playing) { if (!S.dead) put(S, 'จอมยุทธ์หมอกหลิว', 2.35, S.hp / S.max, 1); for (const f of foes()) if (f !== boss) put(f, f.name, f.tag, f.hp / f.max); } for (const [o, e] of tags) if (!seen.has(o)) e.hidden = true; }

// ---------- shared combat ----------
function collide(p, r) {
  for (let k = 0; k < 2; k++) for (const o of obstacles) { const dx = p.x - o.x, dz = p.z - o.z, m = r + o.r, d2 = dx * dx + dz * dz; if (d2 < m * m && d2 > 1e-6) { const d = Math.sqrt(d2); p.x = o.x + dx / d * m; p.z = o.z + dz / d * m; } }
  p.x = clamp(p.x, -25.5, 25.5); p.z = clamp(p.z, -33.5, 38);
}
const foes = () => { const l = [...bears, ...squad].filter(b => b.alive); if (boss.alive) l.push(boss); return l; };
const nearest = (p, max = 99) => { let b = null, d = max; for (const f of foes()) { const q = Math.hypot(f.pos.x - p.x, f.pos.z - p.z) - f.r; if (q < d) { d = q; b = f; } } return b; };
const target = max => nav.tgt?.alive && Math.hypot(nav.tgt.pos.x - S.pos.x, nav.tgt.pos.z - S.pos.z) - nav.tgt.r < max ? nav.tgt : nearest(S.pos, max);
let hitstop = 0;
function strike(x, z, r, dmg, { knock = 3, set, big = 1, stag = .35, y = 1.0 } = {}) {
  let n = 0; for (const f of foes()) { if (set?.has(f)) continue; const d = Math.hypot(f.pos.x - x, f.pos.z - z); if (d > r + f.r) continue; set?.add(f); n++;
    const crit = R() < .22, v = Math.round(dmg * (.88 + R() * .24) * (crit ? 1.6 : 1)), a = Math.atan2(f.pos.x - S.pos.x, f.pos.z - S.pos.z); f.hurt(v, V(Math.sin(a) * knock, 0, Math.cos(a) * knock), stag);
    const p = V(f.pos.x, f.pos.y + y * (f === boss ? 1.3 : 1), f.pos.z); p.x -= Math.sin(a) * f.r * .6; p.z -= Math.cos(a) * f.r * .6; fx.impact(p, big); num(p.setY(p.y + 1), v, crit ? 'crit' : ''); S.combo++; S.comboT = 3; S.qi = Math.min(100, S.qi + 2.2); }
  if (n) { hitstop = Math.max(hitstop, .03 + .015 * big); sfx.hit(); } return n;
}
const heal = v => { v = Math.min(v, S.max - S.hp); if (v < 1) return; S.hp += v; num(V(S.pos.x, S.pos.y + 2.2, S.pos.z), '+' + Math.round(v), 'heal'); };

// ---------- hero ----------
const S = { pos: V(), yaw: 0, vy: 0, h: 0, air: 0, jumps: 0, hp: 800, max: 800, qi: 100, act: null, ph: 0, spd: 0, inv: 0, combo: 0, comboT: 0, next: 0, chain: 0, cd: Object.fromEntries(SK.map(s => [s[0], 0])), v: V() };
const ATK = [
  { d: .46, hit: .16, keys: [[0, P.a0], [.09, P.a0], [.2, P.a1, 'snap'], [.4, P.a1]], dmg: 26, r: 1.6 },
  { d: .44, hit: .13, keys: [[0, P.b0], [.07, P.b0], [.18, P.b1, 'snap'], [.38, P.b1]], dmg: 28, r: 1.6 },
  { d: .74, hit: .36, keys: [[0, P.c0], [.24, P.c0], [.36, P.c1, 'snap'], [.62, P.c1]], dmg: 58, r: 2.4 }];
const fwd = (y, l = 1) => V(Math.sin(y) * l, 0, Math.cos(y) * l);
function face(t) { if (t) S.yaw = Math.atan2(t.pos.x - S.pos.x, t.pos.z - S.pos.z); }
function useSkill(n) {
  if (n === 'jump') { if (S.jumps < 2 && !(S.act?.lock)) { S.vy = S.jumps ? 7.4 : 7; S.jumps++; S.air = 1; S.act = null; sfx.jump(); fx.smoke(S.pos, 6, .5, .7); fx.chaff(S.pos, 10, .5, 3); if (S.jumps === 2) fx.wave(S.pos.x, S.pos.z, 1.8, JADE, .4); } return true; }
  if (S.cd[n] > 0 || S.qi < COST[n] || S.act?.lock) return false; S.cd[n] = CD[n]; S.qi -= COST[n]; if (!auto || n !== 'dash') log(`ใช้วิชา${SK.find(k => k[0] === n)[2]}`, 'q'); const t = target(13);
  if (n === 'dash') { const m = moveDir(); if (m.l > .1) S.yaw = m.a; S.act = { n, t: 0, d: .3, lock: 0 }; S.inv = .36; sfx.dash(); fx.smoke(S.pos, 5, .5, .8); fx.chaff(S.pos, 8, .5, 3); return true; }
  if (n !== 'calm' && n !== 'whirl' && n !== 'lotus') face(t); S.vy = 0; const spot = (d, r) => { let s = t; const c = t ? t.pos.clone() : S.pos.clone().add(fwd(S.yaw, d)); return () => { if (!s?.alive) s = nearest(S.pos, r); return s ? s.pos : c; }; };
  if (n === 'crescent') S.act = { n, t: 0, d: .6, lock: 1, ev: [[.2, () => { sfx.crescent(); const set = new Set(), o = S.pos.clone().add(fwd(S.yaw, .6)); fx.shake = .2; fx.flare(V(o.x, o.y + 1.1, o.z), 2.4, JADE, .18); fx.crescent(o, S.yaw, { len: 10, tilt: .42, onStep: (x, z, w) => strike(x, z, w * .8, 92, { knock: 5, set, big: 1.6, stag: .6 }) }); }]] };
  if (n === 'fan') S.act = { n, t: 0, d: .66, lock: 1, ev: [[.2, () => { sfx.crescent(); fx.shake = .28; const set = new Set(), o = S.pos.clone().add(fwd(S.yaw, .5)); fx.wave(o.x, o.z, 3, JADE, .4); [-.42, 0, .42].forEach((a, i) => fx.after(i * .05, () => fx.crescent(o, S.yaw + a, { len: 9, size: 2.1, tilt: .3 - i * .3, onStep: (x, z, w) => strike(x, z, w * .85, 105, { knock: 5, set, big: 1.6, stag: .6 }) }))); }]] };
  if (n === 'swords') { const at = spot(6, 13); S.inv = 1; S.act = { n, t: 0, d: 1.2, lock: 1, float: .5, ev: [[.05, () => { sfx.rise(); fx.swordRain(S.pos, S.yaw, at, 2.8, (p, r, last) => { if (last) sfx.boom(); else sfx.sword(); strike(p.x, p.z, r, last ? 85 : 22, { knock: last ? 6 : .6, big: last ? 1.8 : .7, stag: .4 }); }); }]] }; }
  if (n === 'whirl') { S.act = { n, t: 0, d: .95, lock: 0 }; S.inv = .5; sfx.dash(); fx.whirl(S.pos, () => { sfx.swing(); strike(S.pos.x, S.pos.z, 2.9, 34, { knock: 2.2, stag: .3 }); }); }
  if (n === 'lotus') { S.act = { n, t: 0, d: 1.1, lock: 1, float: .7 }; S.inv = 1.2; sfx.rise(); fx.lotus(S.pos, () => { sfx.boom(); strike(S.pos.x, S.pos.z, 4.2, 130, { knock: 7, big: 1.8, stag: .8 }); heal(180); }); }
  if (n === 'calm') { S.act = { n, t: 0, d: 3, lock: 0, soft: 1 }; nav.path = []; nav.tgt = null; sfx.rise(); }
  if (n === 'dragon') { const c = spot(6, 13)().clone(); S.inv = 2.4; S.act = { n, t: 0, d: 1.75, lock: 1, float: 1.0, ev: [[.02, () => { sfx.dragon(); fx.dragon(S.pos, S.yaw, c, (p, r) => { sfx.boom(); strike(p.x, p.z, r, 320, { knock: 9, big: 2.4, stag: 1 }); }); }]] }; }
  return true;
}
const still = { a: 0, l: 0 };
function moveDir() {
  let x = inp.x, y = inp.y; const k = inp.keys; if (k.has('KeyW') || k.has('ArrowUp')) y += 1; if (k.has('KeyS') || k.has('ArrowDown')) y -= 1; if (k.has('KeyD') || k.has('ArrowRight')) x += 1; if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
  const l = Math.min(1, Math.hypot(x, y)); if (l > .1) { nav.path = []; nav.tgt = null; return { a: -Math.atan2(x, y), l }; }
  while (nav.path.length) { const [px, pz] = nav.path[0], d = Math.hypot(px - S.pos.x, pz - S.pos.z); if (d < .28) { nav.path.shift(); continue; } return { a: Math.atan2(px - S.pos.x, pz - S.pos.z), l: 1 }; } return still;
}
function chase(t, dt) { const d = Math.hypot(t.pos.x - S.pos.x, t.pos.z - S.pos.z) - t.r; if (d < 1.35 && clear(S.pos.x, S.pos.z, t.pos.x, t.pos.z) || d < .9) { nav.path = []; return true; } if ((nav.re -= dt) < 0 || !nav.path.length) { nav.re = .3; goTo(t.pos.x, t.pos.z); } return false; }
function autoPlay(dt) {
  const n = nearest(S.pos, 5), goal = stage === 0 ? bears : stage === 1 ? squad : [boss]; let t = nav.tgt?.alive && (nav.tgt.angry || nav.tgt === boss || goal.includes(nav.tgt)) ? nav.tgt : null; if (n?.angry && !t?.angry) t = n; if (!t) for (const f of goal) if (f.alive && (!t || f.pos.distanceTo(S.pos) < t.pos.distanceTo(S.pos))) t = f; nav.tgt = t; if (!t || S.act?.lock) return false; const d = Math.hypot(t.pos.x - S.pos.x, t.pos.z - S.pos.z) - t.r;
  if (boss.alive && boss.danger && Math.hypot(boss.dx - S.pos.x, boss.dz - S.pos.z) < boss.dr + .6 && S.inv <= 0) { const a = Math.atan2(S.pos.x - boss.dx, S.pos.z - boss.dz) + .3; nav.path = [[S.pos.x + Math.sin(a) * 4, S.pos.z + Math.cos(a) * 4]]; if (boss.danger < .3) press('dash'); return false; }
  if (d < 7 && !inp.want && (S.autoT = (S.autoT || 0) - dt) < 0) { const pack = foes().filter(f => f.pos.distanceTo(S.pos) < 5).length, can = k => S.cd[k] <= 0 && S.qi >= COST[k]; const pick = S.hp < S.max * .6 && can('lotus') ? 'lotus' : can('dragon') && (t === boss || pack > 2) ? 'dragon' : can('swords') && (t === boss || pack > 1) ? 'swords' : can('fan') && pack > 1 ? 'fan' : can('whirl') && d < 1.6 ? 'whirl' : can('crescent') && S.qi > 40 ? 'crescent' : null; if (pick) { press(pick); S.autoT = 1.1; } }
  return chase(t, dt);
}
const tip = V(), base = V();
function heroHurt(dmg, from, knock = 4) {
  if (S.inv > 0 || ended || S.dead) return; const v = Math.round(dmg * (.9 + R() * .2)); S.hp = Math.max(0, S.hp - v); S.inv = .55; S.flash = 1; num(V(S.pos.x, S.pos.y + 2.2, S.pos.z), v, 'bad'); sfx.hurt(); fx.shake = Math.max(fx.shake, .18); fx.sparks(V(S.pos.x, S.pos.y + 1.1, S.pos.z), 8, AMBER, 5);
  const a = Math.atan2(S.pos.x - from.x, S.pos.z - from.z); S.v.set(Math.sin(a) * knock, 0, Math.cos(a) * knock); if (!S.act?.lock && S.act?.n !== 'whirl') S.act = { n: 'hurt', t: 0, d: .24 };
  if (S.hp <= 0) { S.dead = 1; S.act = null; hitstop = .12; nav.path = []; fx.after(1.5, () => finish(false)); }
}
function updateHero(dt) {
  for (const k in S.cd) S.cd[k] = Math.max(0, S.cd[k] - dt); S.inv -= dt; S.comboT -= dt; if (S.comboT <= 0) S.combo = 0; S.qi = Math.min(100, S.qi + 7 * dt); S.next -= dt; if (!S.dead && S.hp < S.max && !foes().some(f => f.angry)) S.hp = Math.min(S.max, S.hp + 40 * dt);
  if (nav.down && (nav.re -= dt) < 0 && !nav.tgt) { nav.re = .16; point(nav.sx, nav.sy, false); } if (nav.tgt && !nav.tgt.alive) nav.tgt = null;
  let atk = false; if (!S.dead) { if (auto && Math.hypot(inp.x, inp.y) < .1 && !nav.down) atk = autoPlay(dt); else if (nav.tgt && !S.act?.lock) atk = chase(nav.tgt, dt); if (inp.atk || inp.keys.has('KeyJ')) { const t = target(8); if (!t) atk = true; else if (!nav.tgt) { nav.tgt = t; } } }
  inp.wantT -= dt; if (inp.want && !S.dead) { if (useSkill(inp.want) || inp.wantT < 0) inp.want = null; }
  const m = S.dead ? still : moveDir(); let pose = P.idle, rate = 12, sp = 0, blade = false, a = S.act; if (a?.soft && (m.l > .1 || atk)) a = S.act = null; const near = target(6);
  if (atk && !a) { const i = S.next > 0 ? S.chain : 0, t = target(3.6); if (t) face(t); a = S.act = { n: 'atk', i, t: 0, d: ATK[i].d }; S.chain = (i + 1) % 3; S.next = ATK[i].d + .45; S.air = 0; fx.after(ATK[i].hit * .55, sfx.swing); }
  if (a) { const p0 = a.t; a.t += dt; if (a.ev) for (const [t, f] of a.ev) if (p0 <= t && a.t > t) f();
    if (a.n === 'atk') { const A = ATK[a.i], t = target(4), gap = t ? Math.hypot(t.pos.x - S.pos.x, t.pos.z - S.pos.z) - t.r : 9; if (a.t < A.hit + .06 && gap > .75 && t) S.pos.add(fwd(S.yaw, 5 * dt)); pose = track(A.keys, a.t); rate = 34; blade = a.t > A.hit * .4 && a.t < A.hit + .15;
      if (p0 < A.hit && a.t >= A.hit) { const c = S.pos.clone().add(fwd(S.yaw, 1.3)); strike(c.x, c.z, A.r, A.dmg, { knock: a.i === 2 ? 5 : 1.6, big: a.i === 2 ? 1.6 : 1 }); cut(c.x, c.z, A.r); fx.chaff(c, 4, .8, 3); if (a.i === 2) { fx.wave(c.x, c.z, 3, JADE, .45); fx.crack(c.x, c.z, 1.7, JADE, 3); fx.smoke(c, 6, .9, .9); fx.debris(c, 7, 5, .14); fx.shake = Math.max(fx.shake, .14); } }
      if (a.t > A.hit + .16 && atk && a.i < 2) a.d = Math.min(a.d, a.t); if (m.l > .3 && a.t > A.hit + .2) a.d = Math.min(a.d, a.t); }
    if (a.n === 'crescent' || a.n === 'fan') { pose = track([[0, P.b0], [.14, P.b0], [.26, P.b1, 'snap'], [.5, P.b1]], a.t); rate = 32; blade = a.t > .12 && a.t < .4; }
    if (a.n === 'swords') { pose = a.t < .85 ? P.cast : P.point; rate = a.t < .85 ? 14 : 26; }
    if (a.n === 'dragon') { pose = a.t < 1.2 ? P.float : P.point; rate = a.t < 1.2 ? 9 : 24; }
    if (a.n === 'lotus') { pose = P.float; rate = 10; }
    if (a.n === 'whirl') { pose = P.spin; rate = 26; S.yaw += dt * 17; blade = true; if (m.l > .1) S.pos.add(fwd(m.a, 3.4 * dt)); }
    if (a.n === 'calm') { pose = P.sit; rate = 9; S.qi = Math.min(100, S.qi + 30 * dt); if ((a.k = (a.k || 0) + dt) > .5) { a.k = 0; heal(55); fx.wave(S.pos.x, S.pos.z, 1.9, JADE, .8); } if (R() < .7) { const q = R() * 6.28; fx.glow.emit(V(S.pos.x + Math.sin(q) * .9, S.pos.y + .1, S.pos.z + Math.cos(q) * .9), V(0, 1.6 + R(), 0), { c: R() < .5 ? JADE : PALE, life: 1, s0: .06, s1: .01 }); } }
    if (a.n === 'dash') { sp = 17 * (1 - a.t / a.d * .55); S.pos.add(fwd(S.yaw, sp * dt)); pose = P.dash; rate = 30; const p = V(S.pos.x, S.pos.y + .5 + R(), S.pos.z); fx.glow.emit(p, fwd(S.yaw, 4), { c: GOLD, life: .35, s0: .22, s1: .02, streak: .12, a: .6 }); fx.glow.emit(p.clone().setY(S.pos.y + R() * 1.6), fwd(S.yaw, 3), { c: PALE, life: .3, s0: .05, streak: .3 }); }
    if (a.n === 'hurt') { pose = P.hurt; rate = 24; } if (a.t >= a.d) S.act = null; }
  else if (m.l > .1) { const run = lerp(2.2, 5.6, sstep(.2, .85, m.l)); S.spd += (run - S.spd) * damp(9, dt); S.yaw += angDiff(S.yaw, m.a) * damp(13, dt); S.pos.add(fwd(m.a, S.spd * dt)); S.ph += S.spd * dt * 1.6; pose = runPose(S.ph, sstep(2, 5.4, S.spd), 'hero', clamp(angDiff(S.yaw, m.a) * -.25, -.25, .25)); rate = 20; S.step = (S.step || 0) + S.spd * dt; if (S.step > 1.7 && !S.air) { S.step = 0; fx.smoke(S.pos, 1, .15, .45); } }
  else { S.spd = 0; if (near?.angry) { pose = P.guard; S.yaw += angDiff(S.yaw, Math.atan2(near.pos.x - S.pos.x, near.pos.z - S.pos.z)) * damp(4, dt); } }
  S.v.multiplyScalar(Math.exp(-7 * dt)); S.pos.addScaledVector(S.v, dt); for (const f of foes()) { const dx = S.pos.x - f.pos.x, dz = S.pos.z - f.pos.z, d = Math.hypot(dx, dz), q = f === boss ? 1.7 : f.r + .3; if (d < q && d > .01 && f.mode !== 'leap') { S.pos.x = f.pos.x + dx / d * q; S.pos.z = f.pos.z + dz / d * q; } } collide(S.pos, .34);
  const g = H(S.pos.x, S.pos.z); if (S.air || S.vy > 0) { S.vy -= (S.vy < 0 ? 13 : 17) * dt; S.h += S.vy * dt; if (S.h <= 0) { S.h = S.vy = S.air = 0; S.jumps = 0; fx.smoke(S.pos, 5, .5, .7); } if (!S.act) { pose = P.air; rate = 12; } } else { const f = S.act?.float, w = f ? f * Math.sin(Math.PI * clamp(S.act.t / S.act.d)) ** .6 : 0; S.h = f ? w : S.h * Math.exp(-14 * dt); S.jumps = 0; }
  S.pos.y = g + S.h; if (S.dead) { pose = P.dead; rate = 7; }
  hero.toward(pose, rate, dt); hero.root.position.copy(S.pos); hero.root.rotation.y = S.yaw; hero.update(dt, now); S.flash = (S.flash || 0) * Math.exp(-12 * dt); hero.flash(S.flash * .22);
  hero.base.getWorldPosition(base); hero.tip.getWorldPosition(tip); fx.trail.push(base, tip, blade, dt);
}

// ---------- bears roam the valley and come back after a while ----------
class Roamer {
  constructor(sx, z, coat) { this.b = new Bear(scene, coat); this.home = V(-sx, 0, z); this.pos = V(); this.v = V(); this.r = .6; this.name = coat === 'black' ? 'หมีดํา' : 'หมีน้ำตาล'; this.tag = 1.4; this.spawn(); }
  spawn() { Object.assign(this, { alive: true, gone: false, hp: 130, max: 130, st: 'idle', t: 0, wait: 1 + R() * 4, ph: 0, yaw: R() * 6.28, angry: false, stag: 0, fl: 0 }); this.pos.copy(this.home); collide(this.pos, .5); this.b.u.uFade.value = 0; this.b.show(true); }
  hurt(v, kn, st) { this.hp -= v; this.fl = 1; this.v.add(kn); this.stag = Math.max(this.stag, st); this.angry = true; if (this.st !== 'idle') this.st = 'idle'; if (this.hp <= 0) { this.alive = false; this.t = 0; kills++; log(`คุณปราบ${this.name}ได้แล้ว`); const p = this.pos.clone(); fx.after(.8, () => { p.y += .3; fx.chaff(p, 12, .6, 2.5); }); } }
  update(dt) {
    if (this.gone) { if ((this.t += dt) > 14 && !ended) this.spawn(); return; } const d = Math.hypot(S.pos.x - this.pos.x, S.pos.z - this.pos.z), a = Math.atan2(S.pos.x - this.pos.x, S.pos.z - this.pos.z); let mode = 'idle'; this.fl *= Math.exp(-14 * dt); this.v.multiplyScalar(Math.exp(-6 * dt)); this.pos.addScaledVector(this.v, dt); const go = (y, s) => { this.pos.add(fwd(y, s * dt)); this.ph += s * dt * 4.6; mode = 'run'; };
    if (!this.alive) { this.t += dt; mode = 'dead'; this.b.u.uFade.value = sstep(.8, 1.7, this.t); if (this.t > 1.75) { this.gone = true; this.b.show(false); } }
    else if (this.stag > 0) { this.stag -= dt; mode = 'hurt'; }
    else if (this.angry && !S.dead) { if (this.pos.distanceTo(this.home) > 15 || d > 14) { this.angry = false; this.to = [this.home.x, this.home.z]; } this.t += dt; this.wait -= dt;
      if (this.st === 'idle') { this.yaw += angDiff(this.yaw, a) * damp(7, dt); if (d > 2.6) go(this.yaw, 3.6); else if (this.wait < 0) { this.st = 'wind'; this.t = 0; } }
      else if (this.st === 'wind') { mode = 'wind'; if (this.t < .4) this.yaw += angDiff(this.yaw, a) * damp(7, dt); if (this.t > .7) { this.st = 'ram'; this.t = 0; this.did = 0; } }
      else { mode = 'ram'; if (this.t < .3) { this.pos.add(fwd(this.yaw, 10 * dt)); if (!this.did && d < 1.25 && S.h < 1) { this.did = 1; heroHurt(20, this.pos, 5); } } if (this.t > .5) { this.st = 'idle'; this.wait = 1.2 + R() * 1.4; } } }
    else { this.wait -= dt; if (this.to) { const dx = this.to[0] - this.pos.x, dz = this.to[1] - this.pos.z; if (Math.hypot(dx, dz) < .4 || this.wait < -5) { this.to = null; this.wait = 2 + R() * 5; } else { this.yaw += angDiff(this.yaw, Math.atan2(dx, dz)) * damp(4, dt); go(this.yaw, 1.1); } } else if (this.wait < 0) { const q = R() * 6.28, l = 1 + R() * 2.6; this.to = [this.home.x + Math.sin(q) * l, this.home.z + Math.cos(q) * l]; this.wait = 0; } }
    collide(this.pos, .45); this.pos.y = H(this.pos.x, this.pos.z); this.b.root.position.copy(this.pos); this.b.root.rotation.y = this.yaw; this.b.update(dt, now + this.home.x, mode, this.ph); this.b.u.uFlash.value = this.fl * .3;
  }
}
let kills = 0;

// ---------- bandits ----------
class Bandit {
  constructor(kind, i) { this.h = new Human(scene, banditSpec(kind)); this.kind = kind; this.i = i; this.pos = V(); this.v = V(); this.r = .45; this.tag = 2.35; this.name = kind % 3 === 1 ? 'หัวหน้าโจรผาดํา' : 'โจรผาดํา'; this.alive = false; this.h.show(false); }
  spawn(x, z) { Object.assign(this, { alive: true, gone: false, st: 'idle', t: R(), ph: R() * 6, yaw: Math.PI + (R() - .5), stag: 0, angry: false, fl: 0, side: R() < .5 ? -1 : 1, wait: 1 + R() }); this.max = this.hp = this.kind % 3 === 1 ? 360 : 220; this.pos.set(x, H(x, z), z); this.v.set(0, 0, 0); this.h.show(true); this.h.fade(0); this.h.resetCloth(); }
  hurt(v, kn, stag) { this.hp -= v; this.fl = 1; this.v.add(kn); this.stag = Math.max(this.stag, stag); this.st = 'idle'; this.angry = true; for (const b of squad) if (b.alive && b.pos.distanceTo(this.pos) < 14) b.angry = true; if (this.hp <= 0) { this.alive = false; this.t = 0; this.v.multiplyScalar(1.6); fx.after(1.0, () => { const p = this.pos.clone(); p.y += .3; fx.chaff(p, 14, .7, 2.5); }); } }
  update(dt) {
    if (this.gone) return; let pose = P.idle, rate = 12; const d = Math.hypot(S.pos.x - this.pos.x, S.pos.z - this.pos.z), a = Math.atan2(S.pos.x - this.pos.x, S.pos.z - this.pos.z); this.fl *= Math.exp(-14 * dt); this.v.multiplyScalar(Math.exp(-6 * dt)); this.pos.addScaledVector(this.v, dt); let blade = false;
    if (!this.alive) { this.t += dt; pose = P.dead; rate = 8; this.h.fade(sstep(1, 2, this.t)); if (this.t > 2.05) { this.gone = true; this.h.show(false); } }
    else if (this.stag > 0) { this.stag -= dt; pose = P.hurt; rate = 26; }
    else { if (d < 7) this.angry = true;
      if (this.angry && !S.dead) { this.t += dt; if (this.st === 'idle') { this.yaw += angDiff(this.yaw, a) * damp(8, dt); this.wait -= dt; const busy = squad.filter(b => b.alive && b.st !== 'idle').length; if (d < 2.1 && this.wait < 0 && busy < 2) { this.st = 'wind'; this.t = 0; fx.flare(V(this.pos.x, this.pos.y + 1.9, this.pos.z), .6, AMBER, .35); } else { const want = this.wait < .3 ? 1.6 : 3.4; let mv = 0, dir = this.yaw; if (d > want + .3) mv = d > 6 ? 5 : 3; else if (d < want - .8) { mv = 2; dir += Math.PI; } else { mv = 1.3; dir += this.side * 1.57; } this.pos.add(fwd(dir, mv * dt)); this.ph += mv * dt * 1.9 * (dir === this.yaw ? 1 : -.8); pose = runPose(this.ph, sstep(2, 5, mv), 'foe'); rate = 16; } }
        else if (this.st === 'wind') { pose = this.i % 2 ? P.c0 : P.a0; rate = 11; if (this.t < .35) this.yaw += angDiff(this.yaw, a) * damp(6, dt); if (this.t > .62) { this.st = 'hit'; this.t = 0; sfx.swing(); } }
        else if (this.st === 'hit') { pose = this.i % 2 ? P.c1 : P.a1; rate = 30; blade = this.t < .2; if (this.t < .14) this.pos.add(fwd(this.yaw, 6 * dt)); if (!this.did && this.t > .09) { this.did = 1; const c = this.pos.clone().add(fwd(this.yaw, 1.1)); if (Math.hypot(S.pos.x - c.x, S.pos.z - c.z) < 1.25 && S.pos.y - this.pos.y < 1.2) heroHurt(this.kind % 3 === 1 ? 38 : 24, this.pos); } if (this.t > .6) { this.st = 'idle'; this.did = 0; this.wait = 1 + R() * 1.6; this.side = R() < .5 ? -1 : 1; } } }
      for (const b of squad) if (b !== this && b.alive) { const dx = this.pos.x - b.pos.x, dz = this.pos.z - b.pos.z, q = Math.hypot(dx, dz); if (q < 1.1 && q > .01) { this.pos.x += dx / q * (1.1 - q) * .5; this.pos.z += dz / q * (1.1 - q) * .5; } } if (d < .8 && d > .01) { this.pos.x -= Math.sin(a) * (.8 - d); this.pos.z -= Math.cos(a) * (.8 - d); } }
    collide(this.pos, .4); this.pos.y = H(this.pos.x, this.pos.z); this.h.toward(pose, rate, dt); this.h.root.position.copy(this.pos); this.h.root.rotation.y = this.yaw; this.h.update(dt, now); this.h.flash(this.fl * .35); this.h.base.getWorldPosition(base); this.h.tip.getWorldPosition(tip); fx.foeTrails[this.i % 4].push(base, tip, blade, dt);
  }
}

// ---------- stone tiger ----------
const boss = { alive: false, gone: true, pos: V(), v: V(), r: 1.25, name: 'พยัคฆ์ศิลาเฝ้าลานประลอง', hp: 0, max: 4500, yaw: 0, mode: 'idle', t: 0, ph: 0, fl: 0, y: 0, danger: 0 };
Object.assign(boss, {
  spawn() { Object.assign(boss, { alive: true, gone: false, hp: boss.max, mode: 'arrive', t: 0, yaw: Math.PI, y: 14, angry: true, enr: 0, spd: 0, danger: 0, last: '' }); boss.pos.set(ARENA.x, 0, ARENA.z + 2); beast.show(true); fx.warn(ARENA.x, ARENA.z + 2, 4, 4, 0, .85); },
  hurt(v, kn) { boss.hp -= v; boss.fl = 1; boss.v.addScaledVector(kn, .12); if (boss.hp <= 0 && boss.alive) { boss.alive = false; boss.go('dead'); fx.slow = .9; sfx.roar(); fx.burst(boss.pos.x, boss.pos.z, 3, AMBER); boss.danger = 0; fx.after(3.2, () => finish(true)); } },
  go(m) { boss.mode = m; boss.t = 0; boss.did = 0; },
  warn(x, z, r, d) { fx.warn(x, z, r, r, 0, d); boss.danger = d; boss.dx = x; boss.dz = z; boss.dr = r; },
  slam(r, dmg) { fx.burst(boss.pos.x, boss.pos.z, r, AMBER); sfx.boom(); fx.shake = .55; for (let i = 0; i < 11; i++) { const a = i / 11 * 6.28 + R() * .3; fx.shard(boss.pos.x + Math.cos(a) * r * .8, boss.pos.z + Math.sin(a) * r * .8, .7 + R() * .7, .55, Math.PI / 2 - a, AMBER, 1.3); } if (Math.hypot(S.pos.x - boss.pos.x, S.pos.z - boss.pos.z) < r + .3 && S.pos.y - H(S.pos.x, S.pos.z) < 1.1) heroHurt(dmg, boss.pos, 9); },
  update(dt) {
    if (boss.gone) return; const b = boss, d = Math.hypot(S.pos.x - b.pos.x, S.pos.z - b.pos.z), a = Math.atan2(S.pos.x - b.pos.x, S.pos.z - b.pos.z); b.t += dt; b.fl *= Math.exp(-14 * dt); b.danger = Math.max(0, b.danger - dt); b.v.multiplyScalar(Math.exp(-5 * dt)); b.pos.addScaledVector(b.v, dt); let m = 'idle', turn = 0;
    if (b.mode === 'arrive') { m = 'leap'; b.y = Math.max(0, 14 * (1 - (b.t / .85) ** 2)); if (b.y <= 0) { b.slam(4, 30); b.go('roar'); sfx.roar(); } }
    else if (b.mode === 'roar') { m = b.t < .35 ? 'slam' : 'roar'; if (b.t > .4) { fx.shake = Math.max(fx.shake, .12); if (!b.did) { b.did = 1; fx.qi = .9; fx.wave(b.pos.x, b.pos.z, 9, AMBER, .9); } } if (b.t > 1.7) b.go('chase'); }
    else if (b.mode === 'chase') { turn = 3.6; const sp = d > 6 ? 6.6 : 3.2; if (d > 2.9 && !S.dead) { b.pos.add(fwd(b.yaw, sp * dt)); b.ph += sp * dt * (sp > 5 ? 1.55 : 1.9); m = 'run'; b.spd = sp; } if (!b.enr && b.hp < b.max * .5) { b.enr = 1; b.go('roar'); sfx.roar(); } else if (b.t > (b.enr ? .7 : 1.2) && !S.dead) { const pick = d < 3.6 && b.last !== 'raise' ? 'raise' : d > 5 && b.last !== 'aim' && R() < .55 ? 'aim' : 'crouch'; b.go(pick); b.last = pick; if (pick === 'crouch') { b.tx = S.pos.x; b.tz = S.pos.z; b.warn(b.tx, b.tz, 3.5, 1.25); } if (pick === 'aim') { b.yaw = a; const c = b.pos.clone().add(fwd(a, 6.5)); fx.warn(c.x, c.z, 1.7, 6.5, a, .8, 1); b.danger = .8; b.dx = S.pos.x; b.dz = S.pos.z; b.dr = 1.8; } if (pick === 'raise') { const c = b.pos.clone().add(fwd(a, 2.2)); b.warn(c.x, c.z, 2.3, .6); } } }
    else if (b.mode === 'raise') { m = b.t < .58 ? 'raise' : 'swipe'; turn = b.t < .3 ? 4 : 0; if (b.t > .6 && !b.did) { b.did = 1; sfx.swing(); const c = b.pos.clone().add(fwd(b.yaw, 2.3)); fx.smoke(c, 8, 1.2, 1.2); fx.debris(c, 9, 6, .18); fx.crack(c.x, c.z, 2, AMBER, 3); fx.shake = .25; if (Math.hypot(S.pos.x - c.x, S.pos.z - c.z) < 2.3 && S.h < 1.2) heroHurt(52, b.pos, 8); } if (b.t > 1.05) b.go('chase'); }
    else if (b.mode === 'crouch') { m = 'crouch'; turn = 5; if (b.t > .75) { b.go('leap'); b.sx = b.pos.x; b.sz = b.pos.z; } }
    else if (b.mode === 'leap') { m = 'leap'; const k = clamp(b.t / .5); b.pos.x = lerp(b.sx, b.tx, k); b.pos.z = lerp(b.sz, b.tz, k); b.y = Math.sin(k * Math.PI) * 3.6; if (k >= 1) { b.y = 0; b.slam(3.5, 68); b.go('land'); } }
    else if (b.mode === 'land') { m = 'slam'; if (b.t > .75) b.go('chase'); }
    else if (b.mode === 'aim') { m = 'crouch'; if (b.t > .8) { b.go('charge'); sfx.dash(); } }
    else if (b.mode === 'charge') { m = 'run'; b.spd = 16; b.ph += dt * 17; b.pos.add(fwd(b.yaw, 17 * dt)); fx.smoke(b.pos, 1, .8, 1.3); fx.debris(b.pos, 1, 5, .15); fx.chaff(b.pos, 2, 1, 4); cut(b.pos.x, b.pos.z, 1.3); if (!b.did && d < 1.9 && S.h < 1.4) { b.did = 1; heroHurt(60, b.pos, 11); } if (b.t > .72) b.go('land'); }
    else if (b.mode === 'dead') { m = 'dead'; b.y = 0; if (b.t > 1.6) { const k = (b.t - 1.6) / 1.4; beast.root.scale.setScalar(1.3 * (1 - sstep(.3, 1, k) * .999)); if (R() < .6) fx.sparks(V(b.pos.x + (R() - .5) * 2, b.pos.y + R() * 1.6, b.pos.z + (R() - .5) * 2), 3, AMBER, 3, { p: { g: -4, life: 1 } }); if (R() < .3) fx.debris(b.pos, 1, 5, .3); if (k >= 1) { b.gone = true; beast.show(false); beast.root.scale.setScalar(1.3); } } }
    if (turn) b.yaw += angDiff(b.yaw, a) * damp(turn, dt); if (b.mode !== 'leap' && b.mode !== 'arrive') { b.y = 0; collide(b.pos, 1); const ex = b.pos.x - ARENA.x, ez = b.pos.z - ARENA.z, l = Math.hypot(ex, ez), m = ARENA.r + .5; if (l > m) { b.pos.x = ARENA.x + ex / l * m; b.pos.z = ARENA.z + ez / l * m; } } b.pos.y = H(b.pos.x, b.pos.z); beast.root.position.set(b.pos.x, b.pos.y + b.y, b.pos.z); beast.root.rotation.y = b.yaw; beast.update(dt, now, m, b.ph, b.spd); beast.flash(b.fl * .1);
  }
});

// ---------- small story: bears in the fields, bandits in the village, tiger in the arena ----------
let stage = 0, stageT = 0;
function setStage(n) { stage = n; stageT = 0; if (n === 1) [[8.6, 12.4], [10.8, 13.6], [12.4, 12], [15.6, 12.8]].forEach(([sx, z], i) => squad[i].spawn(-sx, z)); }
function quest() { const l = squad.filter(b => b.alive).length; return stage === 0 ? `ล่าหมีในหุบเขา ${Math.min(kills, 4)} จาก 4 ตัว` : stage === 1 ? `ข้ามสะพานไปปราบโจรในหมู่บ้าน เหลือ ${l}` : boss.alive ? 'ปราบพยัคฆ์ศิลา' : boss.done ? 'ลานประลองสงบแล้ว' : 'ไปลานประลองทางทิศเหนือ'; }
function reset(from = 0) {
  ended = false; $('end').hidden = true; fx.clear(); resetCuts(); kills = 0; nav.path = []; nav.tgt = null; for (const b of squad) { b.alive = false; b.gone = true; b.h.show(false); } for (const b of bears) b.spawn(); boss.alive = false; boss.gone = true; boss.done = 0; beast.show(false); beast.root.scale.setScalar(1.3);
  Object.assign(S, { yaw: 0, vy: 0, h: 0, air: 0, hp: S.max, qi: 100, act: null, dead: 0, inv: 1, combo: 0 }); for (const k in S.cd) S.cd[k] = 0; const z = from === 2 ? 20 : -24; S.pos.set(pathX(z), 0, z); S.pos.y = H(S.pos.x, z); view.first = 1; hero.resetCloth(); setStage(from);
}
function finish(win) { if (ended) return; ended = true; if (win) sfx.win(); $('endT').textContent = win ? 'ชนะแล้ว' : 'พลาดท่า'; $('endP').textContent = win ? 'คุณปราบพยัคฆ์ศิลาได้แล้ว นี่คือฉากทดลองทั้งหมดครับ' : 'พุ่งตัวหลบตอนวงแดงขึ้นบนพื้น แล้วค่อยสวนกลับ'; $('end').hidden = false; $('boss').hidden = stage < 2; inp.atk = false; nav.down = 0; }
$('again').onclick = () => reset(0); $('boss').onclick = () => reset(2);

// ---------- fixed high camera ----------
function camera(dt, rdt) {
  const f = playing ? S.pos : hero.root.position, ult = S.act?.n === 'dragon' ? 1.16 : S.act?.n === 'swords' ? 1.1 : boss.alive ? 1.08 : 1; view.d = lerp(view.d, view.base * view.zoom * ult, damp(3.5, dt)); _p.set(f.x, (playing ? S.pos.y - S.h * .7 : f.y) + 1, f.z + (playing ? .9 : -1)); { const hv = view.d * Math.tan(cam.fov * .00873), mx = Math.max(0, 43 - hv * cam.aspect), hz = hv / Math.sin(view.pitch); _p.x = clamp(_p.x, -mx, mx); _p.z = clamp(_p.z, Math.min(-45 + hz, 0), Math.max(44 - hz, 0)); } if (view.first) { view.at.copy(_p); view.first = 0; } view.at.lerp(_p, damp(11, dt));
  const s = fx.shake * .5; view.shakeT += rdt * 38; const n = view.shakeT; cam.position.set(view.at.x + Math.sin(n * 1.1) * s, view.at.y + Math.sin(view.pitch) * view.d + Math.sin(n * 1.7 + 1) * s, view.at.z - Math.cos(view.pitch) * view.d + Math.cos(n * 1.3) * s); cam.lookAt(view.at); cam.updateMatrixWorld();
}

// ---------- HUD ----------
const mapC = $('map').getContext('2d'), mapBg = document.createElement('canvas'), MAP = { x: 27, z0: -36, z1: 42, k: 13 }; let hudT = 0, foeShown = null;
// The minimap and the portrait are photographs of the real scene taken while loading
function photograph() {
  const w = MAP.x * 2 * MAP.k, h = (MAP.z1 - MAP.z0) * MAP.k, o = new T.OrthographicCamera(-MAP.x, MAP.x, (MAP.z1 - MAP.z0) / 2, -(MAP.z1 - MAP.z0) / 2, 1, 120), zc = (MAP.z0 + MAP.z1) / 2; o.up.set(0, 0, 1); o.position.set(0, 60, zc); o.lookAt(0, 0, zc); o.updateMatrixWorld();
  const L = flora.uL.value.clone(), pr = renderer.getPixelRatio(); flora.uL.value.set(100, 100); renderer.setPixelRatio(1); renderer.setSize(w, h, false); post.size(w, h); updateWorld(world, o, V(0, -50, zc)); flora.uCam.value.set(0, zc); const c0 = hero.root.visible; hero.show(false); bears.forEach(b => b.b.show(false)); post.render(scene, o); hero.show(c0); bears.forEach(b => b.b.show(true)); mapBg.width = w; mapBg.height = h; mapBg.getContext('2d').drawImage(renderer.domElement, 0, 0); flora.uL.value.copy(L);
  const f = new T.PerspectiveCamera(20, 1, .1, 60), p = hero.root.position, y = p.y + 1.66 * 1.2; hero.toward(P.idle, 99, 1); hero.root.rotation.y = Math.PI + .55; hero.resetCloth(); for (let i = 0; i < 20; i++) hero.update(.03, i * .03); renderer.setSize(400, 400, false); post.size(400, 400); f.position.set(p.x, y + .12, p.z - 2.1); f.lookAt(p.x, y - .02, p.z); f.updateMatrixWorld(); updateWorld(world, f, p); post.render(scene, f); $('face').getContext('2d').drawImage(renderer.domElement, 0, 0, 200, 200); hero.root.rotation.y = 0; hero.resetCloth(); renderer.setPixelRatio(pr); resize();
}
function hud() {
  $('hp').style.transform = `scaleX(${S.hp / S.max})`; $('mp').style.transform = `scaleX(${S.qi / 100})`; const f = boss.alive ? boss : nav.tgt;
  if ((hudT -= 1) < 0) { hudT = 5; $('hpT').textContent = Math.ceil(S.hp) + ' / ' + S.max; $('mpT').textContent = Math.floor(S.qi) + ' / 100'; const q = quest(); if ($('quest').textContent !== q) $('quest').textContent = q; if (said !== stage) { said = stage; log(['ภารกิจ: ล่าหมีในหุบเขา 4 ตัว', 'ภารกิจ: ข้ามสะพานไปปราบโจร', 'ภารกิจ: ไปลานประลองทางทิศเหนือ'][stage], 'm'); } $('xy').textContent = `หุบเขาใบแดง ${Math.round(100 - S.pos.x)},${Math.round(100 + S.pos.z)}`; $('strip').style.transform = `scaleX(${clamp(stage === 0 ? kills / 12 : stage === 1 ? 1 / 3 + squad.filter(b => !b.alive).length / 12 : 2 / 3 + (boss.alive ? (1 - boss.hp / boss.max) / 3 : ended ? 1 / 3 : 0))})`; $('combo').hidden = S.combo < 3; $('combo').firstElementChild.textContent = S.combo; BTN.orb.querySelector('u').style.height = 100 - S.qi + '%';
    for (const [n] of SK) { const c = S.cd[n], b = BTN[n]; b.style.setProperty('--c', c / CD[n] * 100 + '%'); b.querySelector('em').textContent = c > .05 ? Math.ceil(c) : ''; b.classList.toggle('low', S.qi < COST[n]); }
    const c = mapC, W = 400, HH = 336, k = 12, r = k / MAP.k, X = x => W / 2 - (x - S.pos.x) * k, Z = z => HH / 2 - (z - S.pos.z) * k; c.fillStyle = '#3f4a24'; c.fillRect(0, 0, W, HH); c.drawImage(mapBg, X(MAP.x), Z(MAP.z1), mapBg.width * r, mapBg.height * r); for (const o of foes()) { c.fillStyle = '#ff3b22'; c.strokeStyle = '#fff8'; c.lineWidth = 2; c.beginPath(); c.arc(X(o.pos.x), Z(o.pos.z), o === boss ? 13 : 7, 0, 7); c.fill(); c.stroke(); } c.save(); c.translate(W / 2, HH / 2); c.rotate(-S.yaw); c.fillStyle = '#ffe15a'; c.strokeStyle = '#5b3408'; c.lineWidth = 4; c.lineJoin = 'round'; c.beginPath(); c.moveTo(0, -22); c.lineTo(15, 17); c.lineTo(0, 8); c.lineTo(-15, 17); c.closePath(); c.stroke(); c.fill(); c.restore(); }
  $('foe').hidden = !f; if (f) { if (foeShown !== f) { foeShown = f; $('foeN').textContent = f.name; } const s = `scaleX(${Math.max(0, f.hp) / f.max})`; $('foeH').style.transform = s; $('foeL').style.transform = s; }
}

// ---------- main loop ----------
function step(rdt) {
  let dt = rdt; if (hitstop > 0) { hitstop -= rdt; dt *= .06; } else if (fx.slow > 0) { fx.slow -= rdt; dt *= .32; } now += dt; time.value = now;
  if (playing) { updateHero(dt); for (const b of bears) b.update(dt); for (const b of squad) b.update(dt); boss.update(dt); stageT += dt; if (stage === 0 && kills >= 4) setStage(1); else if (stage === 1 && stageT > .5 && !squad.some(b => b.alive)) setStage(2); else if (stage === 2 && boss.gone && !boss.done && !ended && Math.hypot(S.pos.x - ARENA.x, S.pos.z - ARENA.z) < 9.5) { boss.spawn(); boss.done = 1; } else if (stage === 2 && auto && boss.gone && !boss.done && !nav.path.length) goTo(ARENA.x, ARENA.z - 5); }
  else { hero.toward(P.idle, 10, dt); hero.update(dt, now); for (const b of bears) b.update(dt); }
  camera(dt, rdt); updateWorld(world, cam, playing ? S.pos : hero.root.position); fx.update(dt, cam, view.at); if (playing) hud(); drawNums(rdt); drawTags();
  mark.t -= rdt; mark.visible = mark.t > 0; mark.scale.setScalar(.6 + mark.t * 1.6); const t = nav.tgt; ring.visible = !!t?.alive && playing; if (t) { ring.position.set(t.pos.x, t.pos.y + .09, t.pos.z); ring.scale.setScalar(t.r * 1.5 + Math.sin(now * 6) * .04); }
  const pu = flora.uPush.value, L = [[S.pos, .9, S.h > .8 ? 0 : .8], ...foes().sort((a, b) => a.pos.distanceToSquared(S.pos) - b.pos.distanceToSquared(S.pos)).slice(0, 5).map(f => [f.pos, f.r + .5, f.y > 1 ? 0 : .85])]; pu.forEach((p, i) => L[i] ? p.set(L[i][0].x, L[i][0].z, L[i][1], L[i][2]) : p.set(0, 0, 1, 0));
  const u = post.final.uniforms; u.qi.value = fx.qi; u.time.value = now % 10; u.hurt.value = Math.max((S.flash || 0) * .5, S.hp < S.max * .25 && playing ? .35 + .15 * Math.sin(now * 5) : 0);
}
let frame = 0;
const draw = () => { renderer.info.reset(); renderer.shadowMap.autoUpdate = Q.den > .75 || !(++frame & 1); post.render(scene, cam); };
let last = 0, raf = 0;
function loop(t) { raf = requestAnimationFrame(loop); const ms = Math.min(t - last, 250); last = t; step(clamp(ms / 1000, .001, .045)); draw(); if (ms < 250 || Q.den > .45) tune(ms); }
document.addEventListener('visibilitychange', () => { pauseAudio(document.hidden); last = performance.now(); inp.atk = false; nav.down = 0; });
$('view').addEventListener('webglcontextlost', e => { e.preventDefault(); cancelAnimationFrame(raf); $('title').classList.remove('off'); $('goT').textContent = 'โหลดหน้าใหม่'; $('how').textContent = 'เครื่องคืนหน่วยความจํากราฟิกไปแล้ว แตะปุ่มเพื่อเริ่มใหม่'; $('go').onclick = () => location.reload(); });

async function boot() {
  const tick = async (p, s) => { $('load').style.transform = `scaleX(${p})`; if (s) $('goT').textContent = s; await new Promise(r => setTimeout(r, 30)); };
  buildDock(); resize(); await tick(.1, 'กําลังปลูกสวนดอกไม้'); world = buildWorld(scene, renderer, { mobile }); buildNav();
  await tick(.55, 'กําลังตีกระบี่'); hero = new Human(scene, heroSpec); squad = [0, 1, 2, 3].map(i => new Bandit(i, i)); await tick(.7, 'กําลังปลุกมังกรหยก'); beast = new Beast(scene); fx = new FX(scene, mobile);
  bears = [[-2.8, -20.2, 'black'], [3.4, -17.6, 'black'], [.2, -13.2, 'brown'], [-2.6, -28.2, 'brown'], [9.6, -27.4, 'black'], [5.4, -5.8, 'black'], [-1.4, -7.4, 'black'], [-9.8, 12.4, 'brown'], [5.6, 14.4, 'black']].map(p => new Roamer(...p));
  await tick(.85, 'กําลังวาดแผนที่'); const hx = pathX(-23); hero.root.position.set(hx, H(hx, -23), -23); hero.root.updateMatrixWorld(true); hero.resetCloth(); view.first = 1; photograph();
  // draw every effect once so that the first skill does not stutter
  const hid = [...squad.map(b => b.h), beast, { show: v => { for (const o of [...fx.cres, ...fx.cracks.map(c => c.mesh), ...fx.waves.map(c => c.mesh), ...fx.warns.map(c => c.mesh), ...fx.goldTrails.map(c => c.mesh), fx.sw, fx.lo, fx.dg0, mark, ring]) o.visible = v; } }]; hid.forEach(h => h.show(true)); step(.016); draw(); hid.forEach(h => h.show(false)); step(.016); draw();
  await tick(1, 'เริ่มเล่น'); $('go').disabled = false; $('go').onclick = () => { startAudio(); playing = true; $('title').classList.add('off'); $('hud').hidden = false; reset(0); };
  if (TEST) window.game = { step, draw, S, boss, fx, view, inp, nav, squad, bears, press, reset, setAuto, setStage, goTo, info: () => ({ ...renderer.info.render, pr: Q.pr, stage, now, kills }), canvas: $('view') }; else { last = performance.now(); raf = requestAnimationFrame(loop); }
}
boot().catch(e => { console.error(e); $('goT').textContent = 'เปิดฉากไม่สําเร็จ'; $('how').textContent = 'เครื่องนี้อาจไม่รองรับกราฟิก 3D ลองเปิดด้วย Chrome หรือ Safari รุ่นล่าสุด'; });
