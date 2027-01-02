import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { defineConfig } from "vite-plus";

export default defineConfig({
  presets: {
    oracles: true,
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
