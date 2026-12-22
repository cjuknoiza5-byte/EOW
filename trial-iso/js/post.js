// Compact post chain: MSAA scene -> bloom pyramid -> sun shafts, tone mapping and colour grade.
import * as T from 'three';
import { SUN } from './shade.js';

const VS = 'varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }';
export class Post {
  constructor(renderer) {
    this.r = renderer; this.cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.scene = new T.Scene();
    this.quad = new T.Mesh(new T.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.scene.add(this.quad);
    const o = { type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: false };
    this.main = new T.WebGLRenderTarget(4, 4, { ...o, depthBuffer: true, samples: 4 });
    this.mips = Array.from({ length: 5 }, () => new T.WebGLRenderTarget(4, 4, o));
    const M = (u, f, extra) => new T.ShaderMaterial({ uniforms: u, vertexShader: VS, fragmentShader: 'varying vec2 v; ' + f, depthTest: false, depthWrite: false, ...extra });
    this.down = M({ t: { value: null }, px: { value: new T.Vector2() }, first: { value: 0 } }, `uniform sampler2D t; uniform vec2 px; uniform float first;
      void main(){ vec3 c=texture2D(t,v).rgb*4.; for(int i=0;i<4;i++){ vec2 o=vec2(i<2?-1.:1.,(i==0||i==2)?-1.:1.); c+=texture2D(t,v+o*px).rgb; } c/=8.;
       if(first>.5){ float l=max(c.r,max(c.g,c.b)); c=min(c,vec3(4.5))*smoothstep(.95,2.1,l); } gl_FragColor=vec4(c,1.); }`);
    this.up = M({ t: { value: null }, px: { value: new T.Vector2() } }, `uniform sampler2D t; uniform vec2 px;
      void main(){ vec3 c=vec3(0.); for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++) c+=texture2D(t,v+vec2(x,y)*px).rgb*float((2-abs(x))*(2-abs(y))); gl_FragColor=vec4(c/16.*.85,1.); }`, { blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, transparent: true });
    this.final = M({ t: { value: null }, b: { value: null }, sun: { value: new T.Vector3() }, asp: { value: 1 }, hurt: { value: 0 }, qi: { value: 0 }, time: { value: 0 }, px: { value: new T.Vector2() } }, `uniform sampler2D t,b; uniform vec2 px; uniform vec3 sun; uniform float asp,hurt,qi,time;
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
      void main(){ vec2 c=v-.5; float r2=dot(c*vec2(asp>1.?1.:asp*1.3,1.),c);
       vec3 col; if(qi>.01){ vec2 o=c*qi*.022; col=vec3(texture2D(t,v+o).r,texture2D(t,v).g,texture2D(t,v-o).b); } else col=texture2D(t,v).rgb;
       vec3 bl=texture2D(b,v).rgb;
       if(sun.z>0.){ vec3 s=vec3(0.); vec2 d=(sun.xy-v)/12.; float j=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584)))); float w=1.; for(int i=0;i<11;i++){ s+=texture2D(b,v+d*(float(i)+j)*.85).rgb*w; w*=.9; } bl+=s*.055*sun.z*vec3(1.,.82,.55); }
       col+=bl*.30; col*=1.02;
       col=aces(col*.92); float l=dot(col,vec3(.3,.59,.11));
       vec3 br=texture2D(t,v+vec2(px.x,0.)).rgb+texture2D(t,v-vec2(px.x,0.)).rgb+texture2D(t,v+vec2(0.,px.y)).rgb+texture2D(t,v-vec2(0.,px.y)).rgb; br=aces(br*.23); col=clamp(col+(col-br)*.45,0.,1.); col=mix(vec3(l),col,1.14); col=mix(col,col*col*(3.-2.*col),.35); col=mix(col,col*vec3(1.05,1.0,.90)+vec3(.0,.004,.012),.6);
       col*=1.-r2*.5; col=mix(col,vec3(.55,.03,.02),hurt*smoothstep(.08,.5,r2));
       col=pow(max(col,0.),vec3(1./2.2)); col+=(fract(sin(dot(v,vec2(12.9898,78.233))+time)*43758.5)-.5)*.012;
       gl_FragColor=vec4(col,1.); }`);
  }
  size(w, h) { this.main.setSize(w, h); let a = w, b = h; for (const m of this.mips) { a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); m.setSize(a, b); } this.final.uniforms.asp.value = w / h; this.final.uniforms.px.value.set(1 / w, 1 / h); }
  pass(mat, target) { this.quad.material = mat; this.r.setRenderTarget(target); this.r.render(this.scene, this.cam); }
  render(scene, camera) {
    const r = this.r, ac = r.autoClear; r.setRenderTarget(this.main); r.clear(); r.render(scene, camera);
    r.autoClear = false;
    let src = this.main; this.mips.forEach((m, i) => { const u = this.down.uniforms; u.t.value = src.texture; u.px.value.set(1 / src.width, 1 / src.height); u.first.value = i ? 0 : 1; this.pass(this.down, m); src = m; });
    for (let i = this.mips.length - 1; i > 0; i--) { const m = this.mips[i], u = this.up.uniforms; u.t.value = m.texture; u.px.value.set(1 / m.width, 1 / m.height); this.pass(this.up, this.mips[i - 1]); }
    const f = this.final.uniforms; f.t.value = this.main.texture; f.b.value = this.mips[0].texture;
    const p = this._p ||= new T.Vector3(); p.copy(camera.position).addScaledVector(SUN, 100).project(camera); const vis = p.z < 1 ? Math.max(0, 1.5 - Math.max(Math.abs(p.x), Math.abs(p.y))) : 0;
    f.sun.value.set(p.x * .5 + .5, p.y * .5 + .5, Math.min(vis, 1));
    this.pass(this.final, null); r.autoClear = ac;
  }
}
