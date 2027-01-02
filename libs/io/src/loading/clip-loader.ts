import { parseClipJson } from "@effect-three/runtime/animation";
import { Effect, Schema } from "effect";

import { announce } from "./contract.ts";
import type { LoaderOf } from "./contract.ts";
import { createFileLoader } from "./file-loader.ts";
import { LoadError } from "./load-error.ts";
import { createLoader } from "./loader.ts";
import type { LoadingManager } from "./manager.ts";

type Clip = Effect.Success<ReturnType<typeof parseClipJson>>;

/** @hime5 effect-three.io.loading.clip-list */
const ClipListSchema = Schema.Array(Schema.Unknown).pipe(Schema.fromJsonString);

export const parseClips = (text: string): Effect.Effect<readonly Clip[], Error> =>
  Schema.decodeEffect(ClipListSchema)(text).pipe(
    Effect.flatMap((clips) =>
      Effect.forEach(clips, (clip) => parseClipJson(clip), { concurrency: 1 }),
    ),
  );

export const createAnimationLoader = (
  manager?: LoadingManager,
): LoaderOf<string, readonly Clip[]> =>
  createLoader((settings, url, listeners) => {
    const { manager: counter } = settings;
    return createFileLoader("text", counter)
      .followSettings(settings)
      .loadAs(url, {
        onProgress: listeners.onProgress,
        make: (text) =>
          parseClips(text).pipe(
            Effect.mapError((cause) =>
              LoadError.make({ url, reason: "the clips could not be parsed", cause }),
            ),
            Effect.tap((clips) => announce(clips, listeners)),
            Effect.tapError(() =>
              Effect.sync(() => {
                counter.itemError(url);
              }),
            ),
          ),
      });
  }, manager);
