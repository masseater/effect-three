import { ONE, TWO, ZERO } from "@effect-three/core/numbers";
import { layer as nodePathLayer } from "@effect/platform-node-shared/NodePath";
import {
  Array as EffArray,
  Effect,
  ManagedRuntime,
  Option,
  Path,
  Predicate,
  Schema,
  String as EffString,
} from "effect";
import { chromium } from "playwright";
import type { Browser, Page } from "playwright";
import { build } from "vite-plus";
import { describe, expect, it } from "vite-plus/test";

import { createRenderTarget } from "./index.ts";

const taggedError = Schema.TaggedError;

class Wave2BrowserError extends taggedError<Wave2BrowserError, { readonly brand: unique symbol }>()(
  "Wave2BrowserError",
  { message: Schema.String },
) {}

/** @hime5 effect-three.test.wave2-browser.chrome-path */
const CHROME_PATH = "/usr/bin/google-chrome";

/** @hime5 effect-three.test.wave2-browser.chrome-args */
const CHROME_ARGS: readonly string[] = [
  "--no-sandbox",
  "--enable-unsafe-webgpu",
  "--use-webgpu-adapter=swiftshader",
  "--use-gl=angle",
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--enable-features=Vulkan",
  "--use-vulkan=swiftshader",
  "--disable-vulkan-surface",
  "--ignore-gpu-blocklist",
];

/** @hime5 effect-three.test.wave2-browser.consts */
const CFG = {
  timeoutMs: 45_000,
  hdrMinR: 2.2,
  hdrMinG: 1.1,
  hdrMinB: 0.5,
  instBrightMin: 140,
  instGapMax: 25,
  shadowContrastMin: 25,
  texBrightMin: 180,
  texDarkMax: 60,
  postBrightMin: 60,
} as const;

/** @hime5 effect-three.test.wave2-browser.path-runtime */
const PATH_RUNTIME = ManagedRuntime.make(nodePathLayer);

/** @hime5 effect-three.test.wave2-browser.rgb-schema */
const Rgb3Schema = Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite]);

/** @hime5 effect-three.test.wave2-browser.backend-schema */
const BackendResultSchema = Schema.Struct({
  hdrRgb: Rgb3Schema,
  instLeft: Rgb3Schema,
  instCenter: Rgb3Schema,
  instRight: Rgb3Schema,
  shadowLit: Rgb3Schema,
  shadowDark: Rgb3Schema,
  arrayRgb: Rgb3Schema,
  canvasRgb: Rgb3Schema,
  postRgb: Rgb3Schema,
  disposedOk: Schema.Boolean,
  gpuErrors: Schema.Array(Schema.String),
});

/** @hime5 effect-three.test.wave2-browser.report-schema */
const Wave2ReportSchema = Schema.Struct({
  webgl2: BackendResultSchema,
  webgpu: Schema.NullOr(BackendResultSchema),
}).pipe(Schema.fromJsonString);

type BackendResult = typeof BackendResultSchema.Type;
type Wave2Report = typeof Wave2ReportSchema.Type;

const decodeWave2Report = Schema.decodeUnknownEffect(Wave2ReportSchema);

const tryAsync = <Val>(thunk: () => Promise<Val>): Effect.Effect<Val, Wave2BrowserError> =>
  Effect.tryPromise({
    try: thunk,
    catch: (cause) => Wave2BrowserError.make({ message: String(cause) }),
  });

const buildVirtualBundleSource = (): string =>
  EffArray.join(
    [
      'export * from "./renderer/index.ts";',
      'export * from "./postprocessing/index.ts";',
      'export { boxGeometry, createBufferAttribute, createBufferGeometryHandle, planeGeometry } from "@effect-three/spatial/geometry";',
      'export { createInstancedMeshHandle, createMesh, createSceneHandle, meshNode, sceneNode } from "@effect-three/spatial/scene";',
      'export { cameraLookAt, orthographicCamera, perspectiveCamera } from "@effect-three/spatial/cameras";',
      'export { basicMaterial, createNodeMaterial, standardMaterial } from "@effect-three/shading/materials";',
      'export { ambientLight, createDirectionalShadowCaster } from "@effect-three/shading/lights";',
      'export { createCanvasTexture, createDataArrayTexture, createDataTextureHandle } from "@effect-three/shading/textures";',
      'export { tslAttribute, tslMrt, tslNormalView, tslTexture, tslUniform, tslVarying, tslVec4 } from "@effect-three/tsl/tsl";',
      'export { Effect, ManagedRuntime } from "effect";',
    ],
    "\n",
  );

const findChunkInOutputs = (outputs: readonly unknown[]): string => {
  for (const chunk of outputs) {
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

const pickChunkCode = (res: unknown): string => {
  let entries: readonly unknown[] = [res];
  if (EffArray.isArray(res)) {
    entries = res;
  }
  for (const item of entries) {
    if (Predicate.isObject(item) && EffArray.isArray(item["output"])) {
      const code = findChunkInOutputs(item["output"]);
      if (code !== "") {
        return code;
      }
    }
  }
  return "";
};

const bundleWave2BrowserLib = (
  pkgRoot: string,
  virtualId: string,
): Effect.Effect<string, Wave2BrowserError> =>
  tryAsync(() =>
    build({
      configFile: false,
      logLevel: "silent",
      root: pkgRoot,
      plugins: [
        {
          name: "wave2-browser-virtual",
          resolveId(id: string): string | undefined {
            if (id === virtualId || EffString.endsWith("__wave2_browser_entry__.ts")(id)) {
              return virtualId;
            }
            return Option.getOrUndefined(Option.none());
          },
          load(id: string): string | undefined {
            if (id === virtualId) {
              return buildVirtualBundleSource();
            }
            return Option.getOrUndefined(Option.none());
          },
        },
      ],
      build: {
        write: false,
        minify: false,
        lib: { entry: virtualId, formats: ["es"], fileName: "wave2-bundle" },
      },
    }),
  ).pipe(Effect.map(pickChunkCode));

const buildHdrAndInstScript = (): string =>
  EffArray.join(
    [
      'import * as ef from "/wave2-bundle.js";',
      "const rgb = (px) => [px[0] ?? 0, px[1] ?? 0, px[2] ?? 0];",
      "const pxAt = (buf, x, y) => { const idx = (y * 64 + x) * 4; return [buf[idx] ?? 0, buf[idx + 1] ?? 0, buf[idx + 2] ?? 0]; };",
      "const fillBytes = (w, h, rgba) => { const out = new Uint8Array(w * h * 4); for (let i = 0; i < w * h; i += 1) { out.set(rgba, i * 4); } return out; };",
      "const transMat = (tx) => new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, tx,0,0,1]);",
      "const orthoCam = (span, depthMode) => ef.cameraLookAt(ef.orthographicCamera({ left: -span, right: span, top: span, bottom: -span, near: 0.1, far: 12, position: { x: 0, y: 0, zz: 5 }, depthMode }), { x: 0, y: 0, zz: 0 });",
      "const runHdrTest = (r, depthMode) => ef.Effect.gen(function* () {",
      "  const geom = ef.createBufferGeometryHandle(ef.planeGeometry({ width: 2, height: 2 }));",
      "  const posCount = geom.toDescriptor().attributes.position.count;",
      "  const boost = new Float32Array(posCount * 3);",
      "  for (let i = 0; i < posCount; i += 1) { boost[i * 3] = 1.0; boost[i * 3 + 1] = 0.5; boost[i * 3 + 2] = 0.25; }",
      "  geom.setAttribute('aBoost', ef.createBufferAttribute(boost, 3));",
      "  const tex = ef.createDataTextureHandle({ width: 2, height: 2, data: fillBytes(2, 2, [255, 255, 255, 255]) });",
      "  const uGain = ef.tslUniform(3.0, 'float', 'uGain');",
      "  const vBoost = ef.tslVarying(ef.tslAttribute('aBoost', 'vec3'), 'vBoost');",
      "  const mat = ef.createNodeMaterial({ id: 'hdr-mat', toneMapped: false, colorNode: ef.tslTexture(tex).xyz.mul(vBoost).mul(uGain) });",
      "  const scene = ef.createSceneHandle({ name: 'hdr-s' }); scene.add(ef.createMesh(geom, mat));",
      "  const rt = ef.createRenderTarget({ width: 16, height: 16, format: 'rgba32float' });",
      "  yield* r.setRenderTarget(rt);",
      "  yield* r.renderScene({ scene, camera: orthoCam(1, depthMode), materials: {}, clearColor: { red: 0, green: 0, blue: 0 } });",
      "  const raw = yield* r.readRenderTargetPixels(rt, { x: 8, y: 8, width: 1, height: 1 });",
      "  yield* r.setRenderTarget(null);",
      "  const f32 = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4));",
      "  rt.dispose(); tex.dispose(); mat.dispose();",
      "  return [f32[0] ?? 0, f32[1] ?? 0, f32[2] ?? 0];",
      "});",
      "const runInstancedTest = (r, depthMode) => ef.Effect.gen(function* () {",
      "  const geom = ef.createBufferGeometryHandle(ef.planeGeometry({ width: 0.9, height: 0.9 }));",
      "  const mat = ef.basicMaterial({ id: 'inst-m', color: { red: 0.95, green: 0.2, blue: 0.1 }, toneMapped: false });",
      "  const inst = ef.createInstancedMeshHandle(geom, mat, { maxCount: 2 });",
      "  inst.setMatrixAt(0, transMat(-1.1)); inst.setMatrixAt(1, transMat(1.1));",
      "  const scene = ef.createSceneHandle({ name: 'inst-s' }); scene.add(inst);",
      "  yield* r.renderScene({ scene, camera: orthoCam(2, depthMode), materials: {}, clearColor: { red: 0, green: 0, blue: 0 } });",
      "  const buf = yield* r.readPixels({ x: 0, y: 0, width: 64, height: 64 });",
      "  return { instLeft: pxAt(buf, 14, 32), instCenter: pxAt(buf, 32, 32), instRight: pxAt(buf, 50, 32) };",
      "});",
    ],
    "\n",
  );

const buildShadowAndTexScript = (): string =>
  EffArray.join(
    [
      "const runShadowTest = (r, depthMode) => ef.Effect.gen(function* () {",
      "  const recvMat = ef.standardMaterial({ id: 'recv', color: { red: 1, green: 1, blue: 1 }, roughness: 0.9, metalness: 0 });",
      "  const recv = ef.createMesh(ef.planeGeometry({ width: 4, height: 4 }), recvMat); recv.receiveShadow = true; recv.castShadow = false;",
      "  const occ = ef.createMesh(ef.boxGeometry({ width: 1.2, height: 5, depth: 0.5 }), recvMat); occ.position.set(2.7, 0, 3.7); occ.castShadow = true;",
      "  const scene = ef.createSceneHandle({ name: 'sh-s' }); scene.add(recv); scene.add(occ);",
      "  const sun = ef.createDirectionalShadowCaster({ id: 'sun', position: { x: 4, y: 0, zz: 4 }, target: { x: 0, y: 0, zz: 0 }, intensity: 3.5, mapSize: { width: 256, height: 256 }, frustum: { left: -5, right: 5, top: 5, bottom: -5, near: 0.1, far: 15 }, bias: 0.002 });",
      "  yield* r.setShadowMapEnabled(true, 'pcf-soft');",
      "  yield* r.renderScene({ scene, camera: orthoCam(2, depthMode), materials: {}, lights: [sun, ef.ambientLight({ intensity: 0.1 })], shadowCasters: [sun], clearColor: { red: 0, green: 0, blue: 0 } });",
      "  const buf = yield* r.readPixels({ x: 0, y: 0, width: 64, height: 64 });",
      "  yield* r.setShadowMapEnabled(false); sun.dispose();",
      "  return { shadowLit: pxAt(buf, 48, 32), shadowDark: pxAt(buf, 16, 32) };",
      "});",
      "const runTexturesTest = (r, depthMode) => ef.Effect.gen(function* () {",
      "  const arrTex = ef.createDataArrayTexture({ width: 4, height: 4, depth: 2, data: new Uint8Array(4 * 4 * 2 * 4) });",
      "  yield* r.initTexture(arrTex);",
      "  yield* r.uploadTextureRegion(arrTex, { origin: [0, 0, 1], size: [4, 4, 1], data: fillBytes(4, 4, [0, 240, 0, 255]), bytesPerRow: 16 });",
      "  const arrMat = ef.createNodeMaterial({ id: 'arr-m', toneMapped: false, colorNode: ef.tslTexture(arrTex).depth(1).xyz });",
      "  const quad = ef.planeGeometry({ width: 2, height: 2 });",
      "  const arrScene = ef.createSceneHandle({ name: 'arr-s' }); arrScene.add(ef.createMesh(quad, arrMat));",
      "  yield* r.renderScene({ scene: arrScene, camera: orthoCam(1, depthMode), materials: {}, clearColor: { red: 0, green: 0, blue: 0 } });",
      "  const arrayRgb = rgb(yield* r.readPixels({ x: 32, y: 32, width: 1, height: 1 }));",
      "  const c2d = document.createElement('canvas'); c2d.width = 16; c2d.height = 16;",
      "  const ctx2d = c2d.getContext('2d'); ctx2d.fillStyle = 'rgb(10, 40, 240)'; ctx2d.fillRect(0, 0, 16, 16);",
      "  const cTex = ef.createCanvasTexture({ source: c2d }); yield* r.initTexture(cTex);",
      "  const cMat = ef.createNodeMaterial({ id: 'canv-m', toneMapped: false, colorNode: ef.tslTexture(cTex).xyz });",
      "  const cScene = ef.createSceneHandle({ name: 'canv-s' }); cScene.add(ef.createMesh(quad, cMat));",
      "  yield* r.renderScene({ scene: cScene, camera: orthoCam(1, depthMode), materials: {}, clearColor: { red: 0, green: 0, blue: 0 } });",
      "  const canvasRgb = rgb(yield* r.readPixels({ x: 32, y: 32, width: 1, height: 1 }));",
      "  arrTex.dispose(); cTex.dispose(); arrMat.dispose(); cMat.dispose();",
      "  return { arrayRgb, canvasRgb };",
      "});",
    ],
    "\n",
  );

const buildPostAndDriverScript = (): string =>
  EffArray.join(
    [
      "const runPostTest = (r, depthMode) => ef.Effect.gen(function* () {",
      "  const scene = ef.sceneNode({ id: 'post-s', children: [ef.meshNode({ id: 'q', geometry: ef.planeGeometry({ width: 2, height: 2 }), materialId: 'b' })] });",
      "  const cam = orthoCam(1, depthMode);",
      "  const passNode = ef.tslPass(scene, cam, { format: 'rgba16float', materials: { b: ef.basicMaterial({ id: 'b', color: { red: 2.0, green: 1.2, blue: 0.6 }, toneMapped: false }) } });",
      "  passNode.setMRT(ef.tslMrt({ output: ef.tslVec4(1, 1, 1, 1), normal: ef.tslNormalView() }));",
      "  const gtao = ef.tslGtao(passNode.getTextureNode('depth'), passNode.getTextureNode('normal'), cam);",
      "  const bloom = ef.tslBloom(passNode.getTextureNode('output'), 0.5, 0.34, 0.3);",
      "  const outNode = ef.tslRenderOutput(passNode.add(bloom).mul(gtao.getTextureNode().red), 'neutral', 'srgb');",
      "  const fxaa = ef.tslFxaa(outNode);",
      "  const pipeline = ef.createRenderPipeline(r, fxaa, { outputColorTransform: false });",
      "  yield* passNode.compileAsync(r); yield* pipeline.render;",
      "  const postRgb = rgb(yield* r.readPixels({ x: 32, y: 32, width: 1, height: 1 }));",
      "  passNode.dispose(); gtao.dispose(); bloom.dispose(); outNode.dispose(); fxaa.dispose(); pipeline.dispose();",
      "  const disposedOk = passNode.renderTarget.disposed && gtao.renderTarget.disposed && bloom.renderTarget.disposed && outNode.renderTarget.disposed && fxaa.renderTarget.disposed && pipeline.disposed;",
      "  return { postRgb, disposedOk };",
      "});",
      "const runSuite = async (layer, depthMode, gpuErrors) => {",
      "  const rt = ef.ManagedRuntime.make(layer);",
      "  const res = await rt.runPromise(ef.Effect.gen(function* () {",
      "    const r = yield* ef.GpuRenderer;",
      "    const hdrRgb = yield* runHdrTest(r, depthMode);",
      "    const inst = yield* runInstancedTest(r, depthMode);",
      "    const sh = yield* runShadowTest(r, depthMode);",
      "    const tex = yield* runTexturesTest(r, depthMode);",
      "    const post = yield* runPostTest(r, depthMode);",
      "    return { hdrRgb, ...inst, ...sh, ...tex, ...post, gpuErrors };",
      "  }));",
      "  await rt.dispose(); return res;",
      "};",
      "const webgl2 = await runSuite(ef.webGl2BackendLive({ canvas: document.createElement('canvas'), width: 64, height: 64, toneMapping: 'none', preserveDrawingBuffer: true }), 'webgl-neg-one-to-one', []);",
      "let webgpu = null;",
      "if (navigator.gpu) {",
      "  const adapter = await navigator.gpu.requestAdapter();",
      "  if (adapter) {",
      "    const dev = await adapter.requestDevice(); const gpuErrors = [];",
      "    dev.addEventListener('uncapturederror', (ev) => { gpuErrors.push(ev.error?.message ?? String(ev.error)); });",
      "    webgpu = await runSuite(ef.webGpuBackendLive({ canvas: document.createElement('canvas'), gpuDevice: dev, width: 64, height: 64, toneMapping: 'none', preserveDrawingBuffer: true }), 'webgpu-zero-to-one', gpuErrors);",
      "    await dev.queue.onSubmittedWorkDone(); dev.destroy();",
      "  }",
      "}",
      'document.body.dataset["wave2Report"] = JSON.stringify({ webgl2, webgpu });',
      'document.body.dataset["wave2Done"] = "1";',
    ],
    "\n",
  );

const attachPageErrorListeners = (page: Page, onError: (msg: string) => void): void => {
  page.on("pageerror", (err) => {
    onError(`pageerror:${err.message}`);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      onError(`console:${msg.text()}`);
    }
  });
};

const mountWave2Routes = (page: Page, bundleJs: string): Effect.Effect<void, Wave2BrowserError> =>
  Effect.gen(function* setup() {
    yield* tryAsync(() =>
      page.route("http://127.0.0.1/", (route) =>
        route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><html><body></body></html>",
        }),
      ),
    );
    yield* tryAsync(() =>
      page.route("http://127.0.0.1/wave2-bundle.js", (route) =>
        route.fulfill({ contentType: "application/javascript", body: bundleJs }),
      ),
    );
  });

const executeBrowserWave2Page = (
  page: Page,
  bundleJs: string,
): Effect.Effect<
  Readonly<{ report: Wave2Report; pageErrors: readonly string[] }>,
  Wave2BrowserError
> =>
  Effect.gen(function* runPage() {
    const pageErrors: string[] = [];
    attachPageErrorListeners(page, (msg) => {
      pageErrors.push(msg);
    });
    yield* mountWave2Routes(page, bundleJs);
    yield* tryAsync(() => page.goto("http://127.0.0.1/"));
    const script = EffArray.join(
      [buildHdrAndInstScript(), buildShadowAndTexScript(), buildPostAndDriverScript()],
      "\n",
    );
    yield* tryAsync(() => page.addScriptTag({ type: "module", content: script }));
    yield* tryAsync(() => page.waitForFunction(() => document.body.dataset["wave2Done"] === "1"));
    const raw = yield* tryAsync(() =>
      page.evaluate(() => document.body.dataset["wave2Report"] ?? "{}"),
    );
    const report = yield* decodeWave2Report(raw).pipe(
      Effect.mapError((cause) => Wave2BrowserError.make({ message: String(cause) })),
    );
    return { report, pageErrors };
  });

const runWave2BrowserCheck = (): Effect.Effect<
  Readonly<{ report: Wave2Report; pageErrors: readonly string[] }>,
  Wave2BrowserError,
  Path.Path
> =>
  Effect.scoped(
    Effect.gen(function* body() {
      const path = yield* Path.Path;
      const pkgRoot = path.resolve(import.meta.dirname, "../..");
      const bundleJs = yield* bundleWave2BrowserLib(
        pkgRoot,
        path.join(pkgRoot, "src/__wave2_browser_entry__.ts"),
      );
      const browser: Browser = yield* Effect.acquireRelease(
        tryAsync(() => chromium.launch({ executablePath: CHROME_PATH, args: [...CHROME_ARGS] })),
        (inst) => Effect.promise(() => inst.close()),
      );
      const page = yield* Effect.acquireRelease(
        tryAsync(() => browser.newPage()),
        (inst) => Effect.promise(() => inst.close()),
      );
      return yield* executeBrowserWave2Page(page, bundleJs);
    }),
  );

const assertSceneAndShadowResult = (res: BackendResult): void => {
  expect(res.gpuErrors).toStrictEqual([]);
  expect(res.hdrRgb[ZERO]).toBeGreaterThan(CFG.hdrMinR);
  expect(res.hdrRgb[ONE]).toBeGreaterThan(CFG.hdrMinG);
  expect(res.hdrRgb[TWO]).toBeGreaterThan(CFG.hdrMinB);
  expect(res.instLeft[ZERO]).toBeGreaterThan(CFG.instBrightMin);
  expect(res.instRight[ZERO]).toBeGreaterThan(CFG.instBrightMin);
  expect(res.instCenter[ZERO]).toBeLessThan(CFG.instGapMax);
  expect(res.shadowLit[ZERO] - res.shadowDark[ZERO]).toBeGreaterThan(CFG.shadowContrastMin);
};

const assertTexAndPostResult = (res: BackendResult): void => {
  expect(res.arrayRgb[ONE]).toBeGreaterThan(CFG.texBrightMin);
  expect(res.arrayRgb[ZERO]).toBeLessThan(CFG.texDarkMax);
  expect(res.canvasRgb[TWO]).toBeGreaterThan(CFG.texBrightMin);
  expect(res.canvasRgb[ZERO]).toBeLessThan(CFG.texDarkMax);
  expect(res.postRgb[ZERO]).toBeGreaterThan(CFG.postBrightMin);
  expect(res.disposedOk).toBe(true);
};

const assertBackendResult = (res: BackendResult): void => {
  assertSceneAndShadowResult(res);
  assertTexAndPostResult(res);
};

describe("Wave 2b Playwright real Chrome WebGL2 + Dawn WebGPU boundary tests", () => {
  it(
    "validates NodeMaterial HDR float readback, InstancedMesh, shadows, DataArray/Canvas textures, and composed tslPass+Bloom+GTAO+FXAA pipeline with zero GPU/console errors",
    () =>
      PATH_RUNTIME.runPromise(
        runWave2BrowserCheck().pipe(
          Effect.tap(({ report, pageErrors }) =>
            Effect.sync(() => {
              const probeRt = createRenderTarget({ width: ONE, height: ONE });
              probeRt.dispose();

              expect(probeRt.disposed).toBe(true);
              expect(pageErrors).toStrictEqual([]);
              expect(report.webgpu).not.toBeNull();

              assertBackendResult(report.webgl2);
              if (Predicate.isNotNull(report.webgpu)) {
                assertBackendResult(report.webgpu);
              }
            }),
          ),
        ),
      ),
    CFG.timeoutMs,
  );
});
