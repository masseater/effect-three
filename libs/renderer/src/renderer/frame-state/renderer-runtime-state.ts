import { NOTHING, STEP, WHOLE } from "@effect-three/numbers";
import { Effect, Option, Predicate, flow } from "effect";

import type { PassTimingEntry, RenderInspector, ResourceLogEntry } from "#/renderer/contract.ts";
import { createPrewarmController } from "#/renderer/prewarm.ts";
import type { PrewarmController } from "#/renderer/prewarm.ts";
import type {
  CanvasSurface,
  CanvasTargetHandle,
  LiveFog,
  RendererConfig,
} from "#/renderer/scene-input/index.ts";
import { createLiveFog } from "#/renderer/scene-input/index.ts";
import { createCanvasTargetHandle, screenDepthFormat } from "#/renderer/targets/index.ts";
import type {
  BackendInfo,
  BackendKind,
  RenderTargetHandle,
  ToneMappingKind,
  ViewportRect,
} from "#/types.ts";

import {
  createClearing,
  createDrawOrdering,
  createDrawnOutputs,
  createEnvironmentStore,
  createRecordingShelf,
} from "./environment-store.ts";
import type {
  DrawOrdering,
  DrawnOutputs,
  Clearing,
  EnvironmentStore,
  RecordingShelf,
} from "./environment-store.ts";
import { createShadowTargetStore } from "./shadow-store.ts";
import type { ShadowTargetStore } from "./shadow-store.ts";
import { createLiveSpots } from "./spot-projection.ts";
import type { LiveSpots } from "./spot-projection.ts";

/** @hime5 effect-three.renderer.runtime-state.init */
export interface RuntimeStateInit {
  readonly backend: BackendKind;
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  readonly toneMapping: ToneMappingKind;
  readonly toneMappingExposure: number;
  readonly stencil?: boolean | undefined;
  readonly sampling?: Pick<RendererConfig, "antialias" | "samples">;
  readonly alpha?: boolean | undefined;
  readonly canvas?: HTMLCanvasElement | OffscreenCanvas | CanvasSurface;
}

/** @hime5 effect-three.renderer.runtime-state.smoothed-samples */
const SMOOTHED_SAMPLES = 4;

const screenSamples = ({
  antialias = false,
  samples = NOTHING,
}: NonNullable<RuntimeStateInit["sampling"]> = {}): number => {
  if (samples > NOTHING) {
    return samples;
  }
  if (antialias) {
    return SMOOTHED_SAMPLES;
  }
  return WHOLE;
};

/** @hime5 effect-three.renderer.runtime-state.box */
export interface RendererRuntimeState {
  readonly backend: BackendKind;
  readonly prewarm: PrewarmController;
  readonly shadowTargets: ShadowTargetStore;
  readonly environments: EnvironmentStore;
  readonly liveFog: LiveFog;
  readonly liveSpots: LiveSpots;
  readonly clearing: Clearing;
  readonly ordering: DrawOrdering;
  readonly recordings: RecordingShelf;
  readonly outputs: DrawnOutputs;
  readonly hasStencil: boolean;
  readonly samples: number;
  readonly depthFormat: ReturnType<typeof screenDepthFormat>;
  readonly getWidth: () => number;
  readonly getHeight: () => number;
  readonly getPixelRatio: () => number;
  readonly getToneMapping: () => ToneMappingKind;
  readonly getToneMappingExposure: () => number;
  readonly getFrameAutoUpdate: () => boolean;
  readonly getFrameId: () => number;
  readonly getShadowMapEnabled: () => boolean;
  readonly getActiveRenderTarget: () => Option.Option<RenderTargetHandle>;
  readonly getActiveViewport: () => Option.Option<ViewportRect>;
  readonly getActiveCanvasTarget: () => Option.Option<CanvasTargetHandle>;
  readonly getInspector: () => Option.Option<RenderInspector>;
  readonly getResourceLog: () => readonly ResourceLogEntry[];
  readonly getPassTimingsSince: (startIndex: number) => readonly PassTimingEntry[];
  readonly getPassTimingsCount: () => number;
  readonly isProfiling: () => boolean;
  readonly setSize: (width: number, height: number) => void;
  readonly setPixelRatio: (ratio: number) => void;
  readonly setToneMapping: (kind: ToneMappingKind, exposure?: number) => void;
  readonly setFrameAutoUpdate: (enabled: boolean) => void;
  readonly advanceFrame: (delta: number) => number;
  readonly setShadowMapEnabled: (enabled: boolean) => void;
  readonly setActiveRenderTarget: (target: Option.Option<RenderTargetHandle>) => void;
  readonly setActiveViewport: (rect: Option.Option<ViewportRect>) => void;
  readonly setActiveCanvasTarget: (target: Option.Option<CanvasTargetHandle>) => void;
  readonly setInspector: (inspector: Option.Option<RenderInspector>) => void;
  readonly setProfiling: (enabled: boolean) => void;
  readonly recordResource: (type: string, name: string) => void;
  readonly recordPassTiming: (name: string, startMs: number, deltaMs: number) => void;
  readonly recordPassEntry: (entry: PassTimingEntry) => number;
  readonly updatePassTimingDelta: (index: number, deltaMs: number) => void;
  readonly timestampMs: () => number;
  readonly drawingBufferSize: () => Readonly<{ width: number; height: number }>;
}

const pageTime: Effect.Effect<number> = Effect.sync(() => {
  if (typeof performance === "undefined") {
    return NOTHING;
  }
  return performance.now();
});

const readPageTime = flow(() => pageTime, Effect.runSync);

const wholeSize = ({
  width,
  height,
}: Pick<RuntimeStateInit, "width" | "height">): Pick<RuntimeStateInit, "width" | "height"> => ({
  width: Math.max(WHOLE, Math.trunc(width)),
  height: Math.max(WHOLE, Math.trunc(height)),
});

const clearingFor = (
  { alpha = true, backend }: RuntimeStateInit,
  outputs: DrawnOutputs,
): Clearing =>
  createClearing({ isTransparent: alpha, premultiplies: alpha || backend === "webgl2" }, outputs);

class RuntimeStateCore implements RendererRuntimeState {
  public readonly backend: BackendKind;
  public readonly prewarm: PrewarmController = createPrewarmController();
  public readonly shadowTargets: ShadowTargetStore = createShadowTargetStore();
  public readonly environments: EnvironmentStore = createEnvironmentStore();
  public readonly liveFog: LiveFog = createLiveFog();
  public readonly liveSpots: LiveSpots = createLiveSpots();
  public readonly clearing: Clearing;
  public readonly ordering: DrawOrdering = createDrawOrdering();
  public readonly recordings: RecordingShelf = createRecordingShelf();
  public readonly outputs: DrawnOutputs = createDrawnOutputs();
  public readonly timestampMs: () => number = readPageTime;
  public readonly hasStencil: boolean;
  public readonly samples: number;
  readonly #resourceLog: ResourceLogEntry[] = [];
  readonly #passTimings: PassTimingEntry[] = [];
  readonly #homeCanvasTarget: Option.Option<CanvasTargetHandle>;
  #width: number;
  #height: number;
  #pixelRatio: number;
  #toneMapping: ToneMappingKind;
  #toneMappingExposure: number;
  #frameAutoUpdate = true;
  #frameId: number = NOTHING;
  #elapsedSeconds: number = NOTHING;
  #shadowMapEnabled = false;
  #activeRenderTarget: Option.Option<RenderTargetHandle> = Option.none();
  #activeViewport: Option.Option<ViewportRect> = Option.none();
  #activeCanvasTarget: Option.Option<CanvasTargetHandle>;
  #inspector: Option.Option<RenderInspector> = Option.none();
  #profilingActive = false;

  public constructor(init: RuntimeStateInit) {
    this.backend = init.backend;
    this.hasStencil = init.stencil === true;
    this.samples = screenSamples(init.sampling);
    this.clearing = clearingFor(init, this.outputs);
    ({ width: this.#width, height: this.#height } = wholeSize(init));
    this.#pixelRatio = Math.max(Number.EPSILON, init.pixelRatio);
    this.#toneMapping = init.toneMapping;
    this.#toneMappingExposure = Math.max(NOTHING, init.toneMappingExposure);
    this.#homeCanvasTarget = this.#buildHomeCanvas(init.canvas);
    this.#activeCanvasTarget = this.#homeCanvasTarget;
  }

  #buildHomeCanvas(
    canvas?: HTMLCanvasElement | OffscreenCanvas | CanvasSurface,
  ): Option.Option<CanvasTargetHandle> {
    if (Predicate.isUndefined(canvas)) {
      return Option.none();
    }
    return Option.some(
      createCanvasTargetHandle(canvas, {
        width: this.#width,
        height: this.#height,
        pixelRatio: this.#pixelRatio,
      }),
    );
  }

  public get depthFormat(): RendererRuntimeState["depthFormat"] {
    return screenDepthFormat(this.hasStencil);
  }

  public getWidth(): number {
    return this.#width;
  }

  public getHeight(): number {
    return this.#height;
  }

  public getPixelRatio(): number {
    return this.#pixelRatio;
  }

  public getToneMapping(): ToneMappingKind {
    return this.#toneMapping;
  }

  public getToneMappingExposure(): number {
    return this.#toneMappingExposure;
  }

  public getFrameAutoUpdate(): boolean {
    return this.#frameAutoUpdate;
  }

  public getFrameId(): number {
    return this.#frameId;
  }

  public getShadowMapEnabled(): boolean {
    return this.#shadowMapEnabled;
  }

  public getActiveRenderTarget(): Option.Option<RenderTargetHandle> {
    return this.#activeRenderTarget;
  }

  public getActiveViewport(): Option.Option<ViewportRect> {
    return this.#activeViewport;
  }

  public getActiveCanvasTarget(): Option.Option<CanvasTargetHandle> {
    return this.#activeCanvasTarget;
  }

  public getInspector(): Option.Option<RenderInspector> {
    return this.#inspector;
  }

  public getResourceLog(): readonly ResourceLogEntry[] {
    return [...this.#resourceLog];
  }

  public getPassTimingsSince(startIndex: number): readonly PassTimingEntry[] {
    return this.#passTimings.slice(startIndex);
  }

  public getPassTimingsCount(): number {
    return this.#passTimings.length;
  }

  public isProfiling(): boolean {
    return this.#profilingActive;
  }

  public setSize(width: number, height: number): void {
    this.#width = Math.max(WHOLE, Math.trunc(width));
    this.#height = Math.max(WHOLE, Math.trunc(height));
  }

  public setPixelRatio(ratio: number): void {
    this.#pixelRatio = Math.max(Number.EPSILON, ratio);
  }

  public setToneMapping(kind: ToneMappingKind, exposure?: number): void {
    this.#toneMapping = kind;
    if (Predicate.isNotUndefined(exposure)) {
      this.#toneMappingExposure = Math.max(NOTHING, exposure);
    }
  }

  public setFrameAutoUpdate(enabled: boolean): void {
    this.#frameAutoUpdate = enabled;
  }

  public advanceFrame(delta: number): number {
    this.#frameId += STEP;
    this.#elapsedSeconds += Math.max(NOTHING, delta);
    if (this.#elapsedSeconds < NOTHING) {
      this.#elapsedSeconds = NOTHING;
    }
    return this.#frameId;
  }

  public setShadowMapEnabled(enabled: boolean): void {
    this.#shadowMapEnabled = enabled;
  }

  public setActiveRenderTarget(target: Option.Option<RenderTargetHandle>): void {
    this.#activeRenderTarget = target;
  }

  public setActiveViewport(rect: Option.Option<ViewportRect>): void {
    this.#activeViewport = rect;
  }

  public setActiveCanvasTarget(target: Option.Option<CanvasTargetHandle>): void {
    if (Option.isNone(target)) {
      this.#activeCanvasTarget = this.#homeCanvasTarget;
      return;
    }
    this.#activeCanvasTarget = target;
  }

  public setInspector(inspector: Option.Option<RenderInspector>): void {
    this.#inspector = inspector;
  }

  public setProfiling(enabled: boolean): void {
    this.#profilingActive = enabled;
  }

  public recordResource(type: string, name: string): void {
    this.#resourceLog.push({ type, name });
  }

  public recordPassEntry(entry: PassTimingEntry): number {
    if (!this.#profilingActive) {
      return -WHOLE;
    }
    const idx = this.#passTimings.length;
    this.#passTimings.push({
      name: entry.name,
      width: Math.max(WHOLE, Math.trunc(entry.width)),
      height: Math.max(WHOLE, Math.trunc(entry.height)),
      startMs: entry.startMs,
      deltaMs: Math.max(NOTHING, entry.deltaMs),
    });
    return idx;
  }

  public updatePassTimingDelta(index: number, deltaMs: number): void {
    const existing = this.#passTimings[index];
    if (Predicate.isUndefined(existing)) {
      return;
    }
    this.#passTimings[index] = {
      ...existing,
      deltaMs: Math.max(NOTHING, deltaMs),
    };
  }

  public recordPassTiming(name: string, startMs: number, deltaMs: number): void {
    if (!this.#profilingActive) {
      return;
    }
    const dims = this.#activeTargetSize();
    this.recordPassEntry({
      name,
      width: dims.width,
      height: dims.height,
      startMs,
      deltaMs: Math.max(NOTHING, deltaMs),
    });
  }

  #activeTargetSize(): Readonly<{ width: number; height: number }> {
    if (Option.isSome(this.#activeRenderTarget)) {
      return {
        width: this.#activeRenderTarget.value.width,
        height: this.#activeRenderTarget.value.height,
      };
    }
    return this.drawingBufferSize();
  }

  public drawingBufferSize(): Readonly<{ width: number; height: number }> {
    if (Option.isSome(this.#activeCanvasTarget)) {
      const target = this.#activeCanvasTarget.value;
      return {
        width: Math.max(WHOLE, Math.round(target.width * target.pixelRatio)),
        height: Math.max(WHOLE, Math.round(target.height * target.pixelRatio)),
      };
    }
    return {
      width: Math.max(WHOLE, Math.round(this.#width * this.#pixelRatio)),
      height: Math.max(WHOLE, Math.round(this.#height * this.#pixelRatio)),
    };
  }
}

export const createRendererRuntimeState = (init: RuntimeStateInit): RendererRuntimeState =>
  new RuntimeStateCore(init);

export const defaultBackendInfoForKind = (backend: BackendKind): BackendInfo => {
  const isWebGpu = backend === "webgpu";
  let coord: BackendInfo["coordinateSystem"] = "webgl2";
  if (isWebGpu) {
    coord = "webgpu";
  }
  return {
    backend,
    isWebGpu,
    isEmulated: backend === "headless",
    coordinateSystem: coord,
    hasTimestampQueries: false,
    adapter: {
      vendor: backend,
      architecture: "",
      description: backend,
      isFallbackAdapter: backend === "headless",
    },
  };
};

const hasRecordedPassName = (
  state: RendererRuntimeState,
  startIdx: number,
  passName: string,
): boolean => {
  for (const entry of state.getPassTimingsSince(startIdx)) {
    if (entry.name === passName) {
      return true;
    }
  }
  return false;
};

const resolvePassDims = (
  state: RendererRuntimeState,
  explicit?: Readonly<{ width: number; height: number }>,
): Readonly<{ width: number; height: number }> => {
  if (Predicate.isNotUndefined(explicit)) {
    return explicit;
  }
  const activeRt = state.getActiveRenderTarget();
  if (Option.isSome(activeRt)) {
    return { width: activeRt.value.width, height: activeRt.value.height };
  }
  return state.drawingBufferSize();
};

const notifyInspector = (state: RendererRuntimeState, phase: "begin" | "finish"): void => {
  const insp = state.getInspector();
  if (Option.isNone(insp)) {
    return;
  }
  if (phase === "begin" && Predicate.isNotUndefined(insp.value.beginRender)) {
    insp.value.beginRender();
    return;
  }
  if (phase === "finish" && Predicate.isNotUndefined(insp.value.finishRender)) {
    insp.value.finishRender();
  }
};

export const runPassWithInspector = Effect.fn(function* runPassWithInspector<TVal>(
  state: RendererRuntimeState,
  spec: Readonly<{ name: string; dims?: Readonly<{ width: number; height: number }> }>,
  eff: Effect.Effect<TVal>,
): Effect.fn.Return<TVal> {
  notifyInspector(state, "begin");
  const startCount = state.getPassTimingsCount();
  const startMs = state.timestampMs();
  const result = yield* eff;
  if (!hasRecordedPassName(state, startCount, spec.name)) {
    const dims = resolvePassDims(state, spec.dims);
    state.recordPassEntry({
      name: spec.name,
      width: dims.width,
      height: dims.height,
      startMs,
      deltaMs: state.timestampMs() - startMs,
    });
  }
  notifyInspector(state, "finish");
  return result;
});

export const activeSamples = (
  state: Pick<RendererRuntimeState, "getActiveRenderTarget" | "samples">,
): number =>
  Option.match(state.getActiveRenderTarget(), {
    onNone: () => state.samples,
    onSome: ({ samples }) => samples,
  });
