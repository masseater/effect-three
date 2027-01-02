import { NOTHING, NO_ITEMS, WHOLE } from "@effect-three/numbers";
import { Effect, Exit, Option, Ref, Scope, Semaphore } from "effect";

import type { DrawCommand, RenderBundleDescriptor, TextureFormat } from "#/types.ts";

import type { GpuQueryKind } from "./query-kind.ts";

export { countBundleInstances, makeScreenRenderer } from "./scene-collect/index.ts";

/** @hime5 effect-three.renderer.commands.query */
export interface GpuQueryDescriptor {
  readonly id: string;
  readonly kind: GpuQueryKind;
  readonly count: number;
}

/** @hime5 effect-three.renderer.commands.offscreen */
export interface OffscreenTargetDescriptor {
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  readonly transferSupported: boolean;
}

/** @hime5 effect-three.renderer.commands.reconciler-entry */
interface ReconcilerEntry {
  readonly scope: Scope.Closeable;
  readonly key: string;
}

/** @hime5 effect-three.renderer.commands.reconciler */
export interface ResourceReconciler {
  readonly sync: (keys: readonly string[]) => Effect.Effect<readonly string[]>;
  readonly activeCount: Effect.Effect<number>;
}

/** @hime5 effect-three.renderer.commands.draw-defaults */
const DEFAULT_INDEX_SIZE = 3;

export const createDrawCommand = (
  id: string,
  refs: Readonly<{ geometryId: string; materialId: string }>,
  counts: Readonly<
    Partial<{
      vertexCount: number;
      indexCount: number;
      instanceCount: number;
      firstInstance: number;
      isBatched: boolean;
    }>
  > = {},
): DrawCommand => ({
  id,
  geometryId: refs.geometryId,
  materialId: refs.materialId,
  vertexCount: Math.max(NOTHING, Math.trunc(counts.vertexCount ?? NOTHING)),
  indexCount: Math.max(NOTHING, Math.trunc(counts.indexCount ?? NOTHING)),
  instanceCount: Math.max(NOTHING, Math.trunc(counts.instanceCount ?? WHOLE)),
  firstInstance: Math.max(NOTHING, Math.trunc(counts.firstInstance ?? NOTHING)),
  isBatched: counts.isBatched ?? false,
});

const multiDrawFactory =
  (isBatched: boolean) =>
  (
    id: string,
    refs: Readonly<{ geometryId: string; materialId: string }>,
    counts: Readonly<{ instanceCount: number; vertexCount?: number; indexCount?: number }>,
  ): DrawCommand =>
    createDrawCommand(id, refs, {
      instanceCount: counts.instanceCount,
      vertexCount: counts.vertexCount ?? NOTHING,
      indexCount: counts.indexCount ?? NOTHING,
      isBatched,
    });

export const createInstancedCommand = multiDrawFactory(false);

export const createBatchedCommand = multiDrawFactory(true);

export const createRenderBundle = (
  id: string,
  commands: readonly DrawCommand[],
  options: Readonly<
    Partial<{ colorFormat: TextureFormat; depthFormat: TextureFormat; sampleCount: number }>
  > = {},
): RenderBundleDescriptor => ({
  id,
  commands,
  colorFormat: options.colorFormat ?? "rgba8unorm",
  depthFormat: options.depthFormat ?? "depth24plus",
  sampleCount: Math.max(WHOLE, Math.trunc(options.sampleCount ?? WHOLE)),
});

export const countBundleTriangles = (bundle: RenderBundleDescriptor): number => {
  let total = 0;
  for (const cmd of bundle.commands) {
    let prims = cmd.vertexCount;
    if (cmd.indexCount > NO_ITEMS) {
      prims = cmd.indexCount;
    }
    total +=
      Math.floor(Math.max(NOTHING, prims) / DEFAULT_INDEX_SIZE) *
      Math.max(NOTHING, cmd.instanceCount);
  }
  return total;
};

export const createGpuQuery = (
  id: string,
  kind: GpuQueryKind,
  count = WHOLE,
): GpuQueryDescriptor => ({
  id,
  kind,
  count: Math.max(WHOLE, Math.trunc(count)),
});

export const describeOffscreenTarget = (
  width: number,
  height: number,
  pixelRatio = WHOLE,
): OffscreenTargetDescriptor => ({
  width: Math.max(WHOLE, Math.trunc(width)),
  height: Math.max(WHOLE, Math.trunc(height)),
  pixelRatio: Math.max(Number.EPSILON, pixelRatio),
  transferSupported:
    typeof OffscreenCanvas !== "undefined" &&
    typeof HTMLCanvasElement !== "undefined" &&
    "transferControlToOffscreen" in HTMLCanvasElement.prototype,
});

const hasKey = (keys: readonly string[], target: string): boolean => {
  for (const key of keys) {
    if (key === target) {
      return true;
    }
  }
  return false;
};

const disposeStale = Effect.fn(function* disposeStale(
  entries: readonly ReconcilerEntry[],
  desiredKeys: readonly string[],
): Effect.fn.Return<readonly ReconcilerEntry[]> {
  const kept: ReconcilerEntry[] = [];
  for (const entry of entries) {
    if (hasKey(desiredKeys, entry.key)) {
      kept.push(entry);
    } else {
      yield* Scope.close(entry.scope, Exit.void);
    }
  }
  return kept;
});

const entryForKey = (
  entries: readonly ReconcilerEntry[],
  key: string,
): Option.Option<ReconcilerEntry> => {
  for (const entry of entries) {
    if (entry.key === key) {
      return Option.some(entry);
    }
  }
  return Option.none();
};

const syncEntries = Effect.fn(function* syncEntries(
  ctx: Readonly<{
    parentScope: Scope.Scope;
    entriesRef: Ref.Ref<readonly ReconcilerEntry[]>;
    onCreate: (key: string, scope: Scope.Scope) => Effect.Effect<void>;
  }>,
  keys: readonly string[],
): Effect.fn.Return<readonly string[]> {
  const current = yield* Ref.get(ctx.entriesRef);
  const next: ReconcilerEntry[] = [...(yield* disposeStale(current, keys))];
  for (const key of keys) {
    if (Option.isNone(entryForKey(next, key))) {
      const child = yield* Scope.fork(ctx.parentScope);
      yield* ctx.onCreate(key, child);
      next.push({ key, scope: child });
      yield* Ref.set(ctx.entriesRef, [...next]);
    }
  }
  yield* Ref.set(ctx.entriesRef, next);
  return keys;
});

export const createResourceReconciler = Effect.fn(function* createResourceReconciler(
  onCreate: (key: string, scope: Scope.Scope) => Effect.Effect<void>,
): Effect.fn.Return<ResourceReconciler, never, Scope.Scope> {
  const parentScope = yield* Scope.Scope;
  const entriesRef = yield* Ref.make<readonly ReconcilerEntry[]>([]);
  const lock = yield* Semaphore.make(WHOLE);
  return {
    sync: (keys: readonly string[]): Effect.Effect<readonly string[]> =>
      lock.withPermits(WHOLE)(syncEntries({ parentScope, entriesRef, onCreate }, keys)),
    activeCount: Ref.get(entriesRef).pipe(Effect.map((list) => list.length)),
  };
});
