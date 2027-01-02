import { HALF, ONE, TWO, TWO_PI, ZERO } from "@effect-three/core/numbers";
import { quadraticBezierCurve3 } from "@effect-three/math/curves";
import {
  clamp,
  vec2,
  vec3,
  vec3Add,
  vec3Cross,
  vec3Normalize,
  vec3Scale,
  vec3Sub,
} from "@effect-three/math/math";
import { Array as EffArray, Predicate } from "effect";

import type { BufferGeometry, Vec2, Vec3 } from "#/types.ts";

import { gridIndices, gridVertices, patchGeometry, splitQuad } from "./surface.ts";

/** @hime5 effect-three.geometry.sweeps.lathe-defaults */
const LATHE = { segments: 12, phiStart: 0, phiLength: TWO_PI };

/** @hime5 effect-three.geometry.sweeps.lathe-outline */
const LATHE_OUTLINE: readonly Vec2[] = [vec2(ZERO, -HALF), vec2(HALF, ZERO), vec2(ZERO, HALF)];

/** @hime5 effect-three.geometry.sweeps.tube-defaults */
const TUBE = { tubularSegments: 64, radius: 1, radialSegments: 8, closed: false };

/** @hime5 effect-three.geometry.sweeps.tube-path */
const TUBE_PATH = quadraticBezierCurve3(vec3(-ONE, -ONE), vec3(-ONE, ONE), vec3(ONE, ONE));

/** @hime5 effect-three.geometry.sweeps.knot-defaults */
const KNOT = {
  radius: 1,
  tube: 0.4,
  tubularSegments: 64,
  radialSegments: 8,
  windP: 2,
  windQ: 3,
};

/** @hime5 effect-three.geometry.sweeps.knot-step */
const KNOT_STEP = 0.01;

/** @hime5 effect-three.geometry.sweeps.section */
interface CrossSection {
  readonly center: Vec3;
  readonly normal: Vec3;
  readonly binormal: Vec3;
}

const sideNormals = (outline: readonly Vec2[]): readonly Vec3[] =>
  EffArray.zipWith(outline, outline.slice(ONE), (from, to) => vec3(to.y - from.y, from.x - to.x));

const outlineNormals = (outline: readonly Vec2[]): readonly Vec3[] => {
  const sides = sideNormals(outline);
  return EffArray.map((_point: Vec2, index) =>
    vec3Normalize(vec3Add(sides[index - ONE] ?? vec3(), sides[index] ?? vec3())),
  )(outline);
};

export const latheGeometry = (
  outline: readonly Vec2[] = LATHE_OUTLINE,
  options: Readonly<Partial<typeof LATHE>> = {},
): BufferGeometry => {
  const lathe = { ...LATHE, ...options };
  const sweep = clamp(lathe.phiLength, ZERO, TWO_PI);
  const normals = outlineNormals(outline);
  const grid = { rows: Math.floor(lathe.segments), columns: outline.length - ONE };
  const vertices = gridVertices(grid, (row, column) => {
    const angle = lathe.phiStart + (row / grid.rows) * sweep;
    const turn = (point: Vec2): Vec3 =>
      vec3(point.x * Math.sin(angle), point.y, point.x * Math.cos(angle));
    return {
      position: turn(outline[column] ?? vec2()),
      normal: turn(normals[column] ?? vec2()),
      uv: vec2(row / grid.rows, column / grid.columns),
    };
  });
  const indices = gridIndices(grid, ([near, far, farNext, nearNext]) => [
    near,
    far,
    nearNext,
    farNext,
    nearNext,
    far,
  ]);
  return patchGeometry({ vertices, indices });
};

const sweepSections = (
  sections: readonly CrossSection[],
  radius: number,
  radialSegments: number,
): BufferGeometry => {
  const grid = { rows: sections.length - ONE, columns: radialSegments };
  const vertices = gridVertices(grid, (row, column) => {
    const { center = vec3(), normal: outward = vec3(), binormal = vec3() } = sections[row] ?? {};
    const angle = (column / grid.columns) * TWO_PI;
    const across = vec3Scale(outward, -Math.cos(angle));
    const along = vec3Scale(binormal, Math.sin(angle));
    const normal = vec3Normalize(vec3Add(across, along));
    return {
      position: vec3Add(center, vec3Scale(normal, radius)),
      normal,
      uv: vec2(row / grid.rows, column / grid.columns),
    };
  });
  return patchGeometry({ vertices, indices: gridIndices(grid, splitQuad) });
};

const openSections = (
  path: typeof TUBE_PATH,
  segments: number,
  closed: boolean,
): readonly CrossSection[] => {
  const { normals, binormals } = path.computeFrenetFrames(segments, closed);
  return EffArray.map(
    EffArray.zip(normals, binormals),
    ([normal, binormal], index): CrossSection => ({
      center: path.getPointAt(index / segments),
      normal,
      binormal,
    }),
  );
};

export const tubeGeometry = (
  path: typeof TUBE_PATH = TUBE_PATH,
  options: Readonly<Partial<typeof TUBE>> = {},
): BufferGeometry => {
  const { closed, radialSegments, radius, tubularSegments } = { ...TUBE, ...options };
  const sections = openSections(path, tubularSegments, closed);
  const [first] = sections;
  if (closed && Predicate.isNotUndefined(first)) {
    return sweepSections([...sections.slice(ZERO, tubularSegments), first], radius, radialSegments);
  }
  return sweepSections(sections, radius, radialSegments);
};

const knotPoint = ({ radius, windP, windQ }: Readonly<typeof KNOT>, angle: number): Vec3 => {
  const winding = (windQ / windP) * angle;
  const reach = radius * (TWO + Math.cos(winding)) * HALF;
  return vec3(reach * Math.cos(angle), reach * Math.sin(angle), radius * Math.sin(winding) * HALF);
};

const knotSection = (knot: Readonly<typeof KNOT>, angle: number): CrossSection => {
  const center = knotPoint(knot, angle);
  const ahead = knotPoint(knot, angle + KNOT_STEP);
  const tangent = vec3Sub(ahead, center);
  const binormal = vec3Cross(tangent, vec3Add(ahead, center));
  return {
    center,
    normal: vec3Normalize(vec3Cross(binormal, tangent)),
    binormal: vec3Normalize(binormal),
  };
};

export const torusKnotGeometry = (options: Readonly<Partial<typeof KNOT>> = {}): BufferGeometry => {
  const knot = { ...KNOT, ...options };
  const segments = Math.floor(knot.tubularSegments);
  const sections = EffArray.makeBy(segments + ONE, (index) =>
    knotSection(knot, (index / segments) * knot.windP * TWO_PI),
  );
  return sweepSections(sections, knot.tube, Math.floor(knot.radialSegments));
};
