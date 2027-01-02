import type { standardMaterial } from "@effect-three/shading/materials";
import type { dataTexture } from "@effect-three/shading/textures";
import { Effect, Option, Record as EffRecord, Schema, SchemaGetter, SchemaIssue } from "effect";

type Material = ReturnType<typeof standardMaterial>;

type Texture = ReturnType<typeof dataTexture>;

/** @hime5 effect-three.io.scene-json.codes.table */
type Codes<TMode extends string, TCode> = Readonly<Record<TMode, TCode>>;

const meaningOf =
  <TMode extends string, TCode extends number | string>(codes: Codes<TMode, TCode>) =>
  (code: TCode): Effect.Effect<TMode, SchemaIssue.Issue> =>
    Option.match(
      EffRecord.findFirst(codes, (known) => known === code),
      {
        onNone: () =>
          Effect.fail(
            new SchemaIssue.InvalidValue(
              { message: `the constant ${String(code)} has no meaning here` },
              code,
            ),
          ),
        onSome: ([mode]) => Effect.succeed(mode),
      },
    );

const codeOf = <TMode extends string>(codes: Codes<TMode, number>): Schema.Codec<TMode, number> => {
  const meaning = {
    decode: SchemaGetter.transformEffect(meaningOf(codes)),
    encode: SchemaGetter.transform((mode: TMode) => codes[mode]),
  };
  const modes = Schema.Literals(EffRecord.keys(codes));
  return Schema.Finite.pipe(Schema.decodeTo(modes, meaning));
};

/** @hime5 effect-three.io.scene-json.codes.side */
export const SideCode = codeOf<Material["side"]>({ front: 0, back: 1, double: 2 });

/** @hime5 effect-three.io.scene-json.codes.blending */
export const BlendingCode = codeOf<Material["blending"]>({
  none: 0,
  normal: 1,
  additive: 2,
  subtractive: 3,
  multiply: 4,
  custom: 5,
});

/** @hime5 effect-three.io.scene-json.codes.blend-equation */
export const BlendEquationCode = codeOf<Material["blendEquation"]>({
  add: 100,
  subtract: 101,
  "reverse-subtract": 102,
  min: 103,
  max: 104,
});

/** @hime5 effect-three.io.scene-json.codes.blend-factor */
export const BlendFactorCode = codeOf<Material["blendSrc"]>({
  zero: 200,
  one: 201,
  "src-color": 202,
  "one-minus-src-color": 203,
  "src-alpha": 204,
  "one-minus-src-alpha": 205,
  "dst-alpha": 206,
  "one-minus-dst-alpha": 207,
  "dst-color": 208,
  "one-minus-dst-color": 209,
  "src-alpha-saturate": 210,
  "constant-color": 211,
  "one-minus-constant-color": 212,
  "constant-alpha": 213,
  "one-minus-constant-alpha": 214,
});

/** @hime5 effect-three.io.scene-json.codes.depth-func */
export const DepthFuncCode = codeOf<Material["depthFunc"]>({
  never: 0,
  always: 1,
  less: 2,
  "less-equal": 3,
  equal: 4,
  "greater-equal": 5,
  greater: 6,
  "not-equal": 7,
});

/** @hime5 effect-three.io.scene-json.codes.stencil-func */
export const StencilFuncCode = codeOf<Material["stencilFunc"]>({
  never: 512,
  less: 513,
  equal: 514,
  "less-equal": 515,
  greater: 516,
  "not-equal": 517,
  "greater-equal": 518,
  always: 519,
});

/** @hime5 effect-three.io.scene-json.codes.stencil-op */
export const StencilOpCode = codeOf<Material["stencilFail"]>({
  zero: 0,
  keep: 7680,
  replace: 7681,
  "increment-clamp": 7682,
  "decrement-clamp": 7683,
  "increment-wrap": 34_055,
  "decrement-wrap": 34_056,
  invert: 5386,
});

/** @hime5 effect-three.io.scene-json.codes.combine */
export const CombineCode = codeOf<Material["combine"]>({ multiply: 0, mix: 1, add: 2 });

/** @hime5 effect-three.io.scene-json.codes.normal-map */
export const NormalMapCode = codeOf<Material["normalMapType"]>({
  "tangent-space": 0,
  "object-space": 1,
});

/** @hime5 effect-three.io.scene-json.codes.depth-packing */
export const DepthPackingCode = codeOf<Material["depthPacking"]>({
  basic: 3200,
  rgba: 3201,
  rgb: 3202,
  rg: 3203,
});

/** @hime5 effect-three.io.scene-json.codes.mapping */
export const MappingCode = codeOf<Texture["mapping"]>({
  uv: 300,
  "cube-reflection": 301,
  "cube-refraction": 302,
  "equirectangular-reflection": 303,
  "equirectangular-refraction": 304,
});

/** @hime5 effect-three.io.scene-json.codes.wrap */
export const WrapCode = codeOf<Texture["wrapS"]>({
  repeat: 1000,
  "clamp-to-edge": 1001,
  "mirrored-repeat": 1002,
});

/** @hime5 effect-three.io.scene-json.codes.filter */
export const FilterCode = codeOf<Texture["minFilter"]>({
  nearest: 1003,
  "nearest-mipmap-nearest": 1004,
  "nearest-mipmap-linear": 1005,
  linear: 1006,
  "linear-mipmap-nearest": 1007,
  "linear-mipmap-linear": 1008,
});

/** @hime5 effect-three.io.scene-json.codes.color-space-names */
const COLOR_SPACE_NAMES: Codes<Texture["colorSpace"], string> = {
  srgb: "srgb",
  "linear-srgb": "srgb-linear",
  "display-p3": "display-p3",
  "no-color-space": "",
};

/** @hime5 effect-three.io.scene-json.codes.color-space-meaning */
const COLOR_SPACE_MEANING = {
  decode: SchemaGetter.transformEffect(meaningOf(COLOR_SPACE_NAMES)),
  encode: SchemaGetter.transform((space: Texture["colorSpace"]) => COLOR_SPACE_NAMES[space]),
};

/** @hime5 effect-three.io.scene-json.codes.color-space-modes */
const COLOR_SPACES = Schema.Literals(EffRecord.keys(COLOR_SPACE_NAMES));

/** @hime5 effect-three.io.scene-json.codes.color-space */
export const ColorSpaceName = Schema.String.pipe(
  Schema.decodeTo(COLOR_SPACES, COLOR_SPACE_MEANING),
);
