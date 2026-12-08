# DAVID TI-2100B Transport Incubator – Interactive 3D Simulator

Vite + Three.js. Run: `npm install && npm run dev` (open http://localhost:5173). Build: `npm run build`.

## Controls
Arrows: ←/→ rotate, ↑/↓ camera up/down · W/S zoom · A/D strafe · Q/E tilt · drag orbit · wheel zoom · double-click focus · Esc reset · 1–0 preset views. On-screen pad and view buttons are provided.

## Engineering inspection
- **Exploded view** (button or `X`): separates hood, mattress/tray, control unit, humidifier, oxygen cylinders, connector panel, battery placeholder, platform, IV pole and trolley. Slider, guide lines, per-assembly focus list and ref/approx/placeholder tags.
- Info panel shows location descriptor, function, clinical purpose, operating principle, a rotating close-up, and "Show location on full device".
- Arrows rotate 360° (←/→) and move the camera vertically (↑/↓); `Shift+↑/↓`, `W/S`, `+/-` and the wheel zoom.
- **Customer Demonstration** runs 12 chapters, including the exploded assembly review.
- **Save/reload**: the configuration autosaves in the browser (localStorage) and is restored on start; Configuration tab has Save, Export/Import (JSON) and Reset. Simulated alarms are never saved.

## Accuracy statement
The geometry is procedural, built from the official product page photos (https://www.nbdavid.com/En/product_d1/id/337/pid/187.html). It is **not** an exact CAD reproduction.
The page covers TI-2100 / 2100A / 2100B together, so model-specific differences are not stated.
Each component carries a verification tag (reference / inferred / placeholder).
Items to confirm against the TI-2100B manual: DC 12/24 V values, whether O2 servo control is optional, the >37 °C setting function, the round front button's function, LED meanings, and the internal battery/servo placement.
All alarms and values are simulated demonstrations.
