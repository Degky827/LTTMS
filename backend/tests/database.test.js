const test = require('node:test');
const assert = require('node:assert/strict');
const { prisma, checkDBHealth, isDBConnected, disconnectDB } = require('../src/config/database');

test('DATABASE: prisma client singleton and health check contract', () => {
  assert.ok(prisma, 'prisma client must be exported');
  const health = checkDBHealth();
  assert.equal(typeof health.status, 'string');
  assert.equal(typeof health.readyState, 'number');
  assert.equal(typeof health.stateLabel, 'string');
  assert.equal(health.dialect, 'postgresql');
  assert.equal(health.orm, 'prisma');
  assert.equal(health.provider, 'neon');
  if (!isDBConnected()) {
    assert.equal(health.status, 'down');
    assert.equal(health.stateLabel, 'disconnected');
  }
});

test('DATABASE: disconnectDB handles already disconnected state gracefully', async () => {
  await assert.doesNotReject(async () => {
    await disconnectDB();
  });
});
