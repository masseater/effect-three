import { EIGHT, HALF, NEG_ONE, ONE, QUARTER, TWELVE, TWO, ZERO } from "@effect-three/core/numbers";
import {
  tslAbs,
  tslBool,
  tslFloat,
  tslFn,
  tslIf,
  tslMax,
  tslMin,
  tslSelect,
  tslSmoothstep,
  tslUv,
  tslVec2,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";

import type { TslVec2Expr, TslVec4Expr } from "./texture-input.ts";

type FloatExpr = ReturnType<typeof tslFloat>;
type BoolExpr = ReturnType<typeof tslBool>;

/** @hime5 effect-three.post.fxaa-expr.nums */
const FXAA = {
  contrast: 0.0312,
  relative: 0.063,
  red: 0.3,
  green: 0.59,
  blue: 0.11,
} as const;

/** @hime5 effect-three.post.fxaa-expr.later-steps */
const LATER_STEPS: readonly number[] = [ONE + HALF, TWO, TWO, TWO, TWO * TWO];

/** @hime5 effect-three.post.fxaa-expr.sampler */
export type ColorAt = (uv: TslVec2Expr) => TslVec4Expr;

/** @hime5 effect-three.post.fxaa-expr.image */
interface ImageProbe {
  readonly colorAt: ColorAt;
  readonly texel: TslVec2Expr;
}

/** @hime5 effect-three.post.fxaa-expr.neighborhood */
interface Neighborhood {
  readonly mid: FloatExpr;
  readonly north: FloatExpr;
  readonly east: FloatExpr;
  readonly south: FloatExpr;
  readonly west: FloatExpr;
  readonly northEast: FloatExpr;
  readonly northWest: FloatExpr;
  readonly southEast: FloatExpr;
  readonly southWest: FloatExpr;
  readonly highest: FloatExpr;
  readonly contrast: FloatExpr;
}

/** @hime5 effect-three.post.fxaa-expr.edge */
interface Edge {
  readonly isHorizontal: BoolExpr;
  readonly pixelStep: FloatExpr;
  readonly opposite: FloatExpr;
  readonly gradient: FloatExpr;
}

/** @hime5 effect-three.post.fxaa-expr.edge-end */
interface EdgeEnd {
  readonly distance: FloatExpr;
  readonly delta: FloatExpr;
}

const brightnessAt = (image: ImageProbe, uv: TslVec2Expr): FloatExpr =>
  tslFloat(image.colorAt(uv).xyz.dot(tslVec3(FXAA.red, FXAA.green, FXAA.blue)));

const readNeighborhood = (image: ImageProbe, uv: TslVec2Expr): Neighborhood => {
  const at = (right: number, down: number): FloatExpr => {
    const shift = image.texel.mul(tslVec2(right, down));
    return brightnessAt(image, tslVec2(uv.add(shift))).toConst();
  };
  const mid = at(ZERO, ZERO);
  const north = at(ZERO, NEG_ONE);
  const east = at(ONE, ZERO);
  const south = at(ZERO, ONE);
  const west = at(NEG_ONE, ZERO);
  const highest = tslFloat(south.max(east).max(north).max(west).max(mid)).toConst();
  const lowest = south.min(east).min(north).min(west).min(mid);
  return {
    mid,
    north,
    east,
    south,
    west,
    northEast: at(ONE, NEG_ONE),
    northWest: at(NEG_ONE, NEG_ONE),
    southEast: at(ONE, ONE),
    southWest: at(NEG_ONE, ONE),
    highest,
    contrast: tslFloat(highest.sub(lowest)).toConst(),
  };
};

const pixelBlend = (near: Neighborhood): FloatExpr => {
  const sides = near.south.add(near.east).add(near.north).add(near.west).mul(TWO);
  const corners = near.southEast.add(near.southWest).add(near.northEast).add(near.northWest);
  const average = sides.add(corners).mul(ONE / TWELVE);
  const share = tslAbs(average.sub(near.mid)).div(tslMax(near.contrast, ZERO));
  const smooth = tslSmoothstep(ZERO, ONE, share.clamp(ZERO, ONE));
  return tslFloat(smooth.mul(smooth)).toConst();
};

const bend = (first: FloatExpr, middle: FloatExpr, last: FloatExpr): FloatExpr =>
  tslFloat(first.add(last).sub(middle.mul(TWO)).abs());

const readEdge = (near: Neighborhood, texel: TslVec2Expr): Edge => {
  const across = bend(near.south, near.mid, near.north)
    .mul(TWO)
    .add(bend(near.southEast, near.east, near.northEast))
    .add(bend(near.southWest, near.west, near.northWest));
  const along = bend(near.east, near.mid, near.west)
    .mul(TWO)
    .add(bend(near.southEast, near.south, near.southWest))
    .add(bend(near.northEast, near.north, near.northWest));
  const isHorizontal = tslBool(across.greaterThanEqual(along)).toConst();
  const ahead = tslFloat(tslSelect(isHorizontal, near.south, near.east)).toConst();
  const behind = tslFloat(tslSelect(isHorizontal, near.north, near.west)).toConst();
  const aheadGradient = tslFloat(tslAbs(ahead.sub(near.mid))).toConst();
  const behindGradient = tslFloat(tslAbs(behind.sub(near.mid))).toConst();
  const isBehind = tslBool(aheadGradient.lessThan(behindGradient)).toConst();
  const size = tslFloat(tslSelect(isHorizontal, texel.y, texel.x));
  return {
    isHorizontal,
    pixelStep: tslFloat(tslSelect(isBehind, size.negate(), size)).toConst(),
    opposite: tslFloat(tslSelect(isBehind, behind, ahead)),
    gradient: tslFloat(tslSelect(isBehind, behindGradient, aheadGradient)),
  };
};

/** @hime5 effect-three.post.fxaa-expr.walk */
interface EdgeWalk {
  readonly uv: TslVec2Expr;
  readonly edge: Edge;
  readonly start: TslVec2Expr;
  readonly step: TslVec2Expr;
  readonly brightness: FloatExpr;
  readonly limit: FloatExpr;
}

const walkEdge = (image: ImageProbe, walk: EdgeWalk, step: TslVec2Expr): EdgeEnd => {
  const at = tslVec2(walk.start.add(step)).toVar();
  const readDelta = (): FloatExpr => tslFloat(brightnessAt(image, at).sub(walk.brightness));
  const delta = readDelta().toVar();
  const isOpen = (): BoolExpr => tslAbs(delta).lessThan(walk.limit);
  for (const length of LATER_STEPS) {
    tslIf(isOpen(), () => {
      at.addAssign(step.mul(length));
      delta.assign(readDelta());
    });
  }
  tslIf(isOpen(), () => {
    at.addAssign(step.mul(EIGHT));
  });
  const offset = at.sub(walk.uv);
  return {
    distance: tslFloat(tslAbs(tslSelect(walk.edge.isHorizontal, offset.x, offset.y))).toConst(),
    delta,
  };
};

const startWalk = (
  image: ImageProbe,
  near: Neighborhood,
  spot: Readonly<{ uv: TslVec2Expr; edge: Edge }>,
): EdgeWalk => {
  const { uv, edge } = spot;
  const half = edge.pixelStep.mul(HALF);
  const shift = tslSelect(edge.isHorizontal, tslVec2(ZERO, half), tslVec2(half, ZERO));
  const { x: across, y: down } = image.texel;
  const step = tslSelect(edge.isHorizontal, tslVec2(across, ZERO), tslVec2(ZERO, down));
  return {
    uv,
    edge,
    step: tslVec2(step).toConst(),
    start: tslVec2(uv.add(shift)).toConst(),
    brightness: tslFloat(near.mid.add(edge.opposite).mul(HALF)).toConst(),
    limit: tslFloat(edge.gradient.mul(QUARTER)).toConst(),
  };
};

const edgeBlend = (
  image: ImageProbe,
  near: Neighborhood,
  spot: Readonly<{ uv: TslVec2Expr; edge: Edge }>,
): FloatExpr => {
  const walk = startWalk(image, near, spot);
  const ahead = walkEdge(image, walk, walk.step);
  const behind = walkEdge(image, walk, tslVec2(walk.step.negate()));
  const isAheadNearer = ahead.distance.lessThanEqual(behind.distance);
  const nearest = tslMin(ahead.distance, behind.distance);
  const endDelta = tslSelect(isAheadNearer, ahead.delta, behind.delta);
  const midDelta = near.mid.sub(walk.brightness);
  const isSameSide = endDelta.greaterThanEqual(ZERO).equal(midDelta.greaterThanEqual(ZERO));
  const share = tslFloat(HALF).sub(nearest.div(ahead.distance.add(behind.distance)));
  return tslFloat(tslSelect(isSameSide, ZERO, share));
};

export const buildFxaa = (colorAt: ColorAt, texelSize: TslVec2Expr): TslVec4Expr => {
  const filtered = tslFn(() => {
    const uv = tslVec2(tslUv()).toConst();
    const texel = tslVec2(texelSize).toConst();
    const image: ImageProbe = { colorAt, texel };
    const near = readNeighborhood(image, uv);
    const target = tslVec2(uv).toVar();
    const limit = tslMax(FXAA.contrast, near.highest.mul(FXAA.relative));
    tslIf(near.contrast.greaterThanEqual(limit), () => {
      const edge = readEdge(near, texel);
      const blend = tslMax(pixelBlend(near), edgeBlend(image, near, { uv, edge }));
      const shift = edge.pixelStep.mul(blend);
      target.addAssign(tslSelect(edge.isHorizontal, tslVec2(ZERO, shift), tslVec2(shift, ZERO)));
    });
    return colorAt(target);
  });
  return tslVec4(filtered());
};
