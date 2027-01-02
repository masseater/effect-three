import { ambientLight, directionalLight } from "@effect-three/shading/lights";
import { depthMaterial, physicalMaterial, standardMaterial } from "@effect-three/shading/materials";
import { cameraLookAt, perspectiveCamera } from "@effect-three/spatial/cameras";
import { boxGeometry, sphereGeometry } from "@effect-three/spatial/geometry";
import { batchedMeshNode, meshNode, sceneNode } from "@effect-three/spatial/scene";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Effect, Exit, ManagedRuntime, Option } from "effect";

import type { ToneMappingKind } from "#/types.ts";

import { GpuRenderer, headlessBackendLive, webGl2BackendLive } from "./index.ts";

/** @hime5 effect-three.test.headless.nums */
const PROBE = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  six: 6,
  sixteen: 16,
  minDiff: 20,
  sceneSize: 32,
  fov: 50,
  depthMin: 4,
  depthMax: 20,
  sphereRadius: 0.75,
  near: 0.1,
  far: 10,
  lightInt: 2.5,
  ambInt: 0.15,
  rough: 0.35,
  metal: 0.1,
  redHi: 0.9,
  blueMid: 0.25,
  half: 0.5,
  clearBg: 0.02,
  clearBlue: 0.05,
  coatRough: 0.25,
  offCenter: 100,
} as const;

/** @hime5 effect-three.test.headless.authority */
const AUTHORITY =
  "Headless software rasterizer renders lit depth-occluded 3D geometry, physical clearcoat highlights, linear camera depth, and world-transformed batched mesh frustum culling.";

/** @hime5 effect-three.test.headless.modes */
const MODES: readonly ToneMappingKind[] = ["aces-filmic", "agx"];

const buildHeadlessMaterials = (): Readonly<
  Record<string, ReturnType<typeof standardMaterial>>
> => ({
  "red-sphere": standardMaterial({
    id: "red-sphere",
    color: { red: PROBE.redHi, green: PROBE.ambInt, blue: PROBE.metal },
    roughness: PROBE.rough,
    metalness: PROBE.metal,
  }),
  "blue-box": standardMaterial({
    id: "blue-box",
    color: { red: PROBE.metal, green: PROBE.blueMid, blue: PROBE.redHi },
    roughness: PROBE.half,
  }),
});

const buildHeadlessScene = (): Readonly<{
  scene: ReturnType<typeof sceneNode>;
  camera: ReturnType<typeof perspectiveCamera>;
  materials: Readonly<Record<string, ReturnType<typeof standardMaterial>>>;
  lights: readonly ReturnType<typeof directionalLight>[];
}> => ({
  scene: sceneNode({
    id: "root",
    children: [
      meshNode({
        id: "front-sphere",
        geometry: sphereGeometry({ radius: PROBE.sphereRadius }),
        materialId: "red-sphere",
        position: { x: PROBE.zero, y: PROBE.zero, zz: PROBE.zero },
      }),
      meshNode({
        id: "back-box",
        geometry: boxGeometry({ width: PROBE.two, height: PROBE.two, depth: PROBE.half }),
        materialId: "blue-box",
        position: { x: PROBE.zero, y: PROBE.zero, zz: -PROBE.two },
      }),
    ],
  }),
  camera: cameraLookAt(
    perspectiveCamera({
      fovDegrees: PROBE.fov,
      aspect: PROBE.one,
      near: PROBE.near,
      far: PROBE.far,
      position: { x: PROBE.zero, y: PROBE.zero, zz: PROBE.three },
    }),
    { x: PROBE.zero, y: PROBE.zero, zz: PROBE.zero },
  ),
  materials: buildHeadlessMaterials(),
  lights: [
    directionalLight({
      position: { x: PROBE.two, y: PROBE.three, zz: PROBE.four },
      intensity: PROBE.lightInt,
    }),
    ambientLight({ intensity: PROBE.ambInt }),
  ],
});

const buildBatchedNode = (culled: boolean, offsetX: number): ReturnType<typeof batchedMeshNode> =>
  batchedMeshNode({
    id: "batch",
    geometry: boxGeometry({ width: PROBE.two, height: PROBE.two, depth: PROBE.two }),
    materialId: "red-sphere",
    maxDraws: PROBE.four,
    position: { x: offsetX, y: PROBE.zero, zz: PROBE.zero },
    frustumCulled: culled,
    ranges: [
      {
        id: "r0",
        start: PROBE.zero,
        count: PROBE.six,
        instanceCount: PROBE.one,
        visible: true,
        boundingSphere: {
          center: { x: PROBE.zero, y: PROBE.zero, zz: PROBE.zero },
          radius: PROBE.one,
        },
      },
    ],
  });

const readCenterPixel = (ren: GpuRenderer["Service"]): Effect.Effect<Uint8Array> =>
  ren.readPixels({ x: PROBE.sixteen, y: PROBE.sixteen, width: PROBE.one, height: PROBE.one });

const checkClearcoat = Effect.fn(function* checkClearcoat(
  ren: GpuRenderer["Service"],
  base: ReturnType<typeof buildHeadlessScene>,
): Effect.fn.Return<boolean> {
  const noCoat = physicalMaterial({
    id: "red-sphere",
    color: { red: PROBE.metal, green: PROBE.metal, blue: PROBE.metal },
    roughness: PROBE.one,
    clearcoat: PROBE.zero,
  });
  const withCoat = physicalMaterial({
    id: "red-sphere",
    color: { red: PROBE.metal, green: PROBE.metal, blue: PROBE.metal },
    roughness: PROBE.one,
    clearcoat: PROBE.one,
    clearcoatRoughness: PROBE.coatRough,
  });
  const lights = [
    directionalLight({
      position: { x: PROBE.zero, y: PROBE.zero, zz: PROBE.four },
      intensity: PROBE.lightInt,
    }),
  ];
  yield* ren.renderScene({
    ...base,
    materials: { "red-sphere": noCoat, "blue-box": noCoat },
    lights,
  });
  const pxNoCoat = yield* readCenterPixel(ren);
  yield* ren.renderScene({
    ...base,
    materials: { "red-sphere": withCoat, "blue-box": withCoat },
    lights,
  });
  const pxCoat = yield* readCenterPixel(ren);
  return (pxCoat[PROBE.zero] ?? PROBE.zero) > (pxNoCoat[PROBE.zero] ?? PROBE.zero);
});

const checkBatchedCulling = Effect.fn(function* checkBatchedCulling(
  ren: GpuRenderer["Service"],
  base: ReturnType<typeof buildHeadlessScene>,
): Effect.fn.Return<boolean> {
  const bIn = yield* ren.renderScene({
    ...base,
    scene: sceneNode({ id: "b1", children: [buildBatchedNode(true, PROBE.zero)] }),
  });
  const bOut = yield* ren.renderScene({
    ...base,
    scene: sceneNode({ id: "b2", children: [buildBatchedNode(true, PROBE.offCenter)] }),
  });
  const bUncull = yield* ren.renderScene({
    ...base,
    scene: sceneNode({ id: "b3", children: [buildBatchedNode(false, PROBE.offCenter)] }),
  });
  return (
    bIn.drawCalls === PROBE.one && bOut.drawCalls === PROBE.zero && bUncull.drawCalls === PROBE.one
  );
});

/** @hime5 effect-three.test.headless.report */
interface HeadlessCheckReport {
  readonly occlusionOk: boolean;
  readonly depthOk: boolean;
  readonly coatOk: boolean;
  readonly batchOk: boolean;
  readonly glErrOk: boolean;
}

const runHeadlessProgram = Effect.fn(function* runHeadlessProgram(
  base: ReturnType<typeof buildHeadlessScene>,
): Effect.fn.Return<Omit<HeadlessCheckReport, "glErrOk">, never, GpuRenderer> {
  const ren = yield* GpuRenderer;
  const stats = yield* ren.renderScene({
    ...base,
    clearColor: { red: PROBE.clearBg, green: PROBE.clearBg, blue: PROBE.clearBlue },
  });
  const center = yield* readCenterPixel(ren);
  const corner = yield* ren.readPixels({
    x: PROBE.zero,
    y: PROBE.zero,
    width: PROBE.one,
    height: PROBE.one,
  });
  yield* ren.renderScene({
    ...base,
    materials: {
      "red-sphere": depthMaterial({ id: "red-sphere" }),
      "blue-box": depthMaterial({ id: "blue-box" }),
    },
  });
  const depthPx = yield* readCenterPixel(ren);
  const coatOk = yield* checkClearcoat(ren, base);
  const batchOk = yield* checkBatchedCulling(ren, base);
  return {
    occlusionOk:
      stats.frame === PROBE.one &&
      stats.drawCalls === PROBE.two &&
      stats.triangles > PROBE.zero &&
      (center[PROBE.zero] ?? PROBE.zero) - (center[PROBE.two] ?? PROBE.zero) > PROBE.minDiff &&
      (center[PROBE.zero] ?? PROBE.zero) > (corner[PROBE.zero] ?? PROBE.zero) + PROBE.minDiff,
    depthOk:
      (depthPx[PROBE.zero] ?? PROBE.zero) > PROBE.depthMin &&
      (depthPx[PROBE.zero] ?? PROBE.zero) < PROBE.depthMax,
    coatOk,
    batchOk,
  };
});

const verifyBrokenGlCanvas = Effect.fn(function* verifyBrokenGlCanvas(): Effect.fn.Return<boolean> {
  const glRt = ManagedRuntime.make(
    webGl2BackendLive({
      width: PROBE.sixteen,
      height: PROBE.sixteen,
      canvas: {
        width: PROBE.zero,
        height: PROBE.zero,
        getContext: (): null => Option.getOrNull(Option.none()),
      },
    }),
  );
  const glExit = yield* Effect.promise(() => glRt.runPromiseExit(GpuRenderer));
  yield* Effect.promise(() => glRt.dispose());
  return Exit.isFailure(glExit);
});

const verifyHeadless = Effect.fn(function* verifyHeadless(
  mode: ToneMappingKind,
): Effect.fn.Return<HeadlessCheckReport> {
  const rt = ManagedRuntime.make(
    headlessBackendLive({ width: PROBE.sceneSize, height: PROBE.sceneSize, toneMapping: mode }),
  );
  const partial = yield* Effect.promise(() =>
    rt.runPromise(runHeadlessProgram(buildHeadlessScene())),
  );
  yield* Effect.promise(() => rt.dispose());
  const glErrOk = yield* verifyBrokenGlCanvas();
  return { ...partial, glErrOk };
});

const checkHeadlessObs = (
  observations: readonly Observation[],
  expected: HeadlessCheckReport,
): Verdict => {
  let actual: unknown = false;
  for (const item of observations) {
    if (item.checkpoint === "report") {
      actual = item.value;
    }
  }
  return Option.fromUndefinedOr(differs("report", "report", actual, expected)).pipe(
    Option.getOrElse(() => pass),
  );
};

oracleProperty({
  id: "effect-three.renderer.headless-rasterizer-pbr-depth-and-batches",
  owns: ["src/renderer/headless/headless-backend.ts#createHeadlessRendererService"],
  law: {
    statement:
      "Headless backend renders lit depth-occluded PBR geometry, physical clearcoat specular highlights, linear camera depth, and world-transformed batched mesh frustum culling.",
    authority: AUTHORITY,
    limits: "32x32 headless framebuffer.",
  },
  histories: MODES,
  model: () => ({
    occlusionOk: true,
    depthOk: true,
    coatOk: true,
    batchOk: true,
    glErrOk: true,
  }),
  driver: (mode, observe) =>
    Effect.runPromise(
      verifyHeadless(mode).pipe(
        Effect.tap((report) =>
          Effect.sync(() => {
            observe("report", report);
          }),
        ),
        Effect.asVoid,
      ),
    ),
  check: (_mode, observations, expected) => checkHeadlessObs(observations, expected),
});
