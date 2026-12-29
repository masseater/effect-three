import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { defineConfig } from "vite-plus";

export default defineConfig({
  msch: {
    oracles: true,
    devDependencies: {
      "three and @types/three are used only for Playwright pixel parity tests": {
        dependencies: ["three", "@types/three"],
      },
      "naga-wasm validates generated postprocessing WGSL shaders in tests": {
        dependencies: ["naga-wasm"],
      },
      "fast-check runs seeded property tests for tone mapping and postprocessing": {
        dependencies: ["fast-check"],
      },
      "browser parity tests launch headless Chromium through Playwright": {
        dependencies: ["@vitest/browser-playwright", "dejavu-fonts-ttf", "playwright", "vitest"],
      },
      "WebGPU type definitions are used only during type-checking and tests": {
        dependencies: ["@webgpu/types"],
      },
    },
  },
  run: {
    tasks: {
      test: { command: "vp test run", cache: lockedCache() },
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
