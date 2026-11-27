// Explicit Typert contribution for this plain-JavaScript plugin. Shared by
// Host registration and Client $mount; no compiler reflection is required.
const stringCodec = Object.freeze({
  mode: 'strict',
  typeSymbol: 'string',
  create: () => ({
    parse(value) {
      if (typeof value !== 'string') throw new TypeError('Expected a string');
      return value;
    },
  }),
  jsonSchema: { type: 'string' },
});

export const TYPERT_REMOTE = Object.freeze({
  package: 'dsh-prompt-hub',
  descriptors: Object.freeze([Object.freeze({
    id: 'dsh-prompt-hub#promptHub/execute',
    service: 'promptHub',
    namespace: 'promptHub',
    method: 'execute',
    invocation: { kind: 'direct' },
    parameters: [{ name: 'payload', wire: 'payload', source: 'json', codec: stringCodec }],
    cancellation: { parameter: 'signal' },
    result: stringCodec,
    description: 'Read and update the profile-wide prompt library without a session.',
  })]),
});

export const TYPERT_HOST = Object.freeze({
  package: TYPERT_REMOTE.package,
  face: 'host',
  schemas: [],
  model: { services: [], events: [], objects: [] },
  invocations: TYPERT_REMOTE.descriptors,
});
