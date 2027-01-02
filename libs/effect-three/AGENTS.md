# @r_masseater/effect-three

This workspace implements all 12 capability domains of `three@0.188.0` in Effect 4 with WebGPU and WebGL2 backends.

- This facade re-exports all 19 subpaths from private internal `@effect-three/{numbers,math,spatial,tsl,shading,renderer,runtime,io}` workspaces and bundles them cleanly into `dist/*.{mjs,d.mts}` with zero leaked `@effect-three/*` imports.
- Keep every domain self-contained behind its subpath export (`./math`, `./curves`, `./geometry`, `./scene`, `./cameras`, `./tsl`, `./materials`, `./lights`, `./textures`, `./renderer`, `./postprocessing`, `./animation`, `./helpers`, `./interaction`, `./controls`, `./loaders`, `./exporters`, `./audio`).
- Never import `three` or `@types/three` from runtime source files; use them only in `*.test.ts` parity tests and coverage verification.
- Guard `navigator.gpu` with `"gpu" in navigator` and `navigator.xr` with `"xr" in navigator` in the same file.
- Load optional codec peers (`draco3dgltf`, `ktx-parse`, `fflate`, `meshoptimizer`) dynamically inside the loaders/exporters that require them.
- Keep shader depth convention explicit (`"webgpu-zero-to-one"` vs `"webgl-neg-one-to-one"`).
- Do not write comments other than `@hime5` concept tags, and never use unsafe type assertions (`as unknown as`, `as any`, `as never`).
- `src/three-exports.json` lists every export of `three`, `three/webgpu`, `three/tsl` and `three/addons`. When an export gets an equivalent here, move its name from `missing` to `ported` with the `./<subpath>#<name>` that replaces it. Record a constant as `./<subpath>#<function>.<option>=<value>` and add it to `src/three-constants.boundary.test.ts`, whose types check that the option accepts the value. Add a test that compares it with `three` in the same change.
