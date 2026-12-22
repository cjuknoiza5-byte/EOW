// Shared look: sun direction, misty fog, tiling noise, and the material helper used by scenery.
import * as T from 'three';
import { rng, lerp } from './util.js';

export const SUN = new T.Vector3(.62, .76, -.06).normalize();
const v3 = v => `vec3(${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)})`;
export const SUN_GLSL = v3(SUN);
export const FOG = '#c9d3cc', FOG_SUN = '#ffd9a0';
export const time = { value: 0 };

// Fog is thicker near the ground and glows toward the sun. Replaces three.js's flat fog everywhere.
const lin = c => v3((c => ({ x: c.r, y: c.g, z: c.b }))(new T.Color(c)));
T.ShaderChunk.fog_pars_vertex = `#ifdef USE_FOG\n varying vec3 vFogV;\n#endif`;
T.ShaderChunk.fog_vertex = `#ifdef USE_FOG\n vFogV = mvPosition.xyz;\n#endif`;
T.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
 uniform vec3 fogColor; varying vec3 vFogV; uniform float fogDensity;
#endif`;
T.ShaderChunk.fog_fragment = `#ifdef USE_FOG
 { float d=length(vFogV); vec3 w=(vec4(vFogV/d,0.)*viewMatrix).xyz; float y=cameraPosition.y+w.y*d;
   float a=max(d-22.,0.)*fogDensity; float k=1.-exp(-a*mix(1.25,.24,smoothstep(0.,70.,y)));
   float s=pow(max(dot(w,${SUN_GLSL}),0.),5.);
   gl_FragColor.rgb=mix(gl_FragColor.rgb,mix(${lin(FOG)},${lin(FOG_SUN)}*1.25,s*.85),min(k,.97)); }
#endif`;

// 256px tiling noise with four different octaves mixes in RGBA
export function makeNoise() {
  const N = 256, d = new Uint8Array(N * N * 4);
  [[4, 5, 11], [8, 4, 23], [16, 4, 37], [32, 3, 53]].forEach(([base, oct, seed], ch) => {
    const out = new Float32Array(N * N); let amp = 1, sum = 0;
    for (let o = 0; o < oct; o++) {
      const p = Math.min(base << o, N), r = rng(seed * 97 + o), g = Float32Array.from({ length: p * p }, r), s = p / N;
      for (let y = 0; y < N; y++) { const fy = y * s, j = fy | 0; let v = fy - j; v = v * v * (3 - 2 * v); const j1 = (j + 1) % p;
        for (let x = 0; x < N; x++) { const fx = x * s, i = fx | 0; let u = fx - i; u = u * u * (3 - 2 * u); const i1 = (i + 1) % p;
          out[y * N + x] += amp * lerp(lerp(g[j * p + i], g[j * p + i1], u), lerp(g[j1 * p + i], g[j1 * p + i1], u), v); } }
      sum += amp; amp *= .55;
    }
    let lo = 1e9, hi = -1e9; for (const v of out) { if (v < lo) lo = v; if (v > hi) hi = v; }
    for (let i = 0; i < N * N; i++) d[i * 4 + ch] = (out[i] - lo) / (hi - lo) * 255;
  });
  const t = new T.DataTexture(d, N, N); t.wrapS = t.wrapT = T.RepeatWrapping; t.magFilter = T.LinearFilter; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
export const NOISE = { value: null };
// Dither away leaves and roofs that stand between the camera and the hero
export const HERO = { value: new T.Vector3() };
export const FADE_GLSL = p => `{ vec3 fa=${p}-cameraPosition, fb=uHero-cameraPosition; float ft=dot(fa,fb)/dot(fb,fb); if(ft>0.&&ft<.95){ float fq=length(fa-fb*ft); if(fract(52.98*fract(dot(floor(gl_FragCoord.xy),vec2(.06711,.00584))))<smoothstep(2.3,1.2,fq)*.8) discard; } }`;

// Patch a built-in material. All snippets are GLSL.
export function patch(mat, key, { uniforms = {}, vp = '', vNormal = '', vBegin = '', vEnd = '', fp = '', color = '', normal = '', flatNormal = false, emissive = '', rough = '' }) {
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, uniforms, { uN: NOISE, uT: time });
    s.vertexShader = 'uniform float uT; uniform sampler2D uN;\n' + vp + '\n' + s.vertexShader
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + vNormal)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vBegin)
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + vEnd);
    let fs = s.fragmentShader;
    if (flatNormal) fs = fs.replace('#include <normal_fragment_begin>', 'float faceDirection=1.; vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;');
    s.fragmentShader = 'uniform float uT; uniform sampler2D uN;\nvec3 S(float r,float g,float b){return pow(vec3(r,g,b),vec3(2.2));}\n' + fp + '\n' + fs
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + color)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + rough)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + normal)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + emissive);
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

// Scenery material: vertex colours, stone/wood grain from noise, optional moss on upward faces, optional glowing seams.
export function sceneMat({ key, rough = .9, metal = 0, moss = 0, bump = .5, scale = .5, local = false, glow = null, flat = false, side = T.FrontSide }) {
  const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal, flatShading: flat, side });
  const u = { uGlow: { value: new T.Color(glow || '#000') }, uFlash: { value: 0 }, uHero: HERO };
  m.userData.u = u;
  return patch(m, 'scene' + key, {
    uniforms: u,
    vp: 'varying vec3 vWP,vWN;',
    vEnd: `{ vec4 q=vec4(transformed,1.); vec3 n=objectNormal;
      #ifdef USE_INSTANCING
       q=instanceMatrix*q; n=mat3(instanceMatrix)*n;
      #endif
      vWN=normalize(mat3(modelMatrix)*n); vWP=${local ? 'position*1.6+vec3(modelMatrix[0][0]*0.)' : '(modelMatrix*q).xyz'}; ${local ? 'vWN=normalize(objectNormal);' : ''} }`,
    fp: `varying vec3 vWP,vWN; uniform vec3 uGlow,uHero; uniform float uFlash;
      vec4 tri(vec3 p,vec3 n){ vec3 w=pow(abs(n)+.01,vec3(4.)); w/=w.x+w.y+w.z; return texture2D(uN,p.zy)*w.x+texture2D(uN,p.xz)*w.y+texture2D(uN,p.xy)*w.z; }`,
    color: `vec4 tn=tri(vWP*${scale.toFixed(3)},vWN), tf=tri(vWP*${(scale * 3.7).toFixed(3)},vWN);
      diffuseColor.rgb*=.62+.5*tn.g+.35*(tf.b-.35);
      ${moss ? `float ms=smoothstep(.42,.72,vWN.y+(tn.r-.5)*1.1)*${moss.toFixed(2)}; diffuseColor.rgb=mix(diffuseColor.rgb,mix(S(.24,.33,.08),S(.46,.53,.16),tf.g),ms);` : ''}`,
    normal: bump ? `{ vec4 a=tri(vWP*${(scale * 2.2).toFixed(3)}+vec3(.013,0.,0.),vWN),b=tri(vWP*${(scale * 2.2).toFixed(3)}+vec3(0.,.013,.013),vWN),c=tri(vWP*${(scale * 2.2).toFixed(3)},vWN);
      normal=normalize(normal+vec3(c.g-a.g,c.g-b.g,0.)*${(bump * 3).toFixed(2)}); }` : '',
    emissive: `${glow ? 'float sm=1.-smoothstep(.0,.035,abs(tn.g-.5)); totalEmissiveRadiance+=uGlow*sm*(2.2+1.2*sin(uT*3.+vWP.y*3.));' : ''} totalEmissiveRadiance+=vec3(1.,.95,.85)*uFlash; ${local ? '' : FADE_GLSL('vWP')}`
  });
}
