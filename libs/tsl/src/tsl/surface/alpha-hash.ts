import { MIDPOINT, TWICE, WHOLE } from "@effect-three/numbers";

import type { TslInput } from "#/tsl/coerce.ts";
import { ensureFluent, tslFloat, tslVec3 } from "#/tsl/constructors.ts";
import type { TslExpr } from "#/tsl/fluent/index.ts";
import {
  tslAbs,
  tslClamp,
  tslDFdx,
  tslDFdy,
  tslExp2,
  tslFloor,
  tslFract,
  tslLength,
  tslLog2,
  tslMax,
  tslMin,
  tslSelect,
  tslSin,
} from "#/tsl/math-fluent.ts";
import { tslCeil } from "#/tsl/math-functions.ts";

/** @hime5 effect-three.tsl.alpha-hash.float-node */
type FloatNode = TslExpr<"float">;

/** @hime5 effect-three.tsl.alpha-hash.grain */
const GRAIN = {
  scale: 0.05,
  least: 1e-6,
  spread: 1e4,
  across: 17,
  along: 0.1,
  twist: 13,
  lift: 0.1,
} as const;

const hashPair = (across: FloatNode, along: FloatNode): FloatNode => {
  const wide = along.mul(GRAIN.along);
  const wave = tslFloat(tslSin(across.mul(GRAIN.across).add(wide)));
  const sway = tslSin(along.mul(GRAIN.twist).add(across));
  const swing = tslFloat(tslAbs(sway)).add(GRAIN.lift);
  return tslFloat(tslFract(wave.mul(GRAIN.spread).mul(swing))).toVar();
};

const hashCell = (position: TslExpr<"vec3">, scale: FloatNode): FloatNode => {
  const cell = tslVec3(tslFloor(position.mul(scale))).toVar();
  const flat = hashPair(tslFloat(cell.x), tslFloat(cell.y));
  return hashPair(flat, tslFloat(cell.zz));
};

const evenOut = (noise: FloatNode, blend: FloatNode): FloatNode => {
  const edge = tslFloat(tslMin(blend, blend.oneMinus())).toVar();
  const rest = tslFloat(edge.oneMinus()).toVar();
  const area = edge.mul(TWICE).mul(rest);
  const far = tslFloat(noise.oneMinus()).toVar();
  const low = noise.mul(noise).div(area);
  const middle = noise.sub(edge.mul(MIDPOINT)).div(rest);
  const high = far.mul(far).div(area).oneMinus();
  const lower = tslSelect(noise.lessThan(edge), low, middle);
  return tslFloat(tslSelect(noise.lessThan(rest), lower, high));
};

const grainLevel = (place: TslInput): FloatNode => {
  const [across, up] = [tslLength(tslDFdx(place)), tslLength(tslDFdy(place))];
  const steepest = tslFloat(tslMax(across, up));
  const fineness = tslFloat(WHOLE).div(steepest.mul(GRAIN.scale));
  return tslFloat(tslLog2(fineness)).toVar();
};

export const tslAlphaHashThreshold = (position: TslInput): FloatNode => {
  const place = ensureFluent(position, "vec3");
  const level = grainLevel(place);
  const [coarse, fine] = [tslExp2(tslFloor(level)), tslExp2(tslCeil(level))];
  const near = hashCell(tslVec3(place), tslFloat(coarse));
  const next = hashCell(tslVec3(place), tslFloat(fine));
  const blend = tslFloat(tslFract(level)).toVar();
  const mixed = blend.oneMinus().mul(near).add(blend.mul(next));
  const noise = tslFloat(mixed).toVar();
  return tslFloat(tslClamp(evenOut(noise, blend), tslFloat(GRAIN.least), tslFloat(WHOLE)));
};
