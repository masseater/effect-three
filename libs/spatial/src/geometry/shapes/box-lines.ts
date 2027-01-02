import { MIDPOINT, STEP, WHOLE } from "@effect-three/numbers";
import { Array as EffArray } from "effect";

import type { BufferGeometry } from "#/types.ts";

import { assembleSurface } from "./assemble.ts";

/** @hime5 effect-three.geometry.box-lines.options */
interface BoxLineOptions {
  readonly width?: number;
  readonly height?: number;
  readonly depth?: number;
  readonly widthSegments?: number;
  readonly heightSegments?: number;
  readonly depthSegments?: number;
}

const sliceOffsets = (size: number, segments: number): readonly number[] => {
  const count = Math.floor(segments);
  const offsets: number[] = [];
  let offset = -size * MIDPOINT;
  for (let row = 0; row <= count; row += STEP) {
    offsets.push(offset);
    offset += size / count;
  }
  return offsets;
};

const acrossWidth = (height: number, depth: number, x: number): readonly number[] =>
  [
    [x, -height, -depth, x, height, -depth],
    [x, height, -depth, x, height, depth],
    [x, height, depth, x, -height, depth],
    [x, -height, depth, x, -height, -depth],
  ].flat();

const acrossHeight = (width: number, depth: number, y: number): readonly number[] =>
  [
    [-width, y, -depth, width, y, -depth],
    [width, y, -depth, width, y, depth],
    [width, y, depth, -width, y, depth],
    [-width, y, depth, -width, y, -depth],
  ].flat();

const acrossDepth = (width: number, height: number, zz: number): readonly number[] =>
  [
    [-width, -height, zz, -width, height, zz],
    [-width, height, zz, width, height, zz],
    [width, height, zz, width, -height, zz],
    [width, -height, zz, -width, -height, zz],
  ].flat();

export const boxLineGeometry = ({
  depth = WHOLE,
  depthSegments = WHOLE,
  height = WHOLE,
  heightSegments = WHOLE,
  width = WHOLE,
  widthSegments = WHOLE,
}: BoxLineOptions = {}): BufferGeometry => {
  const halfWidth = width * MIDPOINT;
  const halfHeight = height * MIDPOINT;
  const halfDepth = depth * MIDPOINT;
  const vertices = [
    EffArray.flatMap((x: number) => acrossWidth(halfHeight, halfDepth, x))(
      sliceOffsets(width, widthSegments),
    ),
    EffArray.flatMap((y: number) => acrossHeight(halfWidth, halfDepth, y))(
      sliceOffsets(height, heightSegments),
    ),
    EffArray.flatMap((zz: number) => acrossDepth(halfWidth, halfHeight, zz))(
      sliceOffsets(depth, depthSegments),
    ),
  ].flat();
  return assembleSurface({ places: vertices });
};
