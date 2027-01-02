import { isClockWise, triangulateShape } from "@effect-three/math/curves";
import {
  box2FromPoints,
  vec2,
  vec3,
  vec3Add,
  vec3Cross,
  vec3Dot,
  vec3Negate,
  vec3Normalize,
  vec3Scale,
  vec3Sub,
} from "@effect-three/math/math";
import { NOTHING, STEP, WHOLE } from "@effect-three/numbers";
import { Array as EffArray } from "effect";

import type { Vec2, Vec3 } from "#/types.ts";

/** @hime5 effect-three.geometry.loft.steep-limit */
const STEEP_LIMIT = 0.9;

/** @hime5 effect-three.geometry.loft.cap */
interface LoftCap {
  readonly points: readonly Vec3[];
  readonly uvs: readonly number[];
  readonly indices: readonly number[];
}

const centerOf = (section: readonly Vec3[]): Vec3 => {
  let sum = vec3();
  for (const point of section) {
    sum = vec3Add(sum, point);
  }
  return vec3Scale(sum, WHOLE / section.length);
};

const sectionNormal = (section: readonly Vec3[]): Vec3 => {
  let sum = vec3();
  for (const [index, own] of section.entries()) {
    const next = section[(index + STEP) % section.length] ?? own;
    sum = vec3Add(
      sum,
      vec3(
        (own.y - next.y) * (own.zz + next.zz),
        (own.zz - next.zz) * (own.x + next.x),
        (own.x - next.x) * (own.y + next.y),
      ),
    );
  }
  return vec3Normalize(sum);
};

const outwardNormal = (section: readonly Vec3[], neighbor: readonly Vec3[]): Vec3 => {
  const normal = sectionNormal(section);
  const inward = vec3Sub(centerOf(neighbor), centerOf(section));
  if (vec3Dot(normal, inward) > NOTHING) {
    return vec3Negate(normal);
  }
  return normal;
};

const sideAxis = (normal: Vec3): Vec3 => {
  if (Math.abs(normal.x) > STEEP_LIMIT) {
    return vec3(NOTHING, WHOLE, NOTHING);
  }
  return vec3(WHOLE, NOTHING, NOTHING);
};

const flattenSection = (section: readonly Vec3[], normal: Vec3): readonly Vec2[] => {
  const center = centerOf(section);
  const upright = vec3Normalize(vec3Cross(normal, sideAxis(normal)));
  const across = vec3Cross(upright, normal);
  return EffArray.map((point: Vec3) => {
    const offset = vec3Sub(point, center);
    return vec2(vec3Dot(offset, across), vec3Dot(offset, upright));
  })(section);
};

const contourUvs = (contour: readonly Vec2[]): readonly number[] => {
  const { max, min } = box2FromPoints(contour);
  const width = Math.max(max.x - min.x, Number.EPSILON);
  const height = Math.max(max.y - min.y, Number.EPSILON);
  return EffArray.flatMap(({ x, y }: Vec2) => [(x - min.x) / width, (y - min.y) / height])(contour);
};

export const loftCap = (section: readonly Vec3[], neighbor: readonly Vec3[]): LoftCap => {
  const contour = flattenSection(section, outwardNormal(section, neighbor));
  if (isClockWise(contour)) {
    const turned = EffArray.reverse(contour);
    return {
      points: EffArray.reverse(section),
      uvs: contourUvs(turned),
      indices: triangulateShape(turned).flat(),
    };
  }
  return {
    points: section,
    uvs: contourUvs(contour),
    indices: triangulateShape(contour).flat(),
  };
};
