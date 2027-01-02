import {
  BYTE_MAX,
  NOTHING,
  NO_ITEMS,
  SQUARED,
  STEP,
  TWICE,
  VEC2_SIZE,
  VEC3_SIZE,
  VEC4_SIZE,
  WHOLE,
  WORD_BYTES,
  W_OFFSET,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { dataTexture } from "@effect-three/shading/textures";
import { Array as EffArray, Effect, Number as EffNumber, String as EffString } from "effect";

import { IoFormatError } from "#/types.ts";

import type { TextureDescriptor } from "./texture-contract.ts";

/** @hime5 effect-three.io.media.rgbe-bias */
const RGBE_BIAS = 128;

/** @hime5 effect-three.io.media.exr-magic */
const EXR_MAGIC = 20_000_630;

/** @hime5 effect-three.io.media.rle-min-width */
const RLE_MIN_WIDTH = 8;

/** @hime5 effect-three.io.media.rle-max-width */
const RLE_MAX_WIDTH = 32_767;

/** @hime5 effect-three.io.media.byte-shift */
const BYTE_SHIFT = 256;

/** @hime5 effect-three.io.media.lf-byte */
const LF = 10;

/** @hime5 effect-three.io.media.cr-byte */
const CR = 13;

/** @hime5 effect-three.io.media.hdr-meta */
interface HdrHeaderMeta {
  readonly width: number;
  readonly height: number;
  readonly flipY: boolean;
  readonly flipX: boolean;
  readonly dataStart: number;
}

const isBlankLineAt = (bytes: Uint8Array, idx: number): number => {
  if (bytes[idx] === LF && bytes[idx + Y_OFFSET] === LF) {
    return idx + Z_OFFSET;
  }
  if (
    idx + W_OFFSET < bytes.byteLength &&
    bytes[idx] === CR &&
    bytes[idx + Y_OFFSET] === LF &&
    bytes[idx + Z_OFFSET] === CR &&
    bytes[idx + W_OFFSET] === LF
  ) {
    return idx + WORD_BYTES;
  }
  return -WHOLE;
};

const findBlankLineEnd = (bytes: Uint8Array): number => {
  for (let idx = 0; idx + STEP < bytes.byteLength; idx += STEP) {
    const found = isBlankLineAt(bytes, idx);
    if (found >= NOTHING) {
      return found;
    }
  }
  return -WHOLE;
};

const findResolutionLineEnd = (bytes: Uint8Array, start: number): number => {
  for (let idx = start; idx < bytes.byteLength; idx += STEP) {
    if (bytes[idx] === LF) {
      return idx + STEP;
    }
  }
  return -WHOLE;
};

const parseResolutionTokens = (
  resText: string,
  dataStart: number,
): Effect.Effect<HdrHeaderMeta, IoFormatError> => {
  const tokens = EffArray.filter(EffString.split(" ")(resText), (item) => item.length > NO_ITEMS);
  const height = Math.trunc(Number(tokens[Y_OFFSET] ?? "0"));
  const width = Math.trunc(Number(tokens[W_OFFSET] ?? "0"));
  if (width <= NOTHING || height <= NOTHING) {
    return Effect.fail(IoFormatError.make({ format: "hdr", reason: "Invalid RGBE dimensions" }));
  }
  return Effect.succeed({
    width,
    height,
    flipY: (tokens[X_OFFSET] ?? "-Y") === "+Y",
    flipX: (tokens[Z_OFFSET] ?? "+X") === "-X",
    dataStart,
  });
};

const readHdrResolutionLine = (
  bytes: Uint8Array,
  blankEnd: number,
): Effect.Effect<HdrHeaderMeta, IoFormatError> => {
  const dataStart = findResolutionLineEnd(bytes, blankEnd);
  if (dataStart < NOTHING) {
    return Effect.fail(
      IoFormatError.make({ format: "hdr", reason: "Missing RGBE resolution line" }),
    );
  }
  const resText = new TextDecoder().decode(bytes.subarray(blankEnd, dataStart));
  return parseResolutionTokens(EffString.trim(resText), dataStart);
};

const parseHdrHeader = (bytes: Uint8Array): Effect.Effect<HdrHeaderMeta, IoFormatError> => {
  const blankEnd = findBlankLineEnd(bytes);
  if (blankEnd < NOTHING) {
    return Effect.fail(
      IoFormatError.make({ format: "hdr", reason: "Missing RGBE header terminator" }),
    );
  }
  const magicText = new TextDecoder().decode(bytes.subarray(NOTHING, blankEnd));
  if (
    !EffString.startsWith("#?RADIANCE")(magicText) &&
    !EffString.startsWith("#?RGBE")(magicText)
  ) {
    return Effect.fail(
      IoFormatError.make({ format: "hdr", reason: "Invalid RGBE header signature" }),
    );
  }
  return readHdrResolutionLine(bytes, blankEnd);
};

/** @hime5 effect-three.io.media.rle-cursor */
interface RleCursor {
  readonly pos: number;
  readonly ptr: number;
}

const applyRleRun = (
  buf: Uint8Array,
  scanline: Uint8Array,
  spec: Readonly<{ dataPos: number; ptr: number; count: number }>,
): Effect.Effect<RleCursor, IoFormatError> => {
  if (spec.dataPos >= buf.byteLength) {
    return Effect.fail(IoFormatError.make({ format: "hdr", reason: "Truncated RGBE RLE run" }));
  }
  scanline.fill(buf[spec.dataPos] ?? NOTHING, spec.ptr, spec.ptr + spec.count);
  return Effect.succeed({ pos: spec.dataPos + STEP, ptr: spec.ptr + spec.count });
};

const applyRleLiteral = (
  buf: Uint8Array,
  scanline: Uint8Array,
  spec: Readonly<{ dataPos: number; ptr: number; count: number }>,
): Effect.Effect<RleCursor, IoFormatError> => {
  if (spec.dataPos + spec.count > buf.byteLength) {
    return Effect.fail(IoFormatError.make({ format: "hdr", reason: "Truncated RGBE RLE literal" }));
  }
  scanline.set(buf.subarray(spec.dataPos, spec.dataPos + spec.count), spec.ptr);
  return Effect.succeed({ pos: spec.dataPos + spec.count, ptr: spec.ptr + spec.count });
};

const rlePacketInfo = (rawCount: number): Readonly<{ isRun: boolean; count: number }> => {
  if (rawCount > RGBE_BIAS) {
    return { isRun: true, count: rawCount - RGBE_BIAS };
  }
  return { isRun: false, count: rawCount };
};

const decodeRlePacket = (
  buf: Uint8Array,
  scanline: Uint8Array,
  cursor: RleCursor,
): Effect.Effect<RleCursor, IoFormatError> => {
  const { isRun, count } = rlePacketInfo(buf[cursor.pos] ?? NOTHING);
  if (count === NO_ITEMS || cursor.ptr + count > scanline.byteLength) {
    return Effect.fail(IoFormatError.make({ format: "hdr", reason: "Corrupt RGBE RLE scanline" }));
  }
  const spec = { dataPos: cursor.pos + STEP, ptr: cursor.ptr, count };
  if (isRun) {
    return applyRleRun(buf, scanline, spec);
  }
  return applyRleLiteral(buf, scanline, spec);
};

const decodeRleScanline = Effect.fn(function* decodeRleScanline(
  buf: Uint8Array,
  startPos: number,
  width: number,
): Effect.fn.Return<Readonly<{ scanline: Uint8Array; nextCursor: number }>, IoFormatError> {
  const ptrEnd = width * VEC4_SIZE;
  const scanline = new Uint8Array(ptrEnd);
  let cursor: RleCursor = { pos: startPos, ptr: 0 };
  while (cursor.ptr < ptrEnd && cursor.pos < buf.byteLength) {
    cursor = yield* decodeRlePacket(buf, scanline, cursor);
  }
  if (cursor.ptr !== ptrEnd) {
    return yield* IoFormatError.make({ format: "hdr", reason: "Incomplete RGBE scanline" });
  }
  return { scanline, nextCursor: cursor.pos };
});

const scatterRleRow = (
  out: Uint8Array,
  scanline: Uint8Array,
  meta: Readonly<{ row: number; width: number }>,
): Uint8Array => {
  for (let col = 0; col < meta.width; col += STEP) {
    const dst = (meta.row * meta.width + col) * VEC4_SIZE;
    out[dst] = scanline[col] ?? NOTHING;
    out[dst + Y_OFFSET] = scanline[col + meta.width] ?? NOTHING;
    out[dst + Z_OFFSET] = scanline[col + meta.width * TWICE] ?? NOTHING;
    out[dst + W_OFFSET] = scanline[col + meta.width * VEC3_SIZE] ?? NOTHING;
  }
  return out;
};

const checkRowMarker = (
  buf: Uint8Array,
  pos: number,
  width: number,
): Effect.Effect<void, IoFormatError> => {
  if (pos + WORD_BYTES > buf.byteLength) {
    return Effect.fail(IoFormatError.make({ format: "hdr", reason: "Truncated RGBE row header" }));
  }
  const rowWidth = (buf[pos + Z_OFFSET] ?? NOTHING) * BYTE_SHIFT + (buf[pos + W_OFFSET] ?? NOTHING);
  if (buf[pos] !== VEC2_SIZE || buf[pos + Y_OFFSET] !== VEC2_SIZE || rowWidth !== width) {
    return Effect.fail(IoFormatError.make({ format: "hdr", reason: "Invalid RGBE row marker" }));
  }
  return Effect.void;
};

const isRleHeader = (buf: Uint8Array, width: number): boolean =>
  EffNumber.between(width, { minimum: RLE_MIN_WIDTH, maximum: RLE_MAX_WIDTH }) &&
  buf.byteLength >= WORD_BYTES &&
  buf[X_OFFSET] === VEC2_SIZE &&
  buf[Y_OFFSET] === VEC2_SIZE &&
  (buf[Z_OFFSET] ?? NOTHING) < RGBE_BIAS;

const readRleRows = Effect.fn(function* readRleRows(
  buf: Uint8Array,
  width: number,
  height: number,
): Effect.fn.Return<Uint8Array, IoFormatError> {
  const out = new Uint8Array(width * height * VEC4_SIZE);
  let pos = 0;
  for (let row = 0; row < height; row += STEP) {
    yield* checkRowMarker(buf, pos, width);
    const res = yield* decodeRleScanline(buf, pos + WORD_BYTES, width);
    pos = res.nextCursor;
    scatterRleRow(out, res.scanline, { row, width });
  }
  return out;
});

const readRgbeBytes = Effect.fn(function* readRgbeBytes(
  buf: Uint8Array,
  width: number,
  height: number,
): Effect.fn.Return<Uint8Array, IoFormatError> {
  if (isRleHeader(buf, width)) {
    return yield* readRleRows(buf, width, height);
  }
  const expected = width * height * VEC4_SIZE;
  if (buf.byteLength < expected) {
    return yield* IoFormatError.make({ format: "hdr", reason: "Truncated flat RGBE data" });
  }
  return buf.subarray(NOTHING, expected);
});

const decodeRgbePixel = (
  bytes: Uint8Array,
  srcOff: number,
): readonly [number, number, number, number] => {
  const exp = bytes[srcOff + W_OFFSET] ?? NOTHING;
  if (exp === NOTHING) {
    return [NOTHING, NOTHING, NOTHING, WHOLE];
  }
  const scale = SQUARED ** (exp - RGBE_BIAS) / BYTE_MAX;
  return [
    (bytes[srcOff] ?? NOTHING) * scale,
    (bytes[srcOff + Y_OFFSET] ?? NOTHING) * scale,
    (bytes[srcOff + Z_OFFSET] ?? NOTHING) * scale,
    WHOLE,
  ];
};

const flippedIndex = (idx: number, limit: number, flip: boolean): number => {
  if (flip) {
    return limit - STEP - idx;
  }
  return idx;
};

const rgbeToFloatRgba = (raw: Uint8Array, meta: HdrHeaderMeta): Float32Array => {
  const rgba = new Float32Array(meta.width * meta.height * VEC4_SIZE);
  for (let row = 0; row < meta.height; row += STEP) {
    const dstRow = flippedIndex(row, meta.height, meta.flipY);
    for (let col = 0; col < meta.width; col += STEP) {
      const dstCol = flippedIndex(col, meta.width, meta.flipX);
      rgba.set(
        decodeRgbePixel(raw, (row * meta.width + col) * VEC4_SIZE),
        (dstRow * meta.width + dstCol) * VEC4_SIZE,
      );
    }
  }
  return rgba;
};

export const parseRgbeHdr: (bytes: Uint8Array) => Effect.Effect<TextureDescriptor, IoFormatError> =
  Effect.fn(function* parseRgbeHdr(
    bytes: Uint8Array,
  ): Effect.fn.Return<TextureDescriptor, IoFormatError> {
    const meta = yield* parseHdrHeader(bytes);
    const raw = yield* readRgbeBytes(bytes.subarray(meta.dataStart), meta.width, meta.height);
    return dataTexture({
      width: meta.width,
      height: meta.height,
      format: "rgba32float",
      data: rgbeToFloatRgba(raw, meta),
    });
  });

const readCString = (
  bytes: Uint8Array,
  start: number,
): Readonly<{ text: string; next: number }> => {
  let end = start;
  while (end < bytes.byteLength && bytes[end] !== NOTHING) {
    end += STEP;
  }
  return { text: new TextDecoder().decode(bytes.subarray(start, end)), next: end + STEP };
};

const readDataWindow = (
  view: DataView,
  valOff: number,
): Readonly<{ width: number; height: number }> => {
  const xMin = view.getInt32(valOff, true);
  const yMin = view.getInt32(valOff + WORD_BYTES, true);
  const xMax = view.getInt32(valOff + TWICE * WORD_BYTES, true);
  const yMax = view.getInt32(valOff + VEC3_SIZE * WORD_BYTES, true);
  return {
    width: Math.max(NOTHING, xMax - xMin + STEP),
    height: Math.max(NOTHING, yMax - yMin + STEP),
  };
};

/** @hime5 effect-three.io.media.exr-scan */
interface ExrScanState {
  readonly pos: number;
  readonly width: number;
  readonly height: number;
  readonly done: boolean;
}

const applyExrAttr = (
  view: DataView,
  state: ExrScanState,
  meta: Readonly<{ attrName: string; size: number; valOff: number; byteLength: number }>,
): ExrScanState => {
  if (
    meta.attrName === "dataWindow" &&
    meta.size >= WORD_BYTES * WORD_BYTES &&
    meta.valOff + WORD_BYTES * WORD_BYTES <= meta.byteLength
  ) {
    const dims = readDataWindow(view, meta.valOff);
    return { pos: meta.valOff + meta.size, width: dims.width, height: dims.height, done: false };
  }
  return { ...state, pos: meta.valOff + meta.size };
};

const stepExrAttribute = (bytes: Uint8Array, view: DataView, state: ExrScanState): ExrScanState => {
  const name = readCString(bytes, state.pos);
  if (name.text.length === NO_ITEMS) {
    return { ...state, done: true };
  }
  const attrType = readCString(bytes, name.next);
  if (attrType.next + WORD_BYTES > bytes.byteLength) {
    return { ...state, done: true };
  }
  const size = view.getInt32(attrType.next, true);
  if (size < NO_ITEMS || attrType.next + WORD_BYTES + size > bytes.byteLength) {
    return { ...state, done: true };
  }
  return applyExrAttr(view, state, {
    attrName: name.text,
    size,
    valOff: attrType.next + WORD_BYTES,
    byteLength: bytes.byteLength,
  });
};

const readExrDimensions = (bytes: Uint8Array): Readonly<{ width: number; height: number }> => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let state: ExrScanState = { pos: TWICE * WORD_BYTES, width: 0, height: 0, done: false };
  while (!state.done && state.pos < bytes.byteLength) {
    state = stepExrAttribute(bytes, view, state);
  }
  return { width: state.width, height: state.height };
};

export const parseUncompressedExr = (
  bytes: Uint8Array,
): Effect.Effect<
  Readonly<{ magic: number; version: number; valid: boolean; width: number; height: number }>,
  IoFormatError
> => {
  if (bytes.byteLength < TWICE * WORD_BYTES) {
    return Effect.fail(
      IoFormatError.make({ format: "exr", reason: "Buffer shorter than EXR header" }),
    );
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(NOTHING, true);
  if (magic !== EXR_MAGIC) {
    return Effect.fail(
      IoFormatError.make({ format: "exr", reason: "Invalid OpenEXR magic number" }),
    );
  }
  const dims = readExrDimensions(bytes);
  return Effect.succeed({
    magic,
    version: view.getUint32(WORD_BYTES, true),
    valid: true,
    width: dims.width,
    height: dims.height,
  });
};
