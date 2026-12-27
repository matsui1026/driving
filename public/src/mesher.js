// 多数の部品を頂点カラー付きの1メッシュへまとめる小道具
import * as THREE from 'three';
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _v = new THREE.Vector3(), _n = new THREE.Matrix3(), _c = new THREE.Color();
export const mat4 = (x, y, z, ry = 0, rx = 0, rz = 0, s = 1) => {
  _s.set(...(Array.isArray(s) ? s : [s, s, s]));
  return new THREE.Matrix4().compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), _s);
};
const cache = {};
const geo = (k, f) => (cache[k] ||= f().toNonIndexed());
export class Mesher {
  constructor() { this.P = []; this.N = []; this.C = []; this.base = null; }
  add(g, m, color, shade) {
    if (g.index) g = g.toNonIndexed();
    const M = this.base ? _m.multiplyMatrices(this.base, m) : m; _n.getNormalMatrix(M); _c.set(color);
    const p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      const k = shade ? shade(p.getX(i), p.getY(i), p.getZ(i)) : 1;
      _v.fromBufferAttribute(p, i).applyMatrix4(M); this.P.push(_v.x, _v.y, _v.z);
      _v.fromBufferAttribute(n, i).applyMatrix3(_n).normalize(); this.N.push(_v.x, _v.y, _v.z);
      this.C.push(_c.r * k, _c.g * k, _c.b * k);
    }
    return this;
  }
  box(w, h, d, x, y, z, color, ry = 0, rx = 0, rz = 0) { return this.add(geo('b', () => new THREE.BoxGeometry(1, 1, 1)), mat4(x, y, z, ry, rx, rz, [w, h, d]), color); }
  cyl(r, h, x, y, z, color, rx = 0, rz = 0, r2 = r, seg = 10, ry = 0) { return this.add(geo(`c${(r2 / r).toFixed(2)}_${seg}`, () => new THREE.CylinderGeometry(r2 / r, 1, 1, seg)), mat4(x, y, z, ry, rx, rz, [r, h, r]), color); }
  /** 任意の四角形 a,b,c,d（反時計回り） */
  quad(a, b, c, d, color) {
    _c.set(color); const u = new THREE.Vector3().subVectors(new THREE.Vector3(...b), new THREE.Vector3(...a)), w = new THREE.Vector3().subVectors(new THREE.Vector3(...d), new THREE.Vector3(...a)); u.cross(w).normalize();
    const M = this.base; for (const q of [a, b, c, a, c, d]) { _v.set(...q); if (M) _v.applyMatrix4(M); this.P.push(_v.x, _v.y, _v.z); _v.copy(u); if (M) _v.transformDirection(M); this.N.push(_v.x, _v.y, _v.z); this.C.push(_c.r, _c.g, _c.b); }
    return this;
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    g.computeBoundingSphere(); return g;
  }
  mesh(mat, shadow = true) { const m = new THREE.Mesh(this.geometry(), mat); m.castShadow = shadow; m.receiveShadow = true; return m; }
}
