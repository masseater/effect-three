---
name: use-effect-three
description: Use when building or migrating browser 3D scenes, TSL shaders, PBR materials, lights, shadows, post-processing, asset loaders, or camera controls with @r_masseater/effect-three on WebGPU or WebGL2.
---

# use-effect-three

Use `@r_masseater/effect-three` subpaths to construct Effect 4 3D pipelines without depending on `three` or `@types/three` at runtime.

## Setup

```sh
vp add @r_masseater/effect-three effect
```

Install optional codec peers (`draco3dgltf`, `ktx-parse`, `fflate`, `meshoptimizer`) only when using loaders or exporters that decode or encode those formats.

## Core Patterns

- Import only the domain subpaths you need (`./math`, `./curves`, `./geometry`, `./scene`, `./cameras`, `./tsl`, `./materials`, `./lights`, `./textures`, `./renderer`, `./postprocessing`, `./animation`, `./helpers`, `./interaction`, `./controls`, `./loaders`, `./exporters`, `./audio`).
- Keep `GpuRenderer`, `ResizeObserver`, and `FrameClock` subscriptions inside Effect `Scope` boundaries.
- Pass depth projection mode explicitly (`"webgpu-zero-to-one"` or `"webgl-neg-one-to-one"`).

## Common Mistakes

### HIGH: Mixing NDC depth conventions between WebGPU and WebGL2

Always use the explicit projection helper (`perspectiveWebGpu` or `perspectiveWebGl`) matching the active backend.

## Completion

- Verify `vp run verify` and `vp test run` pass with zero errors and no runtime `three` imports.
