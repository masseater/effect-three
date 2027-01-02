import { library } from "@r_masseater/msch/library";
import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { defineConfig } from "vite-plus";

export default defineConfig({
  presets: {
    oracles: true,
    "published-library": { installSize: "0 B" },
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
