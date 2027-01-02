import { basicMaterial, depthMaterial, normalMaterial } from "@effect-three/shading/materials";
import { createDataTextureHandle } from "@effect-three/shading/textures";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import {
  Array as EffArray,
  Effect,
  Equal,
  Option,
  Predicate,
  Record as EffRecord,
  Schema,
  String as EffString,
  pipe,
  Struct,
} from "effect";
import { boolean, double, integer, record } from "fast-check";
import {
  AddOperation,
  AdditiveBlending,
  AlwaysDepth,
  AlwaysStencilFunc,
  BackSide,
  BasicDepthPacking,
  Color,
  ConstantAlphaFactor,
  ConstantColorFactor,
  CustomBlending,
  DataTexture,
  DecrementStencilOp,
  DecrementWrapStencilOp,
  DoubleSide,
  DstAlphaFactor,
  DstColorFactor,
  EqualDepth,
  EqualStencilFunc,
  GreaterDepth,
  GreaterEqualDepth,
  GreaterEqualStencilFunc,
  GreaterStencilFunc,
  IncrementStencilOp,
  IncrementWrapStencilOp,
  InvertStencilOp,
  LessDepth,
  LessEqualStencilFunc,
  LessStencilFunc,
  LineBasicMaterial,
  LineDashedMaterial,
  MaterialLoader,
  MaxEquation,
  MeshBasicMaterial,
  MeshDepthMaterial,
  MeshLambertMaterial,
  MeshMatcapMaterial,
  MeshNormalMaterial,
  MeshPhongMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  MeshToonMaterial,
  MinEquation,
  MixOperation,
  MultiplyBlending,
  NeverDepth,
  NeverStencilFunc,
  NoBlending,
  NotEqualDepth,
  NotEqualStencilFunc,
  ObjectSpaceNormalMap,
  OneFactor,
  OneMinusConstantAlphaFactor,
  OneMinusConstantColorFactor,
  OneMinusDstAlphaFactor,
  OneMinusDstColorFactor,
  OneMinusSrcColorFactor,
  PointsMaterial,
  RGBADepthPacking,
  RGBDepthPacking,
  RGDepthPacking,
  ReplaceStencilOp,
  ReverseSubtractEquation,
  ShadowMaterial,
  SpriteMaterial,
  SrcAlphaSaturateFactor,
  SrcColorFactor,
  SubtractEquation,
  SubtractiveBlending,
  Vector2,
  ZeroFactor,
  ZeroStencilOp,
} from "three";
import type { Material } from "three";

import { materialFromJson, materialToJson } from "./index.ts";

type OwnMaterial = ReturnType<typeof basicMaterial>;

/** @hime5 effect-three.test.material-json.plan */
const JSON_PLAN = {
  runs: 300,

  brightest: 16_777_215,
  strongest: 4,
  choices: 10_000,
} as const;

/** @hime5 effect-three.test.material-json.seed */
const JSON_SEED = 1;

/** @hime5 effect-three.test.material-json.seeds */
const FIXED_SEEDS = [JSON_SEED];

/** @hime5 effect-three.test.material-json.makers */
const MAKERS: Readonly<Record<string, () => Material>> = {
  basic: (): Material => new MeshBasicMaterial(),
  lambert: (): Material => new MeshLambertMaterial(),
  phong: (): Material => new MeshPhongMaterial(),
  toon: (): Material => new MeshToonMaterial(),
  normal: (): Material => new MeshNormalMaterial(),
  depth: (): Material => new MeshDepthMaterial(),
  matcap: (): Material => new MeshMatcapMaterial(),
  shadow: (): Material => new ShadowMaterial(),
  sprite: (): Material => new SpriteMaterial(),
  points: (): Material => new PointsMaterial(),
  "line-basic": (): Material => new LineBasicMaterial(),
  "line-dashed": (): Material => new LineDashedMaterial(),
  standard: (): Material => new MeshStandardMaterial(),
  physical: (): Material => new MeshPhysicalMaterial(),
};

/** @hime5 effect-three.test.material-json.constants */
const CONSTANT_CASES: Readonly<Record<string, readonly [Partial<OwnMaterial>, number]>> = {
  "side back": [{ side: "back" }, BackSide],
  "side double": [{ side: "double" }, DoubleSide],
  "blending none": [{ blending: "none" }, NoBlending],
  "blending additive": [{ blending: "additive" }, AdditiveBlending],
  "blending subtractive": [{ blending: "subtractive" }, SubtractiveBlending],
  "blending multiply": [{ blending: "multiply" }, MultiplyBlending],
  "blending custom": [{ blending: "custom" }, CustomBlending],
  "blendEquation subtract": [{ blendEquation: "subtract" }, SubtractEquation],
  "blendEquation reverse": [{ blendEquation: "reverse-subtract" }, ReverseSubtractEquation],
  "blendEquation min": [{ blendEquation: "min" }, MinEquation],
  "blendEquation max": [{ blendEquation: "max" }, MaxEquation],
  "blendSrc zero": [{ blendSrc: "zero" }, ZeroFactor],
  "blendSrc one": [{ blendSrc: "one" }, OneFactor],
  "blendSrc src-color": [{ blendSrc: "src-color" }, SrcColorFactor],
  "blendSrc one-minus-src-color": [{ blendSrc: "one-minus-src-color" }, OneMinusSrcColorFactor],
  "blendSrc dst-alpha": [{ blendSrc: "dst-alpha" }, DstAlphaFactor],
  "blendSrc one-minus-dst-alpha": [{ blendSrc: "one-minus-dst-alpha" }, OneMinusDstAlphaFactor],
  "blendSrc dst-color": [{ blendSrc: "dst-color" }, DstColorFactor],
  "blendSrc one-minus-dst-color": [{ blendSrc: "one-minus-dst-color" }, OneMinusDstColorFactor],
  "blendSrc src-alpha-saturate": [{ blendSrc: "src-alpha-saturate" }, SrcAlphaSaturateFactor],
  "blendSrc constant-color": [{ blendSrc: "constant-color" }, ConstantColorFactor],
  "blendSrc one-minus-constant-color": [
    { blendSrc: "one-minus-constant-color" },
    OneMinusConstantColorFactor,
  ],
  "blendSrc constant-alpha": [{ blendSrc: "constant-alpha" }, ConstantAlphaFactor],
  "blendSrc one-minus-constant-alpha": [
    { blendSrc: "one-minus-constant-alpha" },
    OneMinusConstantAlphaFactor,
  ],
  "depthFunc never": [{ depthFunc: "never" }, NeverDepth],
  "depthFunc always": [{ depthFunc: "always" }, AlwaysDepth],
  "depthFunc less": [{ depthFunc: "less" }, LessDepth],
  "depthFunc equal": [{ depthFunc: "equal" }, EqualDepth],
  "depthFunc greater-equal": [{ depthFunc: "greater-equal" }, GreaterEqualDepth],
  "depthFunc greater": [{ depthFunc: "greater" }, GreaterDepth],
  "depthFunc not-equal": [{ depthFunc: "not-equal" }, NotEqualDepth],
  "stencilFunc never": [{ stencilFunc: "never" }, NeverStencilFunc],
  "stencilFunc less": [{ stencilFunc: "less" }, LessStencilFunc],
  "stencilFunc equal": [{ stencilFunc: "equal" }, EqualStencilFunc],
  "stencilFunc less-equal": [{ stencilFunc: "less-equal" }, LessEqualStencilFunc],
  "stencilFunc greater": [{ stencilFunc: "greater" }, GreaterStencilFunc],
  "stencilFunc not-equal": [{ stencilFunc: "not-equal" }, NotEqualStencilFunc],
  "stencilFunc greater-equal": [{ stencilFunc: "greater-equal" }, GreaterEqualStencilFunc],
  "stencilFunc always": [{ stencilFunc: "always" }, AlwaysStencilFunc],
  "stencilFail zero": [{ stencilFail: "zero" }, ZeroStencilOp],
  "stencilFail replace": [{ stencilFail: "replace" }, ReplaceStencilOp],
  "stencilFail invert": [{ stencilFail: "invert" }, InvertStencilOp],
  "stencilFail increment": [{ stencilFail: "increment-clamp" }, IncrementStencilOp],
  "stencilFail decrement": [{ stencilFail: "decrement-clamp" }, DecrementStencilOp],
  "stencilFail increment-wrap": [{ stencilFail: "increment-wrap" }, IncrementWrapStencilOp],
  "stencilFail decrement-wrap": [{ stencilFail: "decrement-wrap" }, DecrementWrapStencilOp],
  "depthPacking basic": [{ depthPacking: "basic" }, BasicDepthPacking],
  "depthPacking rgba": [{ depthPacking: "rgba" }, RGBADepthPacking],
  "depthPacking rgb": [{ depthPacking: "rgb" }, RGBDepthPacking],
  "depthPacking rg": [{ depthPacking: "rg" }, RGDepthPacking],
  "combine mix": [{ combine: "mix", envMap: createDataTextureHandle() }, MixOperation],
  "combine add": [{ combine: "add", envMap: createDataTextureHandle() }, AddOperation],
  "normalMapType object": [
    { normalMapType: "object-space", normalMap: createDataTextureHandle() },
    ObjectSpaceNormalMap,
  ],
};

/** @hime5 effect-three.test.material-json.constant-makers */
const CONSTANT_MAKERS: Readonly<Record<string, typeof basicMaterial>> = {
  depthPacking: depthMaterial,
  normalMapType: normalMaterial,
};

/** @hime5 effect-three.test.material-json.numbers */
const NUMBER_NAMES: ReadonlySet<string> = new Set([
  "opacity",
  "alphaTest",
  "blendAlpha",
  "stencilRef",
  "polygonOffsetFactor",
  "polygonOffsetUnits",
  "roughness",
  "metalness",
  "sheen",
  "sheenRoughness",
  "emissiveIntensity",
  "specularIntensity",
  "shininess",
  "clearcoat",
  "clearcoatRoughness",
  "diffuseRoughness",
  "dispersion",
  "retroreflectivity",
  "iridescence",
  "iridescenceIOR",
  "iridescenceThicknessMinimum",
  "iridescenceThicknessMaximum",
  "anisotropyRotation",
  "transmission",
  "thickness",
  "attenuationDistance",
  "envMapIntensity",
  "reflectivity",
  "refractionRatio",
  "lightMapIntensity",
  "aoMapIntensity",
  "bumpScale",
  "displacementScale",
  "displacementBias",
  "size",
  "rotation",
  "linewidth",
  "dashSize",
  "gapSize",
  "scale",
  "wireframeLinewidth",
]);

/** @hime5 effect-three.test.material-json.shape */
interface MaterialShape {
  readonly kind: number;
  readonly strength: number;
  readonly hex: number;
  readonly isFlipped: boolean;
  readonly isChanged: boolean;
  readonly hasMaps: boolean;
  readonly constant: number;
}

/** @hime5 effect-three.test.material-json.default-shape */
const DEFAULT_SHAPE: MaterialShape = {
  kind: 0,
  strength: 1,
  hex: 0,
  isFlipped: false,
  isChanged: false,
  hasMaps: false,
  constant: 0,
};

const chosen = <TEntry>(
  table: Readonly<Record<string, TEntry>>,
  choice: number,
): Option.Option<readonly [string, TEntry]> => {
  const entries = EffRecord.toEntries(table);
  return EffArray.get(entries, choice % entries.length);
};

const propertiesOf = (material: Material): Readonly<Record<string, unknown>> =>
  Struct.pick(material, Struct.keys(material));

const isMapName = (name: string): boolean =>
  EffString.endsWith("Map")(name) || name === "map" || name === "matcap";

const changedTint = (before: unknown, { strength, hex }: MaterialShape): unknown => {
  if (before instanceof Color) {
    return new Color().setHex(hex);
  }
  if (before instanceof Vector2) {
    return new Vector2(strength, hex);
  }
  return before;
};

const changedValue = (name: string, before: unknown, shape: MaterialShape): unknown => {
  const { strength, isFlipped, hasMaps } = shape;
  if (Predicate.isNumber(before) && NUMBER_NAMES.has(name)) {
    return strength;
  }
  if (Predicate.isBoolean(before) && !EffString.startsWith("is")(name)) {
    return before !== isFlipped;
  }
  if (Predicate.isNull(before) && isMapName(name) && hasMaps) {
    return new DataTexture();
  }
  return changedTint(before, shape);
};

const upstreamMaterial = (shape: MaterialShape): Material => {
  const material = Option.match(chosen(MAKERS, shape.kind), {
    onNone: () => new MeshBasicMaterial(),
    onSome: ([, make]) => make(),
  });
  if (shape.isChanged) {
    const changes = pipe(
      propertiesOf(material),
      EffRecord.map((before, name) => changedValue(name, before, shape)),
    );
    Object.assign(material, changes);
    material.name = String(shape.kind);
    material.userData = { weight: shape.strength };
  }
  return material;
};

/** @hime5 effect-three.test.material-json.text */
const TextSchema = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown));

/** @hime5 effect-three.test.material-json.collected */
const COLLECTED_NAMES: ReadonlySet<string> = new Set(["metadata", "textures", "images"]);

const settled = Effect.fn(function* settled(json: Readonly<Record<string, unknown>>) {
  const text = yield* Schema.encodeEffect(TextSchema)(json);
  const entries = yield* Schema.decodeEffect(TextSchema)(text);
  return pipe(
    entries,
    EffRecord.filter((_value, name) => !COLLECTED_NAMES.has(name)),
  );
});

const texturesOf = (material: Material): Readonly<Record<string, DataTexture>> =>
  pipe(
    EffRecord.values(propertiesOf(material)),
    EffArray.filter((value) => value instanceof DataTexture),
    EffArray.map((texture) => [texture.uuid, texture] as const),
    EffRecord.fromEntries,
  );

const namedTextures = (material: Material): Parameters<typeof materialFromJson>[1] =>
  pipe(
    texturesOf(material),
    EffRecord.map(({ uuid }) => createDataTextureHandle({ id: uuid })),
  );

const readsBack = Effect.fn(function* readsBack(shape: MaterialShape) {
  const upstream = upstreamMaterial(shape);
  const json = yield* settled({ ...upstream.toJSON() });
  const material = yield* materialFromJson(json, namedTextures(upstream));
  const written = yield* materialToJson(material);
  const again = new MaterialLoader().setTextures(texturesOf(upstream)).parse(json);
  const own = yield* settled(written);
  const expected = yield* settled({ ...again.toJSON() });
  return Equal.equals(own, expected);
});

const writesDefaults = Effect.fn(function* writesDefaults({ kind }: MaterialShape) {
  const upstream = upstreamMaterial({ ...DEFAULT_SHAPE, kind });
  const json = yield* settled({ ...upstream.toJSON() });
  const { type, uuid } = upstream;
  const material = yield* materialFromJson({ type, uuid, toneMapped: true });
  const written = yield* materialToJson(material);
  const own = yield* settled(written);
  return Equal.equals(own, json);
});

const entryOf = (material: OwnMaterial, name: string): Option.Option<readonly [string, unknown]> =>
  EffArray.findFirst(EffRecord.toEntries(material), ([known]) => known === name);

const writesConstant = Effect.fn(function* writesConstant({ constant }: MaterialShape) {
  const [label, [options, expected]] = yield* Effect.fromOption(chosen(CONSTANT_CASES, constant));
  const [name] = EffString.split(label, " ");
  const make = CONSTANT_MAKERS[name] ?? basicMaterial;
  const material = make(options);
  const written = yield* materialToJson(material);
  const json = yield* settled(written);
  const readAgain = yield* materialFromJson(json);
  const isHeld = Equal.equals(entryOf(readAgain, name), entryOf(material, name));
  return json[name] === expected && isHeld;
});

oracleProperty({
  id: "effect-three.io.material-json-matches-three",
  owns: ["src/scene-json/material-json.ts#materialFromJson"],
  law: {
    statement: "A material file keeps every key and number three writes, in both directions.",
    authority: "three@0.188.0 Material.toJSON and MaterialLoader",
    limits: "The fourteen built-in materials, without shader text or node graphs.",
  },
  histories: {
    arbitrary: record({
      kind: integer({ min: 0, max: JSON_PLAN.choices }),
      strength: double({ min: 0, max: JSON_PLAN.strongest, noNaN: true }),
      hex: integer({ min: 0, max: JSON_PLAN.brightest }),
      isFlipped: boolean(),
      isChanged: boolean(),
      hasMaps: boolean(),
      constant: integer({ min: 0, max: JSON_PLAN.choices }),
    }),
    runs: JSON_PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: (shape, observe) =>
    Effect.runPromise(
      Effect.all(
        {
          "reads back": readsBack(shape),
          "writes defaults": writesDefaults(shape),
          "writes constant": writesConstant(shape),
        },
        { concurrency: 1 },
      ).pipe(
        Effect.tap((results) =>
          Effect.sync(() => {
            for (const [name, isSame] of EffRecord.toEntries(results)) {
              observe(name, isSame);
            }
          }),
        ),
        Effect.asVoid,
      ),
    ),
  check: (_shape, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three material file", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
