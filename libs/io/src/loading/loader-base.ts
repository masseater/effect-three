import { Effect } from "effect";

import type { CrossOriginMode, Loader, LoaderSettings } from "./contract.ts";
import { defaultLoadingManager } from "./manager.ts";
import type { LoadingManager } from "./manager.ts";

export class LoaderBase implements Loader {
  public readonly manager: LoadingManager;
  public crossOrigin: CrossOriginMode = "anonymous";
  public withCredentials = false;
  public path = "";
  public resourcePath = "";
  public requestHeader: Readonly<Record<string, string>> = {};
  public priority: RequestPriority = "auto";
  public cache: RequestCache = "default";

  public constructor(manager: LoadingManager = defaultLoadingManager()) {
    this.manager = manager;
  }

  public setCrossOrigin(crossOrigin: CrossOriginMode): this {
    this.crossOrigin = crossOrigin;
    return this;
  }

  public setWithCredentials(withCredentials: boolean): this {
    this.withCredentials = withCredentials;
    return this;
  }

  public setPath(path: string): this {
    this.path = path;
    return this;
  }

  public setResourcePath(path: string): this {
    this.resourcePath = path;
    return this;
  }

  public setRequestHeader(header: Readonly<Record<string, string>>): this {
    this.requestHeader = header;
    return this;
  }

  public setPriority(priority: RequestPriority): this {
    this.priority = priority;
    return this;
  }

  public setCache(cache: RequestCache): this {
    this.cache = cache;
    return this;
  }

  public followSettings(source: LoaderSettings): this {
    return this.setPriority(source.priority)
      .setCache(source.cache)
      .setPath(source.path)
      .setCrossOrigin(source.crossOrigin)
      .setRequestHeader(source.requestHeader)
      .setWithCredentials(source.withCredentials);
  }

  public abort(): this {
    return this;
  }

  protected addressOf(source: string): string {
    return this.manager.resolveURL(`${this.path}${source}`);
  }

  protected requestInit(): RequestInit {
    return {
      credentials: this.credentials(),
      headers: { ...this.requestHeader },
      priority: this.priority,
      cache: this.cache,
    };
  }

  protected credentials(): RequestCredentials {
    if (this.withCredentials) {
      return "include";
    }
    return "same-origin";
  }

  protected handOver<TFile>(url: string, give: Effect.Effect<TFile>): Effect.Effect<TFile> {
    const { manager } = this;
    return Effect.sync(() => {
      manager.itemStart(url);
    }).pipe(
      Effect.andThen(Effect.yieldNow),
      Effect.andThen(give),
      Effect.tap(() =>
        Effect.sync(() => {
          manager.itemEnd(url);
        }),
      ),
    );
  }
}
