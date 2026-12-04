// The test hook that points Studio's Cloudflare calls at the stand-in (desktop/cloudflare/test-network.cjs) is
// impossible in a packaged Studio, and takes only a well-formed local address and certificate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { testNetwork } = require('../desktop/cloudflare/test-network.cjs');
const CA = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n';
const env = (value, extra = {}) => ({ SPARK_TEST: '1', SPARK_TEST_CLOUDFLARE: JSON.stringify(value), ...extra });

test('a development checkout started by a test gets the stand-in on 127.0.0.1', () => {
  const network = testNetwork({ env: env({ ca: CA, port: 8443 }), packaged: false });
  assert.equal(network.ca, CA);
  assert.deepEqual(network.resolve('api.cloudflare.com'), { address: '127.0.0.1', port: 8443 });
  assert.deepEqual(network.resolve('anything.workers.dev'), { address: '127.0.0.1', port: 8443 });
});

test('a packaged Studio refuses it, whatever the environment says', () => {
  assert.equal(testNetwork({ env: env({ ca: CA, port: 8443 }), packaged: true }), undefined);
  assert.equal(testNetwork({ env: env({ ca: CA, port: 8443 }) }), undefined, 'unknown counts as packaged');
  assert.equal(testNetwork({ env: env({ ca: CA, port: 8443 }), packaged: 'false' }), undefined);
});

test('without SPARK_TEST=1, or malformed, it is ignored', () => {
  assert.equal(testNetwork({ env: env({ ca: CA, port: 8443 }, { SPARK_TEST: '0' }), packaged: false }), undefined);
  assert.equal(testNetwork({ env: { SPARK_TEST: '1' }, packaged: false }), undefined);
  for (const bad of ['not json', JSON.stringify({ port: 8443 }), JSON.stringify({ ca: 'x', port: 8443 }), JSON.stringify({ ca: CA, port: 0 }), JSON.stringify({ ca: CA, port: '8443' }), JSON.stringify({ ca: CA, port: 70000 }), JSON.stringify({ ca: CA, port: 8443, host: 'evil.example' }).replace('8443', '1.5')]) {
    assert.equal(testNetwork({ env: { SPARK_TEST: '1', SPARK_TEST_CLOUDFLARE: bad }, packaged: false }), undefined, bad);
  }
});
