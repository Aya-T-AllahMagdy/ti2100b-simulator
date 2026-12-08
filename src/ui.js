import { COMPONENTS, GROUPS, VIEWS, VIEW_BUTTONS, CHAPTERS } from './data.js';
import { sim, source, SOURCE_LABEL, setSetpoint, setMode, setAC, setDC, setAllowHigh, toggleFault, resetSim, silence, isSilenced, remainingBatteryText, maxSetAir } from './sim.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const VER_LABEL = { ref: 'confirmed in reference', inferred: 'inferred from photo', placeholder: 'placeholder – verify' };

export function initUI(api) {
  let selected = null, tourOn = false, chapter = 0, autoTimer = null, toastTimer = null, powerDemo = null, snapshot = null;

  // ------------------------------------------------------------ toast
  const toast = (msg) => { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 3200); };

  // ------------------------------------------------------------ tree
  const tree = $('#tree');
  tree.innerHTML = GROUPS.map((g) => `<details open><summary>${esc(g.name)}</summary>${Object.values(COMPONENTS).filter((c) => c.group === g.id).map((c) =>
    `<button class="node" data-comp="${c.id}"><span>${esc(c.name)}</span>${c.status === 'OPTIONAL' ? '<i class="badge opt">OPT</i>' : ''}</button>`).join('')}</details>`).join('');
  tree.addEventListener('click', (e) => { const b = e.target.closest('[data-comp]'); if (b) select(b.dataset.comp, { focus: true }); });

  // ------------------------------------------------------------ views bar
  $('#views').innerHTML = VIEW_BUTTONS.map((k, i) => `<button data-view="${k}" title="${VIEWS[k].label}">${i + 1}. ${VIEWS[k].label}</button>`).join('');

  // ------------------------------------------------------------ tabs
  const tab = (name) => {
    $$('.tab').forEach((t) => t.classList.toggle('on', t.dataset.tab === name));
    $$('.tabpane').forEach((p) => p.classList.toggle('on', p.id === 'tab-' + name));
    document.body.classList.add('show-right-ok');
  };
  api.tab = tab;

  // ------------------------------------------------------------ selection / info
  function select(id, { focus = false } = {}) {
    if (!COMPONENTS[id]) return;
    selected = id; const c = COMPONENTS[id];
    $$('.node').forEach((n) => n.classList.toggle('sel', n.dataset.comp === id));
    $(`.node[data-comp="${id}"]`)?.scrollIntoView({ block: 'nearest' });
    // optional module not installed → still highlight location via ghost? just focus anchor
    const group = id.startsWith('caster_') ? [id] : [id];
    const extra = id === 'connector_panel' ? ['ac_inlet', 'dc_inlet', 'power_leds'] : [];
    api.setHighlight(tourOn && CHAPTERS[chapter].hi.length ? CHAPTERS[chapter].hi : [...group, ...extra], id);
    api.setXray(c.actions?.includes('xray') && (id === 'battery' || id === 'o2_servo'));
    if (focus) api.focusComp(id);
    api.mini?.show(id);
    renderInfo();
    if (!tourOn && !$('#tab-info').classList.contains('on') && !$('#tab-sim').classList.contains('on') && !$('#tab-config').classList.contains('on')) tab('info');
    if (!tourOn) tab('info');
    document.body.classList.add('show-right');
  }

  function actionButtons(id) {
    const c = COMPONENTS[id]; const out = []; const v = sim.vis;
    const add = (label, run, on = false, disabled = false, hint = '') => out.push({ label, run, on, disabled, hint });
    (c.actions || []).forEach((a) => {
      if (a === 'hood') add(v.hoodOpen ? 'Latch / lower hood' : 'Unlatch & lift hood (illustrative)', () => { api.vis({ hoodOpen: !v.hoodOpen }); if (v.hoodOpen === false) api.vis({ trayOut: false }); }, v.hoodOpen);
      if (a === 'door') add(v.doorOpen ? 'Close side door' : 'Open side door', () => api.vis({ doorOpen: !v.doorOpen }), v.doorOpen);
      if (a === 'ports') { [0, 1, 2].forEach((i) => add(`Port ${i + 1} cover: ${v.portOpen[i] ? 'open' : 'closed'}`, () => { v.portOpen[i] = !v.portOpen[i]; }, v.portOpen[i])); add('Toggle all covers', () => { const t = !v.portOpen.every(Boolean); v.portOpen = [t, t, t]; }); }
      if (a === 'tray') add(v.trayOut ? 'Push tray in' : 'Pull tray out (lifts hood, illustrative)', () => { if (!v.trayOut) api.vis({ hoodOpen: true }); api.vis({ trayOut: !v.trayOut }); }, v.trayOut);
      if (a === 'lamp') add(v.lamp ? 'Lamp: ON (click to turn off)' : 'Lamp: OFF (click to turn on)', () => api.vis({ lamp: !v.lamp }), v.lamp);
      if (a === 'airflow') add(sim.layers.airflow ? 'Hide airflow representation' : 'Show airflow representation', () => { sim.layers.airflow = !sim.layers.airflow; }, sim.layers.airflow);
      if (a === 'humid') add(sim.humConnected ? 'Humidifier: ON – click to disconnect' : 'Humidifier: OFF – click to connect', () => { sim.humConnected = !sim.humConnected; }, sim.humConnected);
      if (a === 'valve') { add(sim.o2.supply ? 'Close oxygen supply' : 'Open oxygen supply', () => { sim.o2.supply = !sim.o2.supply; }, sim.o2.supply); add(`Active cylinder: ${sim.o2.active} (click to switch)`, () => { sim.o2.active = sim.o2.active === 'A' ? 'B' : 'A'; }); }
      if (a === 'servo') add(sim.opt.servo ? 'Remove optional O2 servo module' : 'Install optional O2 servo module (demo)', () => { sim.opt.servo = !sim.opt.servo; }, sim.opt.servo);
      if (a === 'masimo') add(sim.opt.masimo ? 'Remove optional Masimo module' : 'Install optional Masimo module (demo)', () => { sim.opt.masimo = !sim.opt.masimo; }, sim.opt.masimo);
      if (a === 'xray') add(sim.layers.xray ? 'Cutaway: ON (click for solid)' : 'Cutaway: show internal placeholders', () => { sim.layers.xray = !sim.layers.xray; }, sim.layers.xray);
      if (a === 'acplug') add(sim.acPlug ? 'Unplug AC mains (simulate failure)' : 'Plug in AC mains', () => setAC(!sim.acPlug), sim.acPlug);
      if (a === 'dcplug') [0, 12, 24].forEach((d) => add(d ? `Connect DC ${d} V` : 'Disconnect DC', () => setDC(d), sim.dc === d));
      if (a === 'power') { add(sim.acPlug ? 'Unplug AC' : 'Plug AC', () => setAC(!sim.acPlug), sim.acPlug); add('Run power-switching demo', () => runPowerDemo()); }
      if (a === 'gear') [0, 1, 2].forEach((g) => add(`Height gear ${g + 1}`, () => api.vis({ gear: g }), v.gear === g));
      if (a === 'brake') ['FL', 'FR', 'RL', 'RR'].forEach((n, i) => add(`Brake ${n}: ${v.brake[i] ? 'LOCKED' : 'released'}`, () => { v.brake[i] = !v.brake[i]; }, v.brake[i]));
      if (a === 'sensorfault') add(sim.faults.sensor ? 'Reconnect skin sensor' : 'Simulate sensor failure (demo)', () => toggleFault('sensor'), sim.faults.sensor);
      if (a === 'screenmenu') ['main', 'menu', 'trend', 'o2', 'alarms'].forEach((p) => add(`LCD page: ${p}`, () => { sim.screen.page = p; }, sim.screen.page === p));
    });
    return out;
  }

  let infoActs = [];
  function renderInfo() {
    const head = $('#infoHead'), body = $('#infoBody');
    if (!selected) {
      head.innerHTML = ''; body.innerHTML = `<div class="empty"><h3>Select a component</h3><p>Click any part in the 3D view, a numbered hotspot, or an entry in the component tree. Double-click to focus the camera.</p>
      <img src="/ref/product.png" alt="Official product image (reference)" class="refimg"/><small>Official product image from the manufacturer's page, used as geometry reference.</small></div>`; $('#mini').style.display = 'none'; return;
    }
    const c = COMPONENTS[selected]; $('#mini').style.display = '';
    const notInstalled = (selected === 'masimo' || selected === 'spo2_sensor') && !sim.opt.masimo || selected === 'o2_servo' && !sim.opt.servo;
    head.innerHTML = `<div class="ihead"><h2>${esc(c.name)}</h2><div><span class="badge ${c.status === 'OPTIONAL' ? 'opt' : 'std'}">${c.status}</span><span class="tag ${c.ver}">${VER_LABEL[c.ver]}</span>${notInstalled ? '<span class="badge off">not installed in current configuration</span>' : ''}</div></div>`;
    infoActs = actionButtons(selected);
    const loc = api.model.comps[selected]?.loc;
    body.innerHTML = `<div class="sec"><h4>Location on the device</h4><p>${esc(loc || '—')} <small>(descriptor from the model; position is approximate)</small></p></div><div class="sec"><h4>Function</h4><p>${esc(c.fn)}</p></div><div class="sec"><h4>Clinical importance</h4><p>${esc(c.clinical)}</p></div><div class="sec"><h4>Operating principle</h4><p>${esc(c.principle)}</p></div>
    <div class="sec"><h4>Technical information</h4><table class="spec">${c.specs.map(([k, v, s]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td><td><em>${esc(s)}</em></td></tr>`).join('')}</table></div>
    <div class="sec"><h4>Interact</h4><div class="acts"><button class="primary" data-act="focus">Focus camera on this part</button><button data-act="locate">Show location on full device</button><button data-act="explode-to">${sim.layers.explode ? 'Return to assembled view' : 'Show in exploded view'}</button>${infoActs.map((a, i) => `<button data-ia="${i}" class="${a.on ? 'on' : ''}" ${a.disabled ? 'disabled' : ''}>${esc(a.label)}</button>`).join('')}</div></div>`;
  }
  $('#infoBody').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.act === 'focus') api.focusComp(selected);
    if (b.dataset.act === 'locate') api.locate(selected);
    if (b.dataset.act === 'explode-to') { setExplode(!sim.layers.explode); }
    if (b.dataset.ia != null) { infoActs[+b.dataset.ia].run(); renderInfo(); }
  });

  // ------------------------------------------------------------ simulate tab
  $('#tab-sim').innerHTML = `
  <div class="notice">All values and alarms below are <b>simulated demonstrations</b> – not manufacturer specifications.</div>
  <div class="sec"><h4>Simulation clock</h4><div class="row"><button data-s="speed:1">1×</button><button data-s="speed:10">10×</button><button data-s="speed:60">60×</button><button data-s="pause">Pause</button><button data-s="reset">Reset simulation</button></div></div>
  <div class="sec"><h4>Temperature control</h4>
    <div class="row"><button data-s="mode:baby">Baby (skin) mode</button><button data-s="mode:air">Air mode</button></div>
    <div class="row stepper"><button data-s="set:-0.5">−</button><span>Set <b id="v-set"></b> °C</span><button data-s="set:+0.5">+</button></div>
    <label class="chk"><input type="checkbox" id="c-high"> Allow set temperature &gt; 37 °C <small>(function requested in brief – limits are demo values; verify in manual)</small></label>
    <div class="grid3"><div><small>Air</small><b id="v-air"></b></div><div><small>Skin</small><b id="v-skin"></b></div><div><small>Heater</small><b id="v-heat"></b></div></div>
    <div class="prot"><span id="p1">Channel 1 · control limit</span><span id="p2">Channel 2 · independent cut-off</span><span id="p3">Channel 3 · over-temp alarm</span></div>
    <small>Page: “triple independent overheat protection”. What each channel physically is isn’t stated – shown generically.</small>
    <canvas id="gTemp" width="340" height="120"></canvas><small>Trend: <i class="k air">air</i> <i class="k skin">skin</i> <i class="k set">set</i></small>
    <div class="row">Sensor status: <b id="v-sens"></b></div></div>
  <div class="sec"><h4>Humidity control</h4>
    <div class="row stepper"><button data-s="hum:-5">−</button><span>Set <b id="v-sethum"></b> %RH</span><button data-s="hum:+5">+</button></div>
    <div class="grid3"><div><small>Actual (built-in sensor)</small><b id="v-hum"></b></div><div><small>Ultrasonic humidifier</small><b id="v-humst"></b></div><div><small>Mist</small><b id="v-mist"></b></div></div>
    <div class="row"><button data-s="humtoggle">Toggle external humidifier</button></div>
    <canvas id="gHum" width="340" height="90"></canvas></div>
  <div class="sec"><h4>Oxygen system</h4>
    <div class="row"><button data-s="o2supply">Oxygen supply</button><button data-s="o2cyl:A">Use cyl. 1</button><button data-s="o2cyl:B">Use cyl. 2</button></div>
    <div class="bars"><div>Cylinder 1 <meter id="m-a" min="0" max="100"></meter><b id="v-ca"></b></div><div>Cylinder 2 <meter id="m-b" min="0" max="100"></meter><b id="v-cb"></b></div></div>
    <small>Fill % is a demo value (capacity/pressure not stated). Supply ≠ concentration measurement.</small>
    <div id="o2opt"></div></div>
  <div class="sec"><h4>Power management</h4>
    <div class="row"><button data-s="ac">AC mains</button><button data-s="dc:0">DC off</button><button data-s="dc:12">DC 12 V</button><button data-s="dc:24">DC 24 V</button></div>
    <div class="grid3"><div><small>Active source</small><b id="v-src"></b></div><div><small>Battery</small><b id="v-bat"></b></div><div><small>Remaining</small><b id="v-rem"></b></div></div>
    <meter id="m-bat" min="0" max="100" low="20" high="50" optimum="100"></meter>
    <div class="row"><button data-s="pdemo">Run power-switching demo</button><button data-s="pfail">Simulate AC power failure</button></div>
    <small>12 V / 24 V per project brief; page lists “DC” without voltages.</small></div>
  <div class="sec"><h4>Alarm demonstrations <em class="simlbl">SIMULATED</em></h4><div class="grid2" id="scen"></div>
    <div class="row"><button data-s="silence">🔕 Silence (2 min)</button><button data-s="snd">Sound: on</button><button data-s="clear">Clear all scenarios</button></div>
    <div id="alist" class="alist"></div></div>`;

  const SCEN = [
    ['fan', 'Fan failure'], ['sensor', 'Sensor failure'], ['deviation', 'Temperature deviation'], ['overtemp', 'Over-temperature'], ['system', 'System alarm'],
    ['o2low', 'O2 low (servo option)', 'servo'], ['o2high', 'O2 high (servo option)', 'servo'], ['cyl', 'Cylinder low (servo option)', 'servo'],
    ['spo2low', 'SpO2 low (Masimo option)', 'masimo'], ['prhigh', 'Pulse high (Masimo option)', 'masimo'], ['spo2cable', 'SpO2 cable off (Masimo)', 'masimo'],
  ];
  $('#scen').innerHTML = SCEN.map(([k, l, o]) => `<button data-fault="${k}" ${o ? `data-need="${o}"` : ''}>${l}</button>`).join('');

  function runPowerDemo() {
    clearTimeout(powerDemo); const steps = [['AC mains connected', () => { setDC(0); setAC(true); }], ['AC fails → battery takes over', () => setAC(false)], ['Vehicle DC 12 V connected', () => setDC(12)], ['Vehicle DC 24 V connected', () => setDC(24)], ['DC removed → battery again', () => setDC(0)], ['AC restored', () => setAC(true)]];
    let i = 0; const next = () => { if (i >= steps.length) return; toast(`Power demo ${i + 1}/${steps.length}: ${steps[i][0]}`); steps[i][1](); i++; powerDemo = setTimeout(next, 3200); }; next();
  }

  const simPane = $('#tab-sim');
  simPane.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.fault) { if (b.disabled) return; const on = toggleFault(b.dataset.fault); toast(`${b.textContent} – simulated demonstration ${on ? 'STARTED' : 'cleared'}`); return; }
    const [k, v] = (b.dataset.s || '').split(':');
    const sp = sim.mode === 'baby' ? 'skin' : 'air';
    ({
      speed: () => { sim.speed = +v; sim.paused = false; }, pause: () => (sim.paused = !sim.paused), reset: () => { resetSim(); toast('Simulation reset'); },
      mode: () => setMode(v), set: () => setSetpoint(sp, (sp === 'skin' ? sim.setSkin : sim.setAir) + +v), hum: () => setSetpoint('hum', sim.setHum + +v),
      humtoggle: () => (sim.humConnected = !sim.humConnected), o2supply: () => (sim.o2.supply = !sim.o2.supply), o2cyl: () => (sim.o2.active = v),
      o2set: () => setSetpoint('o2', sim.o2.set + +v), cal: () => { sim.o2.calib = +v; sim.o2.calibT = 0; },
      ac: () => setAC(!sim.acPlug), dc: () => setDC(+v), pdemo: () => runPowerDemo(), pfail: () => { setAC(false); toast('Simulated AC power failure'); },
      silence: () => { silence(); toast('Alarm audio silenced for 2 minutes (simulated)'); }, snd: () => (sim.sound = !sim.sound),
      clear: () => { Object.keys(sim.faults).forEach((f) => { if (sim.faults[f]) toggleFault(f); }); sim.overCut = false; setAC(true); },
      servo: () => (sim.opt.servo = true),
    }[k] || (() => {}))();
  });
  $('#c-high').addEventListener('change', (e) => setAllowHigh(e.target.checked));

  // ------------------------------------------------------------ config tab
  $('#tab-config').innerHTML = `
  <div class="sec"><h4>Standard configuration</h4><ul class="ul"><li>Double-wall PMMA hood with side door and hand ports</li><li>TPU pressure-relief mattress, non-woven straps, top lamp</li><li>8.8-inch TFT colour touchscreen control unit, PID control, built-in humidity sensor</li><li>External ultrasonic humidifier (as described on the page)</li><li>Two oxygen cylinders (oxygen supply)</li><li>AC / DC / lithium battery (up to 6 h)</li><li>Standard trolley: three-gear height, steel frame, blue rails, four braked casters, IV pole</li></ul></div>
  <div class="sec optsec"><h4>Optional modules <span class="badge opt">OPTIONAL</span></h4>
    <label class="chk"><input type="checkbox" id="o-servo"> <b>Oxygen concentration servo control</b> <small>(one-click 21 % / 100 % calibration; treated as optional per project brief – verify)</small></label>
    <label class="chk"><input type="checkbox" id="o-masimo"> <b>Masimo SpO2 / pulse monitoring module</b> <small>(SpO2, PR, PI on LCD)</small></label>
    <div class="subopt"><small>Parameters below depend on module version – shown only if you declare support (not verified):</small>
      <label class="chk"><input type="checkbox" id="o-sphb"> SpHb (hemoglobin-related)</label><label class="chk"><input type="checkbox" id="o-pvi"> PVI</label><label class="chk"><input type="checkbox" id="o-spmet"> SpMet</label></div>
    <div id="monitor" class="monitor"></div></div>
  <div class="sec"><h4>Trolley options (not modelled)</h4><p class="small">Page: <b>standard</b> trolley with three-gear height adjustment (modelled); <b>optional</b> ambulance-type trolley; <b>optional</b> electric-lift trolley with stepless height adjustment and buffer pad.</p></div>
  <div class="sec"><h4>Display layers</h4>
    <label class="chk"><input type="checkbox" id="l-hot" checked> Numbered hotspots</label>
    <label class="chk"><input type="checkbox" id="l-air" checked> Airflow representation</label>
    <label class="chk"><input type="checkbox" id="l-xray"> Cutaway of housing (shows placeholder battery / servo module)</label></div>
  <div class="sec" id="saveBox"></div>
  <div class="sec accuracy"><h4>Accuracy statement</h4><p class="small">Built from the official product page (covers TI-2100 / 2100A / 2100B together) and its product images. <b>This is a modelled approximation, not an exact reproduction</b>: proportions are estimated from photos; items tagged <span class="tag placeholder">placeholder</span> or <span class="tag inferred">inferred</span> are not verified. Model differences between TI-2100, 2100A and 2100B are not stated on the page – verify against the TI-2100B manual before customer use.</p></div>`;
  $('#o-servo').addEventListener('change', (e) => (sim.opt.servo = e.target.checked));
  $('#o-masimo').addEventListener('change', (e) => (sim.opt.masimo = e.target.checked));
  ['sphb', 'pvi', 'spmet'].forEach((k) => $('#o-' + k).addEventListener('change', (e) => (sim.opt[k] = e.target.checked)));
  $('#l-hot').addEventListener('change', (e) => (sim.layers.hotspots = e.target.checked));
  $('#l-air').addEventListener('change', (e) => (sim.layers.airflow = e.target.checked));
  $('#l-xray').addEventListener('change', (e) => (sim.layers.xray = e.target.checked));

  // ------------------------------------------------------------ exploded view
  const exList = $('#exlist');
  exList.innerHTML = api.model.EXPLODE.map((it) => `<button data-ex="${it.id}" title="${esc(it.label)}"><span>${esc(it.label)}</span><i class="tag ${it.ver}">${it.ver === 'ref' ? 'ref' : it.ver === 'inferred' ? 'approx' : 'placeholder'}</i>${it.optional ? '<i class="badge opt">OPT</i>' : ''}</button>`).join('');
  function setExplode(on) {
    sim.layers.explode = on ? 1 : 0; sim.layers.explodeOpen = on;
    if (on) api.setView('exploded'); else api.setView('full');
    syncExplodeUI();
    renderInfo();
  }
  function syncExplodeUI() {
    const on = sim.layers.explode > 0;
    $('#exBtn').classList.toggle('on', on); $('#exBtn').textContent = on ? '⇲ Assemble' : '⇱ Exploded view';
    $('#exPanel').classList.toggle('hidden', !on);
    const sl = $('#exSlider'); if (document.activeElement !== sl) sl.value = Math.round(sim.layers.explode * 100);
    $('#exGuides').checked = sim.layers.guides;
    $$('#exlist button').forEach((b) => { const it = api.model.EXPLODE.find((i) => i.id === b.dataset.ex); b.style.display = it.optional && !sim.opt.servo ? 'none' : ''; });
  }
  $('#exBtn').addEventListener('click', () => setExplode(!(sim.layers.explode > 0)));
  $('#exSlider').addEventListener('input', (e) => { sim.layers.explode = +e.target.value / 100; if (sim.layers.explode > 0) { if (!sim.layers.explodeOpen) api.setView('exploded'); sim.layers.explodeOpen = true; } else sim.layers.explodeOpen = false; syncExplodeUI(); });
  $('#exGuides').addEventListener('change', (e) => { sim.layers.guides = e.target.checked; });
  exList.addEventListener('click', (e) => { const b = e.target.closest('[data-ex]'); if (!b) return; const it = api.model.EXPLODE.find((i) => i.id === b.dataset.ex); select(it.focus, { focus: true }); });
  window.addEventListener('keydown', (e) => {
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.toLowerCase() === 'x') setExplode(!(sim.layers.explode > 0));
  });

  // ------------------------------------------------------------ saved configuration
  const sv = $('#saveBox');
  sv.innerHTML = `<h4>Saved configuration</h4><p class="small">Your configuration (modes, set-points, options, layers, height gear, language, view, selection) is saved automatically in this browser and restored on the next start. Simulated alarm scenarios are never saved.</p>
    <div class="row"><button data-p="save">Save now</button><button data-p="export">Export file…</button><button data-p="import">Import file…</button><button data-p="reset" class="danger">Reset to defaults</button></div><input type="file" id="importFile" accept="application/json" class="hidden"><small id="saveStat"></small>`;
  sv.addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (b) api.persist(b.dataset.p, () => { syncExplodeUI(); renderInfo(); }); });
  $('#importFile').addEventListener('change', (e) => { const f = e.target.files[0]; if (!f) return; f.text().then((t) => api.persist('import-data', () => { syncExplodeUI(); renderInfo(); }, t)); e.target.value = ''; });

  // ------------------------------------------------------------ tour
  function renderTour() {
    const c = CHAPTERS[chapter];
    $('#tab-tour').innerHTML = `<div class="tourcard"><div class="prog">Chapter ${chapter + 1} of ${CHAPTERS.length}</div><h2>${esc(c.title)}</h2>${c.body.map((p) => `<p>${esc(p)}</p>`).join('')}
    ${c.optional ? '<div class="badge opt big">OPTIONAL MODULE – not part of the standard configuration</div>' : ''}
    ${c.demo ? `<button class="primary" data-t="demo">▶ ${esc(c.demo.label)}</button>` : ''}
    <div class="dots">${CHAPTERS.map((_, i) => `<button data-t="go:${i}" class="${i === chapter ? 'on' : ''}" title="${esc(CHAPTERS[i].title)}"></button>`).join('')}</div>
    <div class="nav"><button data-t="prev" ${chapter === 0 ? 'disabled' : ''}>◀ Previous</button><button data-t="next" ${chapter === CHAPTERS.length - 1 ? 'disabled' : ''}>Next ▶</button></div>
    <div class="nav"><label class="chk"><input type="checkbox" id="t-auto" ${autoTimer ? 'checked' : ''}> Auto-advance (20 s)</label><button data-t="exit" class="danger">Exit tour</button></div></div>`;
  }
  const apiT = { sim, vis: (o) => api.vis(o), setMode, setAC, tab };
  function resetDemoState() {
    Object.keys(sim.faults).forEach((f) => { if (sim.faults[f]) toggleFault(f); });
    sim.overCut = false; setAC(true); setDC(0); clearTimeout(powerDemo);
    Object.assign(sim.vis, { hoodOpen: false, doorOpen: false, trayOut: false, portOpen: [false, false, false] });
    sim.layers.xray = false; sim.layers.explode = 0; sim.screen.page = 'main';
  }
  function goChapter(i) {
    chapter = Math.max(0, Math.min(CHAPTERS.length - 1, i)); const c = CHAPTERS[chapter];
    resetDemoState(); sim.opt.masimo = snapshot ? snapshot.masimo : sim.opt.masimo;
    selected = null; $$('.node').forEach((n) => n.classList.remove('sel'));
    api.setHighlight(c.hi, c.hi[0]); api.setXray(false); if (c.cutaway) sim.layers.xray = true;
    if (c.view) api.setView(c.view); else if (c.focus) api.focusComp(c.focus);
    if (c.focus && c.view) api.focusComp(c.focus);
    api.setSpin(!!c.spin);
    c.onEnter?.(apiT);
    if (c.hi[0]) { selected = c.hi[0]; api.mini?.show(c.hi[0]); renderInfo(); }
    renderTour(); tab('tour');
  }
  function startTour() {
    tourOn = true; snapshot = { masimo: sim.opt.masimo }; document.body.className = document.body.className.replace('explore', 'present');
    $('#btnTour').classList.add('on'); $('#btnExplore').classList.remove('on'); $$('.only-tour').forEach((e) => (e.style.display = ''));
    goChapter(0);
  }
  function exitTour() {
    tourOn = false; clearInterval(autoTimer); autoTimer = null; api.setSpin(false); resetDemoState(); if (snapshot) sim.opt.masimo = snapshot.masimo;
    document.body.className = document.body.className.replace('present', 'explore');
    $('#btnExplore').classList.add('on'); $('#btnTour').classList.remove('on'); $$('.only-tour').forEach((e) => (e.style.display = 'none'));
    api.clearHighlight(); selected = null; api.setView('full'); renderInfo(); tab('info');
  }
  $('#tab-tour').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const [k, v] = (b.dataset.t || '').split(':');
    if (k === 'next') goChapter(chapter + 1); if (k === 'prev') goChapter(chapter - 1); if (k === 'go') goChapter(+v); if (k === 'exit') exitTour();
    if (k === 'demo') { CHAPTERS[chapter].demo.run(apiT); renderTour(); }
  });
  $('#tab-tour').addEventListener('change', (e) => {
    if (e.target.id !== 't-auto') return; clearInterval(autoTimer); autoTimer = null;
    if (e.target.checked) autoTimer = setInterval(() => { if (chapter < CHAPTERS.length - 1) goChapter(chapter + 1); else { clearInterval(autoTimer); autoTimer = null; renderTour(); } }, 20000);
  });
  $$('.only-tour').forEach((e) => (e.style.display = 'none'));

  // ------------------------------------------------------------ global buttons / hold buttons
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act],[data-view]'); if (!b) return;
    if (b.dataset.view) { api.setView(b.dataset.view); return; }
    ({
      'mode-explore': () => tourOn && exitTour(), 'mode-tour': () => !tourOn && startTour(),
      'reset-view': () => escape(), fullscreen: () => api.fullscreen(),
      'toggle-left': () => document.body.classList.toggle('show-left'), 'toggle-right': () => document.body.classList.toggle('show-right'),
    }[b.dataset.act] || (() => {}))();
  });
  const holdKey = (s) => (s.startsWith('Arrow') ? s : s.toLowerCase());
  $$('[data-hold]').forEach((b) => {
    const k = holdKey(b.dataset.hold);
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); api.rig.press(k); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => b.addEventListener(ev, () => api.rig.release(k)));
  });
  $$('.tab').forEach((t) => t.addEventListener('click', () => tab(t.dataset.tab)));
  window.addEventListener('keydown', (e) => { // number keys 1-0 select preset views (not while typing)
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') || e.ctrlKey || e.metaKey) return;
    if (/^[0-9]$/.test(e.key)) { const i = e.key === '0' ? 9 : +e.key - 1; if (VIEW_BUTTONS[i]) api.setView(VIEW_BUTTONS[i]); }
    if (tourOn && e.key === 'PageDown') goChapter(chapter + 1); if (tourOn && e.key === 'PageUp') goChapter(chapter - 1);
  });

  function escape() {
    api.setView('full'); api.setSpin(false);
    if (!tourOn) { api.clearHighlight(); selected = null; $$('.node').forEach((n) => n.classList.remove('sel')); api.setXray(false); renderInfo(); }
    else { api.setHighlight(CHAPTERS[chapter].hi, CHAPTERS[chapter].hi[0]); }
  }

  // ------------------------------------------------------------ live status refresh
  const setT = (id, v) => { const e = document.getElementById(id); if (e && e.textContent !== v) e.textContent = v; };
  const fmt = (v, d = 1) => v.toFixed(d);
  function drawGraph(cv, series, lo, hi, colors) {
    const g = cv.getContext('2d'), W = cv.width, H = cv.height; g.clearRect(0, 0, W, H); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    g.strokeStyle = '#e3e9ef'; g.fillStyle = '#7a8796'; g.font = '10px sans-serif';
    for (let i = 0; i <= 4; i++) { const y = 8 + (i / 4) * (H - 20); g.beginPath(); g.moveTo(26, y); g.lineTo(W - 4, y); g.stroke(); g.fillText((hi - (i / 4) * (hi - lo)).toFixed(0), 2, y + 3); }
    series.forEach((s, si) => { if (s.length < 2) return; g.strokeStyle = colors[si]; g.lineWidth = 2; g.beginPath(); s.forEach((v, i) => { const x = 26 + (i / (s.length - 1)) * (W - 30), y = 8 + (1 - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * (H - 20); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); });
  }

  let lastO2Key = '';
  function tick() {
    syncExplodeUI();
    const src = source(); const al = sim.alarms;
    // top status
    $('#status').innerHTML = `<span class="chip sim">● SIMULATION RUNNING ${sim.paused ? '(paused)' : sim.speed + '×'}</span><span class="chip">${SOURCE_LABEL[src]} · ${sim.battery.toFixed(0)}%</span><span class="chip ${al.length ? 'alert' : 'ok'}">${al.length ? '⚠ ' + al.length + ' simulated alarm' + (al.length > 1 ? 's' : '') : '✓ no alarms'}</span><span class="chip">${sim.mode === 'baby' ? 'Baby mode' : 'Air mode'}</span><span class="chip ${sim.opt.masimo || sim.opt.servo ? 'optc' : ''}">${sim.opt.masimo || sim.opt.servo ? 'Optional modules installed' : 'Standard config'}</span>`;
    // alarm bar
    const bar = $('#alarmbar'); if (al.length) { const top = al.find((a) => a.pri === 'high') || al[0]; bar.className = 'pri-' + top.pri; bar.innerHTML = `<b>${esc(top.label)}</b><span>SIMULATED DEMONSTRATION${al.length > 1 ? ` · +${al.length - 1} more` : ''}${isSilenced() ? ' · audio silenced' : ''}</span><button data-s2="silence">🔕</button>`; } else bar.className = 'hidden';
    if (!simPane.classList.contains('on') && !$('#tab-config').classList.contains('on')) { if ($('#tab-info').classList.contains('on')) refreshInfoActive(); return; }
    // sim tab
    const sp = sim.mode === 'baby' ? sim.setSkin : sim.setAir;
    setT('v-set', fmt(sp)); setT('v-air', fmt(sim.air) + ' °C'); setT('v-skin', sim.faults.sensor ? '-- (sensor fault)' : fmt(sim.skin) + ' °C'); setT('v-heat', Math.round(sim.heater * 100) + ' %');
    setT('v-sens', sim.faults.sensor ? 'SKIN SENSOR FAULT (simulated)' : 'Skin ✓ · Air ✓ (demo)');
    $('#p1').className = sim.air > Math.max(37.5, sim.setAir + 0.8) ? 'on warn' : 'on'; $('#p2').className = sim.overCut ? 'on trip' : 'on'; $('#p3').className = al.some((a) => a.id === 'ot') ? 'on trip' : 'on';
    $('#c-high').checked = sim.allowHigh;
    $$('[data-s="mode:baby"]').forEach((b) => b.classList.toggle('on', sim.mode === 'baby')); $$('[data-s="mode:air"]').forEach((b) => b.classList.toggle('on', sim.mode === 'air'));
    $$('[data-s^="speed:"]').forEach((b) => b.classList.toggle('on', +b.dataset.s.split(':')[1] === sim.speed && !sim.paused)); $('[data-s="pause"]').classList.toggle('on', sim.paused);
    const h = sim.history;
    drawGraph($('#gTemp'), [h.map((p) => p.air), h.map((p) => p.skin), h.map((p) => p.set)], 20, 40, ['#2c83a5', '#dd7585', '#2d9a43']);
    drawGraph($('#gHum'), [h.map((p) => p.hum), h.map((p) => p.setHum)], 20, 100, ['#2c83a5', '#2d9a43']);
    setT('v-sethum', String(sim.setHum)); setT('v-hum', fmt(sim.hum, 0) + ' %RH'); setT('v-humst', sim.humConnected ? 'connected' : 'off'); setT('v-mist', sim.humActive ? 'generating' : 'idle');
    $('[data-s="o2supply"]').classList.toggle('on', sim.o2.supply); $('[data-s="o2supply"]').textContent = 'Oxygen supply: ' + (sim.o2.supply ? 'OPEN' : 'closed');
    $$('[data-s^="o2cyl"]').forEach((b) => b.classList.toggle('on', b.dataset.s.endsWith(sim.o2.active)));
    $('#m-a').value = sim.o2.A; $('#m-b').value = sim.o2.B; setT('v-ca', sim.o2.A.toFixed(0) + '%'); setT('v-cb', sim.o2.B.toFixed(0) + '%');
    const key = String(sim.opt.servo); if (key !== lastO2Key) {
      lastO2Key = key; $('#o2opt').innerHTML = sim.opt.servo ? `<div class="optbox"><span class="badge opt">OPTIONAL · servo control installed</span><div class="grid3"><div><small>O₂ measured</small><b id="v-o2"></b></div><div><small>O₂ set</small><b id="v-o2set"></b></div><div><small>Calibration</small><b id="v-cal"></b></div></div>
      <div class="row"><button data-s="o2set:-1">−</button><button data-s="o2set:+1">+</button><button data-s="cal:21">Calibrate 21 %</button><button data-s="cal:100">Calibrate 100 %</button></div></div>`
        : `<div class="optbox off"><span class="badge off">Oxygen concentration not measured</span><p class="small">Oxygen concentration display / servo control needs the OPTIONAL servo module.</p><button data-s="servo">Install optional servo module (demo)</button></div>`;
    }
    if (sim.opt.servo) { setT('v-o2', fmt(sim.o2.meas, 0) + ' %'); setT('v-o2set', sim.o2.set + ' %'); setT('v-cal', sim.o2.calib ? sim.o2.calib + '% …' : 'idle'); }
    setT('v-src', SOURCE_LABEL[src]); setT('v-bat', fmt(sim.battery, 0) + ' %'); setT('v-rem', remainingBatteryText()); $('#m-bat').value = sim.battery;
    $('[data-s="ac"]').classList.toggle('on', sim.acPlug); $$('[data-s^="dc:"]').forEach((b) => b.classList.toggle('on', +b.dataset.s.split(':')[1] === sim.dc));
    $$('[data-fault]').forEach((b) => { const need = b.dataset.need; b.disabled = !!need && !sim.opt[need]; b.title = b.disabled ? 'Requires optional module – install it in Configuration' : 'Toggle simulated scenario'; b.classList.toggle('on', !!sim.faults[b.dataset.fault]); });
    $('[data-s="snd"]').textContent = 'Sound: ' + (sim.sound ? 'on' : 'off');
    $('#alist').innerHTML = al.length ? al.map((a) => `<div class="al ${a.pri}"><b>${esc(a.label)}</b><em>SIMULATED</em></div>`).join('') : '<div class="al none">No active (simulated) alarms</div>';
    // config
    $('#o-servo').checked = sim.opt.servo; $('#o-masimo').checked = sim.opt.masimo; $('#l-hot').checked = sim.layers.hotspots; $('#l-air').checked = sim.layers.airflow; $('#l-xray').checked = sim.layers.xray;
    $$('#o-sphb,#o-pvi,#o-spmet').forEach((c) => { c.disabled = !sim.opt.masimo; c.checked = sim.opt[c.id.slice(2)]; });
    $('#monitor').innerHTML = sim.opt.masimo ? (sim.faults.spo2cable ? '<div class="al med"><b>No SpO2 cable connected</b><em>SIMULATED</em></div>' : `<div class="grid3"><div><small>SpO₂ (limits ${sim.limits.spo2.join('–')})</small><b>${sim.mon.spo2.toFixed(0)} %</b></div><div><small>PR (${sim.limits.pr.join('–')})</small><b>${sim.mon.pr.toFixed(0)} bpm</b></div><div><small>PI</small><b>${sim.mon.pi.toFixed(2)} %</b></div>
      ${sim.opt.sphb ? `<div><small>SpHb</small><b>${sim.mon.sphb.toFixed(1)} g/dL</b></div>` : ''}${sim.opt.pvi ? `<div><small>PVI</small><b>${sim.mon.pvi.toFixed(0)} %</b></div>` : ''}${sim.opt.spmet ? `<div><small>SpMet</small><b>${sim.mon.spmet.toFixed(1)} %</b></div>` : ''}</div><small>Optional module – readings simulated. Limits from the official LCD image.</small>`) : '<small>Monitoring module not installed – SpO₂ / pulse alarms unavailable (standard configuration).</small>';
    refreshInfoActive();
  }
  let lastInfoSig = '';
  function refreshInfoActive() {
    if (!selected || !$('#tab-info').classList.contains('on')) return;
    const sig = JSON.stringify([sim.vis, sim.layers, sim.humConnected, sim.o2.supply, sim.o2.active, sim.opt, sim.acPlug, sim.dc, sim.faults.sensor, sim.screen.page]);
    if (sig !== lastInfoSig) { lastInfoSig = sig; renderInfo(); }
  }
  document.addEventListener('click', (e) => { if (e.target.closest('[data-s2="silence"]')) { silence(); toast('Alarm audio silenced for 2 minutes (simulated)'); } });

  renderInfo();
  return { select, escape, tick, setExplode, syncExplodeUI, isTour: () => tourOn, refresh: renderInfo, selected: () => selected, unlockAudio: api.unlockAudio || (() => {}), startTour, exitTour, goChapter };
}
