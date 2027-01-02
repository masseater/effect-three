import { VEC2_SIZE, VEC3_SIZE, VEC4_SIZE, WHOLE } from "@effect-three/numbers";

import type { TslNumericScalarTag, TslTypeTag } from "#/tsl/contract.ts";
import { isSignedIntTag, isUnsignedIntTag, isVectorLikeTag, scalarTagOf } from "#/tsl/shared.ts";

export const swizzleScalarTag = (targetTag: TslTypeTag): TslNumericScalarTag => {
  if (isSignedIntTag(targetTag)) {
    return "int";
  }
  if (isUnsignedIntTag(targetTag)) {
    return "uint";
  }
  return "float";
};

export const swizzleVec2Tag = (
  targetTag: TslTypeTag,
): Extract<TslTypeTag, "vec2" | "ivec2" | "uvec2"> => {
  if (isSignedIntTag(targetTag)) {
    return "ivec2";
  }
  if (isUnsignedIntTag(targetTag)) {
    return "uvec2";
  }
  return "vec2";
};

export const swizzleVec3Tag = (targetTag: TslTypeTag): Extract<TslTypeTag, "vec3" | "uvec3"> => {
  if (isUnsignedIntTag(targetTag)) {
    return "uvec3";
  }
  return "vec3";
};

export const swizzleTypeTag = (targetTag: TslTypeTag, mask: string): TslTypeTag => {
  const len = mask.length;
  if (len === WHOLE) {
    return swizzleScalarTag(targetTag);
  }
  if (len === VEC2_SIZE) {
    return swizzleVec2Tag(targetTag);
  }
  if (len === VEC3_SIZE) {
    return swizzleVec3Tag(targetTag);
  }
  if (len === VEC4_SIZE) {
    return "vec4";
  }
  return "float";
};

export const elementResultTag = (targetTag: TslTypeTag): TslTypeTag => {
  if (targetTag === "mat4") {
    return "vec4";
  }
  if (targetTag === "mat3") {
    return "vec3";
  }
  if (isVectorLikeTag(targetTag)) {
    return scalarTagOf(targetTag);
  }
  return targetTag;
};
