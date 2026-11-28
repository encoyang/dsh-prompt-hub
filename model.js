const copy = value => structuredClone(value);
export const UNCATEGORIZED = 'uncategorized';
/** Allowed built-in category icon ids for persistence and the category editor. */
export const CATEGORY_ICONS = Object.freeze(['globe', 'image', 'video', 'chart', 'briefcase', 'pen', 'zap', 'folder', 'book', 'star']);
export const DEFAULT_CATEGORY_ICON = Object.freeze({
  web: 'globe', image: 'image', video: 'video', data: 'chart', office: 'briefcase',
  content: 'pen', automation: 'zap', [UNCATEGORIZED]: 'folder',
});
/** Max length of a persisted custom icon string (`path:` + path data). */
export const CUSTOM_ICON_MAX_LENGTH = 12000;
const CUSTOM_ICON_PATTERN = /^path:[MLHVCSQTAZmlhvcsqtaz0-9\s,.\-+eE]+$/u;

export class PromptHubError extends Error {
  constructor(message, code = 'VALIDATION') { super(message); this.code = code; }
}
const fail = (message, code) => { throw new PromptHubError(message, code); };
const text = (value, label, max, required = false) => {
  if (typeof value !== 'string') fail(`${label}必须是文字`);
  const result = value.trim();
  if (required && !result) fail(`请填写${label}`);
  if (result.length > max) fail(`${label}不能超过 ${max} 个字符`);
  return result;
};
/** @returns {boolean} whether value is a built-in id or a sanitized custom path icon. */
export function isCategoryIcon(value) {
  return typeof value === 'string' && (CATEGORY_ICONS.includes(value) || (value.startsWith('path:') && value.length <= CUSTOM_ICON_MAX_LENGTH && CUSTOM_ICON_PATTERN.test(value)));
}
/**
 * Extract a persistable `path:…` icon from pasted SVG markup or raw path data.
 * @param {string} raw
 * @returns {string} packed icon, or '' when nothing valid fits the limit
 */
export function packCategoryIcon(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  const fromAttrs = [...text.matchAll(/\bd\s*=\s*["']([^"']+)["']/giu)].map(match => match[1].trim()).filter(Boolean);
  const rawD = fromAttrs.length ? '' : text.replace(/^path:/u, '').trim();
  // Prefer each path alone first (iconfont dual-path SVGs: solid glyph then outline), then joined.
  const ordered = fromAttrs.length ? [...fromAttrs, fromAttrs.join(' ')] : [rawD];
  const seen = new Set();
  for (const candidate of ordered) {
    const d = String(candidate || '').replace(/\s+/gu, ' ').trim();
    if (!d || seen.has(d)) continue;
    seen.add(d);
    const packed = `path:${d}`;
    if (isCategoryIcon(packed)) return packed;
  }
  return '';
}
function categoryIcon(id, value) {
  if (value === undefined || value === null || value === '') return DEFAULT_CATEGORY_ICON[id] || 'folder';
  if (isCategoryIcon(value)) return value;
  const packed = packCategoryIcon(value);
  if (packed) return packed;
  fail('分类图标无效');
}

// Parse once, keeping positions so replacement text is never interpreted as syntax.
function tokens(body) {
  if (typeof body !== 'string') fail('模板正文必须是文字');
  const result = [];
  for (let i = 0; i < body.length;) {
    if (body.startsWith('}}', i)) fail('变量括号不完整，请使用 {{变量名}}');
    if (!body.startsWith('{{', i)) { i++; continue; }
    const end = body.indexOf('}}', i + 2);
    if (end === -1) fail('变量括号不完整，请使用 {{变量名}}');
    const raw = body.slice(i + 2, end);
    if (/[{}\r\n]/u.test(raw)) fail('变量不能嵌套或包含括号、换行');
    const name = text(raw, '变量名', 60, true);
    result.push({ name, start: i, end: end + 2 });
    i = end + 2;
  }
  return result;
}

export function parseVariables(body) {
  return [...new Set(tokens(body).map(token => token.name))];
}

export function reconcileVariables(body, metadata = []) {
  if (!Array.isArray(metadata)) fail('变量设置必须是数组');
  const byName = new Map();
  for (const variable of metadata) {
    if (!variable || typeof variable !== 'object') fail('变量设置格式错误');
    const name = text(variable.name, '变量名', 60, true);
    if (byName.has(name)) fail(`变量 ${name} 的设置重复`);
    for (const key of ['required', 'multiline']) {
      if (variable[key] !== undefined && typeof variable[key] !== 'boolean') fail(`变量 ${key} 必须是布尔值`);
    }
    if (variable.defaultValue !== undefined && typeof variable.defaultValue !== 'string') fail('变量默认值必须是文字');
    byName.set(name, variable);
  }
  return parseVariables(body).map(name => {
    const previous = byName.get(name);
    return { name, required: previous?.required ?? true, multiline: previous?.multiline ?? false, defaultValue: previous?.defaultValue ?? '' };
  });
}

export function renderTemplate(template, values = {}) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) fail('变量值格式错误');
  const variables = reconcileVariables(template.body, template.variables);
  const resolved = new Map();
  for (const variable of variables) {
    const value = Object.hasOwn(values, variable.name) ? values[variable.name] : variable.defaultValue;
    if (typeof value !== 'string') fail(`变量 ${variable.name} 的值必须是文字`);
    if (variable.required && !value.trim()) fail(`请填写${variable.name}`, 'REQUIRED_VARIABLE');
    resolved.set(variable.name, value);
  }
  let result = '', cursor = 0;
  for (const token of tokens(template.body)) {
    result += template.body.slice(cursor, token.start) + resolved.get(token.name);
    cursor = token.end;
  }
  return result + template.body.slice(cursor);
}

export function createInitialState(now = new Date().toISOString()) {
  const categories = [
    { id: 'web', name: '网页', color: '#6366f1', icon: 'globe' },
    { id: 'image', name: '图片', color: '#ec4899', icon: 'image' },
    { id: 'video', name: '视频', color: '#f97316', icon: 'video' },
    { id: 'data', name: '数据', color: '#06b6d4', icon: 'chart' },
    { id: 'office', name: '办公', color: '#3b82f6', icon: 'briefcase' },
    { id: 'content', name: '内容', color: '#8b5cf6', icon: 'pen' },
    { id: 'automation', name: '自动化', color: '#10b981', icon: 'zap' },
    { id: UNCATEGORIZED, name: '未分类', color: '#64748b', icon: 'folder' },
  ];
  const examples = [
    ['web', '产品落地页', '从产品定位到页面结构，快速搭建品牌页面', '为 {{产品名称}} 设计一个产品落地页。目标用户是 {{目标用户}}，突出核心价值，包含首屏、功能介绍、用户评价和行动按钮。'],
    ['web', '网站体验诊断', '梳理页面结构与使用体验', '分析以下网站的使用体验：{{网站地址}}。从信息结构、视觉层次、移动端适配和转化路径提出可执行的改进建议。'],
    ['web', '官网信息架构', '规划导航、栏目与页面层级', '为 {{网站类型}} 规划信息架构。核心业务是 {{核心业务}}，主要访客是 {{访客角色}}。请给出导航结构、页面清单、关键入口与内容优先级。'],
    ['web', '转化漏斗优化', '找出注册或下单路径的流失点', '分析 {{产品名称}} 从 {{起始页面}} 到 {{目标动作}} 的转化路径。说明可能流失环节、原因假设，以及可验证的改版建议。'],
    ['web', 'SEO 页面大纲', '按关键词组织可收录的页面结构', '围绕关键词 {{目标关键词}} 写一版 SEO 页面大纲。面向 {{目标读者}}，包含标题层级、核心段落、内链建议和 FAQ。'],
    ['web', '组件交互说明', '把界面组件写成可开发的交互文档', '为 {{组件名称}} 写交互说明。使用场景是 {{使用场景}}，需覆盖状态、触发条件、反馈、边界情况和无访问性要求。'],
    ['web', '改版对比评审', '对照新旧方案给出取舍建议', '对比以下新旧网页方案：\n旧版：{{旧版说明}}\n新版：{{新版说明}}\n从可用性、品牌一致性、转化与实现成本给出评审结论。'],
    ['image', '品牌视觉海报', '为产品或活动构思海报画面', '为 {{品牌名称}} 的 {{活动主题}} 创作海报方案。说明画面主体、构图、色彩、光线和标题排版，风格为 {{视觉风格}}。'],
    ['image', '产品主图方案', '突出卖点的电商主图构思', '为 {{产品名称}} 设计电商主图方案。卖点是 {{核心卖点}}，平台是 {{销售平台}}。说明构图、文案位置、背景与差异化表现。'],
    ['image', '图标系统设计', '统一风格的图标集规划', '为 {{产品名称}} 设计一套图标系统。使用场景是 {{使用场景}}，风格是 {{视觉风格}}。给出造型规则、线宽、圆角、尺寸层级与示例清单。'],
    ['image', '插画场景描述', '把故事感画成可生成的画面提示', '根据 {{故事主题}} 写插画场景描述。情绪是 {{情绪氛围}}，用途是 {{使用场景}}。详细描述人物、环境、光影、色调和镜头感。'],
    ['image', 'Logo 创意方向', '提炼品牌符号与可用方案', '为 {{品牌名称}} 提出 Logo 创意方向。品牌关键词是 {{品牌关键词}}，行业是 {{所属行业}}。给出 3 个方向，含图形隐喻、字体建议和适用场景。'],
    ['image', '封面缩略图', '提升点击率的封面构图', '为 {{内容主题}} 设计封面缩略图。平台是 {{发布平台}}，目标点击人群是 {{目标读者}}。说明主体、对比、文字层级和避免踩坑的要点。'],
    ['video', '短视频脚本', '把主题变成有节奏的分镜脚本', '围绕 {{视频主题}} 写一个 {{视频时长}} 的短视频脚本，面向 {{目标观众}}。列出分镜、画面、旁白和字幕，开头给出明确吸引点。'],
    ['video', '口播逐字稿', '适合出镜讲解的口语文案', '围绕 {{讲解主题}} 写一篇口播逐字稿，时长约 {{视频时长}}，面向 {{目标观众}}。要求开口抓人、句子短、有节奏，并标注停顿与强调。'],
    ['video', '分镜表细化', '把大纲拆成可拍摄分镜', '把以下视频大纲拆成分镜表：\n{{视频大纲}}\n每镜包含镜头类型、画面、台词/旁白、字幕、时长和道具需求。'],
    ['video', '视频开头钩子', '3 秒内抓住注意力的开场', '为 {{视频主题}} 写 5 个开头钩子，面向 {{目标观众}}，平台是 {{发布平台}}。每个钩子说明前 3 秒画面和第一句台词。'],
    ['video', '混剪节奏建议', '按情绪曲线安排素材顺序', '为主题 {{视频主题}} 设计混剪节奏。已有素材：{{素材列表}}。给出段落结构、情绪曲线、BGM 建议和转场节奏。'],
    ['video', '字幕与花字', '提炼高记忆点字幕方案', '根据脚本写字幕与花字方案：\n{{视频脚本}}\n标出重点句、花字样式建议、出现时机，以及适合竖屏阅读的断句。'],
    ['data', '数据分析报告', '提炼数据趋势与业务建议', '分析以下数据：\n{{数据内容}}\n请说明关键指标、变化趋势、异常值与可能原因，给出结论、证据和下一步建议。'],
    ['data', '指标口径定义', '统一业务指标的计算方式', '为 {{业务场景}} 定义核心指标口径。重点指标是 {{指标名称}}。写清定义、计算公式、数据来源、过滤条件与常见误读。'],
    ['data', 'A/B 实验解读', '判断实验是否值得推全', '解读以下 A/B 实验结果：\n{{实验结果}}\n实验目标是 {{实验目标}}。请判断显著性、实际业务意义、风险，以及是否建议推全。'],
    ['data', '看板需求说明', '把监控需求写成可落地看板', '为 {{业务团队}} 设计数据看板。关注问题是 {{关注问题}}，刷新频率是 {{刷新频率}}。列出图表、维度、筛选器和预警规则。'],
    ['data', '异常排查思路', '定位指标突变的可能原因', '指标 {{指标名称}} 在 {{时间范围}} 出现异常：{{异常描述}}。请给出排查路径、优先验证假设，以及需要补充的数据。'],
    ['data', '数据故事叙述', '把结论讲成可汇报的故事线', '用以下材料写一版数据故事：\n{{数据内容}}\n受众是 {{汇报对象}}。按背景、发现、解释、建议组织，并突出一个核心结论。'],
    ['office', '会议纪要整理', '将原始记录整理成行动清单', '请将会议记录整理为会议纪要：\n{{会议记录}}\n包含讨论重点、已确认的决定、待办事项、负责人及截止时间，未知信息请标为待确认。'],
    ['office', '周报起草', '把进展写成清晰周报', '根据以下工作进展写周报：\n{{工作进展}}\n面向 {{汇报对象}}，包含本周成果、风险阻塞、下周计划和需要的支持。'],
    ['office', '邮件沟通稿', '得体清楚的工作邮件', '写一封关于 {{邮件主题}} 的邮件。收件人是 {{收件人}}，目的是 {{沟通目的}}。语气专业简洁，给出主题行和正文。'],
    ['office', '会议议程设计', '让讨论聚焦可决策事项', '为 {{会议主题}} 设计议程，时长 {{会议时长}}，参会人是 {{参会角色}}。列出议题、目标、材料准备和预期决策。'],
    ['office', 'OKR 拆解', '把目标拆成可执行关键结果', '围绕目标 {{业务目标}} 写一版 OKR。周期是 {{时间周期}}，团队是 {{负责团队}}。给出目标表述、关键结果、衡量方式与风险。'],
    ['office', '决策备忘录', '帮助拍板的一页纸说明', '就 {{决策议题}} 写决策备忘录。背景是 {{背景信息}}，选项包括 {{备选方案}}。比较利弊并给出推荐与后续动作。'],
    ['content', '社交媒体文案', '围绕主题生成适合平台的内容', '为 {{发布平台}} 写一篇关于 {{内容主题}} 的文案。目标读者为 {{目标读者}}，语气自然，包含标题、正文和合适的话题标签。'],
    ['content', '公众号文章', '结构完整的长文提纲与成稿', '写一篇关于 {{文章主题}} 的公众号文章，面向 {{目标读者}}，约 {{字数}} 字。包含标题备选、开头、小标题正文和结尾行动号召。'],
    ['content', '产品更新说明', '把改动讲成用户能懂的更新', '为 {{产品名称}} 写产品更新说明。版本改动是：\n{{更新内容}}\n面向 {{目标用户}}，突出价值，避免术语堆砌，并给出试用引导。'],
    ['content', '活动宣传文案', '适配多渠道的活动传播稿', '为活动 {{活动名称}} 写宣传文案。卖点是 {{活动卖点}}，渠道是 {{发布渠道}}。给出主标题、短文案、长文案和报名引导。'],
    ['content', '用户故事采访', '把素材整理成可读人物故事', '根据采访素材写用户故事：\n{{采访素材}}\n主角是 {{用户角色}}，主题是 {{故事主题}}。保留真实细节，突出转变与收获。'],
    ['content', '标题与摘要', '提高打开率的标题组合', '围绕 {{内容主题}} 写 10 个标题和对应摘要，面向 {{目标读者}}，平台是 {{发布平台}}。标注更偏情绪、利益或好奇的类型。'],
    ['automation', '重复任务自动化', '把日常流程拆解为可实现的自动化步骤', '我想自动化以下流程：{{工作流程}}。当前使用的工具是 {{现有工具}}。请设计操作步骤、输入输出、异常处理与验证方式。'],
    ['automation', 'Zapier 流程设计', '跨应用自动流转的方案', '用自动化工具连接 {{起始应用}} 到 {{目标应用}}，触发条件是 {{触发条件}}。给出步骤、字段映射、过滤规则和失败重试策略。'],
    ['automation', '定时提醒方案', '减少遗漏的提醒与升级机制', '为 {{提醒事项}} 设计定时提醒。对象是 {{提醒对象}}，渠道是 {{通知渠道}}。包含触发时间、内容模板、升级规则和关闭条件。'],
    ['automation', '表单收集自动化', '从填写到归档的闭环', '设计表单收集自动化：表单用途是 {{表单用途}}，字段包括 {{表单字段}}，结果要同步到 {{目标系统}}。说明校验、通知、归档与权限。'],
    ['automation', '客服分流规则', '按意图自动分配处理路径', '为 {{业务场景}} 设计客服分流规则。常见问题是 {{问题类型}}，可用渠道是 {{支持渠道}}。给出判断条件、回复策略和转人工规则。'],
    ['automation', '脚本需求说明', '把手工操作写成可开发脚本', '把以下手工操作写成脚本需求：\n{{手工步骤}}\n运行环境是 {{运行环境}}。说明输入、输出、幂等、日志和失败处理。'],
    [UNCATEGORIZED, '通用任务助手', '用清晰的目标和背景描述任务', '请协助完成：{{任务目标}}。\n背景信息：{{背景信息}}\n请先理解目标，必要时提出关键问题，再给出可执行的结果。'],
  ];
  return { revision: 0, categories, templates: examples.map(([categoryId, title, description, body], index) => ({
    id: `example-${index + 1}`, title, description, categoryId, body,
    variables: reconcileVariables(body), favorite: index === 0, updatedAt: now,
  })) };
}

function categoriesFrom(input) {
  if (!Array.isArray(input) || input.length > 100) fail('分类应为不超过 100 项的数组');
  const ids = new Set(), names = new Set();
  const result = input.map(item => {
    if (!item || typeof item !== 'object') fail('分类格式错误');
    const id = text(item.id, '分类标识', 100, true);
    const name = id === UNCATEGORIZED ? '未分类' : text(item.name, '分类名称', 20, true);
    if (ids.has(id) || names.has(name)) fail('分类标识和名称不能重复');
    ids.add(id); names.add(name);
    const color = item.color ?? '#64748b';
    if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/iu.test(color)) fail('分类颜色应为六位十六进制颜色');
    return { id, name, color, icon: categoryIcon(id, item.icon) };
  });
  if (!ids.has(UNCATEGORIZED)) {
    if (names.has('未分类')) fail('未分类名称为系统保留名称');
    result.push({ id: UNCATEGORIZED, name: '未分类', color: '#64748b', icon: 'folder' });
  }
  return result;
}

export function validateTemplate(input, categories, previous, now, makeId) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('模板格式错误');
  const title = text(input.title, '标题', 50, true);
  const description = text(input.description ?? '', '描述', 120);
  if (typeof input.body !== 'string' || !input.body.trim()) fail('请填写模板正文');
  if (input.body.length > 100000) fail('模板正文不能超过 100000 个字符');
  const categoryId = input.categoryId ?? previous?.categoryId ?? UNCATEGORIZED;
  if (!categories.some(item => item.id === categoryId)) fail('模板分类不存在');
  if (input.favorite !== undefined && typeof input.favorite !== 'boolean') fail('收藏状态必须是布尔值');
  const metadata = input.variables === undefined ? previous?.variables ?? [] : input.variables;
  return { id: previous?.id ?? makeId(), title, description, categoryId, body: input.body,
    variables: reconcileVariables(input.body, metadata), favorite: input.favorite ?? previous?.favorite ?? false, updatedAt: now() };
}

// A single queue covers both callers, including the revision check and durable write.
export function createPromptHubService(store, options = {}) {
  const now = options.now ?? (() => new Date().toISOString());
  const makeId = options.makeId ?? (() => globalThis.crypto.randomUUID());
  let queue = Promise.resolve(), closed = false;
  async function run(payload, signal) {
    try {
      if (closed) fail('模板库已关闭，请重新打开', 'CLOSED');
      if (signal?.aborted) fail('操作已取消', 'ABORTED');
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) fail('请求格式错误');
      const state = copy(store.get());
      if (payload.action === 'list') return { ok: true, state };
      if (!['save_template', 'delete_template', 'duplicate_template', 'favorite', 'save_categories'].includes(payload.action)) fail('未知的模板库操作');
      if (!Number.isSafeInteger(payload.revision) || payload.revision !== state.revision) fail('模板库已更新，请刷新后重试', 'REVISION_CONFLICT');
      const index = state.templates.findIndex(item => item.id === payload.id);
      switch (payload.action) {
        case 'save_template': {
          const existing = payload.template?.id === undefined ? undefined : state.templates.find(item => item.id === payload.template.id);
          if (payload.template?.id !== undefined && !existing) fail('模板不存在', 'NOT_FOUND');
          const result = validateTemplate(payload.template, state.categories, existing, now, makeId);
          if (existing) state.templates[state.templates.indexOf(existing)] = result;
          else state.templates.unshift(result);
          break;
        }
        case 'delete_template':
          if (index < 0) fail('模板不存在', 'NOT_FOUND');
          state.templates.splice(index, 1);
          break;
        case 'duplicate_template': {
          if (index < 0) fail('模板不存在', 'NOT_FOUND');
          const source = copy(state.templates[index]);
          state.templates.unshift({ ...source, id: makeId(), title: source.title.slice(0, 55) + '（副本）', favorite: false, updatedAt: now() });
          break;
        }
        case 'favorite':
          if (index < 0) fail('模板不存在', 'NOT_FOUND');
          if (typeof payload.favorite !== 'boolean') fail('收藏状态必须是布尔值');
          state.templates[index] = { ...state.templates[index], favorite: payload.favorite, updatedAt: now() };
          break;
        case 'save_categories': {
          state.categories = categoriesFrom(payload.categories);
          const ids = new Set(state.categories.map(item => item.id));
          state.templates = state.templates.map(item => ids.has(item.categoryId) ? item : { ...item, categoryId: UNCATEGORIZED, updatedAt: now() });
          break;
        }
      }
      state.revision++;
      if (signal?.aborted) fail('操作已取消', 'ABORTED');
      await store.set(copy(state));
      return { ok: true, state: copy(state) };
    } catch (error) {
      return { ok: false, error: error instanceof PromptHubError ? error.message : '模板库保存失败，请重试', code: error instanceof PromptHubError ? error.code : 'STORAGE_ERROR' };
    }
  }
  return {
    execute(payload, signal) {
      const pending = queue.then(() => run(payload, signal));
      queue = pending.then(() => undefined, () => undefined);
      return pending;
    },
    async close() { closed = true; await queue; },
  };
}
