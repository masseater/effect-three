import {
  mat4Identity,
  mat4MakeRotationFromQuat,
  mat4Transpose,
  quatFromEuler,
} from "@effect-three/math/math";
import { NOTHING, TRIANGLE_CORNERS, W_OFFSET, WHOLE, Y_OFFSET } from "@effect-three/numbers";
import { createMeshBasicNodeMaterial } from "@effect-three/shading/materials";
import { sphereGeometry } from "@effect-three/spatial/geometry";
import {
  tslCameraProjectionMatrix,
  tslCameraViewMatrix,
  tslNormalLocal,
  tslPositionLocal,
  tslSelect,
  tslUniform,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";
import { Option, Predicate } from "effect";

import type { SceneDrawItem, SceneRenderInput } from "#/renderer/scene-input/index.ts";
import type { MaterialDescriptor, RgbColor } from "#/types.ts";

import { liveScene, sourceOf } from "./backdrop-source.ts";
import type { BackdropSource, BackdropStores, LiveScene } from "./backdrop-source.ts";

export { backdropNeed } from "./backdrop-source.ts";

/** @hime5 effect-three.renderer.backdrop.live */
interface LiveBackdrop {
  readonly material: MaterialDescriptor;
  readonly refresh: (scene: LiveScene) => void;
}

/** @hime5 effect-three.renderer.backdrop.segments */
const SEGMENTS = 32;

const isColor = Predicate.compose(
  Predicate.isObject,
  (value): value is RgbColor & typeof value => "red" in value && "green" in value,
);

const farthestPosition = (): ReturnType<typeof tslVec4> => {
  const projection = tslCameraProjectionMatrix();
  const isOrtho = projection.element(TRIANGLE_CORNERS).element(W_OFFSET).equal(WHOLE);
  const reach = tslVec3(tslPositionLocal())
    .mul(TRIANGLE_CORNERS)
    .div(projection.element(WHOLE).element(Y_OFFSET));
  const placed = tslSelect(isOrtho, reach, tslPositionLocal());
  const seen = tslCameraViewMatrix().mul(tslVec4(placed, NOTHING));
  const ahead = tslVec4(seen.xyz, WHOLE);
  const clip = tslVec4(projection.mul(ahead));
  return tslVec4(clip.xy, clip.ww, clip.ww);
};

const makeLive = (source: BackdropSource): LiveBackdrop => {
  const intensity = tslUniform(WHOLE, "float");
  const blurriness = tslUniform<number>(NOTHING, "float");
  const turn = tslUniform(mat4Identity(), "mat4");
  const outward = tslVec4(tslNormalLocal(), NOTHING);
  const turned = tslVec3(turn.mul(outward).xyz);
  const material = createMeshBasicNodeMaterial({
    id: "backdrop",
    side: "back",
    depthTest: false,
    depthWrite: false,
    fog: false,
    vertexNode: farthestPosition(),
    colorNode: source.shade(turned, blurriness).mul(intensity),
  }).toDescriptor();
  return {
    material,
    refresh: (scene): void => {
      intensity.value = scene.backgroundIntensity;
      blurriness.value = scene.backgroundBlurriness;
      const facing = quatFromEuler(scene.backgroundRotation);
      turn.value = mat4Transpose(mat4MakeRotationFromQuat(facing));
    },
  };
};

const drawOf = (
  geometry: SceneDrawItem["geometry"],
  material: MaterialDescriptor,
): SceneDrawItem => ({
  geometry,
  material,
  modelMatrix: mat4Identity(),
  indexStart: NOTHING,
  indexCount: NOTHING,
  hasExplicitRange: false,
  instanceCount: WHOLE,
  topology: "triangle-list",
  objectKind: "mesh",
  renderOrder: NOTHING,
  castShadow: false,
  receiveShadow: false,
});

export const makeBackdrops = (
  store: BackdropStores,
): ((input: SceneRenderInput) => SceneRenderInput) => {
  const known = new WeakMap<object, LiveBackdrop>();
  const sphere = sphereGeometry({
    radius: WHOLE,
    widthSegments: SEGMENTS,
    heightSegments: SEGMENTS,
  });
  const drawn = (scene: LiveScene, source: BackdropSource): SceneDrawItem => {
    const live = known.getOrInsertComputed(source.key, () => makeLive(source));
    live.refresh(scene);
    return drawOf(sphere, live.material);
  };
  return (input) => {
    const scene = liveScene(input);
    if (Option.isNone(scene)) {
      return input;
    }
    const color = scene.value.background.pipe(Option.filter(isColor));
    const source = sourceOf(scene.value, store);
    if (Option.isSome(source)) {
      return { ...input, backdrop: drawn(scene.value, source.value) };
    }
    if (Option.isSome(color)) {
      return { ...input, clearColor: color.value, clearAlpha: WHOLE, clearsAlways: true };
    }
    return input;
  };
};
