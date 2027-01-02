import {
  mat4Compose,
  mat4Multiply,
  quatIdentity,
  radToDeg,
  vec3Add,
  vec3Scale,
} from "@effect-three/math/math";
import { FLIPPED, NOTHING, TWICE } from "@effect-three/numbers";
import { cameraLookAt, orthographicCamera, perspectiveCamera } from "@effect-three/spatial/cameras";
import { layerMaskOf } from "@effect-three/spatial/scene";
import { Array as EffArray, Record as EffRecord } from "effect";

import { normalizeLightInput } from "#/renderer/targets/index.ts";
import type { CameraState, LightDescriptor, LightInput, Mat4 } from "#/types.ts";

export { normalizeLightInput } from "#/renderer/targets/index.ts";

/** @hime5 effect-three.renderer.shadow-camera.clip-to-texture */
const CLIP_TO_TEXTURE: Mat4 = mat4Compose({ x: 0.5, y: 0.5, zz: 0 }, quatIdentity(), {
  x: 0.5,
  y: 0.5,
  zz: 1,
});

const spotShadowCamera = (light: LightDescriptor): CameraState => {
  const { focus, aspect, mapSize, frustum } = light.shadow;
  let far = frustum.farPlane;
  if (light.distance > NOTHING) {
    far = light.distance;
  }
  return perspectiveCamera({
    fovDegrees: radToDeg(TWICE * light.angle * focus),
    aspect: (mapSize.width / mapSize.height) * aspect,
    near: frustum.nearPlane,
    far,
    position: light.position,
    depthMode: "webgpu-zero-to-one",
  });
};

const pointShadowFar = (light: LightDescriptor): number => {
  if (light.distance > NOTHING) {
    return light.distance;
  }
  return light.shadow.frustum.farPlane;
};

/** @hime5 effect-three.renderer.shadow-camera.cube-faces */
const CUBE_FACES = {
  right: { forward: { x: 1, y: 0, zz: 0 }, up: { x: 0, y: -1, zz: 0 } },
  left: { forward: { x: -1, y: 0, zz: 0 }, up: { x: 0, y: -1, zz: 0 } },
  top: { forward: { x: 0, y: 1, zz: 0 }, up: { x: 0, y: 0, zz: 1 } },
  bottom: { forward: { x: 0, y: -1, zz: 0 }, up: { x: 0, y: 0, zz: -1 } },
  front: { forward: { x: 0, y: 0, zz: 1 }, up: { x: 0, y: -1, zz: 0 } },
  back: { forward: { x: 0, y: 0, zz: -1 }, up: { x: 0, y: -1, zz: 0 } },
} as const;

/** @hime5 effect-three.renderer.shadow-camera.cube-layout */
const CUBE_LAYOUT = { "top-first": 1, "bottom-first": -1 } as const;

export const pointShadowCameras = (
  light: LightDescriptor,
  layout: keyof typeof CUBE_LAYOUT,
): readonly CameraState[] =>
  EffArray.map(({ forward, up }: (typeof CUBE_FACES)[keyof typeof CUBE_FACES]) => {
    const upright = CUBE_LAYOUT[layout];
    const camera = perspectiveCamera({
      fovDegrees: 90,
      aspect: 1,
      near: light.shadow.frustum.nearPlane,
      far: pointShadowFar(light),
      position: light.position,
      depthMode: "webgpu-zero-to-one",
    });
    const target = vec3Add(light.position, { ...forward, y: forward.y * upright });
    return cameraLookAt(camera, target, { ...up, zz: up.zz * upright });
  })(EffRecord.values(CUBE_FACES));

export const fromLightMatrix = ({ position }: LightDescriptor): Mat4 =>
  mat4Compose(vec3Scale(position, FLIPPED), quatIdentity(), { x: 1, y: 1, zz: 1 });

export const shadowCameraOf = (light: LightDescriptor): CameraState => {
  if (light.kind === "spot") {
    return cameraLookAt(spotShadowCamera(light), light.target);
  }
  const { frustum } = light.shadow;
  const camera = orthographicCamera({
    left: frustum.minX,
    right: frustum.maxX,
    top: frustum.maxY,
    bottom: frustum.minY,
    near: frustum.nearPlane,
    far: frustum.farPlane,
    position: light.position,
    depthMode: "webgpu-zero-to-one",
  });
  return cameraLookAt(camera, light.target);
};

export const shadowProjectionOf = (camera: CameraState): Mat4 =>
  mat4Multiply(camera.projectionMatrix, camera.viewMatrix);

export const toShadowMatrix = (camera: CameraState): Mat4 =>
  mat4Multiply(CLIP_TO_TEXTURE, shadowProjectionOf(camera));

export const layerMaskFor = (viewMask: number, layer: number): number => {
  if (layer === NOTHING) {
    return viewMask;
  }
  return layerMaskOf(layer);
};

export const computeLightShadowMatrix = (light: LightInput): Mat4 =>
  toShadowMatrix(shadowCameraOf(normalizeLightInput(light)));
