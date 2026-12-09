// Basic tests run by the CI/CD pipeline before every deployment.
const { test } = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../app');

function start() {
  return new Promise((resolve) => {
    const server = createApp().listen(0, () => resolve(server));
  });
}

test('GET /api/health returns status ok', async () => {
  const server = await start();
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/health`);
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.status, 'ok');
  } finally {
    server.close();
  }
});

test('POST /api/bookings rejects a booking with missing fields', async () => {
  const server = await start();
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ book_id: 'bk01' }),
    });
    assert.strictEqual(res.status, 400);
  } finally {
    server.close();
  }
});

test('GET /api/admin/bookings is refused without an admin key', async () => {
  const server = await start();
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/admin/bookings`);
    assert.ok([401, 503].includes(res.status));
  } finally {
    server.close();
  }
});
