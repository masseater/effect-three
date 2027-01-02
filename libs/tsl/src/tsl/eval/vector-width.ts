import type { TslTypeTag } from "#/tsl/contract.ts";

/** @hime5 effect-three.tsl.shared.vector-widths */
const VECTOR_WIDTHS: Readonly<Record<TslTypeTag, number>> = {
  float: 1,
  int: 1,
  uint: 1,
  bool: 1,
  vec2: 2,
  vec3: 3,
  vec4: 4,
  ivec2: 2,
  uvec2: 2,
  uvec3: 3,
  mat3: 3,
  mat4: 4,
  void: 0,
};

export const vectorWidthOf = (tag: TslTypeTag): number => VECTOR_WIDTHS[tag];
