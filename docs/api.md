# JavaScript API

`brewpack` exports a small JavaScript API from the package root, in addition to its command-line interface. The package requires Node.js 20 or newer and uses ES modules.

```js
import { inspectProject, initTap, validateTap } from 'brewpack';

const { spec, plan } = await inspectProject('./fixtures/sample-tool');
console.log(spec.package.name, plan);

const { paths } = await initTap('./fixtures/sample-tool', './tmp/homebrew-tea-time');
const result = await validateTap(paths.root);
if (!result.valid) throw new Error(JSON.stringify(result));
```

`inspectProject(inputDir)` reads `brewpack.fixture.json` and returns `{ spec, plan }`.
`initTap(inputDir, outputDir, { force = false })` generates the tap locally and returns `{ spec, plan, paths }`. Without `force`, it refuses to overwrite a non-empty output directory. `validateTap(targetDir)` returns a validation result with `valid` and, when applicable, `missing` or `errors`.

The root export also includes `parsePackageFixture`, `buildPlan`, `renderFormula`, `renderFormulas`, and `renderTapReadme` for working with fixture data and generated content without filesystem writes. See `src/index.js` for the authoritative export list.
