import {
  mat3NormalMatrix,
  vec3,
  vec3ApplyMat3,
  vec3ApplyMat4,
  vec3Normalize,
} from "@effect-three/math/math";
import {
  COLUMN_W_ROW_W,
  COLUMN_W_ROW_X,
  COLUMN_W_ROW_Y,
  COLUMN_W_ROW_Z,
  COLUMN_Y_ROW_W,
  COLUMN_Y_ROW_X,
  COLUMN_Y_ROW_Y,
  COLUMN_Y_ROW_Z,
  COLUMN_Z_ROW_W,
  COLUMN_Z_ROW_X,
  COLUMN_Z_ROW_Y,
  COLUMN_Z_ROW_Z,
  LAST_OFFSET,
  MIDPOINT,
  NOTHING,
  NO_ITEMS,
  STEP,
  TWICE,
  VEC3_SIZE,
  WHOLE,
  W_OFFSET,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Number as EffNumber, Option, Predicate } from "effect";

import type { Vec3 } from "#/renderer/contract.ts";
import { isMirrored, isUncut } from "#/renderer/scene-collect/index.ts";
import type { ExtractedGeometry } from "#/renderer/scene-collect/index.ts";
import { multiplyInstanceMatrix } from "#/renderer/scene-input/index.ts";
import type { SceneDrawItem } from "#/renderer/scene-input/index.ts";
import type { Mat3, Mat4, MaterialDescriptor, TextureDescriptor } from "#/types.ts";

import type { Vec2 } from "./contract.ts";
import {
  edgeFn,
  normalizeClipDepth,
  passesDepthTest,
  rasterizeLineRange,
  writeShadedFragment,
} from "./headless-line-raster.ts";
import { shadeFragment } from "./headless-shading.ts";
import type { ShadingEnv } from "./headless-shading.ts";

export {
  clampPixelRegion,
  collectSceneDrawItems,
  countDrawItemInstances,
  resolveAlbedoTexture,
} from "#/renderer/scene-collect/index.ts";
export { drawnGeometry } from "./drawn-geometry.ts";
export { cutFrame, withCubeDepthFace, withCubeFace } from "./frame-cut.ts";
export type { CubeTarget } from "./frame-cut.ts";
export { faceCamera } from "./headless-sprite.ts";
export type {
  CubeFaceWrite,
  FrameCopyTexture,
  PixelReadRegion,
  SceneDrawItem,
} from "#/renderer/scene-input/index.ts";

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

/** @hime5 effect-three.renderer.headless-raster.tsl-eval */
export type HeadlessTslFragmentEval = (
  frag: Readonly<{
    px: number;
    py: number;
    width: number;
    height: number;
    worldPos: Vec3;
    normal: Vec3;
    uv: Vec2;
  }>,
) => readonly [number, number, number, number];

/** @hime5 effect-three.renderer.headless-raster.tri-draw */
interface TriangleDrawMeta {
  readonly material: MaterialDescriptor;
  readonly winding: number;
  readonly clipping: SceneDrawItem["clipping"];
  readonly albedoTex: Option.Option<TextureDescriptor>;
  readonly evalTslFragment?: HeadlessTslFragmentEval;
}

const projectClip = (
  world: Vec3,
  vp: Mat4,
  isWebGlDepth: boolean,
): Option.Option<Readonly<{ ndcX: number; ndcY: number; depth: number; invW: number }>> => {
  const cw =
    vp[W_OFFSET] * world.x +
    vp[COLUMN_Y_ROW_W] * world.y +
    vp[COLUMN_Z_ROW_W] * world.zz +
    vp[COLUMN_W_ROW_W];
  if (cw <= MIN_CLIP_W) {
    return Option.none();
  }
  const invW = WHOLE / cw;
  const ndcX =
    (vp[X_OFFSET] * world.x +
      vp[COLUMN_Y_ROW_X] * world.y +
      vp[COLUMN_Z_ROW_X] * world.zz +
      vp[COLUMN_W_ROW_X]) *
    invW;
  const ndcY =
    (vp[Y_OFFSET] * world.x +
      vp[COLUMN_Y_ROW_Y] * world.y +
      vp[COLUMN_Z_ROW_Y] * world.zz +
      vp[COLUMN_W_ROW_Y]) *
    invW;
  const ndcZ =
    (vp[Z_OFFSET] * world.x +
      vp[COLUMN_Y_ROW_Z] * world.y +
      vp[COLUMN_Z_ROW_Z] * world.zz +
      vp[COLUMN_W_ROW_Z]) *
    invW;
  return Option.some({ ndcX, ndcY, depth: normalizeClipDepth(ndcZ, isWebGlDepth), invW });
};

const readAttrVec3 = (data: Float32Array, vertexIndex: number, fallbackZ: number): Vec3 => {
  const offset = vertexIndex * VEC3_SIZE;
  return vec3(
    data[offset] ?? NOTHING,
    data[offset + Y_OFFSET] ?? NOTHING,
    data[offset + Z_OFFSET] ?? fallbackZ,
  );
};

const readAttrVec2 = (data: Float32Array, vertexIndex: number): Vec2 => {
  const offset = vertexIndex * TWICE;
  return { x: data[offset] ?? NOTHING, y: data[offset + Y_OFFSET] ?? NOTHING };
};

const projectVertex = (
  geom: ExtractedGeometry,
  index: number,
  xform: ProjectTransform,
): Option.Option<ProjectedVertex> => {
  const world = vec3ApplyMat4(readAttrVec3(geom.positions, index, NOTHING), xform.model);
  const clip = projectClip(world, xform.viewProj, xform.isWebGlDepth);
  if (Option.isNone(clip)) {
    return Option.none();
  }
  const localNorm = readAttrVec3(geom.normals, index, WHOLE);
  return Option.some({
    sx: (clip.value.ndcX * MIDPOINT + MIDPOINT) * xform.width,
    sy: (MIDPOINT - clip.value.ndcY * MIDPOINT) * xform.height,
    depth: clip.value.depth,
    invW: clip.value.invW,
    world,
    normal: vec3Normalize(vec3ApplyMat3(localNorm, xform.normalMat)),
    uv: readAttrVec2(geom.uvs, index),
  });
};

const interpFrag = (
  tri: readonly [ProjectedVertex, ProjectedVertex, ProjectedVertex],
  bary: readonly [number, number, number],
  flipNormal: number,
): Readonly<{ worldPos: Vec3; normal: Vec3; uv: Vec2; depth: number }> => {
  const [v0, v1, v2] = tri;
  const w0 = bary[X_OFFSET] * v0.invW;
  const w1 = bary[Y_OFFSET] * v1.invW;
  const w2 = bary[Z_OFFSET] * v2.invW;
  const invSum = WHOLE / Math.max(MIN_TRI_AREA, w0 + w1 + w2);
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
    depth: bary[X_OFFSET] * v0.depth + bary[Y_OFFSET] * v1.depth + bary[Z_OFFSET] * v2.depth,
  };
};

const shadeFragmentOrTsl = (
  interp: Readonly<{ worldPos: Vec3; normal: Vec3; uv: Vec2; depth: number }>,
  coord: Readonly<{ px: number; py: number }>,
  ctx: Readonly<{ draw: TriangleDrawMeta; target: RasterTarget }>,
): Option.Option<readonly [number, number, number, number]> => {
  if (Predicate.isNotUndefined(ctx.draw.evalTslFragment)) {
    return Option.some(
      ctx.draw.evalTslFragment({
        px: coord.px,
        py: coord.py,
        width: ctx.target.width,
        height: ctx.target.height,
        worldPos: interp.worldPos,
        normal: interp.normal,
        uv: interp.uv,
      }),
    );
  }
  return shadeFragment(
    { ...interp, material: ctx.draw.material, albedoTex: ctx.draw.albedoTex },
    ctx.target.env,
  );
};

const commitFragment = (
  interp: Readonly<{ worldPos: Vec3; normal: Vec3; uv: Vec2; depth: number }>,
  coord: Readonly<{ px: number; py: number }>,
  ctx: Readonly<{ draw: TriangleDrawMeta; target: RasterTarget }>,
): void => {
  const pixelIdx = coord.py * ctx.target.width + coord.px;
  if (
    !isUncut(ctx.draw.clipping, interp.worldPos) ||
    !passesDepthTest(interp.depth, ctx.target.depthBuf[pixelIdx], ctx.draw.material.depthTest)
  ) {
    return;
  }
  if (ctx.target.depthOnly === true) {
    ctx.target.depthBuf[pixelIdx] = interp.depth;
    return;
  }
  const shaded = shadeFragmentOrTsl(interp, coord, ctx);
  if (Option.isSome(shaded)) {
    writeShadedFragment(ctx.target, pixelIdx, {
      rgba: shaded.value,
      depth: interp.depth,
      blending: ctx.draw.material.blending,
      depthWrite: ctx.draw.material.depthWrite,
    });
  }
};

const rasterizePixel = (
  tri: readonly [ProjectedVertex, ProjectedVertex, ProjectedVertex],
  pixel: Readonly<{ px: number; py: number; sign: number; facing: number; invArea: number }>,
  ctx: Readonly<{ draw: TriangleDrawMeta; target: RasterTarget }>,
): void => {
  const pt = { x: pixel.px + MIDPOINT, y: pixel.py + MIDPOINT };
  const e0 = edgeFn(tri[Y_OFFSET], tri[Z_OFFSET], pt) * pixel.sign;
  const e1 = edgeFn(tri[Z_OFFSET], tri[X_OFFSET], pt) * pixel.sign;
  const e2 = edgeFn(tri[X_OFFSET], tri[Y_OFFSET], pt) * pixel.sign;
  if (e0 < NOTHING || e1 < NOTHING || e2 < NOTHING) {
    return;
  }
  const interp = interpFrag(
    tri,
    [e0 * pixel.invArea, e1 * pixel.invArea, e2 * pixel.invArea],
    pixel.facing,
  );
  commitFragment(interp, { px: pixel.px, py: pixel.py }, ctx);
};

const triBounds = (
  tri: readonly [ProjectedVertex, ProjectedVertex, ProjectedVertex],
  target: RasterTarget,
): Readonly<{ minX: number; maxX: number; minY: number; maxY: number }> => ({
  minX: Math.max(
    NOTHING,
    Math.floor(Math.min(tri[X_OFFSET].sx, tri[Y_OFFSET].sx, tri[Z_OFFSET].sx)),
  ),
  maxX: Math.min(
    target.width - LAST_OFFSET,
    Math.ceil(Math.max(tri[X_OFFSET].sx, tri[Y_OFFSET].sx, tri[Z_OFFSET].sx)),
  ),
  minY: Math.max(
    NOTHING,
    Math.floor(Math.min(tri[X_OFFSET].sy, tri[Y_OFFSET].sy, tri[Z_OFFSET].sy)),
  ),
  maxY: Math.min(
    target.height - LAST_OFFSET,
    Math.ceil(Math.max(tri[X_OFFSET].sy, tri[Y_OFFSET].sy, tri[Z_OFFSET].sy)),
  ),
});

const triangleSign = (area: number, side: MaterialDescriptor["side"]): Option.Option<number> => {
  if (Math.abs(area) < MIN_TRI_AREA) {
    return Option.none();
  }
  if ((side === "front" && area < NOTHING) || (side === "back" && area > NOTHING)) {
    return Option.none();
  }
  if (area < NOTHING) {
    return Option.some(-WHOLE);
  }
  return Option.some(WHOLE);
};

const rasterizeTriangle = (
  tri: readonly [ProjectedVertex, ProjectedVertex, ProjectedVertex],
  draw: TriangleDrawMeta,
  target: RasterTarget,
): void => {
  const area = edgeFn(tri[X_OFFSET], tri[Y_OFFSET], { x: tri[Z_OFFSET].sx, y: tri[Z_OFFSET].sy });
  const facing = triangleSign(-area * draw.winding, draw.material.side);
  if (Option.isNone(facing)) {
    return;
  }
  const spread = { sign: Math.sign(area), facing: facing.value, invArea: WHOLE / Math.abs(area) };
  const bounds = triBounds(tri, target);
  for (let py = bounds.minY; py <= bounds.maxY; py += STEP) {
    for (let px = bounds.minX; px <= bounds.maxX; px += STEP) {
      rasterizePixel(tri, { px, py, ...spread }, { draw, target });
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
  const p1 = projectVertAt(geom, idx + STEP, xform);
  const p2 = projectVertAt(geom, idx + Z_OFFSET, xform);
  if (Option.isNone(p0) || Option.isNone(p1) || Option.isNone(p2)) {
    return Option.none();
  }
  return Option.some([p0.value, p1.value, p2.value]);
};

const resolveDrawIndexCount = (item: SceneDrawItem, geom: ExtractedGeometry): number => {
  if (item.hasExplicitRange) {
    return EffNumber.clamp(geom.indexCount - item.indexStart, {
      minimum: 0,
      maximum: item.indexCount,
    });
  }
  return geom.indexCount;
};

const rasterizeSingleRange = (
  geom: ExtractedGeometry,
  range: Readonly<{ start: number; count: number; topology: SceneDrawItem["topology"] }>,
  spec: Readonly<{ xform: ProjectTransform; draw: TriangleDrawMeta; target: RasterTarget }>,
): number => {
  const end = range.start + range.count;
  if (range.topology !== "triangle-list") {
    return rasterizeLineRange(
      { start: range.start, end, topology: range.topology },
      {
        projectAt: (indexPos) => projectVertAt(geom, indexPos, spec.xform),
        isKept: (point) => isUncut(spec.draw.clipping, point),
        material: spec.draw.material,
        target: spec.target,
      },
    );
  }
  let triangles = 0;
  for (let idx = range.start; idx + Z_OFFSET < end; idx += VEC3_SIZE) {
    const tri = projectTriAt(geom, idx, spec.xform);
    if (Option.isSome(tri)) {
      rasterizeTriangle(tri.value, spec.draw, spec.target);
      triangles += STEP;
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
  if (Predicate.isNotUndefined(item.multiRanges) && item.multiRanges.length > NO_ITEMS) {
    let total = 0;
    for (const slice of item.multiRanges) {
      const cnt = EffNumber.clamp(geom.indexCount - slice.start, {
        minimum: 0,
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

const makeTriangleDrawMeta = (
  item: SceneDrawItem,
  albedoTex: Option.Option<TextureDescriptor>,
  evalTslFragment?: HeadlessTslFragmentEval,
): TriangleDrawMeta => {
  const { material, clipping } = item;
  const winding = WHOLE - TWICE * Number(isMirrored(item));
  if (Predicate.isNotUndefined(evalTslFragment)) {
    return { material, clipping, winding, albedoTex, evalTslFragment };
  }
  return { material, clipping, winding, albedoTex };
};

export const rasterizeDrawItem = (
  item: SceneDrawItem,
  geom: ExtractedGeometry,
  ctx: Readonly<{
    viewProj: Mat4;
    albedoTex: Option.Option<TextureDescriptor>;
    target: RasterTarget;
    evalTslFragment?: HeadlessTslFragmentEval;
  }>,
): number => {
  const draw = makeTriangleDrawMeta(item, ctx.albedoTex, ctx.evalTslFragment);
  if (Predicate.isNotUndefined(item.instanceMatrices) && item.instanceCount > NO_ITEMS) {
    let total = 0;
    for (let inst = 0; inst < item.instanceCount; inst += STEP) {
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
