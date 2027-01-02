import { Effect, Predicate } from "effect";

import type { LoadError } from "./load-error.ts";
import type { LoadingManager } from "./manager.ts";

/** @hime5 effect-three.io.loading.progress */
export interface LoadProgress {
  readonly lengthComputable: boolean;
  readonly loaded: number;
  readonly total: number;
}

export interface LoadListeners<TFile> {
  readonly onLoad?: ((file: TFile) => void) | undefined;
  readonly onProgress?: ((progress: LoadProgress) => void) | undefined;
}

export const announce = <TFile>(
  file: TFile,
  listeners: LoadListeners<TFile>,
): Effect.Effect<TFile> =>
  Effect.sync(() => {
    if (Predicate.isNotUndefined(listeners.onLoad)) {
      listeners.onLoad(file);
    }
    return file;
  });

/** @hime5 effect-three.io.loading.cross-origin */
export type CrossOriginMode = "anonymous" | "use-credentials";

/** @hime5 effect-three.io.loading.settings */
export interface LoaderSettings {
  readonly manager: LoadingManager;
  readonly crossOrigin: CrossOriginMode;
  readonly withCredentials: boolean;
  readonly path: string;
  readonly resourcePath: string;
  readonly requestHeader: Readonly<Record<string, string>>;
  readonly priority: RequestPriority;
  readonly cache: RequestCache;
}

/** @hime5 effect-three.io.loading.loader */
export interface Loader extends LoaderSettings {
  readonly setCrossOrigin: (crossOrigin: CrossOriginMode) => this;
  readonly setWithCredentials: (withCredentials: boolean) => this;
  readonly setPath: (path: string) => this;
  readonly setResourcePath: (path: string) => this;
  readonly setRequestHeader: (header: Readonly<Record<string, string>>) => this;
  readonly setPriority: (priority: RequestPriority) => this;
  readonly setCache: (cache: RequestCache) => this;
  readonly followSettings: (source: LoaderSettings) => this;
  readonly abort: () => this;
}

export interface LoaderOf<TSource, TFile> extends Loader {
  readonly load: (
    source: TSource,
    listeners?: LoadListeners<TFile>,
  ) => Effect.Effect<TFile, LoadError>;
}
