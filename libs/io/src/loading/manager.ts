import { NOTHING, STEP } from "@effect-three/numbers";
import { Array as EffArray, Option, Predicate, String as EffString } from "effect";

/** @hime5 effect-three.io.loading.manager-hooks */
export interface ManagerHooks {
  readonly onStart?: (url: string, loaded: number, total: number) => void;
  readonly onLoad?: () => void;
  readonly onProgress?: (url: string, loaded: number, total: number) => void;
  readonly onError?: (url: string) => void;
}

/** @hime5 effect-three.io.loading.manager */
export interface LoadingManager {
  readonly setHooks: (hooks: ManagerHooks) => LoadingManager;
  readonly abortController: AbortController;
  readonly itemStart: (url: string) => void;
  readonly itemEnd: (url: string) => void;
  readonly itemError: (url: string) => void;
  readonly resolveURL: (url: string) => string;
  readonly setURLModifier: (transform: Option.Option<(url: string) => string>) => LoadingManager;
  readonly addHandler: (pattern: RegExp, loader: object) => LoadingManager;
  readonly removeHandler: (pattern: RegExp) => LoadingManager;
  readonly getHandler: (file: string) => Option.Option<object>;
  readonly abort: () => LoadingManager;
}

/** @hime5 effect-three.io.loading.handler */
interface Handler {
  readonly pattern: RegExp;
  readonly loader: object;
}

class LoadingManagerImpl implements LoadingManager {
  #hooks: ManagerHooks;
  #isLoading = false;
  #loaded = NOTHING;
  #total = NOTHING;
  #transform: Option.Option<(url: string) => string> = Option.none();
  #handlers: readonly Handler[] = [];
  #controller: Option.Option<AbortController> = Option.none();

  public constructor(hooks: ManagerHooks) {
    this.#hooks = hooks;
  }

  public setHooks(hooks: ManagerHooks): this {
    this.#hooks = hooks;
    return this;
  }

  public get abortController(): AbortController {
    const controller = Option.getOrElse(this.#controller, () => new AbortController());
    this.#controller = Option.some(controller);
    return controller;
  }

  public itemStart(url: string): void {
    const { onStart } = this.#hooks;
    this.#total += STEP;
    if (!this.#isLoading && Predicate.isNotUndefined(onStart)) {
      onStart(url, this.#loaded, this.#total);
    }
    this.#isLoading = true;
  }

  public itemEnd(url: string): void {
    const { onProgress } = this.#hooks;
    this.#loaded += STEP;
    if (Predicate.isNotUndefined(onProgress)) {
      onProgress(url, this.#loaded, this.#total);
    }
    if (this.#loaded === this.#total) {
      this.#isLoading = false;
      this.#announceLoad();
    }
  }

  #announceLoad(): void {
    const { onLoad } = this.#hooks;
    if (Predicate.isNotUndefined(onLoad)) {
      onLoad();
    }
  }

  public itemError(url: string): void {
    const { onError } = this.#hooks;
    if (Predicate.isNotUndefined(onError)) {
      onError(url);
    }
  }

  public resolveURL(url: string): string {
    const plain = EffString.normalize("NFC")(url);
    return Option.match(this.#transform, {
      onNone: () => plain,
      onSome: (transform) => transform(plain),
    });
  }

  public setURLModifier(transform: Option.Option<(url: string) => string>): this {
    this.#transform = transform;
    return this;
  }

  public addHandler(pattern: RegExp, loader: object): this {
    this.#handlers = [...this.#handlers, { pattern, loader }];
    return this;
  }

  public removeHandler(pattern: RegExp): this {
    const found = EffArray.findFirstIndex(this.#handlers, (handler) => handler.pattern === pattern);
    if (Option.isSome(found)) {
      this.#handlers = EffArray.remove(this.#handlers, found.value);
    }
    return this;
  }

  public getHandler(file: string): Option.Option<object> {
    return EffArray.findFirst(this.#handlers, ({ pattern }) =>
      Option.isSome(EffString.search(pattern)(file)),
    ).pipe(Option.map(({ loader }) => loader));
  }

  public abort(): this {
    this.abortController.abort();
    this.#controller = Option.none();
    return this;
  }
}

/** @hime5 effect-three.io.loading.shared-manager */
const SHARED_MANAGER: LoadingManager = new LoadingManagerImpl({});

export const defaultLoadingManager = (): LoadingManager => SHARED_MANAGER;

export const createLoadingManager = (hooks: ManagerHooks = {}): LoadingManager =>
  new LoadingManagerImpl(hooks);
