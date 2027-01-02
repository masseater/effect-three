import { library } from "@r_masseater/msch/library";
import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { defineConfig } from "vite-plus";

export default defineConfig({
  msch: {
    oracles: true,
    publish: { installSize: "0 B" },
    devDependencies: {
      "three and @types/three are used only for upstream parity harness and export coverage verification":
        { dependencies: ["three", "@types/three"] },
      "fast-check runs seeded differential parity harness tests against three@0.188.0": {
        dependencies: ["fast-check"],
      },
      "naga-wasm validates WGSL and GLSL shaders in the parity harness test": {
        dependencies: ["naga-wasm"],
      },
      "WebGPU type definitions are used only during declaration bundling and type-checking": {
        dependencies: ["@webgpu/types"],
      },
      "Type definitions for optional peer dependency draco3dgltf during type-checking": {
        dependencies: ["@types/draco3dgltf"],
      },
    },
  },
  pack: await library({
    directory: import.meta.dirname,
    platform: "browser",
    deps: {
      alwaysBundle: [
        /^@effect-three\/(?:io|math|numbers|renderer|runtime|shading|spatial|tsl)(?:\/|$)/u,
      ],
      onlyBundle: false,
    },
  }),
  run: {
    tasks: {
      test: { command: "vp test run", cache: lockedCache() },
      build: { command: "vp pack", cache: lockedCache() },
    },
  },
  resolve: {
    dedupe: ["vitest"],
  },
  test: {
    isolate: false,
    server: {
      deps: {
        inline: ["@tanstack/oracles"],
      },
    },
  },
});
