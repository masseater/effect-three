import { CUBE_FACES, WHOLE } from "@effect-three/numbers";
import { createPerspectiveCameraHandle } from "@effect-three/spatial/cameras";
import { createSceneHandle } from "@effect-three/spatial/scene";
import { Array as EffArray, Effect, Option, Predicate } from "effect";

import type { ClearParts } from "./contract.ts";
import { storeCubeFace } from "./environment/index.ts";
import { EVERY_PART } from "./frame-state/index.ts";
import type { RendererRuntimeState } from "./frame-state/index.ts";
import { makeOutputControls } from "./output-controls.ts";
import type { GpuRendererService, SceneRenderInput } from "./scene-input/index.ts";
import { sliceRenderTarget } from "./targets/index.ts";

export { countBundleInstances, countBundleTriangles, makeScreenRenderer } from "./commands.ts";

type ClearControls = Pick<
  GpuRendererService,
  | "clear"
  | "clearCubeTarget"
  | "getMrt"
  | "setAutoClear"
  | "setClearColor"
  | "setClearDepth"
  | "setClearStencil"
  | "setMrt"
>;

/** @hime5 effect-three.renderer.clear-controls.host */
interface ClearHost {
  readonly state: RendererRuntimeState;
  readonly writeCubeFace?: NonNullable<Parameters<typeof storeCubeFace>[0]["writeCubeFace"]>;
}

const choosePart = (given: boolean | Partial<ClearParts>): ClearParts => {
  if (Predicate.isBoolean(given)) {
    return { color: given, depth: given, stencil: given, isPaused: !given };
  }
  return { ...EVERY_PART, ...given };
};

export const withClearing = <TVal>(
  { clearing }: RendererRuntimeState,
  parts: ClearParts,
  draw: Effect.Effect<TVal>,
): Effect.Effect<TVal> =>
  Effect.acquireUseRelease(
    Effect.sync(() => {
      const kept = clearing.getParts();
      clearing.setParts(parts);
      return kept;
    }),
    () => draw,
    (kept) =>
      Effect.sync(() => {
        clearing.setParts(kept);
      }),
  );

const withWholeSurface = (
  state: RendererRuntimeState,
  draw: Effect.Effect<void>,
): Effect.Effect<void> =>
  Effect.acquireUseRelease(
    Effect.sync(() => {
      const kept = state.getActiveViewport();
      state.setActiveViewport(Option.none());
      return kept;
    }),
    () => draw,
    (kept) =>
      Effect.sync(() => {
        state.setActiveViewport(kept);
      }),
  );

const nothingToDraw = (): SceneRenderInput => ({
  scene: createSceneHandle(),
  camera: createPerspectiveCameraHandle(),
  materials: {},
});

const makeClearer = (
  host: ClearHost,
  draw: (input: SceneRenderInput) => Effect.Effect<unknown>,
): GpuRendererService["clear"] => {
  const { state } = host;
  return (given = {}) => {
    const cleared = Effect.suspend(() => draw(nothingToDraw())).pipe(Effect.asVoid);
    return withWholeSurface(state, withClearing(state, choosePart(given), cleared)).pipe(
      Effect.andThen(Effect.suspend(() => storeCubeFace(host, state.getActiveRenderTarget()))),
    );
  };
};

const makeCubeClearer =
  (
    state: RendererRuntimeState,
    clear: GpuRendererService["clear"],
  ): ClearControls["clearCubeTarget"] =>
  (target, parts) =>
    Effect.acquireUseRelease(
      Effect.sync(() => state.getActiveRenderTarget()),
      () =>
        Effect.forEach(
          EffArray.makeBy(CUBE_FACES, (layer) => layer),
          (layer) =>
            Effect.sync(() => {
              state.setActiveRenderTarget(Option.some(sliceRenderTarget(target, { layer })));
            }).pipe(Effect.andThen(clear(parts))),
          { concurrency: 1, discard: true },
        ),
      (kept) =>
        Effect.sync(() => {
          state.setActiveRenderTarget(kept);
        }),
    );

export const makeClearControls = (
  host: ClearHost,
  draw: (input: SceneRenderInput) => Effect.Effect<unknown>,
): ClearControls => {
  const { clearing } = host.state;
  const clear = makeClearer(host, draw);
  return {
    ...makeOutputControls(host.state),
    clear,
    clearCubeTarget: makeCubeClearer(host.state, clear),
    setAutoClear: (parts) =>
      Effect.sync(() => {
        clearing.setParts(choosePart(parts));
      }),
    setClearColor: (color, alpha = WHOLE) =>
      Effect.sync(() => {
        clearing.setColor(color, alpha);
      }),
    setClearDepth: (depth) =>
      Effect.sync(() => {
        clearing.setDepth(depth);
      }),
    setClearStencil: (stencil) =>
      Effect.sync(() => {
        clearing.setStencil(stencil);
      }),
  };
};
