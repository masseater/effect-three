import { ONE, THREE, ZERO } from "@effect-three/core/numbers";
import { Effect, Exit, Option, Ref, Scope, Semaphore } from "effect";

import type { DrawCommand, GpuQueryKind, RenderBundleDescriptor, TextureFormat } from "#/types.ts";

export { countBundleInstances } from "./scene-utils.ts";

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
const DEFAULT_INDEX_SIZE = THREE;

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
  vertexCount: Math.max(ZERO, Math.trunc(counts.vertexCount ?? ZERO)),
  indexCount: Math.max(ZERO, Math.trunc(counts.indexCount ?? ZERO)),
  instanceCount: Math.max(ZERO, Math.trunc(counts.instanceCount ?? ONE)),
  firstInstance: Math.max(ZERO, Math.trunc(counts.firstInstance ?? ZERO)),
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
      vertexCount: counts.vertexCount ?? ZERO,
      indexCount: counts.indexCount ?? ZERO,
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
  sampleCount: Math.max(ONE, Math.trunc(options.sampleCount ?? ONE)),
});

export const countBundleTriangles = (bundle: RenderBundleDescriptor): number => {
  let total = ZERO;
  for (const cmd of bundle.commands) {
    let prims = cmd.vertexCount;
    if (cmd.indexCount > ZERO) {
      prims = cmd.indexCount;
    }
    total +=
      Math.floor(Math.max(ZERO, prims) / DEFAULT_INDEX_SIZE) * Math.max(ZERO, cmd.instanceCount);
  }
  return total;
};

export const createGpuQuery = (
  id: string,
  kind: GpuQueryKind,
  count = ONE,
): GpuQueryDescriptor => ({
  id,
  kind,
  count: Math.max(ONE, Math.trunc(count)),
});

export const describeOffscreenTarget = (
  width: number,
  height: number,
  pixelRatio = ONE,
): OffscreenTargetDescriptor => ({
  width: Math.max(ONE, Math.trunc(width)),
  height: Math.max(ONE, Math.trunc(height)),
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

const disposeStale = (
  entries: readonly ReconcilerEntry[],
  desiredKeys: readonly string[],
): Effect.Effect<readonly ReconcilerEntry[]> =>
  Effect.gen(function* prune() {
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

const syncEntries = (
  ctx: Readonly<{
    parentScope: Scope.Scope;
    entriesRef: Ref.Ref<readonly ReconcilerEntry[]>;
    onCreate: (key: string, scope: Scope.Scope) => Effect.Effect<void>;
  }>,
  keys: readonly string[],
): Effect.Effect<readonly string[]> =>
  Effect.gen(function* runSync() {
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

export const createResourceReconciler = (
  onCreate: (key: string, scope: Scope.Scope) => Effect.Effect<void>,
): Effect.Effect<ResourceReconciler, never, Scope.Scope> =>
  Effect.gen(function* makeReconciler() {
    const parentScope = yield* Scope.Scope;
    const entriesRef = yield* Ref.make<readonly ReconcilerEntry[]>([]);
    const lock = yield* Semaphore.make(ONE);
    return {
      sync: (keys: readonly string[]): Effect.Effect<readonly string[]> =>
        lock.withPermits(ONE)(syncEntries({ parentScope, entriesRef, onCreate }, keys)),
      activeCount: Ref.get(entriesRef).pipe(Effect.map((list) => list.length)),
    };
  });
