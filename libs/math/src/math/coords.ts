import {
  EIGHT,
  ELEVEN,
  FIFTEEN,
  FIVE,
  FOUR,
  FOURTEEN,
  NINE,
  ONE,
  SEVEN,
  SIX,
  TEN,
  THIRTEEN,
  THREE,
  TWELVE,
  TWO,
  ZERO,
} from "@effect-three/core/numbers";

import type { Box3, DepthMode, Frustum, Mat4, Plane, Sphere, Vec3 } from "#/types.ts";

import { planeDistanceToPoint, planeNormalize } from "./bounds.ts";
import { vec3 } from "./vec3.ts";

const makeFarPlane = (mat: Mat4, reversedDepth: boolean): Plane => {
  if (reversedDepth) {
    return planeNormalize({
      normal: vec3(mat[TWO], mat[SIX], mat[TEN]),
      constant: mat[FOURTEEN],
    });
  }
  return planeNormalize({
    normal: vec3(mat[THREE] - mat[TWO], mat[SEVEN] - mat[SIX], mat[ELEVEN] - mat[TEN]),
    constant: mat[FIFTEEN] - mat[FOURTEEN],
  });
};

const makeNearPlane = (mat: Mat4, depthMode: DepthMode, reversedDepth: boolean): Plane => {
  if (reversedDepth) {
    return planeNormalize({
      normal: vec3(mat[THREE] - mat[TWO], mat[SEVEN] - mat[SIX], mat[ELEVEN] - mat[TEN]),
      constant: mat[FIFTEEN] - mat[FOURTEEN],
    });
  }
  if (depthMode === "webgpu-zero-to-one") {
    return planeNormalize({
      normal: vec3(mat[TWO], mat[SIX], mat[TEN]),
      constant: mat[FOURTEEN],
    });
  }
  return planeNormalize({
    normal: vec3(mat[THREE] + mat[TWO], mat[SEVEN] + mat[SIX], mat[ELEVEN] + mat[TEN]),
    constant: mat[FIFTEEN] + mat[FOURTEEN],
  });
};

export const frustumFromProjection = (
  mat: Mat4,
  depthMode: DepthMode = "webgl-neg-one-to-one",
  reversedDepth = false,
): Frustum => [
  planeNormalize({
    normal: vec3(mat[THREE] - mat[ZERO], mat[SEVEN] - mat[FOUR], mat[ELEVEN] - mat[EIGHT]),
    constant: mat[FIFTEEN] - mat[TWELVE],
  }),
  planeNormalize({
    normal: vec3(mat[THREE] + mat[ZERO], mat[SEVEN] + mat[FOUR], mat[ELEVEN] + mat[EIGHT]),
    constant: mat[FIFTEEN] + mat[TWELVE],
  }),
  planeNormalize({
    normal: vec3(mat[THREE] + mat[ONE], mat[SEVEN] + mat[FIVE], mat[ELEVEN] + mat[NINE]),
    constant: mat[FIFTEEN] + mat[THIRTEEN],
  }),
  planeNormalize({
    normal: vec3(mat[THREE] - mat[ONE], mat[SEVEN] - mat[FIVE], mat[ELEVEN] - mat[NINE]),
    constant: mat[FIFTEEN] - mat[THIRTEEN],
  }),
  makeFarPlane(mat, reversedDepth),
  makeNearPlane(mat, depthMode, reversedDepth),
];

export const frustumIntersectsSphere = (frustum: Frustum, sphere: Sphere): boolean => {
  const negRadius = -sphere.radius;
  for (const side of frustum) {
    if (planeDistanceToPoint(side, sphere.center) < negRadius) {
      return false;
    }
  }
  return true;
};

const pickExtreme = (component: number, low: number, high: number): number => {
  if (component > ZERO) {
    return high;
  }
  return low;
};

export const frustumIntersectsBox = (frustum: Frustum, box: Box3): boolean => {
  for (const side of frustum) {
    const px = pickExtreme(side.normal.x, box.min.x, box.max.x);
    const py = pickExtreme(side.normal.y, box.min.y, box.max.y);
    const pz = pickExtreme(side.normal.zz, box.min.zz, box.max.zz);
    if (planeDistanceToPoint(side, vec3(px, py, pz)) < ZERO) {
      return false;
    }
  }
  return true;
};

/** @hime5 effect-three.math.coords.spherical */
interface Spherical {
  readonly radius: number;
  readonly phi: number;
  readonly theta: number;
}

/** @hime5 effect-three.math.coords.cylindrical */
interface Cylindrical {
  readonly radius: number;
  readonly theta: number;
  readonly y: number;
}

export const vec3FromSpherical = (coords: Spherical): Vec3 => {
  const sinPhiRadius = Math.sin(coords.phi) * coords.radius;
  return {
    x: sinPhiRadius * Math.sin(coords.theta),
    y: Math.cos(coords.phi) * coords.radius,
    zz: sinPhiRadius * Math.cos(coords.theta),
  };
};

export const vec3FromSphericalCoords = (radius: number, phi: number, theta: number): Vec3 =>
  vec3FromSpherical({ radius, phi, theta });

export const vec3FromCylindrical = (coords: Cylindrical): Vec3 => ({
  x: coords.radius * Math.sin(coords.theta),
  y: coords.y,
  zz: coords.radius * Math.cos(coords.theta),
});
