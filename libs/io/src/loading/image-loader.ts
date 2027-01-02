import { Deferred, Effect, Option, Predicate, String as EffString } from "effect";

import { loadCache } from "./cache.ts";
import { announce } from "./contract.ts";
import type { LoadListeners, LoaderOf } from "./contract.ts";
import { LoadError } from "./load-error.ts";
import { LoaderBase } from "./loader-base.ts";
import type { LoadingManager } from "./manager.ts";

/** @hime5 effect-three.io.loading.pending-images */
const PENDING_IMAGES = new WeakMap<
  HTMLImageElement,
  Deferred.Deferred<HTMLImageElement, LoadError>
>();

const drawn = (image: HTMLImageElement, url: string): Effect.Effect<HTMLImageElement, LoadError> =>
  Effect.callback((resume) => {
    image.addEventListener(
      "load",
      () => {
        resume(Effect.succeed(image));
      },
      { once: true },
    );
    image.addEventListener(
      "error",
      (cause) => {
        resume(Effect.fail(LoadError.make({ url, reason: "the image could not be read", cause })));
      },
      { once: true },
    );
    image.src = url;
  });

class ImageLoaderImpl extends LoaderBase implements LoaderOf<string, HTMLImageElement> {
  #openImage(url: string): HTMLImageElement {
    const image = document.createElement("img");
    if (!EffString.startsWith("data:")(url)) {
      image.crossOrigin = this.crossOrigin;
    }
    image.fetchPriority = this.priority;
    return image;
  }

  #settle(
    url: string,
    listeners: LoadListeners<HTMLImageElement>,
    shown: Effect.Effect<HTMLImageElement, LoadError>,
  ): Effect.Effect<HTMLImageElement, LoadError> {
    const { manager } = this;
    return shown.pipe(
      Effect.tap((image) => announce(image, listeners)),
      Effect.tapError(() =>
        Effect.sync(() => {
          loadCache().remove(`image:${url}`);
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

  #fetchImage(
    url: string,
    listeners: LoadListeners<HTMLImageElement>,
  ): Effect.Effect<HTMLImageElement, LoadError> {
    const image = this.#openImage(url);
    const settle = this.#settle(url, listeners, drawn(image, url));
    this.manager.itemStart(url);
    return Effect.gen(function* fetchImage() {
      const ready = yield* Deferred.make<HTMLImageElement, LoadError>();
      PENDING_IMAGES.set(image, ready);
      loadCache().add(`image:${url}`, image);
      return yield* settle.pipe(Effect.onExit((exit) => Deferred.done(ready, exit)));
    });
  }

  public load(
    source: string,
    listeners: LoadListeners<HTMLImageElement> = {},
  ): Effect.Effect<HTMLImageElement, LoadError> {
    return Effect.suspend(() => {
      const url = this.addressOf(source);
      const cached = loadCache()
        .get(`image:${url}`)
        .pipe(Option.filter((file) => file instanceof HTMLImageElement));
      if (Option.isNone(cached)) {
        return this.#fetchImage(url, listeners);
      }
      const image = cached.value;
      const pending = PENDING_IMAGES.get(image);
      if (!image.complete && Predicate.isNotUndefined(pending)) {
        return Deferred.await(pending).pipe(Effect.tap((shown) => announce(shown, listeners)));
      }
      return this.handOver(url, announce(image, listeners));
    });
  }
}

export const createImageLoader = (manager?: LoadingManager): LoaderOf<string, HTMLImageElement> =>
  new ImageLoaderImpl(manager);
