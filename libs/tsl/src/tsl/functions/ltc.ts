import {
  LAST_OFFSET,
  MIDPOINT,
  NOTHING,
  WHOLE,
  W_OFFSET,
  X_OFFSET,
  Y_OFFSET,
} from "@effect-three/numbers";
import { Array as EffArray } from "effect";

import type { TslInput } from "#/tsl/coerce.ts";
import { tslFloat, tslVec2, tslVec3 } from "#/tsl/constructors.ts";
import type { TslExpr } from "#/tsl/fluent/index.ts";
import { tslCross, tslSelect } from "#/tsl/math-fluent.ts";
import { tslFn, tslIf } from "#/tsl/scope.ts";

/** @hime5 effect-three.tsl.ltc.table */
const TABLE = { size: 64 } as const;

/** @hime5 effect-three.tsl.ltc.edge-fit */
const EDGE_FIT = {
  top: { base: 0.8543985, slope: 0.4965155, curve: 0.0145206 },
  bottom: { base: 3.417594, slope: 4.1616724 },
  least: 1e-7,
} as const;

/** @hime5 effect-three.tsl.ltc.corners */
type LtcCorners = readonly [TslInput, TslInput, TslInput, TslInput];

/** @hime5 effect-three.tsl.ltc.volume */
export interface TslLtcVolume {
  readonly position: TslInput;
  readonly corners: LtcCorners;
}

/** @hime5 effect-three.tsl.ltc.surface */
export interface TslLtcSurface extends TslLtcVolume {
  readonly normal: TslInput;
  readonly viewDir: TslInput;
  readonly inverse: TslExpr<"mat3">;
}

type Vec3Node = ReturnType<typeof tslVec3>;

export const tslLtcUv = (
  normal: TslInput,
  viewDir: TslInput,
  roughness: TslInput,
): ReturnType<typeof tslVec2> => {
  const facing = tslVec3(normal).dot(viewDir).clamp(NOTHING, WHOLE);
  const coord = tslVec2(tslFloat(roughness), facing.oneMinus().sqrt());
  return tslVec2(coord.mul((TABLE.size - LAST_OFFSET) / TABLE.size).add(MIDPOINT / TABLE.size));
};

const edgeFormFactor = (first: Vec3Node, second: Vec3Node): Vec3Node => {
  const { top, bottom } = EDGE_FIT;
  const cosine = tslFloat(first.dot(second)).toVar();
  const reach = tslFloat(cosine.abs()).toVar();
  const above = reach.mul(top.curve).add(top.slope).mul(reach).add(top.base);
  const below = reach.add(bottom.slope).mul(reach).add(bottom.base);
  const ratio = tslFloat(above.div(below)).toVar();
  const sine = cosine.mul(cosine).oneMinus().max(EDGE_FIT.least).sqrt();
  const obtuse = tslFloat(MIDPOINT).div(sine).sub(ratio);
  const fit = tslSelect(cosine.greaterThan(NOTHING), ratio, obtuse);
  return tslVec3(tslCross(first, second).mul(fit));
};

const clippedFormFactor = (form: Vec3Node): TslExpr<"float"> => {
  const reach = tslFloat(form.length()).toVar();
  return tslFloat(reach.mul(reach).add(form.zz).div(reach.add(WHOLE)).max(NOTHING));
};

const rayTo = (corner: TslInput, position: TslInput): Vec3Node =>
  tslVec3(tslVec3(corner).sub(position));

const litFromFront = (
  { position, corners }: TslLtcVolume,
  evaluate: (rays: readonly Vec3Node[]) => TslExpr<"float">,
): Vec3Node => {
  const build = tslFn(() => {
    const result = tslVec3(NOTHING).toVar();
    const origin = tslVec3(corners[X_OFFSET]).toVar();
    const along = tslVec3(corners[Y_OFFSET]).sub(origin);
    const across = tslVec3(corners[W_OFFSET]).sub(origin);
    const lightNormal = tslCross(along, across);
    tslIf(lightNormal.dot(tslVec3(position).sub(origin)).greaterThanEqual(NOTHING), () => {
      const rays = EffArray.map((corner: TslInput) => rayTo(corner, position))(corners);
      result.assign(tslVec3(evaluate(rays)));
    });
    return result;
  });
  return tslVec3(build());
};

const totalFormFactor = (
  rays: readonly Vec3Node[],
  turn: (ray: Vec3Node) => Vec3Node,
): Vec3Node => {
  const total = tslVec3(NOTHING).toVar();
  const turned = EffArray.map((ray: Vec3Node) => tslVec3(turn(ray).normalize()).toVar())(rays);
  for (const [index, from] of turned.entries()) {
    const onward = turned[(index + Y_OFFSET) % turned.length] ?? from;
    total.addAssign(edgeFormFactor(from, onward));
  }
  return total;
};

export const tslLtcEvaluate = (surface: TslLtcSurface): Vec3Node =>
  litFromFront(surface, (rays) => {
    const normal = tslVec3(surface.normal).toVar();
    const view = tslVec3(surface.viewDir);
    const upright = normal.mul(view.dot(normal));
    const tangent = tslVec3(view.sub(upright).normalize()).toVar();
    const bitangent = tslVec3(tslCross(normal, tangent).negate()).toVar();
    const turn = (ray: Vec3Node): Vec3Node => {
      const local = tslVec3(tangent.dot(ray), bitangent.dot(ray), normal.dot(ray));
      return tslVec3(surface.inverse.mul(local));
    };
    return clippedFormFactor(totalFormFactor(rays, turn));
  });

export const tslLtcEvaluateVolume = (volume: TslLtcVolume): Vec3Node =>
  litFromFront(volume, (rays) => {
    const form = totalFormFactor(rays, (ray) => ray);
    return clippedFormFactor(tslVec3(form.abs()).toVar());
  });
