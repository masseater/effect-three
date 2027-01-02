import { CUBE_FACES, SQUARED, STEP, WHOLE } from "@effect-three/numbers";
import type { createCubeCamera } from "@effect-three/spatial/cameras";
import { Effect, Option, Predicate } from "effect";
import type { Scope } from "effect";

import type { CubeRenderTargetHandle } from "#/renderer/contract.ts";
import type { EnvironmentStore } from "#/renderer/frame-state/index.ts";
import type { SceneRenderInput } from "#/renderer/scene-input/index.ts";
import { createRenderTarget, faceDepth } from "#/renderer/targets/index.ts";
import type { RenderTargetHandle } from "#/types.ts";

import { keepTargets } from "./pmrem-pass.ts";
import type { PmremRenderHost } from "./pmrem-pass.ts";

export type CubeCameraHandle = ReturnType<typeof createCubeCamera<CubeRenderTargetHandle>>;

/** @hime5 effect-three.renderer.cube-camera-pass.scene */
interface CubeScene {
  readonly input: Omit<SceneRenderInput, "camera">;
  readonly renderScene: (input: SceneRenderInput) => Effect.Effect<unknown>;
  readonly environments: Pick<EnvironmentStore, "expire">;
}

type FaceShape = Readonly<
  Pick<CubeRenderTargetHandle, "depthTexture" | "format" | "hasDepth" | "id" | "samples" | "size">
>;

const acquireFace = (
  shape: FaceShape,
  level: number,
): Effect.Effect<RenderTargetHandle, never, Scope.Scope> => {
  const { id, size, format, samples } = shape;
  const width = Math.max(WHOLE, Math.floor(size / SQUARED ** level));
  return Effect.acquireRelease(
    Effect.sync(() =>
      createRenderTarget({
        id: `${id}-face`,
        width,
        height: width,
        format,
        samples,
        ...faceDepth(shape),
      }),
    ),
    (face) =>
      Effect.sync(() => {
        face.dispose();
      }),
  );
};

const aimFaces = (camera: CubeCameraHandle): void => {
  if (Option.isNone(camera.parent)) {
    camera.updateMatrixWorld();
  }
  if (!Option.contains(camera.coordinateSystem, "webgl")) {
    camera.updateCoordinateSystem("webgl");
  }
};

export const executeCubeCamera = (
  host: PmremRenderHost,
  camera: CubeCameraHandle,
  { input, renderScene, environments }: CubeScene,
): Effect.Effect<void> =>
  keepTargets(
    host,
    Effect.gen(function* capture() {
      aimFaces(camera);
      const { renderTarget: target, activeMipmapLevel: level } = camera;
      target.setSize(target.size);
      const source = yield* acquireFace(target, level);
      yield* host.setRenderTarget(source);
      for (const [face, view] of camera.faces.entries()) {
        yield* renderScene({ ...input, camera: view });
        yield* host.writeCubeFace(target, {
          source,
          face,
          level,
          isLast: face === CUBE_FACES - STEP,
        });
      }
      environments.expire(target.texture);
    }).pipe(Effect.scoped),
  );

/** @hime5 effect-three.renderer.cube-camera-pass.face-store */
interface FaceStore {
  readonly state: Readonly<{ environments: Pick<EnvironmentStore, "expire"> }>;
  readonly writeCubeFace?: PmremRenderHost["writeCubeFace"];
}

export const storeCubeFace = (
  { state, writeCubeFace }: FaceStore,
  target: Option.Option<RenderTargetHandle>,
): Effect.Effect<void> => {
  if (Option.isNone(target) || Predicate.isUndefined(writeCubeFace)) {
    return Effect.void;
  }
  const { value: source } = target;
  if (Predicate.isUndefined(source.cubeFace)) {
    return Effect.void;
  }
  const { cube, layer: face, level } = source.cubeFace;
  const expired = Effect.sync(() => {
    state.environments.expire(cube.texture);
  });
  return writeCubeFace(cube, {
    source,
    face,
    level,
    isLast: cube.mipmapsAutoUpdate,
    isDirect: true,
  }).pipe(Effect.andThen(expired));
};
