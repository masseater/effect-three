import { ONE, TWO } from "@effect-three/numbers";
import { Option } from "effect";

import { tslFacetDirection, tslNegateOnBackSide } from "./builtins.ts";
import type { TslInput } from "./coerce.ts";
import { ensureFluent, tslVec2, tslVec3 } from "./constructors.ts";
import { tslUnpackNormal } from "./coordinates.ts";
import type { Vec3Expr } from "./fluent-types.ts";
import { tslNormalize } from "./math-fluent.ts";
import { tslTransformNormalToView } from "./model-nodes.ts";
import { tslTbnViewMatrix } from "./tangent-nodes.ts";

type TexelNode = ReturnType<typeof ensureFluent>;

/** @hime5 effect-three.tsl.normal-map-node.unpackers */
const UNPACKERS = {
  none: (texel: TexelNode) => tslVec3(texel),
  rg: (texel: TexelNode) => tslUnpackNormal(texel.xy),
  ga: (texel: TexelNode) => tslUnpackNormal(texel.yw),
} as const;

/** @hime5 effect-three.tsl.normal-map-node.options */
interface NormalMapOptions {
  readonly scale?: TslInput;
  readonly packing?: keyof typeof UNPACKERS;
}

const spreadTexel = (texel: TslInput): TexelNode => ensureFluent(texel, "vec4").mul(TWO).sub(ONE);

const scaleSlope = (bent: Vec3Expr, scale: TslInput): Vec3Expr => {
  const size = tslVec2(scale).mul(tslFacetDirection());
  return tslVec3(bent.xy.mul(size), bent.zz);
};

export const tslNormalMap = (
  texel: TslInput,
  { scale, packing = "none" }: NormalMapOptions = {},
): Vec3Expr => {
  const unpacked = UNPACKERS[packing](spreadTexel(texel));
  const bent = Option.match(Option.fromUndefinedOr(scale), {
    onNone: () => unpacked,
    onSome: (size) => scaleSlope(unpacked, size),
  });
  return tslVec3(tslNormalize(tslTbnViewMatrix().mul(bent)));
};

export const tslObjectNormalMap = (texel: TslInput): Vec3Expr => {
  const bent = tslVec3(spreadTexel(texel));
  return tslTransformNormalToView(tslNegateOnBackSide(bent));
};
