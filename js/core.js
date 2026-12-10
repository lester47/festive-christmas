// A Festive Christmas — 活動狀態核心（純函式，瀏覽器與 Node 測試共用）
// 主持台是唯一寫入者；每次有效變更 rev + 1，再存入 IndexedDB 並廣播給投影端。

export const LIGHT_MODES = ['warm', 'candy', 'snow'];
export const MOTION_MODES = ['soft', 'steady', 'reduced'];
export const COUNTDOWN_MS = 5000;
export const MAX_WORKS = 60;
export const BACKUP_FORMAT = 'a-festive-christmas/backup';

export function createState(prev) {
  return {
    version: 1,
    rev: prev ? prev.rev + 1 : 0,
    phase: 'prep', // prep | sharing | lit
    works: [], // [{ id, name, w, h, rot }]，陣列順序即分享順序
    currentId: null, // 目前投影中的作品
    hung: [], // 已掛上的作品 id（依掛上順序）
    skipped: [],
    history: [], // [{ type: 'hang' | 'skip', id, wasSkipped }]，供「復原上一張」
    countdown: null, // { startedAt, endsAt, prevLitAt }
    litAt: null, // 點燈起始時間（倒數歸零那一刻）
    lightMode: prev ? prev.lightMode : 'warm',
    motion: prev ? prev.motion : 'soft',
  };
}

const isPending = (s, id) => !s.hung.includes(id) && !s.skipped.includes(id);

/** 從 afterId 之後（循環）找下一張尚未掛、未跳過的作品 */
export function nextPending(s, afterId) {
  const n = s.works.length;
  if (!n) return null;
  const idx = afterId == null ? -1 : s.works.findIndex((w) => w.id === afterId);
  const start = idx + 1;
  for (let k = 0; k < n; k++) {
    const w = s.works[(start + k) % n];
    if (isPending(s, w.id)) return w.id;
  }
  return null;
}

/** 按掛上樹的順序瀏覽，不包含尚未掛上的卡片。 */
export function hungCardPosition(hung, id) {
  const index = hung.indexOf(id);
  return {
    index,
    total: hung.length,
    prevId: index > 0 ? hung[index - 1] : null,
    nextId: index >= 0 && index + 1 < hung.length ? hung[index + 1] : null,
  };
}

/** 投影端是否應顯示「目前這張」的大卡 */
export function cardVisible(s) {
  return !!(s && s.phase !== 'prep' && s.currentId && !s.hung.includes(s.currentId) && !s.countdown);
}

function bump(s, patch) {
  return { ...s, ...patch, rev: s.rev + 1 };
}

export function normRot(r) {
  return (((Math.round((Number(r) || 0) / 90) * 90) % 360) + 360) % 360;
}

/**
 * 狀態轉移。無效或不需變更的動作回傳原物件（呼叫端以 === 判斷）。
 * @param {object} s 目前狀態
 * @param {object} a 動作 { type, ... }
 * @param {number} now 毫秒時間戳
 */
export function reduce(s, a, now = Date.now()) {
  switch (a && a.type) {
    case 'addWorks': {
      const room = MAX_WORKS - s.works.length;
      const seen = new Set(s.works.map((w) => w.id));
      const add = [];
      for (const w of a.works || []) {
        if (!w || !w.id || seen.has(String(w.id)) || add.length >= room) continue;
        seen.add(String(w.id));
        add.push({ id: String(w.id), name: String(w.name || ''), w: w.w | 0, h: w.h | 0, rot: normRot(w.rot) });
      }
      if (!add.length) return s;
      const next = bump(s, { works: [...s.works, ...add] });
      if (next.phase !== 'prep' && !next.currentId) next.currentId = nextPending(next, null);
      return next;
    }
    case 'removeWork': {
      if (!s.works.some((w) => w.id === a.id)) return s;
      const next = bump(s, {
        works: s.works.filter((w) => w.id !== a.id),
        hung: s.hung.filter((id) => id !== a.id),
        skipped: s.skipped.filter((id) => id !== a.id),
        history: s.history.filter((h) => h.id !== a.id),
      });
      if (s.currentId === a.id) next.currentId = s.phase === 'prep' ? null : nextPending(next, null);
      return next;
    }
    case 'rotateWork': {
      const i = s.works.findIndex((w) => w.id === a.id);
      if (i < 0) return s;
      const works = s.works.slice();
      works[i] = { ...works[i], rot: normRot(works[i].rot + (a.delta || 90)) };
      return bump(s, { works });
    }
    case 'moveWork': {
      const i = s.works.findIndex((w) => w.id === a.id);
      if (i < 0) return s;
      const to = Math.max(0, Math.min(s.works.length - 1, a.to | 0));
      if (i === to) return s;
      const works = s.works.slice();
      const [w] = works.splice(i, 1);
      works.splice(to, 0, w);
      return bump(s, { works });
    }
    case 'startRehearsal': {
      if (!s.works.length) return s;
      const currentId = s.currentId && isPending(s, s.currentId) ? s.currentId : nextPending(s, null);
      const phase = s.phase === 'lit' ? 'lit' : 'sharing';
      if (s.phase === phase && currentId === s.currentId) return s;
      return bump(s, { phase, currentId });
    }
    case 'select': {
      if (s.phase === 'prep' || s.currentId === a.id || !s.works.some((w) => w.id === a.id)) return s;
      return bump(s, { currentId: a.id });
    }
    case 'hang': {
      // 只能掛「目前投影中」且尚未掛過的那一張 → 重按不會重複掛
      if (s.phase === 'prep' || s.countdown || !a.id || a.id !== s.currentId || s.hung.includes(a.id)) return s;
      const wasSkipped = s.skipped.includes(a.id);
      const next = bump(s, {
        hung: [...s.hung, a.id],
        skipped: s.skipped.filter((id) => id !== a.id),
        history: [...s.history, { type: 'hang', id: a.id, wasSkipped }],
      });
      next.currentId = nextPending(next, a.id);
      return next;
    }
    case 'skip': {
      if (s.phase === 'prep' || s.countdown || !a.id || a.id !== s.currentId || s.hung.includes(a.id)) return s;
      const wasSkipped = s.skipped.includes(a.id);
      const next = bump(s, {
        skipped: wasSkipped ? s.skipped : [...s.skipped, a.id],
        history: [...s.history, { type: 'skip', id: a.id, wasSkipped }],
      });
      next.currentId = nextPending(next, a.id);
      return next;
    }
    case 'undo': {
      // 只撤銷最後一個動作：最後掛上的那一張（或最後跳過的那一張）
      if (s.countdown || !s.history.length) return s;
      const last = s.history[s.history.length - 1];
      const patch = { history: s.history.slice(0, -1), currentId: last.id };
      if (last.type === 'hang') patch.hung = s.hung.filter((id) => id !== last.id);
      const sk = s.skipped.filter((id) => id !== last.id);
      // 回到「該張動作前」的跳過狀態；但它重新成為目前這張，所以不列在跳過清單
      patch.skipped = sk;
      return bump(s, patch);
    }
    case 'startCountdown': {
      if (s.countdown || !s.works.length) return s;
      return bump(s, {
        phase: s.phase === 'prep' ? 'sharing' : s.phase,
        countdown: { startedAt: now, endsAt: now + COUNTDOWN_MS, prevLitAt: s.litAt },
        litAt: null,
      });
    }
    case 'cancelCountdown': {
      if (!s.countdown) return s;
      return bump(s, { countdown: null, litAt: s.countdown.prevLitAt ?? null });
    }
    case 'finishCountdown': {
      if (!s.countdown || now < s.countdown.endsAt) return s;
      return bump(s, { countdown: null, litAt: s.countdown.endsAt, phase: 'lit' });
    }
    case 'setLightMode':
      if (!LIGHT_MODES.includes(a.mode) || a.mode === s.lightMode) return s;
      return bump(s, { lightMode: a.mode });
    case 'setMotion':
      if (!MOTION_MODES.includes(a.mode) || a.mode === s.motion) return s;
      return bump(s, { motion: a.mode });
    case 'reset':
      return createState(s);
    default:
      return s;
  }
}

/** 點燈起始時間；倒數已到但主持台尚未送出 finish 時，也能由時間推得 */
export function lightingStart(s, now) {
  if (!s) return null;
  if (s.litAt != null) return s.litAt;
  if (s.countdown && now >= s.countdown.endsAt) return s.countdown.endsAt;
  return null;
}

/** 倒數剩餘秒數（5..1），不在倒數中回傳 0 */
export function countdownSeconds(s, now) {
  if (!s || !s.countdown) return 0;
  const left = s.countdown.endsAt - now;
  return left > 0 ? Math.ceil(left / 1000) : 0;
}

export function progress(s) {
  return { hung: s.hung.length, total: s.works.length, skipped: s.skipped.length };
}

// ---------- 備份 ----------

export function makeBackup(state, images, exportedAt = Date.now()) {
  return { format: BACKUP_FORMAT, version: 1, exportedAt, state: { ...state, countdown: null }, images };
}

/** 驗證並清理備份內容；不合法時丟出中文錯誤訊息 */
export function parseBackup(obj) {
  if (!obj || obj.format !== BACKUP_FORMAT) throw new Error('這不是 A Festive Christmas 的活動備份檔。');
  if (obj.version !== 1) throw new Error('備份版本不相容。');
  const st = obj.state;
  const images = obj.images || {};
  if (!st || !Array.isArray(st.works)) throw new Error('備份內容缺少作品清單。');
  const works = [];
  for (const w of st.works.slice(0, MAX_WORKS)) {
    if (!w || typeof w.id !== 'string' || works.some((x) => x.id === w.id)) continue;
    const img = images[w.id];
    if (typeof img !== 'string' || !/^data:image\/(jpeg|png|webp);base64,/.test(img)) {
      throw new Error('備份中有作品缺少圖片資料。');
    }
    works.push({ id: w.id, name: String(w.name || ''), w: w.w | 0, h: w.h | 0, rot: normRot(w.rot) });
  }
  const ids = new Set(works.map((w) => w.id));
  const keep = (arr) => (Array.isArray(arr) ? [...new Set(arr.filter((id) => ids.has(id)))] : []);
  const hung = keep(st.hung);
  const state = {
    ...createState(),
    phase: ['prep', 'sharing', 'lit'].includes(st.phase) ? st.phase : 'prep',
    works,
    currentId: ids.has(st.currentId) ? st.currentId : null,
    hung,
    skipped: keep(st.skipped).filter((id) => !hung.includes(id)),
    history: Array.isArray(st.history)
      ? st.history
          .filter((h) => h && ids.has(h.id) && (h.type === 'hang' ? hung.includes(h.id) : h.type === 'skip'))
          .map((h) => ({ type: h.type, id: h.id, wasSkipped: !!h.wasSkipped }))
      : [],
    countdown: null, // 倒數不還原，避免重新匯入後突然點燈
    litAt: typeof st.litAt === 'number' ? st.litAt : null,
    lightMode: LIGHT_MODES.includes(st.lightMode) ? st.lightMode : 'warm',
    motion: MOTION_MODES.includes(st.motion) ? st.motion : 'soft',
    rev: typeof st.rev === 'number' ? st.rev : 0,
  };
  if (state.phase === 'lit' && state.litAt == null) state.phase = 'sharing';
  const outImages = {};
  for (const w of works) outImages[w.id] = images[w.id];
  return { state, images: outImages };
}
