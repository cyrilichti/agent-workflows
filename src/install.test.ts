import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { installWorkflow } from './install.ts';
const config = {
  url: 'http://kestra:8080',
  email: 'local@example.test',
  password: 'test-only',
  workflow: 'id: demo\nnamespace: demo\n',
};
const demoConfig = { ...config, namespace: 'demo', id: 'demo' };

test('the installer registers clean with its activation timestamp', async (t) => {
  const lookups: string[] = [];
  const imports: string[] = [];
  const server = createServer(async (request, response) => {
    if (request.method === 'GET') {
      lookups.push(request.url ?? '');
      response.writeHead(404).end();
      return;
    }

    request.setEncoding('utf8');
    let source = '';
    for await (const chunk of request) source += chunk;
    imports.push(source);
    response.writeHead(200).end();
  });
  server.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');

  await promisify(execFile)(process.execPath, [fileURLToPath(new URL('./install.ts', import.meta.url))], {
    env: {
      ...process.env,
      KESTRA_URL: `http://127.0.0.1:${address.port}`,
      KESTRA_ADMIN_EMAIL: config.email,
      KESTRA_ADMIN_PASSWORD: config.password,
    },
  });

  assert.ok(lookups.includes('/api/v1/main/flows/agent-workflows/clean'));
  assert.ok(!lookups.includes('/api/v1/main/flows/agent-workflows/cleanup'));
  const clean = imports.find((source) => source.startsWith('id: clean\n'));
  assert.ok(clean);
  const activatedAt = clean.match(/^  activatedAt: "([^"]+)"$/m)?.[1];
  assert.ok(activatedAt);
  assert.equal(new Date(activatedAt).toISOString(), activatedAt);
});

test('first initialization imports the YAML with local authentication', async () => {
  const calls: { url: RequestInfo | URL; options: RequestInit }[] = [];
  const fetchImpl: typeof fetch = async (url, options) => {
    assert.ok(options);
    calls.push({ url, options });
    assert.equal(
      new Headers(options.headers).get('Authorization'),
      'Basic ' + Buffer.from('local@example.test:test-only').toString('base64'),
    );
    return new Response('{}', { status: calls.length === 1 ? 404 : 200 });
  };
  assert.equal(await installWorkflow({ ...demoConfig, fetchImpl }), 'created');
  assert.equal(calls[0]?.url, 'http://kestra:8080/api/v1/main/flows/demo/demo');
  assert.equal(calls[1]?.url, 'http://kestra:8080/api/v1/main/flows');
  assert.equal(calls[1]?.options.method, 'POST');
  assert.equal(new Headers(calls[1]?.options.headers).get('Content-Type'), 'application/x-yaml');
  assert.equal(calls[1]?.options.body, config.workflow);
});
test('restarting retains the existing workflow without overwriting edits', async () => {
  let calls = 0;
  assert.equal(
    await installWorkflow({
      ...demoConfig,
      fetchImpl: async () => {
        calls++;
        return Response.json({ id: 'demo', description: 'User edits', revision: 7 });
      },
    }),
    'retained',
  );
  assert.equal(calls, 1);
});
test('the work flow is imported under its own namespace and retained later', async () => {
  const calls: { url: RequestInfo | URL; request: RequestInit | undefined }[] = [];
  const options = {
    ...config,
    namespace: 'agent_workflows',
    id: 'work',
    workflow: 'id: work\nnamespace: agent_workflows\n',
    fetchImpl: (async (url, request) => {
      calls.push({ url, request });
      return new Response('{}', { status: calls.length === 1 ? 404 : 200 });
    }) satisfies typeof fetch,
  };
  assert.equal(await installWorkflow(options), 'created');
  assert.equal(calls[0]?.url, 'http://kestra:8080/api/v1/main/flows/agent_workflows/work');
  assert.equal(calls[1]?.request?.body, options.workflow);
  const existing = await installWorkflow({
    ...options,
    fetchImpl: async (url) => {
      assert.equal(url, calls[0]?.url);
      return Response.json({ id: 'work', revision: 3 });
    },
  });
  assert.equal(existing, 'retained');
});
test('authentication and server failures do not trigger creation', async () => {
  for (const status of [401, 403, 500, 503]) {
    let calls = 0;
    await assert.rejects(
      installWorkflow({
        ...demoConfig,
        fetchImpl: async () => {
          calls++;
          return new Response('private server detail', { status });
        },
      }),
      new RegExp(`lookup failed \\(HTTP ${status}\\)`),
    );
    assert.equal(calls, 1);
  }
});
test('invalid workflows fail without exposing server details or credentials', async () => {
  let calls = 0;
  await assert.rejects(
    installWorkflow({
      ...demoConfig,
      fetchImpl: async () => {
        calls++;
        return new Response('private server detail', { status: calls === 1 ? 404 : 422 });
      },
    }),
    (error) => {
      assert.ok(error instanceof Error);
      return (
      error.message.includes('HTTP 422') &&
      !error.message.includes('private') &&
      !error.message.includes(config.password)
      );
    },
  );
});
test('missing credentials fail before any HTTP call', async () => {
  await assert.rejects(
    installWorkflow({
      ...demoConfig,
      password: '',
      fetchImpl: () => assert.fail('Unexpected request'),
    }),
    /Configure KESTRA/,
  );
});
