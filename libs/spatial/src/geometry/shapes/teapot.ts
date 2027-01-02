import { vec3Equals } from "@effect-three/math/math";
import {
  BOX_CORNERS,
  CUBE_FACES,
  FLIPPED,
  MIDPOINT,
  NOTHING,
  STEP,
  VEC3_SIZE,
  WHOLE,
} from "@effect-three/numbers";
import { Array as EffArray, pipe } from "effect";

import { readVec3 } from "#/geometry/mesh-helpers.ts";
import type { BufferGeometry } from "#/types.ts";

import { assembleSurface } from "./assemble.ts";
import { solvePatch, spotOn } from "./teapot-surface.ts";
import type { TeapotStretch } from "./teapot-surface.ts";

/** @hime5 effect-three.geometry.teapot.options */
interface TeapotOptions {
  readonly size?: number;
  readonly segments?: number;
  readonly hasBottom?: boolean;
  readonly hasLid?: boolean;
  readonly hasBody?: boolean;
  readonly isLidFitted?: boolean;
  readonly isBlinn?: boolean;
}

/** @hime5 effect-three.geometry.teapot.shape */
const TEAPOT = {
  size: 50,
  segments: 10,
  fewestSegments: 2,
  blinnScale: 1.3,
  height: 3.15,
  lidScale: 1.077,
  firstLid: 20,
  firstBottom: 28,
  patches: 32,
} as const;

/** @hime5 effect-three.geometry.teapot.plan */
interface TeapotPlan {
  readonly segments: number;
  readonly halfHeight: number;
  readonly scale: number;
  readonly lid: TeapotStretch;
  readonly rest: TeapotStretch;
}

/** @hime5 effect-three.geometry.teapot.cell-half */
type CellHalf = readonly [number, number, number];

const pick = <Value>(isFirst: boolean, first: Value, second: Value): Value => {
  if (isFirst) {
    return first;
  }
  return second;
};

const planTeapot = ({
  isBlinn = true,
  isLidFitted = true,
  segments = TEAPOT.segments,
  size = TEAPOT.size,
}: TeapotOptions): TeapotPlan => {
  const upright = pick<number>(isBlinn, WHOLE, TEAPOT.blinnScale);
  const halfHeight = TEAPOT.height * upright * MIDPOINT;
  return {
    segments: Math.max(TEAPOT.fewestSegments, Math.floor(segments)),
    halfHeight,
    scale: size / halfHeight,
    lid: { flat: pick<number>(isLidFitted, TEAPOT.lidScale, WHOLE), upright },
    rest: { flat: WHOLE, upright },
  };
};

const isLid = (patch: number): boolean => patch >= TEAPOT.firstLid && patch < TEAPOT.firstBottom;

const chosenPatches = ({
  hasBody = true,
  hasBottom = true,
  hasLid = true,
}: TeapotOptions): readonly number[] =>
  pipe(
    EffArray.makeBy(TEAPOT.patches, (patch) => patch),
    EffArray.filter((patch) => {
      if (patch >= TEAPOT.firstBottom) {
        return hasBottom;
      }
      return pick(isLid(patch), hasLid, hasBody);
    }),
  );

const settleSpot = (
  { halfHeight, scale }: TeapotPlan,
  { normal, place }: ReturnType<typeof spotOn>,
): readonly number[] => {
  const spot = [scale * place.x, scale * (place.zz - halfHeight), -scale * place.y];
  if (place.x === NOTHING && place.y === NOTHING) {
    return [...spot, NOTHING, pick(place.zz > halfHeight, WHOLE, FLIPPED), NOTHING];
  }
  return [...spot, normal.x, normal.zz, -normal.y];
};

const patchSpots = (plan: TeapotPlan, patch: number): readonly number[] => {
  const solved = solvePatch(patch, pick(isLid(patch), plan.lid, plan.rest));
  const ratios = EffArray.makeBy(plan.segments + STEP, (step) => step / plan.segments);
  return EffArray.flatMap((down: number) =>
    EffArray.flatMap((across: number) => [
      ...settleSpot(plan, spotOn(solved, down, across)),
      WHOLE - across,
      WHOLE - down,
    ])(ratios),
  )(ratios);
};

const cellTriangles = (corner: number, stride: number): readonly CellHalf[] => [
  [corner, corner + STEP, corner + STEP + stride],
  [corner, corner + STEP + stride, corner + stride],
];

const isSolid =
  (positions: Float32Array) =>
  ([first, second, third]: CellHalf): boolean => {
    const near = readVec3(positions, first);
    const next = readVec3(positions, second);
    const last = readVec3(positions, third);
    return !vec3Equals(near, next) && !vec3Equals(near, last) && !vec3Equals(next, last);
  };

const teapotIndices = (positions: Float32Array, segments: number): readonly number[] => {
  const stride = segments + STEP;
  const indices: number[] = [];
  const hasArea = isSolid(positions);
  for (let corner = 0; corner + stride < positions.length / VEC3_SIZE; corner += STEP) {
    const row = Math.floor(corner / stride) % stride;
    if (corner % stride < segments && row < segments) {
      indices.push(...pipe(cellTriangles(corner, stride), EffArray.filter(hasArea)).flat());
    }
  }
  return indices;
};

const columnsOf = (
  spots: readonly (readonly number[])[],
  first: number,
  end: number,
): readonly number[] =>
  EffArray.flatMap((spot: readonly number[]) => spot.slice(first, end))(spots);

export const teapotGeometry = (options: TeapotOptions = {}): BufferGeometry => {
  const plan = planTeapot(options);
  const patches = chosenPatches(options);
  const spots = EffArray.chunksOf(BOX_CORNERS)(
    EffArray.flatMap((patch: number) => patchSpots(plan, patch))(patches),
  );
  const positions = new Float32Array(columnsOf(spots, NOTHING, VEC3_SIZE));
  return assembleSurface({
    places: positions,
    normals: columnsOf(spots, VEC3_SIZE, CUBE_FACES),
    uvs: columnsOf(spots, CUBE_FACES, BOX_CORNERS),
    corners: teapotIndices(positions, plan.segments),
  });
};
