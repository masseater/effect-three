import {
  COLUMN_W_ROW_W,
  COLUMN_W_ROW_X,
  COLUMN_W_ROW_Y,
  COLUMN_W_ROW_Z,
  COLUMN_Y_ROW_W,
  COLUMN_Y_ROW_X,
  COLUMN_Y_ROW_Y,
  COLUMN_Y_ROW_Z,
  COLUMN_Z_ROW_W,
  COLUMN_Z_ROW_X,
  COLUMN_Z_ROW_Y,
  COLUMN_Z_ROW_Z,
  NOTHING,
  W_OFFSET,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";

import type { Box3, Frustum, Plane, Sphere, Vec3 } from "#/types.ts";

import { planeDistanceToPoint, planeNormalize } from "./bounds.ts";
import type { DepthMode, Mat4 } from "./contract.ts";
import { vec3 } from "./vec3.ts";

const makeFarPlane = (mat: Mat4, reversedDepth: boolean): Plane => {
  if (reversedDepth) {
    return planeNormalize({
      normal: vec3(mat[Z_OFFSET], mat[COLUMN_Y_ROW_Z], mat[COLUMN_Z_ROW_Z]),
      constant: mat[COLUMN_W_ROW_Z],
    });
  }
  return planeNormalize({
    normal: vec3(
      mat[W_OFFSET] - mat[Z_OFFSET],
      mat[COLUMN_Y_ROW_W] - mat[COLUMN_Y_ROW_Z],
      mat[COLUMN_Z_ROW_W] - mat[COLUMN_Z_ROW_Z],
    ),
    constant: mat[COLUMN_W_ROW_W] - mat[COLUMN_W_ROW_Z],
  });
};

const makeNearPlane = (mat: Mat4, depthMode: DepthMode, reversedDepth: boolean): Plane => {
  if (reversedDepth) {
    return planeNormalize({
      normal: vec3(
        mat[W_OFFSET] - mat[Z_OFFSET],
        mat[COLUMN_Y_ROW_W] - mat[COLUMN_Y_ROW_Z],
        mat[COLUMN_Z_ROW_W] - mat[COLUMN_Z_ROW_Z],
      ),
      constant: mat[COLUMN_W_ROW_W] - mat[COLUMN_W_ROW_Z],
    });
  }
  if (depthMode === "webgpu-zero-to-one") {
    return planeNormalize({
      normal: vec3(mat[Z_OFFSET], mat[COLUMN_Y_ROW_Z], mat[COLUMN_Z_ROW_Z]),
      constant: mat[COLUMN_W_ROW_Z],
    });
  }
  return planeNormalize({
    normal: vec3(
      mat[W_OFFSET] + mat[Z_OFFSET],
      mat[COLUMN_Y_ROW_W] + mat[COLUMN_Y_ROW_Z],
      mat[COLUMN_Z_ROW_W] + mat[COLUMN_Z_ROW_Z],
    ),
    constant: mat[COLUMN_W_ROW_W] + mat[COLUMN_W_ROW_Z],
  });
};

export const frustumFromProjection = (
  mat: Mat4,
  depthMode: DepthMode = "webgl-neg-one-to-one",
  reversedDepth = false,
): Frustum => [
  planeNormalize({
    normal: vec3(
      mat[W_OFFSET] - mat[X_OFFSET],
      mat[COLUMN_Y_ROW_W] - mat[COLUMN_Y_ROW_X],
      mat[COLUMN_Z_ROW_W] - mat[COLUMN_Z_ROW_X],
    ),
    constant: mat[COLUMN_W_ROW_W] - mat[COLUMN_W_ROW_X],
  }),
  planeNormalize({
    normal: vec3(
      mat[W_OFFSET] + mat[X_OFFSET],
      mat[COLUMN_Y_ROW_W] + mat[COLUMN_Y_ROW_X],
      mat[COLUMN_Z_ROW_W] + mat[COLUMN_Z_ROW_X],
    ),
    constant: mat[COLUMN_W_ROW_W] + mat[COLUMN_W_ROW_X],
  }),
  planeNormalize({
    normal: vec3(
      mat[W_OFFSET] + mat[Y_OFFSET],
      mat[COLUMN_Y_ROW_W] + mat[COLUMN_Y_ROW_Y],
      mat[COLUMN_Z_ROW_W] + mat[COLUMN_Z_ROW_Y],
    ),
    constant: mat[COLUMN_W_ROW_W] + mat[COLUMN_W_ROW_Y],
  }),
  planeNormalize({
    normal: vec3(
      mat[W_OFFSET] - mat[Y_OFFSET],
      mat[COLUMN_Y_ROW_W] - mat[COLUMN_Y_ROW_Y],
      mat[COLUMN_Z_ROW_W] - mat[COLUMN_Z_ROW_Y],
    ),
    constant: mat[COLUMN_W_ROW_W] - mat[COLUMN_W_ROW_Y],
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
  if (component > NOTHING) {
    return high;
  }
  return low;
};

export const frustumIntersectsBox = (frustum: Frustum, box: Box3): boolean => {
  for (const side of frustum) {
    const px = pickExtreme(side.normal.x, box.min.x, box.max.x);
    const py = pickExtreme(side.normal.y, box.min.y, box.max.y);
    const pz = pickExtreme(side.normal.zz, box.min.zz, box.max.zz);
    if (planeDistanceToPoint(side, vec3(px, py, pz)) < NOTHING) {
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
