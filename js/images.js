// 圖片處理：匯入時在本機壓成適合投影的 JPEG；依作品的轉正角度產生顯示圖與掛飾縮圖。

export const MAX_EDGE = 1920;
export const JPEG_QUALITY = 0.86;

function loadImg(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('無法讀取這張圖片（建議使用 JPG 或 PNG）'));
    img.src = src;
  });
}

function canvasToBlob(c, type = 'image/jpeg', q = JPEG_QUALITY) {
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('圖片壓縮失敗'))), type, q));
}

/** 讀檔 → 依 EXIF 方向（瀏覽器預設）繪製 → 長邊最多 1920px 的 JPEG */
export async function compressImage(file, maxEdge = MAX_EDGE) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImg(url);
    let w = img.naturalWidth || 1600;
    let h = img.naturalHeight || 1200;
    const k = Math.min(1, maxEdge / Math.max(w, h));
    w = Math.max(1, Math.round(w * k));
    h = Math.max(1, Math.round(h * k));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, h);
    g.drawImage(img, 0, 0, w, h);
    const blob = await canvasToBlob(c);
    return { blob, w, h };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function blobToBitmap(blob) {
  if (window.createImageBitmap) {
    try {
      return await createImageBitmap(blob);
    } catch (e) {
      /* 退回 <img> */
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    return await loadImg(url);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/** 依轉正角度把圖畫到畫布，長邊不超過 maxEdge */
export function renderRotated(src, rot, maxEdge) {
  const sw = src.width || src.naturalWidth;
  const sh = src.height || src.naturalHeight;
  const swap = rot % 180 !== 0;
  const ow = swap ? sh : sw;
  const oh = swap ? sw : sh;
  const k = Math.min(1, maxEdge / Math.max(ow, oh));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(ow * k));
  c.height = Math.max(1, Math.round(oh * k));
  const g = c.getContext('2d');
  g.translate(c.width / 2, c.height / 2);
  g.rotate((rot * Math.PI) / 180);
  const dw = sw * k,
    dh = sh * k;
  g.drawImage(src, -dw / 2, -dh / 2, dw, dh);
  return c;
}

export async function rotatedURL(src, rot, maxEdge = MAX_EDGE) {
  const c = renderRotated(src, rot, maxEdge);
  const blob = await canvasToBlob(c, 'image/jpeg', 0.9);
  return URL.createObjectURL(blob);
}

export function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}

/** 不經網路把 data URL 轉回 Blob（離線也可用） */
export function dataURLToBlob(dataURL) {
  const m = /^data:([^;,]+);base64,(.*)$/.exec(dataURL);
  if (!m) throw new Error('圖片資料格式錯誤');
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: m[1] });
}
