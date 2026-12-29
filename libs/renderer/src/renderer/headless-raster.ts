import {
  EIGHT,
  ELEVEN,
  FIFTEEN,
  FIVE,
  FOUR,
  FOURTEEN,
  HALF,
  NINE,
  ONE,
  SEVEN,
  SIX,
  TEN,
  THIRTEEN,
  THREE,
  TWELVE,
  TWO,
  ZERO,
} from "@effect-three/core/numbers";
import {
  mat3NormalMatrix,
  vec3,
  vec3ApplyMat3,
  vec3ApplyMat4,
  vec3Normalize,
} from "@effect-three/math/math";
import { Number as EffNumber, Option, Predicate } from "effect";

import type { Mat3, Mat4, MaterialDescriptor, TextureDescriptor, Vec2, Vec3 } from "#/types.ts";

import { shadeFragment } from "./headless-shading.ts";
import type { ShadingEnv } from "./headless-shading.ts";
import { multiplyInstanceMatrix } from "./scene-collect.ts";
import type { ExtractedGeometry, SceneDrawItem } from "./scene-utils.ts";

/** @hime5 effect-three.renderer.headless-raster.min-w */
const MIN_CLIP_W = 1e-5;

/** @hime5 effect-three.renderer.headless-raster.min-area */
const MIN_TRI_AREA = 1e-6;

/** @hime5 effect-three.renderer.headless-raster.vertex */
interface ProjectedVertex {
  readonly sx: number;
  readonly sy: number;
  readonly depth: number;
  readonly invW: number;
  readonly world: Vec3;
  readonly normal: Vec3;
  readonly uv: Vec2;
}

/** @hime5 effect-three.renderer.headless-raster.target */
interface RasterTarget {
  readonly width: number;
  readonly height: number;
  readonly linearBuf: Float32Array;
  readonly depthBuf: Float32Array;
  readonly isWebGlDepth: boolean;
  readonly env: ShadingEnv;
  readonly depthOnly?: boolean;
}

/** @hime5 effect-three.renderer.headless-raster.xform */
interface ProjectTransform {
  readonly model: Mat4;
  readonly viewProj: Mat4;
  readonly normalMat: Mat3;
  readonly width: number;
  readonly height: number;
  readonly isWebGlDepth: boolean;
}

/** @hime5 effect-three.renderer.headless-raster.tri-draw */
interface TriangleDrawMeta {
  readonly material: MaterialDescriptor;
  readonly albedoTex: Option.Option<TextureDescriptor>;
}

const normalizeClipDepth = (ndcZ: number, isWebGlDepth: boolean): number => {
  if (isWebGlDepth) {
    return ndcZ * HALF + HALF;
  }
  return ndcZ;
};

const projectClip = (
  world: Vec3,
  vp: Mat4,
  isWebGlDepth: boolean,
): Option.Option<Readonly<{ ndcX: number; ndcY: number; depth: number; invW: number }>> => {
  const cw = vp[THREE] * world.x + vp[SEVEN] * world.y + vp[ELEVEN] * world.zz + vp[FIFTEEN];
  if (cw <= MIN_CLIP_W) {
    return Option.none();
  }
  const invW = ONE / cw;
  const ndcX = (vp[ZERO] * world.x + vp[FOUR] * world.y + vp[EIGHT] * world.zz + vp[TWELVE]) * invW;
  const ndcY = (vp[ONE] * world.x + vp[FIVE] * world.y + vp[NINE] * world.zz + vp[THIRTEEN]) * invW;
  const ndcZ = (vp[TWO] * world.x + vp[SIX] * world.y + vp[TEN] * world.zz + vp[FOURTEEN]) * invW;
  return Option.some({ ndcX, ndcY, depth: normalizeClipDepth(ndcZ, isWebGlDepth), invW });
};

const readAttrVec3 = (data: Float32Array, vertexIndex: number, fallbackZ: number): Vec3 => {
  const offset = vertexIndex * THREE;
  return vec3(data[offset] ?? ZERO, data[offset + ONE] ?? ZERO, data[offset + TWO] ?? fallbackZ);
};

const readAttrVec2 = (data: Float32Array, vertexIndex: number): Vec2 => {
  const offset = vertexIndex * TWO;
  return { x: data[offset] ?? ZERO, y: data[offset + ONE] ?? ZERO };
};

const projectVertex = (
  geom: ExtractedGeometry,
  index: number,
  xform: ProjectTransform,
): Option.Option<ProjectedVertex> => {
  const world = vec3ApplyMat4(readAttrVec3(geom.positions, index, ZERO), xform.model);
  const clip = projectClip(world, xform.viewProj, xform.isWebGlDepth);
  if (Option.isNone(clip)) {
    return Option.none();
  }
  const localNorm = readAttrVec3(geom.normals, index, ONE);
  return Option.some({
    sx: (clip.value.ndcX * HALF + HALF) * xform.width,
    sy: (clip.value.ndcY * HALF + HALF) * xform.height,
    depth: clip.value.depth,
    invW: clip.value.invW,
    world,
    normal: vec3Normalize(vec3ApplyMat3(localNorm, xform.normalMat)),
    uv: readAttrVec2(geom.uvs, index),
  });
};

const edgeFn = (
  first: Readonly<{ sx: number; sy: number }>,
  second: Readonly<{ sx: number; sy: number }>,
  pt: Readonly<{ x: number; y: number }>,
): number =>
  (second.sx - first.sx) * (pt.y - first.sy) - (second.sy - first.sy) * (pt.x - first.sx);

const blendNormalPixel = (
  buf: Float32Array,
  off: number,
  rgba: readonly [number, number, number, number],
): void => {
  const srcA = rgba[THREE];
  const invA = ONE - srcA;
  buf[off] = rgba[ZERO] * srcA + (buf[off] ?? ZERO) * invA;
  buf[off + ONE] = rgba[ONE] * srcA + (buf[off + ONE] ?? ZERO) * invA;
  buf[off + TWO] = rgba[TWO] * srcA + (buf[off + TWO] ?? ZERO) * invA;
  buf[off + THREE] = Math.min(ONE, srcA + (buf[off + THREE] ?? ZERO));
};

const writePixel = (
  target: RasterTarget,
  pixelIdx: number,
  sample: Readonly<{ rgba: readonly [number, number, number, number]; blending: string }>,
): void => {
  const off = pixelIdx * FOUR;
  const { rgba, blending } = sample;
  if (blending === "normal" && rgba[THREE] < ONE) {
    blendNormalPixel(target.linearBuf, off, rgba);
    return;
  }
  target.linearBuf.set(rgba, off);
};

const interpFrag = (
  tri: readonly [ProjectedVertex, ProjectedVertex, ProjectedVertex],
  bary: readonly [number, number, number],
  flipNormal: number,
): Readonly<{ worldPos: Vec3; normal: Vec3; uv: Vec2; depth: number }> => {
  const [v0, v1, v2] = tri;
  const w0 = bary[ZERO] * v0.invW;
  const w1 = bary[ONE] * v1.invW;
  const w2 = bary[TWO] * v2.invW;
  const invSum = ONE / Math.max(MIN_TRI_AREA, w0 + w1 + w2);
  const p0 = w0 * invSum;
  const p1 = w1 * invSum;
  const p2 = w2 * invSum;
  const normal = vec3Normalize(
    vec3(
      (v0.normal.x * p0 + v1.normal.x * p1 + v2.normal.x * p2) * flipNormal,
      (v0.normal.y * p0 + v1.normal.y * p1 + v2.normal.y * p2) * flipNormal,
      (v0.normal.zz * p0 + v1.normal.zz * p1 + v2.normal.zz * p2) * flipNormal,
    ),
  );
  return {
    worldPos: vec3(
      v0.world.x * p0 + v1.world.x * p1 + v2.world.x * p2,
      v0.world.y * p0 + v1.world.y * p1 + v2.world.y * p2,
      v0.world.zz * p0 + v1.world.zz * p1 + v2.world.zz * p2,
    ),
    normal,
    uv: {
      x: v0.uv.x * p0 + v1.uv.x * p1 + v2.uv.x * p2,
      y: v0.uv.y * p0 + v1.uv.y * p1 + v2.uv.y * p2,
    },
    depth: bary[ZERO] * v0.depth + bary[ONE] * v1.depth + bary[TWO] * v2.depth,
  };
};

const commitFragment = (
  interp: Readonly<{ worldPos: Vec3; normal: Vec3; uv: Vec2; depth: number }>,
  pixelIdx: number,
  ctx: Readonly<{ draw: TriangleDrawMeta; target: RasterTarget }>,
): void => {
  if (
    !EffNumber.between(interp.depth, { minimum: ZERO, maximum: ONE }) ||
    (ctx.draw.material.depthTest && interp.depth >= (ctx.target.depthBuf[pixelIdx] ?? ONE))
  ) {
    return;
  }
  if (ctx.target.depthOnly === true) {
    ctx.target.depthBuf[pixelIdx] = interp.depth;
    return;
  }
  const shaded = shadeFragment(
    { ...interp, material: ctx.draw.material, albedoTex: ctx.draw.albedoTex },
    ctx.target.env,
  );
  if (Option.isSome(shaded)) {
    writePixel(ctx.target, pixelIdx, { rgba: shaded.value, blending: ctx.draw.material.blending });
    if (ctx.draw.material.depthWrite) {
      ctx.target.depthBuf[pixelIdx] = interp.depth;
    }
  }
};

const rasterizePixel = (
  tri: readonly [ProjectedVertex, ProjectedVertex, ProjectedVertex],
  pixel: Readonly<{ px: number; py: number; sign: number; invArea: number }>,
  ctx: Readonly<{ draw: TriangleDrawMeta; target: RasterTarget }>,
): void => {
  const pt = { x: pixel.px + HALF, y: pixel.py + HALF };
  const e0 = edgeFn(tri[ONE], tri[TWO], pt) * pixel.sign;
  const e1 = edgeFn(tri[TWO], tri[ZERO], pt) * pixel.sign;
  const e2 = edgeFn(tri[ZERO], tri[ONE], pt) * pixel.sign;
  if (e0 < ZERO || e1 < ZERO || e2 < ZERO) {
    return;
  }
  const interp = interpFrag(
    tri,
    [e0 * pixel.invArea, e1 * pixel.invArea, e2 * pixel.invArea],
    pixel.sign,
  );
  commitFragment(interp, pixel.py * ctx.target.width + pixel.px, ctx);
};

const triBounds = (
  tri: readonly [ProjectedVertex, ProjectedVertex, ProjectedVertex],
  target: RasterTarget,
): Readonly<{ minX: number; maxX: number; minY: number; maxY: number }> => ({
  minX: Math.max(ZERO, Math.floor(Math.min(tri[ZERO].sx, tri[ONE].sx, tri[TWO].sx))),
  maxX: Math.min(target.width - ONE, Math.ceil(Math.max(tri[ZERO].sx, tri[ONE].sx, tri[TWO].sx))),
  minY: Math.max(ZERO, Math.floor(Math.min(tri[ZERO].sy, tri[ONE].sy, tri[TWO].sy))),
  maxY: Math.min(target.height - ONE, Math.ceil(Math.max(tri[ZERO].sy, tri[ONE].sy, tri[TWO].sy))),
});

const triangleSign = (area: number, side: MaterialDescriptor["side"]): Option.Option<number> => {
  if (Math.abs(area) < MIN_TRI_AREA) {
    return Option.none();
  }
  if ((side === "front" && area < ZERO) || (side === "back" && area > ZERO)) {
    return Option.none();
  }
  if (area < ZERO) {
    return Option.some(-ONE);
  }
  return Option.some(ONE);
};

const rasterizeTriangle = (
  tri: readonly [ProjectedVertex, ProjectedVertex, ProjectedVertex],
  draw: TriangleDrawMeta,
  target: RasterTarget,
): void => {
  const area = edgeFn(tri[ZERO], tri[ONE], { x: tri[TWO].sx, y: tri[TWO].sy });
  const signOpt = triangleSign(area, draw.material.side);
  if (Option.isNone(signOpt)) {
    return;
  }
  const invArea = ONE / Math.abs(area);
  const bounds = triBounds(tri, target);
  for (let py = bounds.minY; py <= bounds.maxY; py += ONE) {
    for (let px = bounds.minX; px <= bounds.maxX; px += ONE) {
      rasterizePixel(tri, { px, py, sign: signOpt.value, invArea }, { draw, target });
    }
  }
};

const projectVertAt = (
  geom: ExtractedGeometry,
  indexPos: number,
  xform: ProjectTransform,
): Option.Option<ProjectedVertex> => {
  const vertIdx = geom.indices[indexPos];
  if (Predicate.isUndefined(vertIdx)) {
    return Option.none();
  }
  return projectVertex(geom, vertIdx, xform);
};

const projectTriAt = (
  geom: ExtractedGeometry,
  idx: number,
  xform: ProjectTransform,
): Option.Option<readonly [ProjectedVertex, ProjectedVertex, ProjectedVertex]> => {
  const p0 = projectVertAt(geom, idx, xform);
  const p1 = projectVertAt(geom, idx + ONE, xform);
  const p2 = projectVertAt(geom, idx + TWO, xform);
  if (Option.isNone(p0) || Option.isNone(p1) || Option.isNone(p2)) {
    return Option.none();
  }
  return Option.some([p0.value, p1.value, p2.value]);
};

const resolveDrawIndexCount = (item: SceneDrawItem, geom: ExtractedGeometry): number => {
  if (item.hasExplicitRange) {
    return EffNumber.clamp(geom.indexCount - item.indexStart, {
      minimum: ZERO,
      maximum: item.indexCount,
    });
  }
  return geom.indexCount;
};

const writeLinePixel = (
  coord: Readonly<{ x: number; y: number }>,
  draw: TriangleDrawMeta,
  target: RasterTarget,
): void => {
  if (coord.x < ZERO || coord.x >= target.width || coord.y < ZERO || coord.y >= target.height) {
    return;
  }
  const off = (coord.y * target.width + coord.x) * FOUR;
  target.linearBuf.set(
    [
      draw.material.color.red,
      draw.material.color.green,
      draw.material.color.blue,
      draw.material.opacity,
    ],
    off,
  );
};

const rasterizeLineSegment = (
  ends: readonly [ProjectedVertex, ProjectedVertex],
  draw: TriangleDrawMeta,
  target: RasterTarget,
): void => {
  const [first, second] = ends;
  const dx = second.sx - first.sx;
  const dy = second.sy - first.sy;
  const span = Math.max(Math.abs(dx), Math.abs(dy));
  const steps = Math.max(ONE, Math.ceil(span));
  for (let step = ZERO; step <= steps; step += ONE) {
    const frac = step / steps;
    const px = Math.round(first.sx + dx * frac);
    const py = Math.round(first.sy + dy * frac);
    writeLinePixel({ x: px, y: py }, draw, target);
  }
};

const rasterizeLineRange = (
  geom: ExtractedGeometry,
  range: Readonly<{ start: number; end: number }>,
  spec: Readonly<{ xform: ProjectTransform; draw: TriangleDrawMeta; target: RasterTarget }>,
): number => {
  let lines = ZERO;
  for (let idx = range.start; idx + ONE < range.end; idx += TWO) {
    const p0 = projectVertAt(geom, idx, spec.xform);
    const p1 = projectVertAt(geom, idx + ONE, spec.xform);
    if (Option.isSome(p0) && Option.isSome(p1)) {
      rasterizeLineSegment([p0.value, p1.value], spec.draw, spec.target);
      lines += ONE;
    }
  }
  return lines;
};

const rasterizeSingleRange = (
  geom: ExtractedGeometry,
  range: Readonly<{ start: number; count: number; topology: SceneDrawItem["topology"] }>,
  spec: Readonly<{ xform: ProjectTransform; draw: TriangleDrawMeta; target: RasterTarget }>,
): number => {
  const end = range.start + range.count;
  if (range.topology === "line-list") {
    return rasterizeLineRange(geom, { start: range.start, end }, spec);
  }
  let triangles = ZERO;
  for (let idx = range.start; idx + TWO < end; idx += THREE) {
    const tri = projectTriAt(geom, idx, spec.xform);
    if (Option.isSome(tri)) {
      rasterizeTriangle(tri.value, spec.draw, spec.target);
      triangles += ONE;
    }
  }
  return triangles;
};

const buildProjectTransform = (
  model: Mat4,
  viewProj: Mat4,
  target: RasterTarget,
): ProjectTransform => ({
  model,
  viewProj,
  normalMat: mat3NormalMatrix(model),
  width: target.width,
  height: target.height,
  isWebGlDepth: target.isWebGlDepth,
});

const rasterizeForModel = (
  item: SceneDrawItem,
  geom: ExtractedGeometry,
  spec: Readonly<{ model: Mat4; viewProj: Mat4; draw: TriangleDrawMeta; target: RasterTarget }>,
): number => {
  const xform = buildProjectTransform(spec.model, spec.viewProj, spec.target);
  if (Predicate.isNotUndefined(item.multiRanges) && item.multiRanges.length > ZERO) {
    let total = ZERO;
    for (const slice of item.multiRanges) {
      const cnt = EffNumber.clamp(geom.indexCount - slice.start, {
        minimum: ZERO,
        maximum: slice.count,
      });
      total += rasterizeSingleRange(
        geom,
        { start: slice.start, count: cnt, topology: item.topology },
        {
          xform,
          draw: spec.draw,
          target: spec.target,
        },
      );
    }
    return total;
  }
  const count = resolveDrawIndexCount(item, geom);
  return rasterizeSingleRange(
    geom,
    { start: item.indexStart, count, topology: item.topology },
    {
      xform,
      draw: spec.draw,
      target: spec.target,
    },
  );
};

export const rasterizeDrawItem = (
  item: SceneDrawItem,
  geom: ExtractedGeometry,
  ctx: Readonly<{
    viewProj: Mat4;
    albedoTex: Option.Option<TextureDescriptor>;
    target: RasterTarget;
  }>,
): number => {
  const draw: TriangleDrawMeta = { material: item.material, albedoTex: ctx.albedoTex };
  if (Predicate.isNotUndefined(item.instanceMatrices) && item.instanceCount > ZERO) {
    let total = ZERO;
    for (let inst = ZERO; inst < item.instanceCount; inst += ONE) {
      const model = multiplyInstanceMatrix(item.modelMatrix, item.instanceMatrices, inst);
      total += rasterizeForModel(item, geom, {
        model,
        viewProj: ctx.viewProj,
        draw,
        target: ctx.target,
      });
    }
    return total;
  }
  return rasterizeForModel(item, geom, {
    model: item.modelMatrix,
    viewProj: ctx.viewProj,
    draw,
    target: ctx.target,
  });
};
