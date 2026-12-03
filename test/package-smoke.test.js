import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

test('ordinary validation excludes package creation and retains smoke checks', async () => {
  const validation = await readFile(new URL('../scripts/validate.sh', import.meta.url), 'utf8');
  assert.doesNotMatch(validation, /npm pack/);
  assert.match(validation, /npm run smoke/);
});

test('package smoke checks package.json entrypoints against npm pack files', async () => {
  const probe = String.raw`
    import assert from 'node:assert/strict';
    import { spawnSync } from 'node:child_process';
    import { readFileSync } from 'node:fs';
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
    const output = spawnSync('npm', ['pack', '--dry-run', '--json'], { encoding: 'utf8' });
    assert.equal(output.status, 0, output.stderr);
    const [pack] = JSON.parse(output.stdout);
    const included = new Set(pack.files.map((file) => file.path));
    const expected = new Set();
    const addPath = (value) => { if (typeof value === 'string' && !value.startsWith('#')) expected.add(value.replace(/^\.\//, '')); };
    const walk = (value) => { if (typeof value === 'string') addPath(value); else if (value && typeof value === 'object') Object.values(value).forEach(walk); };
    if (typeof pkg.bin === 'string') addPath(pkg.bin); else if (pkg.bin) Object.values(pkg.bin).forEach(addPath);
    addPath(pkg.main); addPath(pkg.types); walk(pkg.exports);
    const missing = [...expected].filter((file) => !included.has(file));
    if (missing.length) { console.error('Package tarball is missing declared entrypoints:', missing.join(', ')); process.exit(1); }
  `;
  const run = (script) => spawnSync(process.execPath, ['--input-type=module', '--eval', script], { cwd: root, encoding: 'utf8' });
  const result = run(probe);
  assert.equal(result.status, 0, result.stderr || result.stdout);

  const brokenProbe = probe.replace("const [pack] = JSON.parse(output.stdout);", "const [pack] = JSON.parse(output.stdout);\n    pack.files = pack.files.filter(({ path }) => path !== 'bin/brewpack.js');");
  const failed = run(brokenProbe);
  assert.notEqual(failed.status, 0, 'missing CLI entrypoint should fail');
  assert.match(failed.stderr, /bin\/brewpack\.js/);
});
