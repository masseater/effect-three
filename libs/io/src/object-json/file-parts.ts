import { Effect, Record as EffRecord, Schema } from "effect";

import { ImageSchema, materialFromJson, textureFromJson } from "#/scene-json/index.ts";
import type { PictureReader } from "#/scene-json/index.ts";

import { readShape } from "./curve-json.ts";
import { readGeometry } from "./geometry-json.ts";
import type { Geometry } from "./geometry-json.ts";
import { readerOf } from "./json-reader.ts";
import type { ReadTextures } from "./scene-fields.ts";

/** @hime5 effect-three.io.object-json.file-parts.parts */
export interface FileParts {
  readonly geometries: Readonly<Record<string, Geometry>>;
  readonly materials: Readonly<Record<string, object>>;
  readonly textures: ReadTextures;
}

/** @hime5 effect-three.io.object-json.file-parts.entries */
const Entries = Schema.Array(Schema.Unknown).pipe(Schema.optionalKey);

/** @hime5 effect-three.io.object-json.file-parts.schema */
const PartsSchema = Schema.Struct({
  shapes: Entries,
  geometries: Entries,
  images: Schema.Array(ImageSchema).pipe(Schema.optionalKey),
  textures: Entries,
  materials: Entries,
});

const readLists = readerOf("object json")(PartsSchema, (fields) => fields);

const named = <Part>(
  sources: readonly unknown[] | undefined,
  read: (source: unknown) => Effect.Effect<readonly [string, Part], Error>,
): Effect.Effect<Readonly<Record<string, Part>>, Error> =>
  Effect.forEach(sources ?? [], read, { concurrency: 1 }).pipe(
    Effect.map((entries) => EffRecord.fromEntries(entries)),
  );

export const readParts = Effect.fn(function* readParts(
  source: unknown,
  readPicture: PictureReader,
) {
  const lists = yield* readLists(source);
  const shapes = yield* named(lists.shapes, readShape);
  const readSolid = readGeometry(shapes);
  const geometries = yield* named(lists.geometries, (entry) =>
    readSolid(entry).pipe(Effect.map((geometry) => [geometry.uuid, geometry] as const)),
  );
  const images = EffRecord.fromIterableBy(lists.images ?? [], ({ uuid }) => uuid);
  const textures = yield* named(lists.textures, (entry) =>
    textureFromJson(entry, images, readPicture).pipe(
      Effect.map((texture) => [texture.id, texture] as const),
    ),
  );
  const materials = yield* named(lists.materials, (entry) =>
    materialFromJson(entry, textures).pipe(
      Effect.map((material) => [material.id, material] as const),
    ),
  );
  return { geometries, materials, textures };
});
