import { library } from "@r_masseater/msch/library";
import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { defineConfig } from "vite-plus";

export default defineConfig({
  msch: {
    oracles: true,
    publish: { installSize: "0 B" },
    devDependencies: {
      "three and @types/three are used only for upstream parity tests and export coverage verification":
        { dependencies: ["three", "@types/three"] },
      "naga-wasm validates generated WGSL shaders in tests": { dependencies: ["naga-wasm"] },
      "fast-check runs seeded differential property tests against three@0.188.0": {
        dependencies: ["fast-check"],
      },
      "browser parity tests launch headless Chromium through Playwright and @vitest/browser-playwright":
        {
          dependencies: ["@vitest/browser-playwright", "dejavu-fonts-ttf", "playwright", "vitest"],
        },
      "WebGPU type definitions are used only during type-checking and tests": {
        dependencies: ["@webgpu/types"],
      },
    },
  },
  pack: await library({ directory: import.meta.dirname, platform: "browser" }),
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
