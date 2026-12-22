// The map: a farm road, golden fields, a stream with a stone bridge, an autumn village and a duelling ground,
// laid out for a high, fixed camera like a classic isometric MMO. Screen right is -x, so layouts use sx = -x.
import * as T from 'three';
import { clamp, lerp, sstep, rng, noise2, noise3, fbm2, merge, mat4, loft, canvasTex } from './util.js';
import { SUN, SUN_GLSL, FOG, NOISE, time, HERO, FADE_GLSL, makeNoise, patch, sceneMat } from './shade.js';

const SIZE = 96, RES = 768, HALF = SIZE / 2;
export const ARENA = { x: 0, z: 29, r: 9 };
const P = z => z > 16 ? 0 : 7 * Math.sin((z + 26) * .0748);      // road centre in sx
export const pathX = z => -P(z);
const stream = sx => 2 + 1.8 * Math.sin(sx * .16 + .4) + Math.max(0, -sx - 12) * .12;
const PAV = { sx: 10.4, z: -20.5 }, TERR = { sx: -13.6, z: -15.5, r: 8.2, h: 1.75 };
export const obstacles = [];                       // circles {x,z,r} that characters cannot enter
const shade = [];                                  // contact shadows painted into the ground: [x, z, radius, strength]
const block = (x, z, r) => { obstacles.push({ x, z, r }); shade.push([x, z, r * 2.1 + .25, .6]); };

function pathMask(x, z) {
  const w = 1.95 + (noise2(x * .5, z * .5) - .5) * 1.1, sx = -x;
  let p = z < 22 ? 1 - sstep(w - .4, w + .7, Math.abs(sx - P(z))) : 0;
  const yard = 1 - sstep(4.0, 5.6, Math.hypot(sx - PAV.sx, z - PAV.z) + (noise2(x, z) - .5) * 1.6), lane = (1 - sstep(.7, 1.6, Math.abs(z + 23.4 + (noise2(x * .7, 3) - .5)))) * sstep(2, 3, sx) * sstep(11, 9, sx);
  const vil = (1 - sstep(1.1, 2.1, Math.abs(z - 12.5 - Math.sin(sx * .3) * .8))) * sstep(0, 2, sx) * sstep(23, 20, sx);
  return Math.max(p, yard * .75, lane * .8, vil);
}
const arenaD = (x, z) => Math.hypot(x - ARENA.x, z - ARENA.z);
function rawHeight(x, z) {
  const sx = -x, r = Math.max(Math.abs(sx) - 26, z - 39, -34 - z), near = Math.min(Math.abs(sx - P(z)) / 9, 1);
  let h = (fbm2(x * .06 + 9, z * .06 + 4, 3) - .5) * 1.5 * near * sstep(ARENA.r, ARENA.r + 6, arenaD(x, z)) * sstep(5, 8, Math.hypot(sx - PAV.sx, z - PAV.z));
  h -= pathMask(x, z) * .10;
  const d = Math.abs(z - stream(sx)), br = sstep(2.2, 1.95, Math.abs(sx - P(z)));
  h = lerp(h, h * .3 - 1.25 * (1 - sstep(1.3, 3.1, d + (noise2(x * .6, z * .6) - .5) * .9)), (1 - br) * sstep(5, 3, d)); h += br * .22 * sstep(4, 1, d);
  return h + sstep(0, 14, r) * (4 + 4 * noise2(x * .1, z * .1));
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
  uMap: { value: null }, uCut: { value: null }, uPaint: { value: null }, uCam: { value: new T.Vector2() }, uL: { value: new T.Vector2(46, 32) },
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

const flowers = [], litter = [];
function buildMaps() {
  const m = new Uint16Array(RES * RES * 4), hf = T.DataUtils.toHalfFloat;
  for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) {
    const x = (i + .5) / RES * SIZE - HALF, z = (j + .5) / RES * SIZE - HALF, k = j * RES + i;
    HM[k] = rawHeight(x, z);
    const bare = 1 - sstep(ARENA.r - .9, ARENA.r + .2, arenaD(x, z) + (noise2(x * .9, z * .9) - .5) * 1.3);
    m[k * 4] = hf(HM[k]); m[k * 4 + 1] = hf(pathMask(x, z)); m[k * 4 + 2] = 0; m[k * 4 + 3] = hf(bare);
  }
  const t = new T.DataTexture(m, RES, RES, T.RGBAFormat, T.HalfFloatType);
  t.magFilter = t.minFilter = T.LinearFilter; t.needsUpdate = true; flora.uMap.value = t;
  cutTex = new T.DataTexture(cutData, RES, RES, T.RedFormat, T.UnsignedByteType); cutTex.magFilter = cutTex.minFilter = T.LinearFilter; cutTex.needsUpdate = true; flora.uCut.value = cutTex;
}
// Painted layer: red = contact shadow, green = flower beds, blue = fallen leaves
function buildPaint() {
  const t = canvasTex(1024, 1024, (c, w) => { const s = w / SIZE; c.fillStyle = '#000'; c.fillRect(0, 0, w, w); c.globalCompositeOperation = 'lighter';
    const dab = (x, z, r, col, a) => { const X = (x + HALF) * s, Y = (z + HALF) * s, g = c.createRadialGradient(X, Y, 0, X, Y, r * s); g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(.45, `rgba(${col},${a * .75})`); g.addColorStop(1, `rgba(${col},0)`); c.fillStyle = g; c.fillRect(X - r * s, Y - r * s, r * s * 2, r * s * 2); };
    for (const [x, z, r, a] of shade) dab(x, z, r, '255,0,0', a); for (const [x, z, r, a = .9] of flowers) dab(x, z, r, '0,255,0', a); for (const [x, z, r, a = .8] of litter) dab(x, z, r, '0,0,255', a); }, false);
  t.flipY = false; t.needsUpdate = true; flora.uPaint.value = t;
}

function buildGround(scene) {
  const n = 256, pos = [], col = [], idx = [], c = new T.Color(), g1 = new T.Color('#5f682c'), g2 = new T.Color('#82803d'), aut = new T.Color('#8a7a3e');
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const x = (i / n - .5) * 95.5, z = (j / n - .5) * 95.5; pos.push(x, H(x, z), z);
    c.lerpColors(g1, g2, noise2(x * .16, z * .16)).lerp(aut, sstep(6, 14, z) * .6); col.push(c.r, c.g, c.b);
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + n + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  const mat = patch(new T.MeshStandardMaterial({ vertexColors: true, roughness: .95 }), 'ground', {
    uniforms: flora, vp: 'varying vec3 vWP;', vEnd: 'vWP=position;',
    fp: `varying vec3 vWP; uniform sampler2D uMap,uCut,uPaint; vec2 gr;
      float h1(vec2 p){return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5);}
      vec2 cell(vec2 p){ vec2 i=floor(p),f=fract(p); float a=9.,b=0.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); float h=h1(i+g); vec2 r=g+vec2(h,h1(i+g+7.))*.8+.1-f; float d=dot(r,r); if(d<a){a=d;b=h;} } return vec2(sqrt(a),b); }`,
    color: `vec2 p=vWP.xz; vec4 mk=texture2D(uMap,(p+48.)/96.); vec4 pt=texture2D(uPaint,(p+48.)/96.);
      vec4 a=texture2D(uN,p*.07),b=texture2D(uN,p*.42),d=texture2D(uN,p*1.5); float ct=texture2D(uCut,(p+48.)/96.).r;
      vec4 f1=texture2D(uN,p*vec2(3.1,2.3)),f2=texture2D(uN,p.yx*vec2(4.7,3.7)); float bl=f1.b*.55+f2.a*.45;
      vec3 gc=diffuseColor.rgb*(.34+.34*b.g+.30*d.a+.62*bl*bl); gc=mix(gc,gc*vec3(1.22,1.02,.80),smoothstep(.52,.72,a.b)*.8); gc*=mix(vec3(.74,.86,.78),vec3(1.),smoothstep(.30,.55,a.g+(b.b-.5)*.25));
      vec3 wc=mix(S(.55,.36,.10),S(.84,.60,.20),b.g)*(.6+.6*d.b);
      vec3 dirt=mix(S(.56,.39,.24),S(.74,.55,.36),clamp(a.g*.6+b.g*.6,0.,1.))*(.70+.52*d.b);
      vec2 pw=p+(vec2(d.g,d.b)-.5)*.10; vec2 s1=cell(pw*4.3),s2=cell(pw*8.5+3.); float peb=step(.86,s1.y)*smoothstep(.36*fract(s1.y*91.)+.1,.36*fract(s1.y*91.)+.04,s1.x); float pb2=step(.62,s2.y)*smoothstep(.32,.22,s2.x);
      dirt=mix(dirt,S(.70,.60,.47)*(.6+.6*s2.y),pb2*.55); dirt=mix(dirt,S(.66,.57,.44)*(.62+.5*s1.y)*(1.15-1.3*s1.x),peb*.8); 
      float e=mk.g+(b.g-.5)*.6+(d.g-.5)*.15; float pm=smoothstep(.40,.80,e)*step(.02,mk.g)*(.18+.30*smoothstep(.45,.65,b.b));
      vec3 c=mix(gc,wc,mk.b); c=mix(c,mix(S(.50,.36,.16),S(.78,.60,.27),d.g),ct*.35*(1.-pm)); c=mix(c,dirt,pm);
      float bank=smoothstep(-.25,-.75,vWP.y); c=mix(c,mix(S(.42,.36,.24),S(.66,.58,.42),b.g)*(.7+.5*d.b),bank); c=mix(c,S(.62,.58,.48)*(.5+.7*s1.y),bank*smoothstep(.36,.28,s1.x)*step(.35,s1.y));
      float lf=step(.92-pt.b*.5-.05,s2.y)*smoothstep(.30,.24,s2.x)*step(.5,b.a+pt.b*.4); vec3 lc=mix(S(.95,.70,.16),S(.86,.32,.10),step(.5,fract(s2.y*37.))*pt.b); c=mix(c,lc,lf*(.25*pm+pt.b)*.95);
      vec2 q0=p-vec2(0.,29.); float rr=length(q0); float W=1.2; float ring=floor(rr/W); float cnt=max(1.,floor(6.2832*(ring+.5)*W/1.6)); float an=atan(q0.y,q0.x)/6.2832*cnt+ring*.37;
      vec2 q=vec2(fract(an),fract(rr/W)); vec2 id=vec2(floor(an),ring); if(rr<W){q=vec2(.5);id=vec2(0.);}
      vec2 eg=min(q,1.-q)*vec2(1.6,W); float gt=smoothstep(.02,.08,min(eg.x,eg.y)+(d.b-.5)*.06);
      vec3 st=mix(S(.58,.55,.48),S(.80,.75,.63),h1(id))*(.66+.32*b.g+.28*d.a); st=mix(S(.30,.33,.15),st,gt); st=mix(st,S(.42,.47,.20),smoothstep(.62,.8,a.b+b.g*.25)*.6);
      if(rr>3.6&&rr<3.9||rr>7.7&&rr<8.) st=mix(st,S(.30,.42,.40),.75*gt);
      float sm=smoothstep(.35,.65,mk.a+(b.g-.5)*.4); c=mix(c,st,sm);
      c*=1.-min(pt.r,1.)*.62; c*=mix(vec3(.86,.90,1.),vec3(1.06,1.03,.96),smoothstep(.35,.65,texture2D(uN,p*.012+uT*.004).r));
      diffuseColor.rgb=c;
      vec2 ep=vec2(.012,0.); float bs=mix(.9,1.5,pm); gr=vec2(d.g-texture2D(uN,p*1.5+ep).g,d.g-texture2D(uN,p*1.5+ep.yx).g)*bs*3.+vec2(b.g-texture2D(uN,p*.42+ep).g,b.g-texture2D(uN,p*.42+ep.yx).g)*4.;`,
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
  if (kind === 'weed') for (let i = 0; i < 7; i++) { const l = .16 + r() * .16, h = .14 + r() * .2; quadStrip((r() - .5) * .08, (r() - .5) * .08, i * .9 + r() * .4, [[0, .012, 0], [h, .05, l * .5], [h * 1.05, .045, l * .9], [h * .7, 0, l * 1.35]], r()); }
  if (kind === 'wheat' || kind === 'far') for (let i = 0, n = kind === 'far' ? 6 : 5; i < n; i++) {
    const far = kind === 'far', sp = far ? 1.5 : .42, x = (r() - .5) * sp, z = (r() - .5) * sp, a = r() * 6.28, h = .82 + r() * .3, w = far ? .035 : .011, l = .05 + r() * .1, t = r();
    quadStrip(x, z, a, [[0, w, 0], [h * .78, w, l]], t);
    quadStrip(x, z, a, [[h * .74, w * .8, l * .9], [h * .88, w * 3.2, l * 1.5], [h * 1.12, 0, l * 3.4]], t + 2);
    if (!far) quadStrip(x, z, a + 1.6, [[h * .76, w, 0], [h * .9, w * 2.6, .01], [h * 1.1, 0, .03]], t + 2);
  }
  if (kind === 'flower') for (let i = 0; i < 3; i++) {
    const x = (r() - .5) * .4, z = (r() - .5) * .4, h = .45 + r() * .4, a0 = r() * 6; quadStrip(x, z, r() * 6, [[0, .009, 0], [h, .007, 0]], r());
    for (let k = 0; k < 5; k++) { const a = a0 + k * 1.2566, s = pos.length / 3, c = Math.cos(a), d = Math.sin(a), R = .125;
      for (const [u, v, y] of [[0, 0, 0], [.6, -.42, .035], [1, 0, .02], [.6, .42, .035]]) { pos.push(x + (c * u - d * v) * R, h + y, z + (d * u + c * v) * R); tint.push(h + y * 6, 4 + u); }
      idx.push(s, s + 1, s + 2, s, s + 2, s + 3); }
  }
  const g = new T.InstancedBufferGeometry(), n = pos.length / 3;
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('tint', new T.Float32BufferAttribute(tint, 2));
  g.setAttribute('normal', new T.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setIndex(idx);
  return g;
}
const layers = [];
function growLayer(scene, kind, count, size, seed) {
  const r = rng(seed), g = bladeGeo(kind, r), off = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) off.set([r(), r(), r(), size * (.75 + r() * .5)], i * 4);
  g.setAttribute('aOff', new T.InstancedBufferAttribute(off, 4)); g.instanceCount = count;
  const weed = kind === 'weed', grass = kind === 'grass' || weed, wheat = kind === 'wheat' || kind === 'far', flower = kind === 'flower';
  const mat = patch(new T.MeshLambertMaterial({ side: T.DoubleSide }), 'flora' + kind, {
    uniforms: flora, flatNormal: true,
    vp: `attribute vec4 aOff; attribute vec2 tint; uniform vec2 uL; uniform vec2 uCam; uniform sampler2D uMap,uCut,uPaint; uniform vec4 uPush[6]; varying vec3 vCol; varying vec3 vVW; varying float vH;
      vec3 S(float r,float g,float b){return pow(vec3(r,g,b),vec3(2.2));}
      vec2 wp; float keep; vec4 mk;`,
    vNormal: `wp=uCam+mod(aOff.xy*uL-uCam+.5*uL,uL)-.5*uL; mk=texture2D(uMap,(wp+48.)/96.);
      { vec2 dd=abs(wp-uCam)/(.5*uL); float d=max(dd.x,dd.y); keep=1.-smoothstep(.93,1.,d);
        float n=texture2D(uN,wp*.045).g, n2=texture2D(uN,wp*.013).r;
        ${grass ? `keep*=(1.-.45*mk.g)*smoothstep(.5,.2,mk.a)*(1.-.92*smoothstep(.2,.6,mk.b))*(.55+.7*n)*(1.-smoothstep(.45,.85,texture2D(uPaint,(wp+48.)/96.).r))*smoothstep(-.45,-.15,mk.r)${weed ? '*step(.52,n2+aOff.z*.35)' : ''};` : ''}
        ${wheat ? `keep*=smoothstep(.35,.8,mk.b); ${kind === 'far' ? 'keep*=smoothstep(.20,.34,d);' : ''}` : ''}
        ${flower ? `float fd=texture2D(uPaint,(wp+48.)/96.).g; keep*=step(aOff.z,fd*1.1+.012)*smoothstep(-.35,-.1,mk.r)*smoothstep(.5,.2,mk.g)*smoothstep(.4,.1,mk.a)*(1.-smoothstep(.5,.9,mk.b));` : ''}
        keep*=1.-.84*texture2D(uCut,(wp+48.)/96.).r;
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
        float cd=length(cameraPosition-transformed); 
        float v=texture2D(uN,wp*.02).b, cl=(.84+.28*smoothstep(.35,.65,texture2D(uN,wp*.012+uT*.004).r))*(1.-.4*min(texture2D(uPaint,(wp+48.)/96.).r,1.));
        vH=clamp(hh,0.,1.1);
        ${grass ? `vec3 lo=mix(S(.21,.27,.10),S(.31,.34,.14),v), hi=mix(S(.38,.46,.19),S(.60,.57,.29),clamp(v*.9+tint.y*.35-.1,0.,1.)); vCol=mix(lo,hi,vH*vH${weed ? '*3.' : ''})*(.85+.3*tint.y); vCol=mix(vCol,vCol*vec3(1.25,.92,.7),smoothstep(6.,14.,wp.y)*.6);` : ''}
        ${wheat ? `float ear=step(1.5,tint.y); vec3 st=mix(S(.50,.42,.13),S(.88,.70,.27),vH); vec3 er=mix(S(.93,.68,.20),S(1.,.86,.42),fract(tint.y)); vCol=mix(st,er,ear)*(.55+.55*vH)*(.84+.42*gust);` : ''}
        ${flower ? `float pt=step(3.5,tint.y); float k=fract(aOff.z*37.7); float zone=texture2D(uN,wp*.035).g; vec3 pc=zone<.56?(k<.7?S(.97,.62,.72):S(1.,.93,.90)):(k<.6?S(1.,.95,.90):S(.96,.70,.36)); pc=mix(S(1.,.80,.22),pc,smoothstep(4.15,4.5,tint.y)); vCol=mix(S(.40,.55,.17),pc,pt);` : ''}
        vCol*=cl; }`,
    vEnd: 'vVW=transformed-cameraPosition;',
    fp: 'varying vec3 vCol; varying vec3 vVW; varying float vH;',
    color: 'diffuseColor.rgb=vCol*mix(.68,1.,smoothstep(0.,.5,vH));',
    emissive: `totalEmissiveRadiance+=vCol*vH*(.06+.5*pow(max(dot(normalize(vVW),${SUN_GLSL}),0.),3.));`
  });
  const m = new T.Mesh(g, mat); m.frustumCulled = false; m.receiveShadow = true; scene.add(m);
  layers.push({ g, count }); return m;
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
// Hewn block with worn, rounded edges
function blockGeo(seed) {
  const g = new T.BoxGeometry(2, 2, 2, 5, 5, 5), p = g.attributes.position, v = new T.Vector3(), q = new T.Vector3(), n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); q.set(clamp(v.x, -.72, .72), clamp(v.y, -.66, .66), clamp(v.z, -.72, .72)); v.sub(q).normalize().multiplyScalar(.28).add(q); const k = 1 + (noise3(v.x * 1.7 + seed, v.y * 1.7, v.z * 1.7) - .5) * .28; p.setXYZ(i, v.x * k, v.y * k, v.z * k); }
  const f = g.toNonIndexed(); f.computeVertexNormals(); const a = f.attributes.position, m = new Map(), key = i => [a.getX(i), a.getY(i), a.getZ(i)].map(x => x.toFixed(3)).join(); for (let i = 0; i < a.count; i++) { const k = key(i); m.set(k, (m.get(k) || new T.Vector3()).add(q.fromBufferAttribute(f.attributes.normal, i))); } for (let i = 0; i < a.count; i++) { q.copy(m.get(key(i))).normalize(); f.attributes.normal.setXYZ(i, q.x, q.y, q.z); } return f;
}
const X = sx => -sx, TONES = ['#93989a', '#7f888c', '#a3a59f', '#747c80', '#8e938c'];
function buildRocks(scene, mats) {
  const r = rng(5), wall = [[], [], []], boul = [[], [], []];
  // Dry-stone wall of chunky blocks along a list of [sx, z] points
  const line = (pts, courses = 3) => {
    const c = new T.CatmullRomCurve3(pts.map(([a, z]) => new T.Vector3(X(a), 0, z))), L = c.getLength(), p = new T.Vector3(), t = new T.Vector3();
    for (let k = 0; k < courses; k++) for (let s = (k % 2) * .32; s < L;) {
      const l = .52 + r() * .34, u = clamp((s + l / 2) / L); if (k === courses - 1 && r() < .14) { s += l; continue; } if (k && (s < k * .5 || s > L - k * .5 - .4)) { s += l; continue; }
      c.getPointAt(u, p); c.getTangentAt(u, t); const a = Math.atan2(t.x, t.z);
      wall[r() * 3 | 0].push({ m: mat4(p.x + (r() - .5) * .07, H(p.x, p.z) + .13 + k * .33, p.z + (r() - .5) * .07, (r() - .5) * .1, a + Math.PI / 2 + (r() - .5) * .14, (r() - .5) * .08, l * .70, .235 + r() * .03, .40 - k * .03 + r() * .06), c: TONES[r() * 5 | 0] }); s += l * 1.0;
    }
    for (let s = 0; s < L; s += .6) { c.getPointAt(s / L, p); obstacles.push({ x: p.x, z: p.z, r: .5 }); shade.push([p.x, p.z, 1.0, .5]); }
  };
  line([[4.4, -34], [6.8, -31.4], [10.4, -30.6]], 2); line([[-13, 18], [-13, 22], [-13.2, 27]], 2);
  wall.forEach((l, i) => instanced(scene, blockGeo(40 + i), mats.stone, l));
  const put = (sx, z, s, sy = .7) => { const x = X(sx); boul[r() * 3 | 0].push({ m: mat4(x, H(x, z) + s * sy * .32, z, (r() - .5) * .3, r() * 6, (r() - .5) * .3, s, s * sy, s * (.75 + r() * .4)), c: TONES[r() * 5 | 0] }); if (s > .5) block(x, z, s * .82); else shade.push([x, z, s * 1.8, .5]); };
  [[-6.4, -27.6, 1.0, .8], [14.6, -24.4, 1.2], [15.8, -22.8, .9], [-4.6, -11.0, .7], [11.2, -2, 1.1], [2.2, -1.6, .8], [-4, -.6, 1.2], [-10, 5.4, 1.3], [-7.4, 8.8, 1.0], [9.6, 6.6, .9], [-4.6, 13, 1.1], [-5.8, 14.3, .7], [5, 17.6, 1.2], [9.8, 23, 1.6, .9], [-10.6, 31, 1.8, .9], [10.6, 33.6, 1.5], [-8.6, 36.6, 1.3], [4.6, 38.6, 1.7]].forEach(a => put(...a));
  for (let i = 0; i < 50; i++) { const z = -36 + r() * 54, s = r() < .5 ? -1 : 1; put(P(z) + s * (1.9 + r() * 1.1), z, .07 + r() * .17, .6); }
  for (let i = 0; i < 70; i++) { const sx = -26 + r() * 52, d = (r() < .5 ? -1 : 1) * (1.2 + r() * 1.4); if (Math.abs(sx - P(2)) > 2.6) put(sx, stream(sx) + d, .14 + r() * .42, .7); }
  boul.forEach((l, i) => instanced(scene, rockGeo(60 + i), mats.stone, l));
  // stream banks are not walkable except on the bridge
  for (let sx = -27; sx < 27; sx += .9) if (Math.abs(sx - P(stream(sx))) > 2.5) obstacles.push({ x: X(sx), z: stream(sx), r: 1.7 });
}
function buildWater(scene) {
  const pos = [], idx = [], n = 90; for (let i = 0; i <= n; i++) { const sx = -46 + i / n * 92; for (const d of [-3.4, 3.4]) pos.push(X(sx), -.52, stream(sx) + d); if (i < n) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(pos.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setIndex(idx);
  const m = new T.Mesh(g, patch(new T.MeshStandardMaterial({ transparent: true, roughness: .22, metalness: 0, side: T.DoubleSide }), 'water', { uniforms: { uMap: flora.uMap }, vp: 'varying vec3 vWP;', vEnd: 'vWP=position;', fp: 'varying vec3 vWP; uniform sampler2D uMap; vec2 wg;',
    color: `vec2 p=vWP.xz; float dep=clamp((-.52-texture2D(uMap,(p+48.)/96.).r)/.7,0.,1.); vec2 f=vec2(uT*.22,sin(p.x*.3)*.05); vec4 a=texture2D(uN,p*vec2(.10,.22)+f*.5),b=texture2D(uN,p*vec2(.24,.4)+f*1.1); wg=vec2(a.g+b.b-1.,b.g+a.b-1.);
      vec3 c=mix(S(.27,.44,.34),S(.07,.24,.24),dep); float rip=1.-smoothstep(0.,.06,abs(a.b*.6+b.g*.4-.5)); c+=vec3(.3,.42,.4)*rip*.3; float foam=smoothstep(.22,.0,dep)*smoothstep(.35,.6,b.b+.25*sin(uT*1.5+p.x)); c=mix(c,vec3(.85,.95,.92),foam*.8); diffuseColor=vec4(c,mix(.35,.88,smoothstep(0.,.5,dep))+foam*.4);`,
    normal: 'normal=normalize(normal+(viewMatrix*vec4(wg.x*.35,0.,wg.y*.35,0.)).xyz);' })); m.receiveShadow = true; m.renderOrder = 1; scene.add(m);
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
    const m = patch(new T.MeshLambertMaterial({ side: T.DoubleSide }), 'leaf', { ...body, uniforms: { uHero: HERO }, flatNormal: true, fp: 'uniform vec3 uHero; varying vec3 vCol,vVW;', color: 'diffuseColor.rgb=vCol;', emissive: `totalEmissiveRadiance+=vCol*.07; ${FADE_GLSL('cameraPosition+vVW')}` });
    const d = patch(new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, side: T.DoubleSide }), 'leafd', { ...body, vNormal: '', vp: body.vp });
    return { m, d };
  })();
}
function sprayGeo(kind) {
  const pos = [], idx = [], leaf = (x, y, a, l, w, z = 0) => { const s = pos.length / 3, c = Math.cos(a), d = Math.sin(a); for (const [u, v, q] of [[0, 0, 0], [.45, -w, .12], [1, 0, 0], [.45, w, .12]]) pos.push(x + (c * u - d * v) * l, y + (d * u + c * v) * l, z + q * l); idx.push(s, s + 1, s + 2, s, s + 2, s + 3); };
  if (kind === 'bamboo') for (let i = 0; i < 5; i++) leaf(0, 0, -2.4 + i * .5, 1.1, .09, i * .1);
  else for (let i = 0; i < 5; i++) leaf((i % 2) * .22 - .1, (i % 3) * .16 - .16, i * 1.26 + .3, .60, .27, (i % 3) * .12 - .1);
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
function treeVariant({ seed, trunk = 3, girth = .42, spread = 3.4, crown = 1.9, leaves = 2200, size = .5, cols, bark = '#77604a' }) {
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
// Layered petals with a deeper heart
function rosette() {
  const pos = [], col = [], idx = []; for (const [n, len, up, wd, c0, c1] of [[7, 1, .12, .46, .8, 1], [6, .72, .42, .36, .72, .95], [4, .4, .62, .26, .6, .85]]) for (let i = 0; i < n; i++) { const a = i / n * 6.2832 + up * 3, c = Math.cos(a), d = Math.sin(a), s = pos.length / 3; for (const [u, v, y, k] of [[.05, 0, 0, c0], [len * .7, -wd, up * .8, c1], [len, 0, up, c1], [len * .7, wd, up * .8, c1]]) { pos.push(c * u - d * v, y, d * u + c * v); col.push(k, k * k, k * k); } idx.push(s, s + 2, s + 1, s, s + 3, s + 2); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(pos.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setIndex(idx); return g;
}
// Open crown: many small sprays on visible twigs, like blossom and maple in an old garden painting
function laceTree({ seed, trunk = 1.4, girth = .3, spread = 2.5, leaves = 5200, size = .17, cols, bark = '#5b4636' }) {
  const r = rng(seed), V = (x, y, z) => new T.Vector3(x, y, z), parts = [], blobs = [], top = V((r() - .5) * .7, trunk, (r() - .5) * .7);
  const L = (a, b, r0, r1, sag, sg = 6, sd = 7) => parts.push({ g: limb(a, b, r0, r1, V((r() - .5) * sag, (r() - .3) * sag * .6, (r() - .5) * sag), sg, sd), c: bark });
  L(V(0, -.4, 0), top, girth * 1.2, girth * .8, .8, 8, 11);
  for (let i = 0; i < 5; i++) { const a = i * 1.2566 + r() * .6; L(V(0, .35, 0), V(Math.cos(a) * girth * 2.8, -.25, Math.sin(a) * girth * 2.8), girth * .55, .05, .1, 5, 6); }
  for (let i = 0; i < 6; i++) { const a = i / 6 * 6.28 + r() * .6, d = spread * (.55 + r() * .35), e = V(top.x + Math.cos(a) * d, trunk + .7 + r() * 1.5, top.z + Math.sin(a) * d); L(top, e, girth * .5, girth * .2, .9);
    for (let k = 0; k < 4; k++) { const b = a + (r() - .5) * 2.6, q = .8 + r() * .8, f = V(e.x + Math.cos(b) * q, e.y + .1 + r() * 1.1, e.z + Math.sin(b) * q); L(e, f, girth * .18, .03, .4, 4, 5); blobs.push([f.x, f.y, f.z, .48 + r() * .4]);
      for (let n = 0; n < 2; n++) { const c = b + (r() - .5) * 2, g = V(f.x + Math.cos(c) * .75, f.y + (r() - .25) * .8, f.z + Math.sin(c) * .75); L(f, g, .03, .012, .2, 3, 4); blobs.push([g.x, g.y, g.z, .3 + r() * .3]); } }
  }
  for (let k = 0; k < 5; k++) { const a = r() * 6.28, f = V(top.x + Math.cos(a) * .8, trunk + 1.9 + r() * .9, top.z + Math.sin(a) * .8); L(top, f, girth * .35, .03, .6); blobs.push([f.x, f.y, f.z, .6 + r() * .3]); }
  return { wood: merge(parts), leaf: foliage(blobs, leaves, size, cols, seed + 1), girth };
}
function plant(scene, v, mats, x, z, s, ry) {
  const L = leafMat('leaf'), y = H(x, z) - .1;
  for (const [g, m] of [[v.wood, mats.wood], [v.leaf, L.m]]) { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.rotation.y = ry; o.scale.setScalar(s); o.castShadow = o.receiveShadow = true; if (g === v.leaf) o.customDepthMaterial = L.d; scene.add(o); }
  block(x, z, v.girth * s * 1.5);
}
function buildTrees(scene, mats) {
  const maple = ['#862c10', '#d6551a', '#f58a2a', '#ffbe58'], red = ['#7e1a12', '#c93a1c', '#ee6a26', '#ffa544'], pink = ['#c25d86', '#ee93b2', '#ffc6d6', '#fff0f0'], green = ['#23400f', '#4d741b', '#86a427', '#c9cc48'], gold = ['#a8701a', '#dc9c24', '#ffc940', '#ffe384'];
  const orange = ['#7d2f0c', '#cf5f18', '#f0922e', '#ffd071'], white = ['#8c9a5e', '#ddd6c0', '#fffaf0', '#ffffff'], pale = ['#a9647c', '#dfa0b4', '#f7d3da', '#fff6f4'];
  const V_ = (seed, cols, o = {}) => laceTree({ seed, cols, ...o });
  const o1 = V_(21, orange), o2 = V_(24, orange, { trunk: 1.1, spread: 2.9 }), m1 = V_(33, maple), m2 = V_(35, red), y1 = V_(58, gold), p1 = V_(41, pale), p2 = V_(47, pale, { trunk: 1.0, spread: 3.0 }), p3 = V_(49, pink), w1 = V_(44, white, { trunk: 1.9 }), g1 = V_(52, green, { trunk: 2.2 });
  const T_ = (v, sx, z, s, ry, leafy) => { s *= .9; plant(scene, v, mats, X(sx), z, s, ry); shade.push([X(sx), z, 2.6 * s, .5]); litter.push([X(sx), z, 3.4 * s, leafy ? .8 : .3]); };
  // the valley: blossom by the terrace, maples round the pavilion
  T_(p1, -6.6, -25.4, 1.15, 1); T_(p2, -3.6, -12.2, 1.2, 4); T_(p3, -21.4, -19, 1.1, 2); T_(p1, -13.6, -15.4, .95, 3); T_(p2, -17, -5.6, 1.1, 5);
  T_(o1, 6.4, -25.4, .8, 1, 1); T_(o2, 14.2, -26.2, 1.1, 0, 1); T_(m1, 14.6, -14.2, 1.2, 2, 1); T_(w1, 8.0, -12.4, 1.15, 2); T_(o1, 10.8, -8.2, 1.15, 4, 1); T_(m2, 18.6, -18.6, 1.15, 1, 1); T_(o2, 2.6, -33.4, .9, 3, 1); T_(o1, -11.8, -31.6, 1.1, 2, 1); T_(w1, -4.4, -4.6, .9, 2);
  T_(g1, -19, -31, 1.15, 2); T_(g1, 20, -29, 1.2, 1); T_(y1, -21, -4, 1.1, 3); T_(p3, 13.6, -2.4, 1.05, 3); T_(g1, 21, -8, 1.2, 0);
  T_(m1, -6.8, 6.6, 1, 1, 1); T_(m2, -13, 8.8, 1.1, 2, 1); T_(y1, -18.5, 13.5, 1.1, 4, 1); T_(o1, -8.4, 18, 1.05, 5, 1); T_(p1, 7.4, 6.9, .72, 0); T_(m2, 11, 17.8, .95, 3, 1); T_(p2, 19.6, 6.8, 1.1, 1); T_(m1, 17, 22.4, 1.15, 2, 1);
  T_(p2, -11.8, 27.4, 1.15, 2); T_(w1, 11.4, 28.6, 1.15, 5); T_(m2, -7.4, 39, 1.1, 1, 1); T_(o1, 8.4, 39.6, 1.2, 3, 1); T_(p1, 0, 40.4, 1.1, 3);
  const r = rng(77), blobs = [], trunks = [], shrub = [], shrubA = [];     // forest edge, then undergrowth
  for (let i = 0; i < 150; i++) { const a = r() * 6.28, ca = Math.cos(a), sa = Math.sin(a), k = 1 / Math.max(Math.abs(ca) / 28, Math.abs(sa) / 39.5) * (1.02 + r() * .28), x = ca * k, z = sa * k + 2; if (Math.abs(x) > 45 || Math.abs(z) > 45) continue; const y = H(x, z), s = 1.7 + r() * 1.3; blobs.push([z > 4, x, y + s * 1.6, z, s], [z > 4, x + s * .7, y + s * 1.15, z + (r() - .5) * s, s * .7]); trunks.push({ g: new T.CylinderGeometry(.13, .28, s * 1.8, 6), m: mat4(x, y + s * .6, z), c: '#6d4f3c' }); }
  const tm = new T.Mesh(merge(trunks), mats.wood); tm.castShadow = true; scene.add(tm);
  const F = (list, n, size, cols, seed, cast = 1) => { const m = new T.Mesh(foliage(list, n, size, cols, seed), leafMat('leaf').m); m.castShadow = !!cast; m.receiveShadow = true; m.customDepthMaterial = leafMat('leaf').d; m.frustumCulled = false; scene.add(m); };
  const S_ = blobs.filter(b => !b[0]).map(b => b.slice(1)), N_ = blobs.filter(b => b[0]).map(b => b.slice(1)); F(S_, 10000, .58, green, 80, 0); F(N_.filter((_, i) => i % 4 < 2), 5500, .6, maple, 81, 0); F(N_.filter((_, i) => i % 4 >= 2), 5500, .6, gold, 82, 0);
  for (let i = 0; i < 130; i++) { const sx = -25 + r() * 50, z = -35 + r() * 74, x = X(sx); if (pathMask(x, z) > .02 || Math.hypot(sx - TERR.sx, z - TERR.z) < TERR.r + 1 || arenaD(x, z) < ARENA.r + .8 || Math.abs(z - stream(sx)) < 2.6 || Math.hypot(sx - PAV.sx, z - PAV.z) < 5 || (z > 7 && z < 17 && sx > 9)) continue; const s = .3 + r() * .5, y = H(x, z); (z > 5 && r() < .55 ? shrubA : shrub).push([x, y + s * .45, z, s], [x + s * .7, y + s * .3, z + s * (r() - .5), s * .7]); shade.push([x, z, s * 1.7, .45]); if (r() < .45) flowers.push([x + r() - .5, z - s, 1.1, .8]); }
  F(shrub, 9000, .20, green, 90); F(shrubA, 4000, .20, maple, 91);
  // peony and maple bushes: dark leaves studded with blooms
  const peo = [], mb = [], bloom = [], add = (sx, z, s, y0 = H(X(sx), z)) => { const x = X(sx), k = 3; for (let i = 0; i < k; i++) { const a = i / k * 6.28 + r(), q = s * (.55 + r() * .25), bx = x + Math.cos(a) * s * .55, bz = z + Math.sin(a) * s * .55; peo.push([bx, y0 + q * .55, bz, q]); for (let j = 0, n = 5 + r() * 5 | 0; j < n; j++) { const b = r() * 6.28, e = .25 + r() * .75, f = Math.sqrt(1 - e * e), w = .12 + r() * .09; bloom.push({ m: mat4(bx + Math.cos(b) * f * q * 1.02, y0 + q * .55 + e * q * .78, bz + Math.sin(b) * f * q * 1.02, -.45 + (r() - .5) * .6, r() * 6, (r() - .5) * .7, w, w, w), c: ['#ffd9e2', '#f7a9c0', '#fff3f0', '#ee8db0'][r() * 4 | 0] }); } } if (y0 === H(x, z)) shade.push([x, z, s * 1.9, .5]); };
  for (let i = 0; i < 46; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * (TERR.r - 3.1); add(TERR.sx + Math.cos(a) * d, TERR.z + Math.sin(a) * d, .6 + r() * .45, H(X(TERR.sx), TERR.z) + TERR.h - .15); }
  for (const [sx, z, s] of [[-5.0, -18.4, 1], [-4.6, -20.2, .8], [-6.2, -23.0, 1.1], [-4.4, -13.8, .9], [-8.2, -8.4, 1.1], [-10, -7.4, .9], [-5.4, -9.8, 1], [6.6, -13.8, 1], [9.6, -12.8, 1.1], [7.4, -10.6, .9], [12.8, -12, 1], [6.2, -26.4, .8], [-8.4, -26.6, 1], [-3.6, -30.6, 1], [3.4, -9, .8], [-2.4, -5.4, .9], [9.4, -4.4, 1], [4.6, 7.8, .8], [-4.4, 9.8, 1], [8, 15.6, .9], [-5, 19.6, 1], [6, 19.4, .8], [16.4, -21.6, 1], [15.6, -16.8, .9]]) add(sx, z, s);
  F(peo, 11000, .15, ['#1f3a17', '#3c5f24', '#5f8434', '#8aa24e'], 93); instanced(scene, rosette(), new T.MeshStandardMaterial({ vertexColors: true, roughness: .8 }), bloom, { cast: false });
  for (const [sx, z, s] of [[4.6, -28.6, 1], [-1.8, -34.4, 1.1], [15.4, -29.2, 1.2], [-9.2, -29.4, .9], [12.4, -16.2, .9], [16.8, -12.4, 1.1], [3.8, -11.4, .8], [-6, -2.6, 1], [12, -5.4, 1.1], [-9, 10, 1], [-15.4, 17, 1.1], [13.6, 25, 1.2], [-12.6, 33, 1.1]]) { const x = X(sx); for (let k = 0; k < 3; k++) { const a = k * 2.1 + r(); mb.push([x + Math.cos(a) * s * .6, H(x, z) + s * .5, z + Math.sin(a) * s * .6, s * .62]); } shade.push([x, z, s * 2, .5]); litter.push([x, z, s * 1.9, .7]); }
  F(mb, 5200, .16, orange, 94);
  const culms = [], tufts = [], br = rng(91);
  for (let i = 0; i < 90; i++) { const sx = 19 + br() * 7, z = -14 + br() * 11, x = X(sx), h = 6 + br() * 3, y = H(x, z) - .2, lx = (br() - .5) * 2, lz = (br() - .5) * 2; culms.push({ g: limb(new T.Vector3(x, y, z), new T.Vector3(x + lx, y + h, z + lz), .075, .03, new T.Vector3(-lx * .25, 0, -lz * .25), 6, 6), c: br() < .3 ? '#a9b04e' : '#6f8f3a' }); for (let k = 0; k < 6; k++) { const q = .35 + k * .13; tufts.push([x + lx * q * q, y + h * q, z + lz * q * q, .6 + br() * .4]); } block(x, z, .3); }
  const cm = new T.Mesh(merge(culms), mats.smooth); cm.castShadow = cm.receiveShadow = true; scene.add(cm);
  const bm = new T.Mesh(foliage(tufts, 9000, .55, ['#48681f', '#7c9a34', '#b9c55a', '#e0dc84'], 95, 'bamboo'), leafMat('leaf').m); bm.castShadow = true; bm.customDepthMaterial = leafMat('leaf').d; bm.receiveShadow = true; bm.frustumCulled = false; scene.add(bm);
}

// --- architecture ---
const RED = '#a8321f', REDD = '#7e2217', TILE = '#2f5f5c', GOLD = '#d9a441', STONE = '#9aa3a4', WOOD = '#8f6848', JADE = '#3d7a66';
const box = (w, h, d) => new T.BoxGeometry(w, h, d);
// Swept hip roof with lifted corners and rounded tile ribs
function roof(w, d, hgt, ridge, lift = .5, col = TILE) {
  const out = [];
  const side = (halfEave, halfRidge, depth, ry, topIn) => {
    const nu = Math.max(24, Math.round(halfEave * 2 / .055)), nv = 9, pos = [], idx = [], uv = [], colr = [], C = new T.Color();
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu * 2 - 1, v = j / nv, hw = lerp(halfEave, halfRidge, v), x = u * hw, z = lerp(depth, topIn, v);
      const rib = Math.max(0, Math.cos(x * 6.2832 / .30)), y = hgt * (v ** 1.45) + lift * (1 - v) ** 2 * Math.abs(u) ** 5 + rib * .055;
      pos.push(x * (1 + (1 - v) ** 3 * Math.abs(u) ** 6 * .05), y, z * (1 + (1 - v) ** 3 * Math.abs(u) ** 6 * .08)); uv.push(u, v); C.set(col).multiplyScalar(.55 + .75 * rib); if (j === 0) C.set('#8a8f80'); colr.push(C.r, C.g, C.b);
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

function buildHouses(scene, mats) {
  const add = (parts, sx, z, ry, mat = mats.paint) => { const x = X(sx), m = new T.Mesh(merge(parts), mat); m.position.set(x, H(x, z), z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; scene.add(m); return m; };
  const PI = Math.PI, TL = '#5c9c88';
  // six-sided pavilion with a table, turned so its steps face the road
  const Q = [], G2 = [], R6 = 2.55, hex = (r, h, y, c, r2 = r) => ({ g: new T.CylinderGeometry(r, r2, h, 6), m: mat4(0, y, 0), c });
  Q.push(hex(3.5, .55, .22, STONE, 3.62), hex(3.25, .1, .53, '#b5aa94')); for (let i = 0; i < 3; i++) Q.push({ g: box(1.9, .19, .42), m: mat4(0, .43 - i * .17, -3.25 - i * .4), c: STONE });
  const eave = []; for (let i = 0; i < 6; i++) { const a = i * PI / 3 + PI / 6 * 0, x = Math.sin(a) * R6, z = Math.cos(a) * R6; Q.push(...column(x, z, .55, 2.6, .14)); eave.push([x, z]);
    const b = (i + 1) * PI / 3, x2 = Math.sin(b) * R6, z2 = Math.cos(b) * R6, mx = (x + x2) / 2, mz = (z + z2) / 2, ry = Math.atan2(x2 - x, z2 - z) + PI / 2, L = R6; Q.push({ g: box(L, .22, .14), m: mat4(mx, 3.0, mz, 0, ry), c: REDD }, { g: box(L, .05, .18), m: mat4(mx, 3.13, mz, 0, ry), c: GOLD }, { g: box(L, .16, .05), m: mat4(mx, 2.75, mz, 0, ry), c: JADE });
    if (mz > -1.9) { Q.push({ g: box(L * .92, .09, .3), m: mat4(mx, 1.0, mz, 0, ry), c: REDD }, { g: box(L * .92, .07, .07), m: mat4(mx * 1.05, 1.42, mz * 1.05, 0, ry), c: RED }); for (let k = -4; k <= 4; k++) Q.push({ g: box(.045, .8, .045), m: mat4(mx * 1.04, 1.0, mz * 1.04, 0, ry).multiply(mat4(k * .26, 0, 0)), c: REDD }); } }
  Q.push(...at(hexRoof(4.3, 2.0, .75, TL), mat4(0, 3.12, 0)), { g: loft([[1.05, .03], [.9, .11], [.72, .17], [.58, .08], [.48, .2], [.3, .13], [.12, .24], [0, .3]], 12), m: mat4(0, 5.0, 0), c: '#c2b8ae' });
  Q.push({ g: new T.CylinderGeometry(.72, .72, .1, 20), m: mat4(0, 1.28, .3), c: '#c9c0ac' }, { g: loft([[.7, .2], [.35, .14], [0, .3]], 10), m: mat4(0, .57, .3), c: STONE }); for (let i = 0; i < 4; i++) Q.push({ g: loft([[.42, .2], [.36, .24], [.2, .26], [0, .2]], 12), m: mat4(Math.sin(i * 1.57 + .8) * 1.15, .57, .3 + Math.cos(i * 1.57 + .8) * 1.15), c: '#bdb39e' });
  for (const [x, z] of eave.filter(e => e[1] < 1)) G2.push(...lantern(x * 1.22, 2.05, z * 1.22, .62));
  const pr = -.5; add(Q, PAV.sx, PAV.z, pr); add(G2, PAV.sx, PAV.z, pr, mats.lamp); block(X(PAV.sx), PAV.z, 3.35); shade.push([X(PAV.sx), PAV.z, 5, .6]);

  // roadside lamp posts and a clan banner
  const post = [{ g: box(.55, .4, .55), m: mat4(0, .18, 0), c: STONE }, { g: box(.42, .12, .42), m: mat4(0, .43, 0), c: '#b5aa94' }, { g: box(.17, 2.9, .17), m: mat4(0, 1.85, 0), c: WOOD }, { g: box(1.5, .13, .13), m: mat4(-.3, 3.0, 0), c: WOOD }, { g: box(.1, .75, .1), m: mat4(-.35, 2.72, 0, 0, 0, .85), c: WOOD }, { g: box(.26, .1, .26), m: mat4(0, 3.32, 0), c: '#8b6040' }];
  const lampG = [{ g: box(.3, .42, .3), m: mat4(-.9, 2.42, 0), c: '#ffc45a' }], cage = [{ g: loft([[.2, .03], [.12, .12], [0, .32]], 4), m: mat4(-.9, 2.64, 0, 0, PI / 4), c: '#4a3020' }, { g: box(.38, .05, .38), m: mat4(-.9, 2.19, 0), c: '#4a3020' }, ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => ({ g: box(.04, .46, .04), m: mat4(-.9 + a * .16, 2.42, b * .16), c: '#4a3020' })), { g: new T.CylinderGeometry(.012, .012, .2, 4), m: mat4(-.9, 2.86, 0), c: '#2a1a10' }];
  for (const [sx, z, flip] of [[3.4, -1.6, 0], [2.4, 5.8, 0], [-2.7, 15.4, 0], [9.6, 10.4, 0], [16.6, 10.2, 0], [2.7, 18.4, 1]]) { const ry = flip ? PI : 0; add([...post, ...cage], sx, z, ry, mats.wood); add(lampG, sx, z, ry, mats.lamp); block(X(sx), z, .35); }
  const bt = canvasTex(128, 256, (c, w, h) => { c.fillStyle = '#b01f1a'; c.fillRect(0, 0, w, h); c.strokeStyle = '#f0bf5a'; c.lineWidth = 6; c.strokeRect(8, 8, w - 16, h - 16); c.lineWidth = 7; c.lineCap = 'round'; c.beginPath(); c.moveTo(64, 50); c.lineTo(64, 200); c.moveTo(64, 75); c.quadraticCurveTo(26, 95, 40, 140); c.moveTo(64, 75); c.quadraticCurveTo(102, 95, 88, 140); c.moveTo(42, 165); c.lineTo(86, 165); c.stroke(); });
  const bm = patch(new T.MeshStandardMaterial({ map: bt, side: T.DoubleSide, roughness: .8 }), 'banner', { vBegin: '{ float k=1.-uv.y; transformed.z+=sin(uT*2.6+uv.y*5.+modelMatrix[3].x)*.13*k; transformed.x+=sin(uT*1.7+uv.y*3.)*.05*k; }' });
  for (const [sx, z] of [[-3.4, 18.6], [3.4, 19.8], [8.1, 5.2]]) { add(post, sx, z, 0, mats.wood); const b = new T.Mesh(new T.PlaneGeometry(.75, 1.7, 4, 14), bm); b.position.set(X(sx) - .62, H(X(sx), z) + 2.08, z); b.rotation.y = PI; b.castShadow = true; scene.add(b); block(X(sx), z, .35); }

  // barrels
  const barrel = [{ g: loft([[.84, .27], [.8, .3], [.42, .37], [.04, .3], [0, .27]], 18), c: '#94683f' }, ...[.14, .3, .56, .7].map(y => ({ g: loft([[.05, .31 + .06 * Math.sin(y * 3.6)], [0, .31 + .06 * Math.sin(y * 3.6)]], 18, false), m: mat4(0, y, 0, 0, 0, 0, 1.07, 1, 1.07), c: '#4d453f' })), { g: new T.CylinderGeometry(.25, .25, .03, 16), m: mat4(0, .83, 0), c: '#b98a58' }];
  for (const [sx, z] of [[13.2, 9.6], [13.9, 9.3], [13.5, 8.9]]) { add(barrel, sx, z, sx, mats.wood); block(X(sx), z, .42); }
  // village houses
  const house = (w, d) => { const o = [{ g: box(w + .7, .4, d + .7), m: mat4(0, .15, 0), c: STONE }, { g: box(w, 2.5, d), m: mat4(0, 1.6, 0), c: '#e8dcc0' }], g = []; for (const x of [-w / 2, -w / 6, w / 6, w / 2]) for (const s of [-1, 1]) o.push({ g: box(.2, 2.6, .2), m: mat4(x, 1.6, s * d / 2), c: WOOD }); for (const s of [-1, 1]) { o.push({ g: box(w + .2, .2, .2), m: mat4(0, 2.75, s * d / 2), c: WOOD }, { g: box(w, .14, .14), m: mat4(0, 1.0, s * d / 2), c: WOOD });
      for (const x of [-w / 3, w / 3]) { g.push({ g: box(w / 4.4, 1.1, .05), m: mat4(x, 1.8, s * (d / 2 + .02)), c: '#ffd890' }); for (let k = -2; k <= 2; k++) o.push({ g: box(.04, 1.1, .08), m: mat4(x + k * w / 22, 1.8, s * (d / 2 + .03)), c: '#5a3826' }); for (const y of [1.3, 1.65, 2, 2.32]) o.push({ g: box(w / 4.2, .04, .08), m: mat4(x, y, s * (d / 2 + .03)), c: '#5a3826' }); } }
    o.push({ g: box(1.1, 1.95, .1), m: mat4(0, 1.32, -d / 2 - .02), c: '#7a4a2c' }, { g: box(.05, 1.95, .13), m: mat4(0, 1.32, -d / 2 - .03), c: '#3d2416' }, { g: box(1.6, .18, .7), m: mat4(0, .1, -d / 2 - .6), c: STONE }, ...at(roof(w + 1.9, d + 1.9, 1.7, w * .55, .4, '#56686a'), mat4(0, 2.85, 0))); for (const x of [-1.1, 1.1]) g.push(...lantern(x, 2.0, -d / 2 - .55, .55)); return [o, g]; };
  for (const [sx, z, w, d, ry] of [[13.4, 16.6, 5.6, 3.8, .12], [21.2, 14.8, 5, 3.6, -.25], [20.6, 9.4, 4.2, 3.2, PI + .1]]) { const [o, g] = house(w, d); add(o, sx, z, ry); add(g, sx, z, ry, mats.lamp); for (const k of [-1, 0, 1]) block(X(sx) + Math.cos(ry) * k * w * .32, z - Math.sin(ry) * k * w * .32, d * .56); }

  // raised curving terrace: dressed blocks, a paved walk with a gold inlay, and a garden bed inside
  { const R = TERR.r, h = TERR.h, W = [], tn = ['#7d8c94', '#8b989c', '#6f7f88', '#98a2a2'], rr = rng(8), ring = (r0, r1, y, hh, n, o, col, gap = .015) => { for (let i = 0; i < n; i++) { const a0 = (i + o) / n * 6.2832, a1 = a0 + 6.2832 / n - gap / r1, p = [], ix = [], sg = 3; for (let k = 0; k <= sg; k++) { const a = lerp(a0, a1, k / sg), c = Math.cos(a), d = Math.sin(a); p.push(c * r1, y, d * r1, c * r1, y + hh, d * r1, c * r1, y + hh, d * r1, c * r0, y + hh, d * r0, c * r0, y + hh, d * r0, c * r0, y, d * r0); } for (let k = 0; k < sg; k++) for (const e of [0, 2, 4]) { const u = k * 6 + e, v = u + 6; ix.push(u, u + 1, v, u + 1, v + 1, v); } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array(p.length / 3 * 2), 2)); g.setIndex(ix); g.computeVertexNormals(); W.push({ g, c: col || tn[rr() * 4 | 0] }); } };
    ring(R - .3, R + .12, -.9, 1.25, 34, 0, '#66757d'); for (let k = 0; k < 3; k++) ring(R - .5, R - k * .03, .35 + k * .3, .29, 40, k * .5); ring(R - .75, R + .14, h - .12, .2, 30, .3, '#a5b0b0'); ring(R - 1.05, R - .77, h - .1, .13, 60, 0, '#a08a4c'); ring(R - 2.25, R - 1.07, h - .1, .14, 28, .2); ring(R - 2.75, R - 2.27, h - .1, .3, 26, .6, '#8795a0');
    const y = H(X(TERR.sx), TERR.z); const g = add(W, TERR.sx, TERR.z, 0, sceneMat({ key: 'terr', moss: .35, bump: .7, scale: .8, side: T.DoubleSide })); const bed = new T.Mesh(new T.CircleGeometry(R - 2.6, 40).rotateX(-PI / 2), new T.MeshStandardMaterial({ color: '#4c5a26', roughness: 1 })); bed.position.set(X(TERR.sx), y + h - .1, TERR.z); bed.receiveShadow = true; scene.add(bed);
    for (let a = 0; a < 6.28; a += .1) { const x = X(TERR.sx) + Math.cos(a) * (R - .1), z = TERR.z + Math.sin(a) * (R - .1); obstacles.push({ x, z, r: .6 }); shade.push([x, z, 1.3, .32]); } }

  // stone bridge
  const bz = stream(P(2)), ba = Math.atan2(P(bz + 1) - P(bz - 1), 2), B = []; for (const s of [-1, 1]) { B.push({ g: box(.42, 1.5, 7.4), m: mat4(s * 2.12, -.62, 0), c: '#b9ae98' }, { g: box(.5, .16, 7.6), m: mat4(s * 2.12, .2, 0), c: STONE }, { g: box(.2, .16, 7.2), m: mat4(s * 2.12, .86, 0), c: STONE }, { g: new T.CylinderGeometry(1.05, 1.05, .02, 24, 1, false, 0, PI), m: mat4(s * 2.345, -1.05, 0, 0, 0, PI / 2).multiply(mat4(0, 0, 0, 0, 0, 0)), c: '#2b2a22' }); for (let k = 0; k < 6; k++) B.push({ g: box(.32, .95, .32), m: mat4(s * 2.12, .58, -3.6 + k * 1.44), c: STONE }, { g: loft([[.26, .03], [.18, .12], [.06, .15], [0, .1]], 10), m: mat4(s * 2.12, 1.04, -3.6 + k * 1.44), c: '#ddd3be' }); }
  const bo = add(B, P(bz), bz, -ba, mats.stone2); bo.position.y = .04; for (const s of [-1, 1]) for (let k = -4; k <= 4; k++) { const z = bz + k * .9; obstacles.push({ x: X(P(bz) + (z - bz) * Math.tan(ba) + s * 2.2), z, r: .42 }); }

  // stone lanterns around the duelling ground
  const S = [{ g: box(.7, .22, .7), m: mat4(0, .05, 0) }, { g: loft([[1.1, .14], [.6, .13], [.15, .2], [0, .26]], 8), m: mat4(0, .12, 0) }, { g: box(.62, .12, .62), m: mat4(0, 1.26, 0) }, ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => ({ g: box(.1, .4, .1), m: mat4(a * .2, 1.5, b * .2) })), { g: loft([[.34, .05], [.24, .14], [.08, .4], [0, .52]], 4), m: mat4(0, 1.7, 0, 0, PI / 4) }, { g: new T.SphereGeometry(.09, 8, 6), m: mat4(0, 2.08, 0) }].map(p => ({ ...p, c: STONE })), L = [{ g: new T.SphereGeometry(.15, 10, 8), m: mat4(0, 1.5, 0), c: '#ffb44a' }];
  for (const a of [.2, .95, 2.2, 2.95, 3.85, 5.55]) { const sx = Math.cos(a) * 8.8, z = ARENA.z + Math.sin(a) * 8.8; add(S, sx, z, a, mats.stone); add(L, sx, z, 0, mats.lamp); block(X(sx), z, .45); }
}
// Six tiled faces that sweep up to pointed corners
function hexRoof(R, hgt, lift, col) {
  const out = [], C = new T.Color(), PI = Math.PI;
  for (let f = 0; f < 6; f++) { const nu = 54, nv = 10, pos = [], idx = [], uv = [], colr = []; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const u = i / nu * 2 - 1, v = j / nv, r = lerp(R, .12, v), x = u * r * .5, rib = Math.max(0, Math.cos(x * 6.2832 / .235)); pos.push(x * (1 + (1 - v) ** 3 * Math.abs(u) ** 6 * .10), hgt * (.35 * v + .65 * v ** 2.1) + lift * (1 - v) ** 2.2 * Math.abs(u) ** 5 + rib * .05, r * .866 * (1 + (1 - v) ** 3 * Math.abs(u) ** 6 * .10)); uv.push(u, v); C.set(col).multiplyScalar((.5 + .8 * rib) * (.72 + .28 * Math.abs(Math.sin(v * 44)))); if (j === 0) C.set('#8fb0a2'); colr.push(C.r, C.g, C.b); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + nu + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new T.Float32BufferAttribute(colr, 3)); g.setIndex(idx); g.computeVertexNormals(); out.push({ g, m: mat4(0, 0, 0, 0, f * PI / 3) });
    const a = f * PI / 3 + PI / 6, pts = []; for (let k = 0; k <= 9; k++) { const v = k / 9, r = lerp(R * 1.09, .14, v); pts.push(new T.Vector3(Math.sin(a) * r, hgt * (.35 * v + .65 * v ** 2.1) + lift * (1 - v) ** 2.2 + .07, Math.cos(a) * r)); } pts.unshift(new T.Vector3(Math.sin(a) * R * 1.15, lift + .28, Math.cos(a) * R * 1.15)); out.push({ g: new T.TubeGeometry(new T.CatmullRomCurve3(pts), 20, .085, 6), c: '#b5aaa0' }); }
  out.push({ g: new T.CylinderGeometry(R * .93, R * .93, .1, 6), m: mat4(0, 0, 0, 0, PI / 6), c: '#6b2a1c' }); return out;
}

export function buildWorld(scene, renderer, { mobile }) {
  leafy = mobile ? .5 : 1; NOISE.value = makeNoise(); buildMaps();
  scene.background = new T.Color('#3f4a24');
  const env = new T.Scene(); env.add(new T.Mesh(new T.SphereGeometry(1, 32, 16), new T.ShaderMaterial({ side: T.BackSide, vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: `varying vec3 d; void main(){ vec3 v=normalize(d); vec3 c=mix(vec3(.85,.72,.45),vec3(.35,.6,.95),smoothstep(-.05,.6,v.y)); c=mix(vec3(.32,.30,.12),c,smoothstep(-.1,.05,v.y)); c+=vec3(1.,.8,.5)*pow(max(dot(v,${SUN_GLSL}),0.),24.)*5.; gl_FragColor=vec4(c,1.); }` })));
  scene.environment = new T.PMREMGenerator(renderer).fromScene(env, .02, .1, 10).texture; scene.environmentIntensity = .55;
  scene.add(new T.HemisphereLight('#c9d8dc', '#6f7040', 1.15));
  const sun = new T.DirectionalLight('#fff0d0', 3.0); sun.castShadow = true; sun.shadow.mapSize.setScalar(mobile ? 1536 : 2560);
  Object.assign(sun.shadow.camera, { left: -19, right: 19, top: 19, bottom: -19, near: 1, far: 80 }); sun.shadow.bias = -.0005; sun.shadow.normalBias = .03; sun.shadow.radius = 1.8; scene.add(sun, sun.target);
  const mats = {
    stone: sceneMat({ key: 'stone', moss: .8, bump: .7, scale: .9 }), stone2: sceneMat({ key: 'stone2', moss: .22, bump: .6, scale: .8 }), wood: sceneMat({ key: 'wood', bump: .9, scale: 1.3, moss: .12 }), smooth: sceneMat({ key: 'smooth', bump: 0, scale: .4, rough: .6 }),
    paint: sceneMat({ key: 'paint', bump: .2, scale: .9, rough: .62, side: T.DoubleSide }), straw: sceneMat({ key: 'straw', bump: 0, scale: .6, side: T.DoubleSide }),
    lamp: new T.MeshStandardMaterial({ vertexColors: true, emissive: '#ff9a3a', emissiveIntensity: 1.1, roughness: .6 })
  };
  for (const [sx, z, r] of [[-5.2, -30.6, 2.6], [-3.6, -26.2, 1.5], [-4.4, -21.4, 1.5], [-3.2, -14.6, 2], [3.2, -14, 1.2], [5.4, -27.6, 1.7], [4.6, -20, 1.4], [6.8, -19.4, 1.4], [6.8, -24.8, 1.3], [11, -26, 1.6], [2.4, -7.5, 1.5], [-2.2, -1.4, 1.8], [10, -4, 2], [-3.2, 7.4, 2], [1.6, 10.4, 1.4], [8.4, 14.6, 1.6], [-4.8, 20.6, 2], [6, 20.6, 1.8], [-10.4, 34, 2], [10.6, 36, 2]]) flowers.push([X(sx), z, r]);
  buildGround(scene); buildWater(scene); buildRocks(scene, mats); buildTrees(scene, mats); buildHouses(scene, mats); buildPaint();
  const q = mobile ? .5 : 1;
  growLayer(scene, 'grass', 24000 * q | 0, .24, 1); growLayer(scene, 'weed', 5000 * q | 0, .45, 2);
  growLayer(scene, 'flower', 6000 * q | 0, .62, 5);
  return { sun, mats };
}
export const POI = { stream, road: P, pavilion: PAV };
export function updateWorld(w, camera, focus) {
  flora.uCam.value.set(focus.x, focus.z + 3.2); HERO.value.set(focus.x, focus.y + 1, focus.z);
  const s = 38 / w.sun.shadow.mapSize.x, r = v => Math.round(v / s) * s;   // snap to texels so shadows hold still
  w.sun.target.position.set(r(focus.x), 0, r(focus.z + 3)); w.sun.position.copy(w.sun.target.position).addScaledVector(SUN, 45);
}
