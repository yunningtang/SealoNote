// 手机上的手势：长按 = 右键菜单；行可以左右滑。
import { useEffect } from '../vendor/preact.js';

let fired = 0, nativeAt = 0;
export const lastLongPress = () => fired;

export function initTouch() {
  if (typeof window === 'undefined' || !('ontouchstart' in window) || window.__ytTouch) return; window.__ytTouch = true;
  let timer = 0, sx = 0, sy = 0, tgt = null;
  const clear = () => { clearTimeout(timer); timer = 0; };
  addEventListener('touchstart', (e) => {
    clear(); if (e.touches.length !== 1) return;
    tgt = e.target; if (!tgt || !tgt.closest || tgt.closest('input,textarea,select,[contenteditable],.ctx,canvas,.no-lp')) return;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY;
    timer = setTimeout(() => {
      timer = 0; if (Date.now() - nativeAt < 700) return; // 浏览器自己已经发过 contextmenu 了（安卓）
      const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: sx, clientY: sy, view: window }); ev._lp = true;
      if (!tgt.dispatchEvent(ev)) { fired = Date.now(); try { navigator.vibrate && navigator.vibrate(8); } catch {} const sel = getSelection && getSelection(); sel && sel.removeAllRanges(); }
    }, 480);
  }, { passive: true, capture: true });
  addEventListener('touchmove', (e) => { if (!timer) return; const t = e.touches[0]; if (Math.abs(t.clientX - sx) > 10 || Math.abs(t.clientY - sy) > 10) clear(); }, { passive: true, capture: true });
  addEventListener('touchend', clear, { passive: true, capture: true }); addEventListener('touchcancel', clear, { passive: true, capture: true });
  // 长按松手后的那一下点击不算数；浏览器随后补发的 contextmenu 也不再开第二次
  addEventListener('click', (e) => { if (Date.now() - fired < 700) { e.stopPropagation(); e.preventDefault(); } }, true);
  addEventListener('contextmenu', (e) => { if (e._lp) return; if (Date.now() - fired < 1200) { e.stopPropagation(); e.preventDefault(); return; } nativeAt = Date.now(); }, true);
}

// 一行左右滑：left / right 是滑过阈值后松手做的事（没给就不能往那边滑）
export function useSwipe(ref, { left, right, leftLabel = '', rightLabel = '' }, deps = []) {
  useEffect(() => {
    const el = ref.current; if (!el || !('ontouchstart' in window)) return;
    let x0 = 0, y0 = 0, dx = 0, on = false, dead = true;
    const set = (v) => { dx = v; el.style.transform = v ? `translateX(${v}px)` : ''; el.dataset.sw = v < 0 ? 'l' : v > 0 ? 'r' : ''; el.classList.toggle('sw-go', Math.abs(v) > 76); };
    const s = (e) => { if (e.touches.length !== 1 || e.target.closest('input,textarea,[contenteditable]')) { dead = true; return; } dead = false; on = false; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; el.dataset.swl = leftLabel; el.dataset.swr = rightLabel; };
    const m = (e) => { if (dead) return; const mx = e.touches[0].clientX - x0, my = e.touches[0].clientY - y0;
      if (!on) { if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) { dead = true; return; } if (Math.abs(mx) < 12) return; on = true; el.style.transition = 'none'; }
      let v = mx; if ((v < 0 && !left) || (v > 0 && !right)) v = 0; set(Math.max(-160, Math.min(160, v))); };
    const end = () => { if (dead || !on) { dead = true; return; } dead = true; el.style.transition = 'transform .2s cubic-bezier(.2,.8,.2,1)'; const v = dx, go = Math.abs(v) > 76;
      set(0); setTimeout(() => { el.style.transition = ''; }, 220);
      if (go) setTimeout(() => (v < 0 ? left : right)(), 120); };
    el.addEventListener('touchstart', s, { passive: true }); el.addEventListener('touchmove', m, { passive: true }); el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
    return () => { el.removeEventListener('touchstart', s); el.removeEventListener('touchmove', m); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', end); };
  }, deps);
}

// 一块区域左右滑一下：翻页（上一天 / 下一天）
export function useFlick(ref, onFlick, deps = []) {
  useEffect(() => {
    const el = ref.current; if (!el || !('ontouchstart' in window)) return;
    let x0 = 0, y0 = 0, ok = false;
    const s = (e) => { ok = e.touches.length === 1 && !e.target.closest('input,textarea,[contenteditable],.todo'); if (ok) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; } };
    const end = (e) => { if (!ok) return; ok = false; const t = e.changedTouches[0], mx = t.clientX - x0, my = t.clientY - y0; if (Math.abs(mx) > 60 && Math.abs(mx) > Math.abs(my) * 1.8) onFlick(mx < 0 ? 1 : -1); };
    el.addEventListener('touchstart', s, { passive: true }); el.addEventListener('touchend', end);
    return () => { el.removeEventListener('touchstart', s); el.removeEventListener('touchend', end); };
  }, deps);
}
