const test = require('node:test');
const assert = require('node:assert');
const http = require('http'), path = require('path'), cp = require('child_process');

// Spawn the real dev server (PORT=0 -> ephemeral port, announced on stdout) and probe it over HTTP.
let child, base;

function req(method, p) {
  return new Promise((resolve, reject) => {
    const r = http.request(base, { method, path: p }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    r.on('error', reject);
    r.end();
  });
}

test.before(async () => {
  child = cp.spawn('node', [path.join(__dirname, '..', '..', 'tools', 'serve.js')], { env: Object.assign({}, process.env, { PORT: '0' }) });
  base = await new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error('server did not announce a port; output: ' + out)), 10000);
    child.stdout.on('data', (d) => {
      out += d;
      const m = out.match(/localhost:(\d+)/);
      if (m) { clearTimeout(timer); resolve('http://127.0.0.1:' + m[1]); }
    });
    child.on('exit', (code) => { clearTimeout(timer); reject(new Error('server exited early with code ' + code + '; output: ' + out)); });
  });
});

test.after(() => { if (child) child.kill(); });

test('dev server serves files and survives malformed URLs', async () => {
  const ok = await req('GET', '/index.html');
  assert.equal(ok.status, 200);

  // the crash regression: a null byte in the path must be a 400, not a dead process
  const nul = await req('GET', '/%00');
  assert.equal(nul.status, 400);
  const stillUp = await req('GET', '/index.html');
  assert.equal(stillUp.status, 200);

  const badEncoding = await req('GET', '/%zz');
  assert.equal(badEncoding.status, 400);
});

test('dev server refuses non-GET/HEAD methods with 405 + Allow', async () => {
  for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS']) {
    const res = await req(method, '/index.html');
    assert.equal(res.status, 405, method);
    assert.equal(res.headers.allow, 'GET, HEAD', method);
  }
});

test('dev server keeps its existing guards: HEAD, traversal, dotfiles', async () => {
  const head = await req('HEAD', '/index.html');
  assert.equal(head.status, 200);
  assert.equal(head.body.length, 0);

  const traversal = await req('GET', '/..%2f..%2fetc%2fpasswd');
  assert.equal(traversal.status, 403);

  const dotfile = await req('GET', '/.git/config');
  assert.equal(dotfile.status, 404);
});
