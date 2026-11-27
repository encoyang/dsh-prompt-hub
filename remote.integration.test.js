import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('./', import.meta.url));
const req = createRequire(root + 'package.json');
const load = name => import(pathToFileURL(req.resolve(name)).href);
const protocolReq = createRequire(req.resolve('@deepseek-ai/dsh-typert-protocol'));
const { Context } = await import(pathToFileURL(protocolReq.resolve('@deepseek-ai/cordis')).href);
const { TypertRegistry } = await load('@deepseek-ai/dsh-typert-registry');
const { TypertGatewayService } = await load('@deepseek-ai/dsh-api-gateway');
const plugin = await import(pathToFileURL(root + 'index.js').href);
const { TYPERT_REMOTE } = await import(pathToFileURL(root + 'remote.js').href);
const dir = await mkdtemp(join(tmpdir(), 'prompt-hub-remote-'));
const file = join(dir, 'global.json');
let opened = 0, closed = 0, commandRegistrations = 0, toolRegistrations = 0;
async function build() {
  const ctx = new Context();
  new TypertRegistry(ctx);
  ctx.provide('remoteAccess', { decide: () => ({ kind: 'allow' }) });
  ctx.provide('storageDomain', { async open(options) {
    opened++;
    let state;
    try { state = options.global.schema.parse(JSON.parse(await readFile(file, 'utf8'))); }
    catch (e) { if (e.code !== 'ENOENT') throw e; state = options.global.initial; }
    return {
      global: { get: () => structuredClone(state), async set(value) {
        const next = options.global.schema.parse(value);
        await writeFile(file, JSON.stringify(next)); state = next;
      } },
      async close() { closed++; },
    };
  } });
  ctx.provide('commands', { register() { commandRegistrations++; return async () => { commandRegistrations--; }; } });
  ctx.provide('tools', { register() { toolRegistrations++; return async () => { toolRegistrations--; }; } });
  const gateway = new TypertGatewayService(ctx, {});
  const fiber = ctx.plugin(plugin);
  await fiber.inertia;
  assert.equal(fiber.state, 2, 'plugin must become ACTIVE');
  const peer = { id: 'test-owner', ctx, principal: { kind: 'owner' }, signal: new AbortController().signal, interactions: 'none', dispose: async () => {} };
  const execute = async payload => JSON.parse(await gateway.invoke({ namespace: 'promptHub', method: 'execute', args: { payload: JSON.stringify(payload) }, peer }));
  return { ctx, fiber, gateway, peer, execute };
}
try {
  const a = await build();
  const d = a.ctx.typert.local.get('promptHub/execute');
  assert.equal(d.id, TYPERT_REMOTE.descriptors[0].id);
  assert.equal(d.invocation.kind, 'direct');
  console.log('PASS: real Cordis plugin ACTIVE and strict global descriptor registered');
  const before = await a.execute({ action: 'list' });
  assert.equal(before.ok, true);
  assert.equal(before.state.revision, 0);
  const saved = await a.execute({ action: 'save_template', revision: before.state.revision, template: { title: 'Gateway persistence test', description: '', categoryId: 'web', body: 'Hello {{name}}' } });
  assert.equal(saved.ok, true);
  assert.equal(saved.state.revision, 1);
  console.log('PASS: real Gateway list/save, no session argument');
  const bad = JSON.parse(await a.gateway.invoke({ namespace: 'promptHub', method: 'execute', args: { payload: 'not json' }, peer: a.peer }));
  assert.equal(bad.code, 'INVALID_JSON');
  await assert.rejects(a.gateway.invoke({ namespace: 'promptHub', method: 'execute', args: { payload: {} }, peer: a.peer }));
  console.log('PASS: malformed JSON and non-string boundary rejected');
  await a.fiber.dispose();
  assert.equal(a.ctx.typert.local.get('promptHub/execute'), undefined);
  assert.equal(a.ctx.get('promptHub'), undefined);
  assert.equal(commandRegistrations, 0);
  assert.equal(toolRegistrations, 0);
  assert.equal(closed, 1);
  await a.ctx.fiber.dispose();
  console.log('PASS: plugin cleanup withdraws service, descriptor, commands, tools and closes domain');
  const b = await build();
  const restored = await b.execute({ action: 'list' });
  assert.equal(restored.ok, true);
  assert.equal(restored.state.revision, 1);
  assert.ok(restored.state.templates.some(t => t.title === 'Gateway persistence test'));
  await b.fiber.dispose();
  await b.ctx.fiber.dispose();
  assert.equal(opened, 2);
  assert.equal(closed, 2);
  console.log('PASS: fresh Cordis/Gateway instance reloads durable saved state and cleans up');
} finally {
  assert.ok(dir.startsWith(join(tmpdir(), 'prompt-hub-remote-'))); await rm(dir, { recursive: true, force: true });
}
