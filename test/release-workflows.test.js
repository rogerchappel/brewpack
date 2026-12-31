import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm, writeFile, cp } from 'node:fs/promises';

test('release dry-run runs when its workflow guard changes', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const workflow = await readFile(path.join(root, '.github/workflows/release-dry-run.yml'), 'utf8');
  assert.match(workflow, /^\s*- scripts\/check-release-workflows\.mjs\s*$/m);
});

test('release notes are generated and consumed outside the checkout', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const workflow = await readFile(path.join(root, '.github/workflows/release.yml'), 'utf8');
  assert.match(workflow, /node \/tmp\/releasebox\/bin\/releasebox\.js notes \. > \"\$RUNNER_TEMP\/RELEASE_NOTES\.md\"/);
  assert.match(workflow, /--notes-file \"\$RUNNER_TEMP\/RELEASE_NOTES\.md\"/);
  assert.doesNotMatch(workflow, /(?:>|--notes-file\s+)\s*RELEASE_NOTES\.md/);
});

test('release workflow guard rejects malformed YAML and missing structural requirements', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const temp = await mkdtemp(path.join(os.tmpdir(), 'brewpack-release-yaml-'));
  try {
    await writeFile(path.join(temp, 'package.json'), JSON.stringify(pkg));
    await writeFile(path.join(temp, 'check.mjs'), await readFile(path.join(root, 'scripts/check-release-workflows.mjs'), 'utf8'));
    await cp(path.join(root, '.github'), path.join(temp, '.github'), { recursive: true });
    await cp(path.join(root, 'node_modules'), path.join(temp, 'node_modules'), { recursive: true });
    const guard = path.join(temp, 'check.mjs');
    const env = { ...process.env, BREWPACK_RELEASE_ROOT: `${temp}${path.sep}` };
    const dryPath = path.join(temp, '.github/workflows/release-dry-run.yml');
    const valid = await readFile(dryPath, 'utf8');

    await writeFile(dryPath, 'jobs: [broken');
    assert.throws(() => execFileSync(process.execPath, [guard], { cwd: temp, stdio: 'pipe', env }));
    await writeFile(dryPath, valid.replace('permissions:\n  contents: read', 'permissions: null'));
    assert.throws(() => execFileSync(process.execPath, [guard], { cwd: temp, stdio: 'pipe', env }),
      (error) => /explicit permissions/.test(error.stderr.toString()));
    await writeFile(dryPath, valid.replace('run: npm run release:check', 'run: npm test'));
    assert.throws(() => execFileSync(process.execPath, [guard], { cwd: temp, stdio: 'pipe', env }),
      (error) => /must run release checks/.test(error.stderr.toString()));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test('release workflow guard follows npm scripts and rejects publishing commands', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const temp = await mkdtemp(path.join(os.tmpdir(), 'brewpack-release-guard-'));
  try {
    await writeFile(path.join(temp, 'package.json'), JSON.stringify({ scripts: { ...pkg.scripts, smoke: 'npm pack' } }));
    await writeFile(path.join(temp, 'check.mjs'), await readFile(path.join(root, 'scripts/check-release-workflows.mjs'), 'utf8'));
    await cp(path.join(root, '.github'), path.join(temp, '.github'), { recursive: true });
    await cp(path.join(root, 'node_modules'), path.join(temp, 'node_modules'), { recursive: true });
    const guard = path.join(temp, 'check.mjs');
    assert.throws(
      () => execFileSync(process.execPath, [guard], {
        cwd: temp,
        stdio: 'pipe',
        env: { ...process.env, BREWPACK_RELEASE_ROOT: `${temp}${path.sep}` },
      }),
      (error) => /publishing command/.test(error.stderr.toString()),
    );
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});


test('workflow guard requires CI and release setup-node majors to match', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const temp = await mkdtemp(path.join(os.tmpdir(), 'brewpack-release-action-major-'));
  try {
    await writeFile(path.join(temp, 'package.json'), JSON.stringify(pkg));
    await writeFile(path.join(temp, 'check.mjs'), await readFile(path.join(root, 'scripts/check-release-workflows.mjs'), 'utf8'));
    await cp(path.join(root, '.github'), path.join(temp, '.github'), { recursive: true });
    await cp(path.join(root, 'node_modules'), path.join(temp, 'node_modules'), { recursive: true });
    const ciPath = path.join(temp, '.github/workflows/ci.yml');
    const ci = await readFile(ciPath, 'utf8');
    const env = { ...process.env, BREWPACK_RELEASE_ROOT: `${temp}${path.sep}` };
    const guard = path.join(temp, 'check.mjs');

    assert.doesNotThrow(() => execFileSync(process.execPath, [guard], { cwd: temp, stdio: 'pipe', env }));
    await writeFile(ciPath, ci.replace('actions/setup-node@v7', 'actions/setup-node@v5'));
    assert.throws(() => execFileSync(process.execPath, [guard], { cwd: temp, stdio: 'pipe', env }),
      (error) => /CI and release workflows must use the same setup-node major/.test(error.stderr.toString()));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test('release workflow guard rejects wrapped and scoped publish commands', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const temp = await mkdtemp(path.join(os.tmpdir(), 'brewpack-release-wrappers-'));
  try {
    await writeFile(path.join(temp, 'check.mjs'), await readFile(path.join(root, 'scripts/check-release-workflows.mjs'), 'utf8'));
    await cp(path.join(root, '.github'), path.join(temp, '.github'), { recursive: true });
    await cp(path.join(root, 'node_modules'), path.join(temp, 'node_modules'), { recursive: true });
    const env = { ...process.env, BREWPACK_RELEASE_ROOT: `${temp}${path.sep}` };
    for (const command of [
      'npm --workspace packages/example publish',
      'corepack pnpm publish',
      'npm exec -- npm publish',
      'npx --yes npm publish',
      'yarn workspace example publish',
      'npm publish --access public',
    ]) {
      await writeFile(path.join(temp, 'package.json'), JSON.stringify({ scripts: { ...pkg.scripts, smoke: command } }));
      assert.throws(() => execFileSync(process.execPath, [path.join(temp, 'check.mjs')], {
        cwd: temp, stdio: 'pipe', env,
      }), (error) => /publishing command/.test(error.stderr.toString()), command);
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test('release workflow guard allows npm pack --dry-run but rejects npm pack', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const temp = await mkdtemp(path.join(os.tmpdir(), 'brewpack-release-pack-'));
  try {
    await writeFile(path.join(temp, 'package.json'), JSON.stringify({ scripts: { ...pkg.scripts, smoke: 'npm pack --dry-run' } }));
    await writeFile(path.join(temp, 'check.mjs'), await readFile(path.join(root, 'scripts/check-release-workflows.mjs'), 'utf8'));
    await cp(path.join(root, '.github'), path.join(temp, '.github'), { recursive: true });
    await cp(path.join(root, 'node_modules'), path.join(temp, 'node_modules'), { recursive: true });
    const guard = path.join(temp, 'check.mjs');
    const env = { ...process.env, BREWPACK_RELEASE_ROOT: `${temp}${path.sep}` };
    assert.doesNotThrow(() => execFileSync(process.execPath, [guard], { cwd: temp, stdio: 'pipe', env }));
    await writeFile(path.join(temp, 'package.json'), JSON.stringify({ scripts: { ...pkg.scripts, smoke: 'npm pack' } }));
    assert.throws(
      () => execFileSync(process.execPath, [guard], { cwd: temp, stdio: 'pipe', env }),
      (error) => /publishing command/.test(error.stderr.toString()),
    );
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});


test('release workflow guard requires explicit Node 22 setup and checkout', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const guardSource = await readFile(path.join(root, 'scripts/check-release-workflows.mjs'), 'utf8');
  const temp = await mkdtemp(path.join(os.tmpdir(), 'brewpack-release-node-'));
  try {
    await writeFile(path.join(temp, 'package.json'), JSON.stringify(pkg));
    await writeFile(path.join(temp, 'check.mjs'), guardSource);
    await cp(path.join(root, '.github'), path.join(temp, '.github'), { recursive: true });
    await cp(path.join(root, 'node_modules'), path.join(temp, 'node_modules'), { recursive: true });
    const releasePath = path.join(temp, '.github/workflows/release.yml');
    const release = await readFile(releasePath, 'utf8');
    const env = { ...process.env, BREWPACK_RELEASE_ROOT: `${temp}${path.sep}` };
    const guard = path.join(temp, 'check.mjs');

    await writeFile(releasePath, release.replace('node-version: 22', 'node-version: 20'));
    assert.throws(() => execFileSync(process.execPath, [guard], { cwd: temp, stdio: 'pipe', env }),
      (error) => /release workflow must use setup-node with Node 22/.test(error.stderr.toString()));
    const withoutCheckout = release.replace(/^      - uses: actions\/checkout@v5[\s\S]*?(?=      - uses: actions\/setup-node@v7)/m, '');
    await writeFile(releasePath, withoutCheckout);
    assert.throws(() => execFileSync(process.execPath, [guard], { cwd: temp, stdio: 'pipe', env }),
      (error) => /release workflow must explicitly check out the repository/.test(error.stderr.toString()));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
