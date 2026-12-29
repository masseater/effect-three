import { ONE, ZERO } from "@effect-three/core/numbers";
import { Effect, Option, Predicate } from "effect";

import type {
  BackendInfo,
  BackendKind,
  PassTimingEntry,
  RenderInspector,
  RenderTargetHandle,
  ResourceLogEntry,
  RgbColor,
  ShadowFilterKind,
  ToneMappingKind,
  ViewportRect,
} from "#/types.ts";

import { createCanvasTargetHandle } from "./canvas-targets.ts";
import { createPrewarmController } from "./prewarm.ts";
import type { PrewarmController } from "./prewarm.ts";
import type { CanvasSurface, CanvasTargetHandle } from "./scene-types.ts";

/** @hime5 effect-three.renderer.runtime-state.init */
export interface RuntimeStateInit {
  readonly backend: BackendKind;
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  readonly toneMapping: ToneMappingKind;
  readonly toneMappingExposure: number;
  readonly canvas?: HTMLCanvasElement | OffscreenCanvas | CanvasSurface;
}

/** @hime5 effect-three.renderer.runtime-state.shadow-store */
export interface ShadowTargetStore {
  readonly get: (id: string) => RenderTargetHandle | undefined;
  readonly set: (id: string, target: RenderTargetHandle) => void;
  readonly clear: () => void;
}

/** @hime5 effect-three.renderer.runtime-state.box */
export interface RendererRuntimeState {
  readonly backend: BackendKind;
  readonly prewarm: PrewarmController;
  readonly shadowTargets: ShadowTargetStore;
  readonly getWidth: () => number;
  readonly getHeight: () => number;
  readonly getPixelRatio: () => number;
  readonly getToneMapping: () => ToneMappingKind;
  readonly getToneMappingExposure: () => number;
  readonly getClearColor: () => RgbColor;
  readonly getClearAlpha: () => number;
  readonly getFrameAutoUpdate: () => boolean;
  readonly getFrameId: () => number;
  readonly getShadowMapEnabled: () => boolean;
  readonly getShadowFilter: () => ShadowFilterKind;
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
  readonly setClearColor: (color: RgbColor, alpha: number) => void;
  readonly setFrameAutoUpdate: (enabled: boolean) => void;
  readonly advanceFrame: (delta: number) => number;
  readonly setShadowMapEnabled: (enabled: boolean, filter?: ShadowFilterKind) => void;
  readonly setActiveRenderTarget: (target: Option.Option<RenderTargetHandle>) => void;
  readonly setActiveViewport: (rect: Option.Option<ViewportRect>) => void;
  readonly setActiveCanvasTarget: (target: Option.Option<CanvasTargetHandle>) => void;
  readonly setInspector: (inspector: Option.Option<RenderInspector>) => void;
  readonly setProfiling: (enabled: boolean) => void;
  readonly recordResource: (type: string, name: string) => void;
  readonly recordPassTiming: (name: string, startMs: number, deltaMs: number) => void;
  readonly recordPassEntry: (entry: PassTimingEntry) => number;
  readonly updatePassTimingDelta: (index: number, deltaMs: number) => void;
  readonly drawingBufferSize: () => Readonly<{ width: number; height: number }>;
}

export const currentTimestampMs = (): number => {
  if (typeof performance !== "undefined") {
    return performance.now();
  }
  return ZERO;
};

class RuntimeStateCore implements RendererRuntimeState {
  public readonly backend: BackendKind;
  public readonly prewarm: PrewarmController = createPrewarmController();
  public readonly shadowTargets: ShadowTargetStore;
  readonly #resourceLog: ResourceLogEntry[] = [];
  readonly #passTimings: PassTimingEntry[] = [];
  readonly #shadowMap = new Map<string, RenderTargetHandle>();
  readonly #homeCanvasTarget: Option.Option<CanvasTargetHandle>;
  #width: number;
  #height: number;
  #pixelRatio: number;
  #toneMapping: ToneMappingKind;
  #toneMappingExposure: number;
  #clearColor: RgbColor = { red: ZERO, green: ZERO, blue: ZERO };
  #clearAlpha: number = ONE;
  #frameAutoUpdate = true;
  #frameId: number = ZERO;
  #elapsedSeconds: number = ZERO;
  #shadowMapEnabled = false;
  #shadowFilter: ShadowFilterKind = "pcf";
  #activeRenderTarget: Option.Option<RenderTargetHandle> = Option.none();
  #activeViewport: Option.Option<ViewportRect> = Option.none();
  #activeCanvasTarget: Option.Option<CanvasTargetHandle>;
  #inspector: Option.Option<RenderInspector> = Option.none();
  #profilingActive = false;

  public constructor(init: RuntimeStateInit) {
    this.backend = init.backend;
    this.#width = Math.max(ONE, Math.trunc(init.width));
    this.#height = Math.max(ONE, Math.trunc(init.height));
    this.#pixelRatio = Math.max(Number.EPSILON, init.pixelRatio);
    this.#toneMapping = init.toneMapping;
    this.#toneMappingExposure = Math.max(ZERO, init.toneMappingExposure);
    this.#homeCanvasTarget = this.#buildHomeCanvas(init.canvas);
    this.#activeCanvasTarget = this.#homeCanvasTarget;
    this.shadowTargets = this.#makeShadowStore();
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

  #makeShadowStore(): ShadowTargetStore {
    return {
      get: (id: string): RenderTargetHandle | undefined => this.#shadowMap.get(id),
      set: (id: string, target: RenderTargetHandle): void => {
        this.#shadowMap.set(id, target);
      },
      clear: (): void => {
        this.#shadowMap.clear();
      },
    };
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

  public getClearColor(): RgbColor {
    return this.#clearColor;
  }

  public getClearAlpha(): number {
    return this.#clearAlpha;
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

  public getShadowFilter(): ShadowFilterKind {
    return this.#shadowFilter;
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
    this.#width = Math.max(ONE, Math.trunc(width));
    this.#height = Math.max(ONE, Math.trunc(height));
  }

  public setPixelRatio(ratio: number): void {
    this.#pixelRatio = Math.max(Number.EPSILON, ratio);
  }

  public setToneMapping(kind: ToneMappingKind, exposure?: number): void {
    this.#toneMapping = kind;
    if (Predicate.isNotUndefined(exposure)) {
      this.#toneMappingExposure = Math.max(ZERO, exposure);
    }
  }

  public setClearColor(color: RgbColor, alpha: number): void {
    this.#clearColor = color;
    this.#clearAlpha = alpha;
  }

  public setFrameAutoUpdate(enabled: boolean): void {
    this.#frameAutoUpdate = enabled;
  }

  public advanceFrame(delta: number): number {
    this.#frameId += ONE;
    this.#elapsedSeconds += Math.max(ZERO, delta);
    if (this.#elapsedSeconds < ZERO) {
      this.#elapsedSeconds = ZERO;
    }
    return this.#frameId;
  }

  public setShadowMapEnabled(enabled: boolean, filter?: ShadowFilterKind): void {
    this.#shadowMapEnabled = enabled;
    if (Predicate.isNotUndefined(filter)) {
      this.#shadowFilter = filter;
    }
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
      return -ONE;
    }
    const idx = this.#passTimings.length;
    this.#passTimings.push({
      name: entry.name,
      width: Math.max(ONE, Math.trunc(entry.width)),
      height: Math.max(ONE, Math.trunc(entry.height)),
      startMs: entry.startMs,
      deltaMs: Math.max(ZERO, entry.deltaMs),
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
      deltaMs: Math.max(ZERO, deltaMs),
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
      deltaMs: Math.max(ZERO, deltaMs),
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
        width: Math.max(ONE, Math.round(target.width * target.pixelRatio)),
        height: Math.max(ONE, Math.round(target.height * target.pixelRatio)),
      };
    }
    return {
      width: Math.max(ONE, Math.round(this.#width * this.#pixelRatio)),
      height: Math.max(ONE, Math.round(this.#height * this.#pixelRatio)),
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

export const runPassWithInspector = <TVal>(
  state: RendererRuntimeState,
  spec: Readonly<{ name: string; dims?: Readonly<{ width: number; height: number }> }>,
  eff: Effect.Effect<TVal>,
): Effect.Effect<TVal> =>
  Effect.gen(function* inspectPass() {
    notifyInspector(state, "begin");
    const startCount = state.getPassTimingsCount();
    const startMs = currentTimestampMs();
    const result = yield* eff;
    if (!hasRecordedPassName(state, startCount, spec.name)) {
      const dims = resolvePassDims(state, spec.dims);
      state.recordPassEntry({
        name: spec.name,
        width: dims.width,
        height: dims.height,
        startMs,
        deltaMs: currentTimestampMs() - startMs,
      });
    }
    notifyInspector(state, "finish");
    return result;
  });
