import { clipToJson } from "@effect-three/runtime/animation";
import { Array as EffArray, Effect, Option, Predicate, Struct } from "effect";

import {
  materialTextures,
  materialToJson,
  textureImageToJson,
  textureToJson,
} from "#/scene-json/index.ts";
import type { PictureWriter, WritableTexture } from "#/scene-json/index.ts";
import { IoFormatError } from "#/types.ts";

import type { Geometry } from "./geometry-json.ts";
import { jsonIssue } from "./json-reader.ts";

type Clip = Parameters<typeof clipToJson>[0];

type Material = Parameters<typeof materialToJson>[0];

/** @hime5 effect-three.io.object-json.shelves.record */
export type JsonRecord = Readonly<Record<string, unknown>>;

/** @hime5 effect-three.io.object-json.shelves.shelf */
type Shelf = Map<string, JsonRecord>;

/** @hime5 effect-three.io.object-json.shelves.format */
const FORMAT = "object json";

const isTexture = Predicate.compose(
  Predicate.isObjectKeyword,
  (value): value is WritableTexture & typeof value =>
    "kind" in value &&
    (value.kind === "canvas" || value.kind === "cube" || value.kind === "data") &&
    "wrapS" in value,
);

const isMaterial = Predicate.compose(
  Predicate.isObjectKeyword,
  (value): value is Material & typeof value => "blendSrcAlpha" in value && "kind" in value,
);

const withoutHeading = ({ metadata: _metadata, ...fields }: JsonRecord): JsonRecord => fields;

const refuse = (reason: string): IoFormatError => IoFormatError.make({ format: FORMAT, reason });

/** @hime5 effect-three.io.object-json.shelves.store */
export interface ShelfStore {
  readonly storeGeometry: (geometry: Geometry) => string;
  readonly storeTexture: (texture: unknown) => Effect.Effect<string, IoFormatError>;
  readonly storeMaterial: (material: unknown) => Effect.Effect<string, IoFormatError>;
  readonly storeClip: (clip: Clip) => Effect.Effect<string, IoFormatError>;
  readonly toJson: () => JsonRecord;
}

class JsonShelves implements ShelfStore {
  readonly #geometries: Shelf = new Map();
  readonly #materials: Shelf = new Map();
  readonly #textures: Shelf = new Map();
  readonly #images: Shelf = new Map();
  readonly #animations: Shelf = new Map();
  readonly #writePicture: PictureWriter;

  public constructor(writePicture: PictureWriter) {
    this.#writePicture = writePicture;
  }

  public storeGeometry(geometry: Geometry): string {
    this.#geometries.getOrInsertComputed(geometry.uuid, () =>
      withoutHeading({ ...geometry.toJson() }),
    );
    return geometry.uuid;
  }

  #writeTexture(texture: WritableTexture): Effect.Effect<string, IoFormatError> {
    return Effect.all([textureToJson(texture), textureImageToJson(texture, this.#writePicture)], {
      concurrency: 1,
    }).pipe(
      Effect.map(([fields, image]) => {
        this.#images.set(image.uuid, image);
        this.#textures.set(texture.id, withoutHeading(fields));
        return texture.id;
      }),
    );
  }

  public storeTexture(texture: unknown): Effect.Effect<string, IoFormatError> {
    if (!isTexture(texture)) {
      return Effect.fail(refuse("a texture of this kind cannot be written to a file"));
    }
    if (this.#textures.has(texture.id)) {
      return Effect.succeed(texture.id);
    }
    return this.#writeTexture(texture);
  }

  public storeMaterial(material: unknown): Effect.Effect<string, IoFormatError> {
    if (!isMaterial(material)) {
      return Effect.fail(refuse("an object without a material cannot be written to a file"));
    }
    if (this.#materials.has(material.id)) {
      return Effect.succeed(material.id);
    }
    return Effect.forEach(materialTextures(material), (texture) => this.storeTexture(texture), {
      concurrency: 1,
      discard: true,
    }).pipe(
      Effect.andThen(materialToJson(material)),
      Effect.map((fields) => {
        this.#materials.set(material.id, withoutHeading(fields));
        return material.id;
      }),
    );
  }

  public storeClip(clip: Clip): Effect.Effect<string, IoFormatError> {
    return clipToJson(clip).pipe(
      Effect.mapBoth({
        onFailure: ({ reason }) => jsonIssue(FORMAT)({ message: reason }),
        onSuccess: (fields) => {
          this.#animations.set(clip.uuid, fields);
          return clip.uuid;
        },
      }),
    );
  }

  public toJson(): JsonRecord {
    const shelves = {
      geometries: this.#geometries,
      materials: this.#materials,
      textures: this.#textures,
      images: this.#images,
      animations: this.#animations,
    };
    const filled: Record<string, readonly JsonRecord[]> = {};
    for (const name of Struct.keys(shelves)) {
      const entries = EffArray.fromIterable(shelves[name].values());
      if (EffArray.isReadonlyArrayNonEmpty(entries)) {
        filled[name] = entries;
      }
    }
    return filled;
  }
}

export const createShelves = (writePicture: PictureWriter = () => Option.none()): ShelfStore =>
  new JsonShelves(writePicture);
