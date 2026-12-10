// 投影端：只顯示樹、目前這張作品、倒數數字與點選放大。所有指令來自主持台。
import { Stage } from './stage.js?v=card-nav-1';
import { createState, cardVisible, countdownSeconds, hungCardPosition } from './core.js?v=card-nav-1';
import { fitLayout } from './tree.js';
import { loadState, getImage, openChannel } from './store.js';
import { blobToBitmap, renderRotated, rotatedURL } from './images.js';
import { keyToCommand } from './keys.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#stage');
const cardEl = $('#card');
const cardImg = cardEl.querySelector('img');
const cdEl = $('#countdown');
const zoomEl = $('#zoom');
const zoomImg = zoomEl.querySelector('img');
const zoomPrev = $('#zoomPrev');
const zoomNext = $('#zoomNext');
const zoomClose = $('#zoomClose');
const zoomPosition = $('#zoomPosition');
let zoomRequest = 0;
let pendingZoomId = null;

const bitmaps = new Map(); // id → ImageBitmap
const thumbRot = new Map(); // id → 縮圖使用的角度
const urls = new Map(); // `${id}:${rot}` → object URL
let state = null;
let shownCardId = null;
let flightLockUntil = 0;
let lastCd = 0;

const stage = new Stage(canvas, { onTap: (id) => (id ? openZoom(id) : closeZoom()) });
// Draw the empty tree even if there is no host tab or saved activity yet.
stage.setState(createState());
stage.start();

let chain = Promise.resolve();
let ch = null;
try {
  ch = openChannel((m) => {
    if (m.type === 'state' && m.state) apply(m.state);
  });
} catch (e) {
  console.warn('Projector channel unavailable', e);
}
const beat = () => ch?.postMessage({ type: 'projector', w: innerWidth, h: innerHeight });
const sync = () => {
  ch?.postMessage({ type: 'hello', from: 'projector' });
  beat();
  // A phone may suspend the host on tab switch. Read its last saved state too.
  loadState().then((saved) => {
    if (saved && (!state || saved.rev > state.rev)) apply(saved);
  }).catch((e) => console.warn('Projector saved state unavailable', e));
};
sync();
setInterval(beat, 2000);
addEventListener('pageshow', (e) => { if (e.persisted) sync(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') sync();
});
addEventListener('pagehide', () => ch?.postMessage({ type: 'projector-closed' }));

function apply(s) {
  chain = chain.then(() => applyNow(s)).catch((e) => console.error(e));
}

async function applyNow(s) {
  if (state && s.rev < state.rev) return;
  const prev = state;
  await ensureImages(s);
  const newly = prev ? s.hung.filter((id) => !prev.hung.includes(id)) : [];
  const fly = newly.length === 1 && shownCardId === newly[0] && !cardEl.hidden && zoomEl.hidden && s.motion !== 'reduced';
  if (fly) stage.hide(newly[0]);
  state = s;
  stage.setState(s);
  document.body.classList.toggle('reduced', s.motion === 'reduced');
  if ((zoomEl.dataset.id && !s.hung.includes(zoomEl.dataset.id)) ||
      (pendingZoomId && !s.hung.includes(pendingZoomId))) closeZoom();
  else if (!zoomEl.hidden) updateZoomControls();
  if (fly) flyToTree(newly[0]);
  await updateCard();
}

async function ensureImages(s) {
  const ids = new Set(s.works.map((w) => w.id));
  for (const id of [...bitmaps.keys()]) {
    if (!ids.has(id)) {
      bitmaps.delete(id);
      thumbRot.delete(id);
    }
  }
  for (const [k, u] of [...urls]) {
    if (!ids.has(k.split(':')[0])) {
      URL.revokeObjectURL(u);
      urls.delete(k);
    }
  }
  for (const w of s.works) {
    if (!bitmaps.has(w.id)) {
      const rec = await getImage(w.id);
      if (!rec) continue;
      bitmaps.set(w.id, await blobToBitmap(rec.blob));
    }
    if (thumbRot.get(w.id) !== w.rot) {
      stage.setThumb(w.id, renderRotated(bitmaps.get(w.id), w.rot, 220));
      thumbRot.set(w.id, w.rot);
    }
  }
}

async function displayURL(id) {
  const w = state.works.find((x) => x.id === id);
  const bm = bitmaps.get(id);
  if (!w || !bm) return null;
  const key = `${id}:${w.rot}`;
  if (!urls.has(key)) urls.set(key, await rotatedURL(bm, w.rot));
  return urls.get(key);
}

function positionCard() {
  const { width, height } = canvas.getBoundingClientRect();
  const r = fitLayout(width, height, true).card;
  const bounds = { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' };
  Object.assign(cardEl.style, bounds);
  Object.assign(zoomEl.style, bounds);
}
addEventListener('resize', positionCard);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function updateCard() {
  const want = cardVisible(state) ? state.currentId : null;
  if (want === shownCardId) return;
  shownCardId = want;
  if (!want) {
    cardEl.hidden = true;
    cardImg.removeAttribute('data-id');
    return;
  }
  const wait = flightLockUntil - performance.now();
  if (wait > 0) await sleep(wait);
  const url = await displayURL(want);
  if (shownCardId !== want || !url) return;
  positionCard();
  cardImg.src = url;
  cardImg.dataset.id = want;
  cardEl.hidden = false;
  if (state.motion !== 'reduced') {
    cardEl.classList.add('enter');
    requestAnimationFrame(() => requestAnimationFrame(() => cardEl.classList.remove('enter')));
  }
}

/** 卡片從側邊縮成掛飾、落到樹上 */
function flyToTree(id) {
  const r = cardImg.getBoundingClientRect();
  const src = cardImg.src;
  cardEl.hidden = true;
  shownCardId = null;
  const yaw = stage.faceOrnament(id, 1150);
  const tgt = stage.ornamentScreenAt(id, yaw);
  if (!tgt || r.width < 2) {
    stage.reveal(id);
    return;
  }
  const fl = document.createElement('div');
  fl.className = 'flyer';
  fl.style.width = r.width + 'px';
  fl.style.height = r.height + 'px';
  const im = document.createElement('img');
  im.src = src;
  im.alt = '';
  fl.append(im);
  document.body.append(fl);
  const sx = tgt.w / r.width, sy = tgt.h / r.height;
  const mx = r.left + (tgt.x - r.left) * 0.55;
  const my = Math.min(r.top, tgt.y) - innerHeight * 0.06;
  const ms = Math.max(sx, 0.28);
  const anim = fl.animate(
    [
      { transform: `translate(${r.left}px, ${r.top}px) scale(1, 1)`, borderRadius: '6px' },
      { offset: 0.5, transform: `translate(${mx}px, ${my}px) scale(${ms}, ${ms * (sy / sx)})`, borderRadius: '10px' },
      { transform: `translate(${tgt.x}px, ${tgt.y}px) scale(${sx}, ${sy})`, borderRadius: '4px' },
    ],
    { duration: 1300, easing: 'cubic-bezier(.45,0,.25,1)', fill: 'forwards' }
  );
  flightLockUntil = performance.now() + 1100;
  const done = () => {
    fl.remove();
    stage.reveal(id);
  };
  anim.finished.then(done, done);
}

function updateZoomControls() {
  if (!zoomPosition || !zoomPrev || !zoomNext) return;
  const pos = hungCardPosition(state.hung, zoomEl.dataset.id);
  zoomPosition.textContent = (pos.index + 1) + ' / ' + pos.total;
  zoomPrev.setAttribute('aria-disabled', String(!pos.prevId));
  zoomNext.setAttribute('aria-disabled', String(!pos.nextId));
}

async function openZoom(id) {
  if (!state?.hung.includes(id)) return;
  const ticket = ++zoomRequest;
  pendingZoomId = id;
  let url;
  try {
    url = await displayURL(id);
  } catch (e) {
    console.warn('Unable to show the selected ornament', e);
  }
  if (ticket !== zoomRequest) return;
  pendingZoomId = null;
  if (!url || !state.hung.includes(id)) return;
  const firstOpen = zoomEl.hidden;
  zoomImg.src = url;
  zoomEl.dataset.id = id;
  positionCard();
  stage.setGalleryOpen(true);
  document.body.classList.add('gallery-open');
  zoomEl.hidden = false;
  updateZoomControls();
  if (firstOpen) zoomClose?.focus({ preventScroll: true });
}

function stepZoom(dir) {
  if (zoomEl.hidden) return;
  const pos = hungCardPosition(state.hung, pendingZoomId || zoomEl.dataset.id);
  const id = dir < 0 ? pos.prevId : pos.nextId;
  if (id) openZoom(id);
}

function closeZoom() {
  zoomRequest++;
  pendingZoomId = null;
  if (zoomEl.hidden) return;
  zoomEl.hidden = true;
  delete zoomEl.dataset.id;
  zoomImg.removeAttribute('src');
  stage.setGalleryOpen(false);
  document.body.classList.remove('gallery-open');
}

zoomPrev?.addEventListener('click', () => stepZoom(-1));
zoomNext?.addEventListener('click', () => stepZoom(1));
zoomClose?.addEventListener('click', closeZoom);

// 倒數數字
function tick() {
  requestAnimationFrame(tick);
  const n = countdownSeconds(state, Date.now());
  if (n !== lastCd) {
    lastCd = n;
    cdEl.hidden = n === 0;
    if (n) {
      cdEl.textContent = String(n);
      cdEl.classList.remove('tick');
      void cdEl.offsetWidth;
      cdEl.classList.add('tick');
    }
  }
}
tick();

// 全螢幕與按鍵轉送
function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => {});
}
canvas.addEventListener('dblclick', toggleFullscreen);
addEventListener('keydown', (e) => {
  if (e.key === 'f' || e.key === 'F') return toggleFullscreen();
  if (!zoomEl.hidden) {
    if (e.key === 'Escape' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      if (e.key === 'Escape') closeZoom();
      else stepZoom(e.key === 'ArrowLeft' ? -1 : 1);
    }
    return;
  }
  const cmd = keyToCommand(e);
  if (cmd) {
    e.preventDefault();
    ch?.postMessage({ type: 'command', cmd });
  }
});

// 一段時間不動就隱藏游標
let idleT;
addEventListener('pointermove', () => {
  document.body.classList.remove('idle');
  clearTimeout(idleT);
  idleT = setTimeout(() => document.body.classList.add('idle'), 2500);
});

// 給自動化驗收腳本讀取的狀態（不顯示在畫面上）
window.__afc = {
  stage,
  get state() { return state; },
  cardId: () => (cardEl.hidden ? null : cardImg.dataset.id || null),
  zoomedId: () => (zoomEl.hidden ? null : zoomEl.dataset.id || null),
  countdown: () => (cdEl.hidden ? 0 : Number(cdEl.textContent)),
};
