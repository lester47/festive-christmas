// A Festive Christmas — 立體樹的幾何、投影、版面與燈光時序（純函式，可在 Node 測試）
// 座標：樹軸在 x = z = 0，y 向上；枝葉從 y = 0（底）到 y = 1（樹梢）。z > 0 朝向觀眾。

export const TREE = {
  tiers: 7,
  baseR: 0.44,
  trunkBottom: -0.1,
  starR: 0.085, // 五芒星外半徑
  starInner: 0.036,
  starDepth: 0.034, // 星面中心凸起厚度
  starRim: 0.011, // 星緣厚度
  pitch: 0.11, // 相機略為俯視
  D: 3.4, // 透視距離
  pivotY: 0.5,
  groundY: -0.16,
};
export const STAR_CY = 1.0 + TREE.starR * 0.8;
export const GOLDEN = 2.399963229728653;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function coneR(y) {
  const t = clamp01(y);
  return TREE.baseR * Math.pow(1 - t, 0.92);
}

/** 分層樹冠半徑：每層底部外擴，形成有層次的枝葉輪廓 */
export function radiusAt(y) {
  if (y < 0 || y > 1) return 0;
  const u = y * TREE.tiers;
  const frac = u - Math.floor(u);
  const flare = 0.8 + 0.2 * Math.pow(1 - frac, 1.6);
  return coneR(y) * flare;
}

/** 針葉簇（有厚度：多數分布在外殼，部分在內層） */
export function generateTufts(count = 1500, seed = 7) {
  const rnd = mulberry32(seed);
  const out = [];
  let guard = 0;
  while (out.length < count && guard++ < count * 20) {
    const y = 0.015 + rnd() * 0.975;
    const R = radiusAt(y);
    if (rnd() * TREE.baseR > R + 0.03) continue; // 密度與半徑成正比
    const a = rnd() * Math.PI * 2;
    const depth = 0.55 + 0.45 * Math.sqrt(rnd());
    out.push({
      y,
      a,
      r: R * depth,
      depth,
      size: 0.035 + (0.05 + 0.03 * rnd()) * Math.min(1, 0.35 + R / TREE.baseR),
      tone: rnd(),
      variant: rnd() < 0.5 ? 0 : 1,
    });
  }
  return out;
}

/** 燈泡：每顆不同週期、不同起始相位 */
export function generateBulbs(count = 96, seed = 11, colors = 6) {
  const rnd = mulberry32(seed);
  const out = [];
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const y = 0.94 - 0.88 * Math.sqrt(t);
    const a = i * GOLDEN + (rnd() - 0.5) * 0.3;
    out.push({
      i,
      y,
      a,
      r: radiusAt(y) * 0.97 + 0.006,
      period: 2600 + rnd() * 5400 + i * 3.7, // ms，確保彼此不同
      phase: rnd() * Math.PI * 2,
      color: Math.floor(rnd() * colors),
    });
  }
  return out;
}

/** 金屬吊飾球 */
export function generateBaubles(count = 22, seed = 23) {
  const rnd = mulberry32(seed);
  const out = [];
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const y = 0.86 - 0.78 * Math.sqrt(t);
    out.push({ y, a: i * GOLDEN + GOLDEN / 2 + 0.4, r: radiusAt(y) * 0.98 + 0.012, kind: Math.floor(rnd() * 4), size: 0.022 + rnd() * 0.01 });
  }
  return out;
}

/** 香檳金緞帶螺旋 */
export function ribbonPath(n = 220, wraps = 3.2) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const y = 0.9 - t * 0.84;
    pts.push({ y, a: t * wraps * Math.PI * 2 + 0.9, r: coneR(y) * 0.92 + 0.012 });
  }
  return pts;
}

/** 作品掛飾的位置：依作品順序由上而下、以黃金角分散，不互相重疊 */
export function ornamentSlots(n) {
  const m = Math.max(10, n | 0);
  const size = Math.max(0.045, Math.min(0.085, 0.085 * Math.sqrt(10 / m)));
  const out = [];
  for (let k = 0; k < m; k++) {
    const y = 0.84 - (0.74 * (k + 0.5)) / m;
    const a = k * GOLDEN + 0.6;
    out.push({ k, y, a, r: radiusAt(y) * 0.98 + 0.02, size });
  }
  return out;
}

/** 掛飾旁邊那盞「分享燈」 */
export function shareBulbPos(slot) {
  const da = 0.06 / Math.max(slot.r, 0.06);
  const y = slot.y + 0.01;
  return { y, a: slot.a + da, r: radiusAt(y) * 0.97 + 0.014 };
}

// ---------- 投影 ----------

export function rotY(r, a, yaw) {
  const th = a + yaw;
  return { x: r * Math.cos(th), z: r * Math.sin(th) };
}

/** 世界座標 → 螢幕座標。cam = { cx, cy, S, yaw } ，cy 為 pivotY 的螢幕高度 */
export function project(x, y, z, cam) {
  const p = TREE.pitch;
  const yc = y - TREE.pivotY;
  const cp = Math.cos(p),
    sp = Math.sin(p);
  const y2 = yc * cp - z * sp;
  const z2 = yc * sp + z * cp;
  const f = TREE.D / (TREE.D - z2);
  return { x: cam.cx + x * f * cam.S, y: cam.cy - y2 * f * cam.S, z: z2, f };
}

export function projectCyl(r, a, y, cam) {
  const q = rotY(r, a, cam.yaw);
  return project(q.x, y, q.z, cam);
}

// ---------- 五芒星（有厚度、與樹同軸旋轉） ----------

/** 星形網格（本地座標，星心在原點、面向 +z） */
export function starMesh() {
  const { starR: R, starInner: r, starDepth: d, starRim: rim } = TREE;
  const ring = [];
  for (let i = 0; i < 10; i++) {
    const ang = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? R : r;
    ring.push([Math.cos(ang) * rr, -Math.sin(ang) * rr]); // 第 0 點朝上
  }
  const faces = [];
  for (let i = 0; i < 10; i++) {
    const j = (i + 1) % 10;
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[j];
    faces.push({ kind: 'front', v: [[0, 0, d], [x1, y1, rim], [x2, y2, rim]] });
    faces.push({ kind: 'back', v: [[0, 0, -d], [x2, y2, -rim], [x1, y1, -rim]] });
    faces.push({ kind: 'side', v: [[x1, y1, rim], [x1, y1, -rim], [x2, y2, -rim], [x2, y2, rim]] });
  }
  return { ring, faces };
}

/** 把星的本地頂點轉到世界座標：繞 y 軸以 yaw 旋轉（與樹相同），再平移到樹頂 */
export function starVertexWorld(v, yaw) {
  const [x, y, z] = v;
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  // 與 rotY 相同慣例：本地 +z 為 a = π/2 方向
  return { x: x * c - z * s, y: STAR_CY + y, z: x * s + z * c };
}

export function starBounds(cam) {
  const { faces } = starMesh();
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const f of faces)
    for (const v of f.v) {
      const w = starVertexWorld(v, cam.yaw);
      const p = project(w.x, w.y, w.z, cam);
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
  return { minX, minY, maxX, maxY };
}

// ---------- 版面：樹冠與樹頂完整入鏡，大卡在側邊 ----------

export function cardRegion(W, H) {
  const portrait = W / H < 0.9;
  return portrait
    ? { card: { x: W * 0.06, y: H * 0.03, w: W * 0.88, h: H * 0.37 }, tree: { x: 0, y: H * 0.4, w: W, h: H * 0.6 } }
    : { card: { x: W * 0.05, y: H * 0.09, w: W * 0.39, h: H * 0.82 }, tree: { x: W * 0.44, y: 0, w: W * 0.56, h: H } };
}

export function fitLayout(W, H, withCard) {
  const reg = withCard ? cardRegion(W, H) : { card: null, tree: { x: 0, y: 0, w: W, h: H } };
  const t = reg.tree;
  const mY = Math.max(12, t.h * 0.05);
  const mX = Math.max(8, t.w * 0.05);
  const halfW = TREE.baseR + 0.2; // 含禮物盒
  const top = STAR_CY + TREE.starR + 0.03;
  const bottom = TREE.groundY;
  let S = Math.min((t.h - 2 * mY) / ((top - bottom) * 1.08), (t.w - 2 * mX) / (2 * halfW * 1.12));
  // 以實際透視投影校正，讓樹頂到地面剛好置中於可用區域
  let cam = { cx: t.x + t.w / 2, cy: 0, S, yaw: 0 };
  const yTop = project(0, top, 0, cam).y;
  const yBot = project(0, bottom, halfW * 0.6, cam).y;
  const span = yBot - yTop;
  const k = Math.min(1, (t.h - 2 * mY) / span);
  S *= k;
  cam = { cx: t.x + t.w / 2, cy: 0, S, yaw: 0 };
  const a = project(0, top, 0, cam).y;
  const b = project(0, bottom, halfW * 0.6, cam).y;
  cam.cy = t.y + t.h / 2 - (a + b) / 2;
  return { cx: cam.cx, cy: cam.cy, S, card: reg.card, tree: t };
}

/** 點選測試：回傳在 (px,py) 下最靠近觀眾的掛飾 id */
export function hitTest(rects, px, py, pad = 6) {
  let best = null;
  for (const r of rects) {
    if (px >= r.x - pad && px <= r.x + r.w + pad && py >= r.y - pad && py <= r.y + r.h + pad) {
      if (!best || r.z > best.z) best = r;
    }
  }
  return best ? best.id : null;
}

// ---------- 燈光時序 ----------

export const STAR_RAMP = 600; // 零秒起星星 0.6 秒內亮起
export const CASCADE_START = 750; // 星亮後才開始往下點燈
export const CASCADE_SPAN = 2600;
export const BULB_RAMP = 350;

export const PALETTES = {
  warm: ['#ffd27a', '#ffbe55', '#ffe2a6', '#ffc86b', '#ffb042', '#fff0c8'],
  candy: ['#ff4f6d', '#4fd67a', '#4fa8ff', '#ffd84f', '#c77dff', '#ff9a3c'],
  snow: ['#e8f6ff', '#bfe3ff', '#9fd0ff', '#ffffff', '#d6ecff', '#a8c8ff'],
};

export function starLevel(now, start) {
  if (start == null) return 0;
  return clamp01((now - start) / STAR_RAMP);
}

/** 燈泡由樹頂往下依序亮起的時間（相對點燈起點） */
export function bulbOnAt(y) {
  return CASCADE_START + (1 - clamp01(y)) * CASCADE_SPAN;
}

/** 輕柔模式：慢速正弦、亮暗差明顯（0.08..1）；常亮與減少動態：恆亮 */
export function twinkle(bulb, now, motion) {
  if (motion !== 'soft') return 1;
  const v = 0.5 + 0.5 * Math.sin((2 * Math.PI * now) / bulb.period + bulb.phase);
  return 0.08 + 0.92 * v * v;
}

export function bulbLevel(bulb, now, start, motion) {
  if (start == null) return 0;
  const t = now - start - bulbOnAt(bulb.y);
  if (t <= 0) return 0;
  return clamp01(t / BULB_RAMP) * twinkle(bulb, now, motion);
}

/** 分享燈：掛上就亮；點燈完成後與其他燈一起閃爍 */
export function shareLevel(bulb, now, start, motion, appearAt) {
  const fade = appearAt == null ? 1 : clamp01((now - appearAt) / 500);
  if (start == null || now - start < bulbOnAt(bulb.y) + BULB_RAMP) {
    const breathe = motion === 'soft' ? 0.85 + 0.15 * Math.sin((2 * Math.PI * now) / bulb.period + bulb.phase) : 1;
    return fade * breathe;
  }
  return fade * twinkle(bulb, now, motion);
}
