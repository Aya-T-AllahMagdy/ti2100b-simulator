import * as THREE from 'three';

// Orbit-style camera with smoothed goal state, keyboard, mouse and on-screen button control.
export class CameraRig {
  constructor(camera, dom) {
    this.camera = camera; this.dom = dom;
    this.s = { theta: 0.62, phi: 1.25, radius: 3.5, target: new THREE.Vector3(0, 0.65, 0) };
    this.g = { theta: 0.62, phi: 1.25, radius: 3.5, target: new THREE.Vector3(0, 0.65, 0) };
    this.keys = new Set(); this.drag = null; this.spin = false; this.moved = 0;
    this.onUserInput = () => {};
    this._bind();
  }

  _bind() {
    const d = this.dom;
    d.addEventListener('pointerdown', (e) => {
      if (e.button > 2) return;
      d.setPointerCapture(e.pointerId);
      this.drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey }; this.moved = 0;
    });
    d.addEventListener('pointermove', (e) => {
      if (!this.drag) return;
      const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
      this.drag.x = e.clientX; this.drag.y = e.clientY; this.moved += Math.abs(dx) + Math.abs(dy);
      if (this.drag.pan) this.pan(-dx * 0.0016 * this.g.radius, dy * 0.0016 * this.g.radius, 0);
      else { this.g.theta -= dx * 0.006; this.g.phi = clampPhi(this.g.phi - dy * 0.006); }
      this.onUserInput();
    });
    const up = () => { this.drag = null; };
    d.addEventListener('pointerup', up); d.addEventListener('pointercancel', up);
    d.addEventListener('contextmenu', (e) => e.preventDefault());
    d.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(Math.exp(e.deltaY * 0.0012)); this.onUserInput(); }, { passive: false });
    window.addEventListener('keydown', (e) => {
      this.shift = e.shiftKey;
      if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
      const k = this._key(e); if (!k) return;
      if (k.startsWith('Arrow') || ' '.includes(e.key)) e.preventDefault();
      this.keys.add(k); this.onUserInput();
    });
    window.addEventListener('keyup', (e) => { this.shift = e.shiftKey; const k = this._key(e); if (k) this.keys.delete(k); });
    window.addEventListener('blur', () => this.keys.clear());
  }
  _key(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return null;
    if (e.key.startsWith('Arrow')) return e.key;
    const k = e.key.toLowerCase(); return ('wasdqe+=-'.includes(k) && k.length === 1) ? k : null;
  }

  press(action) { this.keys.add(action); this.onUserInput(); }
  release(action) { this.keys.delete(action); }

  zoom(f) { this.g.radius = Math.min(6, Math.max(0.12, this.g.radius * f)); }
  pan(dx, dy, dz) {
    const c = this.camera; const right = new THREE.Vector3().setFromMatrixColumn(c.matrixWorld, 0);
    const fwd = new THREE.Vector3(); c.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
    this.g.target.addScaledVector(right, dx).add(new THREE.Vector3(0, dy, 0)).addScaledVector(fwd, dz);
    this.g.target.y = Math.min(2.2, Math.max(-0.2, this.g.target.y));
  }

  setView(v, instant = false) {
    this.spin = false;
    this.g.theta = v.theta; this.g.phi = clampPhi(v.phi); this.g.radius = v.radius; this.g.target.copy(v.target);
    // choose the nearest equivalent angle to avoid long spins
    const dt = ((this.g.theta - this.s.theta + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    this.g.theta = this.s.theta + dt;
    if (instant) { Object.assign(this.s, { theta: this.g.theta, phi: this.g.phi, radius: this.g.radius }); this.s.target.copy(this.g.target); }
  }

  update(dt) {
    const k = this.keys, rot = 1.6 * dt, mv = 0.9 * dt * Math.max(0.35, this.g.radius * 0.5);
    if (k.has('ArrowLeft')) this.g.theta += rot;
    if (k.has('ArrowRight')) this.g.theta -= rot;
    if (k.has('ArrowUp')) (this.shift ? this.zoom(Math.exp(-1.4 * dt)) : this.pan(0, mv, 0));
    if (k.has('ArrowDown')) (this.shift ? this.zoom(Math.exp(1.4 * dt)) : this.pan(0, -mv, 0));
    if (k.has('+') || k.has('=')) this.zoom(Math.exp(-1.4 * dt));
    if (k.has('-')) this.zoom(Math.exp(1.4 * dt));
    if (k.has('w')) this.zoom(Math.exp(-1.4 * dt));
    if (k.has('s')) this.zoom(Math.exp(1.4 * dt));
    if (k.has('a')) this.pan(-mv, 0, 0);
    if (k.has('d')) this.pan(mv, 0, 0);
    if (k.has('q')) this.g.phi = clampPhi(this.g.phi - rot);
    if (k.has('e')) this.g.phi = clampPhi(this.g.phi + rot);
    if (this.spin && !this.drag) this.g.theta += dt * 0.35;
    const a = 1 - Math.exp(-dt * 7);
    const s = this.s, g = this.g;
    s.theta += (g.theta - s.theta) * a; s.phi += (g.phi - s.phi) * a; s.radius += (g.radius - s.radius) * a; s.target.lerp(g.target, a);
    const sp = Math.sin(s.phi);
    this.camera.position.set(s.target.x + s.radius * sp * Math.sin(s.theta), s.target.y + s.radius * Math.cos(s.phi), s.target.z + s.radius * sp * Math.cos(s.theta));
    this.camera.lookAt(s.target);
    this.camera.near = Math.max(0.02, s.radius * 0.05); this.camera.updateProjectionMatrix();
  }
}
const clampPhi = (p) => Math.min(Math.PI - 0.015, Math.max(0.015, p));
