import {
  MIDPOINT,
  NOTHING,
  STEP,
  TWICE,
  VEC3_SIZE,
  WHOLE,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Array as EffArray, Option, pipe } from "effect";

import { box3Center, box3Size, planeDistanceToPoint, rayAt } from "#/math/bounds.ts";
import type { Ray } from "#/math/bounds.ts";
import type { Mat3, Mat4 } from "#/math/contract.ts";
import { mat3FromMat4, mat3Transpose, rayIntersectBox, vec3ApplyMat3 } from "#/math/extra.ts";
import { mat3Identity, mat4Determinant, vec3ApplyMat4 } from "#/math/mat.ts";
import { clamp } from "#/math/utils.ts";
import {
  vec3,
  vec3Add,
  vec3DistanceSq,
  vec3Dot,
  vec3FromArray,
  vec3Length,
  vec3Mul,
  vec3Negate,
  vec3Scale,
  vec3Sub,
  vec3ToArray,
} from "#/math/vec3.ts";
import type { Box3, Plane, Sphere, Vec3 } from "#/types.ts";

/** @hime5 effect-three.math.obb.obb */
export interface Obb {
  readonly center: Vec3;
  readonly halfSize: Vec3;
  readonly rotation: Mat3;
}

type Column = ReturnType<typeof vec3ToArray>;

/** @hime5 effect-three.math.obb.pose-between */
interface PoseBetween {
  readonly own: Column;
  readonly other: Column;
  readonly apart: Column;
  readonly turn: (row: number, column: number) => number;
  readonly reach: (row: number, column: number) => number;
}

/** @hime5 effect-three.math.obb.column-offsets */
const AXES = [X_OFFSET, Y_OFFSET, Z_OFFSET] as const;

const basisOf = (rotation: Mat3): readonly Vec3[] =>
  EffArray.map((axis: number) => vec3FromArray(rotation, axis * VEC3_SIZE))(AXES);

const at = (column: Column, axis: number): number => column[axis % VEC3_SIZE] ?? NOTHING;

const anyAxis = (isMet: (axis: number) => boolean): boolean => pipe(AXES, EffArray.some(isMet));

const poseBetween = (own: Obb, other: Obb, epsilon: number): PoseBetween => {
  const mine = basisOf(own.rotation);
  const theirs = basisOf(other.rotation);
  const turn = (row: number, column: number): number =>
    vec3Dot(mine[row % VEC3_SIZE] ?? vec3(), theirs[column % VEC3_SIZE] ?? vec3());
  return {
    own: vec3ToArray(own.halfSize),
    other: vec3ToArray(other.halfSize),
    apart: vec3ToArray(
      vec3ApplyMat3(vec3Sub(other.center, own.center), mat3Transpose(own.rotation)),
    ),
    turn,
    reach: (row, column) => Math.abs(turn(row, column)) + epsilon,
  };
};

const sumAxes = (read: (axis: number) => number): number =>
  read(X_OFFSET) + read(Y_OFFSET) + read(Z_OFFSET);

const isApartOnOwn = (pose: PoseBetween, row: number): boolean =>
  Math.abs(at(pose.apart, row)) >
  at(pose.own, row) + sumAxes((axis) => at(pose.other, axis) * pose.reach(row, axis));

const isApartOnOther = (pose: PoseBetween, column: number): boolean =>
  Math.abs(sumAxes((axis) => at(pose.apart, axis) * pose.turn(axis, column))) >
  at(pose.other, column) + sumAxes((axis) => at(pose.own, axis) * pose.reach(axis, column));

const isApartOnCross = (pose: PoseBetween, row: number, column: number): boolean => {
  const gap =
    at(pose.apart, row + TWICE) * pose.turn(row + STEP, column) -
    at(pose.apart, row + STEP) * pose.turn(row + TWICE, column);
  const own =
    at(pose.own, row + STEP) * pose.reach(row + TWICE, column) +
    at(pose.own, row + TWICE) * pose.reach(row + STEP, column);
  const other =
    at(pose.other, column + STEP) * pose.reach(row, column + TWICE) +
    at(pose.other, column + TWICE) * pose.reach(row, column + STEP);
  return Math.abs(gap) > own + other;
};

export const obb = (center = vec3(), halfSize = vec3(), rotation = mat3Identity()): Obb => ({
  center,
  halfSize,
  rotation,
});

export const obbFromBox3 = (box: Box3): Obb =>
  obb(box3Center(box), vec3Scale(box3Size(box), MIDPOINT));

export const obbSize = ({ halfSize }: Obb): Vec3 => vec3Scale(halfSize, TWICE);

const toLocal = (value: Obb, point: Vec3): Vec3 =>
  vec3ApplyMat3(vec3Sub(point, value.center), mat3Transpose(value.rotation));

export const obbClampPoint = (value: Obb, point: Vec3): Vec3 => {
  const local = toLocal(value, point);
  const { halfSize } = value;
  const inside = vec3(
    clamp(local.x, -halfSize.x, halfSize.x),
    clamp(local.y, -halfSize.y, halfSize.y),
    clamp(local.zz, -halfSize.zz, halfSize.zz),
  );
  return vec3Add(value.center, vec3ApplyMat3(inside, value.rotation));
};

export const obbContainsPoint = (value: Obb, point: Vec3): boolean => {
  const local = toLocal(value, point);
  return (
    Math.abs(local.x) <= value.halfSize.x &&
    Math.abs(local.y) <= value.halfSize.y &&
    Math.abs(local.zz) <= value.halfSize.zz
  );
};

export const obbIntersectsObb = (own: Obb, other: Obb, epsilon = Number.EPSILON): boolean => {
  const pose = poseBetween(own, other, epsilon);
  return !(
    anyAxis((row) => isApartOnOwn(pose, row)) ||
    anyAxis((column) => isApartOnOther(pose, column)) ||
    anyAxis((row) => anyAxis((column) => isApartOnCross(pose, row, column)))
  );
};

export const obbIntersectsBox3 = (value: Obb, box: Box3): boolean =>
  obbIntersectsObb(value, obbFromBox3(box));

export const obbIntersectsSphere = (value: Obb, { center, radius }: Sphere): boolean =>
  vec3DistanceSq(obbClampPoint(value, center), center) <= radius * radius;

export const obbIntersectsPlane = (value: Obb, plane: Plane): boolean => {
  const local = vec3ApplyMat3(plane.normal, mat3Transpose(value.rotation));
  const facing = vec3(Math.abs(local.x), Math.abs(local.y), Math.abs(local.zz));
  return Math.abs(planeDistanceToPoint(plane, value.center)) <= vec3Dot(value.halfSize, facing);
};

export const obbIntersectRay = (value: Obb, ray: Ray): Option.Option<Vec3> =>
  rayIntersectBox(
    {
      origin: toLocal(value, ray.origin),
      direction: vec3ApplyMat3(ray.direction, mat3Transpose(value.rotation)),
    },
    { min: vec3Negate(value.halfSize), max: value.halfSize },
  ).pipe(Option.map((distance) => rayAt(ray, distance)));

const scaleOf = (mat: Mat4): Vec3 => {
  const [first = vec3(), second = vec3(), third = vec3()] = EffArray.map((axis: number) =>
    vec3FromArray(mat, axis * (VEC3_SIZE + STEP)),
  )(AXES);
  const flip = WHOLE - TWICE * Number(mat4Determinant(mat) < NOTHING);
  return vec3(vec3Length(first) * flip, vec3Length(second), vec3Length(third));
};

export const obbApplyMat4 = (value: Obb, mat: Mat4): Obb => {
  const scale = scaleOf(mat);
  const turned = mat3FromMat4(mat);
  const columns = EffArray.map((column: Vec3) =>
    vec3ApplyMat3(vec3(column.x / scale.x, column.y / scale.y, column.zz / scale.zz), turned),
  )(basisOf(value.rotation));
  const [first = vec3(), second = vec3(), third = vec3()] = columns;
  return {
    center: vec3ApplyMat4(value.center, mat),
    halfSize: vec3Mul(value.halfSize, vec3(Math.abs(scale.x), scale.y, scale.zz)),
    rotation: [...vec3ToArray(first), ...vec3ToArray(second), ...vec3ToArray(third)],
  };
};
