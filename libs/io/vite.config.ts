import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { defineConfig } from "vite-plus";

export default defineConfig({
  msch: {
    oracles: true,
    devDependencies: {
      "three and @types/three are used only for upstream parity tests": {
        dependencies: ["three", "@types/three"],
      },
      "fast-check runs seeded round-trip and differential parity tests": {
        dependencies: ["fast-check"],
      },
      "Type definitions for optional peer dependency draco3dgltf during type-checking": {
        dependencies: ["@types/draco3dgltf"],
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
