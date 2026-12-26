// Renders the white stance pictures from the soldier model. Needs Playwright.
//   npm start, then: node tools/pose-icons.mjs [url]
import { createRequire } from 'module'; import fs from 'fs';
const { chromium } = createRequire(import.meta.url)('playwright'), url = process.argv[2] || 'http://localhost:8140/';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage();
await p.goto(url);
const out = await p.evaluate(async () => {
  const [T, R] = await Promise.all([import('three'), import('./js/rigged.js')]);
  await Promise.all([R.loadCharacter('woodland'), R.loadGun('ghillie')]);
  const r = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }), S = 1024, res = {};
  r.setSize(S, S); r.setClearColor(0, 0);
  for (const pose of ['stand', 'crouch', 'prone']) {
    const rig = R.buildRigged(pose, 'ghillie', 'woodland'), sc = new T.Scene(), c = new T.OrthographicCamera(-1.6, 1.6, 2.4, -0.8, 0.1, 20), white = new T.MeshBasicMaterial({ color: 0xffffff, side: T.DoubleSide });
    rig.setPose(pose); rig.mixer.update(0.8); rig.group.traverse((o) => { if (o.isMesh) o.material = white; }); sc.add(rig.group);
    const a = pose === 'prone' ? 1.45 : 1.0; c.position.set(Math.sin(a) * 8, 0.8, -Math.cos(a) * 8); c.lookAt(0, 0.8, 0); r.render(sc, c);
    const k = document.createElement('canvas'); k.width = k.height = S; const g = k.getContext('2d', { willReadFrequently: true }); g.drawImage(r.domElement, 0, 0);
    const d = g.getImageData(0, 0, S, S).data; let x0 = S, x1 = 0, y0 = S, y1 = 0;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (d[(y * S + x) * 4 + 3] > 20) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const w = x1 - x0 + 1, h = y1 - y0 + 1, q = 160 / Math.max(w, h), o = document.createElement('canvas'); o.width = Math.round(w * q); o.height = Math.round(h * q);
    const og = o.getContext('2d'); og.imageSmoothingQuality = 'high'; og.drawImage(k, x0, y0, w, h, 0, 0, o.width, o.height); res[pose] = o.toDataURL();
  }
  return res;
});
fs.mkdirSync('public/assets/ui', { recursive: true });
for (const [k, v] of Object.entries(out)) fs.writeFileSync(`public/assets/ui/${k}.png`, Buffer.from(v.split(',')[1], 'base64'));
await b.close();
