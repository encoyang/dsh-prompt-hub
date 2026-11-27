import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { TYPERT_REMOTE } from './remote.js';
const source = (await readFile(new URL('./client-entry.js', import.meta.url), 'utf8')).replace('export function apply', 'function apply');
function fixture(ids = ['session-a']) {
  let api, mode = 'applied', locale = 'zh', signal;
  const calls = [], cleanup = [];
  const ctx = {
    inject: (dependencies, callback) => { assert.deepEqual(Array.from(dependencies), ['remote.promptHub']); return callback(ctx); },
    remote: { $mount: async descriptor => { assert.equal(descriptor, TYPERT_REMOTE); }, promptHub: { execute: async (payload, abort) => { signal = abort; calls.push(['request', JSON.parse(payload)]); return { ok: true, value: JSON.stringify({ ok: true, state: { revision: 3, categories: [], templates: [] } }) }; } } },
    locale: { getLocale: () => ({ active: locale }), subscribe: () => () => {} },
    sessions: { list: { getSnapshot: () => ({ ids, byId: Object.fromEntries(ids.map(id => [id, { title: id }])) }) }, retainInfo: () => ({ getSnapshot: () => ({ retainedBy: { mainView: 1 } }) }), using: async (id, options, fn) => { calls.push(['using', id, options.source]); return fn({ sessionId: id, binding: { token: id } }); } },
    conversation: { input: { requestDraftInitialization: (binding, options) => { calls.push(['draft', binding.token, options.whenDraftExists, options.prompt]); return mode; } } },
    uiWorkspace: { openSession: id => calls.push(['open', id]) }, layout: { selectPanel: id => calls.push(['panel', id]) },
    slots: { inject: (_name, fn) => fn(), register: () => () => {} }, effect: fn => { const result = fn(); if (typeof result === 'function') cleanup.push(result); },
  };
  vm.runInNewContext(source + '\napply(ctx, {}, (_r, value) => { capture(value); return { Page: () => null }; }, "", { "模板库": "Template library" });', { ctx, capture: value => { api = value; }, TYPERT_REMOTE, AbortController });
  return { api, calls, ctx, cleanup, setMode: value => { mode = value; }, setLocale: value => { locale = value; }, getSignal: () => signal };
}
test('library reads independently of sessions and locale uses active snapshot', async () => {
  const f = fixture([]);
  await f.api.request({ action: 'list' });
  assert.equal(f.calls.filter(row => row[0] === 'request').length, 1);
  assert.equal(f.api.t('模板库'), '模板库');
  f.setLocale('en'); assert.equal(f.api.t('模板库'), 'Template library');
  await f.api.request({ action: 'favorite', id: 'one', favorite: true });
  assert.equal(f.calls.at(-1)[1].revision, 3);
  f.cleanup.forEach(fn => fn()); assert.equal(f.getSignal().aborted, true);
});
test('existing draft requires a choice and never navigates or submits', async () => {
  const f = fixture(); f.setMode('preserved');
  const result = await f.api.sendToSession('hello');
  assert.equal(result.status, 'choose'); assert.equal(result.targetId, 'session-a'); assert.equal(result.hasDraft, true);
  assert.equal(f.calls.find(row => row[0] === 'draft')[2], 'keep');
  assert.equal(f.calls.some(row => row[0] === 'open'), false);
});
test('explicit append preserves host draft semantics and opens conversation', async () => {
  const f = fixture();
  assert.equal((await f.api.sendToSession('hello', 'append', 'session-a')).status, 'applied');
  assert.equal(f.calls.find(row => row[0] === 'draft')[2], 'append');
  assert.deepEqual(f.calls.slice(-2), [['open', 'session-a'], ['panel', null]]);
});
test('revision conflict reaches UI without silently advancing its write revision', async () => {
  const f = fixture(); await f.api.request({ action: 'list' });
  let writes = 0;
  f.ctx.remote.promptHub.execute = async payload => {
    const request = JSON.parse(payload); writes++;
    assert.equal(request.revision, 3);
    return { ok: true, value: JSON.stringify({ ok: false, code: 'REVISION_CONFLICT', error: 'changed' }) };
  };
  await assert.rejects(f.api.request({ action: 'save_categories', categories: [] }), error => error.code === 'REVISION_CONFLICT');
  assert.equal(writes, 1);
});
test('blocked insertion and absent target leave navigation untouched', async () => {
  const f = fixture(); f.setMode('blocked');
  assert.equal((await f.api.sendToSession('hello')).status, 'blocked');
  assert.equal(f.calls.some(row => row[0] === 'open'), false);
  const empty = fixture([]); assert.equal((await empty.api.sendToSession('hello')).status, 'choose');
  assert.equal(empty.calls.length, 0);
});
