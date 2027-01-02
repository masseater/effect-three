import {
  vec3,
  vec3Add,
  vec3AngleTo,
  vec3Mul,
  vec3Normalize,
  vec3Scale,
  vec3Sub,
  vec3ToArray,
} from "@effect-three/math/math";
import {
  CUBE_FACES,
  MIDPOINT,
  NOTHING,
  QUARTER_SHARE,
  STEP,
  TWICE,
  TWO_PI,
  VEC3_SIZE,
  WHOLE,
} from "@effect-three/numbers";
import { Array as EffArray, Option, Record as EffRecord } from "effect";

import { toNonIndexed } from "#/geometry/attributes.ts";
import { readVec3 } from "#/geometry/mesh-helpers.ts";
import { boxGeometry } from "#/geometry/primitives.ts";
import type { BufferGeometry, Vec3 } from "#/types.ts";

import { assembleSurface } from "./assemble.ts";

/** @hime5 effect-three.geometry.rounded-box.options */
interface RoundedBoxOptions {
  readonly width?: number;
  readonly height?: number;
  readonly depth?: number;
  readonly segments?: number;
  readonly radius?: number;
}

/** @hime5 effect-three.geometry.rounded-box.default-segments */
const DEFAULT_SEGMENTS = 2;

/** @hime5 effect-three.geometry.rounded-box.default-radius */
const DEFAULT_RADIUS = 0.1;

/** @hime5 effect-three.geometry.rounded-box.side-axis */
interface SideAxis {
  readonly along: keyof Vec3;
  readonly across: keyof Vec3;
  readonly isFlipped: boolean;
}

/** @hime5 effect-three.geometry.rounded-box.box-side */
interface BoxSide {
  readonly facing: Vec3;
  readonly horizontal: SideAxis;
  readonly vertical: SideAxis;
}

/** @hime5 effect-three.geometry.rounded-box.box-sides */
const BOX_SIDES: readonly BoxSide[] = [
  {
    facing: { x: 1, y: 0, zz: 0 },
    horizontal: { along: "zz", across: "y", isFlipped: false },
    vertical: { along: "y", across: "zz", isFlipped: true },
  },
  {
    facing: { x: -1, y: 0, zz: 0 },
    horizontal: { along: "zz", across: "y", isFlipped: true },
    vertical: { along: "y", across: "zz", isFlipped: true },
  },
  {
    facing: { x: 0, y: 1, zz: 0 },
    horizontal: { along: "x", across: "zz", isFlipped: true },
    vertical: { along: "zz", across: "x", isFlipped: false },
  },
  {
    facing: { x: 0, y: -1, zz: 0 },
    horizontal: { along: "x", across: "zz", isFlipped: true },
    vertical: { along: "zz", across: "x", isFlipped: true },
  },
  {
    facing: { x: 0, y: 0, zz: 1 },
    horizontal: { along: "x", across: "y", isFlipped: true },
    vertical: { along: "y", across: "x", isFlipped: true },
  },
  {
    facing: { x: 0, y: 0, zz: -1 },
    horizontal: { along: "x", across: "y", isFlipped: false },
    vertical: { along: "y", across: "x", isFlipped: true },
  },
];

/** @hime5 effect-three.geometry.rounded-box.rounding */
interface Rounding {
  readonly size: Vec3;
  readonly radius: number;
  readonly halfStep: number;
}

const sizeAlong = (size: Vec3, axis: keyof Vec3, radius: number): number =>
  Math.max(size[axis] - TWICE * radius, NOTHING);

const signs = ({ x, y, zz }: Vec3): Vec3 => vec3(Math.sign(x), Math.sign(y), Math.sign(zz));

const flipRatio = (ratio: number, isFlipped: boolean): number => {
  if (isFlipped) {
    return WHOLE - ratio;
  }
  return ratio;
};

const sideRatio = (
  { radius, size }: Rounding,
  { facing, normal }: Readonly<{ facing: Vec3; normal: Vec3 }>,
  { across, along, isFlipped }: SideAxis,
): number => {
  const arc = TWO_PI * radius * QUARTER_SHARE;
  const center = sizeAlong(size, along, radius);
  const flat = vec3Normalize({ ...normal, [across]: NOTHING });
  const arcShare = (MIDPOINT * arc) / (arc + center);
  const arcAngle = WHOLE - vec3AngleTo(flat, facing) / (Math.PI * QUARTER_SHARE);
  let ratio = arcAngle * arcShare;
  if (flat[along] <= NOTHING) {
    ratio = center / (arc + center) + arcShare + arcShare * (WHOLE - arcAngle);
  }
  return flipRatio(ratio, isFlipped);
};

/** @hime5 effect-three.geometry.rounded-box.spot */
interface RoundedSpot {
  readonly place: readonly number[];
  readonly normal: readonly number[];
  readonly uv: readonly number[];
}

const roundVertex = (rounding: Rounding, place: Vec3, side: BoxSide): RoundedSpot => {
  const { halfStep, radius, size } = rounding;
  const outward = signs(place);
  const normal = vec3Normalize(vec3Sub(place, vec3Scale(outward, halfStep)));
  const box = vec3Sub(vec3Scale(size, MIDPOINT), vec3(radius, radius, radius));
  const view = { facing: side.facing, normal };
  return {
    place: vec3ToArray(vec3Add(vec3Mul(box, outward), vec3Scale(normal, radius))),
    normal: vec3ToArray(normal),
    uv: [sideRatio(rounding, view, side.horizontal), sideRatio(rounding, view, side.vertical)],
  };
};

const roundVertices = (base: BufferGeometry, rounding: Rounding): BufferGeometry => {
  const source = EffRecord.get(base.attributes, "position").pipe(
    Option.map(({ array }) => array),
    Option.getOrElse(() => new Float32Array()),
  );
  const perSide = source.length / VEC3_SIZE / CUBE_FACES;
  const spots = EffArray.flatMap((side: BoxSide, index) =>
    EffArray.makeBy(perSide, (offset) =>
      roundVertex(rounding, readVec3(source, index * perSide + offset), side),
    ),
  )(BOX_SIDES);
  const { attributes, boundingBox, boundingSphere } = assembleSurface({
    places: EffArray.flatMap(({ place }: RoundedSpot) => place)(spots),
    normals: EffArray.flatMap(({ normal }: RoundedSpot) => normal)(spots),
    uvs: EffArray.flatMap(({ uv }: RoundedSpot) => uv)(spots),
  });
  return { ...base, attributes, boundingBox, boundingSphere };
};

export const roundedBoxGeometry = ({
  depth = WHOLE,
  height = WHOLE,
  radius = DEFAULT_RADIUS,
  segments = DEFAULT_SEGMENTS,
  width = WHOLE,
}: RoundedBoxOptions = {}): BufferGeometry => {
  const steps = segments * TWICE + STEP;
  const base = boxGeometry({
    widthSegments: steps,
    heightSegments: steps,
    depthSegments: steps,
  });
  if (steps === STEP) {
    return base;
  }
  return roundVertices(toNonIndexed(base), {
    size: vec3(width, height, depth),
    radius: Math.min(width * MIDPOINT, height * MIDPOINT, depth * MIDPOINT, radius),
    halfStep: MIDPOINT / steps,
  });
};
