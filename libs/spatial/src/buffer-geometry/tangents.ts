import {
  vec3,
  vec3Add,
  vec3Cross,
  vec3Dot,
  vec3LengthSq,
  vec3Normalize,
  vec3Scale,
  vec3Sub,
} from "@effect-three/math/math";
import {
  FLIPPED,
  NOTHING,
  NO_ITEMS,
  STEP,
  VEC3_SIZE,
  VEC4_SIZE,
  WHOLE,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Option } from "effect";

import type { AttributeView } from "#/buffers/index.ts";
import type { Vec3 } from "#/math-types.ts";

import { matchingAttribute, readXyz } from "./attribute-slots.ts";
import type { Triangle } from "./attribute-slots.ts";
import type { GeometryView } from "./contract.ts";

/** @hime5 effect-three.buffer-geometry.steep-normal */
const STEEP_NORMAL = 0.9;

/** @hime5 effect-three.buffer-geometry.tangent-sources */
interface TangentSources {
  readonly index: AttributeView;
  readonly position: AttributeView;
  readonly normal: AttributeView;
  readonly uv: AttributeView;
}

/** @hime5 effect-three.buffer-geometry.surface-directions */
interface SurfaceDirections {
  readonly along: Vec3;
  readonly across: Vec3;
}

/** @hime5 effect-three.buffer-geometry.uv-step */
interface UvStep {
  readonly along: number;
  readonly up: number;
}

const uvStep = (uv: AttributeView, from: number, to: number): UvStep => ({
  along: uv.getX(to) - uv.getX(from),
  up: uv.getY(to) - uv.getY(from),
});

const blend = (
  first: Readonly<{ edge: Vec3; weight: number }>,
  second: Readonly<{ edge: Vec3; weight: number }>,
  share: number,
): Vec3 => {
  const sum = vec3Add(vec3Scale(first.edge, first.weight), vec3Scale(second.edge, second.weight));
  return vec3Scale(sum, share);
};

const triangleDirections = (
  { position, uv }: TangentSources,
  [first, second, third]: Triangle,
): SurfaceDirections => {
  const origin = readXyz(position, first);
  const edgeB = vec3Sub(readXyz(position, second), origin);
  const edgeC = vec3Sub(readXyz(position, third), origin);
  const stepB = uvStep(uv, first, second);
  const stepC = uvStep(uv, first, third);
  const share = WHOLE / (stepB.along * stepC.up - stepC.along * stepB.up);
  if (!Number.isFinite(share)) {
    return { along: vec3(), across: vec3() };
  }
  return {
    along: blend({ edge: edgeB, weight: stepC.up }, { edge: edgeC, weight: -stepB.up }, share),
    across: blend(
      { edge: edgeC, weight: stepB.along },
      { edge: edgeB, weight: -stepC.along },
      share,
    ),
  };
};

const fallbackTangent = (normal: Vec3): Vec3 => {
  if (Math.abs(normal.x) < STEEP_NORMAL) {
    return vec3Normalize(vec3Cross(normal, vec3(WHOLE, NOTHING, NOTHING)));
  }
  return vec3Normalize(vec3Cross(normal, vec3(NOTHING, WHOLE, NOTHING)));
};

const tangentFor = (
  normal: Vec3,
  { along, across }: SurfaceDirections,
): readonly [number, number, number, number] => {
  const lean = vec3Scale(normal, vec3Dot(normal, along));
  let tangent = vec3Normalize(vec3Sub(along, lean));
  if (vec3LengthSq(tangent) === NOTHING) {
    tangent = fallbackTangent(normal);
  }
  let side = 1;
  if (vec3Dot(vec3Cross(normal, along), across) < NOTHING) {
    side = FLIPPED;
  }
  return [tangent.x, tangent.y, tangent.zz, side];
};

const trianglesOf = ({ groups }: GeometryView, index: AttributeView): readonly Triangle[] => {
  let spans: GeometryView["groups"] = [{ start: 0, count: index.count, materialIndex: 0 }];
  if (groups.length > NO_ITEMS) {
    spans = groups;
  }
  const triangles: Triangle[] = [];
  for (const { start, count } of spans) {
    const end = Math.min(index.count, start + count);
    for (let at = start; at < end; at += VEC3_SIZE) {
      triangles.push([index.getX(at), index.getX(at + STEP), index.getX(at + Z_OFFSET)]);
    }
  }
  return triangles;
};

const collectDirections = (
  geometry: GeometryView,
  sources: TangentSources,
): ReadonlyMap<number, SurfaceDirections> => {
  const known = new Map<number, SurfaceDirections>();
  for (const corners of trianglesOf(geometry, sources.index)) {
    const change = triangleDirections(sources, corners);
    for (const corner of corners) {
      const sum = known.get(corner) ?? { along: vec3(), across: vec3() };
      known.set(corner, {
        along: vec3Add(sum.along, change.along),
        across: vec3Add(sum.across, change.across),
      });
    }
  }
  return known;
};

export const addTangents = (geometry: GeometryView): GeometryView => {
  const found = Option.all({
    index: geometry.index,
    position: geometry.getAttribute("position"),
    normal: geometry.getAttribute("normal"),
    uv: geometry.getAttribute("uv"),
  });
  if (Option.isNone(found)) {
    return geometry;
  }
  const { position, normal } = found.value;
  const shape = { count: position.count, itemSize: VEC4_SIZE };
  const tangents = matchingAttribute(geometry, "tangent", shape);
  for (const [vertex, directions] of collectDirections(geometry, found.value)) {
    tangents.setXYZW(vertex, tangentFor(readXyz(normal, vertex), directions));
  }
  return geometry;
};
