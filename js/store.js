// 本機來源：IndexedDB 儲存活動狀態與圖片，BroadcastChannel 同步主持與投影兩個視窗。
// 全部留在這台電腦的瀏覽器裡，不上傳任何外部服務。

const DB_NAME = 'a-festive-christmas';
const DB_VER = 1;
export const CHANNEL = 'a-festive-christmas';

let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
        if (!d.objectStoreNames.contains('images')) d.createObjectStore('images');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const os = t.objectStore(store);
    let result;
    const r = fn(os);
    if (r && 'onsuccess' in r) r.onsuccess = () => (result = r.result);
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('IndexedDB 交易中止'));
  });
}

export const saveState = (s) => tx('kv', 'readwrite', (os) => os.put(s, 'state'));
export const loadState = () => tx('kv', 'readonly', (os) => os.get('state'));
/** rec = { blob, w, h } */
export const putImage = (id, rec) => tx('images', 'readwrite', (os) => os.put(rec, id));
export const getImage = (id) => tx('images', 'readonly', (os) => os.get(id));
export const deleteImage = (id) => tx('images', 'readwrite', (os) => os.delete(id));
export const clearImages = () => tx('images', 'readwrite', (os) => os.clear());

export function openChannel(onMessage) {
  const ch = new BroadcastChannel(CHANNEL);
  if (onMessage) ch.onmessage = (e) => onMessage(e.data || {});
  return ch;
}
