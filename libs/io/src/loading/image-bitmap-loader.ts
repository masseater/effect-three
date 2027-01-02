import { Deferred, Effect, MutableHashMap, Option } from "effect";

import { loadCache } from "./cache.ts";
import { announce } from "./contract.ts";
import type { LoadListeners, LoaderOf } from "./contract.ts";
import { LoadError } from "./load-error.ts";
import { LoaderBase } from "./loader-base.ts";
import type { LoadingManager } from "./manager.ts";
import { transferBytes } from "./transport.ts";

/** @hime5 effect-three.io.loading.pending-bitmaps */
const PENDING_BITMAPS = MutableHashMap.empty<string, Deferred.Deferred<ImageBitmap, LoadError>>();

/** @hime5 effect-three.io.loading.image-bitmap-loader */
interface ImageBitmapLoader extends LoaderOf<string, ImageBitmap> {
  readonly options: ImageBitmapOptions;
  readonly setOptions: (options: ImageBitmapOptions) => this;
}

class ImageBitmapLoaderImpl extends LoaderBase implements ImageBitmapLoader {
  public options: ImageBitmapOptions = { premultiplyAlpha: "none" };
  #controller = new AbortController();

  public setOptions(options: ImageBitmapOptions): this {
    this.options = options;
    return this;
  }

  public override abort(): this {
    this.#controller.abort();
    this.#controller = new AbortController();
    return this;
  }

  protected override credentials(): RequestCredentials {
    if (this.crossOrigin !== "anonymous") {
      return "include";
    }
    return super.credentials();
  }

  #decode(url: string): Effect.Effect<ImageBitmap, LoadError> {
    const options: ImageBitmapOptions = { ...this.options, colorSpaceConversion: "none" };
    return transferBytes({
      url,
      init: this.requestInit(),
      signals: [this.#controller.signal, this.manager.abortController.signal],
    }).pipe(
      Effect.flatMap((bytes) =>
        Effect.tryPromise({
          try: () => createImageBitmap(new Blob([bytes]), options),
          catch: (cause) => LoadError.make({ url, reason: "the image is broken", cause }),
        }),
      ),
    );
  }

  #finish(
    url: string,
    decoded: Effect.Effect<ImageBitmap, LoadError>,
    listeners: LoadListeners<ImageBitmap>,
  ): Effect.Effect<ImageBitmap, LoadError> {
    const { manager } = this;
    return decoded.pipe(
      Effect.tap((bitmap) => announce(bitmap, listeners)),
      Effect.tapError(() =>
        Effect.sync(() => {
          manager.itemError(url);
        }),
      ),
      Effect.ensuring(
        Effect.sync(() => {
          manager.itemEnd(url);
        }),
      ),
    );
  }

  #transfer(
    url: string,
    listeners: LoadListeners<ImageBitmap>,
  ): Effect.Effect<ImageBitmap, LoadError> {
    const decode = this.#decode(url).pipe(
      Effect.tap((bitmap) =>
        Effect.sync(() => {
          loadCache().add(`image-bitmap:${url}`, bitmap);
        }),
      ),
    );
    return Deferred.make<ImageBitmap, LoadError>().pipe(
      Effect.tap((ready) =>
        Effect.sync(() => {
          if (loadCache().enabled) {
            MutableHashMap.set(PENDING_BITMAPS, url, ready);
          }
        }),
      ),
      Effect.flatMap((ready) =>
        this.#finish(url, decode, listeners).pipe(
          Effect.onExit((exit) => {
            MutableHashMap.remove(PENDING_BITMAPS, url);
            return Deferred.done(ready, exit);
          }),
        ),
      ),
    );
  }

  public load(
    source: string,
    listeners: LoadListeners<ImageBitmap> = {},
  ): Effect.Effect<ImageBitmap, LoadError> {
    return Effect.suspend(() => {
      const url = this.addressOf(source);
      const held = loadCache()
        .get(`image-bitmap:${url}`)
        .pipe(Option.filter((file) => file instanceof ImageBitmap));
      if (Option.isSome(held)) {
        return this.handOver(url, announce(held.value, listeners));
      }
      this.manager.itemStart(url);
      const pending = MutableHashMap.get(PENDING_BITMAPS, url);
      if (Option.isSome(pending)) {
        return this.#finish(url, Deferred.await(pending.value), listeners);
      }
      return this.#transfer(url, listeners);
    });
  }
}

export const createImageBitmapLoader = (manager?: LoadingManager): ImageBitmapLoader =>
  new ImageBitmapLoaderImpl(manager);
