import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import * as hostPlugin from './index.js';
import { TYPERT_REMOTE } from './remote.js';

const require = createRequire(import.meta.url);
const load = name => import(pathToFileURL(require.resolve(name)).href);
const protocolRequire = createRequire(require.resolve('@deepseek-ai/dsh-typert-protocol'));
const { Context } = await import(pathToFileURL(protocolRequire.resolve('@deepseek-ai/cordis')).href);
const { TypertRegistry } = await load('@deepseek-ai/dsh-typert-registry');
const { TypertGatewayService } = await load('@deepseek-ai/dsh-api-gateway');
const clientGateway = await load('@deepseek-ai/dsh-api-gateway/client');
const source = (await readFile(new URL('./client-entry.js', import.meta.url), 'utf8')).replace('export function apply', 'function apply');

// Only the transport is in-process. Both ends use installed Cordis, Typert and
// Gateway implementations, including Client namespace mounting and inject checks.
test('client library loads and writes through real Cordis Remote and Host Gateway', { timeout: 10000 }, async () => {
  const host = new Context();
  const client = new Context();
  let api, pluginContext, lastSignal;
  let ready;
  const apiReady = new Promise(resolve => { ready = resolve; });
  const calls = [];
  try {
    new TypertRegistry(host);
    host.provide('remoteAccess', { decide: () => ({ kind: 'allow' }) });
    host.provide('storageDomain', { async open(options) {
      let state = structuredClone(options.global.initial);
      return { global: { get: () => structuredClone(state), async set(value) { state = options.global.schema.parse(value); } }, async close() {} };
    } });
    host.provide('commands', { register: () => () => {} });
    host.provide('tools', { register: () => () => {} });
    const gateway = new TypertGatewayService(host, {});
    const hostFiber = host.plugin(hostPlugin);
    await hostFiber.inertia;
    assert.equal(hostFiber.state, 2);
    const peer = { id: 'client-integration', ctx: host, principal: { kind: 'owner' }, signal: new AbortController().signal, interactions: 'none', dispose: async () => {} };

    new TypertRegistry(client);
    client.provide('connection', {
      interactions: 'none',
      rpc: {
        // Presence prevents opening an unused lifecycle WebSocket in this test.
        open() { throw new Error('No streams expected'); },
        async call(base, endpoint, payload, signal) {
          assert.equal(base, '/api');
          calls.push({ endpoint, args: payload.args });
          lastSignal = signal;
          const [namespace, method] = endpoint.split('/');
          return { ok: true, value: await gateway.invoke({ namespace, method, args: payload.args, peer: { ...peer, signal } }) };
        },
      },
    });
    const gatewayFiber = client.plugin(clientGateway);
    await gatewayFiber.inertia;
    assert.equal(gatewayFiber.state, 2);
    client.provide('locale', { getLocale: () => ({ active: 'zh' }), subscribe: () => () => {} });
    client.provide('slots', { inject: (_name, callback) => callback(), register: () => () => {} });
    const pluginFiber = client.plugin({
      name: 'prompt-hub-client-integration',
      inject: ['remote', 'locale', 'slots'],
      apply(ctx) {
        pluginContext = ctx;
        vm.runInNewContext(source + '\napply(ctx, {}, (_react, value) => { capture(value); return { Page: () => null }; }, "", {});', { ctx, capture: value => { api = value; ready(); }, TYPERT_REMOTE, AbortController });
      },
    });
    await pluginFiber.inertia;
    assert.equal(pluginFiber.state, 2);
    await apiReady;
    const before = await api.request({ action: 'list' });
    assert.equal(before.revision, 0);
    assert.ok(before.templates.length > 0);
    // Mounting contributes a new service; it does not change caller inject.
    assert.throws(() => pluginContext.remote.promptHub, /without inject/);
    const saved = await api.request({ action: 'save_template', template: { title: 'Real client save', body: 'Hello {{name}}', categoryId: 'web' } });
    assert.equal(saved.revision, 1);
    assert.ok(saved.templates.some(template => template.title === 'Real client save'));
    assert.equal(calls.length, 2);
    assert.equal(calls[0].endpoint, 'promptHub/execute');
    assert.deepEqual(Object.keys(calls[0].args), ['payload']);
    assert.equal(JSON.parse(calls[1].args.payload).revision, 0);
    await pluginFiber.dispose();
    assert.equal(lastSignal.aborted, true);
    assert.equal(client.get('remote.promptHub'), undefined);
  } finally {
    await client.fiber.dispose();
    await host.fiber.dispose();
  }
});
