import {
  vec2,
  vec2Add,
  vec2Cross,
  vec2DistanceSq,
  vec2LengthSq,
  vec2Scale,
  vec2Sub,
} from "@effect-three/math/math";
import {
  LAST_OFFSET,
  LONE_ITEM,
  SQUARED,
  TWICE,
  VEC2_SIZE,
  WHOLE,
  Y_OFFSET,
} from "@effect-three/numbers";
import { Array as EffArray, Option } from "effect";

import type { Vec2 } from "#/types.ts";

/** @hime5 effect-three.geometry.bevel.overlap */
const OVERLAP = 1e-10;

/** @hime5 effect-three.geometry.bevel.corner */
interface Corner {
  readonly previous: Vec2;
  readonly point: Vec2;
  readonly next: Vec2;
}

const isOverlapping = (first: Vec2, second: Vec2): boolean => {
  const scale = Math.max(
    Math.abs(first.x),
    Math.abs(first.y),
    Math.abs(second.x),
    Math.abs(second.y),
  );
  return vec2DistanceSq(first, second) <= (OVERLAP * scale) ** SQUARED;
};

export const mergeOverlaps = (ring: readonly Vec2[]): readonly Vec2[] => {
  const kept: Vec2[] = [];
  for (const point of ring) {
    if (!Option.exists(EffArray.last(kept), (last) => isOverlapping(last, point))) {
      kept.push(point);
    }
  }
  const [first = vec2()] = kept;
  const last = kept[kept.length - LAST_OFFSET] ?? first;
  if (kept.length > LONE_ITEM && isOverlapping(last, first)) {
    return kept.slice(WHOLE);
  }
  return kept;
};

const shrink = (value: Vec2, divisor: number): Vec2 => vec2(value.x / divisor, value.y / divisor);

const shiftLeft = (point: Vec2, heading: Vec2): Vec2 => {
  const length = Math.sqrt(vec2LengthSq(heading));
  return vec2(point.x - heading.y / length, point.y + heading.x / length);
};

const cornerPush = ({ previous, point, next }: Corner): Vec2 => {
  const incoming = vec2Sub(point, previous);
  const outgoing = vec2Sub(next, point);
  const start = shiftLeft(previous, incoming);
  const gap = vec2Sub(shiftLeft(next, outgoing), start);
  const along = vec2Cross(gap, outgoing) / vec2Cross(incoming, outgoing);
  const push = vec2Sub(vec2Add(start, vec2Scale(incoming, along)), point);
  const lengthSq = vec2LengthSq(push);
  if (lengthSq <= VEC2_SIZE) {
    return push;
  }
  return shrink(push, Math.sqrt(lengthSq / TWICE));
};

const isStraight = (incoming: Vec2, outgoing: Vec2): boolean => {
  if (Math.abs(incoming.x) > Number.EPSILON) {
    return outgoing.x * Math.sign(incoming.x) > Number.EPSILON;
  }
  return Math.sign(incoming.y) === Math.sign(outgoing.y);
};

const linePush = (incoming: Vec2, outgoing: Vec2): Vec2 => {
  const lengthSq = vec2LengthSq(incoming);
  if (isStraight(incoming, outgoing)) {
    return shrink(vec2(-incoming.y, incoming.x), Math.sqrt(lengthSq));
  }
  return shrink(incoming, Math.sqrt(lengthSq / TWICE));
};

export const pushDirections = (ring: readonly Vec2[]): readonly Vec2[] =>
  EffArray.map((point: Vec2, index) => {
    const previous = ring[(index + ring.length - LAST_OFFSET) % ring.length] ?? point;
    const next = ring[(index + Y_OFFSET) % ring.length] ?? point;
    const incoming = vec2Sub(point, previous);
    const outgoing = vec2Sub(next, point);
    if (Math.abs(vec2Cross(incoming, outgoing)) > Number.EPSILON) {
      return cornerPush({ previous, point, next });
    }
    return linePush(incoming, outgoing);
  })(ring);
