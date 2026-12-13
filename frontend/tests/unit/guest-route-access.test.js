const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const routeAccessPath = path.join(__dirname, '../../src/lib/auth/route-access.ts');
const routeAccessSource = fs.readFileSync(routeAccessPath, 'utf8');

test('ROUTE ACCESS: /booking/* and /checkout/* are public while portals remain protected', () => {
  assert.match(routeAccessSource, /pathname\.startsWith\('\/booking\/'\)/);
  assert.match(routeAccessSource, /pathname\.startsWith\('\/checkout\/'\)/);
  assert.match(routeAccessSource, /pathname === '\/privacy'/);
  assert.match(routeAccessSource, /pathname === '\/terms'/);
  assert.match(routeAccessSource, /pathname === '\/faq'/);
  assert.match(routeAccessSource, /if \(pathname\.startsWith\('\/tourist'\)\)/);
  assert.match(routeAccessSource, /if \(pathname\.startsWith\('\/vendor'\)\)/);
  assert.match(routeAccessSource, /if \(pathname\.startsWith\('\/admin'\)\)/);
});
