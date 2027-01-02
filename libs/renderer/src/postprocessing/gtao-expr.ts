import { FLIPPED, MIDPOINT, NOTHING, QUARTER_SHARE, TWICE, WHOLE } from "@effect-three/numbers";
import {
  tslAbs,
  tslAcos,
  tslBool,
  tslClamp,
  tslCos,
  tslCross,
  tslDot,
  tslFloat,
  tslFloor,
  tslFn,
  tslFract,
  tslGetNormalFromDepth,
  tslGetScreenPositionFromClip,
  tslGetViewPosition,
  tslIVec2,
  tslIf,
  tslInt,
  tslInterleavedGradientNoise,
  tslLength,
  tslLoop,
  tslMax,
  tslMin,
  tslMix,
  tslNormalize,
  tslRand,
  tslScreenCoordinate,
  tslSelect,
  tslSin,
  tslTextureSize,
  tslUv,
  tslVec2,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";
import type { tslUniform } from "@effect-three/tsl/tsl";
import { Predicate } from "effect";

import { NOISE_SIZE } from "./gtao-noise.ts";
import type { TslFloatUniform, TslTexHandle, TslVec2Expr, TslVec4Expr } from "./texture-input.ts";

type FloatExpr = ReturnType<typeof tslFloat>;

type Vec3Expr = ReturnType<typeof tslVec3>;

/** @hime5 effect-three.post.gtao-expr.nums */
const GTAO = {
  fewSamples: 30,
  fewSlices: 3,
  manySlices: 5,
  minLength: 0.0001,
  depthBias: 0.0005,
  jitterScale: 0.02,
} as const;

export type MatrixUniform = ReturnType<typeof tslUniform<readonly number[]>>;

/** @hime5 effect-three.post.gtao-expr.normal-source */
export interface NormalSource {
  readonly sample: (uv: TslVec2Expr) => Readonly<{ xyz: Parameters<typeof tslNormalize>[0] }>;
}

/** @hime5 effect-three.post.gtao-expr.uniforms */
export interface GtaoUniforms {
  readonly radius: TslFloatUniform;
  readonly thickness: TslFloatUniform;
  readonly scale: TslFloatUniform;
  readonly turn: TslFloatUniform;
  readonly stepOffset: TslFloatUniform;
  readonly resolutionScale: TslFloatUniform;
  readonly resolution: ReturnType<typeof tslUniform<readonly [number, number]>>;
  readonly projection: MatrixUniform;
  readonly projectionInverse: MatrixUniform;
}

/** @hime5 effect-three.post.gtao-expr.inputs */
export interface GtaoInputs {
  readonly depth: TslTexHandle;
  readonly normal: NormalSource | null;
  readonly noise: TslTexHandle;
  readonly uniforms: GtaoUniforms;
  readonly isPerspective: boolean;
  readonly samples: number;
}

/** @hime5 effect-three.post.gtao-expr.surface */
interface Surface {
  readonly uv: TslVec2Expr;
  readonly depthSize: TslVec2Expr;
  readonly centerTexel: TslVec2Expr;
  readonly normal: Vec3Expr;
  readonly toEye: Vec3Expr;
  readonly lifted: Vec3Expr;
  readonly clip: TslVec4Expr;
  readonly jitter: FloatExpr;
}

/** @hime5 effect-three.post.gtao-expr.slice */
interface Slice {
  readonly clipReach: TslVec4Expr;
  readonly weight: FloatExpr;
  readonly normalSin: FloatExpr;
  readonly normalCos: FloatExpr;
  readonly normalAngle: FloatExpr;
  readonly startCos: FloatExpr;
}

const texelOf = (uv: TslVec2Expr, size: TslVec2Expr): TslVec2Expr =>
  tslVec2(tslFloor(uv.mul(size)));

const nearestTexel = (
  depth: TslTexHandle,
  uv: TslVec2Expr,
  size: TslVec2Expr,
): Readonly<{ depth: FloatExpr; uv: TslVec2Expr }> => {
  const base = tslVec2(tslFloor(uv.mul(size).sub(MIDPOINT))).toConst();
  const last = tslVec2(size.sub(WHOLE));
  const near = tslFloat(WHOLE + WHOLE).toVar();
  const found = tslVec2(base).toVar();
  for (const offset of [
    tslVec2(NOTHING, NOTHING),
    tslVec2(WHOLE, NOTHING),
    tslVec2(WHOLE, WHOLE),
    tslVec2(NOTHING, WHOLE),
  ]) {
    const texel = tslClamp(base.add(offset), tslVec2(NOTHING), last);
    const seen = tslFloat(depth.load(tslIVec2(texel)).x).toConst();
    tslIf(seen.lessThan(near), () => {
      near.assign(seen);
      found.assign(base.add(offset));
    });
  }
  return { depth: near, uv: tslVec2(found.add(MIDPOINT).div(size)) };
};

const readCenter = (
  inputs: GtaoInputs,
  uv: TslVec2Expr,
  size: TslVec2Expr,
): Readonly<{ depth: FloatExpr; uv: TslVec2Expr }> => {
  const depth = tslFloat(NOTHING).toVar();
  const normalUv = tslVec2(uv).toVar();
  tslIf(inputs.uniforms.resolutionScale.lessThan(WHOLE), () => {
    const nearest = nearestTexel(inputs.depth, uv, size);
    depth.assign(nearest.depth);
    normalUv.assign(nearest.uv);
  }).Else(() => {
    depth.assign(inputs.depth.sample(uv).level(NOTHING).x);
  });
  return { depth, uv: normalUv };
};

const readNormal = (inputs: GtaoInputs, uv: TslVec2Expr): Vec3Expr => {
  const { normal, depth, uniforms } = inputs;
  if (Predicate.isNull(normal)) {
    return tslGetNormalFromDepth(uv, depth, uniforms.projectionInverse);
  }
  return tslVec3(tslNormalize(normal.sample(uv).xyz));
};

const readToEye = (inputs: GtaoInputs, position: Vec3Expr): Vec3Expr => {
  if (inputs.isPerspective) {
    return tslVec3(tslNormalize(position.negate()));
  }
  return tslVec3(NOTHING, NOTHING, WHOLE);
};

const readJitter = (uniforms: GtaoUniforms, uv: TslVec2Expr): FloatExpr => {
  const gradient = tslInterleavedGradientNoise(tslScreenCoordinate().xy.add(uniforms.stepOffset));
  const grain = tslRand(uv.add(uniforms.turn.mul(GTAO.jitterScale)));
  return tslFloat(tslFract(gradient.add(grain)));
};

const readSurface = (
  inputs: GtaoInputs,
  spot: Readonly<{ uv: TslVec2Expr; size: TslVec2Expr; depth: FloatExpr; normal: Vec3Expr }>,
): Surface => {
  const { uniforms } = inputs;
  const { uv, size } = spot;
  const position = tslGetViewPosition(uv, spot.depth, uniforms.projectionInverse).toConst();
  const toEye = readToEye(inputs, position).toConst();
  const lift = tslAbs(position.zz).mul(GTAO.depthBias);
  return {
    uv,
    depthSize: size,
    centerTexel: texelOf(uv, size).toConst(),
    normal: spot.normal,
    toEye,
    lifted: tslVec3(position.add(toEye.mul(lift))).toConst(),
    clip: tslVec4(uniforms.projection.mul(tslVec4(position, WHOLE))).toConst(),
    jitter: readJitter(uniforms, uv).toConst(),
  };
};

const readTurn = (inputs: GtaoInputs, uv: TslVec2Expr): TslVec2Expr => {
  const tile = inputs.uniforms.resolution.div(NOISE_SIZE);
  const noiseUv = tslVec2(uv.x, tslFloat(WHOLE).sub(uv.y)).mul(tile);
  const noise = inputs.noise.sample(noiseUv).level(NOTHING).xy;
  return tslVec2(tslNormalize(noise.mul(TWICE).sub(WHOLE)));
};

const readNormalAngle = (normalSin: FloatExpr, normalCos: FloatExpr): FloatExpr => {
  const turned = tslSelect(normalSin.greaterThanEqual(NOTHING), WHOLE, FLIPPED);
  return tslFloat(turned.mul(tslAcos(normalCos))).toConst();
};

const readSlice = (surface: Surface, uniforms: GtaoUniforms, direction: Vec3Expr): Slice => {
  const { toEye, normal } = surface;
  const side = tslVec3(tslNormalize(tslCross(direction, toEye))).toConst();
  const tangent = tslCross(side, toEye);
  const aside = side.mul(tslDot(normal, side));
  const flat = tslVec3(normal.sub(aside)).toConst();
  const weight = tslFloat(tslLength(flat)).toConst();
  const facing = tslVec3(flat.div(tslMax(weight, GTAO.minLength))).toConst();
  const normalSin = tslFloat(tslDot(facing, tangent)).toConst();
  const normalCos = tslFloat(facing.dot(toEye).clamp(NOTHING, WHOLE)).toConst();
  return {
    clipReach: tslVec4(
      uniforms.projection.mul(tslVec4(direction, NOTHING)).mul(uniforms.radius),
    ).toConst(),
    weight,
    normalSin,
    normalCos,
    normalAngle: readNormalAngle(normalSin, normalCos),
    startCos: tslFloat(tslDot(toEye, tslCross(facing, side))).toConst(),
  };
};

/** @hime5 effect-three.post.gtao-expr.occluder */
interface Occluder {
  readonly delta: Vec3Expr;
  readonly length: FloatExpr;
  readonly isCounted: ReturnType<typeof tslBool>;
}

const isOtherTexel = (surface: Surface, spot: TslVec2Expr): ReturnType<typeof tslBool> => {
  const texel = texelOf(spot, surface.depthSize).toConst();
  const isInside = tslBool(spot.x.greaterThan(NOTHING))
    .and(spot.x.lessThan(WHOLE))
    .and(spot.y.greaterThan(NOTHING))
    .and(spot.y.lessThan(WHOLE));
  const isOther = texel.x
    .notEqual(surface.centerTexel.x)
    .or(texel.y.notEqual(surface.centerTexel.y));
  return tslBool(isInside.and(isOther));
};

const readOccluder = (inputs: GtaoInputs, surface: Surface, clip: TslVec4Expr): Occluder => {
  const { depth: depthTexture, uniforms } = inputs;
  const spot = tslGetScreenPositionFromClip(clip).toConst();
  const depth = tslFloat(depthTexture.sample(spot).level(NOTHING).x).toConst();
  const seen = tslGetViewPosition(spot, depth, uniforms.projectionInverse);
  const delta = tslVec3(seen.sub(surface.lifted)).toConst();
  const isThin = tslAbs(delta.zz).lessThan(uniforms.thickness);
  return {
    delta,
    length: tslFloat(tslLength(delta)).toConst(),
    isCounted: tslBool(isOtherTexel(surface, spot).and(isThin)),
  };
};

const raiseHorizon = (
  inputs: GtaoInputs,
  surface: Surface,
  march: Readonly<{ clip: TslVec4Expr; horizon: FloatExpr }>,
): void => {
  const { horizon } = march;
  const { delta, length, isCounted } = readOccluder(inputs, surface, march.clip);
  const slope = tslDot(surface.toEye, delta).div(tslMax(length, GTAO.minLength));
  const reach = tslMin(length.mul(inputs.uniforms.radius.reciprocal()), WHOLE);
  tslIf(isCounted, () => {
    horizon.assign(tslMix(tslMax(horizon, slope), horizon, reach.mul(reach)));
  });
};

const sliceTerm = (slice: Slice, angle: FloatExpr): FloatExpr => {
  const twice = angle.mul(TWICE);
  const swing = tslCos(twice.sub(slice.normalAngle));
  return tslFloat(slice.normalCos.sub(swing).add(twice.mul(slice.normalSin)));
};

const sliceVisibility = (
  inputs: GtaoInputs,
  surface: Surface,
  march: Readonly<{ slice: Slice; steps: number }>,
): FloatExpr => {
  const { slice, steps } = march;
  const ahead = tslFloat(slice.startCos).toVar();
  const behind = tslFloat(slice.startCos.negate()).toVar();
  tslLoop({ start: 0, end: tslInt(steps) }, ({ index }) => {
    const part = tslFloat(
      tslFloat(index)
        .add(surface.jitter)
        .mul(WHOLE / steps),
    ).toConst();
    const offset = tslVec4(slice.clipReach.mul(part.mul(part))).toConst();
    raiseHorizon(inputs, surface, { clip: tslVec4(surface.clip.add(offset)), horizon: ahead });
    raiseHorizon(inputs, surface, { clip: tslVec4(surface.clip.sub(offset)), horizon: behind });
  });
  const upper = tslFloat(tslAcos(tslClamp(behind, FLIPPED, WHOLE))).toConst();
  const lower = tslFloat(tslAcos(tslClamp(ahead, FLIPPED, WHOLE)).negate()).toConst();
  const area = sliceTerm(slice, upper).add(sliceTerm(slice, lower)).mul(QUARTER_SHARE);
  return tslFloat(slice.weight.mul(area));
};

const sliceCount = (samples: number): number => {
  if (samples < GTAO.fewSamples) {
    return GTAO.fewSlices;
  }
  return GTAO.manySlices;
};

const sumVisibility = (inputs: GtaoInputs, surface: Surface): FloatExpr => {
  const { uniforms } = inputs;
  const slices = sliceCount(inputs.samples);
  const steps = Math.ceil(inputs.samples / slices);
  const turn = readTurn(inputs, surface.uv).toConst();
  const total = tslFloat(NOTHING).toVar();
  tslLoop({ start: 0, end: tslInt(slices) }, ({ index }) => {
    const angle = tslFloat(tslFloat(index).add(uniforms.turn).div(slices).mul(Math.PI)).toConst();
    const along = tslVec2(tslCos(angle), tslSin(angle)).toConst();
    const direction = tslVec3(
      turn.x.mul(along.x).sub(turn.y.mul(along.y)),
      turn.y.mul(along.x).add(turn.x.mul(along.y)),
      NOTHING,
    ).toConst();
    const slice = readSlice(surface, uniforms, direction);
    total.addAssign(sliceVisibility(inputs, surface, { slice, steps }));
  });
  return tslFloat(tslClamp(total.div(slices), NOTHING, WHOLE).pow(uniforms.scale));
};

export const buildGtao = (inputs: GtaoInputs): TslVec4Expr => {
  const shaded = tslFn(() => {
    const uv = tslVec2(tslUv()).toConst();
    const size = tslVec2(tslTextureSize(inputs.depth, NOTHING)).toConst();
    const center = readCenter(inputs, uv, size);
    const normal = readNormal(inputs, center.uv).toConst();
    const visibility = tslFloat(WHOLE).toVar();
    tslIf(center.depth.lessThan(WHOLE), () => {
      const surface = readSurface(inputs, {
        uv,
        size,
        depth: center.depth,
        normal,
      });
      visibility.assign(sumVisibility(inputs, surface));
    });
    return tslVec4(visibility, visibility, visibility, WHOLE);
  });
  return tslVec4(shaded());
};
