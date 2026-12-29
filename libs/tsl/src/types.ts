/** @hime5 effect-three.types.tsl-type-tag */
export type TslTypeTag =
  | "float"
  | "int"
  | "uint"
  | "bool"
  | "vec2"
  | "vec3"
  | "vec4"
  | "ivec2"
  | "uvec2"
  | "uvec3"
  | "mat3"
  | "mat4"
  | "void";

export type TslScalarValueTag = Extract<TslTypeTag, "float" | "int" | "uint" | "bool">;

export type TslNumericScalarTag = Extract<TslTypeTag, "float" | "int" | "uint">;

export type TslIntScalarTag = Extract<TslTypeTag, "int" | "uint">;

export type TslIntVec2Tag = Extract<TslTypeTag, "ivec2" | "uvec2">;

export type TslFloatVec23Tag = Extract<TslTypeTag, "vec2" | "vec3">;

export type TslFloatVec34Tag = Extract<TslTypeTag, "vec3" | "vec4">;

/** @hime5 effect-three.types.tsl-stage */
export type TslStage = "vertex" | "fragment" | "compute";
