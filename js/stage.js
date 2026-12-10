// A Festive Christmas — Canvas 2D 立體常青樹渲染器（投影端與主持台預覽共用）
import {
  TREE, STAR_CY, clamp01, radiusAt, generateTufts, generateBulbs, generateBaubles, ribbonPath,
  ornamentSlots, shareBulbPos, rotY, project, projectCyl, starMesh, starVertexWorld, starBounds,
  fitLayout, hitTest, PALETTES, starLevel, bulbLevel, shareLevel,
} from './tree.js';
import { lightingStart, cardVisible } from './core.js';

const L = norm3([-0.45, 0.55, 0.7]); // 光源：左上前方
const TONES = 6;

function norm3(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
function hexRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
function easeOutBounce(x) {
  const n1 = 7.5625, d1 = 2.75;
  if (x < 1 / d1) return n1 * x * x;
  if (x < 2 / d1) return n1 * (x -= 1.5 / d1) * x + 0.75;
  if (x < 2.5 / d1) return n1 * (x -= 2.25 / d1) * x + 0.9375;
  return n1 * (x -= 2.625 / d1) * x + 0.984375;
}
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// ---------- 預先繪製的針葉簇圖塊 ----------
function buildTuftSprites() {
  const dark = hexRgb('#04140b'), mid = hexRgb('#174a2b'), light = hexRgb('#5c9a5e');
  const out = { side: [[], []], front: [[], []] };
  for (let v = 0; v < 2; v++) {
    const rnd = mulberry(91 + v * 17);
    for (let t = 0; t < TONES; t++) {
      const k = t / (TONES - 1);
      const base = k < 0.5 ? mix(dark, mid, k * 2) : mix(mid, light, (k - 0.5) * 2);
      const tip = mix(base, [190, 220, 170], 0.22 + 0.1 * k);
      const shade = mix(base, dark, 0.55);
      // 側面枝條：由左（樹內）向右（外）伸出、末端微垂
      const s = makeCanvas(72, 64);
      let g = s.getContext('2d');
      g.fillStyle = rgb(shade, 0.92);
      g.beginPath();
      g.ellipse(36, 34, 30, 13, 0.12, 0, Math.PI * 2);
      g.fill();
      g.lineCap = 'round';
      for (let i = 0; i < 30; i++) {
        const u = i / 29;
        const px = 6 + 58 * u, py = 30 + 9 * u * u;
        const len = 13 * (1 - 0.45 * u) + 3;
        for (const side of [-1, 1]) {
          const ang = (0.25 + 0.5 * rnd()) * side + 0.35 * u;
          g.strokeStyle = rgb(mix(base, tip, rnd() * 0.8), 0.95);
          g.lineWidth = 1.7;
          g.beginPath();
          g.moveTo(px, py);
          g.lineTo(px + Math.cos(ang) * len * 0.7, py + Math.sin(ang) * len);
          g.stroke();
        }
      }
      g.strokeStyle = rgb(mix(shade, [60, 40, 20], 0.4), 0.8);
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(4, 30);
      g.quadraticCurveTo(36, 31, 66, 40);
      g.stroke();
      out.side[v][t] = s;
      // 正面枝條：朝向觀眾的放射狀針葉
      const f = makeCanvas(64, 64);
      g = f.getContext('2d');
      const gr = g.createRadialGradient(32, 34, 2, 32, 34, 24);
      gr.addColorStop(0, rgb(shade, 1));
      gr.addColorStop(1, rgb(base, 0.85));
      g.fillStyle = gr;
      g.beginPath();
      g.arc(32, 34, 21, 0, Math.PI * 2);
      g.fill();
      g.lineCap = 'round';
      for (let i = 0; i < 46; i++) {
        const ang = rnd() * Math.PI * 2;
        const r0 = 4 + rnd() * 8, r1 = r0 + 9 + rnd() * 13;
        g.strokeStyle = rgb(mix(base, tip, 0.3 + rnd() * 0.7), 0.95);
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(32 + Math.cos(ang) * r0, 34 + Math.sin(ang) * r0 * 0.85);
        g.lineTo(32 + Math.cos(ang) * r1, 34 + Math.sin(ang) * r1 * 0.85 + 3);
        g.stroke();
      }
      out.front[v][t] = f;
    }
  }
  return out;
}
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function haloSprite(hex) {
  const c = makeCanvas(128, 128);
  const g = c.getContext('2d');
  const col = hexRgb(hex);
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,0.95)');
  gr.addColorStop(0.12, rgb(col, 0.75));
  gr.addColorStop(0.4, rgb(col, 0.2));
  gr.addColorStop(1, rgb(col, 0));
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  return c;
}

const BAUBLE_KINDS = [
  ['#4a0510', '#b3182f', '#ff9aa6'], // 莓果紅
  ['#4f3408', '#c8962e', '#fff1c2'], // 金
  ['#5d4c2e', '#d9c18c', '#fffaf0'], // 香檳金
  ['#082519', '#2f6e4f', '#c7efd6'], // 松綠金屬
];

const GIFTS = [
  { x: -0.43, w: 0.2, h: 0.14, col: '#9e1b2c', rib: '#e2c27a', pat: 'dots' },
  { x: -0.22, w: 0.13, h: 0.09, col: '#1f4d34', rib: '#c9302c', pat: 'stripe' },
  { x: 0.43, w: 0.18, h: 0.17, col: '#c9a24a', rib: '#7d1020', pat: 'star' },
  { x: 0.22, w: 0.15, h: 0.11, col: '#efe3c8', rib: '#a3142b', pat: 'stripe' },
  { x: 0.0, w: 0.11, h: 0.07, col: '#7d1020', rib: '#f0d590', pat: 'dots' },
];

export class Stage {
  constructor(canvas, opts = {}) {
    this.c = canvas;
    this.g = canvas.getContext('2d');
    this.opts = { interactive: true, dprCap: 2, fps: 60, onTap: null, cardAware: true, ...opts };
    this.state = null;
    this.thumbs = new Map(); // id → canvas（已轉正的縮圖）
    this.hidden = new Set(); // 飛行中、尚未落在樹上的掛飾
    this.appear = new Map(); // id → performance.now()（落下動畫）
    this.shareAppear = new Map(); // id → Date.now()（分享燈亮起）
    this.yaw = 0.35;
    this.vel = 0.05;
    this.yawAnim = null;
    this.drag = null;
    this.tufts = generateTufts(1500);
    this.bulbs = generateBulbs(96);
    this.baubles = generateBaubles(22);
    this.ribbon = ribbonPath();
    this.star = starMesh();
    this.slots = ornamentSlots(10);
    this.slotOf = new Map();
    this.sprites = buildTuftSprites();
    this.halos = new Map();
    this.layout = null;
    this.target = null;
    this.withCard = false;
    this.galleryOpen = false;
    this.W = 0;
    this.H = 0;
    this.dpr = 1;
    this.ornRects = [];
    this.lastFrame = 0;
    this.lastT = performance.now();
    const N = this.tufts.length;
    this.tp = { x: new Float32Array(N), y: new Float32Array(N), z: new Float32Array(N), f: new Float32Array(N) };
    if (this.opts.interactive) this._bindPointer();
    this._loop = this._loop.bind(this);
  }

  start() {
    if (!this._raf) this._raf = requestAnimationFrame(this._loop);
  }
  stop() {
    cancelAnimationFrame(this._raf);
    this._raf = null;
  }

  setState(s) {
    const prev = this.state;
    this.state = s;
    const ids = s.works.map((w) => w.id).join('|');
    if (ids !== this._ids) {
      this._ids = ids;
      this.slots = ornamentSlots(s.works.length);
      this.slotOf = new Map();
      s.works.forEach((w, i) => this.slotOf.set(w.id, this.slots[i]));
    }
    if (prev) {
      for (const id of s.hung) {
        if (!prev.hung.includes(id)) {
          if (!this.hidden.has(id)) this.appear.set(id, performance.now());
          this.shareAppear.set(id, Date.now());
        }
      }
    }
    this.withCard = this.opts.cardAware && cardVisible(s);
  }

  setThumb(id, canvas) {
    this.thumbs.set(id, canvas);
  }
  hide(id) {
    this.hidden.add(id);
  }
  reveal(id) {
    this.hidden.delete(id);
    this.appear.set(id, performance.now());
    this.shareAppear.set(id, Date.now());
  }

  get motion() {
    return (this.state && this.state.motion) || 'soft';
  }

  /** 轉動樹，讓指定作品的掛飾轉到正面；回傳目標角度 */
  faceOrnament(id, dur = 1100) {
    const slot = this.slotOf.get(id);
    if (!slot) return this.yaw;
    const want = Math.PI / 2 - slot.a - 0.12;
    const to = this.yaw + wrapPi(want - this.yaw);
    if (this.motion === 'reduced' || dur <= 0) {
      this.yaw = to;
      this.yawAnim = null;
    } else this.yawAnim = { from: this.yaw, to, t0: performance.now(), dur };
    this.vel = 0;
    return to;
  }

  setGalleryOpen(open) {
    this.galleryOpen = open;
  }

  targetLayout() {
    return fitLayout(this.W, this.H, this.withCard || this.galleryOpen);
  }

  camera(yaw = this.yaw, lay = this.layout) {
    return { cx: lay.cx, cy: lay.cy, S: lay.S, yaw };
  }

  _ornRect(slot, cam, id) {
    const p = projectCyl(slot.r, slot.a, slot.y, cam);
    const th = this.thumbs.get(id);
    const asp = th ? Math.max(0.72, Math.min(1.38, th.width / th.height)) : 1;
    const size = slot.size * 1.25 * p.f * cam.S;
    const w = asp >= 1 ? size : size * asp;
    const h = asp >= 1 ? size / asp : size;
    const capH = size * 0.12;
    return { id, x: p.x - w / 2, y: p.y + capH, w, h, z: p.z, px: p.x, py: p.y, capH, size };
  }

  /** 掛飾在指定角度與版面下的螢幕位置（飛行動畫目標） */
  ornamentScreenAt(id, yaw = this.yaw, lay = this.targetLayout()) {
    const slot = this.slotOf.get(id);
    if (!slot || !lay) return null;
    return this._ornRect(slot, this.camera(yaw, lay), id);
  }

  getOrnamentRects() {
    return this.ornRects.map((r) => ({ id: r.id, x: r.x, y: r.y, w: r.w, h: r.h, z: r.z }));
  }

  getStarBounds() {
    if (!this.layout) return null;
    return { ...starBounds(this.camera()), W: this.W, H: this.H };
  }

  rotateBy(d) {
    this.yawAnim = null;
    this.yaw += d;
  }

  _bindPointer() {
    const c = this.c;
    c.style.touchAction = 'none';
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      this.yawAnim = null;
      this.drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, yaw0: this.yaw, t0: performance.now(), lastX: e.clientX, lastT: performance.now(), v: 0, moved: 0 };
    });
    c.addEventListener('pointermove', (e) => {
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      const S = this.layout ? this.layout.S : 500;
      const k = 1 / (S * 0.55);
      d.moved = Math.max(d.moved, Math.hypot(e.clientX - d.x0, e.clientY - d.y0));
      this.yaw = d.yaw0 + (e.clientX - d.x0) * k;
      const t = performance.now();
      const dt = Math.max(1, t - d.lastT) / 1000;
      d.v = 0.7 * d.v + 0.3 * (((e.clientX - d.lastX) * k) / dt);
      d.lastX = e.clientX;
      d.lastT = t;
    });
    const end = (e) => {
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      this.drag = null;
      if (d.moved < 8 && performance.now() - d.t0 < 600) {
        const r = c.getBoundingClientRect();
        const id = hitTest(this.ornRects, e.clientX - r.left, e.clientY - r.top);
        if (this.opts.onTap) this.opts.onTap(id);
      } else {
        this.vel = Math.max(-4, Math.min(4, d.v));
      }
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
  }

  _resize() {
    const r = this.c.getBoundingClientRect();
    const dpr = Math.min(this.opts.dprCap, window.devicePixelRatio || 1);
    const W = Math.max(1, Math.round(r.width)), H = Math.max(1, Math.round(r.height));
    if (W !== this.W || H !== this.H || dpr !== this.dpr) {
      this.W = W;
      this.H = H;
      this.dpr = dpr;
      this.c.width = Math.round(W * dpr);
      this.c.height = Math.round(H * dpr);
      this.layout = null;
    }
  }

  _loop(t) {
    this._raf = requestAnimationFrame(this._loop);
    if (this.opts.fps < 60 && t - this.lastFrame < 1000 / this.opts.fps - 2) return;
    this.lastFrame = t;
    this.frame(t);
  }

  frame(t = performance.now()) {
    const dt = Math.min(0.1, Math.max(0, (t - this.lastT) / 1000));
    this.lastT = t;
    this._resize();
    if (!this.state) return;
    const now = Date.now();
    const motion = this.motion;

    // 旋轉
    if (this.yawAnim) {
      const a = this.yawAnim;
      const u = clamp01((t - a.t0) / a.dur);
      this.yaw = a.from + (a.to - a.from) * easeInOut(u);
      if (u >= 1) this.yawAnim = null;
    } else if (!this.drag) {
      const auto = motion === 'reduced' ? 0 : 0.05;
      this.vel += (auto - this.vel) * Math.min(1, dt * 1.6);
      this.yaw += this.vel * dt;
    }

    // 版面（有大卡時樹移到側邊）
    const tgt = this.targetLayout();
    if (!this.layout || motion === 'reduced') this.layout = { ...tgt };
    else {
      const k = 1 - Math.exp(-dt * 7);
      this.layout = {
        cx: this.layout.cx + (tgt.cx - this.layout.cx) * k,
        cy: this.layout.cy + (tgt.cy - this.layout.cy) * k,
        S: this.layout.S + (tgt.S - this.layout.S) * k,
        card: tgt.card,
      };
    }
    const cam = this.camera();
    const g = this.g;
    const dpr = this.dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, this.W, this.H);

    const start = lightingStart(this.state, now);
    const sl = starLevel(now, start);
    const litAmt = start == null ? 0 : clamp01((now - start) / 3600);
    const pal = PALETTES[this.state.lightMode] || PALETTES.warm;

    this._drawAmbient(g, cam, litAmt);
    this._drawTrunk(g, cam);
    this._drawSilhouette(g, cam);

    // ---- 建立深度排序清單 ----
    const items = [];
    const tp = this.tp;
    for (let i = 0; i < this.tufts.length; i++) {
      const tf = this.tufts[i];
      const p = projectCyl(tf.r, tf.a, tf.y, cam);
      tp.x[i] = p.x; tp.y[i] = p.y; tp.z[i] = p.z; tp.f[i] = p.f;
      items.push({ z: p.z, k: 0, i });
    }
    const rib = this.ribbon.map((q) => projectCyl(q.r, q.a, q.y, cam));
    for (let i = 0; i < rib.length - 1; i++) items.push({ z: (rib[i].z + rib[i + 1].z) / 2 + 0.004, k: 1, i });
    const bulbP = this.bulbs.map((b) => projectCyl(b.r, b.a, b.y, cam));
    const bulbLv = this.bulbs.map((b) => bulbLevel(b, now, start, motion));
    for (let i = 0; i < this.bulbs.length; i++) items.push({ z: bulbP[i].z + 0.006, k: 2, i });
    const baubP = this.baubles.map((b) => projectCyl(b.r, b.a, b.y, cam));
    for (let i = 0; i < this.baubles.length; i++) items.push({ z: baubP[i].z + 0.008, k: 3, i });

    const hungVisible = this.state.hung.filter((id) => this.slotOf.has(id) && !this.hidden.has(id));
    const orns = [];
    const shares = [];
    for (const id of hungVisible) {
      const slot = this.slotOf.get(id);
      const r = this._ornRect(slot, cam, id);
      orns.push(r);
      items.push({ z: r.z + 0.01, k: 4, i: orns.length - 1 });
      const sp = shareBulbPos(slot);
      const sb = { y: sp.y, period: 3100 + ((slot.k * 0.6180339) % 1) * 4300, phase: slot.k * 1.7, color: slot.k % pal.length };
      const p = projectCyl(sp.r, sp.a, sp.y, cam);
      shares.push({ p, b: sb, lv: shareLevel(sb, now, start, motion, this.shareAppear.get(id)) });
      items.push({ z: p.z + 0.006, k: 5, i: shares.length - 1 });
    }
    items.sort((a, b) => a.z - b.z);

    const th0 = cam.yaw;
    for (const it of items) {
      switch (it.k) {
        case 0: this._drawTuft(g, it.i, th0, dpr); break;
        case 1: this._drawRibbonSeg(g, rib, it.i, th0, cam); break;
        case 2: this._drawBulb(g, bulbP[it.i], bulbLv[it.i], pal[this.bulbs[it.i].color % pal.length], cam); break;
        case 3: this._drawBauble(g, this.baubles[it.i], baubP[it.i], cam, litAmt, pal); break;
        case 4: this._drawOrnament(g, orns[it.i], t); break;
        case 5: this._drawBulb(g, shares[it.i].p, shares[it.i].lv, pal[shares[it.i].b.color], cam); break;
      }
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    // ---- 發光與周圍反光（加亮合成） ----
    g.globalCompositeOperation = 'lighter';
    const glow = (p, lv, hex) => {
      if (lv < 0.02) return;
      const spr = this._halo(hex);
      const s = (0.07 + 0.06 * lv) * p.f * cam.S;
      g.globalAlpha = lv * (p.z > -0.06 ? 0.85 : 0.22);
      g.drawImage(spr, p.x - s, p.y - s, s * 2, s * 2);
    };
    for (let i = 0; i < this.bulbs.length; i++) glow(bulbP[i], bulbLv[i], pal[this.bulbs[i].color % pal.length]);
    for (const sh of shares) glow(sh.p, sh.lv, pal[sh.b.color]);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';

    this._drawStar(g, cam, sl, t);
    this._drawGifts(g, cam, litAmt);

    this.ornRects = orns;
  }

  _halo(hex) {
    let s = this.halos.get(hex);
    if (!s) this.halos.set(hex, (s = haloSprite(hex)));
    return s;
  }

  _drawAmbient(g, cam, litAmt) {
    const c = project(0, 0.45, 0, cam);
    const R = cam.S * 0.95;
    const mode = this.state.lightMode;
    const col = mode === 'snow' ? [150, 200, 255] : mode === 'candy' ? [255, 160, 190] : [255, 190, 100];
    const gr = g.createRadialGradient(c.x, c.y, 0, c.x, c.y, R);
    gr.addColorStop(0, rgb(col, 0.06 + 0.2 * litAmt));
    gr.addColorStop(1, rgb(col, 0));
    g.fillStyle = gr;
    g.fillRect(c.x - R, c.y - R, R * 2, R * 2);
    // 地面陰影
    const fl = project(0, TREE.groundY + 0.02, 0, cam);
    g.fillStyle = 'rgba(0,0,0,0.38)';
    g.beginPath();
    g.ellipse(fl.x, fl.y, cam.S * 0.62, cam.S * 0.07, 0, 0, Math.PI * 2);
    g.fill();
  }

  _drawTrunk(g, cam) {
    const a = project(0, TREE.trunkBottom, 0, cam);
    const b = project(0, 0.08, 0, cam);
    const w = 0.07 * cam.S;
    const gr = g.createLinearGradient(a.x - w / 2, 0, a.x + w / 2, 0);
    gr.addColorStop(0, '#2a160b');
    gr.addColorStop(0.4, '#6b4123');
    gr.addColorStop(1, '#22120a');
    g.fillStyle = gr;
    g.fillRect(a.x - w / 2, b.y, w, a.y - b.y);
  }

  _drawSilhouette(g, cam) {
    const right = [], left = [];
    for (let y = 0.01; y <= 1.0001; y += 0.01) {
      const r = radiusAt(y) * 0.9;
      right.push(project(r, y, 0, cam));
      left.push(project(-r, y, 0, cam));
    }
    g.fillStyle = '#05170e';
    g.beginPath();
    g.moveTo(right[0].x, right[0].y);
    for (const p of right) g.lineTo(p.x, p.y);
    for (let i = left.length - 1; i >= 0; i--) g.lineTo(left[i].x, left[i].y);
    g.closePath();
    g.fill();
  }

  _drawTuft(g, i, yaw, dpr) {
    const tf = this.tufts[i];
    const th = tf.a + yaw;
    const nx = Math.cos(th), nz = Math.sin(th);
    const lam = Math.max(0, nx * L[0] + 0.35 * L[1] + nz * L[2]) / 1.06;
    let tone = (0.14 + 0.86 * lam) * (0.4 + 0.6 * tf.depth) + (tf.tone - 0.5) * 0.16;
    const ti = Math.max(0, Math.min(TONES - 1, Math.floor(tone * TONES)));
    const S = this.layout.S;
    const size = tf.size * this.tp.f[i] * S * 1.3;
    const x = this.tp.x[i], y = this.tp.y[i];
    if (Math.abs(nx) > 0.55) {
      const flip = nx < 0 ? -1 : 1;
      g.setTransform(dpr * flip, 0, 0, dpr, dpr * x, dpr * y);
      g.drawImage(this.sprites.side[tf.variant][ti], -size * 0.3, -size * 0.5, size * 1.12, size);
    } else {
      g.setTransform(dpr, 0, 0, dpr, dpr * x, dpr * y);
      g.drawImage(this.sprites.front[tf.variant][ti], -size * 0.5, -size * 0.5, size, size);
    }
  }

  _drawRibbonSeg(g, rib, i, yaw, cam) {
    const a = rib[i], b = rib[i + 1];
    const q = this.ribbon[i];
    const nz = Math.sin(q.a + yaw), nx = Math.cos(q.a + yaw);
    const lam = clamp01((nx * L[0] + nz * L[2] + 0.35) / 1.3);
    const c = mix([92, 70, 30], [246, 226, 170], lam);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.strokeStyle = rgb(c, 1);
    g.lineWidth = 0.017 * cam.S * a.f;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
    g.stroke();
  }

  _drawBulb(g, p, lv, hex, cam) {
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const col = hexRgb(hex);
    const w = 0.011 * cam.S * p.f, h = 0.017 * cam.S * p.f;
    // 燈座
    g.fillStyle = '#2b2a1c';
    g.fillRect(p.x - w * 0.55, p.y - h * 1.05, w * 1.1, h * 0.45);
    // 燈泡玻璃外殼：熄暗時只見外殼
    const off = mix(col, [40, 46, 40], 0.7);
    const glass = mix(off, col, lv);
    g.fillStyle = rgb(glass, 0.55 + 0.45 * lv);
    g.beginPath();
    g.ellipse(p.x, p.y, w, h * 0.85, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = rgb(mix(off, [255, 255, 255], 0.25), 0.6);
    g.lineWidth = Math.max(0.6, w * 0.18);
    g.stroke();
    if (lv > 0.05) {
      // 發光核心
      g.fillStyle = `rgba(255,255,245,${0.95 * lv})`;
      g.beginPath();
      g.ellipse(p.x, p.y + h * 0.1, w * 0.45, h * 0.45, 0, 0, Math.PI * 2);
      g.fill();
    } else {
      g.fillStyle = 'rgba(255,255,255,0.28)';
      g.beginPath();
      g.ellipse(p.x - w * 0.35, p.y - h * 0.25, w * 0.22, h * 0.25, 0, 0, Math.PI * 2);
      g.fill();
    }
  }

  _drawBauble(g, b, p, cam, litAmt, pal) {
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const [dk, md, hi] = BAUBLE_KINDS[b.kind];
    const r = b.size * cam.S * p.f;
    // 吊繩與金屬蓋
    g.strokeStyle = 'rgba(220,190,120,0.7)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(p.x, p.y - r * 1.9);
    g.lineTo(p.x, p.y - r);
    g.stroke();
    g.fillStyle = '#b89448';
    g.fillRect(p.x - r * 0.32, p.y - r * 1.18, r * 0.64, r * 0.32);
    const gr = g.createRadialGradient(p.x - r * 0.35, p.y - r * 0.4, r * 0.05, p.x, p.y, r);
    gr.addColorStop(0, hi);
    gr.addColorStop(0.35, md);
    gr.addColorStop(1, dk);
    g.fillStyle = gr;
    g.beginPath();
    g.arc(p.x, p.y, r, 0, Math.PI * 2);
    g.fill();
    if (p.z < -0.05) {
      g.fillStyle = 'rgba(2,12,6,0.45)';
      g.fill();
    }
    // 金屬反光
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.beginPath();
    g.ellipse(p.x - r * 0.38, p.y - r * 0.42, r * 0.18, r * 0.11, -0.6, 0, Math.PI * 2);
    g.fill();
    if (litAmt > 0) {
      g.fillStyle = rgb(hexRgb(pal[b.kind % pal.length]), 0.7 * litAmt);
      g.beginPath();
      g.arc(p.x + r * 0.42, p.y + r * 0.3, r * 0.12, 0, Math.PI * 2);
      g.fill();
    }
  }

  _drawOrnament(g, o, t) {
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    let dy = 0, sc = 1;
    const ap = this.appear.get(o.id);
    if (ap != null && this.motion !== 'reduced') {
      const u = clamp01((t - ap) / 750);
      dy = -(1 - easeOutBounce(u)) * o.size * 0.9;
      sc = 0.6 + 0.4 * Math.min(1, u * 1.6);
      if (u >= 1) this.appear.delete(o.id);
    }
    const cx = o.px, top = o.py + dy;
    const w = o.w * sc, h = o.h * sc;
    const x = cx - w / 2, y = top + o.capH;
    // 掛繩
    g.strokeStyle = 'rgba(232,206,140,0.85)';
    g.lineWidth = Math.max(1, o.size * 0.025);
    g.beginPath();
    g.moveTo(cx, top - o.size * 0.28);
    g.lineTo(cx, top);
    g.stroke();
    // 金屬掛蓋
    const capW = w * 0.28;
    const cg = g.createLinearGradient(cx - capW / 2, 0, cx + capW / 2, 0);
    cg.addColorStop(0, '#7a5a1c');
    cg.addColorStop(0.5, '#f3dc9a');
    cg.addColorStop(1, '#7a5a1c');
    g.fillStyle = cg;
    g.fillRect(cx - capW / 2, top, capW, o.capH + 1);
    // 金框
    const bw = Math.max(2, Math.min(w, h) * 0.09);
    const fg = g.createLinearGradient(x, y, x + w, y + h);
    fg.addColorStop(0, '#fff0c0');
    fg.addColorStop(0.45, '#c9a24a');
    fg.addColorStop(1, '#6e4c14');
    g.fillStyle = fg;
    roundRect(g, x, y, w, h, bw * 1.2);
    g.fill();
    const th = this.thumbs.get(o.id);
    const ix = x + bw, iy = y + bw, iw = w - 2 * bw, ih = h - 2 * bw;
    if (th) {
      g.save();
      roundRect(g, ix, iy, iw, ih, bw * 0.6);
      g.clip();
      const k = Math.max(iw / th.width, ih / th.height);
      g.drawImage(th, ix + (iw - th.width * k) / 2, iy + (ih - th.height * k) / 2, th.width * k, th.height * k);
      g.restore();
    } else {
      g.fillStyle = '#f4ead2';
      g.fillRect(ix, iy, iw, ih);
    }
    if (o.z < -0.04) {
      g.fillStyle = 'rgba(2,14,8,0.5)';
      roundRect(g, x, y, w, h, bw * 1.2);
      g.fill();
    }
    o.x = x; o.y = y; o.w = w; o.h = h; // 點選區域與畫面一致
  }

  _drawStar(g, cam, sl, t) {
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const c0 = project(0, STAR_CY, 0, cam);
    if (sl > 0) {
      g.globalCompositeOperation = 'lighter';
      const spr = this._halo(this.state.lightMode === 'snow' ? '#dff1ff' : '#ffd77a');
      const s = TREE.starR * cam.S * (3.2 + 0.6 * sl);
      g.globalAlpha = 0.9 * sl;
      g.drawImage(spr, c0.x - s, c0.y - s, s * 2, s * 2);
      if (this.motion !== 'reduced') {
        const rot = t / 9000;
        g.strokeStyle = `rgba(255,235,180,${0.18 * sl})`;
        g.lineWidth = 2;
        for (let i = 0; i < 8; i++) {
          const a = rot + (i * Math.PI) / 4;
          const r1 = TREE.starR * cam.S * 1.3, r2 = TREE.starR * cam.S * (2.6 + (i % 2) * 0.9);
          g.beginPath();
          g.moveTo(c0.x + Math.cos(a) * r1, c0.y + Math.sin(a) * r1);
          g.lineTo(c0.x + Math.cos(a) * r2, c0.y + Math.sin(a) * r2);
          g.stroke();
        }
      }
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    }
    const faces = this.star.faces.map((f) => {
      const w = f.v.map((v) => starVertexWorld(v, cam.yaw));
      const p = w.map((q) => project(q.x, q.y, q.z, cam));
      const ux = w[1].x - w[0].x, uy = w[1].y - w[0].y, uz = w[1].z - w[0].z;
      const vx = w[2].x - w[0].x, vy = w[2].y - w[0].y, vz = w[2].z - w[0].z;
      let n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const cx = w.reduce((s, q) => s + q.x, 0) / w.length;
      const cy = w.reduce((s, q) => s + q.y, 0) / w.length - STAR_CY;
      const cz = w.reduce((s, q) => s + q.z, 0) / w.length;
      if (n[0] * cx + n[1] * cy + n[2] * cz < 0) n = [-n[0], -n[1], -n[2]];
      n = norm3(n);
      const z = p.reduce((s, q) => s + q.z, 0) / p.length;
      return { p, n, z, kind: f.kind };
    });
    faces.sort((a, b) => a.z - b.z);
    const dark = [110, 72, 12], bright = [255, 228, 150], hot = [255, 250, 225];
    g.lineJoin = 'round';
    for (const f of faces) {
      const lam = clamp01(f.n[0] * L[0] + f.n[1] * L[1] + f.n[2] * L[2]);
      let c = mix(dark, bright, 0.2 + 0.8 * lam);
      if (f.kind === 'side') c = mix(c, dark, 0.25);
      c = mix(c, hot, 0.55 * sl);
      g.fillStyle = rgb(c, 1);
      g.strokeStyle = rgb(mix(dark, [40, 22, 2], 0.5), 0.9);
      g.lineWidth = Math.max(0.8, cam.S * 0.0016);
      g.beginPath();
      g.moveTo(f.p[0].x, f.p[0].y);
      for (let i = 1; i < f.p.length; i++) g.lineTo(f.p[i].x, f.p[i].y);
      g.closePath();
      g.fill();
      g.stroke();
    }
  }

  _drawGifts(g, cam, litAmt) {
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    for (const gf of GIFTS) {
      const p = project(gf.x, TREE.groundY + 0.015, 0.22, cam);
      const S = cam.S * p.f;
      const w = gf.w * S, h = gf.h * S, tp = w * 0.2, sd = w * 0.14;
      const x = p.x - w / 2, y = p.y - h;
      const col = hexRgb(gf.col), rib = hexRgb(gf.rib);
      // 紙雕投影
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(x + 4, y + 5, w + sd, h);
      // 側面、頂面、正面
      g.fillStyle = rgb(mix(col, [0, 0, 0], 0.35));
      g.beginPath();
      g.moveTo(x + w, y); g.lineTo(x + w + sd, y - tp); g.lineTo(x + w + sd, y + h - tp); g.lineTo(x + w, y + h);
      g.fill();
      g.fillStyle = rgb(mix(col, [255, 255, 255], 0.18));
      g.beginPath();
      g.moveTo(x, y); g.lineTo(x + sd, y - tp); g.lineTo(x + w + sd, y - tp); g.lineTo(x + w, y);
      g.fill();
      g.fillStyle = rgb(col);
      g.fillRect(x, y, w, h);
      // 紙紋
      g.save();
      g.beginPath();
      g.rect(x, y, w, h);
      g.clip();
      g.fillStyle = rgb(mix(col, [255, 255, 255], 0.3), 0.35);
      if (gf.pat === 'dots') {
        for (let yy = y + h * 0.15; yy < y + h; yy += h * 0.25)
          for (let xx = x + w * 0.1; xx < x + w; xx += w * 0.18) {
            g.beginPath();
            g.arc(xx, yy, Math.max(1, w * 0.025), 0, Math.PI * 2);
            g.fill();
          }
      } else if (gf.pat === 'stripe') {
        for (let xx = x - h; xx < x + w; xx += w * 0.16) {
          g.beginPath();
          g.moveTo(xx, y + h); g.lineTo(xx + h, y); g.lineTo(xx + h + w * 0.05, y); g.lineTo(xx + w * 0.05, y + h);
          g.fill();
        }
      } else {
        for (let i = 0; i < 4; i++) smallStar(g, x + w * (0.18 + 0.22 * i), y + h * (0.3 + 0.35 * (i % 2)), w * 0.05);
      }
      g.restore();
      // 緞帶
      g.fillStyle = rgb(rib);
      g.fillRect(p.x - w * 0.07, y, w * 0.14, h);
      g.fillRect(x, y + h * 0.42, w, h * 0.13);
      g.fillStyle = rgb(mix(rib, [255, 255, 255], 0.2));
      g.beginPath();
      g.moveTo(p.x - w * 0.07, y); g.lineTo(p.x - w * 0.07 + sd, y - tp); g.lineTo(p.x + w * 0.07 + sd, y - tp); g.lineTo(p.x + w * 0.07, y);
      g.fill();
      // 蝴蝶結
      const bx = p.x + sd / 2, by = y - tp / 2;
      g.fillStyle = rgb(rib);
      g.strokeStyle = rgb(mix(rib, [0, 0, 0], 0.35));
      g.lineWidth = 1;
      for (const s of [-1, 1]) {
        g.beginPath();
        g.ellipse(bx + s * w * 0.12, by - w * 0.05, w * 0.13, w * 0.07, s * -0.5, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      }
      g.beginPath();
      g.arc(bx, by - w * 0.02, w * 0.045, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      if (litAmt > 0) {
        g.fillStyle = `rgba(255,210,140,${0.12 * litAmt})`;
        g.fillRect(x, y, w, h * 0.4);
      }
    }
  }
}

function roundRect(g, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function smallStar(g, cx, cy, r) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  g.closePath();
  g.fill();
}
