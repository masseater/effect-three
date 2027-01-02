import { ONE, SIX, TWO } from "@effect-three/core/numbers";
import type { createCubeCamera } from "@effect-three/spatial/cameras";
import { Effect, Option } from "effect";
import type { Scope } from "effect";

import type { CubeRenderTargetHandle, RenderTargetHandle } from "#/types.ts";

import type { EnvironmentStore } from "./environment-store.ts";
import { keepTargets } from "./pmrem-pass.ts";
import type { PmremRenderHost } from "./pmrem-pass.ts";
import type { SceneRenderInput } from "./scene-types.ts";
import { createRenderTarget } from "./targets.ts";

export type CubeCameraHandle = ReturnType<typeof createCubeCamera<CubeRenderTargetHandle>>;

/** @hime5 effect-three.renderer.cube-camera-pass.scene */
interface CubeScene {
  readonly input: Omit<SceneRenderInput, "camera">;
  readonly renderScene: (input: SceneRenderInput) => Effect.Effect<unknown>;
  readonly environments: Pick<EnvironmentStore, "expire">;
}

type FaceShape = Readonly<
  Pick<CubeRenderTargetHandle, "format" | "hasDepth" | "id" | "samples" | "size">
>;

const acquireFace = (
  { id, size, format, samples, hasDepth }: FaceShape,
  level: number,
): Effect.Effect<RenderTargetHandle, never, Scope.Scope> => {
  const width = Math.max(ONE, Math.floor(size / TWO ** level));
  return Effect.acquireRelease(
    Effect.sync(() =>
      createRenderTarget({
        id: `${id}-face`,
        width,
        height: width,
        format,
        samples,
        hasDepth,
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
      const source = yield* acquireFace(target, level);
      yield* host.setRenderTarget(source);
      for (const [face, view] of camera.faces.entries()) {
        yield* renderScene({ ...input, camera: view });
        yield* host.writeCubeFace(target, { source, face, level, isLast: face === SIX - ONE });
      }
      environments.expire(target.texture);
    }).pipe(Effect.scoped),
  );
