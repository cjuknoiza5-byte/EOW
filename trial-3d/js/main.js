import * as T from 'three';
import { clamp, lerp, sstep, damp, angDiff } from './util.js';
import { time } from './shade.js';
import { buildWorld, updateWorld, setFloraDensity, resetCuts, flora, H, pathX, obstacles, ARENA, cut } from './world.js';
import { Post } from './post.js';
import { Human, heroSpec, banditSpec, P, track, runPose } from './human.js';
import { Beast } from './beast.js';
import { FX, JADE, AMBER, PALE } from './fx.js';
import { sfx, startAudio, setSound, pauseAudio } from './audio.js';

const $ = id => document.getElementById(id), V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), R = Math.random;
const touch = matchMedia('(pointer:coarse)').matches, mobile = touch || innerWidth < 700;
const renderer = new T.WebGLRenderer({ canvas: $('view'), antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: location.hash === '#test' });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap; renderer.info.autoReset = false;
const scene = new T.Scene(), cam = new T.PerspectiveCamera(50, 1, .15, 700), post = new Post(renderer);
let world, fx, hero, beast, squad = [], ready = false, playing = false, ended = false, now = 0;

// ---------- screen size and automatic quality ----------
const Q = { pr: Math.min(devicePixelRatio || 1, mobile ? 1.6 : 1.5), den: 1, ema: 16, wait: 0 };
Q.max = Q.pr;
function resize() {
  const w = innerWidth || 1, h = innerHeight || 1; renderer.setPixelRatio(Q.pr); renderer.setSize(w, h, false); post.size(Math.round(w * Q.pr), Math.round(h * Q.pr));
  cam.aspect = w / h; cam.fov = w > h ? 50 : 64; cam.updateProjectionMatrix();
}
addEventListener('resize', resize);
function tune(ms) { // drop resolution and field density when frames run long, recover slowly
  Q.ema += (Math.min(ms, 80) - Q.ema) * .04; if ((Q.wait -= ms) > 0) return;
  if (Q.ema > 23 && (Q.pr > .8 || Q.den > .45)) { Q.pr = Math.max(.8, Q.pr * .87); Q.den = Math.max(.45, Q.den * .84); }
  else if (Q.ema < 17.5 && Q.pr < Q.max && !Q.dropped) { Q.pr = Math.min(Q.max, Q.pr * 1.08); } else return;
  if (Q.ema > 23) Q.dropped = 1; Q.wait = 1600; setFloraDensity(Q.den); resize();
}

// ---------- input ----------
const inp = { x: 0, y: 0, keys: new Set(), atk: false, want: null, wantT: 0, drag: 0 };
const view = { yaw: 0, pitch: .2, dist: 5.4, pos: V(), at: V(), shakeT: 0 };
const press = n => { inp.want = n; inp.wantT = .35; };
const pointers = new Map();
$('view').addEventListener('pointerdown', e => { if (!playing) return; $('view').setPointerCapture(e.pointerId); const stick = e.pointerType !== 'mouse' && e.clientX < innerWidth * .45 && ![...pointers.values()].some(p => p.stick); pointers.set(e.pointerId, { stick, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY }); if (stick) { const s = $('stick'), r = s.offsetWidth / 2; s.style.left = clamp(e.clientX - r, 4, innerWidth) + 'px'; s.style.top = clamp(e.clientY - r, 4, innerHeight - r * 2 - 4) + 'px'; s.style.bottom = 'auto'; } else if (e.pointerType === 'mouse' && e.button === 0) inp.atk = true; });
$('view').addEventListener('pointermove', e => { const p = pointers.get(e.pointerId); if (!p) return; if (p.stick) { const r = $('stick').offsetWidth / 2, dx = (e.clientX - p.x0) / r, dy = (e.clientY - p.y0) / r, l = Math.max(1, Math.hypot(dx, dy)); inp.x = dx / l; inp.y = -dy / l; $('stick').firstElementChild.style.transform = `translate(${inp.x * r * .6}px,${-inp.y * r * .6}px)`; } else { view.yaw -= (e.clientX - p.x) * .0052; view.pitch = clamp(view.pitch + (e.clientY - p.y) * .004, -.12, 1.0); inp.drag = 1.6; } p.x = e.clientX; p.y = e.clientY; });
const lift = e => { const p = pointers.get(e.pointerId); if (!p) return; pointers.delete(e.pointerId); if (p.stick) { inp.x = inp.y = 0; $('stick').firstElementChild.style.transform = ''; $('stick').style.cssText = ''; } else inp.atk = false; };
for (const n of ['pointerup', 'pointercancel']) $('view').addEventListener(n, lift);
$('view').addEventListener('wheel', e => { view.dist = clamp(view.dist + Math.sign(e.deltaY) * .5, 3.2, 9); e.preventDefault(); }, { passive: false });
document.addEventListener('touchmove', e => e.preventDefault(), { passive: false }); document.addEventListener('contextmenu', e => e.preventDefault());
const BTN = { b1: 'crescent', b2: 'swords', b3: 'dragon', bDash: 'dash', bJump: 'jump' };
for (const [id, n] of Object.entries(BTN)) { $(id).addEventListener('pointerdown', e => { e.preventDefault(); press(n); }); $(id).addEventListener('click', e => { if (!e.detail) press(n); }); }
$('bAtk').addEventListener('pointerdown', e => { e.preventDefault(); $('bAtk').setPointerCapture(e.pointerId); inp.atk = true; }); for (const n of ['pointerup', 'pointercancel']) $('bAtk').addEventListener(n, () => inp.atk = false);
const KEY = { Digit1: 'crescent', Digit2: 'swords', Digit3: 'dragon', ShiftLeft: 'dash', KeyK: 'dash', Space: 'jump' };
addEventListener('keydown', e => { if (!playing) { return; } if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault(); if (e.repeat) return; inp.keys.add(e.code); if (KEY[e.code]) press(KEY[e.code]); });
addEventListener('keyup', e => inp.keys.delete(e.code)); addEventListener('blur', () => { inp.keys.clear(); inp.atk = false; });
if (!touch) for (const [id, k] of Object.entries({ bAtk: 'J', b1: '1', b2: '2', b3: '3', bDash: 'Shift', bJump: 'Space' })) $(id).dataset.key = k;
$('how').textContent = touch ? 'นิ้วซ้ายลากเพื่อเดิน นิ้วขวาลากเพื่อหมุนกล้อง หมุนจอแนวนอนจะเห็นฉากกว้างขึ้น' : 'เดินด้วย W A S D ลากเมาส์หมุนกล้อง คลิกหรือ J เพื่อฟัน ปุ่ม 1 2 3 ใช้วิชา Space เหินตัว Shift พุ่งตัว';
let auto = false; const setAuto = v => { auto = v; $('auto').setAttribute('aria-pressed', v); }; $('auto').onclick = () => setAuto(!auto);
let sound = true; $('snd').onclick = () => { sound = !sound; setSound(sound); $('snd').setAttribute('aria-pressed', sound); };

// ---------- floating numbers ----------
const nums = Array.from({ length: 26 }, () => { const e = document.createElement('span'); $('nums').append(e); return { e, t: 9, p: V() }; }); let ni = 0;
function num(p, v, cls = '') { const n = nums[ni = (ni + 1) % nums.length]; n.t = 0; n.p.copy(p); n.p.x += (R() - .5) * .5; n.p.y += R() * .3; n.vx = (R() - .5) * 60; n.e.textContent = v; n.e.className = cls; }
const _p = V();
function drawNums(dt) { for (const n of nums) { if (n.t > .9) { if (n.live) { n.e.style.opacity = 0; n.live = 0; } continue; } n.live = 1; n.t += dt; _p.copy(n.p).project(cam); const k = n.t / .9, s = 1 + .7 * Math.max(0, 1 - n.t * 8); n.e.style.opacity = _p.z < 1 ? 1 - sstep(.6, 1, k) : 0; n.e.style.transform = `translate(${(_p.x * .5 + .5) * innerWidth + n.vx * k}px,${(.5 - _p.y * .5) * innerHeight - 50 * (1 - (1 - k) ** 2)}px) translate(-50%,-50%) scale(${s})`; } }

// ---------- shared movement ----------
function collide(p, r) {
  for (const o of obstacles) { const dx = p.x - o.x, dz = p.z - o.z, m = r + o.r, d2 = dx * dx + dz * dz; if (d2 < m * m && d2 > 1e-6) { const d = Math.sqrt(d2); p.x = o.x + dx / d * m; p.z = o.z + dz / d * m; } }
  p.x = clamp(p.x, -40, 40); p.z = clamp(p.z, -53, 47);
}
const foes = () => { const l = squad.filter(b => b.alive); if (boss.alive) l.push(boss); return l; };
const nearest = (p, max = 99) => { let b = null, d = max; for (const f of foes()) { const q = Math.hypot(f.pos.x - p.x, f.pos.z - p.z) - f.r; if (q < d) { d = q; b = f; } } return b; };
let hitstop = 0;
function strike(x, z, r, dmg, { knock = 3, set, big = 1, stag = .35, y = 1.1 } = {}) {
  let n = 0; for (const f of foes()) { if (set?.has(f)) continue; const d = Math.hypot(f.pos.x - x, f.pos.z - z); if (d > r + f.r) continue; set?.add(f); n++;
    const crit = R() < .22, v = Math.round(dmg * (.88 + R() * .24) * (crit ? 1.6 : 1)), a = Math.atan2(f.pos.x - S.pos.x, f.pos.z - S.pos.z); f.hurt(v, V(Math.sin(a) * knock, 0, Math.cos(a) * knock), stag);
    const p = V(f.pos.x, f.pos.y + y * (f === boss ? 1.3 : 1), f.pos.z); p.x -= Math.sin(a) * f.r * .6; p.z -= Math.cos(a) * f.r * .6; fx.impact(p, big); num(p.setY(p.y + .8), v, crit ? 'crit' : ''); S.combo++; S.comboT = 3; S.qi = Math.min(100, S.qi + 2.2); }
  if (n) { hitstop = Math.max(hitstop, .035 + .02 * big); sfx.hit(); } return n;
}

// ---------- hero ----------
const S = { pos: V(0, 0, -47), yaw: 0, vy: 0, air: 0, jumps: 0, hp: 600, max: 600, qi: 100, act: null, ph: 0, spd: 0, inv: 0, combo: 0, comboT: 0, next: 0, chain: 0, cd: { crescent: 0, swords: 0, dragon: 0, dash: 0 }, v: V() };
const CD = { crescent: 3.5, swords: 9, dragon: 15, dash: .9 }, COST = { crescent: 12, swords: 26, dragon: 45, dash: 0 };
const ATK = [
  { d: .46, hit: .16, keys: [[0, P.a0], [.09, P.a0], [.2, P.a1, 'snap'], [.4, P.a1]], dmg: 26, r: 1.5 },
  { d: .44, hit: .13, keys: [[0, P.b0], [.07, P.b0], [.18, P.b1, 'snap'], [.38, P.b1]], dmg: 28, r: 1.5 },
  { d: .74, hit: .36, keys: [[0, P.c0], [.24, P.c0], [.36, P.c1, 'snap'], [.62, P.c1]], dmg: 58, r: 2.2 }];
const fwd = (y, l = 1) => V(Math.sin(y) * l, 0, Math.cos(y) * l);
function face(t) { if (t) S.yaw = Math.atan2(t.pos.x - S.pos.x, t.pos.z - S.pos.z); }
function useSkill(n) {
  if (n === 'jump') { if (S.jumps < 2 && !(S.act?.lock)) { S.vy = S.jumps ? 7.4 : 7; S.jumps++; S.air = 1; S.act = null; sfx.jump(); fx.smoke(S.pos, 6, .5, .7); fx.chaff(S.pos, 10, .5, 3); if (S.jumps === 2) fx.wave(S.pos.x, S.pos.z, 1.8, JADE, .4); } return true; }
  if (S.cd[n] > 0 || S.qi < COST[n] || S.act?.lock) return false; S.cd[n] = CD[n]; S.qi -= COST[n]; const t = nearest(S.pos, n === 'dash' ? 0 : 16);
  if (n === 'dash') { const m = moveDir(); if (m.l > .1) S.yaw = m.a; S.act = { n, t: 0, d: .3, lock: 0 }; S.inv = .36; sfx.dash(); fx.smoke(S.pos, 5, .5, .8); fx.chaff(S.pos, 8, .5, 3); return true; }
  face(t); S.vy = 0;
  if (n === 'crescent') { S.act = { n, t: 0, d: .62, lock: 1, ev: [[.2, () => { sfx.crescent(); const set = new Set(), o = S.pos.clone().add(fwd(S.yaw, .6)); fx.shake = .2; fx.flare(V(o.x, o.y + 1.1, o.z), 2.4, JADE, .18); fx.crescent(o, S.yaw, { tilt: .42, onStep: (x, z, w) => strike(x, z, w * .8, 92, { knock: 6, set, big: 1.6, stag: .6 }) }); fx.after(.13, () => fx.crescent(o, S.yaw, { tilt: -.42, len: 11, size: 2, ground: false })); }]] }; }
  if (n === 'swords') { const c = t ? t.pos.clone() : S.pos.clone().add(fwd(S.yaw, 6)); S.act = { n, t: 0, d: 1.3, lock: 1, float: .5, ev: [[.05, () => { sfx.rise(); let spot = t; const at = () => { if (!spot?.alive) spot = nearest(S.pos, 16); return spot ? spot.pos : c; }; fx.swordRain(S.pos, S.yaw, at, 2.8, (p, r, last) => { if (last) sfx.boom(); else sfx.sword(); strike(p.x, p.z, r, last ? 85 : 22, { knock: last ? 7 : .6, big: last ? 1.8 : .7, stag: .4 }); }); }]] }; S.inv = 1; }
  if (n === 'dragon') { const c = t ? t.pos.clone() : S.pos.clone().add(fwd(S.yaw, 7)); S.act = { n, t: 0, d: 1.75, lock: 1, float: 1.1, ev: [[.02, () => { sfx.dragon(); fx.dragon(S.pos, S.yaw, c, (p, r) => { sfx.boom(); strike(p.x, p.z, r, 320, { knock: 10, big: 2.4, stag: 1 }); }); }]] }; S.inv = 2.4; }
  return true;
}
function moveDir() {
  let x = inp.x, y = inp.y; const k = inp.keys; if (k.has('KeyW') || k.has('ArrowUp')) y += 1; if (k.has('KeyS') || k.has('ArrowDown')) y -= 1; if (k.has('KeyD') || k.has('ArrowRight')) x += 1; if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
  if (auto && Math.hypot(x, y) < .1) return autoMove; const l = Math.min(1, Math.hypot(x, y)); return { a: view.yaw - Math.atan2(x, y), l };
}
const autoMove = { a: 0, l: 0 };
function autoPlay() {
  autoMove.l = 0; const t = nearest(S.pos, 60); if (!t) return; const d = Math.hypot(t.pos.x - S.pos.x, t.pos.z - S.pos.z) - t.r;
  let a = Math.atan2(t.pos.x - S.pos.x, t.pos.z - S.pos.z); if (d > 12 && S.pos.z < t.pos.z) { const z = S.pos.z + 5; a = Math.atan2(pathX(z) - S.pos.x, z - S.pos.z); }
  if (t === boss && boss.danger && Math.hypot(boss.dx - S.pos.x, boss.dz - S.pos.z) < boss.dr + .6 && S.inv <= 0) { autoMove.a = Math.atan2(S.pos.x - boss.dx, S.pos.z - boss.dz) + .3; autoMove.l = 1; if (boss.danger < .3) press('dash'); return; }
  if (d > 1.5) { autoMove.a = a; autoMove.l = 1; } if (inp.want || S.act?.lock) return;
  if (d < 9) { if (S.cd.dragon <= 0 && S.qi >= COST.dragon && (t === boss || foes().length > 1)) press('dragon'); else if (S.cd.swords <= 0 && S.qi >= COST.swords + 10) press('swords'); else if (S.cd.crescent <= 0 && S.qi >= COST.crescent + 8) press('crescent'); }
  autoAtk = d < 1.9;
}
let autoAtk = false; const tip = V(), base = V();
function heroHurt(dmg, from, knock = 4) {
  if (S.inv > 0 || ended || S.dead) return; const v = Math.round(dmg * (.9 + R() * .2)); S.hp = Math.max(0, S.hp - v); S.inv = .55; S.flash = 1; num(V(S.pos.x, S.pos.y + 2, S.pos.z), v, 'bad'); sfx.hurt(); fx.shake = Math.max(fx.shake, .2); fx.sparks(V(S.pos.x, S.pos.y + 1.1, S.pos.z), 8, AMBER, 5);
  const a = Math.atan2(S.pos.x - from.x, S.pos.z - from.z); S.v.set(Math.sin(a) * knock, 0, Math.cos(a) * knock); if (!S.act?.lock) S.act = { n: 'hurt', t: 0, d: .3 };
  if (S.hp <= 0) { S.dead = 1; S.act = null; hitstop = .12; fx.after(1.5, () => finish(false)); }
}
function updateHero(dt) {
  for (const k in S.cd) S.cd[k] = Math.max(0, S.cd[k] - dt); S.inv -= dt; S.comboT -= dt; if (S.comboT <= 0) S.combo = 0; S.qi = Math.min(100, S.qi + 7 * dt); S.next -= dt; if (!S.dead && S.hp < S.max && !foes().some(f => f.angry)) S.hp = Math.min(S.max, S.hp + 40 * dt);
  autoAtk = false; if (auto && !S.dead) autoPlay(); inp.wantT -= dt; if (inp.want && !S.dead) { if (useSkill(inp.want) || inp.wantT < 0) inp.want = null; }
  const m = S.dead ? { a: 0, l: 0 } : moveDir(), atk = !S.dead && (inp.atk || inp.keys.has('KeyJ') || autoAtk); let pose = P.idle, rate = 12, sp = 0, blade = false, a = S.act; const target = nearest(S.pos, 7);
  if (atk && !a) { const i = S.next > 0 ? S.chain : 0, t = nearest(S.pos, 3.6); if (t) face(t); else if (m.l > .2) S.yaw = m.a; a = S.act = { n: 'atk', i, t: 0, d: ATK[i].d }; S.chain = (i + 1) % 3; S.next = ATK[i].d + .45; S.air = 0; fx.after(ATK[i].hit * .55, sfx.swing); }
  if (a) { const p0 = a.t; a.t += dt; if (a.ev) for (const [t, f] of a.ev) if (p0 <= t && a.t > t) f();
    if (a.n === 'atk') { const A = ATK[a.i], t = nearest(S.pos, 4), gap = t ? Math.hypot(t.pos.x - S.pos.x, t.pos.z - S.pos.z) - t.r : 9; if (a.t < A.hit + .06 && gap > .75) sp = a.i === 2 ? 6.5 : 5; S.pos.add(fwd(S.yaw, sp * dt)); pose = track(A.keys, a.t); rate = 34; blade = a.t > A.hit * .4 && a.t < A.hit + .15;
      if (p0 < A.hit && a.t >= A.hit) { const c = S.pos.clone().add(fwd(S.yaw, 1.25)); strike(c.x, c.z, A.r, A.dmg, { knock: a.i === 2 ? 7 : 2.4, big: a.i === 2 ? 1.6 : 1 }); cut(c.x, c.z, A.r); fx.chaff(c, 4, .8, 3); if (a.i === 2) { fx.wave(c.x, c.z, 3, JADE, .45); fx.crack(c.x, c.z, 1.7, JADE, 3); fx.smoke(c, 6, .9, .9); fx.debris(c, 7, 5, .14); fx.shake = Math.max(fx.shake, .16); } }
      if (a.t > A.hit + .16 && atk && a.i < 2) a.d = Math.min(a.d, a.t); if (m.l > .3 && a.t > A.hit + .2) a.d = Math.min(a.d, a.t); }
    if (a.n === 'crescent') { pose = track([[0, P.b0], [.14, P.b0], [.26, P.b1, 'snap'], [.5, P.b1]], a.t); rate = 32; blade = a.t > .12 && a.t < .4; }
    if (a.n === 'swords') { pose = a.t < .85 ? P.cast : P.point; rate = a.t < .85 ? 14 : 26; }
    if (a.n === 'dragon') { pose = a.t < 1.2 ? P.float : P.point; rate = a.t < 1.2 ? 9 : 24; }
    if (a.n === 'dash') { sp = 17 * (1 - a.t / a.d * .55); S.pos.add(fwd(S.yaw, sp * dt)); pose = P.dash; rate = 30; const p = V(S.pos.x, S.pos.y + .5 + R(), S.pos.z); fx.glow.emit(p, fwd(S.yaw, 4), { c: JADE, life: .35, s0: .22, s1: .02, streak: .12, a: .6 }); fx.glow.emit(p.clone().setY(S.pos.y + R() * 1.6), fwd(S.yaw, 3), { c: PALE, life: .3, s0: .05, streak: .3 }); }
    if (a.n === 'hurt') { pose = P.hurt; rate = 24; } if (a.t >= a.d) S.act = null; }
  else if (m.l > .1) { const run = lerp(2.2, 6.6, sstep(.2, .85, m.l)); S.spd += (run - S.spd) * damp(9, dt); S.yaw += angDiff(S.yaw, m.a) * damp(11, dt); S.pos.add(fwd(S.yaw, S.spd * dt)); S.ph += S.spd * dt * 1.72; const lean = clamp(angDiff(S.yaw, m.a) * -.25, -.25, .25); pose = runPose(S.ph, sstep(2, 6, S.spd), 'hero', lean); rate = 20; sp = S.spd; S.step = (S.step || 0) + S.spd * dt; if (S.step > 1.7 && !S.air) { S.step = 0; fx.smoke(S.pos, 1, .15, .45); } }
  else { S.spd = 0; if (target) { pose = P.guard; S.yaw += angDiff(S.yaw, Math.atan2(target.pos.x - S.pos.x, target.pos.z - S.pos.z)) * damp(4, dt); } }
  S.v.multiplyScalar(Math.exp(-7 * dt)); S.pos.addScaledVector(S.v, dt); if (boss.alive) { const dx = S.pos.x - boss.pos.x, dz = S.pos.z - boss.pos.z, d = Math.hypot(dx, dz); if (d < 1.6 && d > .01 && boss.mode !== 'leap') { S.pos.x = boss.pos.x + dx / d * 1.6; S.pos.z = boss.pos.z + dz / d * 1.6; } } collide(S.pos, .35);
  const g = H(S.pos.x, S.pos.z); if (S.air || S.vy > 0) { S.vy -= (S.vy < 0 ? 13 : 17) * dt; S.h = (S.h || 0) + S.vy * dt; if (S.h <= 0) { S.h = S.vy = S.air = 0; S.jumps = 0; fx.smoke(S.pos, 5, .5, .7); } if (!S.act) { pose = P.air; rate = 12; } } else { const f = S.act?.float; const w = f ? f * Math.sin(Math.PI * clamp(S.act.t / S.act.d)) ** .6 : 0; S.h = f ? w : (S.h || 0) * Math.exp(-14 * dt); S.jumps = 0; }
  S.pos.y = g + S.h; if (S.dead) { pose = P.dead; rate = 7; }
  hero.toward(pose, rate, dt); hero.root.position.copy(S.pos); hero.root.rotation.y = S.yaw; hero.update(dt, now); S.flash = (S.flash || 0) * Math.exp(-12 * dt); hero.flash(S.flash * .22);
  hero.base.getWorldPosition(base); hero.tip.getWorldPosition(tip); fx.trail.push(base, tip, blade, dt);
}

// ---------- bandits ----------
class Bandit {
  constructor(kind, i) { this.h = new Human(scene, banditSpec(kind)); this.kind = kind; this.i = i; this.pos = V(); this.v = V(); this.r = .45; this.name = kind % 3 === 1 ? 'หัวหน้าโจรผาดํา' : 'โจรผาดํา'; this.alive = false; this.h.show(false); }
  spawn(x, z) { Object.assign(this, { alive: true, gone: false, st: 'idle', t: R(), ph: R() * 6, yaw: Math.PI + (R() - .5), stag: 0, angry: false, fl: 0, side: R() < .5 ? -1 : 1, wait: 1 + R() }); this.max = this.hp = this.kind % 3 === 1 ? 300 : 170; this.pos.set(x, H(x, z), z); this.v.set(0, 0, 0); this.h.show(true); this.h.fade(0); this.h.resetCloth(); }
  hurt(v, kn, stag) { this.hp -= v; this.fl = 1; this.v.add(kn); this.stag = Math.max(this.stag, stag); this.st = 'idle'; this.angry = true; for (const b of squad) if (b.alive && b.pos.distanceTo(this.pos) < 14) b.angry = true; if (this.hp <= 0) { this.alive = false; this.t = 0; this.v.multiplyScalar(1.6); fx.after(1.0, () => { const p = this.pos.clone(); p.y += .3; fx.chaff(p, 14, .7, 2.5); }); } }
  update(dt) {
    if (this.gone) return; let pose = P.idle, rate = 12; const d = Math.hypot(S.pos.x - this.pos.x, S.pos.z - this.pos.z), a = Math.atan2(S.pos.x - this.pos.x, S.pos.z - this.pos.z); this.fl *= Math.exp(-14 * dt); this.v.multiplyScalar(Math.exp(-6 * dt)); this.pos.addScaledVector(this.v, dt); let blade = false;
    if (!this.alive) { this.t += dt; pose = P.dead; rate = 8; this.h.fade(sstep(1, 2, this.t)); if (this.t > 2.05) { this.gone = true; this.h.show(false); } }
    else if (this.stag > 0) { this.stag -= dt; pose = P.hurt; rate = 26; }
    else { if (d < 13) this.angry = true;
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
  spawn() { Object.assign(boss, { alive: true, gone: false, hp: boss.max, mode: 'arrive', t: 0, yaw: Math.PI, y: 14, angry: true, enr: 0, spd: 0, danger: 0, last: '' }); boss.pos.set(0, 0, 30); beast.show(true); fx.warn(0, 30, 4, 4, 0, .85); },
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
    else if (b.mode === 'dead') { m = 'dead'; b.y = 0; if (b.t > 1.6) { const k = (b.t - 1.6) / 1.4; beast.root.scale.setScalar(1.12 * (1 - sstep(.3, 1, k) * .999)); if (R() < .6) fx.sparks(V(b.pos.x + (R() - .5) * 2, b.pos.y + R() * 1.6, b.pos.z + (R() - .5) * 2), 3, AMBER, 3, { p: { g: -4, life: 1 } }); if (R() < .3) fx.debris(b.pos, 1, 5, .3); if (k >= 1) { b.gone = true; beast.show(false); beast.root.scale.setScalar(1.12); } } }
    if (turn) b.yaw += angDiff(b.yaw, a) * damp(turn, dt); if (b.mode !== 'leap' && b.mode !== 'arrive') { b.y = 0; collide(b.pos, 1); } b.pos.y = H(b.pos.x, b.pos.z); beast.root.position.set(b.pos.x, b.pos.y + b.y, b.pos.z); beast.root.rotation.y = b.yaw; beast.update(dt, now, m, b.ph, b.spd); beast.flash(b.fl * .1);
  }
});

// ---------- story of the trial: road ambush, arena, tiger ----------
let stage = 0, stageT = 0;
function setStage(n) {
  stage = n; stageT = 0; if (n === 0) [[1.5, -25], [-1.6, -23], [.6, -20.5]].forEach(([x, z], i) => squad[i].spawn(pathX(z) + x, z)); if (n === 1) [[-3, 22], [3, 23], [0, 27], [5.5, 28]].forEach(([x, z], i) => squad[i].spawn(x, z)); if (n === 2) { fx.after(1, () => boss.spawn()); }
}
function quest() { const l = squad.filter(b => b.alive).length; return stage === 0 ? `กําจัดโจรผาดําบนถนน เหลือ ${l}` : stage === 1 ? (nearest(S.pos, 15) ? `กําจัดโจรที่ลานประลอง เหลือ ${l}` : 'เดินผ่านซุ้มประตูไปลานประลอง') : 'ปราบพยัคฆ์ศิลา'; }
function reset(from = 0) {
  ended = false; $('end').hidden = true; fx.clear(); resetCuts(); for (const b of squad) { b.alive = false; b.gone = true; b.h.show(false); } boss.alive = false; boss.gone = true; beast.show(false); beast.root.scale.setScalar(1.12);
  Object.assign(S, { yaw: 0, vy: 0, h: 0, air: 0, hp: S.max, qi: 100, act: null, dead: 0, inv: 1, combo: 0 }); for (const k in S.cd) S.cd[k] = 0; const z = from === 2 ? 15 : -47; S.pos.set(from === 2 ? 0 : pathX(z), 0, z); S.pos.y = H(S.pos.x, z); view.yaw = 0; view.pitch = .2; view.first = 1; hero.resetCloth(); setStage(from);
}
function finish(win) { if (ended) return; ended = true; if (win) sfx.win(); $('endT').textContent = win ? 'ชนะแล้ว' : 'พลาดท่า'; $('endP').textContent = win ? 'คุณปราบพยัคฆ์ศิลาได้แล้ว นี่คือฉากทดลองทั้งหมดครับ' : 'พุ่งตัวหลบตอนวงแดงขึ้นบนพื้น แล้วค่อยสวนกลับ'; $('end').hidden = false; $('boss').hidden = stage < 2; inp.atk = false; }
$('again').onclick = () => reset(0); $('boss').onclick = () => reset(2);

// ---------- camera ----------
function camera(dt, rdt) {
  if (!playing) { const t = now * .05; const z = -49 + Math.sin(t) * 1.5; cam.position.set(1.4 + Math.sin(t * 1.3) * .8, H(1.4, z) + 1.55, z); cam.lookAt(innerWidth < innerHeight ? -5.6 : -.4, H(0, -30) + 2.9, -30); cam.updateMatrixWorld(); return; }
  inp.drag -= rdt; const t = nearest(S.pos, 9), port = innerWidth < innerHeight; if (inp.drag < 0) { if (t && (S.act || auto || t === boss)) view.yaw += clamp(angDiff(view.yaw, Math.atan2(t.pos.x - S.pos.x, t.pos.z - S.pos.z)), -1.4, 1.4) * damp(1.5, dt); else if (S.spd > 1 && Math.abs(angDiff(view.yaw, S.yaw)) < 2.3) view.yaw += angDiff(view.yaw, S.yaw) * damp(auto ? 2 : .9, dt); const p = boss.alive ? .27 : .19; view.pitch += (p - view.pitch) * damp(.7, dt); }
  const big = boss.alive ? 1.6 : 0, ult = S.act?.n === 'dragon' ? 2.4 : S.act?.n === 'swords' ? 1.4 : 0; view.d = lerp(view.d ?? view.dist, view.dist + big + ult + (port ? .8 : 0), damp(3.5, dt)); const D = view.d;
  _p.set(S.pos.x, S.pos.y * .7 + H(S.pos.x, S.pos.z) * .3 + 1.45 + big * .15 + ult * .3, S.pos.z); if (view.first) { view.at.copy(_p); view.first = 0; } view.at.lerp(_p, damp(14, dt)); const cp = Math.cos(view.pitch), f = fwd(view.yaw, cp);
  view.pos.copy(view.at).addScaledVector(f, -D); view.pos.y += Math.sin(view.pitch) * D; view.pos.y = Math.max(view.pos.y, H(view.pos.x, view.pos.z) + .5);
  cam.position.copy(view.pos); const s = fx.shake * .5; view.shakeT += rdt * 38; const n = view.shakeT; cam.position.x += Math.sin(n * 1.1) * s; cam.position.y += Math.sin(n * 1.7 + 1) * s; cam.position.z += Math.cos(n * 1.3) * s; cam.lookAt(view.at.x + f.x * 2, view.at.y + (port ? .05 : .25), view.at.z + f.z * 2); cam.updateMatrixWorld();
}

// ---------- HUD ----------
const mapC = $('map').getContext('2d'), mapBg = document.createElement('canvas'); let hudT = 0, foeShown = null;
function drawMapBg() { const s = 440; mapBg.width = mapBg.height = s; const c = mapBg.getContext('2d'), sc = s / 120; c.fillStyle = '#6f8436'; c.fillRect(0, 0, s, s); const X = x => (60 - x) * sc, Z = z => (57 - z) * sc; c.fillStyle = '#d9a93c'; for (const [x, z, w, h] of [[-34, -57, 25, 57], [10, -57, 27, 57], [-50, 5, 24, 33]]) c.fillRect(X(x + w), Z(z + h), w * sc, h * sc); c.strokeStyle = '#d8b98a'; c.lineWidth = 5 * sc; c.beginPath(); for (let z = -56; z < 46; z += 2) c.lineTo(X(pathX(z)), Z(z)); c.stroke(); c.fillStyle = '#b9b09a'; c.beginPath(); c.arc(X(0), Z(24), 14 * sc, 0, 7); c.fill(); c.fillStyle = '#a8321f'; c.fillRect(X(5) - 7 * sc, Z(-8) - 3, 14 * sc, 6); c.fillRect(X(0) - 4 * sc, Z(52) - 4 * sc, 8 * sc, 8 * sc); c.fillStyle = '#7f9a4a'; for (const o of obstacles) if (o.r > 1) { c.beginPath(); c.arc(X(o.x), Z(o.z), o.r * sc, 0, 7); c.fill(); } mapBg.sc = sc; }
function hud(dt) {
  $('hp').style.transform = `scaleX(${S.hp / S.max})`; $('qi').style.transform = `scaleX(${S.qi / 100})`; const f = boss.alive || (!boss.gone && boss.mode === 'dead') ? boss : nearest(S.pos, 10);
  if ((hudT -= dt) < 0) { hudT = .1; $('hpT').textContent = Math.ceil(S.hp) + ' / ' + S.max; const q = quest(); if ($('quest').textContent !== q) $('quest').textContent = q; $('combo').hidden = S.combo < 3; $('combo').firstElementChild.textContent = S.combo;
    for (const [id, n] of Object.entries(BTN)) { if (!(n in CD)) continue; const c = S.cd[n], b = $(id); b.style.setProperty('--c', c / CD[n] * 100 + '%'); const e = b.querySelector('em'); if (e) e.textContent = c > .05 ? Math.ceil(c) : ''; b.classList.toggle('low', S.qi < COST[n]); }
    const c = mapC, k = mapBg.sc; c.clearRect(0, 0, 176, 176); c.save(); c.translate(88, 88); c.rotate(view.yaw); c.drawImage(mapBg, -(60 - S.pos.x) * k, -(57 - S.pos.z) * k); for (const o of foes()) { c.fillStyle = '#ff3b22'; c.beginPath(); c.arc((S.pos.x - o.pos.x) * k, (S.pos.z - o.pos.z) * k, o === boss ? 9 : 5.5, 0, 7); c.fill(); } c.restore(); c.save(); c.translate(88, 88); c.rotate(view.yaw - S.yaw); c.fillStyle = '#fff'; c.strokeStyle = '#0d3532'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, -11); c.lineTo(8, 9); c.lineTo(0, 4); c.lineTo(-8, 9); c.closePath(); c.fill(); c.stroke(); c.restore(); }
  $('foe').hidden = !f; if (f) { if (foeShown !== f) { foeShown = f; $('foeN').textContent = f.name; } const s = `scaleX(${Math.max(0, f.hp) / f.max})`; $('foeH').style.transform = s; $('foeL').style.transform = s; }
}

// ---------- main loop ----------
function step(rdt) {
  let dt = rdt; if (hitstop > 0) { hitstop -= rdt; dt *= .06; } else if (fx.slow > 0) { fx.slow -= rdt; dt *= .32; } now += dt; time.value = now;
  if (playing) { updateHero(dt); for (const b of squad) b.update(dt); boss.update(dt); stageT += dt; if (stage < 2 && stageT > .5 && !squad.some(b => b.alive)) setStage(stage + 1); if (hud) hud(rdt); }
  else { hero.toward(P.idle, 10, dt); hero.root.rotation.y = .25 + Math.sin(now * .3) * .05; hero.update(dt, now); }
  camera(dt, rdt); updateWorld(world, cam, playing ? S.pos : { x: cam.position.x, z: cam.position.z + 9 }); fx.update(dt, cam, playing ? S.pos : V(0, H(0, -40), -40)); drawNums(rdt);
  const pu = flora.uPush.value; pu[0].set(S.pos.x, S.pos.z, 1.0, S.h > .8 ? 0 : .8); squad.forEach((b, i) => pu[1 + i].set(b.pos.x, b.pos.z, .9, b.gone ? 0 : .8)); pu[5].set(boss.pos.x, boss.pos.z, 2.2, boss.gone || boss.y > 1 ? 0 : .9);
  const u = post.final.uniforms; u.qi.value = fx.qi; u.time.value = now % 10; u.hurt.value = Math.max((S.flash || 0) * .5, S.hp < S.max * .25 && playing ? .35 + .15 * Math.sin(now * 5) : 0);
}
const draw = () => { renderer.info.reset(); post.render(scene, cam); };
let last = 0, raf = 0;
function loop(t) { raf = requestAnimationFrame(loop); const ms = Math.min(t - last, 250); last = t; step(clamp(ms / 1000, .001, .045)); draw(); if (ms < 200) tune(ms); }
document.addEventListener('visibilitychange', () => { pauseAudio(document.hidden); last = performance.now(); inp.atk = false; });
$('view').addEventListener('webglcontextlost', e => { e.preventDefault(); cancelAnimationFrame(raf); $('title').classList.remove('off'); $('goT').textContent = 'โหลดหน้าใหม่'; $('how').textContent = 'เครื่องคืนหน่วยความจํากราฟิกไปแล้ว แตะปุ่มเพื่อเริ่มใหม่'; $('go').onclick = () => location.reload(); });

async function boot() {
  const tick = async (p, s) => { $('load').style.transform = `scaleX(${p})`; if (s) $('goT').textContent = s; await new Promise(r => setTimeout(r, 30)); };
  await tick(.08); await Promise.race([Promise.all([document.fonts.load('700 128px Charm', 'ทุ่งรวงทอง'), document.fonts.load('700 20px "Noto Sans Thai"', 'ก')]), new Promise(r => setTimeout(r, 3000))]).catch(() => { });
  resize(); await tick(.2, 'กําลังปลูกทุ่งรวงทอง'); world = buildWorld(scene, renderer, { mobile });
  await tick(.55, 'กําลังตีกระบี่'); hero = new Human(scene, heroSpec); squad = [0, 1, 2, 3].map(i => new Bandit(i, i)); await tick(.7, 'กําลังปลุกมังกรหยก'); beast = new Beast(scene); fx = new FX(scene, mobile); drawMapBg();
  await tick(.85, 'กําลังจัดแสง'); hero.root.position.set(-.9, H(-.9, -44.5), -44.5); hero.root.updateMatrixWorld(true); hero.resetCloth();
  // draw every effect once so that the first skill does not stutter
  const hid = [...squad.map(b => b.h), beast, { show: v => { for (const o of [...fx.cres, ...fx.cracks.map(c => c.mesh), ...fx.waves.map(c => c.mesh), ...fx.warns.map(c => c.mesh), fx.sw, fx.dg0]) o.visible = v; } }]; hid.forEach(h => h.show(true)); step(.016); draw(); hid.forEach(h => h.show(false)); step(.016); draw();
  await tick(1, 'เริ่มเล่น'); $('go').disabled = false; ready = true; $('go').onclick = () => { startAudio(); playing = true; $('title').classList.add('off'); $('hud').hidden = false; reset(0); };
  if (location.hash === '#test') window.game = { step, draw, S, boss, fx, view, inp, squad, press, reset, setAuto, setStage, info: () => ({ ...renderer.info.render, pr: Q.pr, stage, now }), canvas: $('view') }; else { last = performance.now(); raf = requestAnimationFrame(loop); }
}
boot().catch(e => { console.error(e); $('goT').textContent = 'เปิดฉากไม่สําเร็จ'; $('how').textContent = 'เครื่องนี้อาจไม่รองรับกราฟิก 3D ลองเปิดด้วย Safari หรือ Chrome รุ่นล่าสุด'; });
