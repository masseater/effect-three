import { basicMaterial, createNodeMaterial } from "@effect-three/shading/materials";
import { cameraLookAt, perspectiveCamera } from "@effect-three/spatial/cameras";
import { createBufferGeometryHandle, planeGeometry } from "@effect-three/spatial/geometry";
import { createMesh, createSceneHandle } from "@effect-three/spatial/scene";
import {
  tslFloat,
  tslVec4,
  tslViewportDepthTexture,
  tslViewportLinearDepth,
  tslViewportTexture,
} from "@effect-three/tsl/tsl";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Effect, ManagedRuntime, Option } from "effect";

import { GpuRenderer, headlessBackendLive } from "./index.ts";

/** @hime5 effect-three.test.headless-vp.authority */
const AUTHORITY =
  "Headless renderScene snapshots opaque color and depth mid-pass before viewport-reading draws on Frame 1 and updates snapshots on Frame 2.";

/** @hime5 effect-three.test.headless-vp.nums */
const PROBE = {
  zero: 0,
  one: 1,
  two: 2,
  four: 4,
  eight: 8,
  sixteen: 16,
  near: 0.5,
  far: 10,
  fov: 50,
  camZ: 4,
  backZ: 0,
  frontZ: 1,
  colorMin: 120,
  depthMin: 5,
  depthMax: 250,
} as const;

const makeVpCamera = (): ReturnType<typeof cameraLookAt> =>
  cameraLookAt(
    perspectiveCamera({
      fovDegrees: PROBE.fov,
      aspect: PROBE.one,
      near: PROBE.near,
      far: PROBE.far,
      position: { x: PROBE.zero, y: PROBE.zero, zz: PROBE.camZ },
      depthMode: "webgpu-zero-to-one",
    }),
    { x: PROBE.zero, y: PROBE.zero, zz: PROBE.zero },
  );

const makePlaneGeom = (): ReturnType<typeof createBufferGeometryHandle> =>
  createBufferGeometryHandle(planeGeometry({ width: PROBE.four, height: PROBE.four }));

const makeFrame1FrontMat = (): ReturnType<typeof createNodeMaterial> => {
  const invRaw = tslFloat(PROBE.one).sub(tslViewportDepthTexture());
  const invLin = tslFloat(PROBE.one).sub(tslViewportLinearDepth());
  const outputNode = tslVec4(tslViewportTexture().green, invRaw, invLin, PROBE.one);
  return createNodeMaterial({
    id: "hl-front-vp",
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    outputNode,
  });
};

const makeFrame1Scene = (): ReturnType<typeof createSceneHandle> => {
  const geom = makePlaneGeom();
  const backMat = basicMaterial({
    id: "hl-back-opaque",
    color: { red: PROBE.zero, green: PROBE.one, blue: PROBE.zero },
    toneMapped: false,
  });
  const backMesh = createMesh(geom, backMat);
  backMesh.position.set(PROBE.zero, PROBE.zero, PROBE.backZ);
  const frontMesh = createMesh(geom, makeFrame1FrontMat());
  frontMesh.position.set(PROBE.zero, PROBE.zero, PROBE.frontZ);
  const scene = createSceneHandle({ name: "hl-vp-scene-1" });
  scene.add(backMesh);
  scene.add(frontMesh);
  return scene;
};

const makeFrame2FrontMat = (): ReturnType<typeof createNodeMaterial> => {
  const outputNode = tslVec4(tslViewportTexture().blue, PROBE.zero, PROBE.zero, PROBE.one);
  return createNodeMaterial({
    id: "hl-front-vp-2",
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    outputNode,
  });
};

const makeFrame2Scene = (): ReturnType<typeof createSceneHandle> => {
  const geom = makePlaneGeom();
  const backMat = basicMaterial({
    id: "hl-back-blue",
    color: { red: PROBE.zero, green: PROBE.zero, blue: PROBE.one },
    toneMapped: false,
  });
  const backMesh = createMesh(geom, backMat);
  backMesh.position.set(PROBE.zero, PROBE.zero, PROBE.backZ);
  const frontMesh = createMesh(geom, makeFrame2FrontMat());
  frontMesh.position.set(PROBE.zero, PROBE.zero, PROBE.frontZ);
  const scene = createSceneHandle({ name: "hl-vp-scene-2" });
  scene.add(backMesh);
  scene.add(frontMesh);
  return scene;
};

const isFrame1PixelValid = (px: Uint8Array): boolean => {
  const chR = px[PROBE.zero] ?? PROBE.zero;
  const chG = px[PROBE.one] ?? PROBE.zero;
  const chB = px[PROBE.two] ?? PROBE.zero;
  return (
    chR > PROBE.colorMin &&
    chG > PROBE.depthMin &&
    chG < PROBE.depthMax &&
    chB > PROBE.depthMin &&
    chB < PROBE.depthMax
  );
};

const runHeadlessViewportCheck = Effect.fn(function* runHeadlessViewportCheck(): Effect.fn.Return<
  boolean,
  never,
  GpuRenderer
> {
  const ren = yield* GpuRenderer;
  const cam = makeVpCamera();
  const clearColor = { red: PROBE.zero, green: PROBE.zero, blue: PROBE.zero };
  const region = { x: PROBE.eight, y: PROBE.eight, width: PROBE.one, height: PROBE.one };
  yield* ren.renderScene({ scene: makeFrame1Scene(), camera: cam, materials: {}, clearColor });
  const px1 = yield* ren.readPixels(region);
  yield* ren.renderScene({ scene: makeFrame2Scene(), camera: cam, materials: {}, clearColor });
  const px2 = yield* ren.readPixels(region);
  return isFrame1PixelValid(px1) && (px2[PROBE.zero] ?? PROBE.zero) > PROBE.colorMin;
});

const checkObs = (
  observations: readonly Observation[],
  key: string,
  expectedVal: boolean,
): Verdict => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      if (item.value === expectedVal) {
        return pass;
      }
      return Option.getOrElse(
        Option.fromUndefinedOr(differs(key, key, item.value, expectedVal)),
        () => pass,
      );
    }
  }
  return Option.getOrElse(
    Option.fromUndefinedOr(differs(key, key, false, expectedVal)),
    () => pass,
  );
};

oracleProperty({
  id: "effect-three.renderer.headless-in-pass-viewport-snapshot",
  owns: [
    "src/renderer/headless/headless-surface-pool.ts#createHeadlessDrawTslSession",
    "src/renderer/headless-backend.ts#headlessBackendLive",
  ],
  law: {
    statement: AUTHORITY,
    authority: AUTHORITY,
    limits: "Headless Frame 1 and Frame 2 in-pass viewport color and depth sampling.",
  },
  histories: {
    enumerated: [{ caseId: "headless-in-pass-viewport" }],
  },
  model: () => ({ ok: true }),
  driver: (_plan, observe) => {
    const runtime = ManagedRuntime.make(
      headlessBackendLive({ width: PROBE.sixteen, height: PROBE.sixteen }),
    );
    const runEffect = Effect.promise(() =>
      runtime.runPromise(
        runHeadlessViewportCheck().pipe(
          Effect.tap((ok) =>
            Effect.sync(() => {
              observe("headlessViewport", ok);
            }),
          ),
          Effect.asVoid,
        ),
      ),
    );
    const cleanup = Effect.promise(() => runtime.dispose());
    return Effect.runPromise(runEffect.pipe(Effect.ensuring(cleanup)));
  },
  check: (_plan, observations, expected) => checkObs(observations, "headlessViewport", expected.ok),
});
