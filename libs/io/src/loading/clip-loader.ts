import { parseClipJson } from "@effect-three/runtime/animation";
import { Effect, Schema } from "effect";

import type { LoaderOf } from "./contract.ts";
import type { LoadingManager } from "./manager.ts";
import { createParsedLoader } from "./parsed-loader.ts";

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
  createParsedLoader("the clips could not be parsed", parseClips, manager);
