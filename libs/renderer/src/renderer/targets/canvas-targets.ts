import { NOTHING, WHOLE, X_OFFSET, Y_OFFSET, Z_OFFSET } from "@effect-three/numbers";
import { freshName } from "@effect-three/tsl/tsl";
import { Predicate } from "effect";

import type {
  CanvasSurface,
  CanvasTargetHandle,
  ComputeBindingEntry,
  ComputeDispatchInput,
  ComputePassHandle,
  ComputePassSpec,
} from "#/renderer/scene-input/index.ts";

const isMutableDomCanvas = (
  canvas: HTMLCanvasElement | OffscreenCanvas | CanvasSurface,
): canvas is HTMLCanvasElement | OffscreenCanvas =>
  (typeof HTMLCanvasElement !== "undefined" && canvas instanceof HTMLCanvasElement) ||
  (typeof OffscreenCanvas !== "undefined" && canvas instanceof OffscreenCanvas);

const applyCanvasElementSize = (
  canvas: HTMLCanvasElement | OffscreenCanvas | CanvasSurface,
  dims: Readonly<{ width: number; height: number; pixelRatio: number; updateStyle: boolean }>,
): HTMLCanvasElement | OffscreenCanvas | CanvasSurface => {
  if (!isMutableDomCanvas(canvas)) {
    return canvas;
  }
  canvas.width = Math.max(WHOLE, Math.round(dims.width * dims.pixelRatio));
  canvas.height = Math.max(WHOLE, Math.round(dims.height * dims.pixelRatio));
  if (
    dims.updateStyle &&
    typeof HTMLCanvasElement !== "undefined" &&
    canvas instanceof HTMLCanvasElement
  ) {
    canvas.style.width = `${String(dims.width)}px`;
    canvas.style.height = `${String(dims.height)}px`;
  }
  return canvas;
};

class CanvasTargetCore implements CanvasTargetHandle {
  public readonly id: string;
  public readonly domElement: HTMLCanvasElement | OffscreenCanvas | CanvasSurface;
  #width: number;
  #height: number;
  #pixelRatio: number;
  #disposed = false;

  public constructor(
    canvas: HTMLCanvasElement | OffscreenCanvas | CanvasSurface,
    initial: Readonly<{ width: number; height: number; pixelRatio: number }>,
  ) {
    this.id = freshName("canvas-target");
    this.domElement = canvas;
    this.#width = Math.max(WHOLE, Math.trunc(initial.width));
    this.#height = Math.max(WHOLE, Math.trunc(initial.height));
    this.#pixelRatio = Math.max(Number.EPSILON, initial.pixelRatio);
  }

  public get width(): number {
    return this.#width;
  }

  public get height(): number {
    return this.#height;
  }

  public get pixelRatio(): number {
    return this.#pixelRatio;
  }

  public get disposed(): boolean {
    return this.#disposed;
  }

  public setSize(width: number, height: number, updateStyle = true): void {
    this.#width = Math.max(WHOLE, Math.trunc(width));
    this.#height = Math.max(WHOLE, Math.trunc(height));
    applyCanvasElementSize(this.domElement, {
      width: this.#width,
      height: this.#height,
      pixelRatio: this.#pixelRatio,
      updateStyle,
    });
  }

  public setPixelRatio(ratio: number): void {
    this.#pixelRatio = Math.max(Number.EPSILON, ratio);
    applyCanvasElementSize(this.domElement, {
      width: this.#width,
      height: this.#height,
      pixelRatio: this.#pixelRatio,
      updateStyle: false,
    });
  }

  public dispose(): void {
    this.#disposed = true;
  }
}

export const createCanvasTargetHandle = (
  canvas: HTMLCanvasElement | OffscreenCanvas | CanvasSurface,
  initial: Readonly<{ width: number; height: number; pixelRatio: number }>,
): CanvasTargetHandle => new CanvasTargetCore(canvas, initial);

export const createComputePass = (spec: ComputePassSpec): ComputePassHandle => {
  const id = spec.id ?? freshName("compute-pass");
  const entryPoint = spec.entryPoint ?? "main";
  const [dx, dy, dz] = spec.dispatchSize;
  let dispatchSize: readonly [number, number, number] = [
    Math.max(WHOLE, Math.trunc(dx)),
    Math.max(WHOLE, Math.trunc(dy)),
    Math.max(WHOLE, Math.trunc(dz)),
  ];
  let bindings: readonly ComputeBindingEntry[] = spec.bindings ?? [];
  let disposed = false;
  return {
    id,
    wgsl: spec.wgsl,
    entryPoint,
    get dispatchSize(): readonly [number, number, number] {
      return dispatchSize;
    },
    get bindings(): readonly ComputeBindingEntry[] {
      return bindings;
    },
    get disposed(): boolean {
      return disposed;
    },
    setDispatchSize: (x: number, y: number, zz: number): void => {
      dispatchSize = [
        Math.max(WHOLE, Math.trunc(x)),
        Math.max(WHOLE, Math.trunc(y)),
        Math.max(WHOLE, Math.trunc(zz)),
      ];
    },
    setBindings: (next: readonly ComputeBindingEntry[]): void => {
      bindings = next;
    },
    dispose: (): void => {
      disposed = true;
    },
  };
};

export const computePassToDispatch = (
  item:
    | ComputePassHandle
    | Readonly<{
        wgsl: string;
        entryPoint?: string;
        workgroups: readonly [number, number, number];
        bindings?: readonly ComputeBindingEntry[];
      }>,
): Readonly<{
  wgsl: string;
  entryPoint: string;
  workgroups: readonly [number, number, number];
  bindings: readonly ComputeBindingEntry[];
  disposed: boolean;
}> => {
  if ("dispatchSize" in item) {
    return {
      wgsl: item.wgsl,
      entryPoint: item.entryPoint,
      workgroups: [
        Math.max(WHOLE, Math.trunc(item.dispatchSize[X_OFFSET])),
        Math.max(WHOLE, Math.trunc(item.dispatchSize[Y_OFFSET])),
        Math.max(WHOLE, Math.trunc(item.dispatchSize[Z_OFFSET])),
      ],
      bindings: item.bindings,
      disposed: item.disposed,
    };
  }
  return {
    wgsl: item.wgsl,
    entryPoint: item.entryPoint ?? "main",
    workgroups: item.workgroups,
    bindings: item.bindings ?? [],
    disposed: false,
  };
};

/** @hime5 effect-three.renderer.canvas-targets.ctx2d-like */
interface DrawImage2DContext {
  readonly drawImage: (
    ...args: readonly [
      src: HTMLCanvasElement | OffscreenCanvas | CanvasSurface,
      x: number,
      y: number,
      width?: number,
      height?: number,
    ]
  ) => void;
}

const isDrawImage2DContext = Predicate.compose(
  Predicate.isObjectKeyword,
  (val): val is DrawImage2DContext => "drawImage" in val && Predicate.isFunction(val.drawImage),
);

const request2DContext = (canvas: HTMLCanvasElement | OffscreenCanvas | CanvasSurface): unknown => {
  if (isMutableDomCanvas(canvas)) {
    return canvas.getContext("2d");
  }
  return canvas.getContext("2d");
};

export const syncCanvasPixelDimensions = (
  canvas: HTMLCanvasElement | OffscreenCanvas | CanvasSurface,
  dims: Readonly<{ width: number; height: number }>,
): void => {
  if (!isMutableDomCanvas(canvas)) {
    return;
  }
  const safeW = Math.max(WHOLE, Math.trunc(dims.width));
  const safeH = Math.max(WHOLE, Math.trunc(dims.height));
  if (canvas.width !== safeW) {
    canvas.width = safeW;
  }
  if (canvas.height !== safeH) {
    canvas.height = safeH;
  }
};

export const blitCanvasToTarget = (
  source: HTMLCanvasElement | OffscreenCanvas | CanvasSurface,
  dest: HTMLCanvasElement | OffscreenCanvas | CanvasSurface,
  fallback: Readonly<{ width: number; height: number }>,
): void => {
  if (dest === source) {
    return;
  }
  const ctx2d = request2DContext(dest);
  if (!isDrawImage2DContext(ctx2d)) {
    return;
  }
  const drawW = Math.max(WHOLE, Math.trunc(dest.width || source.width || fallback.width));
  const drawH = Math.max(WHOLE, Math.trunc(dest.height || source.height || fallback.height));
  ctx2d.drawImage(source, NOTHING, NOTHING, drawW, drawH);
};

export const computeBatchDims = (
  passes: readonly (ComputeDispatchInput | ComputePassHandle)[],
): Readonly<{ width: number; height: number }> => {
  for (const item of passes) {
    const parsed = computePassToDispatch(item);
    if (!parsed.disposed) {
      return { width: parsed.workgroups[X_OFFSET], height: parsed.workgroups[Y_OFFSET] };
    }
  }
  return { width: 1, height: 1 };
};
