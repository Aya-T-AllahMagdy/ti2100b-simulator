// LCD (8.8-inch, layout based on the official LCD image) renderer + touch hit-testing.
import { sim, source, setSetpoint, setMode, silence, isSilenced, maxSetAir } from './sim.js';

const W = 1280, H = 480;
const I18N = {
  en: { skin: 'Skin', air: 'Air', hum: 'Hum.', set: 'SET', menu: 'Settings', back: 'Back', trend: 'Trends', alarms: 'Alarms', lang: 'Language', mode: 'Control mode', baby: 'Baby (skin)', airm: 'Air', none: 'No active alarms', locked: 'Screen locked' },
  zh: { skin: '皮肤', air: '箱温', hum: '湿度', set: '设定', menu: '设置', back: '返回', trend: '趋势', alarms: '报警', lang: '语言', mode: '控制模式', baby: '婴儿(皮肤)', airm: '空气', none: '无报警', locked: '屏幕已锁定' },
  es: { skin: 'Piel', air: 'Aire', hum: 'Hum.', set: 'AJUSTE', menu: 'Ajustes', back: 'Atrás', trend: 'Tendencias', alarms: 'Alarmas', lang: 'Idioma', mode: 'Modo', baby: 'Bebé (piel)', airm: 'Aire', none: 'Sin alarmas', locked: 'Pantalla bloqueada' },
};
const NAVY = '#252d63', PINK = '#dd7585', BG = '#dcecf3', CARD = '#ffffff';

let regions = [];
const rr = (g, x, y, w, h, r, fill) => { g.beginPath(); g.roundRect(x, y, w, h, r); g.fillStyle = fill; g.fill(); };
const txt = (g, s, x, y, size, color, align = 'left', weight = '600') => { g.font = `${weight} ${size}px "Helvetica Neue", Arial, "PingFang SC", sans-serif`; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'alphabetic'; g.fillText(s, x, y); };
const reg = (id, x, y, w, h, data) => regions.push({ id, x, y, w, h, data });

function icon(g, kind, cx, cy, col = '#2c83a5') {
  g.save(); g.translate(cx, cy); g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 5; g.lineCap = 'round'; g.lineJoin = 'round';
  if (kind === 'menu') { for (let i = -1; i <= 1; i++) { g.beginPath(); g.arc(-18, i * 17, 3, 0, 7); g.fill(); g.beginPath(); g.moveTo(-6, i * 17); g.lineTo(20, i * 17); g.stroke(); } }
  if (kind === 'trend') { g.beginPath(); g.moveTo(-20, 18); g.lineTo(-8, -2); g.lineTo(2, 8); g.lineTo(18, -18); g.stroke(); g.strokeRect(-22, -22, 44, 44); }
  if (kind === 'lung') { g.beginPath(); g.moveTo(0, -20); g.lineTo(0, 0); g.stroke(); g.beginPath(); g.ellipse(-12, 8, 9, 15, 0.2, 0, 7); g.stroke(); g.beginPath(); g.ellipse(12, 8, 9, 15, -0.2, 0, 7); g.stroke(); }
  if (kind === 'lock') { g.beginPath(); g.arc(0, -4, 11, Math.PI, 0); g.stroke(); rr(g, -15, -4, 30, 24, 4, col); }
  if (kind === 'bell') { g.beginPath(); g.moveTo(-16, 12); g.quadraticCurveTo(-16, -16, 0, -16); g.quadraticCurveTo(16, -16, 16, 12); g.closePath(); g.stroke(); g.beginPath(); g.arc(0, 18, 4, 0, 7); g.fill(); g.beginPath(); g.moveTo(-24, 22); g.lineTo(24, -20); g.stroke(); }
  if (kind === 'warn') { g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -22); g.lineTo(23, 18); g.lineTo(-23, 18); g.closePath(); g.stroke(); g.beginPath(); g.moveTo(0, -8); g.lineTo(0, 5); g.stroke(); g.beginPath(); g.arc(0, 11, 2, 0, 7); g.fill(); }
  g.restore();
}

function batteryIcon(g, x, y, pct, color) {
  g.strokeStyle = color; g.lineWidth = 3; g.strokeRect(x, y, 22, 40); g.fillStyle = color; g.fillRect(x + 7, y - 5, 8, 5);
  g.fillRect(x + 3, y + 37 - 34 * (pct / 100), 16, 34 * (pct / 100));
}

function card(g, x, y, w, h) { rr(g, x, y, w, h, 22, CARD); }

function fmt(v, d = 1) { return v == null ? '--' : v.toFixed(d); }

function pageMain(g, t) {
  const a = sim.alarms, src = source();
  const mon = sim.opt.masimo;
  // left: SpO2 / PR / PI cards
  const cards = [
    { x: 10, w: 230, name: 'SpO₂', unit: '%', hi: sim.limits.spo2[1], lo: sim.limits.spo2[0], v: mon && !sim.faults.spo2cable ? sim.mon.spo2.toFixed(0) : (mon ? '0' : '--'), bad: mon && (sim.faults.spo2cable || sim.mon.spo2 < sim.limits.spo2[0]) },
    { x: 250, w: 230, name: 'PR', unit: 'bpm', hi: sim.limits.pr[1], lo: sim.limits.pr[0], v: mon && !sim.faults.spo2cable ? sim.mon.pr.toFixed(0) : '--', bad: mon && !sim.faults.spo2cable && sim.mon.pr > sim.limits.pr[1] },
    { x: 490, w: 215, name: 'PI', unit: '%', hi: sim.limits.pi[1].toFixed(2), lo: sim.limits.pi[0].toFixed(2), v: mon && !sim.faults.spo2cable ? sim.mon.pi.toFixed(2) : '--', bad: false },
  ];
  cards.forEach((c) => {
    card(g, c.x, 12, c.w, 275);
    rr(g, c.x + 16, 28, c.name === 'SpO₂' ? 74 : 60, 40, 18, '#f1e4e2'); txt(g, c.name, c.x + 24, 58, 28, '#555', 'left', '500');
    txt(g, c.unit, c.x + c.w - 16, 48, 22, '#555', 'right', '500');
    if (mon) { txt(g, String(c.hi), c.x + c.w - 16, 80, 22, '#555', 'right', '500'); txt(g, String(c.lo), c.x + c.w - 16, 108, 22, '#555', 'right', '500'); }
    txt(g, c.v, c.x + c.w / 2, 215, c.v === '--' ? 100 : 110, c.bad ? PINK : (mon ? NAVY : '#d27b8b'), 'center', '700');
    if (!mon) { txt(g, 'optional module', c.x + c.w / 2, 262, 20, '#9aa5b1', 'center', '500'); }
  });

  // bottom-left: Hum + O2
  card(g, 10, 300, 330, 170);
  rr(g, 26, 316, 96, 38, 18, '#e5e5f1'); txt(g, I18N[sim.screen.lang].hum, 36, 344, 26, '#444', 'left', '500');
  txt(g, sim.hum.toFixed(0), 215, 420, 84, NAVY, 'center', '700'); txt(g, '%RH', 305, 420, 28, NAVY, 'center', '700');
  rr(g, 258, 312, 68, 30, 15, NAVY); txt(g, I18N[sim.screen.lang].set, 267, 334, 20, '#fff', 'left', '700');
  txt(g, String(sim.setHum), 300, 372, 24, '#444', 'center', '600');
  if (sim.humActive) { g.fillStyle = '#2c83a5'; g.beginPath(); g.arc(46, 410, 11, 0, 7); g.fill(); } else { g.strokeStyle = '#2c3bd6'; g.lineWidth = 3; g.strokeRect(36, 398, 22, 22); }
  reg('hum-', 150, 360, 70, 100); reg('hum+', 220, 360, 120, 100);
  txt(g, '−', 138, 456, 34, '#8a97a8', 'left', '700'); txt(g, '+', 320, 456, 30, '#8a97a8', 'right', '700');

  card(g, 350, 300, 355, 170);
  rr(g, 366, 316, 76, 38, 18, '#e5e5f1'); txt(g, 'O₂', 380, 344, 26, '#444', 'left', '500');
  if (sim.opt.servo) {
    txt(g, sim.o2.meas.toFixed(0), 515, 420, 84, NAVY, 'center', '700'); txt(g, '%', 590, 420, 36, NAVY, 'center', '700');
    rr(g, 626, 312, 68, 30, 15, NAVY); txt(g, 'SET', 635, 334, 20, '#fff', 'left', '700'); txt(g, String(sim.o2.set), 660, 372, 24, '#444', 'center', '600');
    reg('o2-', 490, 360, 100, 100); reg('o2+', 590, 360, 115, 100);
  } else {
    txt(g, '--', 515, 420, 84, '#c5ced8', 'center', '700'); txt(g, 'servo option not installed', 527, 345, 18, '#9aa5b1', 'center', '500');
  }
  reg('o2page', 350, 300, 355, 40);

  // right top: battery + source, alarm banner, time
  batteryIcon(g, 722, 16, sim.battery, sim.battery < 20 && src === 'battery' ? '#d33' : '#2d9a43');
  txt(g, src === 'ac' ? 'AC' : src === 'battery' ? 'BAT' : src === 'dc12' ? 'DC 12V' : 'DC 24V', 756, 52, 24, NAVY, 'left', '700');
  const top = a.find((x) => x.pri === 'high') || a[0];
  if (top) { const flash = Math.floor(t * 2) % 2; const fill = top.pri === 'high' ? (flash ? '#ff2d2d' : '#c40000') : '#ffb020'; rr(g, 860, 18, 300, 44, 14, fill); g.strokeStyle = '#111'; g.lineWidth = 4; g.beginPath(); g.roundRect(860, 18, 300, 44, 14); g.stroke(); txt(g, top.label.length > 36 ? top.label.slice(0, 35) + '…' : top.label, 1010, 47, 17, '#fff', 'center', '700'); }
  const d = new Date(); txt(g, d.toISOString().slice(0, 10), 1270, 40, 18, '#222', 'right', '500'); txt(g, d.toTimeString().slice(0, 8), 1270, 66, 22, '#111', 'right', '700');

  // Skin | SET | Air
  const L = I18N[sim.screen.lang];
  card(g, 715, 80, 230, 210);
  rr(g, 735, 92, 120, 44, 20, '#f1e4e2'); txt(g, L.skin, 750, 124, 28, '#444', 'left', '500');
  const skinV = sim.faults.sensor ? null : sim.skin;
  txt(g, skinV == null ? '--' : Math.floor(skinV).toString(), 850, 240, 96, skinV != null && Math.abs(skinV - sim.setSkin) > 1.5 && sim.mode === 'baby' ? PINK : NAVY, 'right', '700');
  txt(g, skinV == null ? '' : '.' + Math.round((skinV % 1) * 10).toString().replace(/^10$/, '9') + '°C', 940, 240, 38, skinV != null && Math.abs(skinV - sim.setSkin) > 1.5 && sim.mode === 'baby' ? PINK : NAVY, 'right', '700');
  reg('mode-baby', 715, 80, 230, 210);
  if (sim.mode === 'baby') { g.strokeStyle = '#2c83a5'; g.lineWidth = 4; g.beginPath(); g.roundRect(715, 80, 230, 210, 22); g.stroke(); }

  rr(g, 955, 80, 125, 210, 18, '#e3ecf6');
  txt(g, L.set, 1017, 112, 22, '#555', 'center', '700');
  const setV = sim.mode === 'baby' ? sim.setSkin : sim.setAir;
  txt(g, setV.toFixed(1) + '°C', 1017, 158, 34, NAVY, 'center', '700');
  txt(g, '▲', 1017, 195, 30, '#2c83a5', 'center', '700'); txt(g, '▼', 1017, 280, 30, '#2c83a5', 'center', '700');
  reg('set+', 955, 165, 125, 50); reg('set-', 955, 235, 125, 55);
  rr(g, 962, 205, 111, 34, 4, '#9cc9df'); txt(g, sim.mode === 'baby' ? 'Baby' : 'Air', 1017, 230, 22, NAVY, 'center', '700');
  reg('mode-cycle', 962, 205, 111, 34);
  rr(g, 962, 243, 111, 22, 4, '#fff'); g.fillStyle = NAVY; g.fillRect(966, 247, 103 * sim.heater, 14); txt(g, Math.round(sim.heater * 100) + ' %', 1017, 262, 16, '#444', 'center', '600');

  card(g, 1090, 80, 185, 210);
  rr(g, 1105, 92, 100, 44, 20, '#e5e5f1'); txt(g, L.air, 1118, 124, 28, '#444', 'left', '500');
  txt(g, Math.floor(sim.air).toString(), 1195, 240, 96, NAVY, 'right', '700'); txt(g, '.' + (Math.floor((sim.air % 1) * 10)) + '°C', 1268, 240, 34, NAVY, 'right', '700');
  reg('mode-air', 1090, 80, 185, 210);
  if (sim.mode === 'air') { g.strokeStyle = '#2c83a5'; g.lineWidth = 4; g.beginPath(); g.roundRect(1090, 80, 185, 210, 22); g.stroke(); }

  // icon row
  const ic = [['menu', 715], ['trend', 805], ['lung', 895]];
  ic.forEach(([k, x]) => { card(g, x, 305, 80, 160); rr(g, x + 10, 345, 60, 70, 30, '#aed3e4'); icon(g, k, x + 40, 380, '#1b6a8c'); reg('ic-' + k, x, 305, 80, 160); });
  card(g, 995, 305, 80, 160); rr(g, 1005, 345, 60, 70, 30, sim.screen.locked ? '#f2c24b' : '#aed3e4'); icon(g, 'lock', 1035, 380, '#1b6a8c'); reg('ic-lock', 995, 305, 80, 160);
  card(g, 1085, 305, 80, 160); rr(g, 1095, 345, 60, 70, 30, isSilenced() ? '#f2c24b' : '#aed3e4'); icon(g, 'bell', 1125, 380, '#1b6a8c'); reg('ic-bell', 1085, 305, 80, 160);
  rr(g, 1180, 305, 92, 160, 22, a.length ? ((Math.floor(t * 2) % 2) && a.some((x) => x.pri === 'high') ? '#ff6a3c' : '#f39a2b') : '#f2b04a'); icon(g, 'warn', 1226, 385); reg('ic-warn', 1180, 305, 92, 160);
  if (a.length) { g.fillStyle = '#c40000'; g.beginPath(); g.arc(1258, 322, 16, 0, 7); g.fill(); txt(g, String(a.length), 1258, 329, 20, '#fff', 'center', '700'); }
}

function header(g, title) {
  rr(g, 10, 10, 1260, 60, 16, '#fff'); txt(g, title, 640, 52, 32, NAVY, 'center', '700');
  rr(g, 24, 20, 150, 42, 14, '#aed3e4'); txt(g, '◀ ' + I18N[sim.screen.lang].back, 99, 51, 24, '#1b6a8c', 'center', '700'); reg('back', 10, 10, 180, 60);
}
function stepper(g, y, label, val, idm, idp) {
  rr(g, 10, y, 1260, 70, 14, '#fff'); txt(g, label, 40, y + 46, 28, '#333', 'left', '500');
  rr(g, 800, y + 8, 90, 54, 12, '#aed3e4'); txt(g, '−', 845, y + 50, 40, '#1b6a8c', 'center', '700'); reg(idm, 800, y, 90, 70);
  txt(g, val, 1000, y + 48, 34, NAVY, 'center', '700');
  rr(g, 1110, y + 8, 90, 54, 12, '#aed3e4'); txt(g, '+', 1155, y + 50, 40, '#1b6a8c', 'center', '700'); reg(idp, 1110, y, 90, 70);
}
function pageMenu(g) {
  const L = I18N[sim.screen.lang];
  header(g, L.menu);
  rr(g, 10, 80, 1260, 70, 14, '#fff'); txt(g, L.mode, 40, 126, 28, '#333', 'left', '500');
  [['baby', L.baby, 700], ['air', L.airm, 960]].forEach(([m, lb, x]) => { rr(g, x, 90, 240, 50, 14, sim.mode === m ? '#2c83a5' : '#d5e3ec'); txt(g, lb, x + 120, 126, 26, sim.mode === m ? '#fff' : '#334', 'center', '700'); reg('m-' + m, x, 90, 240, 50); });
  stepper(g, 160, sim.mode === 'baby' ? 'Set skin temperature' : 'Set air temperature', (sim.mode === 'baby' ? sim.setSkin : sim.setAir).toFixed(1) + ' °C', 'set-', 'set+');
  stepper(g, 240, 'Set humidity', sim.setHum + ' %RH', 'hum-', 'hum+');
  if (sim.opt.servo) stepper(g, 320, 'Set O₂ (optional servo)', sim.o2.set + ' %', 'o2-', 'o2+');
  else { rr(g, 10, 320, 1260, 70, 14, '#eef2f6'); txt(g, 'O₂ setting – optional servo module not installed', 40, 366, 26, '#8a97a8', 'left', '500'); }
  rr(g, 10, 400, 1260, 70, 14, '#fff'); txt(g, L.lang, 40, 446, 28, '#333', 'left', '500');
  [['en', 'English', 700], ['zh', '中文', 880], ['es', 'Español', 1060]].forEach(([k, lb, x]) => { rr(g, x, 410, 160, 50, 14, sim.screen.lang === k ? '#2c83a5' : '#d5e3ec'); txt(g, lb, x + 80, 446, 26, sim.screen.lang === k ? '#fff' : '#334', 'center', '700'); reg('lang-' + k, x, 410, 160, 50); });
}
function pageTrend(g) {
  header(g, I18N[sim.screen.lang].trend + ' (simulated)');
  rr(g, 10, 80, 1260, 390, 14, '#fff');
  const h = sim.history; if (h.length < 2) { txt(g, 'collecting data…', 640, 280, 28, '#8a97a8', 'center'); return; }
  const x0 = 90, x1 = 1240, y0 = 110, y1 = 430;
  const lo = 20, hi = 40; g.strokeStyle = '#e1e8ee'; g.lineWidth = 1;
  for (let v = lo; v <= hi; v += 5) { const y = y1 - ((v - lo) / (hi - lo)) * (y1 - y0); g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); txt(g, v + '', x0 - 10, y + 6, 18, '#778', 'right', '500'); }
  [['air', '#2c83a5'], ['skin', '#dd7585'], ['set', '#2d9a43']].forEach(([k, c], si) => {
    g.strokeStyle = c; g.lineWidth = 4; g.beginPath(); h.forEach((p, i) => { const x = x0 + (i / (h.length - 1)) * (x1 - x0), y = y1 - ((Math.min(hi, Math.max(lo, p[k])) - lo) / (hi - lo)) * (y1 - y0); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke();
    txt(g, k.toUpperCase(), 1000 + si * 90, 100, 20, c, 'left', '700');
  });
}
function pageO2(g) {
  header(g, 'O₂');
  rr(g, 10, 80, 1260, 390, 14, '#fff');
  if (!sim.opt.servo) { txt(g, 'Oxygen concentration servo control is an OPTIONAL module – not installed.', 640, 250, 30, '#8a97a8', 'center', '500'); txt(g, 'Cylinder oxygen supply status is shown in the Simulate tab.', 640, 300, 24, '#8a97a8', 'center', '500'); return; }
  txt(g, 'O₂ ' + sim.o2.meas.toFixed(0) + ' %   (set ' + sim.o2.set + ' %)', 640, 190, 64, NAVY, 'center', '700');
  [[21, 360], [100, 700]].forEach(([p, x]) => { rr(g, x, 250, 220, 80, 16, sim.o2.calib === p ? '#f2c24b' : '#aed3e4'); txt(g, 'Calibrate ' + p + '%', x + 110, 302, 26, '#134', 'center', '700'); reg('cal' + p, x, 250, 220, 80); });
  txt(g, sim.o2.calib ? 'Calibrating ' + sim.o2.calib + '% … (simulated)' : 'Single-click calibration (simulated)', 640, 400, 24, '#556', 'center', '500');
}
function pageAlarms(g) {
  header(g, I18N[sim.screen.lang].alarms + ' – SIMULATED');
  rr(g, 10, 80, 1260, 390, 14, '#fff');
  if (!sim.alarms.length) txt(g, I18N[sim.screen.lang].none, 640, 280, 34, '#8a97a8', 'center', '500');
  sim.alarms.slice(0, 6).forEach((a, i) => { const y = 95 + i * 62; rr(g, 24, y, 1232, 52, 12, a.pri === 'high' ? '#ffd9d9' : '#ffe9c4'); txt(g, (a.pri === 'high' ? '● ' : '▲ ') + a.label, 46, y + 36, 26, '#222', 'left', '600'); });
}

export function drawScreen(canvas, tex, time) {
  const g = canvas.getContext('2d');
  regions = [];
  g.fillStyle = BG; g.fillRect(0, 0, W, H);
  if (!sim.deviceOn) { g.fillStyle = '#050607'; g.fillRect(0, 0, W, H); tex.needsUpdate = true; return; }
  const p = sim.screen.page;
  if (p === 'menu') pageMenu(g); else if (p === 'trend') pageTrend(g); else if (p === 'o2') pageO2(g); else if (p === 'alarms') pageAlarms(g); else pageMain(g, time);
  if (sim.screen.locked && p === 'main') { /* lock indicator already highlighted */ }
  tex.needsUpdate = true;
}

// returns true if a touch region was handled
export function touch(u, v) {
  const x = u * W, y = (1 - v) * H;
  const r = [...regions].reverse().find((q) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h);
  if (!r) return false;
  const id = r.id;
  if (sim.screen.locked && id !== 'ic-lock') return true;
  const act = {
    'ic-menu': () => (sim.screen.page = 'menu'), 'ic-trend': () => (sim.screen.page = 'trend'), 'ic-lung': () => (sim.screen.page = 'o2'), 'o2page': () => (sim.screen.page = 'o2'),
    'ic-warn': () => (sim.screen.page = 'alarms'), 'ic-lock': () => (sim.screen.locked = !sim.screen.locked), 'ic-bell': () => silence(),
    back: () => (sim.screen.page = 'main'),
    'mode-baby': () => setMode('baby'), 'mode-air': () => setMode('air'), 'm-baby': () => setMode('baby'), 'm-air': () => setMode('air'), 'mode-cycle': () => setMode(sim.mode === 'baby' ? 'air' : 'baby'),
    'set+': () => setSetpoint(sim.mode === 'baby' ? 'skin' : 'air', (sim.mode === 'baby' ? sim.setSkin : sim.setAir) + 0.5),
    'set-': () => setSetpoint(sim.mode === 'baby' ? 'skin' : 'air', (sim.mode === 'baby' ? sim.setSkin : sim.setAir) - 0.5),
    'hum+': () => setSetpoint('hum', sim.setHum + 5), 'hum-': () => setSetpoint('hum', sim.setHum - 5),
    'o2+': () => setSetpoint('o2', sim.o2.set + 1), 'o2-': () => setSetpoint('o2', sim.o2.set - 1),
    cal21: () => { sim.o2.calib = 21; sim.o2.calibT = 0; }, cal100: () => { sim.o2.calib = 100; sim.o2.calibT = 0; },
    'lang-en': () => (sim.screen.lang = 'en'), 'lang-zh': () => (sim.screen.lang = 'zh'), 'lang-es': () => (sim.screen.lang = 'es'),
  }[id];
  if (act) act();
  return !!act;
}
export { maxSetAir };
