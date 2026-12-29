import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { defineConfig } from "vite-plus";

export default defineConfig({
  msch: {
    oracles: true,
    devDependencies: {
      "three and @types/three are used only for upstream parity tests": {
        dependencies: ["three", "@types/three"],
      },
      "fast-check runs seeded differential property tests against three@0.188.0": {
        dependencies: ["fast-check"],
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
