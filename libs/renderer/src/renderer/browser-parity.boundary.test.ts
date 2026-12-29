import { FOUR, ONE, TWO, ZERO } from "@effect-three/core/numbers";
import { layer as nodeFsLayer } from "@effect/platform-node-shared/NodeFileSystem";
import { layer as nodePathLayer } from "@effect/platform-node-shared/NodePath";
import {
  Array as EffArray,
  Effect,
  Fiber,
  FileSystem,
  Layer,
  ManagedRuntime,
  Number as EffNumber,
  Path,
  Schema,
  Scope,
} from "effect";
import { chromium } from "playwright";
import type { Browser, Page } from "playwright";
import { REVISION } from "three";
import { describe, expect, it } from "vite-plus/test";

import type { ToneMappingKind } from "#/types.ts";

import {
  GpuRenderer,
  applyToneMapping,
  createDrawCommand,
  createFrameClock,
  createRenderBundle,
  createResourceReconciler,
  headlessBackendLive,
  makeWebXrManager,
  mountCanvas,
} from "./index.ts";

const taggedError = Schema.TaggedError;

class BrowserParityError extends taggedError<
  BrowserParityError,
  { readonly brand: unique symbol }
>()("BrowserParityError", { message: Schema.String }) {}

/** @hime5 effect-three.test.browser.chrome-path */
const CHROME_PATH = "/usr/bin/google-chrome";

/** @hime5 effect-three.test.browser.canvas-size */
const CANVAS_SIZE = 16;

/** @hime5 effect-three.test.browser.lifecycle-size */
const LIFECYCLE_SIZE = 64;

/** @hime5 effect-three.test.browser.fixed-dt */
const FIXED_DT = 0.016666666666666666;

/** @hime5 effect-three.test.browser.vert-count */
const VERT_COUNT = 6;

/** @hime5 effect-three.test.browser.expected-tris */
const EXPECTED_TRIS = 8;

/** @hime5 effect-three.test.browser.pixel-tol */
const PIXEL_TOL = 3;

/** @hime5 effect-three.test.browser.byte-max */
const BYTE_MAX = 255;

/** @hime5 effect-three.test.browser.exposure */
const TEST_EXPOSURE = 1.2;

/** @hime5 effect-three.test.browser.sample-rgb */
const SAMPLE_RGB = { red: 2.5, green: 0.8, blue: 0.2 };

/** @hime5 effect-three.test.browser.srgb-thresh */
const SRGB_THRESH = 0.0031308;

/** @hime5 effect-three.test.browser.srgb-slope */
const SRGB_SLOPE = 12.92;

/** @hime5 effect-three.test.browser.srgb-scale */
const SRGB_SCALE = 1.055;

/** @hime5 effect-three.test.browser.srgb-gamma */
const SRGB_GAMMA = 2.4;

/** @hime5 effect-three.test.browser.srgb-offset */
const SRGB_OFFSET = 0.055;

/** @hime5 effect-three.test.browser.timeout-ms */
const TEST_TIMEOUT_MS = 20_000;

/** @hime5 effect-three.test.browser.node-layer */
const NODE_LAYER = Layer.mergeAll(
  nodeFsLayer,
  nodePathLayer,
  headlessBackendLive({ width: LIFECYCLE_SIZE, height: LIFECYCLE_SIZE }),
);

/** @hime5 effect-three.test.browser.node-runtime */
const NODE_RUNTIME = ManagedRuntime.make(NODE_LAYER);

/** @hime5 effect-three.test.browser.modes */
const TONE_MODES: readonly ToneMappingKind[] = [
  "none",
  "linear",
  "reinhard",
  "cineon",
  "aces-filmic",
  "agx",
  "neutral",
];

/** @hime5 effect-three.test.browser.three-mode-ids */
const THREE_MODE_NAMES_LITERAL =
  '["NoToneMapping","LinearToneMapping","ReinhardToneMapping","CineonToneMapping","ACESFilmicToneMapping","AgXToneMapping","NeutralToneMapping"]';

/** @hime5 effect-three.test.browser.three-sources */
interface ThreeSources {
  readonly moduleJs: string;
  readonly coreJs: string;
}

/** @hime5 effect-three.test.browser.pixel-rows-schema */
const PixelRowsSchema = Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite]).pipe(
  Schema.Array,
  Schema.fromJsonString,
);

const decodePixelRows = Schema.decodeUnknownEffect(PixelRowsSchema);

const linearToSrgbByte = (lin: number): number => {
  const clamped = EffNumber.clamp(lin, { minimum: ZERO, maximum: ONE });
  let srgb = clamped * SRGB_SLOPE;
  if (clamped > SRGB_THRESH) {
    srgb = SRGB_SCALE * clamped ** (ONE / SRGB_GAMMA) - SRGB_OFFSET;
  }
  return Math.round(EffNumber.clamp(srgb, { minimum: ZERO, maximum: ONE }) * BYTE_MAX);
};

const tryPw = <Val>(thunk: () => Promise<Val>): Effect.Effect<Val, BrowserParityError> =>
  Effect.tryPromise({
    try: thunk,
    catch: (cause) => BrowserParityError.make({ message: String(cause) }),
  });

const launchHeadlessChrome = (): Effect.Effect<Browser, BrowserParityError> =>
  tryPw(() =>
    chromium.launch({
      executablePath: CHROME_PATH,
      args: [
        "--no-sandbox",
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
      ],
    }),
  );

const buildParityModuleScript = (): string => {
  const half = Math.floor(CANVAS_SIZE / TWO);
  const lines = [
    'import * as three from "/three.module.js";',
    "const renderer = new three.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });",
    `renderer.setSize(${String(CANVAS_SIZE)}, ${String(CANVAS_SIZE)});`,
    "renderer.outputColorSpace = three.SRGBColorSpace;",
    `renderer.toneMappingExposure = ${String(TEST_EXPOSURE)};`,
    "const scene = new three.Scene();",
    "const camera = new three.OrthographicCamera(-1, 1, 1, -1, 0, 1);",
    "const geo = new three.PlaneGeometry(2, 2);",
    `const mat = new three.MeshBasicMaterial({ color: new three.Color().setRGB(${String(SAMPLE_RGB.red)}, ${String(SAMPLE_RGB.green)}, ${String(SAMPLE_RGB.blue)}), toneMapped: true });`,
    "scene.add(new three.Mesh(geo, mat));",
    "const gl = renderer.getContext();",
    "const buf = new Uint8Array(4);",
    "const out = [];",
    `for (const modeName of ${THREE_MODE_NAMES_LITERAL}) {`,
    "  renderer.toneMapping = three[modeName];",
    "  renderer.render(scene, camera);",
    `  gl.readPixels(${String(half)}, ${String(half)}, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf);`,
    "  out.push([buf[0] ?? 0, buf[1] ?? 0, buf[2] ?? 0]);",
    "}",
    "renderer.dispose();",
    'document.body.dataset["pixels"] = JSON.stringify(out);',
    'document.body.dataset["ready"] = "1";',
  ];
  return EffArray.join(lines, "\n");
};

const mountThreeRoutes = (
  page: Page,
  sources: ThreeSources,
): Effect.Effect<void, BrowserParityError> =>
  Effect.gen(function* setupRoutes() {
    yield* tryPw(() =>
      page.route("http://parity.local/", (route) =>
        route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><html><body></body></html>",
        }),
      ),
    );
    yield* tryPw(() =>
      page.route("http://parity.local/three.module.js", (route) =>
        route.fulfill({ contentType: "application/javascript", body: sources.moduleJs }),
      ),
    );
    yield* tryPw(() =>
      page.route("http://parity.local/three.core.js", (route) =>
        route.fulfill({ contentType: "application/javascript", body: sources.coreJs }),
      ),
    );
  });

const renderAllModesInPage = (
  page: Page,
  sources: ThreeSources,
): Effect.Effect<readonly (readonly [number, number, number])[], BrowserParityError> =>
  Effect.gen(function* runPage() {
    yield* mountThreeRoutes(page, sources);
    yield* tryPw(() => page.goto("http://parity.local/"));
    yield* tryPw(() => page.addScriptTag({ type: "module", content: buildParityModuleScript() }));
    yield* tryPw(() => page.waitForFunction(() => document.body.dataset["ready"] === "1"));
    const raw = yield* tryPw(() => page.evaluate(() => document.body.dataset["pixels"] ?? "[]"));
    return yield* decodePixelRows(raw).pipe(
      Effect.mapError((cause) => BrowserParityError.make({ message: String(cause) })),
    );
  });

const readThreeSources = (): Effect.Effect<
  ThreeSources,
  BrowserParityError,
  FileSystem.FileSystem | Path.Path
> =>
  Effect.gen(function* loadSources() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const buildDir = path.resolve(import.meta.dirname, "../../node_modules/three/build");
    const moduleJs = yield* fs.readFileString(path.join(buildDir, "three.module.js"));
    const coreJs = yield* fs.readFileString(path.join(buildDir, "three.core.js"));
    return { moduleJs, coreJs };
  }).pipe(Effect.mapError((cause) => BrowserParityError.make({ message: String(cause) })));

const runReconcilerStep = Effect.fn(function* runReconcilerStep() {
  const disposed: string[] = [];
  const reconciler = yield* createResourceReconciler((key, childScope) =>
    Scope.addFinalizer(
      childScope,
      Effect.sync(() => {
        disposed.push(key);
      }),
    ),
  );
  yield* reconciler.sync(["mesh-a", "mesh-b"]);
  yield* reconciler.sync(["mesh-b"]);
  const active = yield* reconciler.activeCount;
  const result: Readonly<{ active: number; disposed: readonly string[] }> = {
    active,
    disposed,
  };
  return result;
});

const runRendererStep = Effect.fn(function* runRendererStep() {
  const bundle = createRenderBundle("idx", [
    createDrawCommand(
      "quad",
      { geometryId: "g1", materialId: "m1" },
      { indexCount: VERT_COUNT, instanceCount: FOUR },
    ),
  ]);
  const renderer = yield* GpuRenderer;
  const stats = yield* renderer.renderBundle(bundle);
  const compileFiber = yield* renderer.compileAsync("fn main() {}");
  const compiledLen = yield* Fiber.join(compileFiber);
  return { stats, compiledLen };
});

const runLifecycleCheck = Effect.fn(function* runLifecycleCheck() {
  const mount = yield* mountCanvas({
    width: LIFECYCLE_SIZE,
    height: LIFECYCLE_SIZE,
    pixelRatio: ONE,
    toneMapping: "agx",
    toneMappingExposure: ONE,
    preserveDrawingBuffer: false,
  });
  const clock = yield* createFrameClock({ mode: "manual" });
  const tick = yield* clock.tick(FIXED_DT);
  const reconciled = yield* runReconcilerStep();
  const rendered = yield* runRendererStep();
  const xr = yield* makeWebXrManager();
  const xrState = yield* xr.getState;
  const result: Readonly<{
    mount: typeof mount;
    tick: typeof tick;
    stats: typeof rendered.stats;
    compiledLen: number;
    reconciled: typeof reconciled;
    xr: typeof xrState;
  }> = {
    mount,
    tick,
    stats: rendered.stats,
    compiledLen: rendered.compiledLen,
    reconciled,
    xr: xrState,
  };
  return result;
});

const runThreePixelParity = (): Effect.Effect<
  readonly (readonly [number, number, number])[],
  BrowserParityError,
  FileSystem.FileSystem | Path.Path
> =>
  Effect.scoped(
    Effect.gen(function* runInBrowser() {
      const sources = yield* readThreeSources();
      const browser = yield* Effect.acquireRelease(launchHeadlessChrome(), (inst) =>
        Effect.promise(() => inst.close()),
      );
      const page = yield* Effect.acquireRelease(
        tryPw(() => browser.newPage()),
        (inst) => Effect.promise(() => inst.close()),
      );
      return yield* renderAllModesInPage(page, sources);
    }),
  );

const assertPixelParity = (pixels: readonly (readonly [number, number, number])[]): void => {
  for (let idx = ZERO; idx < TONE_MODES.length; idx += ONE) {
    const mode = TONE_MODES[idx] ?? "none";
    const actual = pixels[idx] ?? [ZERO, ZERO, ZERO];
    const mapped = applyToneMapping(mode, SAMPLE_RGB, TEST_EXPOSURE);

    expect(Math.abs(actual[ZERO] - linearToSrgbByte(mapped.red))).toBeLessThanOrEqual(PIXEL_TOL);
    expect(Math.abs(actual[ONE] - linearToSrgbByte(mapped.green))).toBeLessThanOrEqual(PIXEL_TOL);
    expect(Math.abs(actual[TWO] - linearToSrgbByte(mapped.blue))).toBeLessThanOrEqual(PIXEL_TOL);
  }
};

const assertLifecycleResult = (
  life: Readonly<Effect.Success<ReturnType<typeof runLifecycleCheck>>>,
): void => {
  expect(REVISION).toBe("188");
  expect(life.mount.width).toBe(LIFECYCLE_SIZE);
  expect(life.tick.steps).toBe(ONE);
  expect(life.stats.triangles).toBe(EXPECTED_TRIS);
  expect(life.compiledLen).toBeGreaterThan(ZERO);
  expect(life.reconciled.active).toBe(ONE);
  expect(life.reconciled.disposed).toContain("mesh-a");
  expect(life.xr.active).toBe(false);
};

describe("Stage 4 Playwright headless Chromium three@0.188.0 pixel parity", () => {
  it(
    "matches all 7 tone mappings and disposes Scope.fork resources via GpuRenderer",
    () => {
      const lifecycle = Effect.scoped(runLifecycleCheck());
      return NODE_RUNTIME.runPromise(
        Effect.all([runThreePixelParity(), lifecycle], { concurrency: 1 }).pipe(
          Effect.tap(([pixels, life]) =>
            Effect.sync(() => {
              assertPixelParity(pixels);
              assertLifecycleResult(life);
            }),
          ),
        ),
      );
    },
    TEST_TIMEOUT_MS,
  );
});
