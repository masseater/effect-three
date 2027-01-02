import { Option, String as EffString } from "effect";

/** @hime5 effect-three.io.loading.cache */
interface LoadCache {
  enabled: boolean;
  readonly add: (key: string, file: unknown) => void;
  readonly get: (key: string) => Option.Option<unknown>;
  readonly remove: (key: string) => void;
  readonly clear: () => void;
}

/** @hime5 effect-three.io.loading.type-mark */
const TYPE_MARK = ":";

const isBlobKey = (key: string): boolean =>
  EffString.indexOf(TYPE_MARK)(key).pipe(
    Option.map((mark) => EffString.slice(mark + TYPE_MARK.length)(key)),
    Option.exists(EffString.startsWith("blob:")),
  );

class LoadCacheImpl implements LoadCache {
  public enabled = false;
  readonly #files = new Map<string, unknown>();

  #isUsable(key: string): boolean {
    return this.enabled && !isBlobKey(key);
  }

  public add(key: string, file: unknown): void {
    if (this.#isUsable(key)) {
      this.#files.set(key, file);
    }
  }

  public get(key: string): Option.Option<unknown> {
    if (this.#isUsable(key)) {
      return Option.fromUndefinedOr(this.#files.get(key));
    }
    return Option.none();
  }

  public remove(key: string): void {
    this.#files.delete(key);
  }

  public clear(): void {
    this.#files.clear();
  }
}

/** @hime5 effect-three.io.loading.shared-cache */
const SHARED_CACHE: LoadCache = new LoadCacheImpl();

export const loadCache = (): LoadCache => SHARED_CACHE;
