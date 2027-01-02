import { parseClipJson } from "@effect-three/runtime/animation";
import type { createLod } from "@effect-three/spatial/scene";
import { createObject3D } from "@effect-three/spatial/scene";
import { Effect, Option, Predicate, Record as EffRecord, Schema } from "effect";

import type { PictureReader } from "#/scene-json/index.ts";
import type { IoFormatError } from "#/types.ts";

import { readParts } from "./file-parts.ts";
import type { FileParts } from "./file-parts.ts";
import { jsonIssue, readByType, readerOf } from "./json-reader.ts";
import type { JsonReader } from "./json-reader.ts";
import type { Light } from "./light-json.ts";
import { nodeReaders } from "./node-reader.ts";
import { LevelsSchema, ObjectFieldsSchema, fillNode } from "./object-fields.ts";
import type { SceneNode } from "./object-fields.ts";

type LodNode = ReturnType<typeof createLod>;

/** @hime5 effect-three.io.object-json.object-reader.format */
const FORMAT = "object json";

/** @hime5 effect-three.io.object-json.object-reader.entries */
const Entries = Schema.Array(Schema.Unknown).pipe(Schema.optionalKey);

/** @hime5 effect-three.io.object-json.object-reader.root */
const RootSchema = Schema.Struct({ object: Schema.Unknown, animations: Entries });

/** @hime5 effect-three.io.object-json.object-reader.family */
const FamilySchema = Schema.Struct({
  children: Entries,
  target: Schema.optionalKey(Schema.String),
  map: Schema.optionalKey(Schema.String),
  count: Schema.optionalKey(Schema.Finite),
});

const readPart = readerOf(FORMAT);

const isLod = (node: SceneNode): node is LodNode => "levels" in node;

const isLight = (node: SceneNode): node is Light & SceneNode => "lightKind" in node;

const fillLevels = Effect.fn(function* fillLevels(lod: LodNode, source: unknown) {
  const { levels, ...behavior } = yield* readPart(LevelsSchema, (fields) => fields)(source);
  Object.assign(lod, behavior);
  for (const { object, distance, hysteresis } of levels) {
    const child = lod.getObjectByProperty("uuid", object);
    if (Option.isSome(child)) {
      lod.addLevel(child.value, distance, hysteresis);
    }
  }
});

const finishNode = Effect.fn(function* finishNode(node: SceneNode, source: unknown) {
  if (isLod(node)) {
    yield* fillLevels(node, source);
  }
});

class TreeReader {
  readonly #parts: FileParts;
  readonly #readNode: JsonReader<SceneNode>;
  readonly #aims: (readonly [Light, string])[] = [];

  public constructor(parts: FileParts) {
    this.#parts = parts;
    this.#readNode = readByType(FORMAT, nodeReaders(parts));
  }

  #fillLight(light: Light, { target, map }: typeof FamilySchema.Type): void {
    if (Predicate.isNotUndefined(target)) {
      this.#aims.push([light, target]);
    }
    const picture = Option.fromUndefinedOr(map).pipe(
      Option.flatMap((id) => EffRecord.get(this.#parts.textures, id)),
    );
    if (Option.isSome(picture) && picture.value.kind !== "cube") {
      light.beam = { ...light.beam, map: picture.value };
    }
  }

  public read(source: unknown): Effect.Effect<SceneNode, IoFormatError> {
    return Effect.all(
      [
        this.#readNode(source),
        readPart(ObjectFieldsSchema, (fields) => fields)(source),
        readPart(FamilySchema, (fields) => fields)(source),
      ],
      { concurrency: 1 },
    ).pipe(
      Effect.flatMap(([node, fields, family]) => {
        fillNode(node, fields);
        if (isLight(node)) {
          this.#fillLight(node, family);
        }
        if ("count" in node && Predicate.isNotUndefined(family.count)) {
          Object.assign(node, { count: family.count });
        }
        return this.#readChildren(node, family).pipe(
          Effect.andThen(finishNode(node, source)),
          Effect.as(node),
        );
      }),
    );
  }

  #readChildren(
    node: SceneNode,
    { children = [] }: typeof FamilySchema.Type,
  ): Effect.Effect<void, IoFormatError> {
    return Effect.forEach(
      children,
      (child) => this.read(child).pipe(Effect.map((made) => node.add(made))),
      { concurrency: 1, discard: true },
    );
  }

  public aimLights(root: SceneNode): void {
    for (const [light, id] of this.#aims) {
      const found = root.getObjectByProperty("uuid", id);
      if (Option.isSome(found) && "userData" in found.value) {
        Object.assign(light, { target: found.value });
      } else {
        light.target = createObject3D();
      }
    }
  }
}

type Clip = Effect.Success<ReturnType<typeof parseClipJson>>;

/** @hime5 effect-three.io.object-json.object-reader.loaded */
export interface ReadScene {
  readonly object: SceneNode;
  readonly animations: readonly Clip[];
}

export const objectFromJson: (
  source: unknown,
  readPicture: PictureReader,
) => Effect.Effect<ReadScene, IoFormatError> = Effect.fn(
  function* objectFromJson(source: unknown, readPicture: PictureReader) {
    const { object: root, animations: clips = [] } = yield* readPart(
      RootSchema,
      (fields) => fields,
    )(source);
    const parts = yield* readParts(source, readPicture);
    const animations = yield* Effect.forEach(clips, (clip) => parseClipJson(clip), {
      concurrency: 1,
    });
    const reader = new TreeReader(parts);
    const object = yield* reader.read(root);
    reader.aimLights(object);
    return { object, animations };
  },
  Effect.mapError(jsonIssue(FORMAT)),
);
