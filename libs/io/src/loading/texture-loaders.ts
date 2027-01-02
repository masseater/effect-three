import { CUBE_FACES, NOTHING, STEP, WHOLE } from "@effect-three/numbers";
import {
  createCanvasTexture,
  createCompressedCubeTexture,
  createCompressedTexture,
  createCubeTextureHandle,
  createDataTextureHandle,
} from "@effect-three/shading/textures";
import { Array as EffArray, Effect, Option, Predicate } from "effect";

import { announce } from "./contract.ts";
import type { LoadListeners, LoaderOf, LoaderSettings } from "./contract.ts";
import { createFileLoader } from "./file-loader.ts";
import type { FileLoader } from "./file-loader.ts";
import { createImageLoader } from "./image-loader.ts";
import { LoadError } from "./load-error.ts";
import { createLoader } from "./loader.ts";
import type { LoadingManager } from "./manager.ts";

type ImageTexture = ReturnType<typeof createCanvasTexture>;

type CubeTexture = ReturnType<typeof createCubeTextureHandle>;

type DataTexture = ReturnType<typeof createDataTextureHandle>;

type TexelOptions = NonNullable<Parameters<typeof createDataTextureHandle>[0]>;

type TextureLevels = DataTexture["levels"];

/** @hime5 effect-three.io.loading.compressed-image */
interface CompressedImage {
  readonly width: number;
  readonly height: number;
  readonly format: DataTexture["format"];
  readonly levels: TextureLevels;
  readonly levelCount: number;
  readonly isCubemap?: boolean;
}

/** @hime5 effect-three.io.loading.compressed-texture */
type CompressedTexture =
  | ReturnType<typeof createCompressedTexture>
  | ReturnType<typeof createCompressedCubeTexture>;

type TexelParser<TImage> = (bytes: ArrayBuffer) => Effect.Effect<TImage, Error>;

const parsed = <TImage>(
  url: string,
  bytes: ArrayBuffer,
  parse: TexelParser<TImage>,
): Effect.Effect<TImage, LoadError> =>
  parse(bytes).pipe(
    Effect.mapError((cause) =>
      LoadError.make({ url, reason: "the texture could not be parsed", cause }),
    ),
  );

const bytesLoaderFor = (settings: LoaderSettings): FileLoader<"arraybuffer"> =>
  createFileLoader("arraybuffer", settings.manager).followSettings(settings);

const imageLoaderFor = (settings: LoaderSettings): LoaderOf<string, HTMLImageElement> =>
  createImageLoader(settings.manager).followSettings(settings);

export const createTextureLoader = (manager?: LoadingManager): LoaderOf<string, ImageTexture> =>
  createLoader((settings, url, listeners) => {
    const texture = createCanvasTexture();
    return imageLoaderFor(settings)
      .load(url, {
        onLoad: (image) => {
          texture.source = image;
          texture.setSize(image.width, image.height);
          if (Predicate.isNotUndefined(listeners.onLoad)) {
            listeners.onLoad(texture);
          }
        },
      })
      .pipe(Effect.as(texture));
  }, manager);

export const createCubeTextureLoader = (
  manager?: LoadingManager,
): LoaderOf<readonly string[], CubeTexture> =>
  createLoader((settings, urls, listeners) => {
    const texture = createCubeTextureHandle({ colorSpace: "srgb" });
    const loader = imageLoaderFor(settings);
    const shown = new Set<number>();
    return Effect.forEach(
      urls,
      (url, face) =>
        loader.load(url, {
          onLoad: (image) => {
            shown.add(face);
            texture.setFaceSource(face, image);
            texture.setSize(image.width, image.height);
            if (shown.size === CUBE_FACES && Predicate.isNotUndefined(listeners.onLoad)) {
              listeners.onLoad(texture);
            }
          },
        }),
      { concurrency: "unbounded", discard: true },
    ).pipe(Effect.as(texture));
  }, manager);

const minFilterFor = (levelCount: number): DataTexture["minFilter"] => {
  if (levelCount === WHOLE) {
    return "linear";
  }
  return "linear-mipmap-linear";
};

const dataTextureOf = (options: TexelOptions): DataTexture => {
  const texture = createDataTextureHandle({
    minFilter: minFilterFor(Math.max(WHOLE, (options.levels ?? []).length)),
    magFilter: "linear",
    ...options,
  });
  texture.needsUpdate = true;
  return texture;
};

export const createDataTextureLoader = (
  parse: TexelParser<TexelOptions>,
  manager?: LoadingManager,
): LoaderOf<string, DataTexture> =>
  createLoader(
    (settings, url, listeners) =>
      bytesLoaderFor(settings).loadAs(url, {
        onProgress: listeners.onProgress,
        make: (bytes) =>
          parsed(url, bytes, parse).pipe(
            Effect.flatMap((options) => announce(dataTextureOf(options), listeners)),
          ),
      }),
    manager,
  );

const compressedTextureOf = (image: CompressedImage): CompressedTexture => {
  const { width, height, format, levels, levelCount } = image;
  const shape = { width, height, format, minFilter: minFilterFor(levelCount) };
  if (image.isCubemap === true) {
    return createCompressedCubeTexture({
      ...shape,
      faceLevels: EffArray.chunksOf(levelCount)(levels),
    });
  }
  return createCompressedTexture({ ...shape, levels });
};

/** @hime5 effect-three.io.loading.compressed-request */
interface CompressedRequest {
  readonly settings: LoaderSettings;
  readonly parse: TexelParser<CompressedImage>;
  readonly listeners: LoadListeners<CompressedTexture>;
}

const loadWhole = (
  url: string,
  { settings, parse, listeners }: CompressedRequest,
): Effect.Effect<CompressedTexture, LoadError> =>
  bytesLoaderFor(settings).loadAs(url, {
    onProgress: listeners.onProgress,
    make: (bytes) =>
      parsed(url, bytes, parse).pipe(
        Effect.flatMap((image) => announce(compressedTextureOf(image), listeners)),
      ),
  });

const joinFaces = (
  faces: ReadonlyMap<number, CompressedImage>,
): Option.Option<CompressedTexture> => {
  const levels: TextureLevels[] = [];
  for (let face = 0; face < CUBE_FACES; face += STEP) {
    const image = Option.fromUndefinedOr(faces.get(face));
    levels.push(Option.match(image, { onNone: () => [], onSome: (found) => found.levels }));
  }
  return Option.fromUndefinedOr(faces.get(NOTHING)).pipe(
    Option.filter(() => faces.size === CUBE_FACES),
    Option.map(({ width, height, format, levelCount }) =>
      createCompressedCubeTexture({
        width,
        height,
        format,
        minFilter: minFilterFor(levelCount),
        faceLevels: levels,
      }),
    ),
  );
};

const loadFaces = (
  urls: readonly string[],
  { settings, parse, listeners }: CompressedRequest,
): Effect.Effect<CompressedTexture, LoadError> => {
  const loader = bytesLoaderFor(settings);
  const faces = new Map<number, CompressedImage>();
  const loadFace = (
    url: string,
    face: number,
  ): Effect.Effect<Option.Option<CompressedTexture>, LoadError> =>
    loader.loadAs(url, {
      onProgress: listeners.onProgress,
      make: (bytes) =>
        parsed(url, bytes, parse).pipe(
          Effect.flatMap((image) => {
            faces.set(face, image);
            return Effect.transposeOption(
              joinFaces(faces).pipe(Option.map((texture) => announce(texture, listeners))),
            );
          }),
        ),
    });
  return Effect.forEach(urls, loadFace, { concurrency: "unbounded" }).pipe(
    Effect.map((made) => EffArray.getSomes(made)),
    Effect.flatMap((made) => Effect.fromOption(EffArray.head(made))),
    Effect.catchTag("NoSuchElementError", (cause) =>
      Effect.fail(
        LoadError.make({ url: EffArray.join(" ")(urls), reason: "a cube needs six files", cause }),
      ),
    ),
  );
};

export const createCompressedTextureLoader = (
  parse: TexelParser<CompressedImage>,
  manager?: LoadingManager,
): LoaderOf<string | readonly string[], CompressedTexture> =>
  createLoader((settings, source, listeners) => {
    const request = { settings, parse, listeners };
    if (Predicate.isString(source)) {
      return loadWhole(source, request);
    }
    return loadFaces(source, request);
  }, manager);
