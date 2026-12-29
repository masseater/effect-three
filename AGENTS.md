# Effect Three

Follow `mstyle`, a skill in the `mstyle` plugin of [masseater/agent-plugins](github:masseater/agent-plugins) that says which skills to load in each situation. The project settings of Claude Code enable that plugin and `mstyle-principles`, and `vp install` puts the other skills in `.agents/skills/`.

Each workspace has its own AGENTS.md describing it and the rules that apply only there. Read it before changing that workspace.

This repository holds the 3D graphics, shader and GPU engine in Effect 4 with WebGPU and WebGL2 backends. Other repositories use it only through npm.

## Tech stack

The base stack is TypeScript 7, Effect 4, WebGPU, WebGL2 and Vite+.

## Commands

- `vp run verify` runs every check in this repository except the tests. The pre-push hook and the stop hook run it.
- `vp run ci` runs verify and every test. The `verify` workflow runs it on each push to main; tests do not run before a push.
- To run one test, run `vp test run <file>` in that package's directory.
- After a change, run `vp test run --since-last-run` at the repository root to run only the tests the change affects.
- Leave versions alone in a pull request. On each push to main, the `release` workflow runs `msch publish dispatch`, which starts the `publish` workflow for every workspace whose version is not out yet, and `msch publish propose`, which opens or updates the release pull request that raises the versions of the workspaces changed since their last release, by Conventional Commits.

## Rules

- Build every check of the repository into msch. Do not create checks anywhere else.
- Do not write the owner's email address in this repository.
- A single public package under `libs/` re-exports the private internal domain workspaces and bundles them cleanly (`dist/*.{mjs,d.mts}` must not leak internal workspace imports).
- `three` and `@types/three` live only in `devDependencies` for parity tests and coverage verification.
