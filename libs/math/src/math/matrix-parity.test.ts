import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord, pipe } from "effect";
import { double, record } from "fast-check";
import { Box3, Euler, Matrix3, Matrix4, Quaternion, Vector3 } from "three";

import {
  box3ApplyMat4,
  eulerFromQuat,
  mat3Determinant,
  mat3FromMat4,
  mat3Invert,
  mat3NormalMatrix,
  mat3Transpose,
  mat4Compose,
  mat4Decompose,
  mat4Determinant,
  mat4Invert,
  mat4MakeBasis,
  mat4MakeRotationAxis,
  mat4MakeRotationFromQuat,
  mat4MakeRotationX,
  mat4MakeRotationY,
  mat4MakeRotationZ,
  mat4Multiply,
  mat4Premultiply,
  mat4Transpose,
  quatConjugate,
  quatFromAxisAngle,
  quatFromEuler,
  quatFromRotationMatrix,
  quatFromUnitVectors,
  quatMultiply,
  quatNormalize,
  quatSlerp,
  vec3,
  vec3AngleTo,
  vec3ApplyAxisAngle,
  vec3ApplyMat3,
  vec3ApplyMat4,
  vec3ApplyQuat,
  vec3Cross,
  vec3Lerp,
  vec3Normalize,
  vec3ProjectOnPlane,
  vec3ProjectOnVector,
  vec3Reflect,
  vec3TransformDirection,
} from "./index.ts";
import type { quat } from "./index.ts";

/** @hime5 effect-three.test.matrix-parity.plan */
const MATRIX_PLAN = { tolerance: 1e-9, runs: 300, reach: 3, least: 0.2, one: 1, zero: 0 } as const;

/** @hime5 effect-three.test.matrix-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.matrix-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

type OwnVector = ReturnType<typeof vec3>;

type OwnQuaternion = ReturnType<typeof quat>;

type OwnMatrix = ReturnType<typeof mat4Compose>;

/** @hime5 effect-three.test.matrix-parity.pose-plan */
interface PosePlan {
  readonly place: OwnVector;
  readonly axis: OwnVector;
  readonly size: OwnVector;
  readonly angle: number;
}

/** @hime5 effect-three.test.matrix-parity.comparison */
interface ComparedElements {
  readonly own: readonly number[];
  readonly upstream: ArrayLike<number>;
}

/** @hime5 effect-three.test.matrix-parity.pair-table */
type PairTable = Readonly<Record<string, ComparedElements>>;

const list = ({ x, y, zz }: OwnVector): readonly number[] => [x, y, zz];

const turnList = ({ x, y, zz, ww }: OwnQuaternion): readonly number[] => [x, y, zz, ww];

const toVector = ({ x, y, zz }: OwnVector): Vector3 => new Vector3(x, y, zz);

/** @hime5 effect-three.test.matrix-parity.posed */
interface Posed {
  readonly axis: OwnVector;
  readonly turn: OwnQuaternion;
  readonly matrix: OwnMatrix;
  readonly upstream: Readonly<{ axis: Vector3; turn: Quaternion; matrix: Matrix4 }>;
}

const pose = ({ place, axis, size, angle }: PosePlan): Posed => {
  const unit = vec3Normalize(axis);
  const turn = quatFromAxisAngle(unit, angle);
  const upstreamAxis = toVector(axis).normalize();
  const upstreamTurn = new Quaternion().setFromAxisAngle(upstreamAxis, angle);
  return {
    axis: unit,
    turn,
    matrix: mat4Compose(place, turn, size),
    upstream: {
      axis: upstreamAxis,
      turn: upstreamTurn,
      matrix: new Matrix4().compose(toVector(place), upstreamTurn, toVector(size)),
    },
  };
};

const narrowPairs = ({ matrix, upstream }: Posed, point: OwnVector): PairTable => {
  const own = mat3FromMat4(matrix);
  const other = new Matrix3().setFromMatrix4(upstream.matrix);
  return {
    "upper left": { own, upstream: other.elements },
    "small determinant": { own: [mat3Determinant(own)], upstream: [other.determinant()] },
    "small inverse": { own: mat3Invert(own), upstream: other.clone().invert().elements },
    "small transpose": { own: mat3Transpose(own), upstream: other.clone().transpose().elements },
    "normal matrix": {
      own: mat3NormalMatrix(matrix),
      upstream: new Matrix3().getNormalMatrix(upstream.matrix).elements,
    },
    "small product": {
      own: list(vec3ApplyMat3(point, own)),
      upstream: toVector(point).applyMatrix3(other).toArray(),
    },
  };
};

const widePairs = (first: Posed, second: Posed): PairTable => {
  const { matrix } = first;
  const { matrix: other } = first.upstream;
  return {
    composed: { own: matrix, upstream: other.elements },
    determinant: { own: [mat4Determinant(matrix)], upstream: [other.determinant()] },
    inverse: { own: mat4Invert(matrix), upstream: other.clone().invert().elements },
    transpose: { own: mat4Transpose(matrix), upstream: other.clone().transpose().elements },
    product: {
      own: mat4Multiply(matrix, second.matrix),
      upstream: other.clone().multiply(second.upstream.matrix).elements,
    },
    "product before": {
      own: mat4Premultiply(matrix, second.matrix),
      upstream: other.clone().premultiply(second.upstream.matrix).elements,
    },
  };
};

const builtPairs = ({ axis, turn, upstream }: Posed, angle: number): PairTable => ({
  "turn about x": {
    own: mat4MakeRotationX(angle),
    upstream: new Matrix4().makeRotationX(angle).elements,
  },
  "turn about y": {
    own: mat4MakeRotationY(angle),
    upstream: new Matrix4().makeRotationY(angle).elements,
  },
  "turn about z": {
    own: mat4MakeRotationZ(angle),
    upstream: new Matrix4().makeRotationZ(angle).elements,
  },
  "turn about an axis": {
    own: mat4MakeRotationAxis(axis, angle),
    upstream: new Matrix4().makeRotationAxis(upstream.axis, angle).elements,
  },
  "turn from a quaternion": {
    own: mat4MakeRotationFromQuat(turn),
    upstream: new Matrix4().makeRotationFromQuaternion(upstream.turn).elements,
  },
});

const decomposedPairs = ({ matrix, upstream }: Posed): PairTable => {
  const own = mat4Decompose(matrix);
  const place = new Vector3();
  const turn = new Quaternion();
  const size = new Vector3();
  upstream.matrix.decompose(place, turn, size);
  const pure = new Matrix4().makeRotationFromQuaternion(upstream.turn);
  return {
    "read place": { own: list(own.position), upstream: place.toArray() },
    "read turn": { own: turnList(own.quaternion), upstream: turn.toArray() },
    "read size": { own: list(own.scale), upstream: size.toArray() },
    "turn of a matrix": {
      own: turnList(quatFromRotationMatrix(mat4MakeRotationFromQuat(own.quaternion))),
      upstream: new Quaternion()
        .setFromRotationMatrix(pure.makeRotationFromQuaternion(turn))
        .toArray(),
    },
  };
};

const anglesOf = ({ turn, upstream }: Posed): ComparedElements => {
  const { x, y, zz } = eulerFromQuat(turn);
  const euler = new Euler().setFromQuaternion(upstream.turn);
  return { own: [x, y, zz], upstream: [euler.x, euler.y, euler.z] };
};

const turnPairs = (first: Posed, second: Posed, alpha: number): PairTable => {
  const { turn } = first.upstream;
  const { turn: other } = second.upstream;
  const euler = new Euler().setFromQuaternion(turn);
  return {
    angles: anglesOf(first),
    "turn from angles": {
      own: turnList(quatFromEuler(eulerFromQuat(first.turn))),
      upstream: new Quaternion().setFromEuler(euler).toArray(),
    },
    conjugate: {
      own: turnList(quatConjugate(first.turn)),
      upstream: turn.clone().conjugate().toArray(),
    },
    "turn product": {
      own: turnList(quatMultiply(first.turn, second.turn)),
      upstream: turn.clone().multiply(other).toArray(),
    },
    "blended turn": {
      own: turnList(quatNormalize(quatSlerp(first.turn, second.turn, alpha))),
      upstream: turn.clone().slerp(other, alpha).normalize().toArray(),
    },
    "turn between": {
      own: turnList(quatFromUnitVectors(first.axis, second.axis)),
      upstream: new Quaternion()
        .setFromUnitVectors(first.upstream.axis, second.upstream.axis)
        .toArray(),
    },
  };
};

const movedPairs = (posed: Posed, point: OwnVector, angle: number): PairTable => {
  const { axis, turn, matrix, upstream } = posed;
  return {
    "moved point": {
      own: list(vec3ApplyMat4(point, matrix)),
      upstream: toVector(point).applyMatrix4(upstream.matrix).toArray(),
    },
    "turned point": {
      own: list(vec3ApplyQuat(point, turn)),
      upstream: toVector(point).applyQuaternion(upstream.turn).toArray(),
    },
    "point about an axis": {
      own: list(vec3ApplyAxisAngle(point, axis, angle)),
      upstream: toVector(point).applyAxisAngle(upstream.axis, angle).toArray(),
    },
    "turned direction": {
      own: list(vec3TransformDirection(point, matrix)),
      upstream: toVector(point).transformDirection(upstream.matrix).toArray(),
    },
  };
};

const vectorPairs = ({ axis, upstream }: Posed, point: OwnVector, alpha: number): PairTable => {
  const other = toVector(point);
  return {
    cross: {
      own: list(vec3Cross(point, axis)),
      upstream: other.clone().cross(upstream.axis).toArray(),
    },
    between: {
      own: list(vec3Lerp(point, axis, alpha)),
      upstream: other.clone().lerp(upstream.axis, alpha).toArray(),
    },
    reflected: {
      own: list(vec3Reflect(point, axis)),
      upstream: other.clone().reflect(upstream.axis).toArray(),
    },
    "onto a vector": {
      own: list(vec3ProjectOnVector(point, axis)),
      upstream: other.clone().projectOnVector(upstream.axis).toArray(),
    },
    "onto a plane": {
      own: list(vec3ProjectOnPlane(point, axis)),
      upstream: other.clone().projectOnPlane(upstream.axis).toArray(),
    },
    "angle between": { own: [vec3AngleTo(point, axis)], upstream: [other.angleTo(upstream.axis)] },
  };
};

const framePairs = (first: Posed, second: Posed, corner: OwnVector): PairTable => {
  const box = new Box3().setFromPoints([first.upstream.axis, toVector(corner)]);
  const moved = box.clone().applyMatrix4(first.upstream.matrix);
  const own = box3ApplyMat4(
    {
      min: vec3(box.min.x, box.min.y, box.min.z),
      max: vec3(box.max.x, box.max.y, box.max.z),
    },
    first.matrix,
  );
  return {
    "moved box": {
      own: [...list(own.min), ...list(own.max)],
      upstream: [...moved.min, ...moved.max],
    },
    basis: {
      own: mat4MakeBasis(first.axis, second.axis, corner),
      upstream: new Matrix4().makeBasis(first.upstream.axis, second.upstream.axis, toVector(corner))
        .elements,
    },
  };
};

/** @hime5 effect-three.test.matrix-parity.history */
interface MatrixHistory {
  readonly first: PosePlan;
  readonly second: PosePlan;
  readonly point: OwnVector;
  readonly angle: number;
  readonly alpha: number;
}

const allPairs = ({ first, second, point, angle, alpha }: MatrixHistory): PairTable => {
  const near = pose(first);
  const far = pose(second);
  return {
    ...narrowPairs(near, point),
    ...widePairs(near, far),
    ...builtPairs(near, angle),
    ...decomposedPairs(near),
    ...turnPairs(near, far, alpha),
    ...movedPairs(near, point, angle),
    ...vectorPairs(near, point, alpha),
    ...framePairs(near, far, point),
  };
};

const isClose = ({ own, upstream }: ComparedElements): boolean =>
  own.length === upstream.length &&
  pipe(
    own,
    EffArray.every(
      (value, index) =>
        Math.abs(value - (upstream[index] ?? Number.NaN)) <=
        MATRIX_PLAN.tolerance * Math.max(Math.abs(value), MATRIX_PLAN.one),
    ),
  );

/** @hime5 effect-three.test.matrix-parity.coordinate */
const coordinate = double({ min: -MATRIX_PLAN.reach, max: MATRIX_PLAN.reach, noNaN: true });

/** @hime5 effect-three.test.matrix-parity.extent */
const extent = double({ min: MATRIX_PLAN.least, max: MATRIX_PLAN.reach, noNaN: true });

/** @hime5 effect-three.test.matrix-parity.fraction */
const fraction = double({ min: MATRIX_PLAN.zero, max: MATRIX_PLAN.one, noNaN: true });

/** @hime5 effect-three.test.matrix-parity.point */
const pointPlan = record({ x: coordinate, y: coordinate, zz: coordinate });

/** @hime5 effect-three.test.matrix-parity.pose */
const posePlan = record({
  place: pointPlan,
  axis: record({ x: coordinate, y: coordinate, zz: extent }),
  size: record({ x: extent, y: extent, zz: extent }),
  angle: fraction,
});

oracleProperty({
  id: "effect-three.math.matrices-match-three",
  owns: ["src/math/extra.ts#mat3Invert"],
  law: {
    statement: "Matrix, quaternion and vector functions return the same numbers as three.",
    authority: "three@0.188.0 Matrix3, Matrix4, Quaternion, Vector3, Euler and Box3",
    limits: "Invertible poses with turns up to one radian and positive sizes.",
  },
  histories: {
    arbitrary: record({
      first: posePlan,
      second: posePlan,
      point: record({ x: coordinate, y: coordinate, zz: extent }),
      angle: coordinate,
      alpha: fraction,
    }),
    runs: MATRIX_PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: (history, observe) => {
    for (const [name, pair] of EffRecord.toEntries(allPairs(history))) {
      observe(name, isClose(pair));
    }
  },
  check: (_history, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three matrix", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
