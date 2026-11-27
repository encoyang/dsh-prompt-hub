import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState, createPromptHubService, parseVariables, reconcileVariables, renderTemplate, UNCATEGORIZED } from './model.js';

function fixture(initial = createInitialState('2026-01-01T00:00:00.000Z')) {
  let state = structuredClone(initial), nextId = 0, writes = 0, rejectNext = false;
  const store = {
    get: () => structuredClone(state),
    async set(value) {
      await Promise.resolve();
      if (rejectNext) { rejectNext = false; throw new Error('disk full'); }
      state = structuredClone(value); writes++;
    },
  };
  return { service: createPromptHubService(store, { now: () => '2026-02-01T00:00:00.000Z', makeId: () => `new-${++nextId}` }),
    state: () => structuredClone(state), writes: () => writes, failNext: () => { rejectNext = true; } };
}
const draft = (extra = {}) => ({ title: '新模板', description: '说明', categoryId: 'web', body: '你好 {{姓名}}', ...extra });

test('variables keep first-occurrence order and whitespace-normalized names', () => {
  assert.deepEqual(parseVariables('{{ 姓名 }}：{{目标}}，{{姓名}} / CSS { color: red }'), ['姓名', '目标']);
  for (const body of ['{{}}', '{{  }}', '{{x', 'x}}', '{{a{{b}}}}', '{{{name}}}', '{{a\nb}}']) {
    assert.throws(() => parseVariables(body), undefined, body);
  }
});

test('variable metadata follows variable name and removed variables disappear', () => {
  assert.deepEqual(reconcileVariables('{{旧变量}} {{新变量}} {{旧变量}}', [
    { name: '旧变量', required: false, multiline: true, defaultValue: '已有值' },
    { name: '已删除', required: true, defaultValue: '删除' },
  ]), [
    { name: '旧变量', required: false, multiline: true, defaultValue: '已有值' },
    { name: '新变量', required: true, multiline: false, defaultValue: '' },
  ]);
});

test('render performs a single pass and preserves literal dollar signs and replacement syntax', () => {
  const template = { body: '{{a}}|{{b}}|{{a}}', variables: [{ name: 'b', required: false, defaultValue: '默认值' }] };
  assert.equal(renderTemplate(template, { a: '{{b}} $& $` $\' ' }), '{{b}} $& $` $\' |默认值|{{b}} $& $` $\' ');
  assert.throws(() => renderTemplate(template, { a: '  ' }), /请填写a/u);
  assert.equal(renderTemplate({ body: '{{x}}', variables: [{ name: 'x', required: false }] }, { x: '' }), '');
});

test('initial state has seven subject categories and uncategorized with valid examples', () => {
  const state = createInitialState();
  assert.equal(state.categories.length, 8);
  for (const category of state.categories) {
    assert.ok(category.icon, category.id);
    const examples = state.templates.filter(item => item.categoryId === category.id);
    if (category.id === 'uncategorized') assert.equal(examples.length, 1);
    else assert.ok(examples.length >= 6, category.id);
    for (const item of examples) assert.deepEqual(item.variables.map(variable => variable.name), parseVariables(item.body));
  }
});

test('save_categories accepts icon ids and defaults missing icons', async () => {
  const f = fixture();
  const categories = f.state().categories.map(item => item.id === 'web' ? { ...item, icon: 'star' } : { id: item.id, name: item.name, color: item.color });
  const result = await f.service.execute({ action: 'save_categories', revision: 0, categories });
  assert.equal(result.ok, true);
  assert.equal(result.state.categories.find(item => item.id === 'web').icon, 'star');
  assert.equal(result.state.categories.find(item => item.id === 'image').icon, 'image');
  const bad = await f.service.execute({ action: 'save_categories', revision: 1, categories: [{ id: 'web', name: '网页', color: '#6366f1', icon: 'nope' }] });
  assert.equal(bad.ok, false);
  const customPath = 'path:M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z';
  const custom = await f.service.execute({
    action: 'save_categories',
    revision: 1,
    categories: f.state().categories.map(item => item.id === 'image' ? { ...item, icon: customPath } : item),
  });
  assert.equal(custom.ok, true);
  assert.equal(custom.state.categories.find(item => item.id === 'image').icon, customPath);
  const longPath = `path:${'M0 0h10v10H0z '.repeat(400).trim()}`;
  assert.ok(longPath.length > 2001 && longPath.length <= 12000);
  const long = await f.service.execute({
    action: 'save_categories',
    revision: 2,
    categories: f.state().categories.map(item => item.id === 'office' ? { ...item, icon: longPath } : item),
  });
  assert.equal(long.ok, true);
  assert.equal(long.state.categories.find(item => item.id === 'office').icon, longPath);
  const scripted = await f.service.execute({
    action: 'save_categories',
    revision: 3,
    categories: [{ id: 'web', name: '网页', color: '#6366f1', icon: 'path:<script>alert(1)</script>' }],
  });
  assert.equal(scripted.ok, false);
  const rawSvg = '<svg viewBox="0 0 1024 1024"><path d="M128 448h768V384a64 64 0 0 0-64-64H192a64 64 0 0 0-64 64z"></path><path d="M0 0h10v10H0z"></path></svg>';
  const fromSvg = await f.service.execute({
    action: 'save_categories',
    revision: 3,
    categories: f.state().categories.map(item => item.id === 'office' ? { ...item, icon: rawSvg } : item),
  });
  assert.equal(fromSvg.ok, true);
  // First path alone wins over the joined dual-path candidate.
  assert.equal(fromSvg.state.categories.find(item => item.id === 'office').icon, 'path:M128 448h768V384a64 64 0 0 0-64-64H192a64 64 0 0 0-64 64z');
});

test('concurrent mutations at the same revision have one winner and no lost write', async () => {
  const f = fixture();
  const results = await Promise.all([
    f.service.execute({ action: 'save_template', revision: 0, template: draft({ title: 'A' }) }),
    f.service.execute({ action: 'save_template', revision: 0, template: draft({ title: 'B' }) }),
  ]);
  assert.equal(results.filter(result => result.ok).length, 1);
  assert.equal(results.find(result => !result.ok).code, 'REVISION_CONFLICT');
  assert.equal(f.state().revision, 1);
  assert.equal(f.writes(), 1);
  assert.equal(f.state().templates[0].title, 'A');
});

test('failed durable write leaves state unchanged and the queue recovers', async () => {
  const f = fixture();
  f.failNext();
  const failed = await f.service.execute({ action: 'save_template', revision: 0, template: draft() });
  assert.equal(failed.code, 'STORAGE_ERROR');
  assert.equal(f.state().revision, 0);
  const success = await f.service.execute({ action: 'save_template', revision: 0, template: draft() });
  assert.equal(success.ok, true);
  assert.equal(success.state.revision, 1);
});

test('category deletion moves templates atomically to reserved uncategorized category', async () => {
  const f = fixture();
  const before = f.state();
  const result = await f.service.execute({ action: 'save_categories', revision: 0, categories: before.categories.filter(item => !['web', UNCATEGORIZED].includes(item.id)) });
  assert.equal(result.ok, true);
  assert.ok(result.state.categories.some(item => item.id === UNCATEGORIZED));
  for (const item of before.templates.filter(item => item.categoryId === 'web')) {
    assert.equal(result.state.templates.find(template => template.id === item.id).categoryId, UNCATEGORIZED);
  }
  assert.equal(f.writes(), 1);
  assert.equal(result.state.revision, 1);
});

test('save preserves metadata, duplicate creates independent copy, favorite and delete work', async () => {
  const f = fixture();
  let result = await f.service.execute({ action: 'save_template', revision: 0, template: draft({ variables: [{ name: '姓名', required: false, multiline: true, defaultValue: '小明' }] }) });
  const id = result.state.templates[0].id;
  result = await f.service.execute({ action: 'save_template', revision: 1, template: draft({ id, body: '您好 {{姓名}} {{目标}}' }) });
  assert.deepEqual(result.state.templates[0].variables[0], { name: '姓名', required: false, multiline: true, defaultValue: '小明' });
  result = await f.service.execute({ action: 'duplicate_template', revision: 2, id });
  const duplicate = result.state.templates[0];
  assert.notEqual(duplicate.id, id);
  assert.match(duplicate.title, /副本/u);
  assert.deepEqual(duplicate.variables, result.state.templates[1].variables);
  result = await f.service.execute({ action: 'favorite', revision: 3, id: duplicate.id, favorite: true });
  assert.equal(result.state.templates[0].favorite, true);
  assert.equal(result.state.templates[1].favorite, false);
  result = await f.service.execute({ action: 'delete_template', revision: 4, id });
  assert.equal(result.state.templates.some(item => item.id === id), false);
  assert.equal(result.state.templates.some(item => item.id === duplicate.id), true);
});

test('validation failures never persist or advance revision', async () => {
  const f = fixture();
  const longTitle = await f.service.execute({ action: 'save_template', revision: 0, template: draft({ title: '字'.repeat(51) }) });
  assert.equal(longTitle.ok, false);
  assert.match(longTitle.error, /标题不能超过 50/u);
  const longDescription = await f.service.execute({ action: 'save_template', revision: 0, template: draft({ description: '字'.repeat(121) }) });
  assert.equal(longDescription.ok, false);
  assert.match(longDescription.error, /描述不能超过 120/u);
  for (const template of [draft({ title: '' }), draft({ body: ' ' }), draft({ body: '{{ }}' }), draft({ categoryId: 'missing' }), draft({ id: 'missing' })]) {
    const result = await f.service.execute({ action: 'save_template', revision: 0, template });
    assert.equal(result.ok, false);
  }
  assert.equal((await f.service.execute({ action: 'delete_template', revision: 0, id: 'missing' })).code, 'NOT_FOUND');
  assert.equal((await f.service.execute({ action: 'favorite', revision: 0, id: 'example-1', favorite: 'false' })).ok, false);
  assert.equal((await f.service.execute({ action: 'save_categories', revision: 0, categories: [{ id: 'one', name: '重复' }, { id: 'two', name: '重复' }] })).ok, false);
  assert.equal((await f.service.execute({ action: 'save_template', template: draft() })).code, 'REVISION_CONFLICT');
  assert.equal(f.writes(), 0);
  assert.equal(f.state().revision, 0);
});

test('returned state does not leak mutations and aborted or closed calls cannot write', async () => {
  const f = fixture();
  const listed = await f.service.execute({ action: 'list' });
  listed.state.templates[0].title = '外部更改';
  assert.notEqual(f.state().templates[0].title, '外部更改');
  const signal = AbortSignal.abort();
  assert.equal((await f.service.execute({ action: 'delete_template', revision: 0, id: 'example-1' }, signal)).code, 'ABORTED');
  await f.service.close();
  assert.equal((await f.service.execute({ action: 'list' })).code, 'CLOSED');
  assert.equal(f.writes(), 0);
});
