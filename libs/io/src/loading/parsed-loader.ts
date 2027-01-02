import { Effect } from "effect";

import { announce } from "./contract.ts";
import type { LoaderOf, LoaderSettings } from "./contract.ts";
import { createFileLoader } from "./file-loader.ts";
import { LoadError } from "./load-error.ts";
import { createLoader } from "./loader.ts";
import type { LoadingManager } from "./manager.ts";

/** @hime5 effect-three.io.loading.file-origin */
export interface FileOrigin {
  readonly url: string;
  readonly settings: LoaderSettings;
}

export const createParsedLoader = <TMade>(
  reason: string,
  parse: (text: string, origin: FileOrigin) => Effect.Effect<TMade, Error>,
  manager?: LoadingManager,
): LoaderOf<string, TMade> =>
  createLoader((settings, url, listeners) => {
    const { manager: counter } = settings;
    return createFileLoader("text", counter)
      .followSettings(settings)
      .loadAs(url, {
        onProgress: listeners.onProgress,
        make: (text) =>
          parse(text, { url, settings }).pipe(
            Effect.mapError((cause) => LoadError.make({ url, reason, cause })),
            Effect.tap((made) => announce(made, listeners)),
            Effect.tapError(() =>
              Effect.sync(() => {
                counter.itemError(url);
              }),
            ),
          ),
      });
  }, manager);
