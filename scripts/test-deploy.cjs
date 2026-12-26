const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { test } = require('node:test');
const yaml = require('js-yaml');
const { createManifest } = require('../deploy/health-manifest.cjs');

const commit = 'a'.repeat(40);
const windows = process.platform === 'win32';
const bash = process.env.BASH_PATH || (windows ? 'D:/Git/bin/bash.exe' : 'bash');
const shellPath = value => value.replaceAll('\\', '/').replace(/^([a-z]):/i, (_, drive) => `/${drive.toLowerCase()}`);
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const workflow = yaml.load(fs.readFileSync(path.join(__dirname, '../.github/workflows/deploy.yml'), 'utf8'));

// The script stages real files and replaces real directory links. Only local
// HTTPS, privileged commands and Linux facilities absent on Git Bash are mocked.
const mockCode = '#!/usr/bin/env node\n(' + function deploymentMock() {
  const fs = require('node:fs');
  const path = require('node:path');
  const { spawnSync } = require('node:child_process');
  const command = path.basename(process.argv[1]);
  const args = process.argv.slice(2);
  const stateFile = process.env.MOCK_STATE;
  const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  const save = () => fs.writeFileSync(stateFile, JSON.stringify(state));
  const exit = (status = 0) => { save(); process.exit(status); };
  const forward = (program, values) => {
    save();
    const result = spawnSync(program, values, { stdio: 'inherit' });
    if (result.error) process.stderr.write(String(result.error));
    process.exit(result.status ?? 99);
  };
  if (command === 'ln') {
    // Windows directory junctions support rename without Developer Mode.
    fs.symlinkSync(args.at(-2), args.at(-1), 'junction');
    exit();
  }
  if (command === 'curl') {
    const url = new URL(args.at(-1));
    const current = path.join(state.root, 'current');
    const rollback = !fs.existsSync(current) || fs.realpathSync(current) === state.old;
    state.requests.push({ path: url.pathname, rollback });
    if (url.origin !== 'https://blog.cogod.cn' || !args.includes('blog.cogod.cn:443:127.0.0.1')) exit(90);
    if (process.env.MOCK_HTTP_ORIGIN && rollback === state.resetRollback && url.pathname === '/') {
      // Exercise retry behavior with a real TCP reset, without a public request.
      args[args.length - 1] = process.env.MOCK_HTTP_ORIGIN + '/';
      forward(process.env.MOCK_REAL_CURL, args);
    }
    if (!rollback && state.mode === 'host-http') exit(22);
    const file = path.join(current, url.pathname, url.pathname.endsWith('/') ? 'index.html' : '');
    let body = fs.existsSync(current) ? fs.readFileSync(file) : 'legacy homepage';
    if (state.mode === 'slow-reload' && state.requests.length === 1) body = 'previous homepage';
    if (!rollback && ((state.mode === 'stale-html' && url.pathname === '/') ||
      (state.mode === 'stale-asset' && url.pathname !== '/'))) body = 'stale content with 200 status';
    fs.writeFileSync(args[args.indexOf('--output') + 1], body);
    exit();
  }
  if (command === 'sudo') {
    if (args.shift() !== '-n') exit(91);
    state.privileged.push(args[0]);
    if (args[0] === 'nginx') {
      if (args[1] !== '-t') exit(92);
      if (state.mode === 'nginx-validation') exit(1);
      exit();
    }
    if (args[0] === 'systemctl') {
      if (args[1] !== 'reload' || args[2] !== 'nginx') exit(93);
      state.reloads++;
      if (state.mode === 'nginx-reload' && state.reloads === 1) exit(1);
      exit();
    }
    if (process.platform === 'win32' && args[0] === 'ln') {
      const target = args.at(-1);
      if (fs.existsSync(target)) fs.unlinkSync(target);
      fs.linkSync(args.at(-2), target);
      exit();
    }
    if (!['cp', 'install', 'ln', 'rm'].includes(args[0])) exit(94);
    forward(args[0], args.slice(1));
  }
  exit(95);
}.toString() + ')();\n';

function write(file, contents) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
}

function fixture(t, initial = 'static', mode = 'success') {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'my-blog-deploy-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const bin = path.join(directory, 'bin');
  fs.mkdirSync(bin);
  for (const command of windows ? ['sudo', 'curl', 'ln'] : ['sudo', 'curl']) {
    fs.writeFileSync(path.join(bin, command), mockCode, { mode: 0o755 });
  }
  if (windows) fs.writeFileSync(path.join(bin, 'flock'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const root = path.join(directory, 'www');
  const bundle = path.join(directory, 'bundle');
  const releases = path.join(root, 'releases');
  const current = path.join(root, 'current');
  const previous = path.join(root, 'previous');
  const site = path.join(directory, 'nginx-site');
  const enabled = path.join(directory, 'nginx-enabled');
  const legacy = path.join(directory, 'legacy-config');
  fs.mkdirSync(releases, { recursive: true });
  if (initial !== 'empty') {
    write(site, 'old nginx configuration\n');
    write(legacy, 'legacy configuration\n');
    if (windows) write(enabled, 'old enabled configuration\n');
    else fs.symlinkSync(legacy, enabled);
  }
  let old;
  if (initial === 'static') {
    const oldRelease = path.join(releases, `${commit}.old00001`);
    const body = 'previous homepage';
    write(path.join(oldRelease, 'dist/index.html'), body);
    write(path.join(oldRelease, 'health.tsv'), `${sha256(body)}\t/\n`);
    old = fs.realpathSync(path.join(oldRelease, 'dist'));
    fs.symlinkSync(old, current, windows ? 'junction' : 'dir');
  }
  const stateFile = path.join(directory, 'state.json');
  write(stateFile, JSON.stringify({ mode, old, root, requests: [], privileged: [], reloads: 0 }));
  const state = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'));

  const files = { 'index.html': 'new homepage', '_astro/main.hash.js': 'new javascript' };
  for (const [name, body] of Object.entries(files)) write(path.join(bundle, 'dist', name), body);
  write(path.join(bundle, 'files.sha256'), Object.entries(files).map(([name, body]) =>
    `${sha256(body)}  dist/${name}\n`).join(''));
  write(path.join(bundle, 'health.tsv'), Object.entries(files).map(([name, body]) =>
    `${sha256(body)}\t/${name === 'index.html' ? '' : name}\n`).join(''));
  write(path.join(bundle, 'commit.txt'), commit + '\n');
  write(path.join(bundle, 'deploy/nginx.conf'), 'new nginx configuration\n');
  const script = path.join(bundle, 'deploy/release.sh');
  fs.copyFileSync(path.join(__dirname, '../deploy/release.sh'), script);
  return { directory, bin, root, releases, current, previous, old, site, enabled, legacy, bundle, state, stateFile, script };
}

function runShell(f, args = [shellPath(f.script), commit], extraEnv = {}) {
  return new Promise(resolve => {
    const child = spawn(bash, ['-c', 'export PATH="$1:$PATH"; shift; exec bash "$@"',
      'deployment-test', shellPath(f.bin), ...args], {
      cwd: f.bundle,
      timeout: 60000,
      env: { ...process.env,
        MOCK_STATE: f.stateFile, DEPLOY_ROOT: shellPath(f.root), DEPLOY_NGINX_SITE: shellPath(f.site),
        DEPLOY_NGINX_ENABLED: shellPath(f.enabled), ...extraEnv },
    });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { output += chunk; });
    child.on('error', error => { output += error.message; });
    child.on('close', status => resolve({ status, output }));
  });
}

for (const [mode, initial, switched] of [
  ['wrong-commit', 'static', false], ['bad-manifest', 'static', false], ['bad-file', 'static', false],
  ['nginx-validation', 'static', false], ['nginx-reload', 'static', true],
  ['stale-html', 'static', true], ['stale-asset', 'static', true], ['host-http', 'static', true],
  ['host-http', 'legacy', true], ['host-http', 'empty', true],
]) {
  test(`deployment failure: ${mode} with ${initial} site`, async t => {
    const f = fixture(t, initial, mode);
    if (mode === 'wrong-commit') write(path.join(f.bundle, 'commit.txt'), 'c'.repeat(40));
    if (mode === 'bad-manifest') write(path.join(f.bundle, 'health.tsv'), 'bad manifest\n');
    if (mode === 'bad-file') write(path.join(f.bundle, 'dist/index.html'), 'damaged');
    const { status, output } = await runShell(f);
    const state = f.state();
    assert.equal(status, 1, output);
    assert.doesNotMatch(output, /Automatic rollback encountered an error/);
    if (f.old) assert.equal(fs.realpathSync(f.current), f.old, output);
    else assert.equal(fs.existsSync(f.current), false, output);
    assert.equal(fs.existsSync(f.previous), false);
    assert.equal(fs.readdirSync(f.releases).length, f.old ? 1 : 0, output);
    if (initial === 'empty') {
      assert(!fs.existsSync(f.site) && !fs.existsSync(f.enabled));
    } else {
      assert.equal(fs.readFileSync(f.site, 'utf8'), 'old nginx configuration\n', output);
      if (windows) assert.equal(fs.readFileSync(f.enabled, 'utf8'), 'old enabled configuration\n');
      else assert.equal(fs.readlinkSync(f.enabled), f.legacy);
    }
    assert.equal(state.reloads, switched ? 2 : 0, output);
    assert.equal(state.requests.some(r => r.rollback), switched && initial !== 'empty', output);
    if (!switched) assert.equal(state.requests.length, 0);
    if (!switched && mode !== 'nginx-validation') assert.deepEqual(state.privileged, []);
  });
}

test('migration and same-commit rebuilds keep only current and previous, with no extra reload', async t => {
  const f = fixture(t, 'legacy');
  write(path.join(f.releases, 'unrelated', 'notes'), 'untouched');
  let last;
  for (let i = 0; i < 3; i++) {
    const { status, output } = await runShell(f);
    assert.equal(status, 0, output);
    assert.equal(fs.readFileSync(f.site, 'utf8'), 'new nginx configuration\n');
    assert.equal(fs.readFileSync(f.enabled, 'utf8'), 'new nginx configuration\n');
    assert.equal(fs.readFileSync(path.join(f.current, 'index.html'), 'utf8'), 'new homepage');
    assert(!fs.existsSync(path.join(f.current, 'health.tsv')));
    if (last) assert.equal(fs.realpathSync(f.previous), last);
    const current = fs.realpathSync(f.current);
    assert.notEqual(current, last);
    last = current;
    assert.equal(f.state().reloads, 1);
  }
  assert.equal(fs.readdirSync(f.releases).length, 3);
  assert.equal(fs.readFileSync(path.join(f.releases, 'unrelated/notes'), 'utf8'), 'untouched');
  assert.deepEqual(f.state().requests.map(r => r.path), Array(3).fill(['/', '/_astro/main.hash.js']).flat());
});

test('a failed content-only update restores the old link without sudo or reloading nginx', async t => {
  const f = fixture(t, 'static', 'stale-html');
  fs.copyFileSync(path.join(f.bundle, 'deploy/nginx.conf'), f.site);
  fs.unlinkSync(f.enabled);
  if (windows) fs.linkSync(f.site, f.enabled);
  else fs.symlinkSync(f.site, f.enabled);
  const { status, output } = await runShell(f);
  assert.equal(status, 1, output);
  assert.match(output, /HTTPS content mismatch/);
  assert.equal(fs.realpathSync(f.current), f.old);
  assert.deepEqual(f.state().privileged, []);
  assert.equal(f.state().requests.at(-1).rollback, true);
});

test('migration tolerates one response from an old worker during a graceful reload', async t => {
  const f = fixture(t, 'legacy', 'slow-reload');
  const { status, output } = await runShell(f);
  assert.equal(status, 0, output);
  assert.equal(f.state().reloads, 1);
  assert.deepEqual(f.state().requests.map(r => r.path), ['/', '/', '/_astro/main.hash.js']);
});

for (const stage of ['current', 'rollback', 'persistent-current']) {
  test(`deployment handles real TCP resets during ${stage}`, async t => {
    const rollback = stage === 'rollback';
    const f = fixture(t, 'static', rollback ? 'nginx-reload' : 'success');
    write(f.stateFile, JSON.stringify({ ...f.state(), resetRollback: rollback }));
    const persistent = stage === 'persistent-current';
    let requests = 0;
    const server = net.createServer(socket => socket.once('data', () => {
      requests++;
      if (requests === 1 || persistent) socket.resetAndDestroy();
      else {
        const body = rollback ? 'previous homepage' : 'new homepage';
        socket.end(`HTTP/1.1 200 OK\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`);
      }
    }));
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    t.after(() => new Promise(resolve => server.close(resolve)));
    const { status, output } = await runShell(f, undefined, {
      MOCK_HTTP_ORIGIN: `http://127.0.0.1:${server.address().port}`,
      MOCK_REAL_CURL: windows ? path.join(process.env.SystemRoot, 'System32/curl.exe') : '/usr/bin/curl',
    });
    assert.equal(requests, persistent ? 6 : 2, output);
    assert.equal(status, rollback || persistent ? 1 : 0, output);
    assert.equal(fs.realpathSync(f.current) === f.old, rollback || persistent);
    assert.match(output, /curl: \(56\)/, output);
    assert.doesNotMatch(output, /Automatic rollback encountered an error/);
  });
}

test('health manifest hashes local referenced assets and skips external URLs', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'my-blog-health-test-'));
  try {
    const files = { 'index.html': '<script src="/_astro/main.hash.js"></script><img srcset="/_astro/pic.webp 400w, /_astro/pic-large.webp 800w">',
      'search/index.html': '<link href="/_astro/main.hash.css" rel="stylesheet">', 'tags/index.html': '<html>tags</html>',
      'posts/example/index.html': '<img src="https://example.org/external.png">', '_astro/main.hash.js': 'javascript',
      '_astro/main.hash.css': 'styles', '_astro/pic.webp': 'image', '_astro/pic-large.webp': 'large image' };
    files['search.json'] = JSON.stringify([{ slug: 'example' }]);
    for (const name of ['og-image.png', 'search-body.json', 'site-state.json', 'robots.txt', 'sitemap-index.xml', 'sitemap-0.xml']) files[name] = name;
    for (const [name, content] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(directory, name)), { recursive: true });
      fs.writeFileSync(path.join(directory, name), content);
    }
    const manifest = createManifest(directory);
    assert.equal(manifest.match(/\t\/posts\/example\/\n/g)?.length, 1);
    assert(manifest.includes('\t/site-state.json\n'));
    assert(manifest.includes('\t/search-body.json\n'));
    assert(manifest.includes(`${crypto.createHash('sha256').update('javascript').digest('hex')}\t/_astro/main.hash.js`));
    assert(manifest.includes('/_astro/pic-large.webp'));
    assert(!manifest.includes('external.png'));
    fs.unlinkSync(path.join(directory, '_astro/main.hash.js'));
    assert.throws(() => createManifest(directory), /ENOENT|Missing deployment resource/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('health checks cover the latest post and complementary rendering samples without duplicate probes', t => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'my-blog-article-samples-'));
  t.after(() => fs.rmSync(dist, { recursive: true, force: true }));
  for (const name of ['index.html', 'search/index.html', 'tags/index.html', 'og-image.png', 'search-body.json',
    'site-state.json', 'robots.txt', 'sitemap-index.xml', 'sitemap-0.xml']) write(path.join(dist, name), name);
  const code = lines => `<pre class="astro-code github-dark"><code>${'<span class="line">x</span>'.repeat(lines)}</code></pre>`;
  const diagram = '<pre class="mermaid">graph TD</pre><script src="/_astro/article.js"></script>';
  const math = '<link href="/_astro/katex.min.hash.css" rel="stylesheet"><span class="katex">x</span>';
  const articles = {
    'z-latest': '<img src="/footer.png">',
    'a-original': code(30) + code(2),
    'simple-diagram': diagram,
    'diagram-table': diagram + '<table></table>',
    'math-short': math + code(30) + code(2),
    'math-code': math + code(31),
    'older-math-code': math + code(31),
    'illustrated': '<img src="/small.webp" srcset="/small.webp 400w, /large.webp 800w">',
    'unrelated': '<p>Ordinary post</p>',
  };
  for (const [slug, html] of Object.entries(articles)) write(path.join(dist, 'posts', slug, 'index.html'), html);
  const updateIndex = slugs => write(path.join(dist, 'search.json'), JSON.stringify(slugs.map(slug => ({ slug }))));
  const slugs = Object.keys(articles);
  updateIndex(slugs);
  write(path.join(dist, '_astro/article.js'), 'import("./mermaid.core.hash.js")');
  for (const file of ['footer.png', 'small.webp', 'large.webp', '_astro/mermaid.core.hash.js', '_astro/katex.min.hash.css']) {
    write(path.join(dist, file), file);
  }
  const manifest = createManifest(dist);
  const urls = manifest.trim().split('\n').map(line => line.split('\t')[1]);
  assert.equal(new Set(urls).size, urls.length);
  assert.deepEqual(urls.filter(url => url.startsWith('/posts/')).sort(), [
    '/posts/a-original/', '/posts/diagram-table/', '/posts/illustrated/', '/posts/math-code/', '/posts/z-latest/',
  ]);
  for (const url of ['/small.webp', '/large.webp', '/_astro/article.js', '/_astro/mermaid.core.hash.js', '/_astro/katex.min.hash.css']) {
    assert(urls.includes(url), `missing rendering asset ${url}`);
  }
  assert(manifest.includes(`${sha256(articles['math-code'])}\t/posts/math-code/\n`));
  updateIndex(['unrelated', ...slugs.filter(slug => slug !== 'unrelated')]);
  const next = createManifest(dist);
  assert(next.includes('/posts/unrelated/'));
  assert(!next.includes('/posts/z-latest/'));
  fs.unlinkSync(path.join(dist, '_astro/mermaid.core.hash.js'));
  assert.throws(() => createManifest(dist), /mermaid\.core\.hash\.js/);
  updateIndex(['../outside']);
  assert.throws(() => createManifest(dist), /Invalid article slug/);
  updateIndex([]);
  assert.throws(() => createManifest(dist), /No article available/);
});

test('only a positive deployment decision starts the build with the checked snapshot', () => {
  const { plan, build, deploy } = workflow.jobs;
  assert.equal(build.needs, 'plan');
  assert.equal(build.if, "needs.plan.outputs.publish == 'true'");
  assert.equal(deploy.needs, 'build');
  const restore = plan.steps.find(step => step.uses?.startsWith('actions/cache/restore@'));
  const save = plan.steps.find(step => step.uses?.startsWith('actions/cache/save@'));
  assert.equal(restore.with.path, '.astro/github-repo-stats.json');
  assert.equal(save.with.path, restore.with.path);
  assert(restore.with.key.startsWith(restore.with['restore-keys']));
  assert.equal(save.with.key, restore.with.key);
  const decision = plan.steps.find(step => step.id === 'decision');
  assert.match(decision.run, /node --experimental-strip-types deploy\/plan\.mjs/);
  const inputs = decision.run.match(/git ls-tree -z HEAD -- ([^|]+) \| sha256sum/)[1].split(' ');
  for (const input of ['src', 'public', 'deploy', 'astro.config.mjs', 'package.json', 'package-lock.json', 'scripts/chinese-fonts.mjs']) {
    assert(inputs.includes(input), `missing deployment input: ${input}`);
  }
  const verify = build.steps.find(step => step.run === 'npm run verify');
  assert.equal(verify.env.BLOG_GITHUB_STATS, '${{ needs.plan.outputs.stats }}');
  assert.equal(verify.env.BLOG_CONTENT_HASH, '${{ needs.plan.outputs.content }}');
});

test('the build packages only the verified output and a deploy-only rerun verifies the same archive', async t => {
  const f = fixture(t, 'empty');
  const build = workflow.jobs.build;
  const deploy = workflow.jobs.deploy;
  const pack = build.steps.find(step => step.id === 'package');
  const upload = build.steps.find(step => step.uses?.startsWith('actions/upload-artifact@'));
  const download = deploy.steps.find(step => step.uses?.startsWith('actions/download-artifact@'));
  const publish = deploy.steps.find(step => step.name === 'Deploy to server');
  // A rerun of only "deploy" increments run_attempt without rerunning build.
  assert.equal(upload.with.name, '${{ steps.package.outputs.artifact_name }}');
  assert.equal(build.outputs.artifact_name, upload.with.name);
  assert.equal(download.with.name, '${{ needs.build.outputs.artifact_name }}');
  assert.equal(build.outputs.checksum, '${{ steps.package.outputs.checksum }}');
  assert.equal(publish.env.EXPECTED_SHA256, '${{ needs.build.outputs.checksum }}');

  fs.copyFileSync(path.join(__dirname, '../deploy/health-manifest.cjs'), path.join(f.bundle, 'deploy/health-manifest.cjs'));
  const searchIndex = JSON.stringify([{ slug: 'test' }, { slug: 'diagram' }]);
  write(path.join(f.bundle, 'dist/search.json'), searchIndex);
  write(path.join(f.bundle, 'dist/posts/diagram/index.html'), '<pre class="mermaid">graph TD</pre>');
  for (const file of ['search/index.html', 'tags/index.html', 'posts/test/index.html', 'search-body.json', 'site-state.json',
    'og-image.png', 'robots.txt', 'sitemap-index.xml', 'sitemap-0.xml']) write(path.join(f.bundle, 'dist', file), file);
  write(path.join(f.bundle, 'private.txt'), 'must not be included');
  const outputFile = path.join(f.directory, 'outputs');
  const result = await runShell(f, ['-c', pack.run], {
    GITHUB_SHA: commit, RUNNER_TEMP: shellPath(f.directory), GITHUB_OUTPUT: shellPath(outputFile),
    GITHUB_RUN_ID: '123', GITHUB_RUN_ATTEMPT: '1',
  });
  assert.equal(result.status, 0, result.output);
  const outputs = Object.fromEntries(fs.readFileSync(outputFile, 'utf8').trim().split('\n').map(line => line.split('=')));
  const archive = path.join(f.directory, 'site.tar.gz');
  assert.equal(outputs.checksum, sha256(fs.readFileSync(archive)));
  assert.equal(outputs.artifact_name, 'release-123-1');

  // Run the remote part of the workflow locally, including its integrity check.
  const remote = publish.run.match(/<<'DEPLOY'\n([\s\S]*?)\nDEPLOY/)[1];
  const release = digest => runShell(f, ['-c', remote, 'remote', shellPath(f.directory), commit, digest]);
  const bad = await release('0'.repeat(64));
  assert.notEqual(bad.status, 0, bad.output);
  assert(!fs.existsSync(path.join(f.directory, 'deploy')));
  const good = await release(outputs.checksum);
  assert.equal(good.status, 0, good.output);
  assert(!fs.existsSync(path.join(f.directory, 'private.txt')));
  assert(!fs.existsSync(path.join(f.directory, 'deploy/health-manifest.cjs')));
  assert.equal(fs.readFileSync(path.join(f.current, 'search.json'), 'utf8'), searchIndex);
  const requests = f.state().requests.map(request => request.path);
  assert(requests.includes('/posts/test/'));
  assert(requests.includes('/posts/diagram/'));
  assert.equal(fs.readFileSync(path.join(f.current, 'search-body.json'), 'utf8'), 'search-body.json');
});
