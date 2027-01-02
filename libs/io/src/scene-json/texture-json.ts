import { CUBE_FACES } from "@effect-three/numbers";
import {
  createCanvasTexture,
  createCubeTextureHandle,
  createDataTextureHandle,
} from "@effect-three/shading/textures";
import { Effect, Option, Predicate, Record as EffRecord, Schema, Struct } from "effect";

import { IoFormatError } from "#/types.ts";

import { ColorSpaceName, DepthFuncCode, FilterCode, MappingCode, WrapCode } from "./codes.ts";
import { imageToJson, texelsOf } from "./image-json.ts";
import type { ImageFace, ImageJson, PictureWriter, WritableTexture } from "./image-json.ts";
import { formatOfTexelCode, texelCodeOf } from "./texel-codes.ts";
import { ScalePair } from "./values.ts";

type CubeTexture = ReturnType<typeof createCubeTextureHandle>;

type TextureOptions = NonNullable<Parameters<typeof createDataTextureHandle>[0]>;

type FacePicture = Parameters<CubeTexture["setFaceSource"]>[1];

/** @hime5 effect-three.io.scene-json.texture.picture-reader */
export type PictureReader = (url: string) => Effect.Effect<FacePicture, Error>;

/** @hime5 effect-three.io.scene-json.texture.uv-vector */
const UvVectorSlot = Schema.optionalKey(ScalePair);

/** @hime5 effect-three.io.scene-json.texture.look */
const TextureLookSchema = Schema.Struct({
  mapping: Schema.optionalKey(MappingCode),
  channel: Schema.optionalKey(Schema.Finite),
  repeat: UvVectorSlot,
  offset: UvVectorSlot,
  center: UvVectorSlot,
  rotation: Schema.optionalKey(Schema.Finite),
  colorSpace: Schema.optionalKey(ColorSpaceName),
  minFilter: Schema.optionalKey(FilterCode),
  magFilter: Schema.optionalKey(FilterCode),
  anisotropy: Schema.optionalKey(Schema.Finite),
  flipY: Schema.optionalKey(Schema.Boolean),
  generateMipmaps: Schema.optionalKey(Schema.Boolean),
  premultiplyAlpha: Schema.optionalKey(Schema.Boolean),
});

/** @hime5 effect-three.io.scene-json.texture.heading */
const TextureHeadingSchema = Schema.Struct({
  uuid: Schema.String,
  image: Schema.String,
  wrap: Schema.Tuple([WrapCode, WrapCode]).pipe(Schema.optionalKey),
  format: Schema.optionalKey(Schema.Finite),
  type: Schema.optionalKey(Schema.Finite),
  normalized: Schema.optionalKey(Schema.Boolean),
  compareFunction: DepthFuncCode.pipe(Schema.NullOr, Schema.optionalKey),
});

type TextureHeading = typeof TextureHeadingSchema.Type;

/** @hime5 effect-three.io.scene-json.texture.defaults */
const TEXEL_DEFAULTS = { format: 1023, type: 1009, normalized: false } as const;

/** @hime5 effect-three.io.scene-json.texture.alignment */
const ROW_ALIGNMENT = { packed: 1, words: 4 } as const;

const unreadable = (issue: Error): IoFormatError =>
  IoFormatError.make({ format: "texture json", reason: issue.message });

const encodeLook = Schema.encodeEffect(TextureLookSchema);

const encodeWrap = Schema.encodeEffect(WrapCode);

const decodeLook = Schema.decodeUnknownEffect(TextureLookSchema);

const decodeHeading = Schema.decodeUnknownEffect(TextureHeadingSchema);

const alignmentOf = ({ kind }: WritableTexture): number => {
  if (kind === "data") {
    return ROW_ALIGNMENT.packed;
  }
  return ROW_ALIGNMENT.words;
};

const texelCodeFor = ({
  id,
  format,
}: WritableTexture): Effect.Effect<
  Option.Option.Value<ReturnType<typeof texelCodeOf>>,
  IoFormatError
> =>
  Effect.fromOption(texelCodeOf(format)).pipe(
    Effect.mapError(() =>
      IoFormatError.make({ format: "texture json", reason: `${id} has the format ${format}` }),
    ),
  );

const imageIdOf = ({ id }: WritableTexture): string => `${id}:image`;

export const textureToJson = Effect.fn(function* textureToJson(texture: WritableTexture) {
  const look = yield* encodeLook({
    ...Struct.pick(texture, Struct.keys(TextureLookSchema.fields)),
    generateMipmaps: texture.mipmaps,
  }).pipe(Effect.mapError(unreadable));
  const wrap = yield* Effect.forEach([texture.wrapS, texture.wrapT], (mode) => encodeWrap(mode), {
    concurrency: 1,
  }).pipe(Effect.mapError(unreadable));
  const texel = yield* texelCodeFor(texture);
  return {
    metadata: { version: 4.7, type: "Texture", generator: "Texture.toJSON" },
    uuid: texture.id,
    name: "",
    image: imageIdOf(texture),
    ...look,
    wrap,
    ...texel,
    internalFormat: Option.getOrNull(Option.none()),
    mipmapsAutoUpdate: true,
    unpackAlignment: alignmentOf(texture),
  };
});

export const textureImageToJson = (
  texture: WritableTexture,
  write: PictureWriter,
): Effect.Effect<ImageJson, IoFormatError> =>
  imageToJson(texture, write).pipe(Effect.map((url) => ({ uuid: imageIdOf(texture), url })));

const headingOptions = (heading: TextureHeading): Effect.Effect<TextureOptions, IoFormatError> =>
  Effect.fromOption(formatOfTexelCode({ ...TEXEL_DEFAULTS, ...heading })).pipe(
    Effect.mapBoth({
      onFailure: () =>
        IoFormatError.make({
          format: "texture json",
          reason: `${heading.uuid} has no known format`,
        }),
      onSuccess: (format) => {
        const [wrapS = "clamp-to-edge", wrapT = "clamp-to-edge"] = heading.wrap ?? [];
        const compareFunction = Option.getOrUndefined(
          Option.fromNullishOr(heading.compareFunction),
        );
        return { id: heading.uuid, format, wrapS, wrapT, compareFunction };
      },
    }),
  );

const cubeFrom = Effect.fn(function* cubeFrom(
  faces: readonly ImageFace[],
  options: TextureOptions,
  read: PictureReader,
) {
  const texture = createCubeTextureHandle(options);
  for (const [index, face] of faces.slice(Number(false), CUBE_FACES).entries()) {
    if (Predicate.isString(face)) {
      const picture = yield* read(face);
      texture.setSize(picture.width, picture.height);
      texture.setFaceSource(index, picture);
    } else {
      texture.setSize(face.width, face.height);
      texture.setFace(index, texelsOf(face));
    }
  }
  return texture;
});

const textureFrom = (
  image: ImageJson["url"],
  options: TextureOptions,
  read: PictureReader,
): Effect.Effect<WritableTexture, Error> => {
  if (Predicate.isString(image)) {
    return read(image).pipe(Effect.map((source) => createCanvasTexture({ ...options, source })));
  }
  if ("data" in image) {
    const { width, height } = image;
    return Effect.succeed(
      createDataTextureHandle({ ...options, width, height, data: texelsOf(image) }),
    );
  }
  return cubeFrom(image, options, read);
};

export const textureFromJson = Effect.fn(function* textureFromJson(
  source: unknown,
  images: Readonly<Record<string, ImageJson>>,
  read: PictureReader,
) {
  const heading = yield* decodeHeading(source).pipe(Effect.mapError(unreadable));
  const look = yield* decodeLook(source).pipe(Effect.mapError(unreadable));
  const options = yield* headingOptions(heading);
  const image = yield* Effect.fromOption(EffRecord.get(images, heading.image)).pipe(
    Effect.mapError(() =>
      IoFormatError.make({
        format: "texture json",
        reason: `the image ${heading.image} is not in the file`,
      }),
    ),
  );
  const texture = yield* textureFrom(image.url, { ...options, ...look }, read);
  texture.needsUpdate = true;
  return texture;
});
