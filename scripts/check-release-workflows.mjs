import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parse } from 'yaml';

const scriptRoot = new URL('../', import.meta.url);
const root = process.env.BREWPACK_RELEASE_ROOT
  ? new URL(`file://${process.env.BREWPACK_RELEASE_ROOT}/`)
  : scriptRoot;
const packageJson = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
const [ci, release, dryRun] = await Promise.all([
  readFile(new URL('.github/workflows/ci.yml', root), 'utf8'),
  readFile(new URL('.github/workflows/release.yml', root), 'utf8'),
  readFile(new URL('.github/workflows/release-dry-run.yml', root), 'utf8'),
]);

const parsedCi = parse(ci);
const parsedRelease = parse(release);
const parsedDryRun = parse(dryRun);

const releaseBoxRef = (workflow) => workflow.match(/^\s*RELEASEBOX_REF:\s*([^\s#]+)/m)?.[1];
const requiredDryRunFragments = [
  'node /tmp/releasebox/bin/releasebox.js check .',
  'npm run release:check',
  'node /tmp/releasebox/bin/releasebox.js notes . > RELEASE_NOTES.md',
  'cat RELEASE_NOTES.md',
  '>> "$GITHUB_STEP_SUMMARY"',
];

const jobs = (workflow, label) => {
  assert.ok(workflow && typeof workflow === 'object', `${label} workflow must parse as a YAML mapping`);
  assert.ok(workflow.on, `${label} workflow must define triggers`);
  assert.ok(workflow.permissions && typeof workflow.permissions === 'object', `${label} workflow must define explicit permissions`);
  assert.ok(workflow.jobs && typeof workflow.jobs === 'object', `${label} workflow must define jobs`);
  return workflow.jobs;
};
const releaseJobs = jobs(parsedRelease, 'release');
const dryRunJobs = jobs(parsedDryRun, 'dry-run');
assert.ok(parsedRelease.on.push?.tags?.length, 'release workflow must be tag-triggered');
assert.match(ci, /^      - uses: actions\/setup-node@v\d+\n/m,
  'CI workflow must explicitly set up Node');
assert.equal(
  ci.match(/^      - uses: actions\/setup-node@(v\d+)$/m)?.[1],
  release.match(/^      - uses: actions\/setup-node@(v\d+)$/m)?.[1],
  'CI and release workflows must use the same setup-node major',
);
assert.ok(parsedCi.jobs?.test?.steps?.some((step) => step.uses?.startsWith('actions/setup-node@')),
  'CI test job must use setup-node');
assert.equal(parsedCi.jobs?.test?.['timeout-minutes'], 30,
  'CI test job must have a 30-minute timeout');
assert.ok(parsedDryRun.on.workflow_dispatch || parsedDryRun.on.pull_request, 'dry-run workflow must have an actionable trigger');
assert.ok(releaseJobs.release?.steps?.some((step) => step.name === 'Create GitHub release' && /gh release create/.test(step.run ?? '')), 'release job must contain its release step');
const releaseSteps = releaseJobs.release?.steps ?? [];
const releaseNotesStep = releaseSteps.find((step) => step.name === 'Generate release notes');
const createReleaseStep = releaseSteps.find((step) => step.name === 'Create GitHub release');
assert.ok(releaseNotesStep?.run && /\$RUNNER_TEMP\/RELEASE_NOTES\.md/.test(releaseNotesStep.run),
  'release notes must be written outside the checkout');
assert.ok(createReleaseStep?.run && /--notes-file\s+\"?\$RUNNER_TEMP\/RELEASE_NOTES\.md/.test(createReleaseStep.run),
  'release creation must read notes from the runner temp directory');
assert.ok(dryRunJobs['dry-run']?.steps?.some((step) => step.run === 'npm run release:check'), 'dry-run job must run release checks');
assert.ok(dryRunJobs['dry-run']?.steps?.some((step) => step.run?.includes('releasebox.js check .')), 'dry-run job must run ReleaseBox readiness');

assert.ok(releaseBoxRef(release), 'release workflow must pin RELEASEBOX_REF');

// The release workflow is tag-triggered and must keep its runtime setup explicit
// and aligned with the Node 22 compatibility contract validated by CI's matrix.
assert.match(release, /^on:\n  push:\n    tags:/m, 'release workflow must remain tag-triggered');
assert.match(release, /^      - uses: actions\/setup-node@v\d+\n        with:\n          node-version: 22\n/m,
  'release workflow must use setup-node with Node 22');
assert.match(release, /^      - uses: actions\/checkout@v\d+/m,
  'release workflow must explicitly check out the repository');
assert.equal(
  releaseBoxRef(dryRun),
  releaseBoxRef(release),
  'dry-run workflow must use the ReleaseBox version pinned by the release workflow',
);

for (const fragment of requiredDryRunFragments) {
  assert.ok(dryRun.includes(fragment), `dry-run workflow is missing: ${fragment}`);
}

// Inspect the local npm script graph reachable from the workflow's release:check entrypoint.
const scripts = packageJson.scripts ?? {};
const visited = new Set();
const pending = ['release:check'];
// Match package-manager launchers after optional corepack/npx/npm exec wrappers.
// A command string is guarded conservatively: any publish invocation is forbidden,
// while npm pack is allowed only when its first option is --dry-run.
const publishingCommand = /(?:^|[;&|\n]\s*)(?:(?:corepack|npx)\s+)?(?:npm(?:\s+--[^\s]+|\s+--workspace(?:=|\s+)[^\s]+|\s+exec(?:\s+--)?)*\s+publish|(?:pnpm|yarn)(?:\s+\S+)*\s+publish|npm\s+pack(?!\s+--dry-run(?:\s|$))|gh\s+release\s+create)\b/i;
const wrappedPublish = /\b(?:npm\s+exec(?:\s+[^;&|\n]+)?|(?:corepack|npx)\s+[^;&|\n]+?)(?:^|\s+|--\s*)npm\s+publish\b/i;
while (pending.length) {
  const name = pending.pop();
  if (visited.has(name)) continue;
  visited.add(name);
  assert.ok(scripts[name], `release:check references missing npm script: ${name}`);
  const command = scripts[name];
  assert.ok(!publishingCommand.test(command) && !wrappedPublish.test(command), `release:check script ${name} contains publishing command: ${command}`);
  for (const [, dependency] of command.matchAll(/\bnpm\s+run\s+([\w:-]+)/g)) pending.push(dependency);
}


console.log(`CI and release workflows agree on setup-node; release workflows agree on ReleaseBox ${releaseBoxRef(release)}, release uses Node 22, and dry run is non-publishing.`);
