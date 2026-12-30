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
const NUM = {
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
      fovDegrees: NUM.fov,
      aspect: NUM.one,
      near: NUM.near,
      far: NUM.far,
      position: { x: NUM.zero, y: NUM.zero, zz: NUM.camZ },
      depthMode: "webgpu-zero-to-one",
    }),
    { x: NUM.zero, y: NUM.zero, zz: NUM.zero },
  );

const makePlaneGeom = (): ReturnType<typeof createBufferGeometryHandle> =>
  createBufferGeometryHandle(planeGeometry({ width: NUM.four, height: NUM.four }));

const makeFrame1FrontMat = (): ReturnType<typeof createNodeMaterial> => {
  const invRaw = tslFloat(NUM.one).sub(tslViewportDepthTexture());
  const invLin = tslFloat(NUM.one).sub(tslViewportLinearDepth());
  const outputNode = tslVec4(tslViewportTexture().green, invRaw, invLin, NUM.one);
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
    color: { red: NUM.zero, green: NUM.one, blue: NUM.zero },
    toneMapped: false,
  });
  const backMesh = createMesh(geom, backMat);
  backMesh.position.set(NUM.zero, NUM.zero, NUM.backZ);
  const frontMesh = createMesh(geom, makeFrame1FrontMat());
  frontMesh.position.set(NUM.zero, NUM.zero, NUM.frontZ);
  const scene = createSceneHandle({ name: "hl-vp-scene-1" });
  scene.add(backMesh);
  scene.add(frontMesh);
  return scene;
};

const makeFrame2FrontMat = (): ReturnType<typeof createNodeMaterial> => {
  const outputNode = tslVec4(tslViewportTexture().blue, NUM.zero, NUM.zero, NUM.one);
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
    color: { red: NUM.zero, green: NUM.zero, blue: NUM.one },
    toneMapped: false,
  });
  const backMesh = createMesh(geom, backMat);
  backMesh.position.set(NUM.zero, NUM.zero, NUM.backZ);
  const frontMesh = createMesh(geom, makeFrame2FrontMat());
  frontMesh.position.set(NUM.zero, NUM.zero, NUM.frontZ);
  const scene = createSceneHandle({ name: "hl-vp-scene-2" });
  scene.add(backMesh);
  scene.add(frontMesh);
  return scene;
};

const isFrame1PixelValid = (px: Uint8Array): boolean => {
  const chR = px[NUM.zero] ?? NUM.zero;
  const chG = px[NUM.one] ?? NUM.zero;
  const chB = px[NUM.two] ?? NUM.zero;
  return (
    chR > NUM.colorMin &&
    chG > NUM.depthMin &&
    chG < NUM.depthMax &&
    chB > NUM.depthMin &&
    chB < NUM.depthMax
  );
};

const runHeadlessViewportCheck = (): Effect.Effect<boolean, never, GpuRenderer> =>
  Effect.gen(function* check() {
    const ren = yield* GpuRenderer;
    const cam = makeVpCamera();
    const clearColor = { red: NUM.zero, green: NUM.zero, blue: NUM.zero };
    const region = { x: NUM.eight, y: NUM.eight, width: NUM.one, height: NUM.one };
    yield* ren.renderScene({ scene: makeFrame1Scene(), camera: cam, materials: {}, clearColor });
    const px1 = yield* ren.readPixels(region);
    yield* ren.renderScene({ scene: makeFrame2Scene(), camera: cam, materials: {}, clearColor });
    const px2 = yield* ren.readPixels(region);
    return isFrame1PixelValid(px1) && (px2[NUM.zero] ?? NUM.zero) > NUM.colorMin;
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
    "src/renderer/headless-surface-pool.ts#createHeadlessDrawTslSession",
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
      headlessBackendLive({ width: NUM.sixteen, height: NUM.sixteen }),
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
