import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import * as plugin from './index.js';
import { createInitialState } from './model.js';

const req = createRequire(import.meta.url);
// Optional installed-package root lets this regression exercise the running DSH
// release without changing its profile. Normal npm test uses devDependencies.
const storageReq = process.env.DSH_STORAGE_TEST_PACKAGE_ROOT
  ? createRequire(join(process.env.DSH_STORAGE_TEST_PACKAGE_ROOT, 'package.json'))
  : req;
const load = (resolver, name) => import(pathToFileURL(resolver.resolve(name)).href);
const protocolReq = createRequire(req.resolve('@deepseek-ai/dsh-typert-protocol'));
const { Context } = await load(protocolReq, '@deepseek-ai/cordis');
const { Storage } = await load(storageReq, '@deepseek-ai/dsh-storage');
const jsonPlugin = await load(storageReq, '@deepseek-ai/dsh-storage-json');
const domainPlugin = await load(storageReq, '@deepseek-ai/dsh-storage-domain');
const { TypertRegistry } = await load(req, '@deepseek-ai/dsh-typert-registry');
const { TypertGatewayService } = await load(req, '@deepseek-ai/dsh-api-gateway');

async function withDirectory(run) {
  const prefix = join(tmpdir(), 'prompt-hub-real-storage-');
  const directory = await mkdtemp(prefix);
  try { await run(directory); }
  finally {
    assert.ok(directory.startsWith(prefix), 'only remove this test’s unique temporary directory');
    await rm(directory, { recursive: true, force: true });
  }
}

async function mountStorage(ctx, directory) {
  new Storage(ctx);
  const jsonFiber = ctx.plugin(jsonPlugin, { root: directory });
  await jsonFiber.inertia;
  assert.equal(jsonFiber.state, 2, 'real JSON backend must become ACTIVE');
  const domainFiber = ctx.plugin(domainPlugin, { backend: 'json' });
  await domainFiber.inertia;
  assert.equal(domainFiber.state, 2, 'real storage domain plugin must become ACTIVE');
  assert.equal(ctx.storage.domain, ctx.storageDomain);
  return ctx.storageDomain;
}

const spec = name => ({
  name, version: 1, tables: {},
  global: { schema: plugin.stateSchema, initial: createInitialState() },
});

test('real domain/JSON storage rejects the old hyphenated name and releases failed opens', async () => {
  await withDirectory(async directory => {
    const ctx = new Context();
    try {
      const facility = await mountStorage(ctx, directory);
      for (let attempt = 0; attempt < 2; attempt++) {
        await assert.rejects(facility.open(spec('dsh-prompt-hub')), error => {
          assert.equal(error.code, 'malformed-medium');
          assert.match(error.message, /invalid unit name 'dsh-prompt-hub'/u);
          return true;
        });
        assert.equal(facility.get('dsh-prompt-hub'), undefined);
      }
      assert.deepEqual(await readdir(directory), [], 'invalid opens must not create storage files');
      const valid = await facility.open(spec('dsh_prompt_hub'));
      assert.equal(valid.global.get().revision, 0);
      await valid.close();
      assert.equal(facility.get('dsh_prompt_hub'), undefined);
      const reopened = await facility.open(spec('dsh_prompt_hub'));
      await reopened.close();
    } finally { await ctx.fiber.dispose(); }
  });
});

async function mountHub(directory) {
  const ctx = new Context();
  try {
    const facility = await mountStorage(ctx, directory);
    new TypertRegistry(ctx);
    ctx.provide('remoteAccess', { decide: () => ({ kind: 'allow' }) });
    const registrations = { commands: 0, tools: 0 };
    for (const key of ['commands', 'tools']) {
      ctx.provide(key, { register() {
        registrations[key]++;
        return async () => { registrations[key]--; };
      } });
    }
    const gateway = new TypertGatewayService(ctx, {});
    const fiber = ctx.plugin(plugin);
    await fiber.inertia;
    assert.equal(fiber.state, 2, 'Prompt Hub must activate against real storage, including backend name validation');
    const domain = facility.get('dsh_prompt_hub');
    assert.ok(domain, 'plugin must open its production storage domain');
    assert.deepEqual(registrations, { commands: 1, tools: 1 });
    const peer = { id: 'storage-test-owner', ctx, principal: { kind: 'owner' }, signal: new AbortController().signal, interactions: 'none', dispose: async () => {} };
    const execute = async payload => JSON.parse(await gateway.invoke({
      namespace: 'promptHub', method: 'execute', args: { payload: JSON.stringify(payload) }, peer,
    }));
    return { ctx, facility, fiber, domain, registrations, execute };
  } catch (error) {
    await ctx.fiber.dispose();
    throw error;
  }
}

test('Prompt Hub activates, persists through real JSON, releases its domain, and reloads after restart', async () => {
  await withDirectory(async directory => {
    const first = await mountHub(directory);
    let saved;
    const backend = first.ctx.storage.backend.get('json');
    try {
      const initial = await first.execute({ action: 'list' });
      assert.equal(initial.ok, true);
      assert.equal(initial.state.revision, 0);
      saved = await first.execute({ action: 'save_template', revision: 0, template: {
        title: 'Real JSON persistence regression', description: '', categoryId: 'web', body: 'Hello {{name}}',
      } });
      assert.equal(saved.ok, true);
      assert.equal(saved.state.revision, 1);
      const disk = JSON.parse(await readFile(join(directory, 'dsh_prompt_hub.json'), 'utf8'));
      assert.deepEqual(disk.unit, { name: 'dsh_prompt_hub', version: 1 });
      assert.deepEqual(disk.global, saved.state, 'successful gateway write must already be durable');
      await first.fiber.dispose();
      assert.equal(first.facility.get('dsh_prompt_hub'), undefined, 'consumer disposal must release domain name');
      assert.throws(() => first.domain.global.get(), error => error.code === 'closed');
      assert.equal(first.ctx.typert.local.get('promptHub/execute'), undefined);
      assert.equal(first.ctx.get('promptHub'), undefined);
      assert.deepEqual(first.registrations, { commands: 0, tools: 0 });
      const reopened = await first.facility.open(spec('dsh_prompt_hub'));
      assert.deepEqual(reopened.global.get(), saved.state, 'released name must reopen through same real backend');
      await reopened.close();
    } finally { await first.ctx.fiber.dispose(); }
    await assert.rejects(backend.kv.open({ name: 'dsh_prompt_hub', version: 1, tables: [], hasGlobal: true }), error => error.code === 'closed');

    const second = await mountHub(directory);
    try {
      const restored = await second.execute({ action: 'list' });
      assert.equal(restored.ok, true);
      assert.deepEqual(restored.state, saved.state, 'fresh Cordis, facility and JSON backend must restore saved templates');
    } finally { await second.ctx.fiber.dispose(); }
  });
});
