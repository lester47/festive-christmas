// 主持台：唯一的狀態寫入者。存 IndexedDB、廣播給投影視窗。
import { createState, reduce, makeBackup, parseBackup, progress, countdownSeconds, lightingStart, MAX_WORKS } from './core.js';
import { loadState, saveState, putImage, getImage, deleteImage, clearImages, openChannel } from './store.js';
import { compressImage, blobToBitmap, renderRotated, blobToDataURL, dataURLToBlob } from './images.js';
import { Stage } from './stage.js';
import { keyToCommand, SHORTCUTS } from './keys.js';

const $ = (s) => document.querySelector(s);
const el = {
  projStatus: $('#projStatus'), openProj: $('#openProj'),
  fileInput: $('#fileInput'), loadDemo: $('#loadDemo'), importMsg: $('#importMsg'),
  workList: $('#workList'), emptyMsg: $('#emptyMsg'), startRehearsal: $('#startRehearsal'),
  nowImg: $('#nowImg'), nowLabel: $('#nowLabel'), progress: $('#progress'),
  hangBtn: $('#hangBtn'), skipBtn: $('#skipBtn'), undoBtn: $('#undoBtn'),
  countdownBtn: $('#countdownBtn'), cancelBtn: $('#cancelBtn'), replayBtn: $('#replayBtn'), cdLabel: $('#cdLabel'),
  lightModes: $('#lightModes'), motionModes: $('#motionModes'),
  exportBtn: $('#exportBtn'), backupInput: $('#backupInput'), resetBtn: $('#resetBtn'), backupMsg: $('#backupMsg'),
  shortcuts: $('#shortcuts'), toast: $('#toast'), preview: $('#preview'),
};

export const DEMO_FILES = Array.from({ length: 10 }, (_, i) => `card-${String(i + 1).padStart(2, '0')}.svg`);
const HANG_LOCK_MS = 1200;

let state = createState();
const thumbURLs = new Map(); // id → object URL（主持台清單用）
const thumbRot = new Map();
const bitmaps = new Map();
let lastBeat = 0;
let hangLockUntil = 0;
let cdTimer = null;
let saveChain = Promise.resolve();

const ch = openChannel(onMessage);
const preview = new Stage(el.preview, { fps: 30, dprCap: 1.5, cardAware: false });

// 載入後立刻把示範卡讀進記憶體：之後就算斷網也能匯入
const demoBlobs = Promise.all(
  DEMO_FILES.map((f) => fetch(`demo/${f}`).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(f)))))
).catch(() => null);

init();

async function init() {
  el.shortcuts.innerHTML = SHORTCUTS.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
  try {
    const saved = await loadState();
    if (saved && Array.isArray(saved.works)) state = { ...createState(), ...saved };
  } catch (e) {
    toast('無法讀取本機資料：' + e.message);
  }
  await refreshImages();
  if (state.countdown && Date.now() >= state.countdown.endsAt) commit(reduce(state, { type: 'finishCountdown' }, Date.now()));
  scheduleCountdown();
  preview.setState(state);
  preview.start();
  render();
  broadcast();
  setInterval(renderStatus, 1000);
  bindUI();
}

// ---------- 狀態 ----------

function commit(next) {
  if (next === state) return false;
  state = next;
  preview.setState(state);
  render();
  scheduleCountdown();
  const snap = state;
  saveChain = saveChain.then(() => saveState(snap)).catch((e) => toast('儲存失敗：' + e.message));
  broadcast();
  return true;
}
function dispatch(action) {
  return commit(reduce(state, action, Date.now()));
}
function broadcast() {
  ch.postMessage({ type: 'state', state });
}

function onMessage(m) {
  if (m.type === 'hello') broadcast();
  else if (m.type === 'projector') {
    lastBeat = Date.now();
    renderStatus();
  } else if (m.type === 'projector-closed') {
    lastBeat = 0;
    renderStatus();
  } else if (m.type === 'command') runCommand(m.cmd);
}

function runCommand(cmd) {
  switch (cmd) {
    case 'hang': return hang();
    case 'skip': return dispatch({ type: 'skip', id: state.currentId });
    case 'undo': return dispatch({ type: 'undo' });
    case 'countdown':
    case 'replay': return dispatch({ type: 'startCountdown' });
    case 'cancel': return dispatch({ type: 'cancelCountdown' });
    case 'motion': {
      const order = ['soft', 'steady', 'reduced'];
      return dispatch({ type: 'setMotion', mode: order[(order.indexOf(state.motion) + 1) % 3] });
    }
    default:
      if (cmd && cmd.startsWith('light:')) return dispatch({ type: 'setLightMode', mode: cmd.slice(6) });
  }
}

/** 掛上這張：核心已拒絕重複掛；這裡再加 1.2 秒防連按，避免誤掛下一張還沒讀的作品 */
function hang() {
  if (performance.now() < hangLockUntil) return false;
  const ok = dispatch({ type: 'hang', id: state.currentId });
  if (ok) {
    hangLockUntil = performance.now() + HANG_LOCK_MS;
    setTimeout(render, HANG_LOCK_MS + 20);
  }
  return ok;
}

function scheduleCountdown() {
  clearTimeout(cdTimer);
  if (state.countdown) {
    const wait = Math.max(0, state.countdown.endsAt - Date.now());
    cdTimer = setTimeout(() => dispatch({ type: 'finishCountdown' }), wait + 10);
  }
}

// ---------- 圖片 ----------

async function refreshImages() {
  const ids = new Set(state.works.map((w) => w.id));
  for (const [id, u] of [...thumbURLs]) {
    if (!ids.has(id)) {
      URL.revokeObjectURL(u);
      thumbURLs.delete(id);
      bitmaps.delete(id);
      thumbRot.delete(id);
    }
  }
  for (const w of state.works) {
    if (!thumbURLs.has(w.id)) {
      const rec = await getImage(w.id);
      if (!rec) continue;
      thumbURLs.set(w.id, URL.createObjectURL(rec.blob));
      bitmaps.set(w.id, await blobToBitmap(rec.blob));
    }
    if (bitmaps.has(w.id) && thumbRot.get(w.id) !== w.rot) {
      preview.setThumb(w.id, renderRotated(bitmaps.get(w.id), w.rot, 200));
      thumbRot.set(w.id, w.rot);
    }
  }
}

function newId() {
  const r = new Uint32Array(2);
  crypto.getRandomValues(r);
  return 'w' + Date.now().toString(36) + r[0].toString(36) + r[1].toString(36);
}

async function importFiles(files) {
  const list = [...files].filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|svg|avif)$/i.test(f.name));
  if (!list.length) return toast('沒有可匯入的圖片。');
  const room = MAX_WORKS - state.works.length;
  if (room <= 0) return toast(`最多 ${MAX_WORKS} 張作品。`);
  const take = list.slice(0, room);
  const works = [];
  let fail = 0;
  for (let i = 0; i < take.length; i++) {
    el.importMsg.textContent = `處理中… ${i + 1} / ${take.length}`;
    try {
      const { blob, w, h } = await compressImage(take[i]);
      const id = newId();
      await putImage(id, { blob, w, h });
      works.push({ id, name: take[i].name, w, h, rot: 0 });
    } catch (e) {
      fail++;
    }
  }
  dispatch({ type: 'addWorks', works });
  await refreshImages();
  render();
  broadcast();
  const skipped = list.length - take.length;
  el.importMsg.textContent =
    `已加入 ${works.length} 張` + (fail ? `，${fail} 張無法讀取（請改用 JPG／PNG）` : '') + (skipped ? `，超過上限略過 ${skipped} 張` : '') + '。';
}

async function loadDemo() {
  const blobs = await demoBlobs;
  if (!blobs) return toast('示範卡讀取失敗，請確認是從本機伺服器開啟。');
  const files = blobs.map((b, i) => new File([b], `示範卡-${String(i + 1).padStart(2, '0')}.svg`, { type: 'image/svg+xml' }));
  await importFiles(files);
}

async function removeWork(id) {
  const w = state.works.find((x) => x.id === id);
  if (!w) return;
  if (state.hung.includes(id) && !confirm('這張已經掛在樹上，確定要移除嗎？')) return;
  dispatch({ type: 'removeWork', id });
  await deleteImage(id).catch(() => {});
  await refreshImages();
}

// ---------- 備份 ----------

async function buildBackup() {
  const images = {};
  for (const w of state.works) {
    const rec = await getImage(w.id);
    if (rec) images[w.id] = await blobToDataURL(rec.blob);
  }
  return makeBackup(state, images);
}

async function exportBackup() {
  if (!state.works.length) return toast('目前沒有作品可以備份。');
  el.backupMsg.textContent = '正在打包備份…';
  const data = await buildBackup();
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `a-festive-christmas-backup-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  el.backupMsg.textContent = `已匯出 ${state.works.length} 張作品與目前進度。`;
}

async function importBackup(file) {
  let parsed;
  try {
    parsed = parseBackup(JSON.parse(await file.text()));
  } catch (e) {
    el.backupMsg.textContent = '匯入失敗：' + (e instanceof SyntaxError ? '檔案不是有效的 JSON。' : e.message);
    return;
  }
  if (state.works.length && !confirm('匯入備份會取代目前的活動內容，確定嗎？')) return;
  await clearImages();
  for (const w of parsed.state.works) {
    await putImage(w.id, { blob: dataURLToBlob(parsed.images[w.id]), w: w.w, h: w.h });
  }
  for (const u of thumbURLs.values()) URL.revokeObjectURL(u);
  thumbURLs.clear();
  bitmaps.clear();
  thumbRot.clear();
  const next = { ...parsed.state, rev: state.rev + 1 };
  state = next;
  await refreshImages();
  commit({ ...next, rev: next.rev + 1 });
  el.backupMsg.textContent = `已匯入 ${next.works.length} 張作品（已掛 ${next.hung.length} 張）。`;
}

async function resetAll() {
  if (state.works.length && !confirm('確定清空整場活動？建議先匯出備份。')) return;
  dispatch({ type: 'reset' });
  await clearImages();
  await refreshImages();
  render();
}

// ---------- 投影視窗 ----------

function openProjector() {
  const w = window.open('stage.html', 'afc-stage', 'popup=yes,width=1280,height=720');
  if (!w) toast('瀏覽器擋下了新視窗，請允許此網站開啟彈出式視窗。');
  else toast('把投影視窗拖到投影幕，在上面雙擊或按 F 進入全螢幕。');
  return w;
}
const projectorOn = () => Date.now() - lastBeat < 5000;

// ---------- 畫面 ----------

function render() {
  const s = state;
  const pr = progress(s);
  el.emptyMsg.hidden = s.works.length > 0;
  el.workList.innerHTML = s.works
    .map((w, i) => {
      const hung = s.hung.includes(w.id), skip = s.skipped.includes(w.id), cur = s.currentId === w.id && s.phase !== 'prep';
      const badge = hung ? '<span class="badge hung">已掛上</span>' : skip ? '<span class="badge skip">已跳過</span>' : cur ? '<span class="badge cur">投影中</span>' : '';
      const src = thumbURLs.get(w.id) || '';
      return `<li class="work${cur ? ' is-current' : ''}${hung ? ' is-hung' : ''}${skip ? ' is-skipped' : ''}" data-id="${esc(w.id)}">
        <span class="num">${i + 1}</span>
        <div class="thumb"><img src="${esc(src)}" alt="" class="${w.rot ? 'r' + w.rot : ''}"></div>
        <div class="meta"><span class="name" title="${esc(w.name)}">${esc(w.name || '作品 ' + (i + 1))}</span>${badge}</div>
        <div class="tools">
          ${s.phase !== 'prep' && !hung ? '<button type="button" data-act="show" title="投影這張">投影</button>' : ''}
          <button type="button" data-act="rotl" title="向左轉正" aria-label="向左轉">↺</button>
          <button type="button" data-act="rotr" title="向右轉正" aria-label="向右轉">↻</button>
          <button type="button" data-act="up" title="往前" aria-label="往前" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" data-act="down" title="往後" aria-label="往後" ${i === s.works.length - 1 ? 'disabled' : ''}>↓</button>
          <button type="button" data-act="del" title="移除" aria-label="移除">✕</button>
        </div>
      </li>`;
    })
    .join('');

  el.startRehearsal.disabled = !s.works.length;
  el.startRehearsal.textContent = s.phase === 'prep' ? '開始彩排' : '回到彩排／重新投影';

  const cur = s.works.find((w) => w.id === s.currentId);
  const curIdx = s.works.findIndex((w) => w.id === s.currentId);
  if (s.phase !== 'prep' && cur) {
    el.nowImg.src = thumbURLs.get(cur.id) || '';
    el.nowImg.className = cur.rot ? 'r' + cur.rot : '';
    el.nowImg.hidden = false;
    el.nowLabel.textContent = `第 ${curIdx + 1} 張：${cur.name || '作品'}` + (s.hung.includes(cur.id) ? '（已掛上）' : '');
  } else {
    el.nowImg.hidden = true;
    if (s.phase === 'prep') el.nowLabel.textContent = '按「開始彩排」後，在這裡主持。';
    else if (pr.hung === pr.total && pr.total) el.nowLabel.textContent = '全部作品都掛上樹了！可以開始倒數點燈。';
    else if (pr.skipped) el.nowLabel.textContent = `還有 ${pr.skipped} 張跳過的作品，可在清單按「投影」叫回。`;
    else el.nowLabel.textContent = '沒有待分享的作品。';
  }
  el.progress.textContent = `已掛 ${pr.hung} / ${pr.total}` + (pr.skipped ? `・跳過 ${pr.skipped}` : '');

  const locked = performance.now() < hangLockUntil;
  el.hangBtn.disabled = s.phase === 'prep' || !cur || s.hung.includes(cur.id) || !!s.countdown || locked;
  el.skipBtn.disabled = s.phase === 'prep' || !cur || s.hung.includes(cur.id) || !!s.countdown;
  el.undoBtn.disabled = !s.history.length || !!s.countdown;
  const lit = lightingStart(s, Date.now()) != null;
  el.countdownBtn.disabled = !s.works.length || !!s.countdown;
  el.countdownBtn.textContent = lit ? '再倒數一次' : '開始 5 秒倒數';
  el.cancelBtn.disabled = !s.countdown;
  el.replayBtn.disabled = !lit || !!s.countdown;

  for (const b of el.lightModes.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.mode === s.lightMode));
  for (const b of el.motionModes.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.mode === s.motion));
  renderCountdown();
  renderStatus();
}

function renderCountdown() {
  const n = countdownSeconds(state, Date.now());
  if (state.countdown) el.cdLabel.textContent = `倒數中… ${n}（可按「取消倒數」或 Esc）`;
  else if (state.litAt != null) el.cdLabel.textContent = '★ 已點燈！觀眾可以轉動樹、點掛飾放大作品。';
  else el.cdLabel.textContent = '';
  if (state.countdown) requestAnimationFrame(renderCountdown);
}

function renderStatus() {
  const on = projectorOn();
  el.projStatus.textContent = on ? '投影視窗：已連線' : '投影視窗：尚未開啟';
  el.projStatus.className = 'pill ' + (on ? 'on' : 'off');
  el.openProj.textContent = on ? '再開一個投影視窗' : '開啟投影視窗';
}

let toastT;
function toast(msg) {
  el.toast.textContent = msg;
  el.toast.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => (el.toast.hidden = true), 4200);
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// ---------- 事件 ----------

function bindUI() {
  el.openProj.addEventListener('click', openProjector);
  el.fileInput.addEventListener('change', async () => {
    await importFiles(el.fileInput.files);
    el.fileInput.value = '';
  });
  el.loadDemo.addEventListener('click', loadDemo);
  el.startRehearsal.addEventListener('click', () => {
    dispatch({ type: 'startRehearsal' });
    if (!projectorOn()) openProjector();
  });
  el.workList.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const id = b.closest('.work').dataset.id;
    const i = state.works.findIndex((w) => w.id === id);
    switch (b.dataset.act) {
      case 'show': dispatch({ type: 'select', id }); break;
      case 'rotl': dispatch({ type: 'rotateWork', id, delta: -90 }); await refreshImages(); break;
      case 'rotr': dispatch({ type: 'rotateWork', id, delta: 90 }); await refreshImages(); break;
      case 'up': dispatch({ type: 'moveWork', id, to: i - 1 }); break;
      case 'down': dispatch({ type: 'moveWork', id, to: i + 1 }); break;
      case 'del': await removeWork(id); break;
    }
  });
  el.hangBtn.addEventListener('click', hang);
  el.skipBtn.addEventListener('click', () => runCommand('skip'));
  el.undoBtn.addEventListener('click', () => runCommand('undo'));
  el.countdownBtn.addEventListener('click', () => runCommand('countdown'));
  el.cancelBtn.addEventListener('click', () => runCommand('cancel'));
  el.replayBtn.addEventListener('click', () => runCommand('replay'));
  el.lightModes.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-mode]');
    if (b) dispatch({ type: 'setLightMode', mode: b.dataset.mode });
  });
  el.motionModes.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-mode]');
    if (b) dispatch({ type: 'setMotion', mode: b.dataset.mode });
  });
  el.exportBtn.addEventListener('click', exportBackup);
  el.backupInput.addEventListener('change', async () => {
    const f = el.backupInput.files[0];
    el.backupInput.value = '';
    if (f) await importBackup(f);
  });
  el.resetBtn.addEventListener('click', resetAll);
  addEventListener('keydown', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    if (t && t.tagName === 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) return;
    const cmd = keyToCommand(e);
    if (cmd) {
      e.preventDefault();
      runCommand(cmd);
    }
  });
}

// 給自動化驗收腳本使用（不影響操作）
window.__afcHost = {
  get state() { return state; },
  dispatch,
  runCommand,
  buildBackup,
  projectorOn,
  preview,
};
