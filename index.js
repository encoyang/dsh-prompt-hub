import { z } from 'zod';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { CATEGORY_ICONS, CUSTOM_ICON_MAX_LENGTH, createInitialState, createPromptHubService, isCategoryIcon, packCategoryIcon } from './model.js';
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
import { TYPERT_HOST } from './remote.js';

export const name = 'prompt-hub';
export const inject = ['storageDomain', 'commands', 'tools', 'typert'];

export class PromptHubRemoteService extends TypertRemoteService {
  constructor(ctx, service) {
    super(ctx, 'promptHub');
    this.library = service;
  }

  async execute(payload, signal) {
    let request;
    try { request = JSON.parse(payload); }
    catch { return JSON.stringify({ ok: false, error: '请求必须是有效 JSON', code: 'INVALID_JSON' }); }
    return JSON.stringify(await this.library.execute(request, signal));
  }
}

const variableSchema = z.object({
  name: z.string().min(1).max(60), required: z.boolean(), multiline: z.boolean(), defaultValue: z.string(),
});
const defaultCategoryIcon = {
  web: 'globe', image: 'image', video: 'video', data: 'chart', office: 'briefcase',
  content: 'pen', automation: 'zap', uncategorized: 'folder',
};
export const stateSchema = z.object({
  revision: z.number().int().nonnegative(),
  categories: z.array(z.object({
    id: z.string().min(1), name: z.string().min(1).max(20), color: z.string().regex(/^#[0-9a-f]{6}$/iu),
    icon: z.string().max(CUSTOM_ICON_MAX_LENGTH).optional(),
  }).transform(category => ({
    ...category,
    icon: (() => {
      if (category.icon && isCategoryIcon(category.icon)) return category.icon;
      const packed = category.icon ? packCategoryIcon(category.icon) : '';
      return packed || defaultCategoryIcon[category.id] || 'folder';
    })(),
  }))),
  templates: z.array(z.object({
    id: z.string().min(1), title: z.string().min(1).max(50), description: z.string().max(120), categoryId: z.string(),
    body: z.string().min(1).max(100000), variables: z.array(variableSchema), favorite: z.boolean(), updatedAt: z.string(),
  })),
});

export function createTool(service) {
  return defineTool({
    name: 'prompt_hub',
    description: '管理跨会话共享的提示词模板库。先 list 读取 state.revision，写入时传入该 revision；保存模板、复制、收藏、删除或保存分类，返回最新状态。删除分类后其中模板归入未分类。',
    parameters: {
      action: { type: 'string', required: true, enum: ['list', 'save_template', 'delete_template', 'duplicate_template', 'favorite', 'save_categories'] },
      revision: { type: 'integer', description: '写入操作必填，使用最近 list 返回的 revision。冲突后重新读取再修改。' },
      id: { type: 'string', description: '删除、复制、收藏操作的模板 ID。' },
      favorite: { type: 'boolean', description: 'favorite 操作必填的目标收藏状态。' },
      template: {
        type: 'object', additionalProperties: false, description: 'save_template 的完整模板；新建不传 id。正文变量使用 {{变量名}}。',
        properties: {
          id: { type: 'string' }, title: { type: 'string', required: true, description: '必填，最多 50 字。' },
          description: { type: 'string', description: '最多 120 字。' }, categoryId: { type: 'string' },
          body: { type: 'string', required: true }, favorite: { type: 'boolean' },
          variables: { type: 'array', items: { type: 'object', additionalProperties: false, properties: {
            name: { type: 'string', required: true }, required: { type: 'boolean' }, multiline: { type: 'boolean' }, defaultValue: { type: 'string' },
          } } },
        },
      },
      categories: { type: 'array', description: 'save_categories 的完整分类列表，包含保留项 id=uncategorized；遗漏的自定义分类会被删除。', items: { type: 'object', additionalProperties: false, properties: {
        id: { type: 'string', required: true }, name: { type: 'string', required: true }, color: { type: 'string', description: '六位十六进制颜色，例如 #6366f1。' },
        icon: { type: 'string', description: `分类图标：内置 id（${CATEGORY_ICONS.join('、')}）或自定义 path:…（仅 path 的 d）。` },
      } } },
    },
    output: { schema: { type: 'json' }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    execute: (args, exec) => service.execute(args, exec.signal),
  });
}

export async function apply(ctx) {
  await ctx.effect(async function* () {
    const domain = await ctx.storageDomain.open({
      name: 'dsh_prompt_hub', version: 1, tables: {},
      global: { schema: stateSchema, initial: createInitialState() },
    });
    const service = createPromptHubService(domain.global);
    yield async () => { await service.close(); await domain.close(); };
    new PromptHubRemoteService(ctx, service);
    yield ctx.typert.register(TYPERT_HOST);
    yield ctx.commands.register({
      name: 'prompt-hub', description: '读取及管理提示词模板库', recordInput: false,
      input: { hint: 'JSON 操作参数，例如 {"action":"list"}' },
      async handler({ rawInput, signal }) {
        let payload;
        try { payload = rawInput.trim() ? JSON.parse(rawInput) : { action: 'list' }; }
        catch { return { kind: 'error', text: JSON.stringify({ ok: false, error: '请求必须是有效 JSON', code: 'INVALID_JSON' }) }; }
        const result = await service.execute(payload, signal);
        return { kind: result.ok ? 'success' : 'error', text: JSON.stringify(result) };
      },
    });
    yield ctx.tools.register(createTool(service));
  }, 'prompt-hub resources');
}
