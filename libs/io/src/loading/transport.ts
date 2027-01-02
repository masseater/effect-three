import { NOTHING } from "@effect-three/numbers";
import { Effect, Layer, Number as EffNumber, Option, Predicate, Stream } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";

import type { LoadProgress } from "./contract.ts";
import { LoadError } from "./load-error.ts";

/** @hime5 effect-three.io.loading.transfer-request */
interface TransferRequest {
  readonly url: string;
  readonly init: RequestInit;
  readonly signals: readonly AbortSignal[];
  readonly report?: (progress: LoadProgress) => void;
}

/** @hime5 effect-three.io.loading.http-ok */
const HTTP_OK = 200;

const promisedSize = (headers: Readonly<Record<string, string | undefined>>): number =>
  Option.fromUndefinedOr(headers["x-file-size"]).pipe(
    Option.orElse(() => Option.fromUndefinedOr(headers["content-length"])),
    Option.flatMap(EffNumber.parse),
    Option.getOrElse(() => NOTHING),
  );

const joinBytes = (parts: readonly Uint8Array[], length: number): Uint8Array<ArrayBuffer> => {
  const bytes = new Uint8Array(length);
  let offset: number = NOTHING;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  return bytes;
};

const receive = Effect.fnUntraced(function* receive({ url, report }: TransferRequest) {
  const response = yield* HttpClient.get(url);
  if (response.status !== HTTP_OK) {
    const reason = `fetch for "${url}" responded with ${String(response.status)}`;
    return yield* LoadError.make({ url, reason, cause: response });
  }
  const total = promisedSize(response.headers);
  const parts: Uint8Array[] = [];
  let loaded: number = NOTHING;
  yield* response.stream.pipe(
    Stream.runForEach((part) =>
      Effect.sync(() => {
        loaded += part.byteLength;
        parts.push(part);
        if (Predicate.isNotUndefined(report)) {
          report({ lengthComputable: total !== NOTHING, loaded, total });
        }
      }),
    ),
  );
  return joinBytes(parts, loaded);
});

const stopped = (url: string, signals: readonly AbortSignal[]): Effect.Effect<never, LoadError> =>
  Effect.callback((resume) => {
    const signal = AbortSignal.any([...signals]);
    const stop = (): void => {
      resume(Effect.fail(LoadError.make({ url, reason: "the load was aborted", cause: signal })));
    };
    signal.addEventListener("abort", stop, { once: true });
    return Effect.sync(() => {
      signal.removeEventListener("abort", stop);
    });
  });

const withClient = <TFile, TFailure>(
  effect: Effect.Effect<TFile, TFailure, HttpClient.HttpClient>,
): Effect.Effect<TFile, TFailure> =>
  Layer.build(FetchHttpClient.layer).pipe(
    Effect.flatMap((client) => Effect.provideContext(effect, client)),
    Effect.scoped,
  );

export const transferBytes = (
  request: TransferRequest,
): Effect.Effect<Uint8Array<ArrayBuffer>, LoadError> =>
  receive(request).pipe(
    Effect.catchTag("HttpClientError", (cause) =>
      Effect.fail(LoadError.make({ url: request.url, reason: "the file did not arrive", cause })),
    ),
    Effect.raceFirst(stopped(request.url, request.signals)),
    Effect.provideService(FetchHttpClient.RequestInit, request.init),
    Effect.provideService(HttpClient.TracerPropagationEnabled, false),
    withClient,
  );
