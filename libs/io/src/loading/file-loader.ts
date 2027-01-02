import { Cause, Deferred, Effect, Exit, MutableHashMap, Option, Predicate, Schema } from "effect";

import { loadCache } from "./cache.ts";
import { announce } from "./contract.ts";
import type { LoadListeners, LoadProgress, LoaderOf } from "./contract.ts";
import { LoadError } from "./load-error.ts";
import { LoaderBase } from "./loader-base.ts";
import type { LoadingManager } from "./manager.ts";
import { responseReader } from "./response.ts";
import type { FileKinds, ResponseReader } from "./response.ts";
import { transferBytes } from "./transport.ts";

export interface FileLoader<TKind extends keyof FileKinds> extends LoaderOf<
  string,
  FileKinds[TKind]
> {
  readonly responseType: TKind;
  readonly mimeType: string;
  readonly setMimeType: (mimeType: string) => this;
  readonly loadAs: <TMade>(
    source: string,
    request: LoadAs<FileKinds[TKind], TMade>,
  ) => Effect.Effect<TMade, LoadError>;
}

interface LoadAs<TFile, TMade> {
  readonly make: (file: TFile) => Effect.Effect<TMade, LoadError>;
  readonly onProgress?: ((progress: LoadProgress) => void) | undefined;
}

/** @hime5 effect-three.io.loading.waiter */
interface Waiter {
  readonly take: (file: unknown) => Effect.Effect<boolean>;
  readonly fail: (failure: LoadError) => Effect.Effect<boolean>;
  readonly watch: (progress: LoadProgress) => void;
}

/** @hime5 effect-three.io.loading.waiting */
const WAITING = MutableHashMap.empty<string, Waiter[]>();

const failureOf = (url: string, cause: Cause.Cause<Error>): LoadError => {
  const failure = Cause.squash(cause);
  if (Schema.is(LoadError)(failure)) {
    return failure;
  }
  return LoadError.make({ url, reason: "the file could not be read", cause: failure });
};

const waiterFor = <TFile, TMade>(
  url: string,
  made: Deferred.Deferred<TMade, LoadError>,
  {
    holds,
    request,
  }: Readonly<{
    holds: Predicate.Refinement<unknown, TFile>;
    request: LoadAs<TFile, TMade>;
  }>,
): Waiter => ({
  take: (file): Effect.Effect<boolean> => {
    if (holds(file)) {
      return Effect.exit(request.make(file)).pipe(
        Effect.flatMap((exit) => Deferred.done(made, exit)),
      );
    }
    return Deferred.fail(
      made,
      LoadError.make({ url, reason: "the file has another response type", cause: file }),
    );
  },
  fail: (failure) => Deferred.fail(made, failure),
  watch: (progress): void => {
    if (Predicate.isNotUndefined(request.onProgress)) {
      request.onProgress(progress);
    }
  },
});

class FileLoaderImpl<TKind extends keyof FileKinds>
  extends LoaderBase
  implements FileLoader<TKind>
{
  public readonly responseType: TKind;
  public mimeType = "";
  readonly #reader: ResponseReader<FileKinds[TKind]>;
  #controller = new AbortController();

  public constructor(responseType: TKind, manager?: LoadingManager) {
    super(manager);
    this.responseType = responseType;
    this.#reader = responseReader(responseType);
  }

  public setMimeType(mimeType: string): this {
    this.mimeType = mimeType;
    return this;
  }

  public override abort(): this {
    this.#controller.abort();
    this.#controller = new AbortController();
    return this;
  }

  #fetch(url: string, report: (progress: LoadProgress) => void): Effect.Effect<unknown, Error> {
    const { mimeType } = this;
    const { read } = this.#reader;
    return transferBytes({
      url,
      report,
      init: this.requestInit(),
      signals: [this.#controller.signal, this.manager.abortController.signal],
    }).pipe(Effect.flatMap((bytes) => read(bytes, mimeType)));
  }

  #settle(
    url: string,
    waiters: readonly Waiter[],
    exit: Exit.Exit<unknown, Error>,
  ): Effect.Effect<void> {
    const { manager } = this;
    const finish = Effect.sync(() => {
      manager.itemEnd(url);
    });
    return Exit.match(exit, {
      onSuccess: (file) =>
        Effect.forEach(waiters, ({ take }) => take(file), { discard: true, concurrency: 1 }),
      onFailure: (cause) =>
        Effect.forEach(waiters, ({ fail }) => fail(failureOf(url, cause)), {
          discard: true,
          concurrency: 1,
        }).pipe(
          Effect.andThen(
            Effect.sync(() => {
              manager.itemError(url);
            }),
          ),
        ),
    }).pipe(Effect.andThen(finish));
  }

  #transfer(url: string, key: string, waiter: Waiter): Effect.Effect<void> {
    const waiters = [waiter];
    MutableHashMap.set(WAITING, key, waiters);
    this.manager.itemStart(url);
    const report = (progress: LoadProgress): void => {
      for (const { watch } of waiters) {
        watch(progress);
      }
    };
    return this.#fetch(url, report).pipe(
      Effect.tap((file) =>
        Effect.sync(() => {
          loadCache().add(`file:${url}`, file);
        }),
      ),
      Effect.onExit((exit) => {
        MutableHashMap.remove(WAITING, key);
        return this.#settle(url, waiters, exit);
      }),
      Effect.exit,
      Effect.asVoid,
    );
  }

  #serve(url: string, waiter: Waiter): Effect.Effect<void> {
    const cached = loadCache().get(`file:${url}`).pipe(Option.filter(this.#reader.holds));
    if (Option.isSome(cached)) {
      return this.handOver(url, waiter.take(cached.value)).pipe(Effect.asVoid);
    }
    const key = `${this.responseType}:${url}`;
    const waiting = MutableHashMap.get(WAITING, key);
    if (Option.isSome(waiting)) {
      waiting.value.push(waiter);
      return Effect.void;
    }
    return this.#transfer(url, key, waiter);
  }

  public loadAs<TMade>(
    source: string,
    request: LoadAs<FileKinds[TKind], TMade>,
  ): Effect.Effect<TMade, LoadError> {
    const url = this.addressOf(source);
    const { holds } = this.#reader;
    return Deferred.make<TMade, LoadError>().pipe(
      Effect.tap((made) => this.#serve(url, waiterFor(url, made, { holds, request }))),
      Effect.flatMap(Deferred.await),
    );
  }

  public load(
    source: string,
    listeners: LoadListeners<FileKinds[TKind]> = {},
  ): Effect.Effect<FileKinds[TKind], LoadError> {
    return Effect.suspend(() =>
      this.loadAs(source, {
        onProgress: listeners.onProgress,
        make: (file) => announce(file, listeners),
      }),
    );
  }
}

export const createFileLoader = <TKind extends keyof FileKinds>(
  responseType: TKind,
  manager?: LoadingManager,
): FileLoader<TKind> => new FileLoaderImpl(responseType, manager);
