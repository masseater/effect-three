import { Effect } from "effect";

import type { LoadListeners, LoaderOf, LoaderSettings } from "./contract.ts";
import type { LoadError } from "./load-error.ts";
import { LoaderBase } from "./loader-base.ts";
import type { LoadingManager } from "./manager.ts";

class LoaderFrom<TSource, TFile> extends LoaderBase implements LoaderOf<TSource, TFile> {
  readonly #read: (
    settings: LoaderSettings,
    source: TSource,
    listeners: LoadListeners<TFile>,
  ) => Effect.Effect<TFile, LoadError>;

  public constructor(
    read: (
      settings: LoaderSettings,
      source: TSource,
      listeners: LoadListeners<TFile>,
    ) => Effect.Effect<TFile, LoadError>,
    manager?: LoadingManager,
  ) {
    super(manager);
    this.#read = read;
  }

  public load(
    source: TSource,
    listeners: LoadListeners<TFile> = {},
  ): Effect.Effect<TFile, LoadError> {
    return Effect.suspend(() => this.#read(this, source, listeners));
  }
}

export const createLoader = <TSource, TFile>(
  read: (
    settings: LoaderSettings,
    source: TSource,
    listeners: LoadListeners<TFile>,
  ) => Effect.Effect<TFile, LoadError>,
  manager?: LoadingManager,
): LoaderOf<TSource, TFile> => new LoaderFrom(read, manager);
