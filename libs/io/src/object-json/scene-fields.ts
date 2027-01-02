import type { color } from "@effect-three/math/math";
import { fog, fogExp2 } from "@effect-three/shading/lights";
import { createSceneHandle } from "@effect-three/spatial/scene";
import { Effect, Option, Predicate, Record as EffRecord, Schema } from "effect";

import { HexColor, TurnList } from "#/scene-json/index.ts";
import type { WritableTexture } from "#/scene-json/index.ts";
import { IoFormatError } from "#/types.ts";

import { readerOf } from "./json-reader.ts";
import type { JsonReader } from "./json-reader.ts";
import type { ShelfStore } from "./shelves.ts";

export type SceneRoot = ReturnType<typeof createSceneHandle>;

type Fog = ReturnType<typeof fog>;

/** @hime5 effect-three.io.object-json.scene.textures */
export type ReadTextures = Readonly<Record<string, WritableTexture>>;

/** @hime5 effect-three.io.object-json.scene.linear-fog */
const LinearFogSchema = Schema.Struct({
  type: Schema.Literal("Fog"),
  name: Schema.optionalKey(Schema.String),
  color: HexColor,
  near: Schema.Finite,
  far: Schema.Finite,
});

/** @hime5 effect-three.io.object-json.scene.dense-fog */
const DenseFogSchema = Schema.Struct({
  type: Schema.Literal("FogExp2"),
  name: Schema.optionalKey(Schema.String),
  color: HexColor,
  density: Schema.Finite,
});

/** @hime5 effect-three.io.object-json.scene.backdrop */
const BackdropSchema = Schema.Union([HexColor, Schema.String]);

/** @hime5 effect-three.io.object-json.scene.schema */
const SceneSchema = Schema.Struct({
  background: Schema.optionalKey(BackdropSchema),
  backgroundBlurriness: Schema.optionalKey(Schema.Finite),
  backgroundIntensity: Schema.optionalKey(Schema.Finite),
  backgroundRotation: Schema.optionalKey(TurnList),
  environment: Schema.optionalKey(Schema.String),
  fog: Schema.Union([LinearFogSchema, DenseFogSchema]).pipe(Schema.optionalKey),
  environmentIntensity: Schema.optionalKey(Schema.Finite),
  environmentRotation: Schema.optionalKey(TurnList),
});

const isColor = Predicate.compose(
  Predicate.isObjectKeyword,
  (value): value is ReturnType<typeof color> & typeof value => "red" in value,
);

const isFog = Predicate.compose(
  Predicate.isObjectKeyword,
  (value): value is Fog & typeof value => "density" in value && "near" in value,
);

const whenSome = <Given, Made, Problem>(
  given: Option.Option<Given>,
  make: (value: Given) => Effect.Effect<Made, Problem>,
): Effect.Effect<Option.Option<Made>, Problem> =>
  given.pipe(
    Option.map((value) => make(value)),
    Effect.transposeOption,
  );

const encodeHex = Schema.encodeEffect(HexColor);

const encodeTurn = Schema.encodeEffect(TurnList);

const unwritable = (issue: Error): IoFormatError =>
  IoFormatError.make({ format: "scene json", reason: issue.message });

const fogJson = Effect.fn(function* fogJson(haze: Fog) {
  const hex = yield* encodeHex(haze.color);
  if (haze.kind === "exp2") {
    return { type: "FogExp2", name: "", color: hex, density: haze.density };
  }
  return { type: "Fog", name: "", color: hex, near: haze.near, far: haze.far };
});

const backdropJson = (
  background: unknown,
  shelves: ShelfStore,
): Effect.Effect<number | string, Error> => {
  if (isColor(background)) {
    return encodeHex(background);
  }
  return shelves.storeTexture(background);
};

export const sceneFields = Effect.fn(function* sceneFields(scene: SceneRoot, shelves: ShelfStore) {
  const haze = Option.filter(isFog)(scene.fog);
  const surroundings = yield* Effect.all(
    {
      background: whenSome(scene.background, (background) => backdropJson(background, shelves)),
      environment: whenSome(scene.environment, (environment) => shelves.storeTexture(environment)),
      fog: whenSome(haze, fogJson),
    },
    { concurrency: 1 },
  );
  const backgroundRotation = yield* encodeTurn(scene.backgroundRotation);
  const environmentRotation = yield* encodeTurn(scene.environmentRotation);
  return {
    ...EffRecord.getSomes<string, unknown>(surroundings),
    backgroundBlurriness: scene.backgroundBlurriness,
    backgroundIntensity: scene.backgroundIntensity,
    backgroundRotation,
    environmentIntensity: scene.environmentIntensity,
    environmentRotation,
  };
}, Effect.mapError(unwritable));

const fogFrom = (haze: NonNullable<(typeof SceneSchema.Type)["fog"]>): Fog => {
  if (haze.type === "FogExp2") {
    return fogExp2(haze);
  }
  return fog(haze);
};

const findTexture = (
  textures: ReadTextures,
  id: string,
): Effect.Effect<WritableTexture, IoFormatError> =>
  Effect.fromOption(EffRecord.get(textures, id)).pipe(
    Effect.mapError(() =>
      IoFormatError.make({ format: "scene json", reason: `the texture ${id} is not in the file` }),
    ),
  );

const readBackdrop = Effect.fn(function* readBackdrop(
  background: typeof BackdropSchema.Type,
  textures: ReadTextures,
) {
  if (Predicate.isString(background)) {
    return yield* findTexture(textures, background);
  }
  return background;
});

const readSceneFields = readerOf("scene json")(SceneSchema, (fields) => fields);

type SceneFields = typeof SceneSchema.Type;

const readBackdropLook = (fields: SceneFields, scene: SceneRoot): void => {
  Object.assign(scene, {
    backgroundBlurriness: fields.backgroundBlurriness ?? scene.backgroundBlurriness,
    backgroundIntensity: fields.backgroundIntensity ?? scene.backgroundIntensity,
    backgroundRotation: fields.backgroundRotation ?? scene.backgroundRotation,
  });
};

export const readScene = (textures: ReadTextures): JsonReader<SceneRoot> =>
  Effect.fn(function* readSceneRoot(source) {
    const fields = yield* readSceneFields(source);
    const scene = createSceneHandle();
    scene.background = yield* whenSome(Option.fromUndefinedOr(fields.background), (background) =>
      readBackdrop(background, textures),
    );
    scene.environment = yield* whenSome(Option.fromUndefinedOr(fields.environment), (id) =>
      findTexture(textures, id),
    );
    scene.fog = Option.fromUndefinedOr(fields.fog).pipe(Option.map(fogFrom));
    readBackdropLook(fields, scene);
    scene.environmentIntensity = fields.environmentIntensity ?? scene.environmentIntensity;
    scene.environmentRotation = fields.environmentRotation ?? scene.environmentRotation;
    return scene;
  });
