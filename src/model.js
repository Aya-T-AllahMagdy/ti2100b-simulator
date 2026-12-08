import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { sim, GEARS, BASE_FRAME_Y, platformY, source } from './sim.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const lerp = (a, b, t) => a + (b - a) * t;

export function buildModel() {
  const root = new THREE.Group();
  const comps = {}; // id -> { nodes:[], anchor:Object3D }
  const shellMats = [];

  // ---------- materials ----------
  const mat = {
    white: new THREE.MeshPhysicalMaterial({ color: 0xf3f5f7, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.3 }),
    offwhite: new THREE.MeshStandardMaterial({ color: 0xe3e7ec, roughness: 0.55 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xc9d0d7, metalness: 0.92, roughness: 0.32 }),
    brushed: new THREE.MeshStandardMaterial({ color: 0xa9b2bb, metalness: 0.95, roughness: 0.45 }),
    blue: new THREE.MeshStandardMaterial({ color: 0x78aee6, roughness: 0.42, metalness: 0.05 }),
    darkblue: new THREE.MeshStandardMaterial({ color: 0x2a6fc4, roughness: 0.45 }),
    black: new THREE.MeshStandardMaterial({ color: 0x1c2025, roughness: 0.55 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x4d5258, roughness: 0.95 }),
    green: new THREE.MeshStandardMaterial({ color: 0x2faa4a, roughness: 0.4, metalness: 0.2 }),
    cylSilver: new THREE.MeshStandardMaterial({ color: 0xbfc5ca, roughness: 0.28, metalness: 0.9 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.35, metalness: 0.9 }),
    glass: () => new THREE.MeshPhysicalMaterial({ color: 0xe6f5ff, transparent: true, opacity: 0.17, roughness: 0.04, metalness: 0, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.6 }),
    smoke: new THREE.MeshPhysicalMaterial({ color: 0x3a444c, transparent: true, opacity: 0.38, roughness: 0.1, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false }),
    tpu: null,
    strap: new THREE.MeshStandardMaterial({ color: 0xfbfbfa, roughness: 0.95 }),
    cable: new THREE.MeshStandardMaterial({ color: 0x23272c, roughness: 0.7 }),
    dccable: new THREE.MeshStandardMaterial({ color: 0xd9822b, roughness: 0.7 }),
    tube: new THREE.MeshPhysicalMaterial({ color: 0xeaf6ff, transparent: true, opacity: 0.55, roughness: 0.2 }),
  };

  // pressure-relief cell pattern texture (representation of TPU surface)
  {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d'); g.fillStyle = '#d9e8f6'; g.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      g.fillStyle = (x + y) % 2 ? '#e8f2fb' : '#cfe0f1';
      g.beginPath(); g.arc(16 + x * 32, 16 + y * 32, 13, 0, 7); g.fill();
    }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 1.6); t.colorSpace = THREE.SRGBColorSpace;
    mat.tpu = new THREE.MeshStandardMaterial({ map: t, roughness: 0.55 });
  }

  // ---------- helpers ----------
  const shadow = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };
  const M = (geo, material, x = 0, y = 0, z = 0) => { const m = shadow(new THREE.Mesh(geo, material)); m.position.set(x, y, z); return m; };
  const box = (w, h, d, material, x, y, z) => M(new THREE.BoxGeometry(w, h, d), material, x, y, z);
  const rbox = (w, h, d, r, material, x, y, z) => M(new RoundedBoxGeometry(w, h, d, 3, r), material, x, y, z);
  const cyl = (r, h, material, x, y, z, axis = 'y', seg = 20) => {
    const m = M(new THREE.CylinderGeometry(r, r, h, seg), material, x, y, z);
    if (axis === 'x') m.rotation.z = Math.PI / 2; if (axis === 'z') m.rotation.x = Math.PI / 2; return m;
  };
  const place = (m, a, b) => {
    const d = new THREE.Vector3().subVectors(b, a); const len = d.length();
    m.position.copy(a).addScaledVector(d, 0.5); m.scale.y = len;
    m.quaternion.setFromUnitVectors(V3(0, 1, 0), d.normalize()); return m;
  };
  const bar = (r, material) => M(new THREE.CylinderGeometry(r, r, 1, 12), material); // unit length, scaled by place()
  const tube = (pts, r, material, closed = false, seg = 80) => M(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed), seg, r, 10, closed), material);
  const edges = (mesh, color = 0x8fa7bf) => {
    const l = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 20), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.55 }));
    l.raycast = () => {}; mesh.add(l); return l;
  };

  const tag = (obj, id, opts = {}) => {
    obj.traverse((o) => {
      if (o.isMesh) {
        o.material = o.material.clone();
        o.userData.comp = id;
        if (opts.glass) o.userData.glass = true;
        if (opts.shell) shellMats.push(o.material);
      }
    });
    obj.userData.comp = id;
    const c = comps[id] || (comps[id] = { nodes: [], anchor: null });
    c.nodes.push(obj);
    return obj;
  };
  const anchor = (id, parent, x, y, z) => {
    const a = new THREE.Object3D(); a.position.set(x, y, z); parent.add(a);
    (comps[id] || (comps[id] = { nodes: [], anchor: null })).anchor = a; return a;
  };

  // ---------- floor + trolley structure (world space) ----------
  const trolley = new THREE.Group(); root.add(trolley);
  const top = new THREE.Group(); root.add(top);

  // lower frame
  const lower = new THREE.Group(); trolley.add(lower);
  {
    const y = BASE_FRAME_Y, x = 0.5, z = 0.26, r = 0.014;
    [[-x, z, x, z], [-x, -z, x, -z]].forEach(([a, b, c, d]) => lower.add(place(bar(r, mat.steel), V3(a, y, b), V3(c, y, d))));
    [[-x, z], [x, z]].forEach(([px, pz]) => lower.add(place(bar(r, mat.steel), V3(px, y, pz), V3(px, y, -pz))));
    lower.add(place(bar(r * 0.9, mat.steel), V3(0, y, z), V3(0, y, -z)));
    // corner posts with blue caps (as seen in product photo)
    [[-x, z], [x, z], [-x, -z], [x, -z]].forEach(([px, pz]) => {
      lower.add(cyl(0.016, 0.12, mat.steel, px, y + 0.04, pz));
      lower.add(cyl(0.02, 0.03, mat.blue, px, y + 0.115, pz));
    });
    tag(lower, 'frame_lower');
    anchor('frame_lower', lower, 0.5, 0.2, 0.26);
  }

  // casters
  const casters = [];
  const casterIds = ['caster_fl', 'caster_fr', 'caster_rl', 'caster_rr'];
  [[-0.5, 0.26], [0.5, 0.26], [-0.5, -0.26], [0.5, -0.26]].forEach(([cx, cz], i) => {
    const g = new THREE.Group(); g.position.set(cx, 0, cz);
    g.add(cyl(0.02, 0.03, mat.steel, 0, 0.185, 0));
    g.add(box(0.07, 0.012, 0.05, mat.steel, 0, 0.166, 0));
    g.add(cyl(0.012, 0.05, mat.steel, 0, 0.14, 0));
    [-0.021, 0.021].forEach((s) => g.add(box(0.012, 0.1, 0.012, mat.steel, 0, 0.115, s)));
    const wheel = cyl(0.075, 0.03, mat.rubber, 0, 0.075, 0, 'z', 32); g.add(wheel);
    g.add(cyl(0.04, 0.034, mat.brushed, 0, 0.075, 0, 'z'));
    const pedalPivot = new THREE.Group(); pedalPivot.position.set(0.035, 0.145, 0.03);
    pedalPivot.add(box(0.075, 0.012, 0.03, mat.blue, 0.035, 0, 0));
    const lamp = M(new THREE.SphereGeometry(0.008, 10, 10), new THREE.MeshStandardMaterial({ color: 0x35c15a, emissive: 0x35c15a, emissiveIntensity: 0.5 }), 0.07, 0.012, 0);
    pedalPivot.add(lamp);
    g.add(pedalPivot);
    trolley.add(g);
    tag(g, casterIds[i]);
    anchor(casterIds[i], g, 0, 0.075, 0.04);
    casters.push({ pedalPivot, lamp, wheel });
  });

  // scissor mechanism
  const scissor = new THREE.Group(); trolley.add(scissor);
  const BAR_L = 0.95;
  const bars = [];
  [[0.2, 1], [0.235, -1], [-0.2, 1], [-0.235, -1]].forEach(([z, dir]) => {
    const b = bar(0.0145, mat.steel); scissor.add(b); bars.push({ b, z, dir });
  });
  const axles = [-1, 1].flatMap((sx) => [0, 1].map((up) => { const a = cyl(0.012, 0.5, mat.steel, 0, 0, 0, 'z'); scissor.add(a); return { a, sx, up }; }));
  const pivotPin = cyl(0.016, 0.5, mat.brushed, 0, 0, 0, 'z'); scissor.add(pivotPin);
  tag(scissor, 'scissor');
  const scissorAnchor = anchor('scissor', scissor, 0, 0.5, 0.235);

  // gas springs
  const springs = [0, 1].map((i) => {
    const g = new THREE.Group();
    const body = bar(0.02, mat.black), rod = bar(0.009, mat.steel);
    g.add(body, rod); trolley.add(g); return { g, body, rod, sx: i ? 1 : -1 };
  });
  springs.forEach((s, i) => tag(s.g, 'gas_springs'));
  anchor('gas_springs', springs[0].g, 0, 0, 0);

  // ---------- top assembly (local y = platform level) ----------
  // platform (steel tube frame)
  const platform = new THREE.Group(); top.add(platform);
  [[-0.52, 0.26, 0.52, 0.26], [-0.52, -0.26, 0.52, -0.26]].forEach(([a, b, c, d]) => platform.add(place(bar(0.013, mat.steel), V3(a, 0, b), V3(c, 0, d))));
  [-0.52, -0.3, 0.3, 0.52].forEach((px) => platform.add(place(bar(0.013, mat.steel), V3(px, 0, 0.26), V3(px, 0, -0.26))));
  tag(platform, 'platform');
  anchor('platform', platform, -0.52, 0, 0.26);

  // blue rails/handles
  const rails = new THREE.Group(); top.add(rails);
  {
    const hx = 0.62, hz = 0.32, cr = 0.1, pts = [];
    const corners = [[hx - cr, hz - cr, 0], [-hx + cr, hz - cr, Math.PI / 2], [-hx + cr, -hz + cr, Math.PI], [hx - cr, -hz + cr, Math.PI * 1.5]];
    corners.forEach(([cx, cz, a0]) => { for (let k = 0; k <= 6; k++) { const a = a0 + (k / 6) * (Math.PI / 2); pts.push(V3(cx + Math.cos(a) * cr, 0.055, cz + Math.sin(a) * cr)); } });
    rails.add(tube(pts, 0.018, mat.blue, true, 200));
    [[-0.52, 0.31], [0.52, 0.31], [-0.52, -0.31], [0.52, -0.31]].forEach(([px, pz]) => rails.add(place(bar(0.009, mat.steel), V3(px, 0, pz * 0.86), V3(px, 0.055, pz))));
    tag(rails, 'rails');
    anchor('rails', rails, 0.62, 0.055, 0);
  }

  // IV pole
  const iv = new THREE.Group(); top.add(iv);
  {
    iv.add(box(0.1, 0.03, 0.05, mat.steel, -0.55, 0.015, -0.2));
    iv.add(cyl(0.022, 0.12, mat.steel, -0.6, 0.06, -0.2));
    iv.add(cyl(0.009, 1.25, mat.steel, -0.6, 0.65, -0.2));
    iv.add(cyl(0.016, 0.06, mat.blue, -0.6, 0.62, -0.2));
    tag(iv, 'iv_pole'); anchor('iv_pole', iv, -0.6, 0.62, -0.2);
    const hooks = new THREE.Group();
    hooks.add(cyl(0.008, 0.32, mat.steel, -0.6, 1.27, -0.2, 'x'));
    [-0.16, 0.16].forEach((dx) => {
      const t = M(new THREE.TorusGeometry(0.028, 0.0045, 8, 20, Math.PI * 1.4), mat.steel, -0.6 + dx, 1.3, -0.2);
      t.rotation.y = Math.PI / 2; t.rotation.z = dx < 0 ? 0.4 : Math.PI - 1.8; hooks.add(t);
    });
    top.add(hooks); tag(hooks, 'iv_hooks'); anchor('iv_hooks', hooks, -0.6, 1.28, -0.2);
  }

  // ---------- main housing (white) ----------
  const base = new THREE.Group(); base.position.y = 0.012; top.add(base);
  const shell = (m) => { tag(m, 'control_unit', { shell: true }); base.add(m); return m; };
  shell(rbox(0.92, 0.012, 0.5, 0.004, mat.white, 0, 0.026, 0));
  shell(box(0.92, 0.19, 0.012, mat.white, 0, 0.115, -0.244));
  shell(rbox(0.016, 0.3, 0.5, 0.006, mat.white, -0.454, 0.17, 0));
  shell(rbox(0.016, 0.3, 0.5, 0.006, mat.white, 0.454, 0.17, 0));
  shell(rbox(0.92, 0.12, 0.5, 0.012, mat.white, 0, 0.26, 0));
  shell(rbox(0.84, 0.012, 0.01, 0.004, mat.white, 0.03, 0.026, 0.247));
  anchor('control_unit', base, 0.46, 0.26, 0.1);
  // blue edge accent along console
  const accent = box(0.9, 0.006, 0.004, mat.blue, 0, 0.318, 0.252); tag(accent, 'control_unit', { shell: true }); base.add(accent);

  // cylinder bay window (smoked acrylic)
  {
    const w = M(new THREE.BoxGeometry(0.75, 0.175, 0.006), mat.smoke, 0.075, 0.113, 0.247);
    w.castShadow = false; w.userData.glass = true; w.userData.comp = 'control_unit'; w.userData.bay = true; base.add(w);
  }

  // connector panel (power) at left front
  const conn = new THREE.Group(); base.add(conn);
  conn.add(box(0.152, 0.18, 0.012, mat.offwhite, -0.377, 0.113, 0.248));
  const sockAC = box(0.045, 0.032, 0.014, mat.black, -0.41, 0.15, 0.256);
  const sockDC = cyl(0.02, 0.014, mat.black, -0.345, 0.15, 0.256, 'z');
  const swPlate = box(0.04, 0.025, 0.014, mat.black, -0.41, 0.1, 0.256);
  const ledG = M(new THREE.SphereGeometry(0.007, 12, 12), new THREE.MeshStandardMaterial({ color: 0x1b5c2b, emissive: 0x2ee26a, emissiveIntensity: 0 }), -0.35, 0.065, 0.258);
  const ledB = M(new THREE.SphereGeometry(0.007, 12, 12), new THREE.MeshStandardMaterial({ color: 0x1a3d73, emissive: 0x3a8dff, emissiveIntensity: 0 }), -0.33, 0.065, 0.258);
  conn.add(sockAC, sockDC, swPlate, ledG, ledB);
  tag(conn, 'connector_panel'); tag(sockAC, 'ac_inlet'); tag(sockDC, 'dc_inlet'); tag(ledG, 'power_leds'); tag(ledB, 'power_leds');
  anchor('connector_panel', conn, -0.377, 0.17, 0.262); anchor('ac_inlet', sockAC, 0, 0, 0.01); anchor('dc_inlet', sockDC, 0, 0, 0.01); anchor('power_leds', ledG, 0, 0, 0.01);

  // LCD on tilted bezel
  const scrGrp = new THREE.Group(); scrGrp.position.set(0.25, 0.262, 0.262); scrGrp.rotation.x = -0.25; base.add(scrGrp);
  const bezel = rbox(0.345, 0.145, 0.016, 0.006, mat.white, 0, 0, 0); scrGrp.add(bezel);
  const screenCanvas = document.createElement('canvas'); screenCanvas.width = 1280; screenCanvas.height = 480;
  const screenTex = new THREE.CanvasTexture(screenCanvas); screenTex.colorSpace = THREE.SRGBColorSpace; screenTex.anisotropy = 8;
  const screenMat = new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false });
  const screen = M(new THREE.PlaneGeometry(0.3, 0.1125), screenMat, 0, 0, 0.0085); screen.castShadow = false; scrGrp.add(screen);
  tag(bezel, 'lcd'); screen.userData.comp = 'lcd'; screen.userData.screen = true; (comps.lcd.nodes.push(screen));
  anchor('lcd', scrGrp, 0, 0.07, 0.02);

  // physical round push button (photo)
  const pbtn = new THREE.Group();
  pbtn.add(cyl(0.017, 0.01, mat.offwhite, 0, 0, 0, 'z')); pbtn.add(cyl(0.011, 0.012, mat.brushed, 0, 0, 0.003, 'z'));
  pbtn.position.set(-0.035, 0.262, 0.255); base.add(pbtn); tag(pbtn, 'panel_button'); anchor('panel_button', pbtn, 0, 0.02, 0.012);
  // model label plate
  {
    const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d');
    g.fillStyle = '#f3f5f7'; g.fillRect(0, 0, 512, 128); g.fillStyle = '#1f4f96'; g.font = 'bold 54px Arial'; g.fillText('DAVID', 24, 62);
    g.fillStyle = '#556575'; g.font = '34px Arial'; g.fillText('TI-2100B', 26, 108);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const p = M(new THREE.PlaneGeometry(0.09, 0.0225), new THREE.MeshBasicMaterial({ map: t }), -0.27, 0.262, 0.2535); p.castShadow = false; p.userData.comp = 'control_unit'; base.add(p);
  }

  // ---------- oxygen cylinders (in bay) ----------
  const cylGrp = new THREE.Group(); cylGrp.position.set(0, 0.113, 0.09); base.add(cylGrp);
  const cylA = M(new THREE.CapsuleGeometry(0.055, 0.29, 8, 24), mat.cylSilver, -0.2, 0, 0); cylA.rotation.z = Math.PI / 2; tag(cylA, 'cyl_a'); cylGrp.add(cylA);
  const cylB = M(new THREE.CapsuleGeometry(0.055, 0.27, 8, 24), mat.green, 0.235, 0, 0); cylB.rotation.z = Math.PI / 2; tag(cylB, 'cyl_b'); cylGrp.add(cylB);
  anchor('cyl_a', cylGrp, -0.2, 0.055, 0.04); anchor('cyl_b', cylGrp, 0.25, 0.055, 0.04);
  // holder (cradle + straps)
  const holder = new THREE.Group(); cylGrp.add(holder);
  holder.add(box(0.84, 0.014, 0.09, mat.black, 0.02, -0.06, 0));
  [-0.34, -0.1, 0.16, 0.36].forEach((px) => {
    holder.add(cyl(0.0585, 0.022, mat.black, px, 0, 0, 'x'));
    holder.add(box(0.03, 0.03, 0.012, mat.steel, px, 0.058, 0.0));
  });
  tag(holder, 'cyl_holder'); anchor('cyl_holder', holder, -0.34, 0.06, 0.05);
  // supply connection / valve at the junction
  const conGrp = new THREE.Group(); conGrp.position.set(0.02, 0.0, 0); cylGrp.add(conGrp);
  conGrp.add(cyl(0.022, 0.06, mat.steel, 0, 0, 0, 'x'));
  conGrp.add(cyl(0.012, 0.05, mat.brass, 0, 0.04, 0));
  const wheel = new THREE.Group(); wheel.position.y = 0.068; conGrp.add(wheel);
  wheel.add(cyl(0.022, 0.006, mat.black, 0, 0, 0)); wheel.add(box(0.05, 0.007, 0.007, mat.black, 0, 0.004, 0));
  tag(conGrp, 'o2_conn'); anchor('o2_conn', conGrp, 0, 0.08, 0.02);

  // ---------- hood (hinged at rear) ----------
  const hoodPivot = new THREE.Group(); hoodPivot.position.set(0, 0.32, -0.21); top.add(hoodPivot);
  const hood = new THREE.Group(); hood.position.z = 0.21; hoodPivot.add(hood);
  const HH = 0.36, HW = 0.8, HD = 0.42;
  const panel = (w, h, holes = [], t = 0.006, material = mat.glass()) => {
    const s = new THREE.Shape(); s.moveTo(-w / 2, -h / 2); s.lineTo(w / 2, -h / 2); s.lineTo(w / 2, h / 2); s.lineTo(-w / 2, h / 2); s.closePath();
    holes.forEach(([hx, hy, hr]) => { const p = new THREE.Path(); p.absarc(hx, hy, hr, 0, Math.PI * 2, true); s.holes.push(p); });
    const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 28 }); g.translate(0, 0, -t / 2);
    const m = M(g, material); m.castShadow = false; m.renderOrder = 2; return m;
  };
  const portX = [-0.19, 0.04, 0.27], portY = 0.19, portR = 0.052;
  const glassParts = [];
  const addGlass = (m) => { hood.add(m); glassParts.push(m); return m; };
  // outer layer
  const oFront = addGlass(panel(HW, HH, portX.map((x) => [x, portY, portR]))); oFront.position.set(0, HH / 2, HD / 2);
  const oBack = addGlass(panel(HW, HH)); oBack.position.set(0, HH / 2, -HD / 2);
  const oLeft = addGlass(panel(HD, HH, [[0, portY, 0.1]])); oLeft.rotation.y = -Math.PI / 2; oLeft.position.set(-HW / 2, HH / 2, 0);
  const oRight = addGlass(panel(HD, HH)); oRight.rotation.y = Math.PI / 2; oRight.position.set(HW / 2, HH / 2, 0);
  const oTop = addGlass(panel(HW, HD)); oTop.rotation.x = -Math.PI / 2; oTop.position.set(0, HH, 0);
  // inner layer (second wall)
  const g2 = 0.022;
  const iFront = addGlass(panel(HW - 2 * g2, HH - 2 * g2, portX.map((x) => [x, portY - g2, portR]))); iFront.position.set(0, HH / 2 - g2 / 2 + 0.005, HD / 2 - g2);
  const iBack = addGlass(panel(HW - 2 * g2, HH - 2 * g2)); iBack.position.set(0, HH / 2 - g2 / 2 + 0.005, -HD / 2 + g2);
  const iLeft = addGlass(panel(HD - 2 * g2, HH - 2 * g2, [[0, portY - g2, 0.1]])); iLeft.rotation.y = -Math.PI / 2; iLeft.position.set(-HW / 2 + g2, HH / 2 - g2 / 2 + 0.005, 0);
  const iRight = addGlass(panel(HD - 2 * g2, HH - 2 * g2)); iRight.rotation.y = Math.PI / 2; iRight.position.set(HW / 2 - g2, HH / 2 - g2 / 2 + 0.005, 0);
  const iTop = addGlass(panel(HW - 2 * g2, HD - 2 * g2)); iTop.rotation.x = -Math.PI / 2; iTop.position.set(0, HH - g2, 0);
  glassParts.forEach((m) => edges(m));
  glassParts.forEach((m) => tag(m, 'hood_shell', { glass: true }));
  anchor('hood_shell', hood, 0.3, HH, 0);
  // white tray rim around hood base
  const rim = new THREE.Group();
  rim.add(box(HW + 0.04, 0.014, 0.012, mat.white, 0, 0.007, HD / 2 + 0.004));
  rim.add(box(HW + 0.04, 0.014, 0.012, mat.white, 0, 0.007, -HD / 2 - 0.004));
  rim.add(box(0.012, 0.014, HD, mat.white, -HW / 2 - 0.014, 0.007, 0));
  rim.add(box(0.012, 0.014, HD, mat.white, HW / 2 + 0.014, 0.007, 0));
  hood.add(rim); tag(rim, 'hood_shell');

  // hand ports: sleeves, rings, flaps
  const portsGrp = new THREE.Group(), flapsGrp = new THREE.Group(); hood.add(portsGrp, flapsGrp);
  const flaps = [];
  portX.forEach((px, i) => {
    const sleeve = M(new THREE.CylinderGeometry(portR + 0.003, portR + 0.003, 0.026, 28, 1, true), new THREE.MeshPhysicalMaterial({ color: 0xf2f8ff, transparent: true, opacity: 0.45, side: THREE.DoubleSide, roughness: 0.2 }), px, portY, HD / 2 - 0.011);
    sleeve.rotation.x = Math.PI / 2;
    const ring = M(new THREE.TorusGeometry(portR + 0.004, 0.006, 10, 36), mat.white, px, portY, HD / 2 + 0.004);
    const ring2 = M(new THREE.TorusGeometry(portR + 0.004, 0.005, 10, 36), mat.white, px, portY - g2 * 0, HD / 2 - 0.026);
    const clip = box(0.016, 0.028, 0.014, mat.blue, px + portR + 0.008, portY + 0.01, HD / 2 + 0.006);
    portsGrp.add(sleeve, ring, ring2, clip);
    const hinge = new THREE.Group(); hinge.position.set(px, portY + portR, HD / 2 + 0.012); flapsGrp.add(hinge);
    const disc = M(new THREE.CylinderGeometry(portR - 0.002, portR - 0.002, 0.004, 32), new THREE.MeshPhysicalMaterial({ color: 0xdff0ff, transparent: true, opacity: 0.55, roughness: 0.15, side: THREE.DoubleSide }), 0, -portR, 0);
    disc.rotation.x = Math.PI / 2; hinge.add(disc);
    const knob = cyl(0.007, 0.012, mat.blue, 0, -portR * 1.7, 0.006, 'z'); hinge.add(knob);
    flaps.push(hinge);
  });
  tag(portsGrp, 'hood_ports'); tag(flapsGrp, 'port_covers');
  anchor('hood_ports', portsGrp, portX[1], portY + portR + 0.02, HD / 2 + 0.01);
  anchor('port_covers', flapsGrp, portX[2], portY - portR * 1.2, HD / 2 + 0.02);

  // side access door (left end, circular)
  const doorPivot = new THREE.Group(); doorPivot.position.set(-HW / 2 - 0.004, portY, 0.1); doorPivot.rotation.order = 'YXZ'; hood.add(doorPivot);
  {
    const disc = M(new THREE.CylinderGeometry(0.1, 0.1, 0.01, 40), new THREE.MeshPhysicalMaterial({ color: 0xdff0ff, transparent: true, opacity: 0.3, roughness: 0.05, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false }), 0, 0, -0.1);
    disc.rotation.z = Math.PI / 2; doorPivot.add(disc);
    const ring = M(new THREE.TorusGeometry(0.1, 0.009, 12, 48), mat.white, 0, 0, -0.1); ring.rotation.y = Math.PI / 2; doorPivot.add(ring);
    const lock = box(0.018, 0.034, 0.02, mat.blue, -0.01, 0, -0.2); doorPivot.add(lock);
    doorPivot.add(box(0.016, 0.07, 0.014, mat.steel, -0.004, 0, 0));
  }
  tag(doorPivot, 'side_door'); anchor('side_door', doorPivot, -0.012, 0.09, -0.1);

  // humidifier inlet on the right end
  const inlet = new THREE.Group(); inlet.position.set(HW / 2 + 0.006, 0.07, 0.0); hood.add(inlet);
  { const r = M(new THREE.TorusGeometry(0.018, 0.006, 10, 24), mat.blue); r.rotation.y = Math.PI / 2; inlet.add(r); inlet.add(cyl(0.013, 0.03, mat.white, 0.012, 0, 0, 'x')); tag(inlet, 'humidifier'); }

  // top illuminating lamp (external housing + inner emissive panel)
  const lampHouse = box(0.36, 0.014, 0.13, mat.white, 0, HH + 0.008, 0); hood.add(lampHouse);
  lampHouse.material = new THREE.MeshPhysicalMaterial({ color: 0xf4f7fa, roughness: 0.3, transparent: true, opacity: 0.9 });
  const lampPanelMat = new THREE.MeshStandardMaterial({ color: 0xfff7e2, emissive: 0xfff1cf, emissiveIntensity: 1.2, roughness: 0.4 });
  const lampPanel = box(0.28, 0.004, 0.09, lampPanelMat, 0, HH - g2 - 0.004, 0); lampPanel.castShadow = false; hood.add(lampPanel);
  const lampLight = new THREE.PointLight(0xfff0d0, 0.55, 1.3, 1.6); lampLight.position.set(0, HH - 0.06, 0); hood.add(lampLight);
  tag(lampHouse, 'top_lamp'); tag(lampPanel, 'top_lamp'); anchor('top_lamp', hood, 0, HH + 0.02, 0);

  // hood latches on housing (blue clasps at both ends, front corners)
  const latches = [];
  [-1, 1].forEach((s) => {
    const p = new THREE.Group(); p.position.set(s * 0.395, 0.332, 0.225); top.add(p);
    const l = box(0.034, 0.11, 0.016, mat.blue, 0, 0.055, 0.008); p.add(l);
    p.add(box(0.044, 0.018, 0.022, mat.darkblue, 0, 0.11, 0.008));
    tag(p, 'hood_latches'); latches.push(p);
  });
  anchor('hood_latches', latches[1], 0, 0.08, 0.02);

  // ---------- infant compartment ----------
  const infant = new THREE.Group(); infant.position.set(0, 0.332, 0); top.add(infant);
  const tray = new THREE.Group(); infant.add(tray);
  tray.add(rbox(0.76, 0.012, 0.38, 0.004, mat.white, 0, 0.006, 0)); tag(tray.children[0], 'tray');
  const mattress = rbox(0.66, 0.042, 0.33, 0.016, mat.tpu, 0, 0.033, 0); tray.add(mattress); tag(mattress, 'mattress'); anchor('mattress', tray, -0.25, 0.06, 0.1);
  // straps
  const straps = new THREE.Group(); tray.add(straps);
  [-0.1, 0.1].forEach((px) => {
    straps.add(box(0.04, 0.003, 0.36, mat.strap, px, 0.0565, 0));
    straps.add(box(0.016, 0.012, 0.024, mat.strap, px, 0.062, 0.12));
    straps.add(box(0.044, 0.004, 0.03, mat.strap, px, 0.026, 0.19));
    straps.add(box(0.044, 0.004, 0.03, mat.strap, px, 0.026, -0.19));
  });
  tag(straps, 'straps'); anchor('straps', straps, 0.1, 0.08, 0.1);
  tray.add(box(0.012, 0.025, 0.37, mat.white, -0.385, 0.02, 0));
  // tray handle
  { const hnd = box(0.1, 0.012, 0.012, mat.steel, 0, 0.02, 0.2); tray.add(hnd); tag(hnd, 'tray'); }
  anchor('tray', tray, 0.2, 0.014, 0.19);
  // air outlet grille (rear)
  const grille = new THREE.Group(); grille.position.set(0, 0.0, -0.172); infant.add(grille);
  grille.add(box(0.5, 0.075, 0.012, mat.offwhite, 0, 0.065, 0));
  for (let i = 0; i < 14; i++) grille.add(box(0.026, 0.05, 0.014, mat.black, -0.3 + i * 0.0462 - 0.0, 0.065, 0.001));
  grille.position.x = 0; tag(grille, 'air_outlet'); anchor('air_outlet', grille, 0, 0.12, 0.02);
  // sensors
  const airSensor = box(0.04, 0.03, 0.02, mat.black, -0.2, 0.2, -0.19); infant.add(airSensor);
  tag(airSensor, 'air_sensor'); anchor('air_sensor', airSensor, 0, 0.03, 0.02);
  const skinGrp = new THREE.Group(); infant.add(skinGrp);
  const skinSock = cyl(0.01, 0.014, mat.black, 0.32, 0.023, -0.17, 'x'); skinGrp.add(skinSock);
  const skinPad = new THREE.Group(); skinGrp.add(skinPad);
  skinPad.add(cyl(0.014, 0.003, mat.brushed, 0, 0, 0));
  const skinCurve = [V3(0.31, 0.03, -0.17), V3(0.22, 0.055, -0.15), V3(0.0, 0.068, -0.08), V3(-0.08, 0.06, 0.0)];
  const skinCable = tube(skinCurve, 0.0025, mat.cable, false, 30); skinGrp.add(skinCable);
  skinPad.position.set(-0.1, 0.057, 0.0);
  tag(skinGrp, 'skin_sensor'); anchor('skin_sensor', skinPad, 0, 0.03, 0);

  // ---------- external humidifier ----------
  const humid = new THREE.Group(); top.add(humid);
  {
    humid.add(cyl(0.04, 0.17, mat.white, 0.51, 0.19, -0.1));
    humid.add(cyl(0.042, 0.03, mat.blue, 0.51, 0.285, -0.1));
    humid.add(cyl(0.02, 0.02, mat.steel, 0.51, 0.31, -0.1));
    humid.add(box(0.02, 0.1, 0.05, mat.offwhite, 0.472, 0.18, -0.1));
    const t = tube([V3(0.51, 0.31, -0.1), V3(0.51, 0.4, -0.08), V3(0.47, 0.42, -0.04), V3(0.4, 0.4, 0.0), V3(0.41, 0.39, 0.0)], 0.0075, mat.tube, false, 40);
    humid.add(t);
    tag(humid, 'humidifier'); anchor('humidifier', humid, 0.51, 0.31, -0.1);
  }

  // ---------- battery (placeholder inside housing) ----------
  const battery = new THREE.Group(); battery.position.set(-0.22, 0.26, -0.08); base.add(battery);
  battery.add(rbox(0.24, 0.07, 0.15, 0.01, new THREE.MeshStandardMaterial({ color: 0x3b4b5a, roughness: 0.5 }), 0, 0, 0));
  battery.add(box(0.2, 0.004, 0.11, new THREE.MeshStandardMaterial({ color: 0x35c15a, emissive: 0x35c15a, emissiveIntensity: 0.3 }), 0, 0.037, 0));
  tag(battery, 'battery'); anchor('battery', battery, 0, 0.05, 0.09);
  // O2 servo module (optional placeholder inside housing)
  const servo = new THREE.Group(); servo.position.set(0.3, 0.26, -0.12); base.add(servo);
  servo.add(rbox(0.14, 0.06, 0.1, 0.008, new THREE.MeshStandardMaterial({ color: 0x4a74b8, roughness: 0.5 }), 0, 0, 0));
  servo.add(cyl(0.012, 0.04, mat.black, 0, 0.05, 0));
  tag(servo, 'o2_servo'); anchor('o2_servo', servo, 0, 0.07, 0.07);

  // ---------- optional Masimo module (placeholder geometry) ----------
  const masimo = new THREE.Group(); masimo.position.set(-0.5, 0.2, 0.06); top.add(masimo);
  {
    masimo.add(rbox(0.07, 0.12, 0.15, 0.012, mat.white, 0, 0, 0));
    masimo.add(box(0.004, 0.06, 0.1, new THREE.MeshStandardMaterial({ color: 0x15202b, emissive: 0x2a8bd8, emissiveIntensity: 0.4 }), -0.037, 0.01, 0));
    masimo.add(cyl(0.01, 0.02, mat.black, -0.03, -0.065, 0.04));
    tag(masimo, 'masimo'); anchor('masimo', masimo, -0.04, 0.08, 0);
  }
  const spo2 = new THREE.Group(); top.add(spo2);
  {
    spo2.add(tube([V3(-0.53, 0.14, 0.12), V3(-0.58, 0.1, 0.2), V3(-0.5, 0.06, 0.3), V3(-0.42, 0.45, 0.3)].slice(0, 3), 0.003, mat.cable, false, 30));
    spo2.add(rbox(0.04, 0.012, 0.02, 0.004, mat.darkblue, -0.5, 0.06, 0.3));
    tag(spo2, 'spo2_sensor'); anchor('spo2_sensor', spo2, -0.5, 0.08, 0.3);
  }
  masimo.visible = false; spo2.visible = false; servo.visible = false;

  // ---------- floor ----------
  const floor = new THREE.Mesh(new THREE.CircleGeometry(5, 64), new THREE.MeshStandardMaterial({ color: 0xe9eef3, roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; root.add(floor);
  const grid = new THREE.GridHelper(10, 40, 0xc6d1dc, 0xd9e1e9); grid.position.y = 0.001; grid.material.transparent = true; grid.material.opacity = 0.5; grid.raycast = () => {}; root.add(grid);

  // ---------- cables (world-space, rebuilt on height change) ----------
  const cablesGrp = new THREE.Group(); root.add(cablesGrp);
  let acCable = null, dcCable = null, cableY = -1;
  const rebuildCables = (py) => {
    cablesGrp.clear();
    const ph = py + 0.012 + 0.15;
    const a = tube([V3(-0.41, ph, 0.262), V3(-0.41, ph, 0.33), V3(-0.43, py * 0.5, 0.45), V3(-0.4, 0.01, 0.65), V3(-0.1, 0.01, 0.95), V3(0.3, 0.01, 1.15)], 0.007, mat.cable, false, 80);
    const plug = box(0.04, 0.025, 0.06, mat.black, 0.32, 0.015, 1.17); a.add(plug);
    const d = tube([V3(-0.345, ph, 0.262), V3(-0.345, ph, 0.32), V3(-0.37, py * 0.5, 0.42), V3(-0.55, 0.01, 0.6), V3(-0.8, 0.01, 0.8), V3(-1.1, 0.01, 0.95)], 0.006, mat.dccable, false, 80);
    d.add(cyl(0.013, 0.07, mat.black, -1.12, 0.014, 0.96, 'x'));
    a.castShadow = true; acCable = a; dcCable = d; cablesGrp.add(a, d);
  };

  // ---------- airflow + mist particles ----------
  const NA = 220;
  const aPos = new Float32Array(NA * 3), aCol = new Float32Array(NA * 3), aS = new Float32Array(NA), aX = new Float32Array(NA), aV = new Float32Array(NA);
  for (let i = 0; i < NA; i++) { aS[i] = Math.random(); aX[i] = (Math.random() - 0.5) * 0.6; aV[i] = 0.7 + Math.random() * 0.6; }
  const aGeo = new THREE.BufferGeometry(); aGeo.setAttribute('position', new THREE.BufferAttribute(aPos, 3)); aGeo.setAttribute('color', new THREE.BufferAttribute(aCol, 3));
  const airPts = new THREE.Points(aGeo, new THREE.PointsMaterial({ size: 0.014, vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false, sizeAttenuation: true }));
  airPts.frustumCulled = false; airPts.raycast = () => {}; infant.add(airPts);
  const loopPt = (s) => { // rectangular loop in z-y: rear rise -> across top -> front descent -> back along mattress
    const zr = -0.17, zf = 0.17, y0 = 0.08, y1 = 0.3; const dz = zf - zr, dy = y1 - y0, P = 2 * (dz + dy); let d = s * P;
    if (d < dy) return [zr, y0 + d]; d -= dy; if (d < dz) return [zr + d, y1]; d -= dz; if (d < dy) return [zf, y1 - d]; d -= dy; return [zf - d, y0];
  };
  const NM = 90;
  const mPos = new Float32Array(NM * 3), mS = new Float32Array(NM);
  for (let i = 0; i < NM; i++) mS[i] = Math.random();
  const mGeo = new THREE.BufferGeometry(); mGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
  const mistPts = new THREE.Points(mGeo, new THREE.PointsMaterial({ size: 0.03, color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false }));
  mistPts.frustumCulled = false; mistPts.raycast = () => {}; top.add(mistPts);
  const nozzle = V3(0.51, 0.32, -0.1), inletPos = V3(0.405, 0.39, 0.0);

  // ---------- state-driven animation ----------
  const st = { hood: 0, door: 0, ports: [0, 0, 0], tray: 0, latch: 0, brake: [0, 0, 0, 0], gear: GEARS[sim.vis.gear], valve: 0, lamp: 1, xray: 0, wheelSpin: 0, lastGearApplied: -1, e: 0, topY: 0 };
  const hoodMats = []; glassParts.forEach((m) => hoodMats.push(m.material));

  const layoutTrolley = (H) => {
    const y0 = BASE_FRAME_Y, run = Math.sqrt(BAR_L * BAR_L - H * H), h2 = run / 2;
    bars.forEach(({ b, z, dir }) => place(b, V3(-dir * h2, y0, z), V3(dir * h2, y0 + H, z)));
    axles.forEach(({ a, sx, up }) => { a.position.set(sx * h2, y0 + up * H, 0.0); });
    pivotPin.position.set(0, y0 + H / 2, 0);
    springs.forEach(({ body, rod, sx }, i) => {
      const A = V3(sx * 0.38, y0 + 0.03, sx * 0.13), B = V3(sx * -0.0 - sx * 0.02, y0 + H - 0.02, sx * 0.13);
      const d = V3().subVectors(B, A); const m = A.clone().addScaledVector(d, 0.55);
      place(body, A, m); place(rod, m, B);
    });
    st.topY = y0 + H; top.position.y = st.topY + TOP_LIFT * st.e;
    scissorAnchor.position.set(0.0, y0 + H / 2, 0.235);
    rebuildCables(y0 + H);
  };

  const gearTarget = () => GEARS[sim.vis.gear];

  // ---------- exploded view ----------
  const TOP_LIFT = 0.3;
  const hooksNode = comps.iv_hooks.nodes[0];
  // off = offset (parent-local axes, parents are unrotated) at full explosion; ver = how well the part itself is verified
  const EXPLODE = [
    { id: 'trolley', label: 'Trolley frame, scissor & casters', node: null, focus: 'scissor', ver: 'ref', lift: 0 },
    { id: 'platform', label: 'Platform & blue rails', node: null, focus: 'platform', ver: 'ref', lift: TOP_LIFT },
    { id: 'control', label: 'Main control unit housing & LCD', node: null, focus: 'control_unit', ver: 'inferred', lift: TOP_LIFT },
    { id: 'o2', label: 'Oxygen cylinders & holder', node: cylGrp, off: [0, 0, 0.75], focus: 'cyl_a', ver: 'ref', lift: TOP_LIFT },
    { id: 'elec', label: 'Connector panel (AC / DC inlets, LEDs)', node: conn, off: [-0.3, 0, 0.32], focus: 'connector_panel', ver: 'ref', lift: TOP_LIFT },
    { id: 'battery', label: 'Battery compartment (placeholder)', node: battery, off: [-0.1, 0.45, 0], focus: 'battery', ver: 'placeholder', lift: TOP_LIFT },
    { id: 'servo', label: 'O₂ servo module (optional placeholder)', node: servo, off: [0.12, 0.45, 0], focus: 'o2_servo', ver: 'placeholder', lift: TOP_LIFT, optional: true },
    { id: 'humid', label: 'External ultrasonic humidifier', node: humid, off: [0.5, 0.12, 0], focus: 'humidifier', ver: 'inferred', lift: TOP_LIFT },
    { id: 'infant', label: 'Mattress, tray & sensors', node: infant, off: [0, 0.3, 0], focus: 'mattress', ver: 'inferred', lift: TOP_LIFT },
    { id: 'hood', label: 'Double-wall PMMA hood', node: hoodPivot, off: [0, 0.72, 0], focus: 'hood_shell', ver: 'ref', lift: TOP_LIFT },
    { id: 'iv', label: 'IV pole & hooks', node: iv, node2: hooksNode, off: [-0.5, 0, 0], focus: 'iv_pole', ver: 'ref', lift: TOP_LIFT },
  ];
  EXPLODE.forEach((it) => { if (it.node) { it.p0 = it.node.position.clone(); if (it.node2) it.p02 = it.node2.position.clone(); } });
  const guideMat = new THREE.LineDashedMaterial({ color: 0x1f6fd1, dashSize: 0.03, gapSize: 0.02, transparent: true, opacity: 0.7 });
  EXPLODE.forEach((it) => {
    if (!it.node) return;
    it.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([V3(), V3()]), guideMat);
    it.line.raycast = () => {}; it.line.frustumCulled = false; it.line.visible = false; root.add(it.line);
  });
  const _a = V3(), _b = V3(), _bb = new THREE.Box3();
  const applyExplode = () => {
    const e = st.e;
    EXPLODE.forEach((it) => {
      if (!it.node) return;
      const o = it.off; it.node.position.set(it.p0.x + o[0] * e, it.p0.y + o[1] * e, it.p0.z + o[2] * e);
      if (it.node2) it.node2.position.set(it.p02.x + o[0] * e, it.p02.y + o[1] * e, it.p02.z + o[2] * e);
    });
    top.position.y = st.topY + TOP_LIFT * st.e;
    top.updateMatrixWorld(true);
    EXPLODE.forEach((it) => {
      if (!it.line) return;
      const on = e > 0.04 && sim.layers.guides && (it.id !== 'battery' || battery.visible) && (it.id !== 'servo' || servo.visible);
      it.line.visible = on; if (!on) return;
      _bb.setFromObject(it.node); _bb.getCenter(_b);
      _a.copy(_b).sub(V3(it.off[0] * e, it.off[1] * e, it.off[2] * e));
      it.line.geometry.setFromPoints([_a, _b]); it.line.computeLineDistances();
    });
  };
  // Location descriptor relative to the platform, computed once at e = 0
  const locate = (id) => {
    const c = comps[id]; if (!c) return '';
    const b = new THREE.Box3(); c.nodes.forEach((n) => b.expandByObject(n)); if (b.isEmpty()) return '';
    const ctr = b.getCenter(V3()); const rel = ctr.y - top.position.y;
    const lvl = rel < -0.01 ? 'Trolley level (below the platform)' : rel < 0.33 ? 'Platform / housing level' : 'Hood level (above the housing)';
    const x = ctr.x < -0.3 ? 'left end (IV-pole side)' : ctr.x > 0.3 ? 'right end' : 'centre';
    const z = ctr.z > 0.13 ? 'front (operator side)' : ctr.z < -0.13 ? 'rear' : 'mid-depth';
    return `${lvl}; ${x}; ${z}`;
  };

  function update(dt, time) {
    const k = 1 - Math.exp(-dt * 6), v = sim.vis;
    st.hood = lerp(st.hood, v.hoodOpen ? 1 : 0, k);
    st.door = lerp(st.door, v.doorOpen ? 1 : 0, k);
    st.tray = lerp(st.tray, v.trayOut ? 1 : 0, k);
    st.latch = lerp(st.latch, v.hoodOpen ? 1 : 0, k * 1.5);
    st.lamp = lerp(st.lamp, v.lamp && sim.deviceOn ? 1 : 0, k);
    st.valve = lerp(st.valve, sim.o2.supply ? 1 : 0, k);
    st.xray = lerp(st.xray, sim.layers.xray ? 1 : 0, k);
    { const et = sim.layers.explode; const ke = 1 - Math.exp(-dt * 3.2); st.e = Math.abs(et - st.e) < 0.0005 ? et : lerp(st.e, et, ke); }
    hoodPivot.rotation.x = -st.hood * 0.95;
    doorPivot.rotation.y = st.door * 1.75;
    tray.position.z = st.tray * 0.34;
    latches.forEach((p, i) => { p.rotation.x = st.latch * 0.9; });
    flaps.forEach((f, i) => { st.ports[i] = lerp(st.ports[i], v.portOpen[i] ? 1 : 0, k); f.rotation.x = -st.ports[i] * 1.9; });
    lampPanelMat.emissiveIntensity = 1.2 * st.lamp; lampLight.intensity = 0.55 * st.lamp;
    wheel.rotation.y = st.valve * 1.8;
    casters.forEach((c, i) => { st.brake[i] = lerp(st.brake[i], v.brake[i] ? 1 : 0, k * 1.5); c.pedalPivot.rotation.z = -st.brake[i] * 0.45; c.lamp.material.color.setHex(v.brake[i] ? 0xe33b3b : 0x35c15a); c.lamp.material.emissive.setHex(v.brake[i] ? 0xe33b3b : 0x35c15a); });

    // height gear
    const gt = gearTarget();
    if (Math.abs(st.gear - gt) > 0.0005 || st.lastGearApplied < 0) { st.gear = lerp(st.gear, gt, 1 - Math.exp(-dt * 5)); if (Math.abs(st.gear - gt) < 0.0006) st.gear = gt; layoutTrolley(st.gear); st.lastGearApplied = 1; }

    // x-ray / cutaway
    shellMats.forEach((m) => { m.transparent = st.xray > 0.01; m.opacity = 1 - 0.82 * st.xray; m.depthWrite = st.xray < 0.5; });
    const showInner = st.xray > 0.05 || selectedXray || st.e > 0.05;
    battery.visible = showInner; servo.visible = sim.opt.servo && showInner;
    masimo.visible = sim.opt.masimo; spo2.visible = sim.opt.masimo;
    cylA.visible = true;

    // power visuals
    acCable.visible = sim.acPlug && st.e < 0.05; dcCable.visible = sim.dc > 0 && st.e < 0.05;
    ledG.material.emissiveIntensity = sim.acPlug ? 1.6 : 0;
    ledB.material.emissiveIntensity = sim.dc > 0 ? 1.6 : 0;
    // skin sensor fault
    const f = sim.faults.sensor;
    skinCable.visible = !f; skinPad.position.set(f ? 0.26 : -0.1, f ? 0.03 : 0.057, f ? -0.12 : 0.0);

    // airflow
    airPts.visible = sim.layers.airflow && st.e < 0.3;
    if (airPts.visible) {
      const run = sim.deviceOn && !sim.faults.fan ? 1 : 0;
      const warm = Math.min(1, Math.max(0, (sim.air - 26) / 12));
      for (let i = 0; i < NA; i++) {
        aS[i] = (aS[i] + dt * 0.12 * aV[i] * run) % 1;
        const [z, y] = loopPt(aS[i]);
        aPos[i * 3] = aX[i]; aPos[i * 3 + 1] = y + 0.02 * Math.sin(time * 3 + i); aPos[i * 3 + 2] = z;
        aCol[i * 3] = lerp(0.35, 1.0, warm); aCol[i * 3 + 1] = lerp(0.75, 0.55, warm); aCol[i * 3 + 2] = lerp(1.0, 0.3, warm);
      }
      airPts.material.opacity = run ? 0.8 : 0.25;
      aGeo.attributes.position.needsUpdate = true; aGeo.attributes.color.needsUpdate = true;
    }
    // mist
    const mist = sim.humActive && sim.deviceOn && st.e < 0.3;
    mistPts.visible = mist;
    if (mist) {
      for (let i = 0; i < NM; i++) {
        mS[i] = (mS[i] + dt * 0.35) % 1; const s = mS[i];
        if (s < 0.5) { const q = s / 0.5; mPos[i * 3] = lerp(nozzle.x, inletPos.x, q) + Math.sin(i) * 0.01; mPos[i * 3 + 1] = lerp(nozzle.y, nozzle.y + 0.09, Math.sin(q * Math.PI * 0.5)) + 0.01 * Math.sin(i * 3); mPos[i * 3 + 2] = lerp(nozzle.z, inletPos.z, q); }
        else { const q = (s - 0.5) / 0.5; mPos[i * 3] = inletPos.x - q * (0.15 + 0.5 * ((i * 37) % 10) / 10); mPos[i * 3 + 1] = 0.36 + 0.07 + Math.sin(i + q * 4) * 0.03 + q * 0.05; mPos[i * 3 + 2] = Math.sin(i * 1.7) * 0.15 * q; }
      }
      mGeo.attributes.position.needsUpdate = true;
    }
    applyExplode();
  }
  let selectedXray = false;
  const setSelectedXray = (v) => { selectedXray = v; };

  layoutTrolley(st.gear);

  // helpers for UI
  const meshesOf = (id) => { const out = []; (comps[id]?.nodes || []).forEach((n) => n.traverse((o) => { if (o.isMesh) out.push(o); })); return out; };

  root.updateMatrixWorld(true);
  Object.keys(comps).forEach((id) => { comps[id].loc = locate(id); });
  return { root, top, comps, EXPLODE, update, screenCanvas, screenTex, screen, meshesOf, setSelectedXray, mat, hoodMats, glassParts };
}
