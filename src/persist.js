// Save / restore of the simulator configuration (localStorage + JSON file export/import).
// Simulated alarm scenarios (faults) are deliberately NOT persisted.
const KEY = 'ti2100b.sim.config.v1';
const VERSION = 1;

const pick = (o, keys) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));
const num = (v, lo, hi, d) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const bool = (v, d) => (typeof v === 'boolean' ? v : d);

export function snapshot(sim, rig, selected) {
  return {
    version: VERSION, app: 'TI-2100B simulator', savedAt: new Date().toISOString(),
    sim: {
      ...pick(sim, ['speed', 'sound', 'acPlug', 'dc', 'battery', 'deviceOn', 'mode', 'setAir', 'setSkin', 'allowHigh', 'setHum', 'humConnected']),
      o2: pick(sim.o2, ['supply', 'active', 'A', 'B', 'set']),
      opt: { ...sim.opt },
      vis: pick(sim.vis, ['hoodOpen', 'doorOpen', 'portOpen', 'trayOut', 'lamp', 'brake', 'gear']),
      layers: pick(sim.layers, ['hotspots', 'airflow', 'xray', 'explode', 'guides']),
      screen: pick(sim.screen, ['lang', 'page', 'locked']),
    },
    cam: { theta: rig.g.theta, phi: rig.g.phi, radius: rig.g.radius, target: rig.g.target.toArray() },
    selected: selected || null,
  };
}

// Validates every value so a damaged / foreign file can't break the simulator.
export function apply(d, sim, rig, helpers) {
  if (!d || typeof d !== 'object' || d.version !== VERSION || !d.sim) return false;
  const s = d.sim;
  sim.speed = [1, 10, 60].includes(s.speed) ? s.speed : sim.speed;
  sim.sound = bool(s.sound, sim.sound);
  sim.acPlug = bool(s.acPlug, sim.acPlug);
  sim.dc = [0, 12, 24].includes(s.dc) ? s.dc : 0;
  sim.battery = num(s.battery, 0, 100, sim.battery);
  sim.deviceOn = bool(s.deviceOn, true);
  sim.mode = s.mode === 'air' ? 'air' : 'baby';
  sim.allowHigh = bool(s.allowHigh, false);
  const maxT = sim.allowHigh ? 38 : 37;
  sim.setAir = num(s.setAir, 20, maxT, sim.setAir);
  sim.setSkin = num(s.setSkin, 20, maxT, sim.setSkin);
  sim.setHum = num(s.setHum, 20, 99, sim.setHum);
  sim.humConnected = bool(s.humConnected, true);
  if (s.o2) {
    sim.o2.supply = bool(s.o2.supply, false); sim.o2.active = s.o2.active === 'B' ? 'B' : 'A';
    sim.o2.A = num(s.o2.A, 0, 100, sim.o2.A); sim.o2.B = num(s.o2.B, 0, 100, sim.o2.B); sim.o2.set = num(s.o2.set, 21, 100, sim.o2.set);
  }
  if (s.opt) Object.keys(sim.opt).forEach((k) => (sim.opt[k] = bool(s.opt[k], false)));
  if (s.vis) {
    const v = s.vis;
    sim.vis.hoodOpen = bool(v.hoodOpen, false); sim.vis.doorOpen = bool(v.doorOpen, false); sim.vis.trayOut = bool(v.trayOut, false); sim.vis.lamp = bool(v.lamp, true);
    sim.vis.gear = [0, 1, 2].includes(v.gear) ? v.gear : 1;
    if (Array.isArray(v.portOpen) && v.portOpen.length === 3) sim.vis.portOpen = v.portOpen.map((x) => x === true);
    if (Array.isArray(v.brake) && v.brake.length === 4) sim.vis.brake = v.brake.map((x) => x === true);
  }
  if (s.layers) {
    ['hotspots', 'airflow', 'xray', 'guides'].forEach((k) => (sim.layers[k] = bool(s.layers[k], sim.layers[k])));
    sim.layers.explode = num(s.layers.explode, 0, 1, 0); sim.layers.explodeOpen = sim.layers.explode > 0;
  }
  if (s.screen) { sim.screen.lang = ['en', 'zh', 'es'].includes(s.screen.lang) ? s.screen.lang : 'en'; sim.screen.locked = bool(s.screen.locked, false); sim.screen.page = ['main', 'menu', 'trend', 'o2', 'alarms'].includes(s.screen.page) ? s.screen.page : 'main'; }
  Object.keys(sim.faults).forEach((k) => (sim.faults[k] = false));
  sim.overCut = false; sim.alarms = [];
  if (d.cam && Array.isArray(d.cam.target) && d.cam.target.length === 3) {
    const c = d.cam; const t = c.target.map((x) => num(x, -5, 5, 0));
    rig.setView({ theta: num(c.theta, -1e3, 1e3, 0.6), phi: num(c.phi, 0.015, 3.12, 1.25), radius: num(c.radius, 0.12, 6, 3.5), target: rig.g.target.clone().set(...t) }, true);
  }
  helpers?.select?.(typeof d.selected === 'string' ? d.selected : null);
  return true;
}

export function load() { try { const t = localStorage.getItem(KEY); return t ? JSON.parse(t) : null; } catch { return null; } }
export function store(data) { try { localStorage.setItem(KEY, JSON.stringify(data)); return true; } catch { return false; } }
export function clear() { try { localStorage.removeItem(KEY); } catch { /* ignore */ } }
export function download(data) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.download = 'ti2100b-simulator-config.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
