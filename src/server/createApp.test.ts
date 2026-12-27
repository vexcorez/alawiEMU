import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createApp } from './createApp';

async function withServer(run: (baseUrl: string) => Promise<void>): Promise<void> {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await run(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
}

test('GET /api/health returns beta operational status without secret config leaks', async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cross-origin-opener-policy'), 'same-origin');
    assert.equal(res.headers.get('cross-origin-embedder-policy'), 'credentialless');
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.ok, true);
    assert.equal(body.status, 'operational');
    assert.equal(body.beta, true);
    assert.equal(typeof body.cloudSyncReady, 'boolean');
    assert.equal(body.serviceKeyConfigured, undefined);
    assert.equal(body.hasAnyCloudEnv, undefined);
    assert.equal(body.adminProvisioningReady, undefined);
  });
});

test('GET /api/runtime-config exposes boolean readiness without service secrets', async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/runtime-config`);
    assert.equal(res.status, 200);
    const rawText = await res.text();
    const body = JSON.parse(rawText) as Record<string, unknown>;
    assert.equal(typeof body.configured, 'boolean');
    assert.equal(rawText.includes('service_role'), false);
    assert.equal(rawText.includes('sb_secret_'), false);
  });
});

test('POST /api/auth/signup validates email and password with 400 JSON errors', async () => {
  await withServer(async (baseUrl) => {
    const badEmail = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'not-an-email',
        displayName: 'Tester',
        password: 'password123',
      }),
    });
    assert.equal(badEmail.status, 400);
    const errBody = (await badEmail.json()) as { error?: string };
    assert.ok(typeof errBody.error === 'string' && errBody.error.length > 0);

    const shortPw = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'tester@example.com',
        displayName: 'Tester',
        password: 'short',
      }),
    });
    assert.equal(shortPw.status, 400);
  });
});

test('POST /api/auth/login rate-limits repeated bursts with 429 JSON', async () => {
  await withServer(async (baseUrl) => {
    const statuses: number[] = [];
    for (let i = 0; i < 16; i += 1) {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-for': '203.0.113.99',
        },
        body: JSON.stringify({
          identifier: 'nobody@example.com',
          password: 'wrong-password-123',
        }),
      });
      statuses.push(res.status);
    }
    assert.equal(statuses[15], 429);
  });
});

test('Authenticated save endpoints reject anonymous callers with 401 JSON', async () => {
  await withServer(async (baseUrl) => {
    const getRes = await fetch(`${baseUrl}/api/me/saves`);
    assert.equal(getRes.status, 401);

    const postRes = await fetch(`${baseUrl}/api/me/saves`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ romHash: 'abc' }),
    });
    assert.equal(postRes.status, 401);
  });
});

test('Malformed JSON returns 400 JSON and unknown /api paths return 404 JSON', async () => {
  await withServer(async (baseUrl) => {
    const badJson = await fetch(`${baseUrl}/api/validate/cheat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad-json',
    });
    assert.equal(badJson.status, 400);
    const badJsonBody = (await badJson.json()) as { error?: string };
    assert.ok(typeof badJsonBody.error === 'string');

    const notFound = await fetch(`${baseUrl}/api/does-not-exist-route`);
    assert.equal(notFound.status, 404);
    const notFoundBody = (await notFound.json()) as { error?: string };
    assert.equal(notFoundBody.error, 'API route not found.');
  });
});

test('POST /api/me/delete-data rejects anonymous callers and GET /api/community/feed excludes session spam', async () => {
  await withServer(async (baseUrl) => {
    const delRes = await fetch(`${baseUrl}/api/me/delete-data`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmText: 'DELETE', deleteAccount: true }),
    });
    assert.equal(delRes.status, 401);

    const feedRes = await fetch(`${baseUrl}/api/community/feed?scope=global`);
    assert.equal(feedRes.status, 200);
    const feedBody = (await feedRes.json()) as { items: Array<{ activityType: string }> };
    assert.equal(Array.isArray(feedBody.items), true);
    assert.equal(
      feedBody.items.some((i) => i.activityType === 'started_playing' || i.activityType === 'imported_game'),
      false
    );
  });
});
