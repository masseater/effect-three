import { Effect, Schema, String as EffString } from "effect";

import { objectFromJson } from "#/object-json/index.ts";
import { IoFormatError } from "#/types.ts";

import type { LoaderOf } from "./contract.ts";
import { createImageLoader } from "./image-loader.ts";
import type { LoadingManager } from "./manager.ts";
import { createParsedLoader } from "./parsed-loader.ts";
import type { FileOrigin } from "./parsed-loader.ts";
import { extractUrlBase } from "./urls.ts";

type LoadedObject = Effect.Success<ReturnType<typeof objectFromJson>>;

/** @hime5 effect-three.io.loading.object-text */
const ObjectTextSchema = Schema.Struct({
  metadata: Schema.Struct({ type: Schema.String }),
  object: Schema.optionalKey(Schema.Unknown),
  shapes: Schema.optionalKey(Schema.Unknown),
  geometries: Schema.optionalKey(Schema.Unknown),
  images: Schema.optionalKey(Schema.Unknown),
  textures: Schema.optionalKey(Schema.Unknown),
  materials: Schema.optionalKey(Schema.Unknown),
  animations: Schema.optionalKey(Schema.Unknown),
}).pipe(Schema.fromJsonString);

const isGeometryFile = ({ metadata }: typeof ObjectTextSchema.Type): boolean =>
  EffString.toLowerCase(metadata.type) === "geometry";

const folderOf = ({ url, settings }: FileOrigin): string => {
  if (EffString.isNonEmpty(settings.resourcePath)) {
    return settings.resourcePath;
  }
  if (EffString.isNonEmpty(settings.path)) {
    return settings.path;
  }
  return extractUrlBase(url);
};

const pictureAddress = (url: string, folder: string): string => {
  if (URL.canParse(url) || EffString.startsWith("//")(url)) {
    return url;
  }
  return `${folder}${url}`;
};

const readObject = Effect.fn(function* readObject(text: string, origin: FileOrigin) {
  const json = yield* Schema.decodeEffect(ObjectTextSchema)(text);
  if (isGeometryFile(json)) {
    return yield* IoFormatError.make({ format: "object json", reason: "the file is a geometry" });
  }
  const { settings } = origin;
  const folder = folderOf(origin);
  const pictures = createImageLoader(settings.manager)
    .setPriority(settings.priority)
    .setCache(settings.cache)
    .setCrossOrigin(settings.crossOrigin);
  return yield* objectFromJson(json, (url) => pictures.load(pictureAddress(url, folder)));
});

export const createObjectLoader = (manager?: LoadingManager): LoaderOf<string, LoadedObject> =>
  createParsedLoader("the object could not be parsed", readObject, manager);
