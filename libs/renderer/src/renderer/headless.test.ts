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
const NUM = {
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
    color: { red: NUM.redHi, green: NUM.ambInt, blue: NUM.metal },
    roughness: NUM.rough,
    metalness: NUM.metal,
  }),
  "blue-box": standardMaterial({
    id: "blue-box",
    color: { red: NUM.metal, green: NUM.blueMid, blue: NUM.redHi },
    roughness: NUM.half,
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
        geometry: sphereGeometry({ radius: NUM.sphereRadius }),
        materialId: "red-sphere",
        position: { x: NUM.zero, y: NUM.zero, zz: NUM.zero },
      }),
      meshNode({
        id: "back-box",
        geometry: boxGeometry({ width: NUM.two, height: NUM.two, depth: NUM.half }),
        materialId: "blue-box",
        position: { x: NUM.zero, y: NUM.zero, zz: -NUM.two },
      }),
    ],
  }),
  camera: cameraLookAt(
    perspectiveCamera({
      fovDegrees: NUM.fov,
      aspect: NUM.one,
      near: NUM.near,
      far: NUM.far,
      position: { x: NUM.zero, y: NUM.zero, zz: NUM.three },
    }),
    { x: NUM.zero, y: NUM.zero, zz: NUM.zero },
  ),
  materials: buildHeadlessMaterials(),
  lights: [
    directionalLight({
      position: { x: NUM.two, y: NUM.three, zz: NUM.four },
      intensity: NUM.lightInt,
    }),
    ambientLight({ intensity: NUM.ambInt }),
  ],
});

const buildBatchedNode = (culled: boolean, offsetX: number): ReturnType<typeof batchedMeshNode> =>
  batchedMeshNode({
    id: "batch",
    geometry: boxGeometry({ width: NUM.two, height: NUM.two, depth: NUM.two }),
    materialId: "red-sphere",
    maxDraws: NUM.four,
    position: { x: offsetX, y: NUM.zero, zz: NUM.zero },
    frustumCulled: culled,
    ranges: [
      {
        id: "r0",
        start: NUM.zero,
        count: NUM.six,
        instanceCount: NUM.one,
        visible: true,
        boundingSphere: { center: { x: NUM.zero, y: NUM.zero, zz: NUM.zero }, radius: NUM.one },
      },
    ],
  });

const readCenterPixel = (ren: GpuRenderer["Service"]): Effect.Effect<Uint8Array> =>
  ren.readPixels({ x: NUM.sixteen, y: NUM.sixteen, width: NUM.one, height: NUM.one });

const checkClearcoat = (
  ren: GpuRenderer["Service"],
  base: ReturnType<typeof buildHeadlessScene>,
): Effect.Effect<boolean> =>
  Effect.gen(function* runCoat() {
    const noCoat = physicalMaterial({
      id: "red-sphere",
      color: { red: NUM.metal, green: NUM.metal, blue: NUM.metal },
      roughness: NUM.one,
      clearcoat: NUM.zero,
    });
    const withCoat = physicalMaterial({
      id: "red-sphere",
      color: { red: NUM.metal, green: NUM.metal, blue: NUM.metal },
      roughness: NUM.one,
      clearcoat: NUM.one,
      clearcoatRoughness: NUM.coatRough,
    });
    const lights = [
      directionalLight({
        position: { x: NUM.zero, y: NUM.zero, zz: NUM.four },
        intensity: NUM.lightInt,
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
    return (pxCoat[NUM.zero] ?? NUM.zero) > (pxNoCoat[NUM.zero] ?? NUM.zero);
  });

const checkBatchedCulling = (
  ren: GpuRenderer["Service"],
  base: ReturnType<typeof buildHeadlessScene>,
): Effect.Effect<boolean> =>
  Effect.gen(function* runBatch() {
    const bIn = yield* ren.renderScene({
      ...base,
      scene: sceneNode({ id: "b1", children: [buildBatchedNode(true, NUM.zero)] }),
    });
    const bOut = yield* ren.renderScene({
      ...base,
      scene: sceneNode({ id: "b2", children: [buildBatchedNode(true, NUM.offCenter)] }),
    });
    const bUncull = yield* ren.renderScene({
      ...base,
      scene: sceneNode({ id: "b3", children: [buildBatchedNode(false, NUM.offCenter)] }),
    });
    return (
      bIn.drawCalls === NUM.one && bOut.drawCalls === NUM.zero && bUncull.drawCalls === NUM.one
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

const runHeadlessProgram = (
  base: ReturnType<typeof buildHeadlessScene>,
): Effect.Effect<Omit<HeadlessCheckReport, "glErrOk">, never, GpuRenderer> =>
  Effect.gen(function* execHeadless() {
    const ren = yield* GpuRenderer;
    const stats = yield* ren.renderScene({
      ...base,
      clearColor: { red: NUM.clearBg, green: NUM.clearBg, blue: NUM.clearBlue },
    });
    const center = yield* readCenterPixel(ren);
    const corner = yield* ren.readPixels({
      x: NUM.zero,
      y: NUM.zero,
      width: NUM.one,
      height: NUM.one,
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
        stats.frame === NUM.one &&
        stats.drawCalls === NUM.two &&
        stats.triangles > NUM.zero &&
        (center[NUM.zero] ?? NUM.zero) - (center[NUM.two] ?? NUM.zero) > NUM.minDiff &&
        (center[NUM.zero] ?? NUM.zero) > (corner[NUM.zero] ?? NUM.zero) + NUM.minDiff,
      depthOk:
        (depthPx[NUM.zero] ?? NUM.zero) > NUM.depthMin &&
        (depthPx[NUM.zero] ?? NUM.zero) < NUM.depthMax,
      coatOk,
      batchOk,
    };
  });

const verifyBrokenGlCanvas = (): Effect.Effect<boolean> =>
  Effect.gen(function* runBrokenGl() {
    const glRt = ManagedRuntime.make(
      webGl2BackendLive({
        width: NUM.sixteen,
        height: NUM.sixteen,
        canvas: {
          width: NUM.zero,
          height: NUM.zero,
          getContext: (): null => Option.getOrNull(Option.none()),
        },
      }),
    );
    const glExit = yield* Effect.promise(() => glRt.runPromiseExit(GpuRenderer));
    yield* Effect.promise(() => glRt.dispose());
    return Exit.isFailure(glExit);
  });

const verifyHeadless = (mode: ToneMappingKind): Effect.Effect<HeadlessCheckReport> =>
  Effect.gen(function* verifyMode() {
    const rt = ManagedRuntime.make(
      headlessBackendLive({ width: NUM.sceneSize, height: NUM.sceneSize, toneMapping: mode }),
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
  owns: ["src/renderer/headless-backend.ts#createHeadlessRendererService"],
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
