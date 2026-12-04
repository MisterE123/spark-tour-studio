'use strict';
// Tests only: whether Studio may point its Cloudflare calls at the local stand-in (tests/stand-in/cloudflare.mjs).
//
// SPARK_TEST_CLOUDFLARE={"ca":"<PEM>","port":<n>} with SPARK_TEST=1 sends every Cloudflare call, the pasted
// token included, to 127.0.0.1:<port> and trusts the given certificate authority. That would hand the
// token to whatever listens there, so it is refused in a packaged Studio, whatever the environment
// says: only a development checkout (`app.isPackaged` false) started by a test can use it.
//
// testNetwork({ env, packaged }) -> { ca, resolve() } | undefined. Pure: main.cjs passes process.env and
// app.isPackaged. Anything malformed is ignored (undefined): Studio then talks to Cloudflare itself.

function testNetwork({ env = {}, packaged = true } = {}) {
  if (packaged !== false) return undefined;
  if (env.SPARK_TEST !== '1' || typeof env.SPARK_TEST_CLOUDFLARE !== 'string' || !env.SPARK_TEST_CLOUDFLARE) return undefined;
  let value;
  try {
    value = JSON.parse(env.SPARK_TEST_CLOUDFLARE);
  } catch {
    return undefined;
  }
  const ca = value?.ca;
  const port = value?.port;
  if (typeof ca !== 'string' || !ca.includes('BEGIN CERTIFICATE')) return undefined;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return undefined;
  // Only this computer: the stand-in listens on 127.0.0.1.
  return { ca, resolve: () => ({ address: '127.0.0.1', port }) };
}

module.exports = { testNetwork };
