// Plain stand-ins with the art/ and shaders/ interfaces. Used only when those modules are missing or throw.
import * as THREE from 'three';
const lam = (color, o = {}) => new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, ...o });
export function createWorld({ track }) {
  const group = new THREE.Group(), pos = [], ind = [], H = track.half;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(140, 90), lam('#d9a066')); floor.rotation.x = -Math.PI / 2; floor.position.y = -0.03; floor.receiveShadow = true; group.add(floor);
  for (let i = 0; i <= track.N; i++) { const j = i % track.N; for (const l of [-H, H]) pos.push(track.x[j] - track.tz[j] * l, track.h[j] + 0.02, track.z[j] + track.tx[j] * l); if (i < track.N) ind.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ind); g.computeVertexNormals();
  const road = new THREE.Mesh(g, lam('#5d7384')); road.receiveShadow = true; group.add(road);
  const sun = new THREE.DirectionalLight('#ffe9c4', 2.4); sun.position.set(-17, 34, 15);
  const lights = new THREE.Group(); lights.add(sun, new THREE.HemisphereLight('#fff', '#b98a5c', 1.6));
  return { group, lights, update() {}, dispose() {} };
}
export async function createCar(spec, { color }) {
  const group = new THREE.Group(), b = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.9, 0.9), lam(color)); b.position.y = 0.7; group.add(b);
  return { group, update(c) { group.position.set(c.x, c.y, c.z); group.rotation.y = -c.heading; }, dispose() { b.geometry.dispose(); b.material.dispose(); } };
}
export const createFx = () => ({ emit() {}, update() {}, dispose() {} });
export const createPost = (renderer, scene, camera) => ({ render: () => renderer.render(scene, camera), setSize() {}, quality() {} });
