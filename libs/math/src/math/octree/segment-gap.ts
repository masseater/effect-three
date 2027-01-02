import { MIDPOINT, NOTHING, WHOLE } from "@effect-three/numbers";

import type { Line3 } from "#/math/bounds.ts";
import { clamp } from "#/math/utils.ts";
import { vec3Add, vec3Dot, vec3Scale, vec3Sub } from "#/math/vec3.ts";
import type { Vec3 } from "#/types.ts";

/** @hime5 effect-three.math.octree.parallel-limit */
const PARALLEL_LIMIT = 1e-10;

/** @hime5 effect-three.math.octree.segment-gap */
interface SegmentGap {
  readonly own: Vec3;
  readonly other: Vec3;
}

/** @hime5 effect-three.math.octree.segment-dots */
interface SegmentDots {
  readonly cross: number;
  readonly ownSquare: number;
  readonly otherSquare: number;
  readonly otherLead: number;
  readonly ownLead: number;
}

/** @hime5 effect-three.math.octree.segment-ratios */
interface SegmentRatios {
  readonly own: number;
  readonly other: number;
}

const ownRatio = ({ cross, otherLead, otherSquare, ownLead, ownSquare }: SegmentDots): number => {
  const divisor = ownSquare * otherSquare - cross * cross;
  if (Math.abs(divisor) >= PARALLEL_LIMIT) {
    return clamp((ownLead * otherSquare - otherLead * cross) / divisor, NOTHING, WHOLE);
  }
  const first = Math.abs(-otherLead / otherSquare - MIDPOINT);
  const last = Math.abs((cross - otherLead) / otherSquare - MIDPOINT);
  return Number(first >= last);
};

const settle = (dots: SegmentDots): SegmentRatios => {
  const own = ownRatio(dots);
  const free = (own * dots.cross - dots.otherLead) / dots.otherSquare;
  const other = clamp(free, NOTHING, WHOLE);
  if (other === free || dots.ownSquare <= PARALLEL_LIMIT) {
    return { own, other };
  }
  return {
    own: clamp((other * dots.cross + dots.ownLead) / dots.ownSquare, NOTHING, WHOLE),
    other,
  };
};

export const closestBetweenSegments = (own: Line3, other: Line3): SegmentGap => {
  const ownSpan = vec3Sub(own.end, own.start);
  const otherSpan = vec3Sub(other.end, other.start);
  const lead = vec3Sub(other.start, own.start);
  const ratios = settle({
    cross: vec3Dot(ownSpan, otherSpan),
    ownSquare: vec3Dot(ownSpan, ownSpan),
    otherSquare: vec3Dot(otherSpan, otherSpan),
    otherLead: vec3Dot(otherSpan, lead),
    ownLead: vec3Dot(ownSpan, lead),
  });
  return {
    own: vec3Add(vec3Scale(ownSpan, ratios.own), own.start),
    other: vec3Add(vec3Scale(otherSpan, ratios.other), other.start),
  };
};
