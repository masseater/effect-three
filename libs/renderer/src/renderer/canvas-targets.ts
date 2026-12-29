import { BYTE_MAX, ONE, TWO, ZERO } from "@effect-three/core/numbers";
import { String as EffString } from "effect";

import type {
  CanvasSurface,
  CanvasTargetHandle,
  ComputeBindingEntry,
  ComputePassHandle,
  ComputePassSpec,
} from "./scene-types.ts";

/** @hime5 effect-three.renderer.canvas-targets.counter */
const TARGET_COUNTER = { canvas: ZERO, compute: ZERO };

/** @hime5 effect-three.renderer.canvas-targets.emulated-patterns */
const EMULATED_RENDERERS: readonly string[] = [
  "swiftshader",
  "llvmpipe",
  "software",
  "softpipe",
  "lavapipe",
  "basic render driver",
];

export const detectEmulatedRenderer = (description: string): boolean => {
  const lower = EffString.toLowerCase(description);
  for (const token of EMULATED_RENDERERS) {
    if (EffString.includes(token)(lower)) {
      return true;
    }
  }
  return false;
};

const isMutableDomCanvas = (
  canvas: HTMLCanvasElement | OffscreenCanvas | CanvasSurface,
): canvas is HTMLCanvasElement | OffscreenCanvas =>
  (typeof HTMLCanvasElement !== "undefined" && canvas instanceof HTMLCanvasElement) ||
  (typeof OffscreenCanvas !== "undefined" && canvas instanceof OffscreenCanvas);

const applyCanvasElementSize = (
  canvas: HTMLCanvasElement | OffscreenCanvas | CanvasSurface,
  dims: Readonly<{ width: number; height: number; pixelRatio: number; updateStyle: boolean }>,
): void => {
  if (!isMutableDomCanvas(canvas)) {
    return;
  }
  canvas.width = Math.max(ONE, Math.round(dims.width * dims.pixelRatio));
  canvas.height = Math.max(ONE, Math.round(dims.height * dims.pixelRatio));
  if (
    dims.updateStyle &&
    typeof HTMLCanvasElement !== "undefined" &&
    canvas instanceof HTMLCanvasElement
  ) {
    canvas.style.width = `${String(dims.width)}px`;
    canvas.style.height = `${String(dims.height)}px`;
  }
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
    TARGET_COUNTER.canvas += ONE;
    this.id = `canvas-target-${String(TARGET_COUNTER.canvas)}`;
    this.domElement = canvas;
    this.#width = Math.max(ONE, Math.trunc(initial.width));
    this.#height = Math.max(ONE, Math.trunc(initial.height));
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
    this.#width = Math.max(ONE, Math.trunc(width));
    this.#height = Math.max(ONE, Math.trunc(height));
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
  TARGET_COUNTER.compute += ONE;
  const id = spec.id ?? `compute-pass-${String(TARGET_COUNTER.compute)}`;
  const entryPoint = spec.entryPoint ?? "main";
  const [dx, dy, dz] = spec.dispatchSize;
  let dispatchSize: readonly [number, number, number] = [
    Math.max(ONE, Math.trunc(dx)),
    Math.max(ONE, Math.trunc(dy)),
    Math.max(ONE, Math.trunc(dz)),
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
        Math.max(ONE, Math.trunc(x)),
        Math.max(ONE, Math.trunc(y)),
        Math.max(ONE, Math.trunc(zz)),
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
        Math.max(ONE, Math.trunc(item.dispatchSize[ZERO])),
        Math.max(ONE, Math.trunc(item.dispatchSize[ONE])),
        Math.max(ONE, Math.trunc(item.dispatchSize[TWO])),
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

const isDrawImage2DContext = (val: unknown): val is DrawImage2DContext =>
  typeof val === "object" &&
  val !== null &&
  "drawImage" in val &&
  typeof val.drawImage === "function";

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
  const safeW = Math.max(ONE, Math.trunc(dims.width));
  const safeH = Math.max(ONE, Math.trunc(dims.height));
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
  const drawW = Math.max(ONE, Math.trunc(dest.width || source.width || fallback.width));
  const drawH = Math.max(ONE, Math.trunc(dest.height || source.height || fallback.height));
  ctx2d.drawImage(source, ZERO, ZERO, drawW, drawH);
};

/** @hime5 effect-three.renderer.canvas-targets.rgba-stride */
const RGBA_CHANNELS = 4;

const copySubRectRows = <TBuf extends Float32Array | Uint8Array>(
  buf: TBuf,
  out: TBuf,
  spec: Readonly<{
    srcWidth: number;
    rect: Readonly<{ x: number; y: number; width: number; height: number }>;
  }>,
): TBuf => {
  for (let row = ZERO; row < spec.rect.height; row += ONE) {
    const srcStart = ((spec.rect.y + row) * spec.srcWidth + spec.rect.x) * RGBA_CHANNELS;
    out.set(
      buf.subarray(srcStart, srcStart + spec.rect.width * RGBA_CHANNELS),
      row * spec.rect.width * RGBA_CHANNELS,
    );
  }
  return out;
};

export const extractSubRectFloat32 = (
  buf: Float32Array,
  srcWidth: number,
  rect: Readonly<{ x: number; y: number; width: number; height: number }>,
): Float32Array =>
  copySubRectRows(buf, new Float32Array(rect.width * rect.height * RGBA_CHANNELS), {
    srcWidth,
    rect,
  });

export const extractSubRectUint8 = (
  buf: Uint8Array,
  srcWidth: number,
  rect: Readonly<{ x: number; y: number; width: number; height: number }>,
): Uint8Array =>
  copySubRectRows(buf, new Uint8Array(rect.width * rect.height * RGBA_CHANNELS), {
    srcWidth,
    rect,
  });

/** @hime5 effect-three.renderer.canvas-targets.cube-eps */
const CUBE_DIR_EPS = 1e-6;

/** @hime5 effect-three.renderer.canvas-targets.inv-byte */
const INV_BYTE_MAX = ONE / BYTE_MAX;

/** @hime5 effect-three.renderer.canvas-targets.two */
const PAIR_STRIDE = 2;

const cubeFaceUv = (
  face: number,
  sc: number,
  tc: number,
): Readonly<{ face: number; uVal: number; vVal: number }> => ({
  face,
  uVal: sc / PAIR_STRIDE + ONE / PAIR_STRIDE,
  vVal: tc / PAIR_STRIDE + ONE / PAIR_STRIDE,
});

const pickAxisFace = (
  val: number,
  pos: Readonly<{ face: number; sc: number; tc: number }>,
  neg: Readonly<{ face: number; sc: number; tc: number }>,
): Readonly<{ face: number; uVal: number; vVal: number }> => {
  const ma = Math.max(CUBE_DIR_EPS, Math.abs(val));
  if (val >= ZERO) {
    return cubeFaceUv(pos.face, pos.sc / ma, pos.tc / ma);
  }
  return cubeFaceUv(neg.face, neg.sc / ma, neg.tc / ma);
};

export const selectCubeFaceUv = (
  dx: number,
  dy: number,
  dz: number,
): Readonly<{ face: number; uVal: number; vVal: number }> => {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const az = Math.abs(dz);
  if (ax >= ay && ax >= az) {
    return pickAxisFace(dx, { face: ZERO, sc: -dz, tc: -dy }, { face: ONE, sc: dz, tc: -dy });
  }
  if (ay >= ax && ay >= az) {
    return pickAxisFace(
      dy,
      { face: PAIR_STRIDE, sc: dx, tc: dz },
      { face: PAIR_STRIDE + ONE, sc: dx, tc: -dz },
    );
  }
  return pickAxisFace(
    dz,
    { face: RGBA_CHANNELS, sc: dx, tc: -dy },
    { face: RGBA_CHANNELS + ONE, sc: -dx, tc: -dy },
  );
};

const readFloatTexel = (
  data: Float32Array,
  pxIdx: number,
  format: string,
): readonly [number, number, number, number] => {
  if (format === "rg32float") {
    const base = pxIdx * PAIR_STRIDE;
    return [data[base] ?? ZERO, data[base + ONE] ?? ZERO, ZERO, ONE];
  }
  const base = pxIdx * RGBA_CHANNELS;
  return [
    data[base] ?? ZERO,
    data[base + ONE] ?? ZERO,
    data[base + PAIR_STRIDE] ?? ZERO,
    data[base + PAIR_STRIDE + ONE] ?? ONE,
  ];
};

const readHalfTexel = (
  data: Uint16Array,
  pxIdx: number,
  spec: Readonly<{ format: string; decodeF16: (bits: number) => number }>,
): readonly [number, number, number, number] => {
  if (spec.format === "rg16float") {
    const base = pxIdx * PAIR_STRIDE;
    return [
      spec.decodeF16(data[base] ?? ZERO),
      spec.decodeF16(data[base + ONE] ?? ZERO),
      ZERO,
      ONE,
    ];
  }
  const base = pxIdx * RGBA_CHANNELS;
  return [
    spec.decodeF16(data[base] ?? ZERO),
    spec.decodeF16(data[base + ONE] ?? ZERO),
    spec.decodeF16(data[base + PAIR_STRIDE] ?? ZERO),
    spec.decodeF16(data[base + PAIR_STRIDE + ONE] ?? ZERO),
  ];
};

const readByteCh = (data: Uint8Array, idx: number): number => (data[idx] ?? ZERO) * INV_BYTE_MAX;

const readByteTexel = (
  data: Uint8Array,
  pxIdx: number,
  format: string,
): readonly [number, number, number, number] => {
  if (format === "r8unorm") {
    return [readByteCh(data, pxIdx), ZERO, ZERO, ONE];
  }
  if (format === "rg8unorm") {
    const base = pxIdx * PAIR_STRIDE;
    return [readByteCh(data, base), readByteCh(data, base + ONE), ZERO, ONE];
  }
  const base = pxIdx * RGBA_CHANNELS;
  return [
    readByteCh(data, base),
    readByteCh(data, base + ONE),
    readByteCh(data, base + PAIR_STRIDE),
    readByteCh(data, base + PAIR_STRIDE + ONE),
  ];
};

export const readCpuTypedTexel = (
  data: Float32Array | Uint16Array | Uint8Array,
  pxIdx: number,
  spec: Readonly<{ format: string; decodeF16: (bits: number) => number }>,
): readonly [number, number, number, number] => {
  if (data instanceof Float32Array) {
    return readFloatTexel(data, pxIdx, spec.format);
  }
  if (data instanceof Uint16Array) {
    return readHalfTexel(data, pxIdx, spec);
  }
  return readByteTexel(data, pxIdx, spec.format);
};

/** @hime5 effect-three.renderer.canvas-targets.cpu-buffers */
export interface HeadlessCpuBuffers {
  readonly width: number;
  readonly height: number;
  readonly colorBuf: Uint8Array;
  readonly linearBuf: Float32Array;
  readonly depthBuf: Float32Array;
}

export const createCpuBuffers = (width: number, height: number): HeadlessCpuBuffers => {
  const safeW = Math.max(ONE, Math.trunc(width));
  const safeH = Math.max(ONE, Math.trunc(height));
  return {
    width: safeW,
    height: safeH,
    colorBuf: new Uint8Array(safeW * safeH * RGBA_CHANNELS),
    linearBuf: new Float32Array(safeW * safeH * RGBA_CHANNELS),
    depthBuf: new Float32Array(safeW * safeH),
  };
};

export const clearCpuBuffers = (
  buffers: HeadlessCpuBuffers,
  rgba: readonly [number, number, number, number],
): void => {
  const count = buffers.width * buffers.height;
  for (let idx = ZERO; idx < count; idx += ONE) {
    buffers.linearBuf.set(rgba, idx * RGBA_CHANNELS);
    buffers.depthBuf[idx] = ONE;
  }
};

export const flushCpuLinearToBytes = (buffers: HeadlessCpuBuffers): void => {
  const len = buffers.width * buffers.height * RGBA_CHANNELS;
  for (let idx = ZERO; idx < len; idx += ONE) {
    const val = buffers.linearBuf[idx] ?? ZERO;
    let clamped = val;
    if (clamped < ZERO) {
      clamped = ZERO;
    } else if (clamped > ONE) {
      clamped = ONE;
    }
    buffers.colorBuf[idx] = Math.round(clamped * BYTE_MAX);
  }
};
