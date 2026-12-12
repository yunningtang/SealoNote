// 待办的类别：把待办按处理方式分成 6 类（沿用脑区的比喻，只是好玩，不是神经科学）。
// 分法：自己指定的（todo.brain）> 学到的习惯（settings.brainWords：标题开头的词 → 脑区）> 动词规则 > 还没分（丘脑）
import { get, update, upsert } from './store.js';

// label 是大家一眼看得懂的叫法（主），name 是脑区名（副）
export const REGIONS = [
  { id: 'plan', label: '计划', name: '前额叶', role: '计划与决策', desc: '项目、目标、要拿主意的事', example: '定下这周最重要的三件事', color: '#2383E2', bg: '#E7F3F8', icon: 'target' },
  { id: 'memory', label: '学习', name: '海马体', role: '学习与复习', desc: '读、学、复习、整理知识', example: '复习第三章', color: '#9065B0', bg: '#F6F3F9', icon: 'book' },
  { id: 'talk', label: '表达', name: '语言区', role: '沟通与表达', desc: '回消息、写邮件、开会、写东西给人看', example: '回复导师的邮件', color: '#D9730D', bg: '#FBECDD', icon: 'chat' },
  { id: 'move', label: '行动', name: '运动皮层', role: '跑腿与动手', desc: '出门办事、家务、运动、动手操作', example: '去取快递', color: '#CB912F', bg: '#FBF3DB', icon: 'zap' },
  { id: 'habit', label: '习惯', name: '小脑', role: '习惯与例行', desc: '每天、每周重复的事', example: '每天散步 20 分钟', color: '#448361', bg: '#EDF3EC', icon: 'refresh' },
  { id: 'alarm', label: '压力', name: '杏仁核', role: '让人有压力的事', desc: '一直拖着、想起来就难受的事', example: '把拖着的报税拆出第一步', color: '#E03E3E', bg: '#FDEBEC', icon: 'cloud' },
];
export const THALAMUS = { id: '', label: '先不分', name: '丘脑', role: '还没分', desc: '还没决定放哪', example: '', color: '#9B9A97', bg: '#F1F1EF', icon: 'dots' };
export const regionOf = (id) => REGIONS.find((r) => r.id === id) || THALAMUS;

// 动词规则：从上往下第一个命中的算数（「规划论文」算前额叶，所以计划排在学习前面）。杏仁核不猜——焦不焦虑只有自己知道
const RULES = [
  ['habit', /每天|每日|每周|坚持|打卡|冥想|早起|喝水|习惯/],
  ['talk', /回复|回信|回邮件|邮件|发消息|消息|打电话|电话|聊|联系|沟通|开会|会议|汇报|约|面谈|问一下|告诉/],
  ['move', /买|取|寄|快递|跑步|跑|运动|健身|游泳|散步|搬|打扫|收拾|洗|做饭|家务|出门|机票|体检|办理|去/],
  ['plan', /计划|规划|想|定|决定|拆|梳理|整理|安排|设计|方案|准备|思考|写|做.*(PPT|ppt|报告)/],
  ['memory', /复习|背|学|课|读|阅读|看书|论文|单词|雅思|托福|考试|练习|笔记|看完/],
];
// 标题开头的「词」：英文取第一个单词，中文取开头连着的前两个汉字（不够两个就不学）
const headWord = (title) => { const t = String(title || '').trim(); const m = t.match(/^[A-Za-z]{2,}/); if (m) return m[0].toLowerCase(); const c = t.match(/^[\u4e00-\u9fff]{2}/); return c ? c[0] : ''; };

export function guess(t, words = (get().settings.brainWords || {})) {
  const w = headWord(t.title); if (w && words[w]) return words[w];
  if (t.repeat) return 'habit';
  for (const [id, re] of RULES) if (re.test(t.title || '')) return id;
  return '';
}
// 自己选的主脑区（没选就猜）
const ownBrain = (t, words) => (t.brain === undefined || t.brain === null ? guess(t, words) : t.brain);
// 步骤类型 → 脑区（汤圆拆解出来的步骤自带类型）
const STEP_REGION = { 思考: 'plan', 记忆: 'memory', 语言: 'talk', 动手: 'move' };
const stepRegion = (x) => (x && (x.brain || STEP_REGION[x.kind] || guess(x))) || '';
// 步骤的类别（颜色 + 名字），待办行里的小圆点用
export const stepCat = (x) => { const id = stepRegion(x); return id ? regionOf(id) : null; };
// 手动给一步换类别（汤圆以后重新分的时候不动它）
export const setStepBrain = (todoId, stepId, id) => update((d) => { const t = d.todos.find((x) => x.id === todoId); const st = t && Array.isArray(t.steps) && t.steps.find((x) => x.id === stepId); if (st) { st.brain = id; st.brainBy = 'me'; } });
export const stepRegionItems = (todoId, x) => { const cur = stepRegion(x); return [...REGIONS, THALAMUS].map((r) => ({ label: r.label, icon: r.icon, hint: cur === r.id ? '✓' : '', onClick: () => setStepBrain(todoId, x.id, r.id) })); };
// 一件事只有一个类别：自己改过的 > 猜的。不会因为做完某一步就自己跳走
export const brainOf = (t, words) => ownBrain(t, words);
// 手动换类别：记下这个标题开头的词，下次同样开头的就照这个分
export function setBrain(t, id) {
  upsert('todos', { id: t.id, brain: id, brainBy: 'me' });
  const w = headWord(t.title);
  if (w && id && id !== 'alarm') update((d) => { d.settings.brainWords = { ...(d.settings.brainWords || {}), [w]: id }; });
}
// 换类别并给一个「撤销」
export function moveTo(t, id) {
  const prev = { brain: t.brain === undefined ? null : t.brain, brainBy: t.brainBy || '' }; const from = brainOf(t);
  if (from === id && t.brain != null) return;
  const words = get().settings.brainWords; // 换区时会顺便学开头词，撤销要一起退回去
  setBrain(t, id);
  import('./nav.js').then(({ toast }) => toast(`「${String(t.title).slice(0, 14)}」放到了${regionOf(id).label}`, { label: '撤销', onClick: () => { upsert('todos', { id: t.id, ...prev }); update((d) => { d.settings.brainWords = words; }); } }));
}
// 换类别的菜单：一列，选一个
export function regionItems(t) {
  const p = brainOf(t);
  return [...REGIONS, THALAMUS].map((r) => ({ label: r.label, icon: r.icon, hint: p === r.id ? '✓' : '', onClick: () => moveTo(t, r.id) }));
}
export const brainMenu = (t) => ({ label: '换类别', icon: 'layers', hint: regionOf(brainOf(t)).label, sub: regionItems(t) });

