import { browserTest } from "@r_masseater/msch/browser-test";
import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { defineConfig, mergeConfig } from "vite-plus";
import { playwright } from "vite-plus/test/browser-playwright";

export default defineConfig({
  msch: {
    fallow: { entry: ["src/**/*.ts"] },
    devDependencies: {
      "three and @types/three are the upstream that the pixels are compared with": {
        dependencies: ["three", "@types/three"],
      },
      "WebGPU type definitions are used only during type-checking": {
        dependencies: ["@webgpu/types"],
      },
      "Vitest browser mode launches Chromium through Playwright with fixed fonts": {
        dependencies: ["@vitest/browser-playwright", "dejavu-fonts-ttf", "playwright", "vitest"],
      },
    },
  },
  run: {
    tasks: {
      test: { command: "vp test run", cache: lockedCache() },
    },
  },
  ...mergeConfig(browserTest({ width: 320, height: 240 }), {
    optimizeDeps: {
      include: [
        "three/addons/tsl/display/BloomNode.js",
        "three/addons/tsl/display/FXAANode.js",
        "three/addons/tsl/display/GTAONode.js",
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
