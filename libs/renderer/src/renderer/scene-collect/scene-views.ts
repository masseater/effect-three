import { NO_ITEMS, WHOLE } from "@effect-three/numbers";
import { cullingFrustum, layerTest, viewFrustum } from "@effect-three/spatial/scene";
import { Array as EffArray, Option, Predicate, pipe } from "effect";

import { isMutableCamera, readCameraState } from "#/camera/index.ts";
import type { RendererRuntimeState } from "#/renderer/frame-state/index.ts";
import type {
  CasterRule,
  MutableVisitContext,
  SceneDrawItem,
} from "#/renderer/scene-input/index.ts";
import type { CameraInput, CameraState, ViewportRect } from "#/types.ts";

import { isScreen } from "./screen-frame.ts";

export { sortDrawItems, splitSides } from "./draw-order.ts";
export type { DrawOrder } from "#/renderer/contract.ts";
export type {
  DrawRecordings,
  PixelReadRegion,
  SceneRenderInput,
} from "#/renderer/scene-input/index.ts";

type LiveCamera = Exclude<CameraInput, CameraState>;

/** @hime5 effect-three.renderer.scene-views.view */
export interface SceneView {
  readonly camera: CameraState;
  readonly viewport: Option.Option<ViewportRect>;
  readonly shows: (item: SceneDrawItem) => boolean;
}

type SubCamera = Readonly<
  Pick<
    LiveCamera,
    | "depthMode"
    | "getWorldPosition"
    | "layers"
    | "matrixWorld"
    | "matrixWorldInverse"
    | "projectionMatrix"
    | "reversedDepth"
    | "toCameraState"
    | "viewport"
  >
>;

/** @hime5 effect-three.renderer.scene-views.array-camera */
interface ViewArray {
  readonly cameras: readonly SubCamera[];
  readonly perCameraFrustumCulled: boolean;
}

/** @hime5 effect-three.renderer.scene-views.cullable */
interface Cullable {
  readonly layers: Readonly<{ mask: number }>;
  readonly frustumCulled: boolean;
  readonly intersectsFrustum: (frustum: ReturnType<typeof viewFrustum>) => boolean;
}

export const isViewArray = (camera: CameraInput): camera is LiveCamera & ViewArray =>
  isMutableCamera(camera) &&
  Predicate.hasProperty(camera, "cameras") &&
  EffArray.isArray(camera.cameras) &&
  camera.cameras.length > NO_ITEMS;

const isCullable = Predicate.compose(
  Predicate.isObject,
  (source): source is Cullable & typeof source =>
    Predicate.hasProperty(source, "intersectsFrustum") &&
    Predicate.hasProperty(source, "layers") &&
    Predicate.hasProperty(source.layers, "mask"),
);

const logicalScale = (state: RendererRuntimeState): number => {
  if (isScreen(state.getActiveRenderTarget())) {
    return state.getPixelRatio();
  }
  return WHOLE;
};

const scaledRect = (rect: ViewportRect, scale: number): ViewportRect => ({
  x: Math.floor(rect.x * scale),
  y: Math.floor(rect.y * scale),
  width: Math.floor(rect.width * scale),
  height: Math.floor(rect.height * scale),
});

const subView = (camera: SubCamera, isCulled: boolean, scale: number): SceneView => {
  const frustum = viewFrustum(camera);
  return {
    camera: camera.toCameraState(),
    viewport: pipe(
      camera.viewport,
      Option.map((rect) => scaledRect(rect, scale)),
    ),
    shows: ({ sourceObject }): boolean => {
      if (!isCullable(sourceObject)) {
        return true;
      }
      const { layers, frustumCulled } = sourceObject;
      const isOutside = isCulled && frustumCulled && !sourceObject.intersectsFrustum(frustum);
      return layerTest(layers.mask, camera.layers.mask) && !isOutside;
    },
  };
};

export const sceneViews = (
  state: RendererRuntimeState,
  camera: CameraInput,
): readonly SceneView[] => {
  if (isViewArray(camera)) {
    const scale = logicalScale(state);
    return EffArray.map((sub: SubCamera) => subView(sub, camera.perCameraFrustumCulled, scale))(
      camera.cameras,
    );
  }
  return [{ camera: readCameraState(camera), viewport: Option.none(), shows: (): boolean => true }];
};

export const sightOf = (
  camera: CameraInput,
  casters: CasterRule | undefined,
): MutableVisitContext["frustum"] => {
  if (Predicate.isNotUndefined(casters) || !isMutableCamera(camera)) {
    return Option.none();
  }
  return Option.some(cullingFrustum(camera));
};
