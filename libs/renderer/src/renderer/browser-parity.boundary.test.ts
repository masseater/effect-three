import { NOTHING, STEP, TWICE, WHOLE, X_OFFSET, Y_OFFSET, Z_OFFSET } from "@effect-three/numbers";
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
  Option,
  Path,
  Predicate,
  Schema,
  Scope,
  String as EffString,
} from "effect";
import { chromium } from "playwright";
import type { Browser, Page } from "playwright";
import { REVISION } from "three";
import { build } from "vite-plus";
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

/** @hime5 effect-three.test.browser.sample-table */
const SAMPLE = { n2: 2 } as const;

const taggedError = Schema.TaggedError;

class BrowserParityError extends taggedError<
  BrowserParityError,
  { readonly brand: unique symbol }
>()("BrowserParityError", { message: Schema.String }) {}

/** @hime5 effect-three.test.browser.chrome-path */
const CHROME_PATH = "/usr/bin/google-chrome";

/** @hime5 effect-three.test.browser.nums */
const PARITY = {
  canvasSize: 16,
  lifecycleSize: 64,
  fixedDt: 0.016666666666666666,
  vertCount: 6,
  expectedTris: 8,
  pixelTol: 3,
  minDiff: 20,
  byteMax: 255,
  exposure: 1.2,
  sampleR: 2.5,
  sampleG: 0.8,
  sampleB: 0.2,
  srgbThresh: 0.0031308,
  srgbSlope: 12.92,
  srgbScale: 1.055,
  srgbGamma: 2.4,
  srgbOffset: 0.055,
  timeoutMs: 30_000,
} as const;

/** @hime5 effect-three.test.browser.node-layer */
const NODE_LAYER = Layer.mergeAll(
  nodeFsLayer,
  nodePathLayer,
  headlessBackendLive({ width: PARITY.lifecycleSize, height: PARITY.lifecycleSize }),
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
const THREE_MODES_LIT =
  '["NoToneMapping","LinearToneMapping","ReinhardToneMapping","CineonToneMapping","ACESFilmicToneMapping","AgXToneMapping","NeutralToneMapping"]';

/** @hime5 effect-three.test.browser.effect-mode-ids */
const EFFECT_MODES_LIT = '["none","linear","reinhard","cineon","aces-filmic","agx","neutral"]';

/** @hime5 effect-three.test.browser.sources */
interface BrowserSources {
  readonly moduleJs: string;
  readonly coreJs: string;
  readonly effectBundleJs: string;
}

/** @hime5 effect-three.test.browser.rgb-tuple */
const RgbTuple = Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite]);

/** @hime5 effect-three.test.browser.report-schema */
const BrowserReportSchema = Schema.Struct({
  threePixels: Schema.Array(RgbTuple),
  effectPixels: Schema.Array(RgbTuple),
  pbrCenter: RgbTuple,
  pbrCorner: RgbTuple,
  postCenter: RgbTuple,
  disposedBefore: Schema.Finite,
  disposedAfter: Schema.Struct({
    buffers: Schema.Finite,
    vaos: Schema.Finite,
    programs: Schema.Finite,
    textures: Schema.Finite,
    framebuffers: Schema.Finite,
    renderbuffers: Schema.Finite,
  }),
}).pipe(Schema.fromJsonString);

const decodeBrowserReport = Schema.decodeUnknownEffect(BrowserReportSchema);

type BrowserReport = typeof BrowserReportSchema.Type;

const linearToSrgbByte = (lin: number): number => {
  const clamped = EffNumber.clamp(lin, { minimum: 0, maximum: 1 });
  let srgb = clamped * PARITY.srgbSlope;
  if (clamped > PARITY.srgbThresh) {
    srgb = PARITY.srgbScale * clamped ** (WHOLE / PARITY.srgbGamma) - PARITY.srgbOffset;
  }
  return Math.round(EffNumber.clamp(srgb, { minimum: 0, maximum: 1 }) * PARITY.byteMax);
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

const buildVirtualEntrySource = (): string =>
  EffArray.join(
    [
      'export * from "./renderer/index.ts";',
      'export * from "./postprocessing/index.ts";',
      'export { boxGeometry, planeGeometry, sphereGeometry } from "@effect-three/spatial/geometry";',
      'export { meshNode, sceneNode } from "@effect-three/spatial/scene";',
      'export { cameraLookAt, orthographicCamera, perspectiveCamera } from "@effect-three/spatial/cameras";',
      'export { basicMaterial, standardMaterial } from "@effect-three/shading/materials";',
      'export { ambientLight, directionalLight } from "@effect-three/shading/lights";',
      'export { Effect, ManagedRuntime } from "effect";',
    ],
    "\n",
  );

const chunkCodeFromOutput = (output: readonly unknown[]): string => {
  for (const chunk of output) {
    if (
      Predicate.isObject(chunk) &&
      chunk["type"] === "chunk" &&
      Predicate.isString(chunk["code"])
    ) {
      return chunk["code"];
    }
  }
  return "";
};

const extractBundledChunkCode = (res: unknown): string => {
  let list: readonly unknown[] = [res];
  if (EffArray.isArray(res)) {
    list = res;
  }
  for (const item of list) {
    if (Predicate.isObject(item) && EffArray.isArray(item["output"])) {
      const code = chunkCodeFromOutput(item["output"]);
      if (code !== "") {
        return code;
      }
    }
  }
  return "";
};

const bundleEffectThreeRenderer = (
  pkgRoot: string,
  virtualId: string,
): Effect.Effect<string, BrowserParityError> =>
  tryPw(() =>
    build({
      configFile: false,
      logLevel: "silent",
      root: pkgRoot,
      plugins: [
        {
          name: "effect-three-parity-virtual",
          resolveId(id: string): string | undefined {
            if (id === virtualId || EffString.endsWith("__parity_entry__.ts")(id)) {
              return virtualId;
            }
            return Option.getOrUndefined(Option.none());
          },
          load(id: string): string | undefined {
            if (id === virtualId) {
              return buildVirtualEntrySource();
            }
            return Option.getOrUndefined(Option.none());
          },
        },
      ],
      build: {
        write: false,
        minify: false,
        lib: { entry: virtualId, formats: ["es"], fileName: "effect-three-renderer" },
      },
    }),
  ).pipe(Effect.map(extractBundledChunkCode));

const buildToneParityLines = (half: number): readonly string[] => [
  'import * as three from "/three.module.js";',
  'import * as ef from "/effect-three-renderer.js";',
  `const renderer = new three.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });`,
  `renderer.setSize(${String(PARITY.canvasSize)}, ${String(PARITY.canvasSize)});`,
  `renderer.outputColorSpace = three.SRGBColorSpace; renderer.toneMappingExposure = ${String(PARITY.exposure)};`,
  `const tScene = new three.Scene(); const tCam = new three.OrthographicCamera(-1, 1, 1, -1, 0, 1);`,
  `tScene.add(new three.Mesh(new three.PlaneGeometry(2, 2), new three.MeshBasicMaterial({ color: new three.Color().setRGB(${String(PARITY.sampleR)}, ${String(PARITY.sampleG)}, ${String(PARITY.sampleB)}), toneMapped: true })));`,
  `const tGl = renderer.getContext(); const buf = new Uint8Array(4); const threePixels = [];`,
  `for (const mn of ${THREE_MODES_LIT}) { renderer.toneMapping = three[mn]; renderer.render(tScene, tCam); tGl.readPixels(${String(half)}, ${String(half)}, 1, 1, tGl.RGBA, tGl.UNSIGNED_BYTE, buf); threePixels.push([buf[0] ?? 0, buf[1] ?? 0, buf[2] ?? 0]); }`,
  "renderer.dispose();",
  "const planeScene = ef.sceneNode({ id: 'p', children: [ef.meshNode({ id: 'q', geometry: ef.planeGeometry({ width: 2, height: 2 }), materialId: 'm' })] });",
  "const orthoCam = ef.orthographicCamera({ left: -1, right: 1, top: 1, bottom: -1, near: 0, far: 1, depthMode: 'webgl-neg-one-to-one' });",
  `const sampleMat = ef.basicMaterial({ id: 'm', color: { red: ${String(PARITY.sampleR)}, green: ${String(PARITY.sampleG)}, blue: ${String(PARITY.sampleB)} } });`,
  "const effectPixels = [];",
  `for (const mode of ${EFFECT_MODES_LIT}) {`,
  `  const rt = ef.ManagedRuntime.make(ef.webGl2BackendLive({ canvas: document.createElement('canvas'), width: ${String(PARITY.canvasSize)}, height: ${String(PARITY.canvasSize)}, toneMapping: mode, toneMappingExposure: ${String(PARITY.exposure)}, preserveDrawingBuffer: true }));`,
  "  const px = await rt.runPromise(ef.Effect.gen(function* () { const r = yield* ef.GpuRenderer; yield* r.renderScene({ scene: planeScene, camera: orthoCam, materials: { m: sampleMat } }); return yield* r.readPixels({ x: 8, y: 8, width: 1, height: 1 }); }));",
  "  effectPixels.push([px[0] ?? 0, px[1] ?? 0, px[2] ?? 0]); await rt.dispose();",
  "}",
];

const buildPbrAndDisposeLines = (): readonly string[] => [
  "const pbrCanvas = document.createElement('canvas');",
  "const deleted = { buffers: 0, vaos: 0, programs: 0, textures: 0, framebuffers: 0, renderbuffers: 0 };",
  "const origGetCtx = pbrCanvas.getContext.bind(pbrCanvas);",
  "pbrCanvas.getContext = (id, opts) => { const gl = origGetCtx(id, opts); if (gl && !gl.__spied) { gl.__spied = true; const wrap = (n, k) => { const fn = gl[n].bind(gl); gl[n] = (...a) => { deleted[k] += 1; return fn(...a); }; }; wrap('deleteBuffer', 'buffers'); wrap('deleteVertexArray', 'vaos'); wrap('deleteProgram', 'programs'); wrap('deleteTexture', 'textures'); wrap('deleteFramebuffer', 'framebuffers'); wrap('deleteRenderbuffer', 'renderbuffers'); } return gl; };",
  "const pbrScene = ef.sceneNode({ id: 'root', children: [ef.meshNode({ id: 'sph', geometry: ef.sphereGeometry({ radius: 0.75 }), materialId: 'red', position: { x: 0, y: 0, zz: 0 } }), ef.meshNode({ id: 'box', geometry: ef.boxGeometry({ width: 2, height: 2, depth: 0.5 }), materialId: 'blue', position: { x: 0, y: 0, zz: -2 } })] });",
  "const pbrCam = ef.cameraLookAt(ef.perspectiveCamera({ fovDegrees: 50, aspect: 1, near: 0.1, far: 50, position: { x: 0, y: 0, zz: 3 }, depthMode: 'webgpu-zero-to-one' }), { x: 0, y: 0, zz: 0 });",
  "const pbrMats = { red: ef.standardMaterial({ id: 'red', color: { red: 0.9, green: 0.15, blue: 0.1 }, roughness: 0.35, metalness: 0.1 }), blue: ef.standardMaterial({ id: 'blue', color: { red: 0.1, green: 0.25, blue: 0.9 }, roughness: 0.5 }) };",
  "const pbrLights = [ef.directionalLight({ position: { x: 2, y: 3, zz: 4 }, intensity: 2.5 }), ef.ambientLight({ intensity: 0.15 })];",
  "const pbrRt = ef.ManagedRuntime.make(ef.webGl2BackendLive({ canvas: pbrCanvas, width: 64, height: 64, toneMapping: 'aces-filmic', preserveDrawingBuffer: true }));",
  "const pbrRes = await pbrRt.runPromise(ef.Effect.gen(function* () {",
  "  const r = yield* ef.GpuRenderer; const base = { scene: pbrScene, camera: pbrCam, materials: pbrMats, lights: pbrLights, clearColor: { red: 0.02, green: 0.02, blue: 0.05 } };",
  "  yield* r.renderScene(base); const c1 = yield* r.readPixels({ x: 32, y: 32, width: 1, height: 1 }); const bg = yield* r.readPixels({ x: 0, y: 0, width: 1, height: 1 });",
  "  const pipe = ef.createPipeline(64, 64, [ef.bloomPass({ strength: 0.4, threshold: 0.2 }), ef.vignettePass({ strength: 0.5, radius: 0.7 })]);",
  "  yield* r.renderScene({ ...base, postPipeline: pipe }); const c2 = yield* r.readPixels({ x: 32, y: 32, width: 1, height: 1 });",
  "  return { pbrCenter: [c1[0], c1[1], c1[2]], pbrCorner: [bg[0], bg[1], bg[2]], postCenter: [c2[0], c2[1], c2[2]] };",
  "}));",
  "const disposedBefore = deleted.buffers + deleted.vaos + deleted.programs + deleted.textures + deleted.framebuffers + deleted.renderbuffers;",
  "await pbrRt.dispose();",
  'document.body.dataset["report"] = JSON.stringify({ threePixels, effectPixels, ...pbrRes, disposedBefore, disposedAfter: deleted });',
  'document.body.dataset["ready"] = "1";',
];

const mountBrowserRoutes = Effect.fn(function* mountBrowserRoutes(
  page: Page,
  sources: BrowserSources,
): Effect.fn.Return<void, BrowserParityError> {
  const routes: readonly (readonly [string, string, string])[] = [
    ["http://parity.local/", "text/html", "<!doctype html><html><body></body></html>"],
    ["http://parity.local/three.module.js", "application/javascript", sources.moduleJs],
    ["http://parity.local/three.core.js", "application/javascript", sources.coreJs],
    [
      "http://parity.local/effect-three-renderer.js",
      "application/javascript",
      sources.effectBundleJs,
    ],
  ];
  for (const [url, contentType, body] of routes) {
    yield* tryPw(() => page.route(url, (route) => route.fulfill({ contentType, body })));
  }
});

const runBrowserParityPage = Effect.fn(function* runBrowserParityPage(
  page: Page,
  sources: BrowserSources,
): Effect.fn.Return<BrowserReport, BrowserParityError> {
  yield* mountBrowserRoutes(page, sources);
  yield* tryPw(() => page.goto("http://parity.local/"));
  const script = EffArray.join(
    [...buildToneParityLines(Math.floor(PARITY.canvasSize / TWICE)), ...buildPbrAndDisposeLines()],
    "\n",
  );
  yield* tryPw(() => page.addScriptTag({ type: "module", content: script }));
  yield* tryPw(() => page.waitForFunction(() => document.body.dataset["ready"] === "1"));
  const raw = yield* tryPw(() => page.evaluate(() => document.body.dataset["report"] ?? "{}"));
  return yield* decodeBrowserReport(raw).pipe(
    Effect.mapError((cause) => BrowserParityError.make({ message: String(cause) })),
  );
});

const readBrowserSources = Effect.fn(
  function* readBrowserSources() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const pkgRoot = path.resolve(import.meta.dirname, "../..");
    const buildDir = path.join(pkgRoot, "node_modules/three/build");
    const moduleJs = yield* fs.readFileString(path.join(buildDir, "three.module.js"));
    const coreJs = yield* fs.readFileString(path.join(buildDir, "three.core.js"));
    const effectBundleJs = yield* bundleEffectThreeRenderer(
      pkgRoot,
      path.join(pkgRoot, "src/__parity_entry__.ts"),
    );
    return { moduleJs, coreJs, effectBundleJs };
  },
  Effect.mapError((cause) => BrowserParityError.make({ message: String(cause) })),
);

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
  const result: Readonly<{ active: number; disposed: readonly string[] }> = { active, disposed };
  return result;
});

const runBundleStep = Effect.fn(function* runBundleStep() {
  const bundle = createRenderBundle("idx", [
    createDrawCommand(
      "quad",
      { geometryId: "g1", materialId: "m1" },
      { indexCount: PARITY.vertCount, instanceCount: 4 },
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
    width: PARITY.lifecycleSize,
    height: PARITY.lifecycleSize,
    pixelRatio: 1,
    toneMapping: "agx",
    toneMappingExposure: 1,
    preserveDrawingBuffer: false,
  });
  const clock = yield* createFrameClock({ mode: "manual" });
  const tick = yield* clock.tick(PARITY.fixedDt);
  const reconciled = yield* runReconcilerStep();
  const rendered = yield* runBundleStep();
  const xrMgr = yield* makeWebXrManager();
  const xr = yield* xrMgr.getState;
  return { mount, tick, stats: rendered.stats, compiledLen: rendered.compiledLen, reconciled, xr };
});

const runBrowserVerification = (): Effect.Effect<
  BrowserReport,
  BrowserParityError,
  FileSystem.FileSystem | Path.Path
> =>
  Effect.scoped(
    Effect.gen(function* runInBrowser() {
      const sources = yield* readBrowserSources();
      const browser = yield* Effect.acquireRelease(launchHeadlessChrome(), (inst) =>
        Effect.promise(() => inst.close()),
      );
      const page = yield* Effect.acquireRelease(
        tryPw(() => browser.newPage()),
        (inst) => Effect.promise(() => inst.close()),
      );
      return yield* runBrowserParityPage(page, sources);
    }),
  );

const assertToneParity = (report: BrowserReport): void => {
  const sample = { red: PARITY.sampleR, green: PARITY.sampleG, blue: PARITY.sampleB };
  for (let idx = 0; idx < TONE_MODES.length; idx += STEP) {
    const mode = TONE_MODES[idx] ?? "none";
    const threeRgb = report.threePixels[idx] ?? [NOTHING, NOTHING, NOTHING];
    const effectRgb = report.effectPixels[idx] ?? [NOTHING, NOTHING, NOTHING];
    const mapped = applyToneMapping(mode, sample, PARITY.exposure);
    const refRgb: readonly [number, number, number] = [
      linearToSrgbByte(mapped.red),
      linearToSrgbByte(mapped.green),
      linearToSrgbByte(mapped.blue),
    ];
    for (let ch = 0; ch <= SAMPLE.n2; ch += STEP) {
      expect(Math.abs((threeRgb[ch] ?? NOTHING) - (refRgb[ch] ?? NOTHING))).toBeLessThanOrEqual(
        PARITY.pixelTol,
      );
      expect(Math.abs((effectRgb[ch] ?? NOTHING) - (threeRgb[ch] ?? NOTHING))).toBeLessThanOrEqual(
        PARITY.pixelTol,
      );
    }
  }
};

const assertGlDisposal = (report: BrowserReport): void => {
  expect(report.disposedBefore).toBe(NOTHING);
  expect(report.disposedAfter.buffers).toBeGreaterThan(NOTHING);
  expect(report.disposedAfter.vaos).toBeGreaterThan(NOTHING);
  expect(report.disposedAfter.programs).toBeGreaterThan(NOTHING);
  expect(report.disposedAfter.textures).toBeGreaterThan(NOTHING);
  expect(report.disposedAfter.framebuffers).toBeGreaterThan(NOTHING);
  expect(report.disposedAfter.renderbuffers).toBeGreaterThan(NOTHING);
};

const assertPbrAndDisposal = (report: BrowserReport): void => {
  const postDiff =
    Math.abs(report.postCenter[X_OFFSET] - report.pbrCenter[X_OFFSET]) +
    Math.abs(report.postCenter[Y_OFFSET] - report.pbrCenter[Y_OFFSET]) +
    Math.abs(report.postCenter[Z_OFFSET] - report.pbrCenter[Z_OFFSET]);

  expect(report.pbrCenter[X_OFFSET] - report.pbrCenter[Z_OFFSET]).toBeGreaterThan(PARITY.minDiff);
  expect(report.pbrCenter[X_OFFSET]).toBeGreaterThan(report.pbrCorner[X_OFFSET] + PARITY.minDiff);
  expect(postDiff).toBeGreaterThan(NOTHING);

  assertGlDisposal(report);
};

const assertLifecycleResult = (
  life: Readonly<Effect.Success<ReturnType<typeof runLifecycleCheck>>>,
): void => {
  expect(REVISION).toBe("188");
  expect(life.mount.width).toBe(PARITY.lifecycleSize);
  expect(life.tick.steps).toBe(WHOLE);
  expect(life.stats.triangles).toBe(PARITY.expectedTris);
  expect(life.compiledLen).toBeGreaterThan(NOTHING);
  expect(life.reconciled.active).toBe(WHOLE);
  expect(life.reconciled.disposed).toContain("mesh-a");
  expect(life.xr.active).toBe(false);
};

describe("Stage 4 Playwright headless Chromium three@0.188.0 real WebGL2 pixel parity", () => {
  it(
    "matches all 7 tone mappings on real WebGL2 canvas, renders 3D PBR + postprocessing, and disposes Scope resources",
    () => {
      const lifecycle = Effect.scoped(runLifecycleCheck());
      const browserRun = runBrowserVerification();
      return NODE_RUNTIME.runPromise(
        Effect.all([browserRun, lifecycle], { concurrency: 1 }).pipe(
          Effect.tap(([report, life]) =>
            Effect.sync(() => {
              assertToneParity(report);
              assertPbrAndDisposal(report);
              assertLifecycleResult(life);
            }),
          ),
        ),
      );
    },
    PARITY.timeoutMs,
  );
});
