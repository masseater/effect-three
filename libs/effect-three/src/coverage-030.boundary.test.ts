import { layer as nodeFsLayer } from "@effect/platform-node-shared/NodeFileSystem";
import { Effect, FileSystem, Layer, ManagedRuntime, Option, String as Str } from "effect";
import { describe, expect, it } from "vite-plus/test";

import {
  boxGeometry,
  compileWgsl,
  perspectiveCamera,
  sceneNode,
  standardMaterial,
  vec3,
} from "./index.ts";
import { basicMaterial, createMeshPhysicalNodeMaterial } from "./materials/index.ts";
import { createMat4, createVec3 } from "./math/index.ts";
import {
  createRenderPipeline,
  tslBloom,
  tslFxaa,
  tslGtao,
  tslPass,
  tslRenderOutput,
} from "./postprocessing/index.ts";
import {
  GpuRenderer,
  createCanvasTarget,
  createPrewarmController,
  createRenderTarget,
  detectGpuBackend,
  headlessBackendLive,
} from "./renderer/index.ts";
import { createBone, createMesh, createMultiDrawMesh, meshNode } from "./scene/index.ts";
import {
  lookupTslResource,
  shaderProgram,
  tslFloat,
  tslFn,
  tslUniform,
  tslVec3,
  tslVec4,
} from "./tsl/index.ts";

/** @hime5 effect-three.test.coverage-030.nothing */
const NOTHING = 0;

/** @hime5 effect-three.test.coverage-030.whole */
const WHOLE = 1;

/** @hime5 effect-three.test.coverage-030.y-offset */
const Y_OFFSET = 1;

/** @hime5 effect-three.test.coverage-030.nums */
const PROBE = {
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  ten: 10,
  sixteen: 16,
  fov: 50,
  near: 0.1,
  far: 20,
  quarter: 0.25,
  half: 0.5,
  bright: 0.9,
  hdr: 1.8,
} as const;

/** @hime5 effect-three.test.coverage-030.boundary-layer */
const BOUNDARY_LAYER = Layer.mergeAll(
  nodeFsLayer,
  headlessBackendLive({ width: PROBE.sixteen, height: PROBE.sixteen, toneMapping: "aces-filmic" }),
);

/** @hime5 effect-three.test.coverage-030.runtime */
const RUNTIME = ManagedRuntime.make(BOUNDARY_LAYER);

const runCheck = <TVal>(
  eff: Effect.Effect<TVal, Error, FileSystem.FileSystem | GpuRenderer>,
  verify: (val: TVal) => void,
): Promise<TVal> =>
  RUNTIME.runPromise(
    eff.pipe(
      Effect.tap((val) =>
        Effect.sync(() => {
          verify(val);
        }),
      ),
    ),
  );

const barrelContains = Effect.fn(function* barrelContains(
  relPath: string,
  symbol: string,
): Effect.fn.Return<boolean, Error, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  const raw = yield* fs.readFileString(new URL(relPath, import.meta.url).pathname);
  return Str.includes(symbol)(raw);
});

const rectContour = (min: number, max: number): readonly Readonly<{ x: number; y: number }>[] => [
  { x: min, y: min },
  { x: max, y: min },
  { x: max, y: max },
  { x: min, y: max },
];

const readResourceKind = (key: object): string =>
  Option.match(lookupTslResource(key), { onNone: () => "", onSome: (meta) => meta.kind });

const probeTslSurface = Effect.fn(function* probeTslSurface() {
  const barrelHasLookup = yield* barrelContains("tsl/index.ts", "lookupTslResource");
  const gain = tslUniform(PROBE.two, "float", "u_gain_030");
  const colorNode = tslFn(() =>
    tslVec3(tslFloat(PROBE.half), tslFloat(PROBE.quarter), WHOLE).mul(gain),
  )();
  const wgsl = compileWgsl(
    shaderProgram("fragment", tslVec4(colorNode, WHOLE), {
      statements: colorNode.statements ?? [],
    }),
  );
  return {
    barrelHasLookup,
    gainValue: gain.value,
    wgsl,
    astKind: readResourceKind(gain.ast),
  };
});

const probeMathAndHoledShape = Effect.fn(function* probeMathAndHoledShape() {
  const barrelHasTriangulate = yield* barrelContains("curves/index.ts", "triangulateShape");
  const curves = yield* Effect.promise(() => import("./curves/index.ts"));
  const mat = createMat4().makeTranslation(PROBE.two, PROBE.three, PROBE.four);
  const point = createVec3(WHOLE, PROBE.two, NOTHING).applyMatrix4(mat);
  const faces = curves.triangulateShape(rectContour(NOTHING, PROBE.ten), [
    rectContour(PROBE.three, PROBE.seven),
  ]);
  return {
    barrelHasTriangulate,
    point: point.toArray(),
    determinant: mat.determinant(),
    faceCount: faces.length,
  };
});

const probeSceneHandles = Effect.fn(function* probeSceneHandles() {
  const barrelHasMulti = yield* barrelContains("scene/index.ts", "createMultiDrawMesh");
  const rootBone = createBone({ name: "hip-030" });
  rootBone.position.set(PROBE.two, NOTHING, NOTHING);
  const childMesh = createMesh(
    boxGeometry({ width: 1, height: 1, depth: 1 }),
    standardMaterial({ id: "scene-mat-030" }),
    { name: "torso-030" },
  );
  childMesh.position.set(WHOLE, PROBE.three, NOTHING);
  rootBone.add(childMesh);
  rootBone.updateMatrixWorld(true);
  const multi = createMultiDrawMesh(childMesh.geometry, childMesh.material, {
    maxDraws: PROBE.four,
    ranges: [
      { start: 0, count: PROBE.six },
      { start: PROBE.six, count: PROBE.six },
    ],
  });
  const worldPos = createVec3().setFromMatrixPosition(childMesh.matrixWorld);
  return {
    barrelHasMulti,
    boneKind: rootBone.kind,
    worldPos: worldPos.toArray(),
    multiDraws: multi.maxDraws,
    multiRanges: multi.ranges.length,
  };
});

const probeLightHandles = Effect.fn(function* probeLightHandles() {
  const lights = yield* Effect.promise(() => import("./lights/index.ts"));
  const sun = lights.createDirectionalShadowCaster({
    id: "sun-030",
    intensity: PROBE.two,
    position: vec3(PROBE.two, PROBE.four, PROBE.three),
    mapSize: PROBE.sixteen,
  });
  const bulb = lights.createCustomPointLight({
    id: "bulb-030",
    intensity: PROBE.three,
    distance: PROBE.ten,
    position: vec3(NOTHING, PROBE.two, PROBE.two),
  });
  const result = {
    sunKind: sun.kind,
    sunMapWidth: sun.mapSize.width,
    bulbKind: bulb.kind,
    bulbRangeSq: bulb.rangeSquared,
  };
  bulb.dispose();
  return result;
});

const probeShadingHandles = Effect.fn(function* probeShadingHandles() {
  const textures = yield* Effect.promise(() => import("./textures/index.ts"));
  const phys = createMeshPhysicalNodeMaterial({
    id: "phys-030",
    roughness: PROBE.quarter,
    metalness: PROBE.half,
    clearcoat: 1,
  });
  const arrTex = textures.createDataArrayTexture({
    width: PROBE.four,
    height: PROBE.four,
    layers: PROBE.two,
    data: new Uint8Array(PROBE.four * PROBE.four * PROBE.two * PROBE.four),
  });
  arrTex.addLayerUpdate(WHOLE);
  const lights = yield* probeLightHandles();
  const summary = {
    physKind: phys.kind,
    physClearcoat: phys.clearcoat,
    texLayers: arrTex.layers,
    hasLayerUpdate: arrTex.layerUpdates.has(WHOLE),
    ...lights,
  };
  arrTex.dispose();
  return summary;
});

const buildBoxScene = (
  id: string,
  materialId: string,
  size: number,
): Readonly<{
  scene: ReturnType<typeof sceneNode>;
  camera: ReturnType<typeof perspectiveCamera>;
}> => {
  const cube = boxGeometry({ width: size, height: size, depth: 1 });
  const scene = sceneNode({
    id,
    children: [meshNode({ id: `${id}-mesh`, geometry: cube, materialId })],
  });
  const camera = perspectiveCamera({
    fovDegrees: PROBE.fov,
    aspect: 1,
    near: PROBE.near,
    far: PROBE.far,
    position: vec3(NOTHING, NOTHING, PROBE.four),
  });
  return { scene, camera };
};

const runPrewarmProbe = Effect.fn(function* runPrewarmProbe() {
  const prewarm = createPrewarmController();
  const drawnFlags: boolean[] = [];
  prewarm.registerPending("pipe-030", Effect.void);
  const pendingBefore = prewarm.isPending("pipe-030");
  yield* prewarm.awaitAll;
  yield* prewarm.sketchPipelines(
    () => Effect.void,
    () => Effect.succeed(WHOLE),
  );
  yield* prewarm.drawAhead((drawn) =>
    Effect.sync(() => {
      drawnFlags.push(drawn);
    }),
  );
  yield* prewarm.finishDraws(() => Effect.succeed(PROBE.two));
  return { pendingBefore, pendingAfter: prewarm.isPending("pipe-030"), drawnFlags };
});

const runCanvasTargetProbe = Effect.fn(function* runCanvasTargetProbe(
  ren: Effect.Success<typeof GpuRenderer>,
): Effect.fn.Return<Readonly<{ active: boolean; disposed: boolean }>> {
  const canvas = createCanvasTarget(
    {
      width: PROBE.sixteen,
      height: PROBE.sixteen,
      getContext: () => Option.getOrNull(Option.none()),
    },
    { width: PROBE.sixteen, height: PROBE.sixteen, pixelRatio: 1 },
  );
  yield* ren.setCanvasTarget(canvas);
  const gotCanvas = yield* ren.getCanvasTarget;
  const active = Option.isSome(gotCanvas);
  canvas.dispose();
  return { active, disposed: canvas.disposed };
});

const runQuadAndPmremProbe = Effect.fn(function* runQuadAndPmremProbe(
  ren: Effect.Success<typeof GpuRenderer>,
): Effect.fn.Return<Readonly<{ quadByteLength: number; pmremWidth: number }>> {
  const quadMat = standardMaterial({
    id: "quad-mat-030",
    color: { red: PROBE.bright, green: PROBE.half, blue: PROBE.quarter },
  });
  const setup = buildBoxScene("probe-scene-030", "quad-mat-030", PROBE.two);
  const offTarget = createRenderTarget({
    width: PROBE.eight,
    height: PROBE.eight,
    format: "rgba8unorm",
  });
  yield* ren.renderFullscreenQuad(offTarget, quadMat);
  const quadBytes = yield* ren.readRenderTargetPixels(offTarget);
  const pmrem = yield* ren.pmremFromScene(
    { scene: setup.scene, camera: setup.camera, materials: { "quad-mat-030": quadMat } },
    { size: PROBE.eight },
  );
  const result = { quadByteLength: quadBytes.length, pmremWidth: pmrem.width };
  pmrem.dispose();
  offTarget.dispose();
  return result;
});

const runHeadlessRendererProbe = Effect.fn(function* runHeadlessRendererProbe() {
  const ren = yield* GpuRenderer;
  const barrelHasPrewarm = yield* barrelContains("renderer/index.ts", "createPrewarmController");
  const quadAndPmrem = yield* runQuadAndPmremProbe(ren);
  const canvasCheck = yield* runCanvasTargetProbe(ren);
  const prewarmCheck = yield* runPrewarmProbe();
  return { barrelHasPrewarm, quadAndPmrem, canvasCheck, prewarmCheck };
});

const sumColorChannels = (bytes: Uint8Array): number => {
  let total = 0;
  for (let idx = 0; idx < bytes.length; idx += PROBE.four) {
    total +=
      (bytes[idx] ?? NOTHING) +
      (bytes[idx + Y_OFFSET] ?? NOTHING) +
      (bytes[idx + PROBE.two] ?? NOTHING);
  }
  return total;
};

const buildPostChain = (
  ren: Effect.Success<typeof GpuRenderer>,
): Readonly<{
  pass: ReturnType<typeof tslPass>;
  bloom: ReturnType<typeof tslBloom>;
  pipeline: ReturnType<typeof createRenderPipeline>;
  disposables: readonly Readonly<{ dispose: () => void }>[];
}> => {
  const material = basicMaterial({
    id: "post-mat-030",
    color: { red: PROBE.hdr, green: PROBE.bright, blue: PROBE.half },
  });
  const setup = buildBoxScene("post-scene-030", "post-mat-030", PROBE.four);
  const pass = tslPass(setup.scene, setup.camera, {
    format: "rgba16float",
    materials: { "post-mat-030": material },
  });
  const gtao = tslGtao(pass.getTextureNode("depth"), Option.getOrNull(Option.none()), pass.camera);
  const bloom = tslBloom(pass.getTextureNode("output"), {
    strength: PROBE.half,
    radius: PROBE.quarter,
    threshold: PROBE.quarter,
  });
  const output = tslRenderOutput(pass.add(bloom).mul(gtao.getTextureNode().red), {
    toneMapping: "neutral",
  });
  const fxaa = tslFxaa(output);
  return {
    pass,
    bloom,
    pipeline: createRenderPipeline(ren, fxaa, { outputColorTransform: false }),
    disposables: [pass, gtao, bloom, fxaa],
  };
};

const runPostPipelineProbe = Effect.fn(function* runPostPipelineProbe() {
  const ren = yield* GpuRenderer;
  const barrelHasPipeline = yield* barrelContains(
    "postprocessing/index.ts",
    "createRenderPipeline",
  );
  const chain = buildPostChain(ren);
  yield* chain.pipeline.render;
  const pixels = yield* ren.readPixels({
    x: 0,
    y: 0,
    width: PROBE.sixteen,
    height: PROBE.sixteen,
  });
  for (const item of chain.disposables) {
    item.dispose();
  }
  chain.pipeline.dispose();
  return {
    barrelHasPipeline,
    rgbSum: sumColorChannels(pixels),
    allDisposed:
      chain.pass.renderTarget.disposed &&
      chain.bloom.renderTarget.disposed &&
      chain.pipeline.disposed,
  };
});

describe("public 0.3.0 TSL, math, and scene surface", () => {
  it("exposes TSL builders, uniforms, functions, and resource lookup", () =>
    runCheck(probeTslSurface(), (res) => {
      expect(res.barrelHasLookup).toBe(true);
      expect(res.gainValue).toBe(PROBE.two);
      expect(res.wgsl).toContain("u_gain_030");
      expect(res.astKind).toBe("uniform");
    }));

  it("exposes mutable math handles and shape triangulation with holes", () =>
    runCheck(probeMathAndHoledShape(), (res) => {
      expect(res.barrelHasTriangulate).toBe(true);
      expect(res.point).toStrictEqual([PROBE.three, PROBE.five, PROBE.four]);
      expect(res.determinant).toBe(WHOLE);
      expect(res.faceCount).toBe(PROBE.eight);
    }));

  it("exposes scene mesh, bone hierarchy, and multi-draw mesh handles", () =>
    runCheck(probeSceneHandles(), (res) => {
      expect(res.barrelHasMulti).toBe(true);
      expect(res.boneKind).toBe("bone");
      expect(res.worldPos).toStrictEqual([PROBE.three, PROBE.three, NOTHING]);
      expect(res.multiDraws).toBe(PROBE.four);
      expect(res.multiRanges).toBe(PROBE.two);
    }));
});

describe("public 0.3.0 shading, renderer, and postprocessing surface", () => {
  it("exposes physical node material, data array texture, shadow caster, and custom point light", () =>
    runCheck(probeShadingHandles(), (res) => {
      expect(res.physKind).toBe("physical");
      expect(res.physClearcoat).toBe(WHOLE);
      expect(res.texLayers).toBe(PROBE.two);
      expect(res.hasLayerUpdate).toBe(true);
      expect(res.sunKind).toBe("directional");
      expect(res.sunMapWidth).toBe(PROBE.sixteen);
      expect(res.bulbKind).toBe("point");
      expect(res.bulbRangeSq).toBe(PROBE.ten * PROBE.ten);
    }));

  it("runs headless renderer pmremFromScene, renderFullscreenQuad, canvas target, and prewarm", () =>
    runCheck(runHeadlessRendererProbe(), (res) => {
      expect(res.barrelHasPrewarm).toBe(true);
      expect(res.quadAndPmrem.quadByteLength).toBe(PROBE.eight * PROBE.eight * PROBE.four);
      expect(res.quadAndPmrem.pmremWidth).toBeGreaterThan(NOTHING);
      expect(res.canvasCheck.active).toBe(true);
      expect(res.canvasCheck.disposed).toBe(true);
      expect(res.prewarmCheck.pendingBefore).toBe(true);
      expect(res.prewarmCheck.pendingAfter).toBe(false);
      expect(res.prewarmCheck.drawnFlags).toStrictEqual([false, true]);
    }));

  it("names the headless backend where the page has neither WebGPU nor a document", () =>
    runCheck(detectGpuBackend, (backend) => {
      expect(backend).toBe("headless");
    }));

  it("renders composed tslPass, tslBloom, tslGtao, tslRenderOutput, and tslFxaa pipeline", () =>
    runCheck(runPostPipelineProbe(), (res) => {
      expect(res.barrelHasPipeline).toBe(true);
      expect(res.rgbSum).toBeGreaterThan(NOTHING);
      expect(res.allDisposed).toBe(true);
    }));
});
