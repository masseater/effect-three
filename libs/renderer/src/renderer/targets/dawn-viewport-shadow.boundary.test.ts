import { X_OFFSET, Y_OFFSET, Z_OFFSET } from "@effect-three/numbers";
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

class DawnBoundaryError extends taggedError<DawnBoundaryError, { readonly brand: unique symbol }>()(
  "DawnBoundaryError",
  { message: Schema.String },
) {}

/** @hime5 effect-three.test.dawn-boundary.chrome-path */
const CHROME_PATH = "/usr/bin/google-chrome";

/** @hime5 effect-three.test.dawn-boundary.chrome-args */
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

/** @hime5 effect-three.test.dawn-boundary.cfg */
const CFG = {
  timeoutMs: 45_000,
  colorMinByte: 120,
  colorMinFloat: 0.5,
  depthMinByte: 5,
  depthMaxByte: 250,
  depthMinFloat: 0.02,
  depthMaxFloat: 0.98,
  shadowContrastMin: 20,
} as const;

/** @hime5 effect-three.test.dawn-boundary.path-runtime */
const PATH_RUNTIME = ManagedRuntime.make(nodePathLayer);

/** @hime5 effect-three.test.dawn-boundary.rgb-schema */
const Rgb3Schema = Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite]);

/** @hime5 effect-three.test.dawn-boundary.backend-schema */
const ViewportBackendSchema = Schema.Struct({
  rtDepth24Frame1: Rgb3Schema,
  rtDepth24Frame2: Rgb3Schema,
  rtDepth32Frame1: Rgb3Schema,
  canvasFrame1: Rgb3Schema,
  canvasFrame2: Rgb3Schema,
  postQuadOk: Schema.Boolean,
  shadowLit: Rgb3Schema,
  shadowDark: Rgb3Schema,
  gpuErrors: Schema.Array(Schema.String),
});

/** @hime5 effect-three.test.dawn-boundary.report-schema */
const DawnReportSchema = Schema.Struct({
  driverError: Schema.NullOr(Schema.String),
  dawnUniformityErrors: Schema.Array(Schema.String),
  glShadowCameraUniforms: Schema.Array(Schema.String),
  webgl2: Schema.NullOr(ViewportBackendSchema),
  webgpu: Schema.NullOr(ViewportBackendSchema),
}).pipe(Schema.fromJsonString);

type ViewportBackendResult = typeof ViewportBackendSchema.Type;

type DawnBoundaryReport = typeof DawnReportSchema.Type;

const decodeDawnReport = Schema.decodeUnknownEffect(DawnReportSchema);

const tryAsync = <Val>(thunk: () => Promise<Val>): Effect.Effect<Val, DawnBoundaryError> =>
  Effect.tryPromise({
    try: thunk,
    catch: (cause) => DawnBoundaryError.make({ message: String(cause) }),
  });

const buildVirtualBundleSource = (): string =>
  EffArray.join(
    [
      'export * from "./renderer/index.ts";',
      'export { compileMaterialShaders } from "./renderer/material-program/material-shaders.ts";',
      'export { boxGeometry, createBufferGeometryHandle, planeGeometry } from "@effect-three/spatial/geometry";',
      'export { createMesh, createSceneHandle } from "@effect-three/spatial/scene";',
      'export { cameraLookAt, orthographicCamera, perspectiveCamera } from "@effect-three/spatial/cameras";',
      'export { basicMaterial, createMeshStandardNodeMaterial, createNodeMaterial, standardMaterial } from "@effect-three/shading/materials";',
      'export { ambientLight, createDirectionalShadowCaster } from "@effect-three/shading/lights";',
      'export { createDepthTexture } from "@effect-three/shading/textures";',
      'export { tslCameraFar, tslCameraNear, tslCameraPosition, tslCameraProjectionMatrix, tslCameraViewMatrix, tslCameraWorldMatrix, tslFloat, tslFn, tslIf, tslNormalLocal, tslNormalWorld, tslPositionLocal, tslPositionWorld, tslScreenSize, tslScreenUV, tslTexture, tslVarying, tslVec2, tslVec3, tslVec4, tslViewportDepthTexture, tslViewportLinearDepth, tslViewportTexture } from "@effect-three/tsl/tsl";',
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

const bundleBoundaryLib = (
  pkgRoot: string,
  virtualId: string,
): Effect.Effect<string, DawnBoundaryError> =>
  tryAsync(() =>
    build({
      configFile: false,
      logLevel: "silent",
      root: pkgRoot,
      plugins: [
        {
          name: "dawn-boundary-virtual",
          resolveId(id: string): string | undefined {
            if (id === virtualId || EffString.endsWith("__dawn_boundary_entry__.ts")(id)) {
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
        lib: { entry: virtualId, formats: ["es"], fileName: "dawn-bundle" },
      },
    }),
  ).pipe(Effect.map(pickChunkCode));

const buildUniformityAndHelpersScript = (): string =>
  EffArray.join(
    [
      'import * as ef from "/dawn-bundle.js";',
      "const rgbBytes = (px) => [px[0] ?? 0, px[1] ?? 0, px[2] ?? 0];",
      "const f16 = (h) => { const s = (h & 0x8000) ? -1 : 1; const e = (h >> 10) & 0x1f; const f = h & 0x3ff; if (e === 0) return s * Math.pow(2, -14) * (f / 1024); if (e === 31) return f ? NaN : s * Infinity; return s * Math.pow(2, e - 15) * (1 + f / 1024); };",
      "const rgbFloat16 = (raw) => { const u = new Uint16Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 2)); return [f16(u[0] ?? 0), f16(u[1] ?? 0), f16(u[2] ?? 0)]; };",
      "const perspCam = (depthMode) => ef.cameraLookAt(ef.perspectiveCamera({ fovDegrees: 50, aspect: 1, near: 0.5, far: 10, position: { x: 0, y: 0, zz: 4 }, depthMode }), { x: 0, y: 0, zz: 0 });",
      "const orthoCam = (span, depthMode) => ef.cameraLookAt(ef.orthographicCamera({ left: -span, right: span, top: span, bottom: -span, near: 0.1, far: 12, position: { x: 0, y: 0, zz: 5 }, depthMode }), { x: 0, y: 0, zz: 0 });",
      "const checkDawnUniformity = async (dev) => {",
      "  const errs = [];",
      "  const depthTex = ef.createDepthTexture({ id: 'sun-u', width: 16, height: 16, format: 'depth16unorm', compareFunction: 'less-equal' });",
      "  const customShadow = ef.tslFn(() => {",
      "    const open = ef.tslFloat(1).toVar();",
      "    const inside = ef.tslPositionWorld().x.greaterThan(ef.tslFloat(0));",
      "    ef.tslIf(inside, () => { open.assign(ef.tslTexture(depthTex, ef.tslVec2(0.5, 0.5)).compare(ef.tslFloat(0.5))); });",
      "    return open;",
      "  })();",
      "  const vpMat = ef.createNodeMaterial({",
      "    id: 'non-uniform-vp-dawn',",
      "    outputNode: ef.tslFn(() => {",
      "      const out = ef.tslVec4(0, 0, 0, 1).toVar();",
      "      ef.tslIf(ef.tslPositionWorld().x.greaterThan(ef.tslFloat(0)), () => {",
      "        const c = ef.tslViewportTexture(ef.tslScreenUV()).rgb;",
      "        out.assign(ef.tslVec4(c.red, ef.tslViewportDepthTexture(), ef.tslViewportLinearDepth(), 1));",
      "      });",
      "      return out;",
      "    })(),",
      "  });",
      "  const compiled = ef.compileMaterialShaders({ material: vpMat, hasShadowMap: true, customShadowNode: customShadow });",
      "  dev.pushErrorScope('validation');",
      "  const vMod = dev.createShaderModule({ code: compiled.vertexWgsl });",
      "  const fMod = dev.createShaderModule({ code: compiled.fragmentWgsl });",
      "  const [vInfo, fInfo] = await Promise.all([vMod.getCompilationInfo(), fMod.getCompilationInfo()]);",
      "  for (const m of [...vInfo.messages, ...fInfo.messages]) { if (m.type === 'error') errs.push(m.message); }",
      "  const scopeErr = await dev.popErrorScope();",
      "  if (scopeErr) errs.push(scopeErr.message);",
      "  return errs;",
      "};",
    ],
    "\n",
  );

const buildSceneHelpersScript = (): string =>
  EffArray.join(
    [
      "const buildVpScene = (geom, backRgb, pickBlue) => {",
      "  const back = ef.createMesh(geom, ef.basicMaterial({ id: pickBlue ? 'vp-back-2' : 'vp-back-1', color: backRgb, toneMapped: false }));",
      "  back.position.set(0, 0, 0);",
      "  const sampledCh = pickBlue ? ef.tslViewportTexture().blue : ef.tslViewportTexture().green;",
      "  const front = ef.createMesh(geom, ef.createNodeMaterial({",
      "    id: pickBlue ? 'vp-front-2' : 'vp-front-1',",
      "    transparent: true, depthWrite: false, toneMapped: false,",
      "    outputNode: ef.tslVec4(sampledCh, ef.tslFloat(1).sub(ef.tslViewportDepthTexture()), ef.tslFloat(1).sub(ef.tslViewportLinearDepth()), 1),",
      "  }));",
      "  front.position.set(0, 0, 1);",
      "  const scene = ef.createSceneHandle({ name: pickBlue ? 'vp-s2' : 'vp-s1' });",
      "  scene.add(back); scene.add(front);",
      "  return scene;",
      "};",
      "const runShadowCheck = (r, depthMode, onStartShadow) => ef.Effect.gen(function* () {",
      "  const recvMat = ef.standardMaterial({ id: 'sh-recv', color: { red: 1, green: 1, blue: 1 }, roughness: 0.9, metalness: 0 });",
      "  const recv = ef.createMesh(ef.planeGeometry({ width: 4, height: 4 }), recvMat); recv.receiveShadow = true; recv.castShadow = false;",
      "  const occMat = ef.createMeshStandardNodeMaterial({ id: 'sh-occ-skin', color: { red: 1, green: 1, blue: 1 } });",
      "  occMat.setupPosition = () => ef.tslFn(() => { ef.tslPositionLocal().assign(ef.tslPositionLocal()); ef.tslNormalLocal().assign(ef.tslNormalLocal()); return ef.tslFloat(0); })();",
      "  const vPost = ef.tslVarying(ef.tslPositionWorld().add(ef.tslNormalWorld()), 'vShPost');",
      "  occMat.positionNode = ef.tslPositionLocal().add(ef.tslVec3(0, 0, 0).mul(ef.tslCameraWorldMatrix().element(3).x));",
      "  const camCheck = vPost.x.mul(0).add(ef.tslCameraProjectionMatrix().element(0).x).add(ef.tslCameraWorldMatrix().element(0).x).add(ef.tslCameraViewMatrix().element(0).x).add(ef.tslCameraPosition().x).add(ef.tslCameraNear()).add(ef.tslCameraFar()).add(ef.tslScreenSize().x);",
      "  occMat.maskNode = camCheck.greaterThan(ef.tslFloat(-10000));",
      "  const occ = ef.createMesh(ef.boxGeometry({ width: 1.2, height: 5, depth: 0.5 }), occMat); occ.position.set(2.7, 0, 3.7); occ.castShadow = true;",
      "  const scene = ef.createSceneHandle({ name: 'sh-cam-scene' }); scene.add(recv); scene.add(occ);",
      "  const sun = ef.createDirectionalShadowCaster({ id: 'sun-c', position: { x: 4, y: 0, zz: 4 }, target: { x: 0, y: 0, zz: 0 }, intensity: 3.5, mapSize: { width: 128, height: 128 }, frustum: { left: -5, right: 5, top: 5, bottom: -5, near: 0.1, far: 15 }, bias: 0.002 });",
      "  yield* r.setShadowMapEnabled(true, 'pcf-soft');",
      "  if (onStartShadow) onStartShadow(true);",
      "  yield* r.renderScene({ scene, camera: orthoCam(2, depthMode), materials: {}, lights: [sun, ef.ambientLight({ intensity: 0.1 })], shadowCasters: [sun], clearColor: { red: 0, green: 0, blue: 0 } });",
      "  if (onStartShadow) onStartShadow(false);",
      "  const buf = yield* r.readPixels({ x: 0, y: 0, width: 64, height: 64 });",
      "  yield* r.setShadowMapEnabled(false); sun.dispose();",
      "  const at = (x, y) => { const o = (y * 64 + x) * 4; return [buf[o] ?? 0, buf[o + 1] ?? 0, buf[o + 2] ?? 0]; };",
      "  return { shadowLit: at(48, 32), shadowDark: at(16, 32) };",
      "});",
    ],
    "\n",
  );

const buildBackendRunnerScript = (): string =>
  EffArray.join(
    [
      "const runBackendSuite = (layer, depthMode, collectErrors, onStartShadow) => {",
      "  const rt = ef.ManagedRuntime.make(layer);",
      "  const prog = ef.Effect.gen(function* () {",
      "    const r = yield* ef.GpuRenderer;",
      "    const geom = ef.createBufferGeometryHandle(ef.planeGeometry({ width: 4, height: 4 }));",
      "    const cam = perspCam(depthMode);",
      "    const scene1 = buildVpScene(geom, { red: 0, green: 1, blue: 0 }, false);",
      "    const scene2 = buildVpScene(geom, { red: 0, green: 0, blue: 1 }, true);",
      "    const rt24 = ef.createRenderTarget({ id: 'rt24', width: 32, height: 32, format: 'rgba16float', depthTexture: ef.createDepthTexture({ id: 'rt24-d', width: 32, height: 32, format: 'depth24plus' }) });",
      "    yield* r.setRenderTarget(rt24);",
      "    yield* r.renderScene({ scene: scene1, camera: cam, materials: {}, clearColor: { red: 0, green: 0, blue: 0 } });",
      "    const rt24F1 = rgbFloat16(yield* r.readRenderTargetPixels(rt24, { x: 16, y: 16, width: 1, height: 1 }));",
      "    yield* r.renderScene({ scene: scene2, camera: cam, materials: {}, clearColor: { red: 0, green: 0, blue: 0 } });",
      "    const rt24F2 = rgbFloat16(yield* r.readRenderTargetPixels(rt24, { x: 16, y: 16, width: 1, height: 1 }));",
      "    const postMat = ef.createNodeMaterial({ id: 'vp-post-quad', toneMapped: false, outputNode: ef.tslVec4(ef.tslViewportTexture().red, ef.tslViewportDepthTexture(), 0, 1) });",
      "    yield* r.renderFullscreenQuad(rt24, postMat);",
      "    const postRaw = rgbFloat16(yield* r.readRenderTargetPixels(rt24, { x: 16, y: 16, width: 1, height: 1 }));",
      "    const rt32 = ef.createRenderTarget({ id: 'rt32', width: 32, height: 32, format: 'rgba16float', depthTexture: ef.createDepthTexture({ id: 'rt32-d', width: 32, height: 32, format: 'depth32float' }) });",
      "    yield* r.setRenderTarget(rt32);",
      "    yield* r.renderScene({ scene: scene1, camera: cam, materials: {}, clearColor: { red: 0, green: 0, blue: 0 } });",
      "    const rt32F1 = rgbFloat16(yield* r.readRenderTargetPixels(rt32, { x: 16, y: 16, width: 1, height: 1 }));",
      "    yield* r.setRenderTarget(null);",
      "    yield* r.renderScene({ scene: scene1, camera: cam, materials: {}, clearColor: { red: 0, green: 0, blue: 0 } });",
      "    const canvasF1 = rgbBytes(yield* r.readPixels({ x: 32, y: 32, width: 1, height: 1 }));",
      "    yield* r.renderScene({ scene: scene2, camera: cam, materials: {}, clearColor: { red: 0, green: 0, blue: 0 } });",
      "    const canvasF2 = rgbBytes(yield* r.readPixels({ x: 32, y: 32, width: 1, height: 1 }));",
      "    const sh = yield* runShadowCheck(r, depthMode, onStartShadow);",
      "    rt24.dispose(); rt32.dispose();",
      "    return { rtDepth24Frame1: rt24F1, rtDepth24Frame2: rt24F2, rtDepth32Frame1: rt32F1, canvasFrame1: canvasF1, canvasFrame2: canvasF2, postQuadOk: postRaw[0] > 0.5 && postRaw[1] > 0.02 && postRaw[1] < 0.98, ...sh, gpuErrors: collectErrors() };",
      "  });",
      "  return rt.runPromise(prog).finally(() => rt.dispose());",
      "};",
    ],
    "\n",
  );

const buildGlDriverScript = (): string =>
  EffArray.join(
    [
      "const runGlDriver = async (shadowUniforms) => {",
      "  const glCanvas = document.createElement('canvas'); glCanvas.width = 64; glCanvas.height = 64; document.body.appendChild(glCanvas);",
      "  const glCtx = glCanvas.getContext('webgl2');",
      "  const glErrs = []; let trackingShadow = false;",
      "  const locNames = new WeakMap();",
      "  const origGetLoc = glCtx.getUniformLocation.bind(glCtx);",
      "  glCtx.getUniformLocation = (p, name) => { const loc = origGetLoc(p, name); if (loc) locNames.set(loc, name); return loc; };",
      "  const recordLoc = (loc) => { if (trackingShadow && loc) { const n = locNames.get(loc); if (n) shadowUniforms.add(n); } };",
      "  const origM4 = glCtx.uniformMatrix4fv.bind(glCtx); glCtx.uniformMatrix4fv = (l, t, v) => { recordLoc(l); origM4(l, t, v); };",
      "  const origU3 = glCtx.uniform3f.bind(glCtx); glCtx.uniform3f = (l, a, b, c) => { recordLoc(l); origU3(l, a, b, c); };",
      "  const origU2 = glCtx.uniform2f.bind(glCtx); glCtx.uniform2f = (l, a, b) => { recordLoc(l); origU2(l, a, b); };",
      "  const origU1 = glCtx.uniform1f.bind(glCtx); glCtx.uniform1f = (l, a) => { recordLoc(l); origU1(l, a); };",
      "  const origDraw = glCtx.drawElements.bind(glCtx);",
      "  glCtx.drawElements = (...args) => { origDraw(...args); const e = glCtx.getError(); if (e !== glCtx.NO_ERROR) glErrs.push('glDraw:' + String(e)); };",
      "  const origBlit = glCtx.blitFramebuffer.bind(glCtx);",
      "  glCtx.blitFramebuffer = (...args) => { origBlit(...args); const e = glCtx.getError(); if (e !== glCtx.NO_ERROR) glErrs.push('glBlit:' + String(e)); };",
      "  return runBackendSuite(ef.webGl2BackendLive({ canvas: glCanvas, gl: glCtx, width: 64, height: 64, pixelRatio: 1, toneMapping: 'none' }), 'webgl-neg-one-to-one', () => {",
      "    const tail = glCtx.getError(); if (tail !== glCtx.NO_ERROR) glErrs.push('glTail:' + String(tail)); return [...glErrs];",
      "  }, (flag) => { trackingShadow = flag; });",
      "};",
    ],
    "\n",
  );

const buildGpuDriverScript = (): string =>
  EffArray.join(
    [
      "let driverError = null; let dawnUniformityErrors = ['no-webgpu'];",
      "const shadowUniforms = new Set(); let webgl2 = null; let webgpu = null;",
      "try {",
      "  webgl2 = await runGlDriver(shadowUniforms);",
      "  if (navigator.gpu) {",
      "    const adapter = await navigator.gpu.requestAdapter();",
      "    if (adapter) {",
      "      const dev = await adapter.requestDevice();",
      "      dawnUniformityErrors = await checkDawnUniformity(dev);",
      "      const gpuErrs = [];",
      "      dev.addEventListener('uncapturederror', (e) => { gpuErrs.push(e.error.message); });",
      "      const gpuCanvas = document.createElement('canvas'); gpuCanvas.width = 64; gpuCanvas.height = 64; document.body.appendChild(gpuCanvas);",
      "      const gpuFormat = navigator.gpu.getPreferredCanvasFormat();",
      "      dev.pushErrorScope('validation');",
      "      webgpu = await runBackendSuite(ef.webGpuBackendLive({ canvas: gpuCanvas, gpuDevice: dev, gpuFormat, width: 64, height: 64, pixelRatio: 1, toneMapping: 'none' }), 'webgpu-zero-to-one', () => [...gpuErrs]);",
      "      const valErr = await dev.popErrorScope();",
      "      if (valErr) webgpu = { ...webgpu, gpuErrors: [...webgpu.gpuErrors, 'validation:' + valErr.message] };",
      "      await dev.queue.onSubmittedWorkDone(); dev.destroy();",
      "    }",
      "  }",
      "} catch (err) {",
      "  driverError = err instanceof Error ? err.stack ?? err.message : String(err);",
      "}",
      'document.body.dataset["dawnReport"] = JSON.stringify({ driverError, dawnUniformityErrors, glShadowCameraUniforms: [...shadowUniforms], webgl2, webgpu });',
      'document.body.dataset["dawnDone"] = "1";',
    ],
    "\n",
  );

const attachPageErrorListeners = (page: Page, onError: (msg: string) => void): void => {
  page.on("pageerror", (err) => {
    onError(`pageerror:${err.message}`);
  });
  page.on("console", (msg) => {
    const text = msg.text();
    if (
      msg.type() === "error" ||
      (msg.type() === "warning" && !EffString.includes("GPU stall due to ReadPixels")(text))
    ) {
      onError(`console-${msg.type()}:${text}`);
    }
  });
};

const runBoundaryPageScript = Effect.fn(function* runBoundaryPageScript(
  page: Page,
  bundleJs: string,
): Effect.fn.Return<DawnBoundaryReport, DawnBoundaryError> {
  yield* tryAsync(() =>
    page.route("http://127.0.0.1/", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><html><body></body></html>",
      }),
    ),
  );
  yield* tryAsync(() =>
    page.route("http://127.0.0.1/dawn-bundle.js", (route) =>
      route.fulfill({ contentType: "application/javascript", body: bundleJs }),
    ),
  );
  yield* tryAsync(() => page.goto("http://127.0.0.1/"));
  const script = EffArray.join(
    [
      buildUniformityAndHelpersScript(),
      buildSceneHelpersScript(),
      buildBackendRunnerScript(),
      buildGlDriverScript(),
      buildGpuDriverScript(),
    ],
    "\n",
  );
  yield* tryAsync(() => page.addScriptTag({ type: "module", content: script }));
  yield* tryAsync(() => page.waitForFunction(() => document.body.dataset["dawnDone"] === "1"));
  const raw = yield* tryAsync(() =>
    page.evaluate(() => document.body.dataset["dawnReport"] ?? "{}"),
  );
  return yield* decodeDawnReport(raw).pipe(
    Effect.mapError((cause) => DawnBoundaryError.make({ message: String(cause) })),
  );
});

const runDawnBoundaryCheck = (): Effect.Effect<
  Readonly<{ report: DawnBoundaryReport; pageErrors: readonly string[] }>,
  DawnBoundaryError,
  Path.Path
> =>
  Effect.scoped(
    Effect.gen(function* body() {
      const path = yield* Path.Path;
      const pkgRoot = path.resolve(import.meta.dirname, "../../..");
      const bundleJs = yield* bundleBoundaryLib(
        pkgRoot,
        path.join(pkgRoot, "src/__dawn_boundary_entry__.ts"),
      );
      const browser: Browser = yield* Effect.acquireRelease(
        tryAsync(() => chromium.launch({ executablePath: CHROME_PATH, args: [...CHROME_ARGS] })),
        (inst) => Effect.promise(() => inst.close()),
      );
      const page = yield* Effect.acquireRelease(
        tryAsync(() => browser.newPage()),
        (inst) => Effect.promise(() => inst.close()),
      );
      const pageErrors: string[] = [];
      attachPageErrorListeners(page, (msg) => {
        pageErrors.push(msg);
      });
      const report = yield* runBoundaryPageScript(page, bundleJs);
      return { report, pageErrors };
    }),
  );

const assertFloatVpSample = (px: readonly [number, number, number]): void => {
  expect(px[X_OFFSET]).toBeGreaterThan(CFG.colorMinFloat);
  expect(px[Y_OFFSET]).toBeGreaterThan(CFG.depthMinFloat);
  expect(px[Y_OFFSET]).toBeLessThan(CFG.depthMaxFloat);
  expect(px[Z_OFFSET]).toBeGreaterThan(CFG.depthMinFloat);
  expect(px[Z_OFFSET]).toBeLessThan(CFG.depthMaxFloat);
};

const assertByteVpSample = (px: readonly [number, number, number]): void => {
  expect(px[X_OFFSET]).toBeGreaterThan(CFG.colorMinByte);
  expect(px[Y_OFFSET]).toBeGreaterThan(CFG.depthMinByte);
  expect(px[Y_OFFSET]).toBeLessThan(CFG.depthMaxByte);
  expect(px[Z_OFFSET]).toBeGreaterThan(CFG.depthMinByte);
  expect(px[Z_OFFSET]).toBeLessThan(CFG.depthMaxByte);
};

const assertBackendViewportAndShadow = (res: ViewportBackendResult): void => {
  expect(res.gpuErrors).toStrictEqual([]);

  assertFloatVpSample(res.rtDepth24Frame1);
  assertFloatVpSample(res.rtDepth24Frame2);
  assertFloatVpSample(res.rtDepth32Frame1);
  assertByteVpSample(res.canvasFrame1);
  assertByteVpSample(res.canvasFrame2);

  expect(res.postQuadOk).toBe(true);
  expect(res.shadowLit[X_OFFSET] - res.shadowDark[X_OFFSET]).toBeGreaterThan(CFG.shadowContrastMin);
};

/** @hime5 effect-three.test.dawn-boundary.expected-shadow-uniforms */
const REQUIRED_GL_SHADOW_UNIFORMS: readonly string[] = [
  "uViewMatrix",
  "uProjMatrix",
  "uCameraWorldMatrix",
  "uCameraPos",
  "uNearPlane",
  "uFarPlane",
  "uResolution",
];

const assertReportBackends = (report: DawnBoundaryReport): void => {
  expect(report.webgl2).not.toBeNull();
  expect(report.webgpu).not.toBeNull();

  if (Predicate.isNotNull(report.webgl2)) {
    assertBackendViewportAndShadow(report.webgl2);
  }

  if (Predicate.isNotNull(report.webgpu)) {
    assertBackendViewportAndShadow(report.webgpu);
  }
};

const assertDawnBoundaryReport = (
  report: DawnBoundaryReport,
  pageErrors: readonly string[],
): void => {
  const probeRt = createRenderTarget({ width: 1, height: 1 });
  probeRt.dispose();

  expect(probeRt.disposed).toBe(true);
  expect(report.driverError).toBeNull();
  expect(pageErrors).toStrictEqual([]);
  expect(report.dawnUniformityErrors).toStrictEqual([]);

  for (const name of REQUIRED_GL_SHADOW_UNIFORMS) {
    expect(report.glShadowCameraUniforms).toContain(name);
  }

  assertReportBackends(report);
};

describe("Dawn uniformity, in-pass viewport copy snapshots, and WebGL2 shadow camera boundary tests", () => {
  it(
    "passes real Chromium Dawn WebGPU and WebGL2 with zero validation/feedback errors across Frame 1, Frame 2+, depth24plus/depth32float RTs, default canvas, post-pass quad, and shadow camera uniforms",
    () =>
      PATH_RUNTIME.runPromise(
        runDawnBoundaryCheck().pipe(
          Effect.tap(({ report, pageErrors }) =>
            Effect.sync(() => {
              assertDawnBoundaryReport(report, pageErrors);
            }),
          ),
        ),
      ),
    CFG.timeoutMs,
  );
});
