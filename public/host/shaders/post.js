// Final image. Level 0: plain render. Level 1 (default) and 2: scene into a 4x antialiased linear buffer, then one pass with a
// warm grade, a light vignette, tone mapping and sRGB. Outside the play area only, a tilt-shift blur (3 small passes, skipped when
// the play area fills the view). The blur is masked by where each pixel's view ray meets the floor (and the space cars use above it),
// never by screen position, so it cannot reach the road or a car however the camera moves.
import * as THREE from '/vendor/three.module.js';

const MAX_PIXELS = [2.1e6, 3.7e6, 6e6];      // drawing buffer cap per level; a Retina MacBook would otherwise ask for 6 MP and more
const TOP = 5;                               // tallest thing kept sharp: a car with antenna on the bridge
const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';

const DOWN = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uStep; varying vec2 vUv;
void main() { gl_FragColor = 0.25 * ( texture2D( tSrc, vUv + uStep ) + texture2D( tSrc, vUv - uStep ) + texture2D( tSrc, vUv + vec2( uStep.x, - uStep.y ) ) + texture2D( tSrc, vUv + vec2( - uStep.x, uStep.y ) ) ); }`;
const BLUR = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uStep; varying vec2 vUv;
void main() {
	vec4 c = texture2D( tSrc, vUv ) * 0.1964826;
	c += ( texture2D( tSrc, vUv + uStep * 1.4117647 ) + texture2D( tSrc, vUv - uStep * 1.4117647 ) ) * 0.2969069;
	c += ( texture2D( tSrc, vUv + uStep * 3.2941176 ) + texture2D( tSrc, vUv - uStep * 3.2941176 ) ) * 0.0944704;
	c += ( texture2D( tSrc, vUv + uStep * 5.1764706 ) + texture2D( tSrc, vUv - uStep * 5.1764706 ) ) * 0.0103814;
	gl_FragColor = c;
}`;
const FINAL = /* glsl */`
uniform sampler2D tSrc; uniform sampler2D tBlur; uniform vec2 uTexel;
uniform vec3 uCam, uRayC, uRayX, uRayY; uniform vec4 uFocus; uniform vec2 uFade; uniform vec3 uWarm; uniform float uVignette;
varying vec2 vUv;
#include <common>
#define RC_TOP ${TOP.toFixed(1)}
float off( vec2 p ) { return length( max( abs( p - uFocus.xy ) - uFocus.zw, 0.0 ) ); }
void main() {
	vec2 q = vUv * 2.0 - 1.0;
	vec3 col = texture2D( tSrc, vUv ).rgb;
	float away = 0.0;
	#ifdef RC_BLUR
		vec3 ray = uRayC + uRayX * q.x + uRayY * q.y;
		// The ray passes the space where cars can be (floor up to RC_TOP) between these two points. Sharp if any of it is in the area.
		float down = 1.0 / max( - ray.y, 1e-4 );
		vec2 a = uCam.xz + ray.xz * max( uCam.y - RC_TOP, 0.0 ) * down, b = uCam.xz + ray.xz * uCam.y * down;
		away = smoothstep( uFade.x, uFade.y, min( off( a ), min( off( mix( a, b, 0.5 ) ), off( b ) ) ) );
	#endif
	#ifdef RC_SHARPEN
		vec3 near = texture2D( tSrc, vUv + vec2( uTexel.x, 0.0 ) ).rgb + texture2D( tSrc, vUv - vec2( uTexel.x, 0.0 ) ).rgb + texture2D( tSrc, vUv + vec2( 0.0, uTexel.y ) ).rgb + texture2D( tSrc, vUv - vec2( 0.0, uTexel.y ) ).rgb;
		col = max( col + clamp( col - near * 0.25, - 0.06, 0.06 ) * 0.35 * ( 1.0 - away ), 0.0 );
	#endif
	#ifdef RC_BLUR
		col = mix( col, texture2D( tBlur, vUv ).rgb, away );
	#endif
	float grey = dot( col, vec3( 0.2126, 0.7152, 0.0722 ) );
	col = max( mix( vec3( grey ), col, 1.03 ), 0.0 ) * uWarm;
	col *= 1.0 - uVignette * smoothstep( 0.45, 1.5, length( q * vec2( 1.0, 0.92 ) ) );
	gl_FragColor = vec4( col, 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	gl_FragColor.rgb += ( fract( 52.9829189 * fract( dot( floor( gl_FragCoord.xy ), vec2( 0.06711056, 0.00583715 ) ) ) ) - 0.5 ) / 255.0;
}`;

export function createPost(renderer, scene, camera) {
  // Khronos neutral keeps the players' marker colours true and only rolls off highlights. Applied by the final pass, or by three at level 0.
  renderer.toneMapping = THREE.NeutralToneMapping;
  const gl = renderer.getContext(), info = renderer.info;
  let level = 1, W = 1, H = 1, ratio = 1, dirty = true, broken = false, checked = 0, bytes = false, rt = null, small = null, small2 = null;
  const size = new THREE.Vector2(), ndc = new THREE.Vector3();

  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  tri.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
  const pass = (name, fragmentShader, uniforms, defines = {}) => {
    const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: name.startsWith('final') });
    m.customProgramCacheKey = () => 'rc-post-' + name; return m;
  };
  const tex = () => ({ value: null }), v2 = () => ({ value: new THREE.Vector2() }), v3 = (...a) => ({ value: new THREE.Vector3(...a) });
  const down = pass('down', DOWN, { tSrc: tex(), uStep: v2() }), blur = pass('blur', BLUR, { tSrc: tex(), uStep: v2() });
  const U = { tSrc: tex(), tBlur: tex(), uTexel: v2(), uCam: v3(), uRayC: v3(), uRayX: v3(), uRayY: v3(), uFocus: { value: new THREE.Vector4(0, 0, 25, 14) }, uFade: { value: new THREE.Vector2(1, 11) }, uWarm: v3(1.02, 1.0, 0.965), uVignette: { value: 0.3 } };
  const finals = [0, 1, 2, 3].map((k) => pass('final' + k, FINAL, U, { ...(k & 1 ? { RC_BLUR: '' } : {}), ...(k & 2 ? { RC_SHARPEN: '' } : {}) }));
  const quad = new THREE.Mesh(tri, finals[0]); quad.frustumCulled = false;
  const quadScene = new THREE.Scene(); quadScene.add(quad); quadScene.matrixWorldAutoUpdate = false;
  const quadCam = new THREE.Camera();
  const draw = (m, target) => { quad.material = m; renderer.setRenderTarget(target); renderer.render(quadScene, quadCam); };

  function free() { rt?.dispose(); small?.dispose(); small2?.dispose(); rt = small = small2 = null; }
  const complete = (t) => { renderer.setRenderTarget(t); const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; renderer.setRenderTarget(null); return ok || gl.isContextLost(); };
  function targets() {
    free();
    const make = (w, h, samples, depthBuffer) => new THREE.WebGLRenderTarget(w, h, bytes
      ? { type: THREE.UnsignedByteType, colorSpace: THREE.SRGBColorSpace, samples, depthBuffer } : { type: THREE.HalfFloatType, samples, depthBuffer });
    const d = level === 2 ? 2 : 4, w = Math.max(1, size.x), h = Math.max(1, size.y), sw = Math.max(1, Math.round(w / d)), sh = Math.max(1, Math.round(h / d));
    rt = make(w, h, 4, true); small = make(sw, sh, 0, false); small2 = make(sw, sh, 0, false);
    if (complete(rt) && complete(small)) return true;
    if (!bytes) { bytes = true; return targets(); }
    return false;
  }
  function resize() {
    dirty = false; checked = 0;
    const r = Math.min(ratio, Math.sqrt(MAX_PIXELS[level] / Math.max(1, W * H)));
    renderer.setPixelRatio(r); renderer.setSize(W, H, false);
    renderer.getDrawingBufferSize(size);
    if (level > 0 && !broken) { if (!targets()) fail('render target'); } else free();
  }
  function fail(why) { broken = true; free(); renderer.setRenderTarget(null); console.warn('post: off,', why); }

  // Fills the ray uniforms; true when some part of the view lies outside the sharp area.
  function rays() {
    if (!camera.isPerspectiveCamera) return false;
    const p = camera.projectionMatrix.elements, m = camera.matrixWorld.elements, X = U.uRayX.value, Y = U.uRayY.value, C = U.uRayC.value, cam = U.uCam.value.setFromMatrixPosition(camera.matrixWorld);
    X.set(m[0], m[1], m[2]).normalize(); Y.set(m[4], m[5], m[6]).normalize(); C.set(-m[8], -m[9], -m[10]).normalize();
    C.addScaledVector(X, p[8] / p[0]).addScaledVector(Y, p[9] / p[5]); X.multiplyScalar(1 / p[0]); Y.multiplyScalar(1 / p[5]);
    if (cam.y <= 0) return false;
    const f = U.uFocus.value, edge = U.uFade.value.x;
    for (let i = 0; i < 4; i++) {
      ndc.copy(C).addScaledVector(X, i & 1 ? 1 : -1).addScaledVector(Y, i & 2 ? 1 : -1);
      const t = 1 / Math.max(-ndc.y, 1e-4), t1 = Math.max(cam.y - TOP, 0) * t;    // the higher point: strict enough, a false yes only costs time
      const a = Math.max(0, Math.abs(cam.x + ndc.x * t1 - f.x) - f.z), b = Math.max(0, Math.abs(cam.z + ndc.z * t1 - f.y) - f.w);
      const a0 = Math.max(0, Math.abs(cam.x + ndc.x * cam.y * t - f.x) - f.z), b0 = Math.max(0, Math.abs(cam.z + ndc.z * cam.y * t - f.y) - f.w);
      if (Math.min(Math.hypot(a, b), Math.hypot(a0, b0)) > edge) return true;
    }
    return false;
  }

  return {
    render() {
      if (dirty) resize();
      if (level === 0 || broken) { renderer.setRenderTarget(null); renderer.render(scene, camera); return; }
      const auto = info.autoReset; info.autoReset = false; info.reset();        // so renderer.info covers the whole frame
      try {
        renderer.setRenderTarget(rt); renderer.render(scene, camera);
        const soft = rays();
        if (soft) {
          const w = small.width, h = small.height;
          down.uniforms.tSrc.value = rt.texture; down.uniforms.uStep.value.set(1 / rt.width, 1 / rt.height).multiplyScalar(level === 2 ? 0.5 : 1); draw(down, small);
          const u = blur.uniforms, k = level === 2 ? 1.6 : 1;
          u.tSrc.value = small.texture; u.uStep.value.set(k / w, 0); draw(blur, small2);
          u.tSrc.value = small2.texture; u.uStep.value.set(0, k / h); draw(blur, small);
        }
        U.tSrc.value = rt.texture; U.tBlur.value = small.texture; U.uTexel.value.set(1 / rt.width, 1 / rt.height);
        draw(finals[(soft ? 1 : 0) + (level === 2 ? 2 : 0)], null);
        if (checked < 3) {                                                      // a pass that did not compile would leave a black screen
          checked++;
          if (info.programs?.some((p) => p.cacheKey.includes('rc-post-') && p.diagnostics && !p.diagnostics.runnable)) fail('shader');
        }
      } catch (e) { fail(e?.message || 'error'); }
      info.autoReset = auto;
      if (broken) renderer.render(scene, camera);
    },
    setSize(w, h, pixelRatio = 1) { W = Math.max(1, w); H = Math.max(1, h); ratio = pixelRatio; dirty = true; },
    quality(l) { l = Math.min(2, Math.max(0, Math.round(l) || 0)); if (l !== level) { level = l; dirty = true; } return level; },
    // Sharp area on the floor: centre and half size in world units. Defaults to the whole track. Call it for lobby or podium cameras.
    focus({ x = 0, z = 0, hx = 25, hz = 14, fade = 10 } = {}) { U.uFocus.value.set(x, z, hx, hz); U.uFade.value.set(1, 1 + fade); },
    get status() { return { level, active: level > 0 && !broken, hdr: !bytes, width: size.x, height: size.y }; },
    dispose() { free(); tri.dispose(); down.dispose(); blur.dispose(); for (const f of finals) f.dispose(); },
  };
}
