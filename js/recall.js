// 给汤圆找资料：从笔记、收藏、书、做完的待办里找出和这句话相关的几条。
// 全在本地，按字面算：中文切成两个字一组、英文按单词，标题命中比正文命中分高。不用向量，也不用把笔记发到别处建索引。
import { blocksToText } from './blocks.js';

const STOP = new Set('我的 你的 什么 怎么 一下 这个 那个 是不 有没 没有 帮我 可以 关于 上次 之前 记了 记过 哪里 哪些 多少 时候 现在 今天 明天 还有 然后 就是 一个 我想 想要 知道 告诉 汤圆 the and for what how did was are you about that this with have'.split(' '));
export function terms(text) {
  const out = new Set(); const s = String(text || '').toLowerCase();
  for (const w of s.match(/[a-z0-9][a-z0-9+#.\-]{1,}/g) || []) if (!STOP.has(w)) out.add(w);
  for (const run of s.match(/[\u4e00-\u9fff]+/g) || []) { if (run.length === 1) continue; for (let i = 0; i < run.length - 1; i++) { const g = run.slice(i, i + 2); if (!STOP.has(g)) out.add(g); } }
  return [...out];
}
const body = (n) => { try { return n.blocks && n.blocks.length ? blocksToText(n.blocks) : String(n.body || ''); } catch { return String(n.body || ''); } };
function docs(s) {
  const out = [];
  for (const n of s.notes || []) { if (n.deleted) continue; out.push({ type: '笔记', icon: 'note', title: n.title || '无标题', text: body(n), tags: n.tags || [], date: String(n.updated || n.created || '').slice(0, 10), href: 'notes/' + n.id }); }
  for (const l of s.links || []) out.push({ type: '收藏', icon: 'link', title: l.title || l.host || l.url, text: [l.note, l.url].filter(Boolean).join(' '), tags: l.tags || [], date: l.created || '', href: 'links' });
  for (const b of s.books || []) out.push({ type: '阅读', icon: 'book', title: b.title, text: [b.author, b.note, ...(b.notes || []).map((x) => (x && (x.text || x.body)) || '')].filter(Boolean).join(' '), tags: b.tags || [], date: '', href: 'reading' });
  for (const t of s.todos || []) if (t.done) out.push({ type: '做完的待办', icon: 'checksq', title: t.title, text: String(t.note || ''), tags: t.tags || [], date: String(t.doneAt || t.due || '').slice(0, 10), href: 'todos?open=' + t.id });
  return out;
}
// 命中的那一句附近截一段
function snippet(text, ts, len = 260) {
  const low = text.toLowerCase(); let at = -1; for (const t of ts) { const i = low.indexOf(t); if (i >= 0 && (at < 0 || i < at)) at = i; }
  const a = Math.max(0, (at < 0 ? 0 : at) - 60); return (a > 0 ? '…' : '') + text.slice(a, a + len).replace(/\s+/g, ' ').trim() + (a + len < text.length ? '…' : '');
}
export function recall(query, s, max = 5) {
  const ts = terms(query); if (!ts.length) return [];
  const scored = [];
  for (const d of docs(s)) {
    const title = d.title.toLowerCase(), text = d.text.toLowerCase(), tags = d.tags.join(' ').toLowerCase(); let sc = 0, hit = 0;
    for (const t of ts) { const a = title.includes(t), b = tags.includes(t), c = text.includes(t); if (a || b || c) hit++; sc += (a ? 3 : 0) + (b ? 2 : 0) + (c ? 1 : 0); }
    // 至少命中两组词，或者只有一组词时命中标题；不然两个字的偶然重合太多
    if (hit >= Math.min(2, ts.length) && (ts.length > 1 || sc >= 3)) scored.push({ ...d, sc: sc + hit / ts.length * 4, snip: snippet(d.text || d.title, ts) });
  }
  return scored.sort((a, b) => b.sc - a.sc || (a.date < b.date ? 1 : -1)).slice(0, max).map((d, i) => ({ n: i + 1, type: d.type, icon: d.icon, title: d.title, date: d.date, snip: d.snip, href: d.href }));
}
