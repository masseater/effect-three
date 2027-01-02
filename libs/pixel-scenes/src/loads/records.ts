import { createLoadingManager, loadCache } from "@effect-three/io/loaders";
import { Array as EffArray, Effect } from "effect";
import { Cache, LoadingManager } from "three";

import { describeLoaded, inOrder } from "./describe.ts";
import { OWN_LOADS } from "./own-loads.ts";
import type { LoadWatcher } from "./own-loads.ts";
import { SOURCES } from "./scripts.ts";
import type { LoadScript } from "./scripts.ts";
import { loadUpstream } from "./upstream-loads.ts";

type ManagerHooks = Required<NonNullable<Parameters<typeof createLoadingManager>[0]>>;

/** @hime5 effect-three.pixel-match.log-writer */
type LogWriter = (...parts: readonly unknown[]) => void;

const hooksFor = (write: LogWriter): ManagerHooks => ({
  onStart: (url, loaded, total): void => {
    write("start", url.length, loaded, total);
  },
  onLoad: (): void => {
    write("finish");
  },
  onProgress: (url, loaded, total): void => {
    write("count", url.length, loaded, total);
  },
  onError: (url): void => {
    write("error", url.length);
  },
});

const watcherFor = (write: LogWriter): LoadWatcher => ({
  onLoad: (loaded): void => {
    write(describeLoaded(loaded));
  },
  onProgress: (): void => {
    write("progress");
  },
});

/** @hime5 effect-three.pixel-match.load-copies */
const COPIES = 2;

/** @hime5 effect-three.pixel-match.load-pause */
const PAUSE = Effect.sleep("30 millis");

const setCaches = (isEnabled: boolean): Effect.Effect<void> =>
  Effect.sync(() => {
    for (const held of [loadCache(), Cache]) {
      held.clear();
      held.enabled = isEnabled;
    }
  });

const playLoads = Effect.fn(function* playLoads(
  makeLoad: (write: LogWriter) => Effect.Effect<boolean>,
) {
  const lines: string[] = [];
  const load = makeLoad((...parts) => {
    lines.push(EffArray.join(" ")(EffArray.map(String)(parts)));
  });
  const together = yield* Effect.replicateEffect(load, COPIES, { concurrency: "unbounded" });
  yield* PAUSE;
  const again = yield* load;
  yield* PAUSE;
  return [...lines, `ends ${String([...together, again])}`];
});

const ownPlay = ({ kind, source }: LoadScript): ReturnType<typeof playLoads> =>
  playLoads((write) =>
    OWN_LOADS[kind](createLoadingManager(hooksFor(write)), SOURCES[source], watcherFor(write)),
  );

const upstreamPlay = ({ kind, source }: LoadScript): ReturnType<typeof playLoads> =>
  playLoads((write) => {
    const manager = Object.assign(new LoadingManager(), hooksFor(write));
    return loadUpstream(kind, manager, { url: SOURCES[source], watcher: watcherFor(write) });
  });

export const recordLoads = Effect.fn(function* recordLoads(script: LoadScript) {
  yield* setCaches(script.isCached);
  const port = yield* ownPlay(script);
  yield* setCaches(script.isCached);
  const upstream = yield* upstreamPlay(script);
  yield* setCaches(false);
  if (script.kind === "faceBlocks") {
    return { port: inOrder(port), upstream: inOrder(upstream) };
  }
  return { port, upstream };
});
