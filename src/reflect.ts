// Live reflections: a small cube map around the player's car (one face per frame), a mirror camera for the cockpit,
// and a depth copy that feeds the soft shadows.
import * as THREE from 'three';
import { U } from './world';

export class Reflect {
  rt: THREE.WebGLCubeRenderTarget; cube: THREE.CubeCamera; mirror: THREE.WebGLRenderTarget; mcam = new THREE.PerspectiveCamera(46, 3.2, .3, 6000); private face = 0; private blk: THREE.WebGLRenderTarget; private q: THREE.Mesh; private qs = new THREE.Scene(); private qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); private bm: THREE.ShaderMaterial; private flip = 0; private tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(-.05, 0, 0)); private still?: THREE.WebGLCubeRenderTarget;
  constructor(private r: THREE.WebGLRenderer, private scene: THREE.Scene, private sun: any, size: number) {
    this.rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, colorSpace: THREE.LinearSRGBColorSpace }); this.cube = new THREE.CubeCamera(.5, 9000, this.rt); this.cube.layers.set(1); this.cube.coordinateSystem = r.coordinateSystem; this.cube.updateCoordinateSystem(); U.uCube.value = this.rt.texture;
    this.mirror = new THREE.WebGLRenderTarget(640, 200, { type: THREE.HalfFloatType, samples: 4 }); this.mcam.layers.set(1); this.mcam.layers.enable(2);
    const s = sun.shadow.mapSize.x; this.blk = new THREE.WebGLRenderTarget(s / 2, s / 4, { type: THREE.FloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false }); U.uBlk.value = this.blk.texture;
    this.bm = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { t: { value: null }, px: { value: new THREE.Vector2(.5 / s, 1 / s) } }, vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: 'varying vec2 v; uniform highp sampler2D t; uniform vec2 px; void main(){ float d = 1.; for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) d = min(d, texture2D(t, v + (vec2(i, j) * 2. - 1.) * px).r); gl_FragColor = vec4(d); }' });
    this.q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.bm); this.q.frustumCulled = false; this.qs.add(this.q);
  }
  private guarded(f: () => void) { const r = this.r, a = r.shadowMap.autoUpdate, t = r.getRenderTarget(); r.shadowMap.autoUpdate = false; f(); r.shadowMap.autoUpdate = a; r.setRenderTarget(t); }
  faces(p: THREE.Vector3, n = 1) { this.cube.position.set(p.x, p.y + .55, p.z); this.cube.updateMatrixWorld(true); const live = U.uCube.value; U.uCube.value = this.still?.texture ?? null; /* never read the cube while drawing into it */ this.guarded(() => { for (let i = 0; i < n; i++) { this.r.setRenderTarget(this.rt, this.face); this.r.clear(); this.r.render(this.scene, this.cube.children[this.face] as THREE.Camera); this.face = (this.face + 1) % 6; } }); U.uCube.value = live; }
  /** a frozen copy that cars use while they are themselves being drawn into the live cube */
  freeze(p: THREE.Vector3) { const s = this.still = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, colorSpace: THREE.LinearSRGBColorSpace }), live = U.uCube.value; U.uCube.value = null; this.cube.position.copy(p).y += 1; this.cube.updateMatrixWorld(true); this.guarded(() => { for (let i = 0; i < 6; i++) { this.r.setRenderTarget(s, i); this.r.render(this.scene, this.cube.children[i] as THREE.Camera); } }); U.uCube.value = live; }
  rear(car: THREE.Object3D) { if (this.flip++ & 1) return; const c = this.mcam; c.position.set(0, 1.02, -.2).applyQuaternion(car.quaternion).add(car.position); c.quaternion.copy(car.quaternion).multiply(this.tilt); c.updateMatrixWorld(true); this.guarded(() => { this.r.setRenderTarget(this.mirror); this.r.clear(); this.r.render(this.scene, c); }); }
  /** copy the sun's depth map into a plain texture so shaders can read distances from it (it is bound for comparisons only) */
  blockers() {
    const sh = this.sun.shadow, dt = sh.map?.depthTexture; if (!dt) return; const r = this.r, gl = r.getContext() as WebGL2RenderingContext, w = (r.properties.get(dt) as any).__webglTexture; if (!w) return; const T = gl.TEXTURE_2D, set = (cmp: number, f: number) => { r.state.bindTexture(T, w); gl.texParameteri(T, gl.TEXTURE_COMPARE_MODE, cmp); gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, f); };
    set(gl.NONE, gl.NEAREST); this.bm.uniforms.t.value = dt; this.guarded(() => { r.setRenderTarget(this.blk); r.render(this.qs, this.qc); }); set(gl.COMPARE_REF_TO_TEXTURE, gl.LINEAR);
    for (let i = 0; i < 2; i++) { const c = sh.getCamera(i), v = sh._viewports[i]; U.uBlkM.value[i].copy(sh.getMatrix(i)); const W = c.right - c.left, Hh = c.top - c.bottom; U.uCasc.value[i].set(c.far - c.near, v.z / 2 / W, v.w / Hh, 0); }
  }
}
