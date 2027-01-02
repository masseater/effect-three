import type {
  createCanvasTexture,
  createCubeTextureHandle,
  createDataTextureHandle,
} from "@effect-three/shading/textures";
import { Array as EffArray, Effect, Option, Predicate, Schema } from "effect";

import { IoFormatError } from "#/types.ts";

type PictureTexture = ReturnType<typeof createCanvasTexture>;

type CubeTexture = ReturnType<typeof createCubeTextureHandle>;

type DataTexture = ReturnType<typeof createDataTextureHandle>;

/** @hime5 effect-three.io.scene-json.image.writable-texture */
export type WritableTexture = PictureTexture | CubeTexture | DataTexture;

type Picture = NonNullable<PictureTexture["source"]>;

type Texels = NonNullable<DataTexture["data"]>;

/** @hime5 effect-three.io.scene-json.image.writer */
export type PictureWriter = (picture: Picture) => Option.Option<string>;

/** @hime5 effect-three.io.scene-json.image.texel-array */
const TexelArraySchema = Schema.Literals([
  "Uint8Array",
  "Uint8ClampedArray",
  "Int8Array",
  "Uint16Array",
  "Int16Array",
  "Uint32Array",
  "Int32Array",
  "Float32Array",
]);

type TexelArrayName = typeof TexelArraySchema.Type;

/** @hime5 effect-three.io.scene-json.image.makers */
const TEXEL_MAKERS: Readonly<Record<TexelArrayName, (texels: readonly number[]) => Texels>> = {
  Uint8Array: (texels) => Uint8Array.from(texels),
  Uint8ClampedArray: (texels) => Uint8ClampedArray.from(texels),
  Int8Array: (texels) => Int8Array.from(texels),
  Uint16Array: (texels) => Uint16Array.from(texels),
  Int16Array: (texels) => Int16Array.from(texels),
  Uint32Array: (texels) => Uint32Array.from(texels),
  Int32Array: (texels) => Int32Array.from(texels),
  Float32Array: (texels) => Float32Array.from(texels),
};

/** @hime5 effect-three.io.scene-json.image.texel-block */
const TexelBlockSchema = Schema.Struct({
  data: Schema.Array(Schema.Finite),
  width: Schema.Finite,
  height: Schema.Finite,
  type: TexelArraySchema,
});

/** @hime5 effect-three.io.scene-json.image.face */
const FaceSchema = Schema.Union([Schema.String, TexelBlockSchema]);

/** @hime5 effect-three.io.scene-json.image.schema */
export const ImageSchema = Schema.Struct({
  uuid: Schema.String,
  url: Schema.Union([FaceSchema, Schema.Array(FaceSchema)]),
});

export type ImageFace = typeof FaceSchema.Type;

export type ImageJson = typeof ImageSchema.Type;

const unwritable = (reason: string): IoFormatError =>
  IoFormatError.make({ format: "texture json", reason });

const arrayNameOf = Schema.decodeUnknownEffect(TexelArraySchema);

const blockOf = Effect.fn(function* blockOf(
  texels: Texels,
  { width, height }: Pick<DataTexture, "height" | "width">,
) {
  const type = yield* arrayNameOf(texels.constructor.name).pipe(
    Effect.mapError((issue) => unwritable(issue.message)),
  );
  return { data: EffArray.fromIterable(texels), width, height, type };
});

const faceJson = (
  texels: Texels | undefined,
  picture: Picture | undefined,
  spec: Readonly<{ texture: WritableTexture; write: PictureWriter }>,
): Effect.Effect<ImageFace, IoFormatError> => {
  if (Predicate.isNotUndefined(texels)) {
    return blockOf(texels, spec.texture);
  }
  return Option.fromUndefinedOr(picture).pipe(
    Option.flatMap(spec.write),
    Effect.fromOption,
    Effect.mapError(() => unwritable(`the picture of ${spec.texture.id} has no address`)),
  );
};

export const imageToJson = (
  texture: WritableTexture,
  write: PictureWriter,
): Effect.Effect<ImageJson["url"], IoFormatError> => {
  const spec = { texture, write };
  if (texture.kind === "cube") {
    return Effect.forEach(
      texture.faces,
      (texels, face) => faceJson(texels, texture.faceSources.get(face), spec),
      { concurrency: 1 },
    );
  }
  if (texture.kind === "canvas") {
    return faceJson(Option.getOrUndefined(Option.none()), texture.source, spec);
  }
  return faceJson(texture.data, Option.getOrUndefined(Option.none()), spec);
};

export const texelsOf = ({ type, data }: typeof TexelBlockSchema.Type): Texels =>
  TEXEL_MAKERS[type](data);
