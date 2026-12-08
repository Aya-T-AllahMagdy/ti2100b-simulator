import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildModel } from './model.js';
import { CameraRig } from './camera.js';
import { sim, step, resetSim, setMode, setAC, platformY, isSilenced } from './sim.js';
import { drawScreen, touch } from './screen.js';
import { COMPONENTS, VIEWS, HOTSPOTS, CHAPTERS } from './data.js';
import { initUI } from './ui.js';
import * as store from './persist.js';

const vp = document.getElementById('viewport');
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.75;
scene.add(new THREE.HemisphereLight(0xffffff, 0xcdd7e2, 0.55));
const sun = new THREE.DirectionalLight(0xffffff, 2.0);
sun.position.set(2.5, 4.5, 3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2.5, bottom: -1.5, near: 0.5, far: 12 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
scene.add(sun);
const fill = new THREE.DirectionalLight(0xdfeaff, 0.6); fill.position.set(-3, 2, -2); scene.add(fill);

const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 40);
const model = buildModel(); scene.add(model.root);
const rig = new CameraRig(camera, canvas);

// ---------------- views / focus ----------------
const gearOffset = () => platformY(sim.vis.gear) - platformY(1);
function viewState(key) {
  const v = VIEWS[key]; const t = new THREE.Vector3(...v.target);
  if (v.rel === 't') t.y += platformY(sim.vis.gear); else t.y += gearOffset() * 0.5;
  return { theta: v.theta, phi: v.phi, radius: v.radius, target: t };
}
function setView(key) { rig.setView(viewState(key)); }

function boxOf(id) {
  const c = model.comps[id]; const b = new THREE.Box3();
  c.nodes.forEach((n) => { if (n.visible !== false) b.expandByObject(n); });
  return b;
}
function focusComp(id) {
  const c = COMPONENTS[id], d = c.view; const b = boxOf(id);
  const target = new THREE.Vector3();
  if (!b.isEmpty()) b.getCenter(target); else model.comps[id].anchor.getWorldPosition(target);
  const dir = new THREE.Vector3(...d.dir).normalize();
  rig.setView({ theta: Math.atan2(dir.x, dir.z), phi: Math.acos(dir.y), radius: d.dist, target });
}

// ---------------- highlight ----------------
let hlIds = [], hlMats = [], primaryBox = null, outline = null;
const outlineMat = new THREE.LineBasicMaterial({ color: 0x1e73ff, transparent: true, opacity: 0.9, depthTest: false });
function clearHighlight() {
  hlMats.forEach(({ m, e, ei, op, t }) => { m.emissive.copy(e); m.emissiveIntensity = ei; if (t) m.opacity = op; });
  hlMats = []; if (outline) { scene.remove(outline); outline.geometry.dispose(); outline = null; } primaryBox = null;
}
function setHighlight(ids, primary) {
  clearHighlight(); hlIds = ids;
  ids.forEach((id) => model.meshesOf(id).forEach((m) => {
    const mt = m.material; if (!mt.emissive || mt.emissiveIntensity > 0.01 || m.userData.bay) return;
    hlMats.push({ m: mt, e: mt.emissive.clone(), ei: mt.emissiveIntensity, op: mt.opacity, t: m.userData.glass });
    mt.emissive.setHex(0x2d7de0);
  }));
  const pid = primary || ids[0];
  if (pid && model.comps[pid]) {
    primaryBox = new THREE.Box3(); outline = new THREE.Box3Helper(primaryBox, 0x1e73ff); outline.material = outlineMat; outline.renderOrder = 10; scene.add(outline);
  }
}
function updateHighlight(time) {
  const p = 0.2 + 0.12 * Math.sin(time * 4);
  hlMats.forEach(({ m, t, op }) => { m.emissiveIntensity = t ? p * 0.5 : p; if (t) m.opacity = Math.min(0.5, op + 0.12); });
  if (primaryBox && hlIds.length) {
    primaryBox.makeEmpty();
    hlIds.forEach((id) => { if (model.comps[id]) primaryBox.union(boxOf(id)); });
    if (primaryBox.isEmpty()) outline.visible = false; else { outline.visible = true; primaryBox.expandByScalar(0.012); }
  }
}

// ---------------- picking ----------------
const ray = new THREE.Raycaster();
const compOf = (o) => { while (o) { if (o.userData?.comp) return o.userData.comp; o = o.parent; } return null; };
function pick(ev) {
  const r = canvas.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), camera);
  const hits = ray.intersectObject(model.root, true).filter((h) => h.object.isMesh && h.object.visible && compOf(h.object));
  if (!hits.length) return null;
  const solid = hits.find((h) => !h.object.userData.glass);
  const h = solid || hits[0];
  return { id: compOf(h.object), hit: h };
}

let ui;
let downPos = null;
canvas.addEventListener('pointerdown', (e) => { downPos = { x: e.clientX, y: e.clientY }; ui.unlockAudio(); });
canvas.addEventListener('pointerup', (e) => {
  if (!downPos || Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 5 || e.button !== 0) return;
  const p = pick(e); if (!p) return;
  if (p.hit.object.userData.screen && p.hit.uv) touch(p.hit.uv.x, p.hit.uv.y);
  ui.select(p.id, { focus: false });
});
canvas.addEventListener('dblclick', (e) => { const p = pick(e); if (p) ui.select(p.id, { focus: true }); });

// ---------------- hotspots ----------------
const hsLayer = document.getElementById('hotspots');
const hsEls = HOTSPOTS.map((id, i) => {
  const el = document.createElement('button'); el.className = 'hs'; el.innerHTML = `<span class="dot"></span><span class="line"></span><span class="num">${i + 1}</span>`;
  el.title = `${i + 1} · ${COMPONENTS[id].name}`; el.addEventListener('click', (e) => { e.stopPropagation(); ui.select(id, { focus: false }); });
  el.addEventListener('dblclick', (e) => { e.stopPropagation(); ui.select(id, { focus: true }); });
  hsLayer.appendChild(el); return { id, el, occl: false };
});
const occluders = [];
model.root.traverse((o) => { if (o.isMesh && !o.userData.glass && o.userData.comp) occluders.push(o); });
const tmpV = new THREE.Vector3(), camPos = new THREE.Vector3(), tmpD = new THREE.Vector3();
let hsFrame = 0;
function updateHotspots(selId) {
  hsLayer.style.display = sim.layers.hotspots ? '' : 'none'; if (!sim.layers.hotspots) return;
  const w = vp.clientWidth, h = vp.clientHeight; hsFrame++;
  camera.getWorldPosition(camPos);
  hsEls.forEach((hs) => {
    const a = model.comps[hs.id].anchor; a.getWorldPosition(tmpV);
    const dist = tmpV.distanceTo(camPos);
    if (hsFrame % 8 === 0) {
      tmpD.copy(tmpV).sub(camPos).normalize(); ray.set(camPos, tmpD); ray.far = dist - 0.04;
      hs.occl = ray.intersectObjects(occluders, false).length > 0; ray.far = Infinity;
    }
    const p = tmpV.clone().project(camera);
    const vis = p.z < 1 && Math.abs(p.x) < 1.05 && Math.abs(p.y) < 1.05 && (rig.s.radius > 0.9 || hs.id === selId);
    hs.el.style.display = vis ? '' : 'none'; if (!vis) return;
    const x = (p.x * 0.5 + 0.5) * w, y = (-p.y * 0.5 + 0.5) * h;
    let dx = x - w / 2, dy = y - h / 2 - 20; const n = Math.hypot(dx, dy) || 1; dx = (dx / n) * 34; dy = (dy / n) * 34;
    hs.el.style.transform = `translate(${x}px,${y}px)`;
    const num = hs.el.querySelector('.num'), line = hs.el.querySelector('.line');
    num.style.transform = `translate(${dx - 11}px,${dy - 11}px)`;
    const len = Math.hypot(dx, dy), ang = Math.atan2(dy, dx) * 180 / Math.PI;
    line.style.width = len + 'px'; line.style.transform = `rotate(${ang}deg)`;
    hs.el.classList.toggle('occluded', hs.occl); hs.el.classList.toggle('sel', hs.id === selId);
  });
}

// ---------------- audio ----------------
let actx = null, lastBeep = 0;
function unlockAudio() { if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch { /* ignore */ } } actx?.resume?.(); }
function beep(f, n) {
  if (!actx) return; for (let i = 0; i < n; i++) {
    const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = f; o.type = 'square'; o.connect(g); g.connect(actx.destination);
    const t = actx.currentTime + i * 0.18; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12); o.start(t); o.stop(t + 0.14);
  }
}
function alarmSound() {
  if (!sim.sound || isSilenced() || !sim.alarms.length || !actx) return; const now = performance.now();
  const hi = sim.alarms.some((a) => a.pri === 'high'); if (now - lastBeep > (hi ? 1500 : 3500)) { lastBeep = now; beep(hi ? 880 : 620, hi ? 3 : 1); }
}

// ---------------- mini close-up viewer ----------------
const mini = (() => {
  const c = document.getElementById('mini'); if (!c) return null;
  const r = new THREE.WebGLRenderer({ canvas: c, antialias: true, alpha: true });
  r.setPixelRatio(Math.min(window.devicePixelRatio, 2)); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping;
  const s = new THREE.Scene(); s.environment = scene.environment; s.add(new THREE.HemisphereLight(0xffffff, 0xaab8c8, 1.0));
  const l = new THREE.DirectionalLight(0xffffff, 1.6); l.position.set(2, 3, 3); s.add(l);
  const cam = new THREE.PerspectiveCamera(35, 1.5, 0.01, 20); const holder = new THREE.Group(); s.add(holder);
  return {
    show(id) {
      holder.clear(); const g = new THREE.Group();
      model.comps[id].nodes.forEach((n) => {
        if (!n.parent) return; n.updateWorldMatrix(true, false);
        const cl = n.clone(true); n.matrixWorld.decompose(cl.position, cl.quaternion, cl.scale); cl.visible = true; cl.traverse((o) => { if (o.isMesh) { o.castShadow = false; } }); g.add(cl);
      });
      const b = new THREE.Box3().setFromObject(g); const sz = b.getSize(new THREE.Vector3()); const ctr = b.getCenter(new THREE.Vector3());
      g.position.sub(ctr); this.size = Math.max(sz.x, sz.y, sz.z, 0.02); holder.add(g);
    },
    render(t) {
      if (!c.offsetParent) return; const w = c.clientWidth, h = c.clientHeight; if (c.width !== w * r.getPixelRatio()) { r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
      const d = (this.size || 0.3) * 2.1; holder.rotation.y = t * 0.6; cam.position.set(0, d * 0.35, d); cam.lookAt(0, 0, 0); r.render(s, cam);
    },
    clear() { holder.clear(); this.size = 0.3; },
  };
})();

function locate(id) {
  const b = boxOf(id); const c = b.isEmpty() ? new THREE.Vector3() : b.getCenter(new THREE.Vector3());
  const dir = new THREE.Vector3(...COMPONENTS[id].view.dir).normalize();
  rig.setView({ theta: Math.atan2(dir.x, dir.z), phi: Math.min(1.45, Math.acos(dir.y)), radius: sim.layers.explode > 0 ? 4.6 : 3.0, target: c.lerp(new THREE.Vector3(0, 0.7, 0), 0.35) });
}

// ---------------- API + UI ----------------
const api = {
  sim, model, rig, camera, scene, vp,
  setView, focusComp, setHighlight, clearHighlight, mini,
  setXray: (v) => model.setSelectedXray(v),
  vis: (o) => Object.assign(sim.vis, o),
  setMode, setAC, resetSim,
  canvas, unlockAudio, locate,
  persist: (action, after, data) => persistAction(action, after, data),
  setSpin: (v) => { rig.spin = v; },
  fullscreen: () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); },
};
const saveStat = (m) => { const e = document.getElementById('saveStat'); if (e) e.textContent = m; };
const snap = () => store.snapshot(sim, rig, ui.selected());
function persistAction(action, after, data) {
  if (action === 'save') { saveStat(store.store(snap()) ? 'Saved ' + new Date().toLocaleTimeString() : 'Browser storage unavailable – use Export'); }
  else if (action === 'export') { store.download(snap()); saveStat('Exported to file'); }
  else if (action === 'import') document.getElementById('importFile').click();
  else if (action === 'import-data') {
    let d = null; try { d = JSON.parse(data); } catch { /* invalid */ }
    if (store.apply(d, sim, rig, { select: (id) => (id && COMPONENTS[id] ? ui.select(id) : ui.escape()) })) { store.store(snap()); saveStat('Configuration imported'); } else saveStat('Import failed – not a valid TI-2100B simulator file');
    after?.();
  } else if (action === 'reset') { store.clear(); autosave = false; location.reload(); }
}
let autosave = true;
ui = initUI(api);
{ const d = store.load(); if (d && store.apply(d, sim, rig, { select: (id) => id && COMPONENTS[id] && ui.select(id) })) { ui.syncExplodeUI(); } }
let lastSaved = '';
const autoSave = () => { if (!autosave || ui.isTour()) return; const t = JSON.stringify({ ...snap(), savedAt: 0 }); if (t !== lastSaved) { lastSaved = t; store.store(snap()); } };
setInterval(autoSave, 1500);
window.addEventListener('beforeunload', autoSave);
document.addEventListener('visibilitychange', () => { if (document.hidden) autoSave(); });
window.__sim = { sim, api, rig, camera, model, ui };

// keyboard: ESC
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') { ui.escape(); } });

function resize() {
  const w = vp.clientWidth, h = vp.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  camera.fov = w / h < 0.9 ? 48 : 35; camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(vp); resize();
if (!store.load()) { setView('full'); rig.setView(viewState('full'), true); }

let last = performance.now(), screenT = 0, uiT = 0;
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now; const time = now / 1000;
  step(dt);
  rig.update(dt); model.update(dt, time); updateHighlight(time);
  screenT += dt; if (screenT > 0.1) { screenT = 0; drawScreen(model.screenCanvas, model.screenTex, time); }
  uiT += dt; if (uiT > 0.25) { uiT = 0; ui.tick(); }
  alarmSound();
  updateHotspots(ui.selected());
  renderer.render(scene, camera);
  mini?.render(time);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
