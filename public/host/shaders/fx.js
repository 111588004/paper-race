// Paper-scrap effects. Two draw calls at most: `bits` (everything that flies) and `skids` (pencil marks on the ground).
// Each piece is written into a ring buffer once, when emitted; its flight is computed in the vertex shader from its age.
// So there is no per-frame CPU work per piece and nothing is allocated while playing.
//
// emit(kind, {x, y, z, dir, color, power, ground, key})   x, y, z = world position, dir = heading (as in sim.js) towards which pieces are thrown,
//   so for dust and boost behind a car that is its heading + PI.
//   dust, skid, boost: call every frame while it lasts, from the rear of the car at ground level. The rate is limited here per key.
//   spark, star, confetti: call once per event.   power 0..1.   ground = height on which pieces land (default 0).
//   key tells cars apart for the rate limit and for joining skid marks: seat number; falls back to color.
import * as THREE from '/vendor/three.module.js';
import { paperNoise } from './noise.js';

const BITS = 700, SKIDS = 700, STRIDE = 16, SKID_LIFE = 9;
const SCRAP = 0, PUFF = 1, STAR = 2, CONFETTI = 3, STRIP = 4;
const TOYS = ['#e8452c', '#2f7de1', '#f5b700', '#1fa971', '#8e4ec6', '#ff7fb0', '#fdf9ef'];

const BITS_VERT = /* glsl */`
attribute vec4 aPos; attribute vec4 aVel; attribute vec4 aCol; attribute vec4 aInf;
uniform float uTime;
varying vec2 vQ; varying vec3 vCol; varying vec3 vInf;
vec3 rcAt;
void rcFly( out vec3 n ) {
	float t = uTime - aPos.w, life = aVel.w, k = t / life, kind = aInf.y, seed = aInf.x;
	vQ = position.xy; vCol = aCol.rgb; vInf = vec3( kind, seed, k );
	n = vec3( 0.0, 1.0, 0.0 ); rcAt = vec3( 0.0, -99.0, 0.0 );
	if ( k < 0.0 || k >= 1.0 ) return;
	bool puff = kind > 0.5 && kind < 1.5, flat_ = kind > 3.5, conf = kind > 2.5 && kind < 3.5;
	float drag = conf ? 2.4 : ( puff ? 3.2 : 1.7 ), grav = conf ? 5.5 : ( puff ? -0.9 : 9.0 );
	float e = ( 1.0 - exp( - drag * t ) ) / drag, vt = - grav / drag;
	vec3 p = aPos.xyz + aVel.xyz * e; p.y += vt * ( t - e );
	float yaw = seed * 6.2831853, size = aCol.w;
	size *= smoothstep( 0.0, puff ? 0.25 : 0.06, k ) * ( 1.0 - smoothstep( puff ? 0.45 : 0.8, 1.0, k ) );
	vec3 a, b;
	if ( puff ) {
		a = vec3( viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0] ); b = vec3( viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1] );
		float r = ( seed - 0.5 ) * 1.6 + ( seed - 0.5 ) * t * 2.0; vec3 a0 = a; a = a * cos( r ) + b * sin( r ); b = b * cos( r ) - a0 * sin( r );
		size *= 0.75 + 0.6 * k;
	} else {
		float floor_ = aInf.z + 0.03 + seed * 0.03, down = 1.0 - smoothstep( floor_, floor_ + 0.3, p.y );
		if ( conf ) p.xz += vec2( sin( t * 3.1 + yaw ), cos( t * 2.7 + yaw * 1.7 ) ) * 0.22 * ( 1.0 - down );
		p.y = max( p.y, floor_ );
		float s = yaw * 3.0 + ( 5.0 + 9.0 * fract( seed * 7.7 ) ) * ( conf ? t : e * 1.6 );
		if ( flat_ ) { yaw = - aInf.w; s = sin( t * 9.0 + seed * 20.0 ) * 0.45; }
		a = vec3( cos( yaw ), 0.0, sin( yaw ) ); vec3 side = vec3( - a.z, 0.0, a.x );
		n = normalize( vec3( 0.0, mix( cos( s ), 1.0, down ), 0.0 ) + side * ( sin( s ) * ( 1.0 - down ) + 0.01 ) );
		b = cross( n, a );
		if ( flat_ ) a *= 2.6;
	}
	rcAt = p + ( a * position.x + b * position.y ) * size;
}`;
const BITS_FRAG = /* glsl */`
varying vec2 vQ; varying vec3 vCol; varying vec3 vInf;
uniform sampler2D uTex;
float rcStar( vec2 p ) { float a = atan( p.x, p.y ), s = 1.2566371; a = abs( mod( a + s * 0.5, s ) - s * 0.5 ); vec2 q = length( p ) * vec2( sin( a ), cos( a ) ); q.y -= 0.94; vec2 e = normalize( vec2( 0.247, -0.6 ) ); return dot( q, vec2( - e.y, e.x ) ); }
float rcShape( vec2 q ) {
	float k = vInf.x, s = vInf.y;
	if ( k < 0.5 ) { q = vec2( q.x, q.y * ( 1.1 + s * 0.7 ) ); vec2 c = abs( q + vec2( q.y, - q.x ) * 0.25 ); return max( max( c.x, c.y ), ( c.x + c.y ) * ( 0.62 + 0.2 * fract( s * 5.3 ) ) ) - 0.78 + ( texture2D( uTex, q * 0.16 + s * 3.1 ).g - 0.5 ) * 0.5; }
	if ( k < 1.5 ) { float d = length( q - vec2( 0.0, 0.1 ) ) - 0.62; d = min( d, length( q - vec2( -0.5, -0.18 ) ) - 0.42 ); d = min( d, length( q - vec2( 0.5, -0.15 ) ) - 0.44 ); return min( d, length( q - vec2( 0.05, -0.42 ) ) - 0.42 ); }
	if ( k < 2.5 ) return rcStar( q );
	if ( k < 3.5 ) return fract( s * 9.1 ) < 0.3 ? length( q ) - 0.75 : max( abs( q.x ) - 0.9, abs( q.y ) - 0.5 );
	return max( abs( q.x ) - 0.9, abs( q.y + sin( q.x * 5.0 ) * 0.18 ) - 0.3 * ( 1.0 - q.x * q.x * 0.5 ) );
}`;
const BITS_COLOR = /* glsl */`
	float d = rcShape( vQ ), aa = max( fwidth( d ), 1e-4 );
	float cover = clamp( 0.5 - d / aa, 0.0, 1.0 );
	if ( cover < 0.03 ) discard;
	float rim = vInf.x < 0.5 ? 0.16 : ( vInf.x < 1.5 ? 0.1 : ( vInf.x < 2.5 ? 0.09 : 0.0 ) );   // white cut or torn border
	diffuseColor.rgb = mix( vCol, vec3( 0.96, 0.93, 0.85 ), rim > 0.0 ? smoothstep( - rim - aa, - rim + aa, d ) * ( vInf.x > 0.5 && vInf.x < 1.5 ? 0.75 : 1.0 ) : 0.0 );
	diffuseColor.a = cover;`;

const SKID_VERT = /* glsl */`
attribute vec4 aP0; attribute vec4 aP1; attribute vec4 aS;
uniform float uTime;
varying vec3 vS; varying vec2 vW;
#include <common>`;
const SKID_BODY = /* glsl */`
	vec3 d = aP1.xyz - aP0.xyz; vec2 s = position.x < 0.0 ? aS.yz : normalize( vec2( - d.z, d.x ) + 1e-6 );   // starts square to the previous piece: no gaps in bends
	float age = ( uTime - aP0.w ) / ${SKID_LIFE.toFixed(1)}, on = age < 1.0 ? 1.0 : 0.0;
	vec3 transformed = aP0.xyz + d * ( position.x * 0.5 + 0.5 ) + vec3( s.x, 0.0, s.y ) * position.y * aS.x;
	transformed = mix( vec3( 0.0, -99.0, 0.0 ), transformed, on );
	vW = transformed.xz; vS = vec3( position.y * aS.x, aS.x, aP1.w * ( 1.0 - smoothstep( 0.4, 1.0, age ) ) );`;
const SKID_FRAG = /* glsl */`
	float off = abs( abs( vS.x ) - vS.y + 0.16 ), aa = max( fwidth( vS.x ), 1e-4 );
	float mark = clamp( ( 0.13 - off ) / aa + 0.5, 0.0, 1.0 ) * min( 1.0, 0.26 / aa );
	vec4 tooth = texture2D( uTex, vW * 0.85 );
	diffuseColor.a = mark * vS.z * smoothstep( 0.24, 0.62, tooth.g * 0.75 + tooth.r * 0.35 );
	if ( diffuseColor.a < 0.004 ) discard;`;

function ring(count, names) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]); geo.instanceCount = count;
  const data = new Float32Array(count * STRIDE), buf = new THREE.InstancedInterleavedBuffer(data, STRIDE, 1).setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < count; i++) data[i * STRIDE + 3] = -1e4;                    // born long ago = not drawn
  names.forEach((n, i) => geo.setAttribute(n, new THREE.InterleavedBufferAttribute(buf, 4, i * 4)));
  const range = { start: 0, count: 0 };
  let head = 0, lo = count, hi = -1;
  return {
    geo, data, end: -1,
    next() { const i = head; head = (head + 1) % count; if (i < lo) lo = i; if (i > hi) hi = i; return i * STRIDE; },
    flush() {
      if (hi < 0) return;
      if (buf.updateRanges.length) { const a = range.start / STRIDE, b = (range.start + range.count) / STRIDE - 1; if (a < lo) lo = a; if (b > hi) hi = b; } else buf.updateRanges.push(range);
      range.start = lo * STRIDE; range.count = (hi - lo + 1) * STRIDE; buf.needsUpdate = true; lo = count; hi = -1;
    },
    clear() { for (let i = 0; i < count; i++) data[i * STRIDE + 3] = -1e4; lo = 0; hi = count - 1; this.end = -1; },
  };
}

export function createFx(scene) {
  const time = { value: 0 }, uTex = { value: paperNoise() };
  const bits = ring(BITS, ['aPos', 'aVel', 'aCol', 'aInf']), skids = ring(SKIDS, ['aP0', 'aP1', 'aS']);

  const bitMat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, alphaToCoverage: true });
  bitMat.customProgramCacheKey = () => 'rc:bits';
  bitMat.onBeforeCompile = (s) => {
    s.uniforms.uTime = time; s.uniforms.uTex = uTex;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + BITS_VERT)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal; rcFly( objectNormal );').replace('#include <begin_vertex>', 'vec3 transformed = rcAt;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + BITS_FRAG).replace('#include <map_fragment>', `{${BITS_COLOR}\n}`)
      .replace('#include <normal_fragment_maps>', 'normal = normalize( normal + 1.3 * viewMatrix[1].xyz );');   // thin paper glows: never black from below
  };
  const skidMat = new THREE.MeshBasicMaterial({ color: '#3a2f2a', transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  skidMat.customProgramCacheKey = () => 'rc:skids';
  skidMat.onBeforeCompile = (s) => {
    s.uniforms.uTime = time; s.uniforms.uTex = uTex;
    s.vertexShader = s.vertexShader.replace('#include <common>', SKID_VERT).replace('#include <begin_vertex>', SKID_BODY);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vS; varying vec2 vW; uniform sampler2D uTex;').replace('#include <map_fragment>', `{${SKID_FRAG}\n}`);
  };
  const bitMesh = new THREE.Mesh(bits.geo, bitMat), skidMesh = new THREE.Mesh(skids.geo, skidMat);
  for (const m of [bitMesh, skidMesh]) { m.frustumCulled = false; m.matrixAutoUpdate = false; m.visible = false; scene.add(m); }
  bitMesh.receiveShadow = true; bitMesh.name = 'fx-bits'; skidMesh.renderOrder = 1; skidMesh.name = 'fx-skids';

  // Colours are converted once and remembered; last emission per car is kept for the rate limit.
  const colors = new Map(), last = new Map(), toys = TOYS.map((c) => new THREE.Color(c));
  const colorOf = (c, or) => { const k = c || or; let v = colors.get(k); if (!v) { if (colors.size > 64) colors.clear(); v = new THREE.Color(k); colors.set(k, v); } return v; };
  const recent = (kind, o) => {
    let byKey = last.get(kind); if (!byKey) last.set(kind, byKey = new Map());
    const k = o.key ?? o.color ?? 0; let s = byKey.get(k);
    if (!s) { if (byKey.size > 32) byKey.clear(); byKey.set(k, s = { t: -1e4, x: 0, y: 0, z: 0, nx: 0, nz: 0 }); }
    return s;
  };
  let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, sgn = () => rnd() * 2 - 1;

  function put(kind, x, y, z, vx, vy, vz, life, c, size, ground, turn) {
    const o = bits.next(), d = bits.data;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = time.value;
    d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = life;
    d[o + 8] = c.r; d[o + 9] = c.g; d[o + 10] = c.b; d[o + 11] = size;
    d[o + 12] = rnd(); d[o + 13] = kind; d[o + 14] = ground; d[o + 15] = turn;
    if (time.value + life > bits.end) bits.end = time.value + life;
  }

  const kinds = {
    dust(o, x, y, z, dir, p) {
      const s = recent('dust', o); if (time.value - s.t < 0.07 - 0.03 * p) return; s.t = time.value;
      const c = colorOf(o.color && o.tint ? o.color : null, '#e3cfa9'), bx = Math.cos(dir), bz = Math.sin(dir), v = 1 + 1.5 * p;
      put(PUFF, x + sgn() * 0.3, y + 0.15, z + sgn() * 0.3, bx * v + sgn() * 0.8, 0.9 + rnd() * 0.8, bz * v + sgn() * 0.8, 0.45 + rnd() * 0.3, c, 0.2 + 0.2 * p + rnd() * 0.08, y, 0);
    },
    skid(o, x, y, z, dir, p) {                                            // each call draws from the previous call's position to this one
      const s = recent('skid', o), dx = x - s.x, dz = z - s.z, l2 = dx * dx + dz * dz;
      if (time.value - s.t > 0.2 || l2 > 9) { s.x = x; s.y = y; s.z = z; s.t = time.value; s.nx = s.nz = 0; return; }
      if (l2 < 0.09) { s.t = time.value; return; }
      const i = skids.next(), d = skids.data, l = Math.sqrt(l2), nx = -dz / l, nz = dx / l, first = !(s.nx || s.nz);
      d[i] = s.x; d[i + 1] = s.y + 0.02; d[i + 2] = s.z; d[i + 3] = time.value;
      d[i + 4] = x; d[i + 5] = y + 0.02; d[i + 6] = z; d[i + 7] = 0.25 + 0.42 * p;
      d[i + 8] = o.width ? o.width / 2 : 0.62; d[i + 9] = first ? nx : s.nx; d[i + 10] = first ? nz : s.nz;
      s.x = x; s.y = y; s.z = z; s.t = time.value; s.nx = nx; s.nz = nz;
      skids.end = time.value + SKID_LIFE;
    },
    spark(o, x, y, z, dir, p, g) {
      const n = 4 + Math.round(12 * p), c = colorOf(o.color, '#f5b700'), w = colorOf(null, '#fdf9ef');
      for (let i = 0; i < n; i++) { const a = o.dir == null ? rnd() * 6.283 : dir + sgn() * 1.1, v = (1.5 + rnd() * 4) * (0.6 + p); put(SCRAP, x, y, z, Math.cos(a) * v, 2.5 + rnd() * 3.5 * (0.5 + p), Math.sin(a) * v, 0.7 + rnd() * 0.6, i % 3 ? c : w, 0.1 + rnd() * 0.1, g, 0); }
    },
    star(o, x, y, z, dir, p, g) {
      const c = colorOf(null, '#ffc21a'), own = colorOf(o.color, '#ffc21a');
      for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.283 + rnd() * 0.3, v = 3.2 + rnd() * 1.6; put(STAR, x, y, z, Math.cos(a) * v, 4.5 + rnd() * 2.5, Math.sin(a) * v, 0.75 + rnd() * 0.35, i % 3 ? c : own, 0.2 + rnd() * 0.12, g, 0); }
    },
    boost(o, x, y, z, dir, p) {
      const s = recent('boost', o); if (time.value - s.t < 0.028) return; s.t = time.value;
      const c = rnd() < 0.62 ? colorOf(o.color, '#f5b700') : colorOf(null, rnd() < 0.5 ? '#fdf9ef' : '#ffc21a'), l = sgn() * 0.42, v = 2 + 3 * p;
      put(STRIP, x - Math.sin(dir) * l, y + 0.25 + rnd() * 0.45, z + Math.cos(dir) * l, Math.cos(dir) * v, 1.6 + rnd(), Math.sin(dir) * v, 0.45 + rnd() * 0.3, c, 0.15 + rnd() * 0.07, y, dir + sgn() * 0.25);
    },
    confetti(o, x, y, z, dir, p, g) {
      const n = 30 + Math.round(60 * p), own = o.color ? colorOf(o.color, TOYS[0]) : null;
      for (let i = 0; i < n; i++) { const a = rnd() * 6.283, v = rnd() * 7, up = 9 + rnd() * 10; put(CONFETTI, x + sgn() * 0.4, y, z + sgn() * 0.4, Math.cos(a) * v, up, Math.sin(a) * v, 3 + rnd() * 2.2, own && i % 3 === 0 ? own : toys[i % toys.length], 0.13 + rnd() * 0.08, g, 0); }
    },
  };
  const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
  return {
    emit(kind, o = {}) { kinds[kind]?.(o, num(o.x), num(o.y), num(o.z), num(o.dir), Math.min(1, Math.max(0, num(o.power, 0.5))), num(o.ground)); },
    update(dt) {
      time.value += Math.min(0.1, Math.max(0, num(dt)));
      bits.flush(); skids.flush();
      bitMesh.visible = time.value < bits.end; skidMesh.visible = time.value < skids.end;
    },
    clear() { bits.clear(); skids.clear(); last.clear(); },
    dispose() { for (const m of [bitMesh, skidMesh]) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); } },
  };
}
