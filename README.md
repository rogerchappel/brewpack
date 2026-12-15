# brewpack 🔧

`brewpack` is a local-first toolkit for scaffolding and checking small Homebrew tap repositories from deterministic package fixtures.

It is inspired by the general problem space around Homebrew tap starter repos, including adjacent projects like [`vincentkoc/homebrew-tap`](https://github.com/vincentkoc/homebrew-tap), but this project is a fresh implementation focused on safe local workflows, fixture-backed tests, and agent-friendly automation.

## What it does

- inspects local package fixtures and turns them into a release plan
- generates a tap skeleton with a formula, README, and plan file
- validates that a generated tap has the minimum expected shape
- never publishes, never reaches for credentials, and never makes hidden network calls

## Install

```bash
npm install
```

For local CLI use without publishing:

```bash
node ./bin/brewpack.js --help
```

## Quickstart

Inspect a local fixture:

```bash
node ./bin/brewpack.js inspect ./fixtures/sample-tool --format both
```

Generate a tap starter repo:

```bash
node ./bin/brewpack.js init ./fixtures/sample-tool --output ./tmp/homebrew-tea-time --force
```

`--force` allows initialization when the output directory already exists and is
not empty. It overwrites only files that brewpack generates (the formula,
README, and plan); unrelated files in the output directory are left untouched.
Without `--force`, a non-empty output directory is rejected. Use a dedicated
output directory and review generated files before relying on them; `--force`
does not make the directory disposable or bypass any other safety checks.

Validate the generated tap:

```bash
node ./bin/brewpack.js validate ./tmp/homebrew-tea-time
```

## Fixture format

Create a `brewpack.fixture.json` file in a local directory:

```json
{
  "package": {
    "name": "tea-time",
    "version": "1.2.3",
    "description": "Brew a pleasant cup of CLI tea.",
    "license": "MIT",
    "repository": "https://github.com/example/tea-time",
    "binaries": ["tea-time"],
    "caveats": ["Run tea-time doctor after installation."],
    "test": {
      "command": "tea-time doctor --json",
      "expect": "\"healthy\":true"
    }
  },
  "artifacts": [
    {
      "url": "https://github.com/example/tea-time/releases/download/v1.2.3/tea-time-1.2.3.tar.gz",
      "install": {
        "tea-time": "dist/tea-time"
      }
    }
  ],
  "tap": {
    "owner": "rogerchappel",
    "repo": "homebrew-tea-time"
  }
}
```

The first word of `package.test.command` must match an entry in `package.binaries`.
brewpack maps that word to Homebrew's `#{bin}/<binary>` path and preserves the
remaining arguments. `package.test.expect` is rendered as the formula's expected
output. When `test` is omitted, brewpack uses `<package-name> --help` and expects
`Usage`.

`package.version` is written to an explicit Homebrew `version` stanza. This keeps
the fixture version authoritative even when the artifact URL is opaque, such as
`https://example.com/download/latest.tar.gz`, and Homebrew cannot infer a version
from the filename.

The formula filename is the normalized, lowercase package slug. Its Ruby class is
the camel-cased slug; when the slug begins with a digit, brewpack prefixes the class
with `V` (for example, `7zip` becomes `Formula/7zip.rb` with class `V7zip`).
Package names may include scopes and punctuation (for example, `@acme/tea` becomes
`acme-tea`), but must contain at least one ASCII letter or digit so normalization
produces a non-empty formula filename and Ruby class.

When present, `package.caveats` must be an array of strings. Each string is
rendered as one line in the generated formula's `caveats` block; omit the field
or use an empty array when the formula needs no caveats.

When present, `package.binaries` must be a non-empty list of unique executable
names. Each name must begin with an ASCII letter or digit and may then contain
letters, digits, `.`, `_`, `+`, or `-`; paths and whitespace are not accepted.
`tap.owner` uses GitHub owner-name rules, while `tap.repo` must be a non-empty
GitHub repository name made from letters, digits, `.`, `_`, or `-`. Required
package fields and explicit test commands/expectations must be non-empty strings.
When supplied, `package.homepage` and `package.repository` must be non-empty,
absolute HTTP or HTTPS URLs. When omitted, the homepage defaults to
`https://example.com/<package-slug>` and the repository defaults to the homepage.
Invalid fixture metadata is rejected before `inspect --output` or `init` creates
output.

`artifacts` may declare one or more downloadable release archives. Each archive's
`install` object maps every entry in `package.binaries` to the relative path that archive
contains. The keys must match the declared binaries exactly; missing, extra,
absolute, and parent-traversing paths are rejected. The generated formula and
checksum instructions both use the declared artifact URL. A nested source path
whose basename matches the mapping key is installed directly. When the source
basename differs, brewpack renders an explicit Homebrew destination rename so
the installed executable is always `#{bin}/<mapping-key>`. Each artifact generates
a separate formula: the first uses the package slug, and later formulas append `-2`,
`-3`, and so on (with matching numeric Ruby class suffixes). The inspect plan lists
every generated formula and the generated README documents each install command
and archive. `package.test`, when supplied, applies to every generated formula.

## Commands

- `brewpack inspect <fixture-dir> [--output <dir>] [--format json|text|both]` — emits a human-readable and/or JSON plan; `--output` also writes `inspection.json` and `inspection.txt`
- `brewpack init <fixture-dir> --output <dir> [--force]` — writes a tap scaffold locally; plain `--force` replaces brewpack-owned output, including a formula renamed by the fixture, while preserving unrelated files
- `brewpack validate <tap-dir>` — checks the tap layout, verifies the formula recorded in brewpack generation metadata, and requires every formula to declare a syntactically valid Formula subclass and contain a 64-hex-character SHA256

Each command accepts exactly one positional directory. Options are command-specific,
and options such as `--output` and `--format` require a value. The `--force` option is
a boolean switch and does not accept a value such as `--force false`.

## Programmatic API

The package root exports `inspectProject`, `initTap`, and `validateTap` for Node.js
applications. The input directory must contain a valid `brewpack.fixture.json`
with the same fields and constraints described above. For example:

```js
import { inspectProject, validateTap } from 'brewpack';

const { spec, plan } = await inspectProject('./fixtures/sample-tool');
console.log(spec.formulaName); // normalized formula name, e.g. "sample-tool"
console.log(plan.generatedFiles); // paths the plan will generate

const result = await validateTap('./tmp/homebrew-sample-tool');
if (!result.valid) {
  console.error(result.missing ?? result.errors);
}
```

`inspectProject(inputDir)` resolves to `{ spec, plan }`: `spec` is the validated,
normalized fixture and `plan` describes the generated files and formula metadata.
Invalid or missing fixture JSON rejects the promise with an error.
`validateTap(targetDir)` resolves to a result object with a `valid` boolean;
invalid layouts include `missing`, and formula validation failures include
`errors`. It reads the generated tap from disk and does not modify it.

## Safety boundaries

- Local files only.
- No publishing or release uploads.
- No hash fetching, credential access, analytics, or telemetry.
- Generated formula SHA values are placeholders that must be replaced with the downloaded release archive's real 64-character hexadecimal SHA256. Validation rejects both `REPLACE_WITH_SHA256` and malformed checksums.

## Supported Node.js versions

The package supports Node.js 20 and newer (`engines.node: >=20`). CI runs the full `release:check` gate on Node.js 20, 22, 24, and 26; these are the maintained major versions currently covered by the project.

## Verification

Run the full local gate:

```bash
bash scripts/validate.sh
```

Useful targeted commands:

```bash
npm test
npm run build
npm run smoke
npm pack --dry-run
```

## Examples

See [examples/sample-session.md](examples/sample-session.md) for a minimal end-to-end run.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

See [SECURITY.md](SECURITY.md).

## License

MIT

## Release verification

Run the same checks locally before opening a release PR:

```bash
npm run check
npm test
npm run build
npm run smoke
npm run package:smoke
npm run release:check
```

## JavaScript API

The package root exports a JavaScript API as well as the CLI. See [docs/api.md](docs/api.md) for the exported functions, return values, and a minimal ES module example.
