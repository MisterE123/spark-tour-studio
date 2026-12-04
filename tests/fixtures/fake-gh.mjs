// A stand-in for the GitHub sign-in tool (gh) for tests/github-sign-in.test.mjs. Run as `node fake-gh.mjs <gh arguments>`
// (the test passes it as gh.prefix, so the same thing runs on Windows and elsewhere, without a .cmd file).
// What it answers comes from the JSON file named by FAKE_GH_STATE: {mode, scopes?, login?, status?, statusCode?}.
import fs from 'node:fs';
const file = process.env.FAKE_GH_STATE;
const state = JSON.parse(fs.readFileSync(file, 'utf8'));
const args = process.argv.slice(2);
// Studio runs several of these at once (the status asks GitHub its questions together): the state file is only ever
// replaced whole (written aside, then renamed), so no run reads it half written, and each call is appended to its own log.
const save = () => { const {calls: _calls, ...rest} = state; fs.writeFileSync(file + '.next', JSON.stringify(rest)); fs.renameSync(file + '.next', file); };
const out = text => process.stdout.write(text), err = text => process.stderr.write(text);
fs.appendFileSync(file + '.calls', JSON.stringify(args.join(' ')) + '\n');
if (args[0] === '--version') { out('gh version 2.102.0 (2026-11-20)\n'); process.exit(0); }
if (args[0] === 'auth' && args[1] === 'status') { out(state.status ?? ''); process.exit(state.statusCode ?? 0); }
if (args[0] === 'auth' && args[1] === 'login') {
  err('! First copy your one-time code: ABCD-EFGH\nOpen this URL to continue in your web browser: https://github.com/login/device\n');
  // The person finishes in the browser: from now on the tool is signed in, as this test asks.
  setTimeout(() => { Object.assign(state, state.afterLogin ?? {mode: 'signed-in'}); save(); err('✓ Authentication complete.\n✓ Logged in as ' + (state.login ?? 'tour-author') + '\n'); process.exit(0); }, 50);
} else if (args[0] === 'api') {
  const include = args.includes('--include') && state.mode !== 'no-include';
  const login = state.login ?? 'tour-author';
  const ok = (headers, body) => { out(include ? 'HTTP/2.0 200 OK\r\n' + headers.map(h => h + '\r\n').join('') + '\r\n' + body : body); process.exit(0); };
  switch (state.mode) {
    case 'signed-in': case 'no-include': ok(['Content-Type: application/json; charset=utf-8', 'X-Oauth-Scopes: ' + (state.scopes ?? 'gist, read:org, repo')], JSON.stringify({login, id: 1, email: 'someone@example.com'})); break;
    case 'fine-grained': ok(['Content-Type: application/json; charset=utf-8'], JSON.stringify({login, id: 1})); break;
    case 'signed-out': err('To get started with GitHub CLI, please run:  gh auth login\nAlternatively, populate the GH_TOKEN environment variable with a GitHub API authentication token.\n'); process.exit(4); break;
    case 'bad-token': if (include) out('HTTP/2.0 401 Unauthorized\r\nContent-Type: application/json\r\n\r\n'); out('{"message":"Bad credentials","documentation_url":"https://docs.github.com/rest","status":"401"}'); err('gh: Bad credentials (HTTP 401)\n'); process.exit(1); break;
    case 'offline': err('error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com\nGet "https://api.github.com/user": dial tcp: lookup api.github.com: no such host\n'); process.exit(1); break;
    // As gh prints them live (issue #48): offline (only these two lines), and a proxy that refuses the connection on Windows.
    case 'offline-live': err('error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com\n'); process.exit(1); break;
    case 'proxy-refused': err('Get "https://api.github.com/user": proxyconnect tcp: dial tcp 127.0.0.1:9:connectex: No connection could be made because the target machine actively refused it.\n'); process.exit(1); break;
    case 'certificate': err('Get "https://api.github.com/user": tls: failed to verify certificate: x509: certificate signed by unknown authority\n'); process.exit(1); break;
    case 'slow': setTimeout(() => process.exit(0), 60000); break;
    default: err('panic: runtime error: index out of range [3] with length 3 (token gho_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8 in use)\n'); process.exit(2);
  }
} else { err('unknown command ' + args.join(' ') + '\n'); process.exit(1); }
