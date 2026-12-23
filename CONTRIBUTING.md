# Contributing to TScreeps

## Run a checkout

Use Node.js 24, npm 11 and pnpm 10.

```sh
git clone https://github.com/Tigatok/tscreeps.git
cd tscreeps
pnpm install --frozen-lockfile
pnpm dev
```

Use `node index.js --help` for CLI options. To make an independent bot from this checkout, run `node index.js create ../my-bot --pm pnpm --local`. This packages your working tree's CLI so you can test it before publication. Set `TSCREEPS_DEBUG=1` for XXScreeps diagnostics.

## Verify a change

```sh
pnpm check
pnpm test
pnpm test:live
pnpm test:package
```

The live suite uses temporary worlds on free loopback ports. It checks stack traces, TypeScript diagnostics, reloads, settings, independent baselines, target ticks, sandbox evaluations, watch history, conditional pauses, session controls and cleanup. The Git archive test uses an isolated temporary repository. The terminal interrupt test runs on POSIX. The package test serves the actual tarball through a temporary local npm registry, runs the public pnpm create command and tests the generated bot. Other dependencies come from npm. GitHub Actions runs these checks on Linux, macOS and Windows.

## Publish an alpha

The package is `@tigatok/create-tscreeps`. The command is `tscreeps`. The older `@tigatok/create-screeps-ts-starter` release is independent.

1. Choose an unused version in `package.json`. Check the repository URL, README and npm scope. Run the checks above and commit the release changes.
2. Run `npm login` and `npm whoami` using an account with publish access under `@tigatok` and two-factor authentication.
3. Inspect `npm pack --dry-run` and `npm publish --dry-run --access public --tag alpha`. Confirm the package name, version, files and tag before publishing.
4. Run `npm publish --access public --tag alpha` from the repository root. This publishes a public prerelease. It also creates the package on the first release.
5. Verify `npm view @tigatok/create-tscreeps@alpha version` matches the release commit. In an empty parent directory run `pnpm create @tigatok/tscreeps@alpha smoke-bot`, then `cd smoke-bot`, `pnpm check` and `pnpm test:game --ticks 10`.
6. Tag the release commit with the matching Git tag and push it. The workflow in this repository only runs tests. Publication is manual.
