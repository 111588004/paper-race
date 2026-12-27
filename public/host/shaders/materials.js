// Paper-and-toys materials. All are MeshStandardMaterial with small additions, so lights, shadows, fog, instancing,
// vertex colours and every normal option (map, side, transparent, roughness ...) keep working and can be passed in.
// The pattern lives on the object in world-sized units (object scale is compensated): no UVs are needed, and it does not swim.
// Cost over a plain standard material: ONE extra texture sample and a few dozen instructions.
import * as THREE from '/vendor/three.module.js';
import { paperNoise, woodNoise } from './noise.js';

export const PAPER = '#fdf9ef';

const VERT_PARS = /* glsl */`
varying vec3 vRcP;
varying vec3 vRcN;
#include <common>`;
const VERT = /* glsl */`
#include <begin_vertex>
vec3 rcScale = vec3( length( modelMatrix[0].xyz ), length( modelMatrix[1].xyz ), length( modelMatrix[2].xyz ) );
vec3 rcShift = vec3( 0.0 );
#ifdef USE_INSTANCING
	rcScale *= vec3( length( instanceMatrix[0].xyz ), length( instanceMatrix[1].xyz ), length( instanceMatrix[2].xyz ) );
	rcShift = vec3( 1.7, 2.3, 1.1 ) * float( gl_InstanceID % 61 );
#endif
vRcP = position * rcScale + rcShift;
vRcN = normal;`;

const FRAG_PARS = /* glsl */`
uniform sampler2D uRcTex;
uniform vec4 uRcA;
uniform vec4 uRcB;
varying vec3 vRcP;
varying vec3 vRcN;
vec2 rcP, rcDx, rcDy;         // position on the face in world units, with its screen derivatives
vec2 rcBump = vec2( 0.0 );    // height change per pixel in x and y
float rcRough = 0.0;
float rcHash( vec2 p ) { p = fract( p * vec2( 0.1031, 0.1137 ) ); p += dot( p, p.yx + 33.33 ); return fract( ( p.x + p.y ) * p.x * 17.13 ); }
// Position on the face the surface points at. The derivatives are continuous across faces, so no mip seams.
void rcFace( bool swap ) {
	vec3 n = abs( vRcN ), dx = dFdx( vRcP ), dy = dFdy( vRcP );
	if ( n.y >= n.x && n.y >= n.z ) { rcP = vRcP.xz; rcDx = dx.xz; rcDy = dy.xz; }
	else if ( n.x >= n.z ) { rcP = vRcP.zy; rcDx = dx.zy; rcDy = dy.zy; }
	else { rcP = vRcP.xy; rcDx = dx.xy; rcDy = dy.xy; }
	if ( swap ) { rcP = rcP.yx; rcDx = rcDx.yx; rcDy = rcDy.yx; }
}
vec4 rcTex( vec2 p, vec2 perUnit ) { return textureGrad( uRcTex, p * perUnit, rcDx * perUnit, rcDy * perUnit ); }
void rcSlope( vec2 s, float strength ) { s = ( s * 2.0 - 1.0 ) * strength; rcBump += vec2( dot( s, rcDx ), dot( s, rcDy ) ); }
// Share of a pixel covered by a line of the given width at distance d from its centre: thin lines fade, never flicker.
float rcLine( float d, float width, float px ) { px = max( px, 1e-5 ); return clamp( ( width * 0.5 + px * 0.5 - d ) / px, 0.0, 1.0 ) * min( 1.0, width / px ); }
// Sine stripes that fade out before they get finer than the pixels.
float rcStripes( float x, float freq, float px ) { float w = px * freq; return sin( x * freq * 6.2831853 ) * exp( - 14.0 * w * w ); }
vec3 rcPerturb( vec3 N, float faceDir ) {
	vec3 sx = dFdx( - vViewPosition ), sy = dFdy( - vViewPosition );
	vec3 r1 = cross( sy, N ), r2 = cross( N, sx );
	float det = dot( sx, r1 ) * faceDir;
	return normalize( ( abs( det ) + 1e-9 ) * N - sign( det ) * ( rcBump.x * r1 + rcBump.y * r2 ) );
}
#include <common>`;

// Each block sees diffuseColor (after map and vertex colour) and may change it, rcRough and the bump.
const KIND = {
  // a: tone amount, bump, -, -
  paper: /* glsl */`
	rcFace( false );
	vec4 n = rcTex( rcP + 0.13, vec2( 0.42 ) );
	float ink = 1.0 - dot( diffuseColor.rgb, vec3( 0.3, 0.6, 0.1 ) );
	diffuseColor.rgb *= 1.0 + ( ( n.r - 0.5 ) * 0.7 + ( n.g - 0.5 ) ) * uRcA.x * ( 1.0 - 0.6 * ink );
	rcSlope( n.ba, uRcA.y );`,
  // a: tone, bump, flutes per unit, flute amount
  cardboard: /* glsl */`
	rcFace( RC_SWAP );
	vec4 n = rcTex( rcP, vec2( 0.42 ) );
	float px = length( vec2( rcDx.x, rcDy.x ) );
	diffuseColor.rgb *= 1.0 + ( ( n.r - 0.5 ) + ( n.g - 0.5 ) * 1.3 ) * uRcA.x + rcStripes( rcP.x, uRcA.z, px ) * uRcA.w;
	rcSlope( n.ba, uRcA.y );`,
  // a: 1 / thickness, layers, line depth, corrugated 0/1    b: flute length
  edge: /* glsl */`
	vec3 e = RC_AXIS;                                   // x: through the card, yz: round the outline
	vec3 ex = dFdx( e ), ey = dFdy( e );
	float px = length( vec2( ex.x, ey.x ) ), across = e.x * uRcA.x + 0.5, run = e.y + e.z * 0.83, prun = abs( ex.y + ex.z * 0.83 ) + abs( ey.y + ey.z * 0.83 );
	rcP = vec2( run, e.x ); rcDx = vec2( ex.y + ex.z * 0.83, ex.x ); rcDy = vec2( ey.y + ey.z * 0.83, ey.x );
	vec4 n = rcTex( rcP, vec2( 0.42, 1.7 ) );
	float fine = exp( - 14.0 * pow2( px * uRcA.x * uRcA.y ) );
	float cut = sin( ( across * uRcA.y + ( n.r - 0.5 ) * 0.5 ) * 6.2831853 ) * fine;
	diffuseColor.rgb *= 1.0 + ( n.g - 0.5 ) * 0.22 + cut * uRcA.z;
	#ifdef RC_FLUTES
		float mid = abs( across - 0.5 ), wave = 0.5 + 0.3 * sin( run * uRcB.x * 6.2831853 );
		float seen = exp( - 10.0 * pow2( prun * uRcB.x ) ) * step( mid, 0.36 );
		float sheet = rcLine( abs( across - wave ), 0.13, px * uRcA.x + prun * uRcB.x );
		diffuseColor.rgb *= mix( mid < 0.36 ? 0.66 : 1.0, 0.42 + 0.6 * sheet, seen );
	#endif`,
  // a: board width (0 = one piece), board length, gap, gloss change    b: tone, bump, board-to-board tone, gap darkness
  wood: /* glsl */`
	rcFace( RC_SWAP );
	vec2 shift = vec2( 0.0 ); float board = 0.5, gap = 0.0;
	if ( uRcA.x > 0.0 ) {
		float row = floor( rcP.y / uRcA.x ), along = rcP.x / uRcA.y + rcHash( vec2( row, 3.7 ) ) * 7.0, col = floor( along );
		vec2 id = vec2( row * 7.3 + 91.7, col * 3.1 + 17.3 );
		board = rcHash( id ); shift = vec2( board * 23.0, rcHash( id.yx ) * 17.0 );
		vec2 px = vec2( length( vec2( rcDx.y, rcDy.y ) ), length( vec2( rcDx.x, rcDy.x ) ) );
		float dy = abs( fract( rcP.y / uRcA.x + 0.5 ) - 0.5 ) * uRcA.x, dx = abs( fract( along + 0.5 ) - 0.5 ) * uRcA.y;
		gap = max( rcLine( dy, uRcA.z, px.x ), rcLine( dx, uRcA.z * 0.8, px.y ) );
	}
	vec4 n = rcTex( rcP + shift, vec2( 0.14, 0.42 ) );
	diffuseColor.rgb *= 1.0 + ( n.r - 0.55 ) * uRcB.x + ( n.g - 0.95 ) * uRcB.x * 1.2;
	diffuseColor.rgb *= 1.0 + ( board - 0.5 ) * uRcB.z * vec3( 0.8, 1.0, 1.25 );
	diffuseColor.rgb *= 1.0 - gap * uRcB.w;
	rcRough = ( 0.55 - n.r ) * uRcA.w + gap * 0.4;
	rcSlope( n.ba, uRcB.y * ( 1.0 - gap ) );`,
  // a: tone, bump, -, -
  tape: /* glsl */`
	#ifdef RC_UV
		rcP = RC_SWAP ? vUv.yx : vUv; rcDx = dFdx( rcP ); rcDy = dFdy( rcP );
	#else
		rcFace( RC_SWAP );
	#endif
	rcP = rcP.yx; rcDx = rcDx.yx; rcDy = rcDy.yx;        // creases run across the tape
	vec4 n = rcTex( rcP, vec2( 0.1, 0.8 ) );
	diffuseColor.rgb *= 1.0 + ( ( n.g - 0.5 ) * 0.8 + ( n.r - 0.5 ) * 0.6 ) * uRcA.x;
	rcRough = ( 0.5 - n.g ) * 0.3;
	rcSlope( n.ba, uRcA.y );`,
  // a: tone, bump, gloss change, -
  toy: /* glsl */`
	rcFace( RC_SWAP );
	vec4 n = rcTex( rcP, vec2( 0.17, 0.5 ) );
	diffuseColor.rgb *= 1.0 + ( n.r - 0.55 ) * uRcA.x;
	rcRough = ( n.r - 0.55 ) * uRcA.z;
	rcSlope( n.ba, uRcA.y );`,
};

// Soft light on thin paper: light reaches a little past the terminator, and some of the key light shines through from behind.
const SOFT_PARS = /* glsl */`
#include <lights_physical_pars_fragment>
uniform vec2 uRcSoft;
void RE_Direct_Rc( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	float nl = dot( geometryNormal, directLight.direction ), w = uRcSoft.x;
	reflectedLight.directDiffuse += ( saturate( ( nl + w ) / ( 1.0 + w ) ) - saturate( nl ) ) * directLight.color * BRDF_Lambert( material.diffuseContribution );
}
#undef RE_Direct
#define RE_Direct RE_Direct_Rc`;
const SOFT_END = /* glsl */`
#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
	reflectedLight.directDiffuse += saturate( 0.25 - dot( normal, directionalLights[ 0 ].direction ) ) * uRcSoft.y * directionalLights[ 0 ].color * BRDF_Lambert( material.diffuseContribution );
#endif`;

export class RcMaterial extends THREE.MeshStandardMaterial {
  constructor(kind = 'paper', a = [0, 0, 0, 0], { b = [0, 0, 0, 0], soft = null, flags = {}, wood = false } = {}, params = {}) {
    super();
    this.isRcMaterial = true;
    this.rc = { kind, flags, wood, a: new THREE.Vector4(...a), b: new THREE.Vector4(...b), soft: soft && new THREE.Vector2(...soft) };
    // Coverage antialiasing only while the material is a true cut-out: a faded (transparent) car must not lose alpha twice.
    let cover = false;
    Object.defineProperty(this, 'alphaToCoverage', { enumerable: true, get: () => cover && !this.transparent && this.alphaTest > 0, set: (v) => { cover = !!v; } });
    if (flags.uv) this.defines.USE_UV = '';
    for (const k of EXTRA) delete params[k];
    this.setValues(params);
  }
  copy(o) {
    super.copy(o);
    if (o.rc) this.rc = { ...o.rc, a: o.rc.a.clone(), b: o.rc.b.clone(), soft: o.rc.soft && o.rc.soft.clone() };
    return this;
  }
  customProgramCacheKey() { const r = this.rc; return r ? `rc:${r.kind}:${JSON.stringify(r.flags)}:${r.soft ? 1 : 0}` : 'rc'; }
  onBeforeCompile(shader) {
    const { kind, flags, wood, a, b, soft } = this.rc, U = shader.uniforms;
    U.uRcTex = { value: wood ? woodNoise() : paperNoise() }; U.uRcA = { value: a }; U.uRcB = { value: b };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', VERT_PARS).replace('#include <begin_vertex>', VERT);
    const defs = [`#define RC_SWAP ${flags.swap ? 'true' : 'false'}`];
    if (flags.uv) defs.push('#define RC_UV');
    if (flags.flutes) defs.push('#define RC_FLUTES');
    defs.push(`#define RC_AXIS ${{ x: 'vRcP.xyz', y: 'vRcP.yxz', z: 'vRcP.zxy' }[flags.axis || 'z']}`);
    let f = shader.fragmentShader.replace('#include <common>', defs.join('\n') + '\n' + FRAG_PARS);
    // Transparent pixels of a drawing often store black: show paper there instead, so outlines get no dark fringe.
    if (kind === 'paper') f = f.replace('#include <map_fragment>', /* glsl */`
#ifdef USE_MAP
	vec4 rcMap = texture2D( map, vMapUv );
	diffuseColor *= vec4( mix( uRcB.rgb, rcMap.rgb, rcMap.a ), ${flags.onPaper ? '1.0' : 'rcMap.a'} );
#endif`);
    f = f.replace('#include <color_fragment>', `#include <color_fragment>\n{\n${KIND[kind]}\n}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp( roughnessFactor + rcRough, 0.05, 1.0 );')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = rcPerturb( normal, faceDirection );');
    if (soft) { U.uRcSoft = { value: soft }; f = f.replace('#include <lights_physical_pars_fragment>', SOFT_PARS).replace('#include <lights_fragment_end>', SOFT_END); }
    shader.fragmentShader = f;
  }
}

// Options that only some kinds use, so that a shared call site may pass them to any kind without a warning.
const EXTRA = ['along', 'uv', 'corrugated', 'axis', 'thickness', 'layers', 'boards', 'length', 'gap', 'gloss', 'flute', 'onPaper', 'grain'];
const rgb = (c) => { const k = new THREE.Color(c); return [k.r, k.g, k.b, 1]; };
const swapFor = (along) => along === 'z' || along === 'y';

export const mats = {
  // Drawing or plain sheet. With a map: transparent parts are cut out (crisp, antialiased); onPaper:true shows paper there instead.
  paper({ map = null, color, side = THREE.FrontSide, onPaper = false, grain = 1, ...o } = {}) {
    const cut = map && !onPaper ? { alphaTest: 0.4, alphaToCoverage: true } : {};
    return new RcMaterial('paper', [(map ? 0.09 : 0.16) * grain, 0.22 * grain, 0, 0], { b: rgb(PAPER), soft: [0.3, 0.22], flags: { onPaper } },
      { map, color: color ?? (map ? '#ffffff' : PAPER), side, roughness: 0.95, ...cut, ...o });
  },
  // Side of a thick cut-out. axis = object axis through the card ('z' for ExtrudeGeometry), thickness in that object's scaled units.
  paperEdge({ color = '#f3ead8', axis = 'z', thickness = 0.16, layers = 4, corrugated = false, ...o } = {}) {
    return new RcMaterial('edge', [1 / thickness, corrugated ? 1 : layers, corrugated ? 0 : 0.2, 0], { b: [corrugated ? 0.6 / thickness : 0, 0, 0, 0], soft: [0.3, 0.12], flags: { axis, flutes: corrugated } },
      { color, roughness: 1, ...o });
  },
  // Brown box card, faint ridges every `flute` units; along = direction in which the ridges repeat.
  cardboard({ color = '#c99a63', flute = 0.16, along = 'x', side = THREE.FrontSide, ...o } = {}) {
    return new RcMaterial('cardboard', [0.2, 0.16, 1 / flute, 0.07], { soft: [0.2, 0.08], flags: { swap: swapFor(along) } }, { color, side, roughness: 0.95, ...o });
  },
  // Varnished wood. boards = board width (0 = one solid piece), length = board length, along = grain direction ('x', or 'z' / 'y').
  wood({ color = '#c98f55', boards = 0, length = 11, gap = 0.05, along = 'x', gloss = 0.5, ...o } = {}) {
    return new RcMaterial('wood', [boards, length, gap, 0.18], { b: [0.34, 0.12, 0.22, 0.6], flags: { swap: swapFor(along) }, wood: true }, { color, roughness: 0.75 - gloss * 0.5, ...o });
  },
  // Masking tape. Runs along x by default; along:'z', or uv:true when geometry uv.x is the distance along the tape in units.
  tape({ color = '#ead9a8', along = 'x', uv = false, ...o } = {}) {
    return new RcMaterial('tape', [0.3, 0.3, 0, 0], { soft: [0.15, 0], flags: { swap: swapFor(along), uv } }, { color, roughness: 0.78, ...o });
  },
  // Painted wooden toy: satin paint, brush marks.
  toy({ color = '#e8452c', along = 'x', ...o } = {}) {
    return new RcMaterial('toy', [0.1, 0.13, 0.25, 0], { flags: { swap: swapFor(along) }, wood: true }, { color, roughness: 0.42, ...o });
  },
  // Soft dark patch under a car: put it on a flat 1 x 1 plane (uv 0..1) lying just above the ground, scaled to about car size x 1.35.
  contact({ opacity = 0.5, color = '#2a1a10' } = {}) {
    return new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity } }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: 'varying vec2 vP; void main() { vP = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: /* glsl */`uniform vec3 uColor; uniform float uOpacity; varying vec2 vP;
void main() { vec2 q = max( abs( vP ) - vec2( 0.45, 0.3 ), 0.0 ) / vec2( 0.55, 0.7 ); float k = clamp( 1.0 - length( q ), 0.0, 1.0 );
	gl_FragColor = vec4( uColor, k * k * ( 3.0 - 2.0 * k ) * uOpacity );
	#include <colorspace_fragment>
}`,
    });
  },
  // Marker-pen outline: draw the same geometry again with this (smooth normals look best). width in units.
  outline({ color = '#2b2622', width = 0.04 } = {}) {
    const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
    m.onBeforeCompile = (s) => { s.uniforms.uWidth = { value: width }; s.vertexShader = 'uniform float uWidth;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += normalize( normal ) * uWidth;'); };
    m.customProgramCacheKey = () => 'rc:outline';
    return m;
  },
};
