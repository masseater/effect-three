import {
  BYTE_MAX,
  NOTHING,
  STEP,
  WHOLE,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import {
  decodeTexel,
  encodeTexels,
  storedTexels,
  texelFormat,
} from "@effect-three/shading/textures";
import { Array as EffArray, Effect, Number as EffNumber, Predicate } from "effect";

import { selectCubeFaceUv } from "#/renderer/targets/index.ts";
import type {
  TextureDataArray,
  TextureFormat,
  TextureInput,
  TextureRegionUpload,
} from "#/types.ts";

import type { RendererRuntimeState } from "./renderer-runtime-state.ts";
import { resolveTextureLabel } from "./texture-labels.ts";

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
  return [NOTHING];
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
  return [NOTHING];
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
    return [WHOLE];
  }
  return [NOTHING];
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
  return [NOTHING];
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
const F16 = { two: 2, four: 4 } as const;

type TexelRgba = ReturnType<typeof decodeTexel>;

const rgbaTexel = (rgba: ArrayLike<number>, index: number, top: number): TexelRgba => {
  const base = index * F16.four;
  return [
    (rgba[base] ?? NOTHING) / top,
    (rgba[base + Y_OFFSET] ?? NOTHING) / top,
    (rgba[base + F16.two] ?? NOTHING) / top,
    (rgba[base + F16.two + Y_OFFSET] ?? NOTHING) / top,
  ];
};

const packTexels = (
  rgba: ArrayLike<number>,
  pixelCount: number,
  { format, top }: Readonly<{ format: TextureFormat; top: number }>,
): Uint8Array => {
  const packed = encodeTexels(format, pixelCount, (index) => rgbaTexel(rgba, index, top));
  return new Uint8Array(packed.buffer);
};

export const packRgbaFloatToFormatBytes = (
  rgba: Float32Array,
  pixelCount: number,
  format: TextureFormat,
): Uint8Array => packTexels(rgba, pixelCount, { format, top: 1 });

export const packRgbaBytesToFormatBytes = (
  rgba: Uint8Array,
  pixelCount: number,
  format: TextureFormat,
): Uint8Array => packTexels(rgba, pixelCount, { format, top: BYTE_MAX });

export const rawTextureViewFromBytes = (
  bytes: Uint8Array,
  format: TextureFormat,
): TextureDataArray => storedTexels(texelFormat(format).stored, bytes);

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
): Uint8Array => {
  const rowBytes = spec.copy[X_OFFSET] * spec.bpp;
  for (let layer = 0; layer < spec.copy[F16.two]; layer += STEP) {
    for (let row = 0; row < spec.copy[Y_OFFSET]; row += STEP) {
      const sOff = (layer * spec.srcSliceRows + row) * spec.srcRowStride;
      const dOff =
        (((spec.origin[F16.two] + layer) * spec.mipH + spec.origin[Y_OFFSET] + row) * spec.mipW +
          spec.origin[X_OFFSET]) *
        spec.bpp;
      const sliceLen = Math.min(
        rowBytes,
        Math.max(NOTHING, srcBytes.byteLength - sOff),
        Math.max(NOTHING, dst.byteLength - dOff),
      );
      if (sliceLen > NOTHING) {
        dst.set(srcBytes.subarray(sOff, sOff + sliceLen), dOff);
      }
    }
  }
  return dst;
};

export const copyCpuTextureRegion = (
  dst: Uint8Array,
  region: TextureRegionUpload,
  spec: Readonly<{ mipW: number; mipH: number; mipD: number; bpp: number }>,
): void => {
  const origin = region.origin ?? ([NOTHING, NOTHING, NOTHING] as const);
  const offBytes = Math.max(NOTHING, Math.trunc(region.offset ?? NOTHING));
  const srcBytes = new Uint8Array(
    region.data.buffer,
    region.data.byteOffset + Math.min(offBytes, region.data.byteLength),
    Math.max(NOTHING, region.data.byteLength - offBytes),
  );
  const copyW = Math.min(
    Math.max(WHOLE, Math.trunc(region.size[X_OFFSET])),
    Math.max(NOTHING, spec.mipW - origin[X_OFFSET]),
  );
  const copyH = Math.min(
    Math.max(WHOLE, Math.trunc(region.size[Y_OFFSET])),
    Math.max(NOTHING, spec.mipH - origin[Y_OFFSET]),
  );
  const copyL = Math.min(
    Math.max(WHOLE, Math.trunc(region.size[F16.two])),
    Math.max(NOTHING, spec.mipD - origin[F16.two]),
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
    buf[base] ?? NOTHING,
    buf[base + Y_OFFSET] ?? NOTHING,
    buf[base + F16.two] ?? NOTHING,
    buf[base + F16.two + Y_OFFSET] ?? WHOLE,
  ];
};

const clampSampleIndex = (val: number, maxExclusive: number): number =>
  EffNumber.clamp(Math.trunc(val), { minimum: 0, maximum: Math.max(NOTHING, maxExclusive - STEP) });

const sampleHeadlessTexelAt = (
  tex: HeadlessSampleableTex,
  coords: Readonly<{ ix: number; iy: number; layer: number }>,
): readonly [number, number, number, number] => {
  const pxIdx =
    clampSampleIndex(coords.iy, tex.height) * tex.width + clampSampleIndex(coords.ix, tex.width);
  if (Predicate.isNotUndefined(tex.depthBuf)) {
    const depth = tex.depthBuf[pxIdx] ?? WHOLE;
    return [depth, depth, depth, WHOLE];
  }
  const layerOff = clampSampleIndex(coords.layer, tex.depth) * tex.width * tex.height;
  if (Predicate.isNotUndefined(tex.linearBuf)) {
    return readLinearSample(tex.linearBuf, layerOff + pxIdx);
  }
  if (Predicate.isNotUndefined(tex.rawData)) {
    return decodeTexel(tex.format, tex.rawData, layerOff + pxIdx);
  }
  return [NOTHING, NOTHING, NOTHING, WHOLE];
};

export const sampleHeadless2D = (
  tex: HeadlessSampleableTex | undefined,
  uv: Readonly<{ uVal: number; vVal: number; layer: number }>,
): readonly [number, number, number, number] => {
  if (Predicate.isUndefined(tex)) {
    return [NOTHING, NOTHING, NOTHING, WHOLE];
  }
  const ix = Math.floor(EffNumber.clamp(uv.uVal, { minimum: 0, maximum: 1 }) * tex.width);
  const iy = Math.floor(EffNumber.clamp(uv.vVal, { minimum: 0, maximum: 1 }) * tex.height);
  return sampleHeadlessTexelAt(tex, { ix, iy, layer: uv.layer });
};

const depthOf = (tex: HeadlessSampleableTex | undefined): number => {
  if (Predicate.isUndefined(tex)) {
    return WHOLE;
  }
  return tex.depth;
};

export const sampleHeadlessVolume = (
  tex: HeadlessSampleableTex | undefined,
  place: readonly number[],
  { isTexel = false }: Readonly<{ isTexel?: boolean }>,
): readonly [number, number, number, number] => {
  const uVal = place[X_OFFSET] ?? NOTHING;
  const vVal = place[Y_OFFSET] ?? NOTHING;
  const along = place[Z_OFFSET] ?? NOTHING;
  if (isTexel && Predicate.isNotUndefined(tex)) {
    const texel = { ix: Math.trunc(uVal), iy: Math.trunc(vVal), layer: Math.trunc(along) };
    return sampleHeadlessTexelAt(tex, texel);
  }
  const depth = depthOf(tex);
  const layer = clampSampleIndex(Math.floor(along * depth), depth);
  return sampleHeadless2D(tex, { uVal, vVal, layer });
};

export const sampleHeadlessCube = (
  tex: HeadlessSampleableTex | undefined,
  dir: readonly number[],
): readonly [number, number, number, number] => {
  if (Predicate.isUndefined(tex) || Predicate.isUndefined(tex.cubeFaces)) {
    return [NOTHING, NOTHING, NOTHING, WHOLE];
  }
  const picked = selectCubeFaceUv(
    dir[X_OFFSET] ?? NOTHING,
    dir[Y_OFFSET] ?? NOTHING,
    dir[F16.two] ?? WHOLE,
  );
  const faceData = tex.cubeFaces[picked.face];
  if (Predicate.isUndefined(faceData)) {
    return [NOTHING, NOTHING, NOTHING, WHOLE];
  }
  const ix = clampSampleIndex(Math.floor(picked.uVal * tex.width), tex.width);
  const iy = clampSampleIndex(Math.floor(picked.vVal * tex.height), tex.height);
  return decodeTexel(tex.format, faceData, iy * tex.width + ix);
};

export const sampleHeadlessTexLoad = (
  tex: HeadlessSampleableTex | undefined,
  coord: readonly number[],
): readonly number[] => {
  if (Predicate.isUndefined(tex)) {
    return [NOTHING, NOTHING, NOTHING, WHOLE];
  }
  return sampleHeadlessTexelAt(tex, {
    ix: Math.trunc(coord[X_OFFSET] ?? NOTHING),
    iy: Math.trunc(coord[Y_OFFSET] ?? NOTHING),
    layer: 0,
  });
};
