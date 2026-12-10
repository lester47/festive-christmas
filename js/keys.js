// 快捷鍵對照（主持台直接執行；投影視窗收到按鍵會轉送給主持台）
export const SHORTCUTS = [
  ['H／Enter', '掛上這張'],
  ['S／→', '跳過這張'],
  ['U／Ctrl+Z', '復原上一張'],
  ['L', '開始 5 秒倒數點燈'],
  ['Esc', '取消倒數'],
  ['R', '重播點燈'],
  ['1／2／3', '暖金燭光／繽紛糖果／雪夜藍白'],
  ['M', '切換動態：輕柔 → 常亮 → 減少動態'],
  ['F 或雙擊投影畫面', '投影視窗全螢幕'],
];

/** @returns {string|null} 指令名稱 */
export function keyToCommand(e) {
  const k = e.key;
  if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'Z')) return 'undo';
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  switch (k) {
    case 'h': case 'H': case 'Enter': return 'hang';
    case 's': case 'S': case 'ArrowRight': return 'skip';
    case 'u': case 'U': return 'undo';
    case 'l': case 'L': return 'countdown';
    case 'Escape': return 'cancel';
    case 'r': case 'R': return 'replay';
    case '1': return 'light:warm';
    case '2': return 'light:candy';
    case '3': return 'light:snow';
    case 'm': case 'M': return 'motion';
    default: return null;
  }
}
