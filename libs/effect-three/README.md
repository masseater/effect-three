# @r_masseater/effect-three

Effect 4 implementation of `three.js` (`three@0.188.0`) covering math, curves, geometry, scene graph, cameras, TSL shader graph (WGSL and GLSL ES 3.00), PBR and node materials, lights and shadows, textures and render targets, WebGPU and WebGL2 renderers, post-processing, animation, raycasting and controls, asset loaders and exporters, and positional audio.

## Install

```sh
vp add @r_masseater/effect-three effect
```

Optional codec peers (`draco3dgltf`, `ktx-parse`, `fflate`, `meshoptimizer`) are loaded dynamically only when a loader or exporter needs them.

## Core Concepts

- **Effect-scoped GPU lifecycle**: `mountCanvas` and `GpuRenderer` keep WebGPU and WebGL2 resources, resize observers, and animation frames inside Effect `Scope` boundaries.
- **Explicit depth convention**: Projection helpers and shaders name `"webgpu-zero-to-one"` and `"webgl-neg-one-to-one"` explicitly instead of assuming a single NDC range.
- **Typed TSL expression graph**: `Expr<T>` builds shader graphs compiled to both WGSL and GLSL ES 3.00.
- **FrameClock modes**: `FrameClock` supports `"always"`, `"demand"`, and `"manual"` ticking so interactive loops and deterministic parity tests share one clock abstraction.
- **Modular workspace architecture**: Developed across 8 private internal domain workspaces (`@effect-three/{core,math,spatial,tsl,shading,renderer,runtime,io}`) and published as one self-contained `@r_masseater/effect-three` package across 19 subpaths.

## Subpaths

- `@r_masseater/effect-three`
- `@r_masseater/effect-three/math`
- `@r_masseater/effect-three/curves`
- `@r_masseater/effect-three/geometry`
- `@r_masseater/effect-three/scene`
- `@r_masseater/effect-three/cameras`
- `@r_masseater/effect-three/tsl`
- `@r_masseater/effect-three/materials`
- `@r_masseater/effect-three/lights`
- `@r_masseater/effect-three/textures`
- `@r_masseater/effect-three/renderer`
- `@r_masseater/effect-three/postprocessing`
- `@r_masseater/effect-three/animation`
- `@r_masseater/effect-three/helpers`
- `@r_masseater/effect-three/interaction`
- `@r_masseater/effect-three/controls`
- `@r_masseater/effect-three/loaders`
- `@r_masseater/effect-three/exporters`
- `@r_masseater/effect-three/audio`

## Agent skills

The package ships agent skills in `skills/`. Add `permissions: { "@r_masseater/effect-three": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links them into the skill directories of your agents.

## Issues

Report bugs and requests at [masseater/masseater.dev](https://github.com/masseater/masseater.dev/issues).

## License

[MIT](LICENSE)
