import { getAudioContext } from "@effect-three/runtime/audio";
import { Effect } from "effect";

import { announce } from "./contract.ts";
import type { LoaderOf } from "./contract.ts";
import { createFileLoader } from "./file-loader.ts";
import { LoadError } from "./load-error.ts";
import { createLoader } from "./loader.ts";
import type { LoadingManager } from "./manager.ts";

const decodeSound = (url: string, bytes: ArrayBuffer): Effect.Effect<AudioBuffer, LoadError> =>
  getAudioContext.pipe(
    Effect.flatMap((context) =>
      Effect.tryPromise({
        try: () => context.decodeAudioData(structuredClone(bytes)),
        catch: (cause) => LoadError.make({ url, reason: "the sound could not be decoded", cause }),
      }),
    ),
  );

export const createAudioLoader = (manager?: LoadingManager): LoaderOf<string, AudioBuffer> =>
  createLoader((settings, url, listeners) => {
    const { manager: counter } = settings;
    const decodeUrl = `${url}#decode`;
    return createFileLoader("arraybuffer", counter)
      .followSettings(settings)
      .load(url, {
        onProgress: listeners.onProgress,
        onLoad: () => {
          counter.itemStart(decodeUrl);
        },
      })
      .pipe(
        Effect.flatMap((bytes) =>
          decodeSound(url, bytes).pipe(
            Effect.tap((sound) => announce(sound, listeners)),
            Effect.tapError(() =>
              Effect.sync(() => {
                counter.itemError(url);
              }),
            ),
            Effect.ensuring(
              Effect.sync(() => {
                counter.itemEnd(decodeUrl);
              }),
            ),
          ),
        ),
      );
  }, manager);
