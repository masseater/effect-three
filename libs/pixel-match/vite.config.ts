import { browserTest } from "@r_masseater/msch/browser-test";
import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { defineConfig, mergeConfig } from "vite-plus";
import { playwright } from "vite-plus/test/browser-playwright";

export default defineConfig({
  run: {
    tasks: {
      test: { command: "vp test run", cache: lockedCache() },
    },
  },
  ...mergeConfig(browserTest({ width: 320, height: 240 }), {
    optimizeDeps: {
      include: [
        "@effect-three/pixel-scenes > @effect-three/io > effect/http",
        "@effect-three/pixel-scenes > three/addons/tsl/display/BloomNode.js",
        "@effect-three/pixel-scenes > three/addons/tsl/display/FXAANode.js",
        "@effect-three/pixel-scenes > three/addons/tsl/display/GTAONode.js",
      ],
    },
    test: {
      browser: {
        provider: playwright({
          launchOptions: {
            executablePath: "/usr/bin/google-chrome",
            args: [
              "--enable-unsafe-webgpu",
              "--use-webgpu-adapter=swiftshader",
              "--use-gl=angle",
              "--use-angle=swiftshader",
              "--enable-unsafe-swiftshader",
              "--enable-features=Vulkan",
              "--use-vulkan=swiftshader",
              "--disable-vulkan-surface",
              "--ignore-gpu-blocklist",
            ],
          },
        }),
      },
    },
  }),
});
