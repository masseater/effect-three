import { ONE, ZERO } from "@effect-three/core/numbers";
import { Array as EffArray, Effect, Number as EffNumber, Predicate } from "effect";

import type {
  TextureDataArray,
  TextureFormat,
  TextureInput,
  TextureRegionUpload,
} from "#/types.ts";

import { readCpuTypedTexel, selectCubeFaceUv } from "./canvas-targets.ts";
import type { RendererRuntimeState } from "./renderer-runtime-state.ts";
import { resolveTextureLabel } from "./scene-lights.ts";

export { sceneViews } from "./scene-views.ts";
export type { SceneView } from "./scene-views.ts";
export {
  blitCanvasToTarget,
  clearCpuBuffers,
  createCpuBuffers,
  detectEmulatedRenderer,
  extractSubRectFloat32,
  extractSubRectUint8,
  flushCpuLinearToBytes,
  syncCanvasPixelDimensions,
} from "./canvas-targets.ts";
export type { HeadlessCpuBuffers } from "./canvas-targets.ts";
export { createRendererRuntimeState, currentTimestampMs } from "./renderer-runtime-state.ts";
export type { RendererRuntimeState } from "./renderer-runtime-state.ts";
export { normalizeCameraInput } from "./scene-collect.ts";
export { readSceneFog } from "./scene-fog.ts";
export {
  packSceneLights,
  resolveClearRgbaTuple,
  resolveDrawIndexRangeCount,
  countPrimitives,
} from "./scene-lights.ts";
export type { PackedLights } from "./scene-lights.ts";
export {
  NO_ENVIRONMENT,
  clampPixelRegion,
  collectSceneDrawItems,
  isMirrored,
  countDrawItemInstances,
  extractGeometryData,
  resolveAlbedoTexture,
  resolveEnvironment,
} from "./scene-utils.ts";
export type { EnvironmentUniforms, SceneDrawItem } from "./scene-utils.ts";
export { makeBackendService, noopDispatchCompute } from "./service-shell.ts";
export { planShadows } from "./shadow-pass.ts";
export type { ShadowPassEntry } from "./shadow-pass.ts";
export {
  buildHeadlessStoredTex,
  compareSampledDepth,
  extractSampleableFromRawTex,
  isTextureHandle,
  normalizeLightInput,
  quadMaterialFor,
  normalizeTextureInput,
  registerRenderTargetDisposeListener,
  resolveHeadlessQuadBounds,
  sampleHeadlessTexSize,
} from "./targets.ts";
export type { HeadlessStoredTex } from "./targets.ts";
export { bytesPerPixelForFormat, isFloatTextureFormat } from "./texture-formats.ts";

export const makeTrackedTextureOps = (
  tracker: Readonly<{
    initTexture: (input: TextureInput) => unknown;
    uploadTextureRegion: (input: TextureInput, region: TextureRegionUpload) => void;
  }>,
  state: RendererRuntimeState,
): Readonly<{
  initTexture: (texture: TextureInput) => Effect.Effect<void>;
  uploadTextureRegion: (texture: TextureInput, region: TextureRegionUpload) => Effect.Effect<void>;
}> => ({
  initTexture: (texture: TextureInput): Effect.Effect<void> =>
    Effect.sync(() => {
      tracker.initTexture(texture);
      state.recordResource("texture", resolveTextureLabel(texture));
    }),
  uploadTextureRegion: (texture: TextureInput, region: TextureRegionUpload): Effect.Effect<void> =>
    Effect.sync(() => {
      tracker.uploadTextureRegion(texture, region);
    }),
});

const readTypedArrayNums = (raw: ArrayBufferView): readonly number[] => {
  if (
    raw instanceof Float32Array ||
    raw instanceof Float64Array ||
    raw instanceof Int32Array ||
    raw instanceof Uint32Array ||
    raw instanceof Int16Array ||
    raw instanceof Uint16Array ||
    raw instanceof Int8Array ||
    raw instanceof Uint8Array
  ) {
    return [...raw];
  }
  return [ZERO];
};

const readVecObjectNums = (raw: Readonly<Record<string, unknown>>): readonly number[] => {
  const out = [Number(raw["x"]), Number(raw["y"])];
  if (Predicate.isNumber(raw["zz"])) {
    out.push(raw["zz"]);
  } else if (Predicate.isNumber(raw["z"])) {
    out.push(raw["z"]);
  }
  if (Predicate.isNumber(raw["ww"])) {
    out.push(raw["ww"]);
  } else if (Predicate.isNumber(raw["w"])) {
    out.push(raw["w"]);
  }
  return out;
};

const readObjectNums = (
  raw: Readonly<Record<string, unknown>>,
  recurse: (val: unknown) => readonly number[],
): readonly number[] => {
  if (
    "elements" in raw &&
    (EffArray.isArray(raw["elements"]) || ArrayBuffer.isView(raw["elements"]))
  ) {
    return recurse(raw["elements"]);
  }
  if (
    Predicate.isNumber(raw["red"]) &&
    Predicate.isNumber(raw["green"]) &&
    Predicate.isNumber(raw["blue"])
  ) {
    return [raw["red"], raw["green"], raw["blue"]];
  }
  if (Predicate.isNumber(raw["x"]) && Predicate.isNumber(raw["y"])) {
    return readVecObjectNums(raw);
  }
  return [ZERO];
};

const readArrayNums = (
  list: readonly unknown[],
  recurse: (val: unknown) => readonly number[],
): readonly number[] => {
  const out: number[] = [];
  for (const elem of list) {
    out.push(...recurse(elem));
  }
  return out;
};

const boolToNumList = (flag: boolean): readonly number[] => {
  if (flag) {
    return [ONE];
  }
  return [ZERO];
};

const flattenObjectOrArray = (
  raw: unknown,
  recurse: (val: unknown) => readonly number[],
): readonly number[] => {
  if (ArrayBuffer.isView(raw)) {
    return readTypedArrayNums(raw);
  }
  if (EffArray.isArray(raw)) {
    return readArrayNums(raw, recurse);
  }
  if (Predicate.isObject(raw)) {
    return readObjectNums(raw, recurse);
  }
  return [ZERO];
};

export const flattenTslUniformValue = (raw: unknown): readonly number[] => {
  if (Predicate.isNumber(raw)) {
    return [raw];
  }
  if (Predicate.isBoolean(raw)) {
    return boolToNumList(raw);
  }
  return flattenObjectOrArray(raw, flattenTslUniformValue);
};

/** @hime5 effect-three.renderer.backend-shared.f16-consts */
const F16 = {
  signBit: 32_768,
  infBits: 31_744,
  nanBits: 32_256,
  mantScale: 1024,
  maxMant: 1023,
  expBias: 15,
  minNormalExp: -14,
  maxExp: 15,
  subnormalExp: 24,
  two: 2,
  four: 4,
} as const;

const encodeFiniteNormalF16 = (absVal: number, sign: number, exp: number): number => {
  const scaled = absVal / F16.two ** exp - ONE;
  let mant = Math.round(scaled * F16.mantScale);
  let biasedExp = exp + F16.expBias;
  if (mant >= F16.mantScale) {
    mant = ZERO;
    biasedExp += ONE;
  }
  if (biasedExp > F16.maxExp + F16.expBias) {
    return sign + F16.infBits;
  }
  return sign + biasedExp * F16.mantScale + mant;
};

const encodeNonZeroF16 = (absVal: number, sign: number): number => {
  if (!Number.isFinite(absVal)) {
    return sign + F16.infBits;
  }
  const exp = Math.floor(Math.log2(absVal));
  if (exp < F16.minNormalExp) {
    return sign + Math.min(F16.maxMant, Math.round(absVal * F16.two ** F16.subnormalExp));
  }
  return encodeFiniteNormalF16(absVal, sign, exp);
};

const float32ToFloat16Bits = (val: number): number => {
  if (Number.isNaN(val)) {
    return F16.nanBits;
  }
  let sign = ZERO;
  if (val < ZERO || Object.is(val, -ZERO)) {
    sign = F16.signBit;
  }
  const absVal = Math.abs(val);
  if (absVal === ZERO) {
    return sign;
  }
  return encodeNonZeroF16(absVal, sign);
};

const decodeF16Mag = (exp: number, mant: number): number => {
  if (exp === ZERO) {
    return mant * F16.two ** -F16.subnormalExp;
  }
  if (exp < F16.maxExp + F16.expBias + ONE) {
    return (ONE + mant / F16.mantScale) * F16.two ** (exp - F16.expBias);
  }
  return ZERO;
};

const float16BitsToFloat32 = (bits: number): number => {
  const sign = Math.floor(bits / F16.signBit);
  const rem = bits - sign * F16.signBit;
  const exp = Math.floor(rem / F16.mantScale);
  const mag = decodeF16Mag(exp, rem - exp * F16.mantScale);
  if (sign !== ZERO) {
    return -mag;
  }
  return mag;
};

const packHalfChannels = (rgba: Float32Array, pixelCount: number, channels: number): Uint8Array => {
  const out = new Uint16Array(pixelCount * channels);
  for (let px = ZERO; px < pixelCount; px += ONE) {
    for (let ch = ZERO; ch < channels; ch += ONE) {
      out[px * channels + ch] = float32ToFloat16Bits(rgba[px * F16.four + ch] ?? ZERO);
    }
  }
  return new Uint8Array(out.buffer);
};

const packFloat2Channels = (rgba: Float32Array, pixelCount: number): Uint8Array => {
  const out = new Float32Array(pixelCount * F16.two);
  for (let px = ZERO; px < pixelCount; px += ONE) {
    out[px * F16.two] = rgba[px * F16.four] ?? ZERO;
    out[px * F16.two + ONE] = rgba[px * F16.four + ONE] ?? ZERO;
  }
  return new Uint8Array(out.buffer);
};

export const packRgbaFloatToFormatBytes = (
  rgba: Float32Array,
  pixelCount: number,
  format: TextureFormat,
): Uint8Array => {
  if (format === "rgba32float") {
    return new Uint8Array(rgba.buffer, rgba.byteOffset, pixelCount * F16.four * F16.four);
  }
  if (format === "rg32float") {
    return packFloat2Channels(rgba, pixelCount);
  }
  if (format === "rg16float") {
    return packHalfChannels(rgba, pixelCount, F16.two);
  }
  return packHalfChannels(rgba, pixelCount, F16.four);
};

const packByteChannels = (rgba: Uint8Array, pixelCount: number, channels: number): Uint8Array => {
  const out = new Uint8Array(pixelCount * channels);
  for (let px = ZERO; px < pixelCount; px += ONE) {
    for (let ch = ZERO; ch < channels; ch += ONE) {
      out[px * channels + ch] = rgba[px * F16.four + ch] ?? ZERO;
    }
  }
  return out;
};

export const packRgbaBytesToFormatBytes = (
  rgba: Uint8Array,
  pixelCount: number,
  format: TextureFormat,
): Uint8Array => {
  if (format === "r8unorm") {
    return packByteChannels(rgba, pixelCount, ONE);
  }
  if (format === "rg8unorm") {
    return packByteChannels(rgba, pixelCount, F16.two);
  }
  return rgba;
};

export const rawTextureViewFromBytes = (
  bytes: Uint8Array,
  format: TextureFormat,
): TextureDataArray => {
  if (format === "rgba32float" || format === "rg32float") {
    return new Float32Array(
      bytes.buffer,
      bytes.byteOffset,
      Math.floor(bytes.byteLength / F16.four),
    );
  }
  if (format === "rgba16float" || format === "rg16float") {
    return new Uint16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / F16.two));
  }
  return bytes;
};

const copyRegionLayerRows = (
  dst: Uint8Array,
  srcBytes: Uint8Array,
  spec: Readonly<{
    origin: readonly [number, number, number];
    copy: readonly [number, number, number];
    mipW: number;
    mipH: number;
    bpp: number;
    srcRowStride: number;
    srcSliceRows: number;
  }>,
): void => {
  const rowBytes = spec.copy[ZERO] * spec.bpp;
  for (let layer = ZERO; layer < spec.copy[F16.two]; layer += ONE) {
    for (let row = ZERO; row < spec.copy[ONE]; row += ONE) {
      const sOff = (layer * spec.srcSliceRows + row) * spec.srcRowStride;
      const dOff =
        (((spec.origin[F16.two] + layer) * spec.mipH + spec.origin[ONE] + row) * spec.mipW +
          spec.origin[ZERO]) *
        spec.bpp;
      const sliceLen = Math.min(
        rowBytes,
        Math.max(ZERO, srcBytes.byteLength - sOff),
        Math.max(ZERO, dst.byteLength - dOff),
      );
      if (sliceLen > ZERO) {
        dst.set(srcBytes.subarray(sOff, sOff + sliceLen), dOff);
      }
    }
  }
};

export const copyCpuTextureRegion = (
  dst: Uint8Array,
  region: TextureRegionUpload,
  spec: Readonly<{ mipW: number; mipH: number; mipD: number; bpp: number }>,
): void => {
  const origin = region.origin ?? ([ZERO, ZERO, ZERO] as const);
  const offBytes = Math.max(ZERO, Math.trunc(region.offset ?? ZERO));
  const srcBytes = new Uint8Array(
    region.data.buffer,
    region.data.byteOffset + Math.min(offBytes, region.data.byteLength),
    Math.max(ZERO, region.data.byteLength - offBytes),
  );
  const copyW = Math.min(
    Math.max(ONE, Math.trunc(region.size[ZERO])),
    Math.max(ZERO, spec.mipW - origin[ZERO]),
  );
  const copyH = Math.min(
    Math.max(ONE, Math.trunc(region.size[ONE])),
    Math.max(ZERO, spec.mipH - origin[ONE]),
  );
  const copyL = Math.min(
    Math.max(ONE, Math.trunc(region.size[F16.two])),
    Math.max(ZERO, spec.mipD - origin[F16.two]),
  );
  copyRegionLayerRows(dst, srcBytes, {
    origin,
    copy: [copyW, copyH, copyL],
    mipW: spec.mipW,
    mipH: spec.mipH,
    bpp: spec.bpp,
    srcRowStride: Math.max(copyW * spec.bpp, Math.trunc(region.bytesPerRow)),
    srcSliceRows: Math.max(copyH, Math.trunc(region.rowsPerImage ?? copyH)),
  });
};

/** @hime5 effect-three.renderer.backend-shared.sampleable-tex */
export interface HeadlessSampleableTex {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly format: TextureFormat;
  readonly linearBuf?: Float32Array;
  readonly depthBuf?: Float32Array;
  readonly rawData?: TextureDataArray;
  readonly cubeFaces?: readonly (TextureDataArray | undefined)[];
}

const readLinearSample = (
  buf: Float32Array,
  pxIdx: number,
): readonly [number, number, number, number] => {
  const base = pxIdx * F16.four;
  return [
    buf[base] ?? ZERO,
    buf[base + ONE] ?? ZERO,
    buf[base + F16.two] ?? ZERO,
    buf[base + F16.two + ONE] ?? ONE,
  ];
};

const clampSampleIndex = (val: number, maxExclusive: number): number =>
  EffNumber.clamp(Math.trunc(val), { minimum: ZERO, maximum: Math.max(ZERO, maxExclusive - ONE) });

const sampleHeadlessTexelAt = (
  tex: HeadlessSampleableTex,
  coords: Readonly<{ ix: number; iy: number; layer: number }>,
): readonly [number, number, number, number] => {
  const pxIdx =
    clampSampleIndex(coords.iy, tex.height) * tex.width + clampSampleIndex(coords.ix, tex.width);
  if (Predicate.isNotUndefined(tex.depthBuf)) {
    const depth = tex.depthBuf[pxIdx] ?? ONE;
    return [depth, depth, depth, ONE];
  }
  if (Predicate.isNotUndefined(tex.linearBuf)) {
    return readLinearSample(tex.linearBuf, pxIdx);
  }
  if (Predicate.isNotUndefined(tex.rawData)) {
    const layerOff = clampSampleIndex(coords.layer, tex.depth) * tex.width * tex.height;
    return readCpuTypedTexel(tex.rawData, layerOff + pxIdx, {
      format: tex.format,
      decodeF16: float16BitsToFloat32,
    });
  }
  return [ZERO, ZERO, ZERO, ONE];
};

export const sampleHeadless2D = (
  tex: HeadlessSampleableTex | undefined,
  uv: Readonly<{ uVal: number; vVal: number; layer: number }>,
): readonly [number, number, number, number] => {
  if (Predicate.isUndefined(tex)) {
    return [ZERO, ZERO, ZERO, ONE];
  }
  const ix = Math.floor(EffNumber.clamp(uv.uVal, { minimum: ZERO, maximum: ONE }) * tex.width);
  const iy = Math.floor(EffNumber.clamp(uv.vVal, { minimum: ZERO, maximum: ONE }) * tex.height);
  return sampleHeadlessTexelAt(tex, { ix, iy, layer: uv.layer });
};

export const sampleHeadlessCube = (
  tex: HeadlessSampleableTex | undefined,
  dir: readonly number[],
): readonly [number, number, number, number] => {
  if (Predicate.isUndefined(tex) || Predicate.isUndefined(tex.cubeFaces)) {
    return [ZERO, ZERO, ZERO, ONE];
  }
  const picked = selectCubeFaceUv(dir[ZERO] ?? ZERO, dir[ONE] ?? ZERO, dir[F16.two] ?? ONE);
  const faceData = tex.cubeFaces[picked.face];
  if (Predicate.isUndefined(faceData)) {
    return [ZERO, ZERO, ZERO, ONE];
  }
  const ix = clampSampleIndex(Math.floor(picked.uVal * tex.width), tex.width);
  const iy = clampSampleIndex(Math.floor(picked.vVal * tex.height), tex.height);
  return readCpuTypedTexel(faceData, iy * tex.width + ix, {
    format: tex.format,
    decodeF16: float16BitsToFloat32,
  });
};

export const sampleHeadlessTexLoad = (
  tex: HeadlessSampleableTex | undefined,
  coord: readonly number[],
): readonly number[] => {
  if (Predicate.isUndefined(tex)) {
    return [ZERO, ZERO, ZERO, ONE];
  }
  return sampleHeadlessTexelAt(tex, {
    ix: Math.trunc(coord[ZERO] ?? ZERO),
    iy: Math.trunc(coord[ONE] ?? ZERO),
    layer: ZERO,
  });
};
