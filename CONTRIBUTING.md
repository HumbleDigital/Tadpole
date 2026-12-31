<!--
SPDX-License-Identifier: Apache-2.0
Copyright Humble Digital LLC
-->

# Contributing

## Local setup

Install Node.js 24 or newer and npm. Then run:

```bash
npm ci
npm run build
```

Run the unpublished CLI with `node dist/cli.js`.

## Required checks

CI runs these commands on `ubuntu-latest` and `macos-latest`:

```bash
npm ci
npm run check:licenses
npm run format:check
npm run lint
npm run typecheck
npm run build
npm test
node dist/cli.js demo --json > demo.out.ndjson
diff -u fixtures/demo.expected.ndjson demo.out.ndjson
```

`npm run format` writes Prettier fixes. `secret-scan` runs separately in CI.

## Pull requests

Open a small PR against `main`. Keep one logical change in each PR. Leave `main` working.

Use Conventional Commits, for example `docs(readme): add community links`.

Do not put secrets, RPC keys, or private names in commits, issues, or PRs.

## Apache-2.0 headers

New and changed source files carry this header:

```
SPDX-License-Identifier: Apache-2.0
Copyright Humble Digital LLC
```

Use the comment syntax for the file format. Markdown files use an HTML comment.
