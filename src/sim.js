// Functional simulation of the TI-2100B demo behaviour.
// All values are DEMONSTRATION values - not manufacturer specifications.

export const GEARS = [0.58, 0.68, 0.78]; // scissor extension H (m) for the three height gears
export const BASE_FRAME_Y = 0.2;
export const platformY = (gear) => BASE_FRAME_Y + GEARS[gear];

export const sim = {
  speed: 10,
  paused: false,
  simClock: 0,
  // power
  acPlug: true,
  dc: 0, // 0 | 12 | 24
  battery: 86,
  acLost: false,
  deviceOn: true,
  // temperature
  mode: 'baby', // 'baby' (skin) | 'air'
  setAir: 34.0,
  setSkin: 36.5,
  allowHigh: false,
  air: 30.0,
  skin: 32.5,
  airRef: 34.0,
  heater: 0,
  integ: 0.3,
  overCut: false,
  grace: 900,
  devTimer: 0,
  // humidity
  hum: 55,
  setHum: 60,
  humConnected: true,
  humActive: false,
  // oxygen
  o2: { supply: false, active: 'A', A: 92, B: 100, set: 30, meas: 21, calib: null, calibT: 0 },
  // optional modules
  opt: { masimo: false, servo: false, sphb: false, pvi: false, spmet: false },
  mon: { spo2: 97, pr: 142, pi: 2.8, sphb: 14.2, pvi: 22, spmet: 0.6 },
  limits: { spo2: [90, 100], pr: [75, 160], pi: [5, 10] },
  // faults / demo scenarios
  faults: {
    fan: false, sensor: false, deviation: false, overtemp: false, system: false,
    o2low: false, o2high: false, cyl: false, spo2low: false, prhigh: false, spo2cable: false,
  },
  // 3D-visible state
  vis: {
    hoodOpen: false, doorOpen: false, portOpen: [false, false, false], trayOut: false,
    lamp: true, brake: [false, false, false, false], gear: 1,
  },
  layers: { hotspots: true, airflow: true, xray: false, explode: 0, guides: true },
  screen: { page: 'main', locked: false, lang: 'en' },
  silencedUntil: 0,
  sound: true,
  alarms: [],
  history: [],
  _histT: 0,
};

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const source = () => {
  if (sim.acPlug) return 'ac';
  if (sim.dc === 12) return 'dc12';
  if (sim.dc === 24) return 'dc24';
  return 'battery';
};
export const SOURCE_LABEL = { ac: 'AC mains', dc12: 'DC 12 V', dc24: 'DC 24 V', battery: 'Internal battery' };
export const maxSetAir = () => (sim.allowHigh ? 38 : 37);

export function setSetpoint(kind, v) {
  if (kind === 'air') sim.setAir = clamp(Math.round(v * 10) / 10, 25, maxSetAir());
  if (kind === 'skin') sim.setSkin = clamp(Math.round(v * 10) / 10, 35, maxSetAir());
  if (kind === 'hum') sim.setHum = clamp(Math.round(v), 30, 90);
  if (kind === 'o2') sim.o2.set = clamp(Math.round(v), 21, 100);
  if (kind === 'air' || kind === 'skin') sim.grace = 900;
}
export function setAllowHigh(on) {
  sim.allowHigh = on;
  sim.setAir = Math.min(sim.setAir, maxSetAir());
  sim.setSkin = Math.min(sim.setSkin, maxSetAir());
}
export function setMode(m) { sim.mode = m; sim.grace = 900; }
export function setAC(on) {
  if (sim.acPlug && !on) sim.acLost = true;
  if (on) sim.acLost = false;
  sim.acPlug = on;
}
export function setDC(v) { sim.dc = v; }

export function resetSim() {
  Object.assign(sim, {
    simClock: 0, battery: 86, acPlug: true, dc: 0, acLost: false, deviceOn: true, mode: 'baby', setAir: 34, setSkin: 36.5,
    allowHigh: false, air: 30, skin: 32.5, airRef: 34, heater: 0, integ: 0.3, overCut: false, grace: 900, devTimer: 0,
    hum: 55, setHum: 60, humConnected: true, silencedUntil: 0, history: [], _histT: 0,
  });
  sim.o2 = { supply: false, active: 'A', A: 92, B: 100, set: 30, meas: 21, calib: null, calibT: 0 };
  Object.keys(sim.faults).forEach((k) => (sim.faults[k] = false));
  sim.vis.doorOpen = false;
  sim.mon = { spo2: 97, pr: 142, pi: 2.8, sphb: 14.2, pvi: 22, spmet: 0.6 };
  sim.screen.page = 'main';
}

const FAULT_SIDE_EFFECTS = {
  deviation: (on) => { sim.vis.doorOpen = on; sim.vis.hoodOpen = false; },
};
export function toggleFault(k) {
  sim.faults[k] = !sim.faults[k];
  if (FAULT_SIDE_EFFECTS[k]) FAULT_SIDE_EFFECTS[k](sim.faults[k]);
  if (k === 'overtemp' && !sim.faults[k]) sim.overCut = false;
  if (k === 'cyl') { if (sim.faults.cyl) { sim.o2.A = 12; sim.o2.B = 12; } else { sim.o2.A = 92; sim.o2.B = 100; } }
  if (k === 'deviation' && sim.faults.deviation) sim.grace = 0;
  return sim.faults[k];
}

export function step(dtReal) {
  if (sim.paused) return;
  let remaining = dtReal * sim.speed;
  while (remaining > 0) {
    const dt = Math.min(remaining, 1);
    remaining -= dt;
    tick(dt);
  }
  sim.alarms = computeAlarms();
}

function tick(dt) {
  sim.simClock += dt;
  const src = source();
  // --- power ---
  const heatLoad = 0.5 + 0.5 * sim.heater;
  if (src === 'ac') sim.battery = clamp(sim.battery + 0.01 * dt, 0, 100);
  else if (src === 'battery') sim.battery = clamp(sim.battery - (100 / (6 * 3600)) * heatLoad * dt, 0, 100);
  if (src === 'battery' && sim.battery <= 0) sim.deviceOn = false;
  else sim.deviceOn = true;

  const amb = 24;
  if (!sim.deviceOn) {
    sim.heater = 0;
    sim.air += (amb - sim.air) * dt * 0.003;
    sim.skin += (sim.air * 0.42 + 22 - sim.skin) * dt / 150;
    return;
  }

  // --- temperature ---
  const f = sim.faults;
  const open = sim.vis.doorOpen || sim.vis.hoodOpen;
  const loss = 0.003 * (f.deviation ? 8 : 1) * (open ? 5 : 1);
  if (sim.mode === 'baby' && !f.sensor) {
    sim.airRef = clamp(sim.airRef + (sim.setSkin - sim.skin) * 0.01 * dt, 25, 38);
  } else if (sim.mode === 'air') sim.airRef = sim.setAir;
  const ref = sim.mode === 'air' ? sim.setAir : sim.airRef;
  const err = ref - sim.air;
  let h = clamp(0.35 * err + sim.integ, 0, 1);
  sim.integ = clamp(sim.integ + err * 0.004 * dt, 0, 0.6);
  if (f.overtemp) h = 1; // simulated control-loop failure
  if (f.fan) h = 0;
  const cut = Math.max(38, sim.setAir + 1);
  if (sim.air >= cut) sim.overCut = true;
  else if (sim.overCut && sim.air < cut - 2 && !f.overtemp) sim.overCut = false;
  if (sim.overCut) h = 0;
  sim.heater = h;
  sim.air += (h * 0.05 - loss * (sim.air - amb)) * dt;
  sim.skin += (sim.air * 0.42 + 22 - sim.skin) * dt / 150;

  // deviation timer
  sim.grace = Math.max(0, sim.grace - dt);
  const dev = sim.mode === 'baby' && !f.sensor ? Math.abs(sim.skin - sim.setSkin) > 1 : Math.abs(sim.air - sim.setAir) > 1.5;
  sim.devTimer = sim.grace === 0 && dev ? sim.devTimer + dt : 0;

  // --- humidity ---
  sim.humActive = sim.humConnected && sim.hum < sim.setHum - 0.3;
  if (sim.humActive) sim.hum += 0.04 * dt;
  else if (sim.hum > 45) sim.hum -= (sim.hum > sim.setHum ? 0.01 : 0.002) * dt;
  sim.hum = clamp(sim.hum, 20, 99);

  // --- oxygen ---
  const o = sim.o2;
  const cylOk = o[o.active] > 0 || o[o.active === 'A' ? 'B' : 'A'] > 0;
  if (o[o.active] <= 0 && o[o.active === 'A' ? 'B' : 'A'] > 0) o.active = o.active === 'A' ? 'B' : 'A';
  const flowing = o.supply && cylOk && !f.o2low;
  if (flowing) o[o.active] = Math.max(0, o[o.active] - (sim.opt.servo ? 0.01 * Math.max(1, o.meas - 18) / 4 : 0.005) * dt);
  const target = f.o2high ? 60 : flowing && sim.opt.servo ? o.set : 21;
  o.meas += (target - o.meas) * dt / 40;
  if (o.calib) { o.calibT += dt; if (o.calibT > 6) { o.calib = null; o.calibT = 0; } }

  // --- optional monitoring ---
  const m = sim.mon;
  m.spo2 = f.spo2low ? 84 : 97;
  m.pr = f.prhigh ? 190 : 142;
  m.pi = 2.8; m.sphb = 14.2; m.pvi = 22; m.spmet = 0.6;

  // --- trend history ---
  sim._histT += dt;
  if (sim._histT >= 5) {
    sim._histT = 0;
    sim.history.push({ t: sim.simClock, air: sim.air, skin: sim.skin, set: sim.mode === 'air' ? sim.setAir : sim.setSkin, hum: sim.hum, setHum: sim.setHum });
    if (sim.history.length > 240) sim.history.shift();
  }
}

export function computeAlarms() {
  const a = [];
  const f = sim.faults;
  const src = source();
  if (!sim.deviceOn) return [{ id: 'off', label: 'Battery depleted - device off', pri: 'high' }];
  if (sim.acLost && src !== 'ac') a.push({ id: 'acfail', label: `AC power failure - running on ${SOURCE_LABEL[src]}`, pri: 'med' });
  if (src === 'battery' && sim.battery < 5) a.push({ id: 'batcrit', label: 'Battery critically low', pri: 'high' });
  else if (src === 'battery' && sim.battery < 20) a.push({ id: 'batlow', label: 'Battery low', pri: 'med' });
  if (f.fan) a.push({ id: 'fan', label: 'Fan failure - heating inhibited', pri: 'high' });
  if (f.sensor) a.push({ id: 'sensor', label: 'Skin sensor failure / disconnected', pri: 'high' });
  if (sim.devTimer > 20) a.push({ id: 'dev', label: 'Temperature deviation', pri: 'med' });
  if (sim.overCut || sim.air >= Math.max(38, sim.setAir + 1)) a.push({ id: 'ot', label: 'Over-temperature - independent cut-off active', pri: 'high' });
  if (f.system) a.push({ id: 'sys', label: 'System alarm (demo code S-01)', pri: 'high' });
  if (sim.opt.servo) {
    const o = sim.o2;
    if (f.cyl || (o.A < 20 && o.B < 20)) a.push({ id: 'cyl', label: 'Oxygen cylinder low', pri: 'med' });
    if (o.supply && Math.abs(o.meas - o.set) > 3 && sim.simClock > 60 && (f.o2low || f.o2high))
      a.push({ id: 'o2dev', label: o.meas < o.set ? 'O2 concentration low' : 'O2 concentration high', pri: 'high' });
  }
  if (sim.opt.masimo) {
    if (f.spo2cable) a.push({ id: 'cable', label: 'No SpO2 cable connected', pri: 'med' });
    else {
      if (sim.mon.spo2 < sim.limits.spo2[0]) a.push({ id: 'spo2', label: 'SpO2 low', pri: 'high' });
      if (sim.mon.pr > sim.limits.pr[1] || sim.mon.pr < sim.limits.pr[0]) a.push({ id: 'pr', label: 'Pulse rate out of limits', pri: 'high' });
    }
  }
  return a;
}

export const isSilenced = () => Date.now() < sim.silencedUntil;
export const silence = () => { sim.silencedUntil = Date.now() + 120000; };

export function remainingBatteryText() {
  const src = source();
  const heatLoad = 0.5 + 0.5 * sim.heater;
  const hours = (sim.battery / 100) * 6 / heatLoad;
  const h = Math.floor(hours); const m = Math.round((hours - h) * 60);
  return src === 'battery' ? `${h} h ${String(m).padStart(2, '0')} min (simulated)` : 'on external power';
}
