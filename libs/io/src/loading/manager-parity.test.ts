import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option } from "effect";
import { array, constantFrom, record } from "fast-check";
import { Cache, Loader, LoaderUtils, LoadingManager } from "three";

import { createLoadingManager, extractUrlBase, loadCache, resolveLoadUrl } from "./index.ts";

/** @hime5 effect-three.test.loading-manager.plan */
const PLAN = { runs: 300, operations: 24 } as const;

/** @hime5 effect-three.test.loading-manager.first-seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.loading-manager.fixed-seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.loading-manager.patterns */
const PATTERNS = { ships: /sh[io]p/u, winds: /w[io]nd/gu } as const;

/** @hime5 effect-three.test.loading-manager.ship-handler */
const SHIP_HANDLER = new Loader();

/** @hime5 effect-three.test.loading-manager.wind-handler */
const WIND_HANDLER = new Loader();

/** @hime5 effect-three.test.loading-manager.address */
interface Address {
  readonly url: string;
  readonly base: string;
}

/** @hime5 effect-three.test.loading-manager.subject */
interface Subject {
  readonly manager: Readonly<{
    itemStart: (url: string) => void;
    itemEnd: (url: string) => void;
    itemError: (url: string) => void;
    resolveURL: (url: string) => string;
    addHandler: (pattern: RegExp, loader: Loader) => unknown;
    removeHandler: (pattern: RegExp) => unknown;
    abort: () => unknown;
    abortController: AbortController;
  }>;
  readonly cache: Readonly<{
    add: (key: string, file: unknown) => void;
    remove: (key: string) => void;
    clear: () => void;
  }>;
  readonly read: (key: string) => unknown;
  readonly handlerFor: (url: string) => unknown;
  readonly modify: (transform: (url: string) => string) => unknown;
  readonly enableCache: (isEnabled: boolean) => void;
  readonly join: (url: string, base: string) => string;
  readonly baseOf: (url: string) => string;
  readonly log: () => string;
}

/** @hime5 effect-three.test.loading-manager.log-writer */
type LogWriter = (...parts: readonly unknown[]) => void;

type Hooks = Required<NonNullable<Parameters<typeof createLoadingManager>[0]>>;

const hooksFor = (write: LogWriter): Hooks => ({
  onStart: (...parts): void => {
    write("start", ...parts);
  },
  onLoad: (): void => {
    write("finish");
  },
  onProgress: (...parts): void => {
    write("count", ...parts);
  },
  onError: (url): void => {
    write("error", url);
  },
});

const ownSubject = (): Subject => {
  const lines: string[] = [];
  const manager = createLoadingManager(
    hooksFor((...parts) => {
      lines.push(String(parts));
    }),
  );
  const cache = loadCache();
  cache.clear();
  return {
    manager,
    cache,
    read: (key) => Option.getOrUndefined(cache.get(key)),
    handlerFor: (url) => Option.getOrNull(manager.getHandler(url)),
    modify: (transform) => manager.setURLModifier(Option.some(transform)),
    enableCache: (isEnabled): void => {
      cache.enabled = isEnabled;
    },
    join: resolveLoadUrl,
    baseOf: extractUrlBase,
    log: () => String(lines),
  };
};

const upstreamSubject = (): Subject => {
  const lines: string[] = [];
  const hooks = hooksFor((...parts) => {
    lines.push(String(parts));
  });
  const manager = Object.assign(new LoadingManager(), hooks);
  Cache.clear();
  return {
    manager,
    cache: Cache,
    read: (key): unknown => Cache.get(key),
    handlerFor: (url) => manager.getHandler(url),
    modify: (transform) => manager.setURLModifier(transform),
    enableCache: (isEnabled): void => {
      Cache.enabled = isEnabled;
    },
    join: (url, base) => LoaderUtils.resolveURL(url, base),
    baseOf: (url) => LoaderUtils.extractUrlBase(url),
    log: () => String(lines),
  };
};

/** @hime5 effect-three.test.loading-manager.operation */
type Operation = (subject: Subject, address: Address) => unknown;

const quietly =
  (act: (subject: Subject, address: Address) => unknown): Operation =>
  (subject, address) => {
    act(subject, address);
    return "";
  };

/** @hime5 effect-three.test.loading-manager.operation-kinds */
const OPERATION_KINDS = [
  "itemStart",
  "itemEnd",
  "itemError",
  "resolveUrl",
  "modify",
  "addShips",
  "addWinds",
  "removeShips",
  "handlerFor",
  "abort",
  "enableCache",
  "disableCache",
  "addCached",
  "readCached",
  "removeCached",
  "clearCache",
  "joinUrl",
  "baseOfUrl",
] as const;

/** @hime5 effect-three.test.loading-manager.operations */
const OPERATIONS: Readonly<Record<(typeof OPERATION_KINDS)[number], Operation>> = {
  itemStart: ({ manager }, { url }) => {
    manager.itemStart(url);
  },
  itemEnd: ({ manager }, { url }) => {
    manager.itemEnd(url);
  },
  itemError: ({ manager }, { url }) => {
    manager.itemError(url);
  },
  resolveUrl: ({ manager }, { url }) => manager.resolveURL(url),
  modify: quietly(({ modify }, { base }) => modify((url) => `${base}?${url}`)),
  addShips: quietly(({ manager }) => manager.addHandler(PATTERNS.ships, SHIP_HANDLER)),
  addWinds: quietly(({ manager }) => manager.addHandler(PATTERNS.winds, WIND_HANDLER)),
  removeShips: quietly(({ manager }) => manager.removeHandler(PATTERNS.ships)),
  handlerFor: ({ handlerFor }, { url }) => handlerFor(url),
  abort: ({ manager }) => {
    const { signal } = manager.abortController;
    manager.abort();
    return `${String(signal.aborted)} ${String(manager.abortController.signal.aborted)}`;
  },
  enableCache: ({ enableCache }) => {
    enableCache(true);
  },
  disableCache: ({ enableCache }) => {
    enableCache(false);
  },
  addCached: ({ cache }, { url, base }) => {
    cache.add(`file:${url}`, base);
  },
  readCached: ({ read }, { url }) => read(`file:${url}`),
  removeCached: ({ cache }, { url }) => {
    cache.remove(`file:${url}`);
  },
  clearCache: ({ cache }) => {
    cache.clear();
  },
  joinUrl: ({ join }, { url, base }) => join(url, base),
  baseOfUrl: ({ baseOf }, { url }) => baseOf(url),
};

/** @hime5 effect-three.test.loading-manager.urls */
const URLS = [
  "ship.png",
  "wind.ogg",
  "/root/ship.png",
  "//cdn.test/ship.png",
  "https://cdn.test/a/ship.png",
  "data:text/plain,hello",
  "blob:https://cdn.test/1234",
  "caf\u0065\u0301.png",
  "",
];

/** @hime5 effect-three.test.loading-manager.bases */
const BASES = ["", "models/", "https://site.test/assets/", "HTTP://site.test"];

/** @hime5 effect-three.test.loading-manager.any-kind */
const ANY_KIND = constantFrom(...OPERATION_KINDS);

/** @hime5 effect-three.test.loading-manager.any-url */
const ANY_URL = constantFrom(...URLS);

/** @hime5 effect-three.test.loading-manager.any-base */
const ANY_BASE = constantFrom(...BASES);

/** @hime5 effect-three.test.loading-manager.any-step */
const STEP_ARBITRARY = record({ kind: ANY_KIND, url: ANY_URL, base: ANY_BASE });

oracleProperty({
  id: "effect-three.io.loading.manager-and-cache-answer-like-three",
  owns: [
    "src/loading/manager.ts#createLoadingManager",
    "src/loading/cache.ts#loadCache",
    "src/loading/urls.ts#extractUrlBase",
    "src/loading/urls.ts#resolveLoadUrl",
  ],
  law: {
    statement: "Counting, aborting, handling, caching and joining URLs answer the same as three.",
    authority: "three@0.188.0 LoadingManager, Cache and LoaderUtils",
    limits: "Up to twenty-four operations over nine URLs and four base paths.",
  },
  histories: {
    arbitrary: array(STEP_ARBITRARY, { minLength: 4, maxLength: PLAN.operations }),
    runs: PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: (steps, observe) => {
    const own = ownSubject();
    const upstream = upstreamSubject();
    for (const [index, { kind, url, base }] of steps.entries()) {
      const act = OPERATIONS[kind];
      const isSame = Object.is(act(own, { url, base }), act(upstream, { url, base }));
      observe(`${String(index)} ${kind} ${url} ${base}`, isSame && own.log() === upstream.log());
    }
  },
  check: (_plan, observations: readonly Observation[], expected) => {
    for (const { checkpoint, value } of observations) {
      const verdict = Option.fromUndefinedOr(
        differs(checkpoint, "three loading state", value, expected),
      );
      if (Option.isSome(verdict)) {
        return verdict.value;
      }
    }
    return pass;
  },
});
