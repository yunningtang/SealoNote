// 沙漏：专注页的计时画面。上下两个玻璃泡里的沙量跟真实倒计时一一对应，不是循环动画。
// 沙面按重力算：玻璃翻转时沙子跟着晃到低处；下落的沙粒是一颗颗算的，暂停就不再落。
import { html, useRef, useEffect } from '../vendor/preact.js';

const V = 400, CX = 200, CY = 196;            // 画布逻辑尺寸、沙漏中心
const HB = 150, NW = 4.5, W = 90, CAPW = 70;  // 玻璃泡高度、细颈半宽、最宽处半宽、封口处半宽
const FILL = 0.64;                            // 全部的沙占一个玻璃泡的比例
const SLOPE = 0.42;                           // 沙丘的坡度（休止角）

// 玻璃泡轮廓（右半边，y 从细颈往外）：两段三次贝塞尔
const SEG = [[[NW, 0], [NW, 34], [W, 48], [W, 100]], [[W, 100], [W, 130], [CAPW + 14, HB], [CAPW, HB]]];
const bez = (p, t) => { const u = 1 - t; return [u * u * u * p[0][0] + 3 * u * u * t * p[1][0] + 3 * u * t * t * p[2][0] + t * t * t * p[3][0], u * u * u * p[0][1] + 3 * u * u * t * p[1][1] + 3 * u * t * t * p[2][1] + t * t * t * p[3][1]]; };
// 每个整数 y 处的半宽
const HW = (() => { const a = new Float32Array(HB + 1); const pts = []; SEG.forEach((s) => { for (let i = 0; i <= 240; i++) pts.push(bez(s, i / 240)); }); let j = 0; for (let y = 0; y <= HB; y++) { while (j < pts.length - 2 && pts[j + 1][1] < y) j++; const [x0, y0] = pts[j], [x1, y1] = pts[j + 1]; a[y] = y1 > y0 ? x0 + (x1 - x0) * Math.min(1, Math.max(0, (y - y0) / (y1 - y0))) : x1; } return a; })();
// 玻璃泡里的采样点：用来按面积求沙面高度
const GRID = (() => { const xs = [], ys = []; for (let y = 1.25; y < HB; y += 2.5) { const w = HW[Math.round(y)]; for (let x = -W + 1.25; x < W; x += 2.5) if (Math.abs(x) < w) { xs.push(x); ys.push(y); } } return { x: Float32Array.from(xs), y: Float32Array.from(ys), n: xs.length }; })();

let PATHS = null;
function paths() {
  if (PATHS) return PATHS;
  const bulb = (g) => { const p = new Path2D(); p.moveTo(NW, 0); p.bezierCurveTo(NW, g * 34, W, g * 48, W, g * 100); p.bezierCurveTo(W, g * 130, CAPW + 14, g * HB, CAPW, g * HB); p.lineTo(-CAPW, g * HB); p.bezierCurveTo(-(CAPW + 14), g * HB, -W, g * 130, -W, g * 100); p.bezierCurveTo(-W, g * 48, -NW, g * 34, -NW, 0); p.closePath(); return p; };
  const side = (m) => { const p = new Path2D(); p.moveTo(m * CAPW, -HB); p.bezierCurveTo(m * (CAPW + 14), -HB, m * W, -130, m * W, -100); p.bezierCurveTo(m * W, -48, m * NW, -34, m * NW, 0); p.bezierCurveTo(m * NW, 34, m * W, 48, m * W, 100); p.bezierCurveTo(m * W, 130, m * (CAPW + 14), HB, m * CAPW, HB); return p; };
  const glass = new Path2D(); const b0 = bulb(-1), b1 = bulb(1); glass.addPath(b0); glass.addPath(b1);
  const streak = (m) => { const p = new Path2D(); p.moveTo(m * 75, -120); p.bezierCurveTo(m * 82, -96, m * 79, -64, m * 55, -42); p.moveTo(m * 52, 46); p.bezierCurveTo(m * 76, 64, m * 81, 92, m * 75, 118); return p; };
  return (PATHS = { bulb: [b0, b1], glass, side: [side(1), side(-1)], streak: [streak(-1), streak(1)] });
}

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => { const x = hex(a), y = hex(b); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(',')})`; };
const PAL = {
  light: { sand: ['#e0d3bd', '#bba98c'], rest: ['#c7d1cc', '#98a8a2'], hi: '255,252,244', stroke: ['rgba(72,78,88,.38)', 'rgba(72,78,88,.15)'], body: 'rgba(132,142,156,', spec: 'rgba(255,255,255,', specA: 0.95, shade: 'rgba(40,44,52,', cap: ['#f6f3ee', '#dcd7ce'], capEdge: 'rgba(60,54,44,.2)', shadow: 'rgba(48,42,32,', glow: '232,201,148', grain: ['#cdbd9f', '#b5a385', '#e6dac5'] },
  dark: { sand: ['#d6c8ae', '#9a8d76'], rest: ['#b4c2bd', '#7a8a85'], hi: '255,248,232', stroke: ['rgba(255,255,255,.46)', 'rgba(255,255,255,.13)'], body: 'rgba(255,255,255,', spec: 'rgba(255,255,255,', specA: 0.5, shade: 'rgba(0,0,0,', cap: ['#505053', '#2c2c2e'], capEdge: 'rgba(255,255,255,.14)', shadow: 'rgba(0,0,0,', glow: '255,232,190', grain: ['#d8cab0', '#b3a58b', '#efe4cf'] },
};
// 沙子的颜色（专注时）：都压低了饱和度，[浅处, 深处]
export const SAND_COLORS = {
  sand: { name: '沙', dot: '#cdbc9e' },
  green: { name: '绿', dot: '#9db893', light: ['#c9dabf', '#8eaa84'], dark: ['#bdd1b3', '#7b9571'] },
  blue: { name: '蓝', dot: '#96a9bf', light: ['#c6d3e0', '#8a9db3'], dark: ['#b6c6d7', '#74889e'] },
  rose: { name: '粉', dot: '#c9a19c', light: ['#e6cdc9', '#ba948f'], dark: ['#dbbfba', '#9d7873'] },
  ink: { name: '墨', dot: '#6f6d68', light: ['#93918c', '#5a5853'], dark: ['#e6e4df', '#aaa8a3'] },
};
let SPECK = null;
function speckle() { if (SPECK) return SPECK; const c = document.createElement('canvas'); c.width = c.height = 96; const x = c.getContext('2d'); for (let i = 0; i < 1500; i++) { const d = Math.random() < 0.5; x.fillStyle = d ? `rgba(60,48,30,${0.05 + Math.random() * 0.16})` : `rgba(255,250,238,${0.06 + Math.random() * 0.26})`; x.fillRect(Math.random() * 96, Math.random() * 96, 0.9, 0.9); } return (SPECK = c); }

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

export function Hourglass({ getFrac, running, tone = 'work', runKey = '', color = 'sand' }) {
  const cv = useRef();
  const P = useRef({}); P.current = { getFrac, running, tone, runKey, color };
  const S = useRef(null);
  useEffect(() => {
    const el = cv.current, ctx = el.getContext('2d');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const f0 = clamp(P.current.getFrac());
    const s = (S.current = { th: 0, w: 0, n: 0, a: [f0, 1 - f0], want: 0, hold: 0, glowAt: 0, tone: P.current.tone === 'break' ? 1 : 0, parts: [], carry: 0, key: P.current.runKey, dirty: true, theme: '', px: 0, flow: 0 });
    const keys = [new Float32Array(GRID.n), new Float32Array(GRID.n)];
    let raf = 0, last = performance.now(), pat = null;
    const surf = [{ c: 0, m: 0, d: 0, on: false }, { c: 0, m: 0, d: 0, on: false }];
    const bump = (b, x) => b.m * SLOPE * (Math.sqrt(x * x + 81) - 9) + b.d * Math.exp(-(x * x) / 480);

    function frame(now) {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const p = P.current, pal = PAL[document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'];
      // 新的一段开始了 → 翻一次；上一段是自然流完的 → 先让最后一粒落下、亮一下，再翻
      if (p.runKey !== s.key) {
        const up0 = Math.cos(s.th) > 0 ? 0 : 1;
        if (s.key && s.a[up0] < 0.02) { s.glowAt = now + 420; s.hold = p.runKey ? now + 1500 : 0; if (!reduce) s.parts.push({ x: 0, y: 2, vx: 0, vy: 30, r: 1.7, last: true }); }
        if (p.runKey) s.want = 1;
        s.key = p.runKey;
      }
      // 翻转：带一点回弹的弹簧
      const target = Math.PI * s.n;
      if (reduce) { s.th = target; s.w = 0; } else { for (let i = 0; i < 4; i++) { const h = dt / 4; s.w += (42 * (target - s.th) - 10.1 * s.w) * h; s.th += s.w * h; } }
      const flipping = Math.abs(target - s.th) > 0.003 || Math.abs(s.w) > 0.02;
      if (!flipping) { s.th = target; s.w = 0; }
      const cos = Math.cos(s.th), sin = Math.sin(s.th), up = cos > 0 ? 0 : 1, lo = 1 - up;
      // 沙量：上面那个泡跟着真实剩余时间走；沙子只会往下流，要「加沙」只能靠翻转
      let flow = 0;
      if (!flipping) {
        let f = clamp(p.getFrac()); if (s.want) f = 0;
        const cur = s.a[up];
        if (f > cur + 0.004) s.a[up] = f; else { const nx = Math.max(f, cur - 1.1 * dt); flow = dt > 0 ? (cur - nx) / dt : 0; s.a[up] = nx; }
        s.a[lo] = 1 - s.a[up];
        if (s.want && s.a[up] < 0.003 && now >= s.hold) { s.n += 1; s.want = 0; s.dirty = true; }
      }
      const fast = flow > 0.05;
      const flowing = !flipping && s.a[up] > 0.0005 && (fast || (p.running && flow >= 0));
      const inten = flowing ? (fast ? 2.4 : clamp(0.25 + s.a[up] * 60)) : 0;
      s.flow += (inten - s.flow) * clamp(dt * 10);
      // 配色：专注是暖沙色，休息偏冷灰
      const tt = p.tone === 'break' ? 1 : 0; const toneMoving = Math.abs(tt - s.tone) > 0.002; s.tone = toneMoving ? s.tone + Math.sign(tt - s.tone) * Math.min(Math.abs(tt - s.tone), dt * 1.4) : tt;
      const g = s.glowAt && now >= s.glowAt ? (now - s.glowAt < 260 ? (now - s.glowAt) / 260 : Math.max(0, 1 - (now - s.glowAt - 260) / 1900)) : 0;
      if (s.glowAt && now > s.glowAt + 2200) s.glowAt = 0;
      const theme = document.documentElement.dataset.theme || '';
      const px = Math.round(el.clientWidth * Math.min(2.5, devicePixelRatio || 1));
      if (px && px !== s.px) { el.width = el.height = px; s.px = px; s.dirty = true; pat = null; }
      if (theme !== s.theme) { s.theme = theme; s.dirty = true; }
      const active = flipping || s.parts.length > 0 || s.flow > 0.01 || flowing || toneMoving || s.glowAt > 0 || s.want;
      if (!active && !s.dirty) return;
      s.dirty = false;
      if (!s.px) return;

      // 两个泡的沙面：按重力方向排序采样点，取面积对应的那一层
      const tilt = Math.pow(Math.abs(cos), 6);
      for (let k = 0; k < 2; k++) {
        const sg = k ? 1 : -1, b = surf[k], amt = s.a[k], low = k === lo;
        b.on = amt > 0.0008;
        b.m = low ? tilt : 0; b.d = low ? 0 : 13 * clamp((1 - amt) * 9) * clamp(amt * 7 + 0.25) * tilt;
        if (!b.on) { b.c = 1e4; continue; }
        const ks = keys[k];
        for (let i = 0; i < GRID.n; i++) { const x = GRID.x[i], y = sg * GRID.y[i]; ks[i] = x * sin + y * cos - bump(b, x * cos - y * sin); }
        ks.sort();
        const want = amt * FILL * GRID.n, i0 = GRID.n - 1 - Math.floor(want), fr = want - Math.floor(want);
        const i1 = Math.min(GRID.n - 1, i0 + 1);
        b.c = i0 < 0 ? ks[0] - 2 : i0 === i1 ? ks[i1] + 1.5 * (1 - fr) : ks[i1] + (ks[i0] - ks[i1]) * fr;
      }
      const L = surf[lo], landY = (x) => (L.on ? L.c + bump(L, x) : HB * Math.abs(cos));
      // 落下的沙粒
      if (!reduce) {
        s.carry += s.flow * 150 * dt;
        while (s.carry >= 1) { s.carry -= 1; s.parts.push({ x: (Math.random() - 0.5) * NW * 1.3, y: Math.random() * 5, vx: (Math.random() - 0.5) * 7, vy: 36 + Math.random() * 34, r: 0.55 + Math.random() * 0.5, c: (Math.random() * 3) | 0 }); }
        for (let i = s.parts.length - 1; i >= 0; i--) {
          const q = s.parts[i];
          if (flipping) { s.parts.splice(i, 1); continue; }
          if (q.roll) { q.life -= dt; q.x += q.dir * q.sp * dt; q.sp *= 0.9; q.y = landY(q.x) - 0.5; if (q.life <= 0 || Math.abs(q.x) > HW[Math.round(clamp(q.y, 0, HB))] - 1) s.parts.splice(i, 1); continue; }
          q.vy += 520 * dt; q.y += q.vy * dt; q.x += q.vx * dt;
          if (q.y >= landY(q.x) - 0.5) { if (q.last || Math.random() < 0.55) { q.roll = 1; q.dir = q.x > 0 ? 1 : q.x < 0 ? -1 : (Math.random() < 0.5 ? 1 : -1); q.sp = 18 + Math.random() * 34; q.life = 0.25 + Math.random() * 0.4; q.y = landY(q.x) - 0.5; } else s.parts.splice(i, 1); }
        }
        if (s.parts.length > 600) s.parts.splice(0, s.parts.length - 600);
      }

      // ---------- 画 ----------
      const sc = s.px / V, T = paths();
      ctx.setTransform(sc, 0, 0, sc, 0, 0); ctx.clearRect(0, 0, V, V);
      const own = (SAND_COLORS[p.color] || {})[pal === PAL.dark ? 'dark' : 'light'] || pal.sand;
      const sandA = mix(own[0], pal.rest[0], s.tone), sandB = mix(own[1], pal.rest[1], s.tone);
      const grains = p.color && p.color !== 'sand' ? [sandA, sandB, sandA] : pal.grain;
      // 落地的影子
      const sh = ctx.createRadialGradient(CX, CY + 172, 4, CX, CY + 172, 120); sh.addColorStop(0, pal.shadow + (0.2 * (0.55 + 0.45 * Math.abs(cos))) + ')'); sh.addColorStop(1, pal.shadow + '0)');
      ctx.save(); ctx.translate(0, (CY + 172) * (1 - 0.14)); ctx.scale(1, 0.14); ctx.fillStyle = sh; ctx.fillRect(CX - 130, CY + 172 - 130, 260, 260); ctx.restore();
      // 结束时的光晕
      if (g > 0) { const gy = CY + 86, gr = ctx.createRadialGradient(CX, gy, 10, CX, gy, 170); gr.addColorStop(0, `rgba(${pal.glow},${0.42 * g})`); gr.addColorStop(0.55, `rgba(${pal.glow},${0.14 * g})`); gr.addColorStop(1, `rgba(${pal.glow},0)`); ctx.fillStyle = gr; ctx.fillRect(0, 0, V, V); }
      ctx.translate(CX, CY); ctx.rotate(s.th);
      // 玻璃本体：很淡的一层
      const bg = ctx.createLinearGradient(-W, 0, W, 0); bg.addColorStop(0, pal.body + '.11)'); bg.addColorStop(0.5, pal.body + '.03)'); bg.addColorStop(1, pal.body + '.09)');
      ctx.fillStyle = bg; ctx.fill(T.glass);
      // 沙
      if (!pat) pat = ctx.createPattern(speckle(), 'repeat');
      for (let k = 0; k < 2; k++) {
        const b = surf[k]; if (!b.on) continue;
        ctx.save(); ctx.clip(T.bulb[k]); ctx.rotate(-s.th);
        ctx.beginPath(); for (let x = -150; x <= 150; x += 3) { const y = b.c + bump(b, x); if (x === -150) ctx.moveTo(x, y); else ctx.lineTo(x, y); } ctx.lineTo(150, 400); ctx.lineTo(-150, 400); ctx.closePath();
        const top = b.c + bump(b, 0), sg2 = ctx.createLinearGradient(0, top - 10, 0, top + 120); sg2.addColorStop(0, sandA); sg2.addColorStop(1, sandB);
        ctx.fillStyle = sg2; ctx.fill(); ctx.fillStyle = pat; ctx.globalAlpha = 0.9; ctx.fill(); ctx.globalAlpha = 1;
        if (g > 0) { ctx.fillStyle = `rgba(${pal.hi},${0.3 * g})`; ctx.fill(); }
        ctx.beginPath(); for (let x = -150; x <= 150; x += 3) { const y = b.c + bump(b, x) + 0.6; if (x === -150) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
        ctx.strokeStyle = `rgba(${pal.hi},.55)`; ctx.lineWidth = 1.2; ctx.stroke();
        ctx.restore();
      }
      // 沙流和沙粒（世界坐标：永远竖直往下）
      ctx.save(); ctx.clip(T.glass); ctx.rotate(-s.th);
      if (s.flow > 0.02 && !flipping) { const y1 = landY(0); const lg = ctx.createLinearGradient(0, 0, 0, y1); lg.addColorStop(0, sandB); lg.addColorStop(1, sandA); ctx.globalAlpha = clamp(s.flow) * 0.62; ctx.fillStyle = lg; ctx.fillRect(-0.9 - 0.3 * clamp(s.flow - 1), 0, 1.8 + 0.6 * clamp(s.flow - 1), Math.max(0, y1)); ctx.globalAlpha = 1; }
      for (const q of s.parts) { ctx.fillStyle = q.last ? `rgb(${pal.hi})` : grains[q.c || 0]; ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, 6.2832); ctx.fill(); }
      ctx.restore();
      // 体积感：两侧略暗
      ctx.save(); ctx.clip(T.glass);
      const vg = ctx.createLinearGradient(-W, 0, W, 0); vg.addColorStop(0, pal.shade + '.13)'); vg.addColorStop(0.22, pal.shade + '0)'); vg.addColorStop(0.74, pal.shade + '0)'); vg.addColorStop(1, pal.shade + '.16)');
      ctx.fillStyle = vg; ctx.fillRect(-W - 2, -HB - 2, 2 * W + 4, 2 * HB + 4);
      // 玻璃壁的厚度：贴着内缘的一圈亮边
      ctx.strokeStyle = pal.spec + (0.3 * pal.specA) + ')'; ctx.lineWidth = 7; ctx.stroke(T.side[0]); ctx.stroke(T.side[1]);
      ctx.restore();
      // 轮廓
      const og = ctx.createLinearGradient(-W, -HB, W, HB); og.addColorStop(0, pal.stroke[0]); og.addColorStop(0.5, pal.stroke[1]); og.addColorStop(1, pal.stroke[0]);
      ctx.strokeStyle = og; ctx.lineWidth = 1.5; ctx.lineJoin = 'round'; ctx.stroke(T.side[0]); ctx.stroke(T.side[1]);
      // 高光：光永远从左上来，玻璃转了高光不跟着转
      const wl = Math.cos(s.th / 2) ** 2, wr = 1 - wl;
      ctx.lineCap = 'round';
      [[0, wl + 0.22 * wr], [1, wr + 0.22 * wl]].forEach(([i, a]) => { ctx.strokeStyle = pal.spec + (pal.specA * 0.2 * a) + ')'; ctx.lineWidth = 7; ctx.stroke(T.streak[i]); ctx.strokeStyle = pal.spec + (pal.specA * 0.8 * a) + ')'; ctx.lineWidth = 2.2; ctx.stroke(T.streak[i]); });
      // 上下封口
      for (const sg of [-1, 1]) {
        const y = sg > 0 ? HB : -HB - 9, w = CAPW + 24;
        const cg = ctx.createLinearGradient(0, y, 0, y + 9); cg.addColorStop(0, pal.cap[0]); cg.addColorStop(1, pal.cap[1]);
        ctx.beginPath(); ctx.roundRect(-w, y, 2 * w, 9, 4.5); ctx.fillStyle = cg; ctx.fill(); ctx.strokeStyle = pal.capEdge; ctx.lineWidth = 1; ctx.stroke();
        ctx.fillStyle = pal.spec + (0.5 * pal.specA) + ')'; ctx.fillRect(-w + 8, y + 1.6, 2 * w - 16, 1);
      }
      if (g > 0) { ctx.rotate(-s.th); ctx.beginPath(); ctx.arc(0, 86, 70 + 110 * (1 - g), 0, 6.2832); ctx.strokeStyle = `rgba(${pal.glow},${0.3 * g * g})`; ctx.lineWidth = 1.2; ctx.stroke(); }
    }
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);
  useEffect(() => { if (S.current) S.current.dirty = true; });
  return html`<canvas ref=${cv} class="hg-cv" aria-hidden="true"></canvas>`;
}
