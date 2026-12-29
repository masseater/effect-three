import { BYTE_MAX, FOUR, ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { dataTexture } from "@effect-three/shading/textures";
import { extrudeGeometry } from "@effect-three/spatial/geometry";
import {
  Array as EffArray,
  Effect,
  Number as EffNumber,
  Predicate,
  Record as EffRecord,
  String as EffString,
} from "effect";

import { IoFormatError } from "#/types.ts";
import type { BufferGeometry, TextureDescriptor, TypefaceFontDescriptor, Vec2 } from "#/types.ts";

import { sampleCubicBezier, sampleQuadBezier } from "./parse-helpers.ts";

/** @hime5 effect-three.io.media.rgbe-bias */
const RGBE_BIAS = 128;

/** @hime5 effect-three.io.media.exr-magic */
const EXR_MAGIC = 20_000_630;

/** @hime5 effect-three.io.media.default-font-size */
const DEFAULT_FONT_SIZE = 10;

/** @hime5 effect-three.io.media.curve-steps */
const CURVE_STEPS = 8;

/** @hime5 effect-three.io.media.rle-min-width */
const RLE_MIN_WIDTH = 8;

/** @hime5 effect-three.io.media.rle-max-width */
const RLE_MAX_WIDTH = 32_767;

/** @hime5 effect-three.io.media.byte-shift */
const BYTE_SHIFT = 256;

/** @hime5 effect-three.io.media.outline-key */
const OUTLINE_KEY = "o";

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
  if (bytes[idx] === LF && bytes[idx + ONE] === LF) {
    return idx + TWO;
  }
  if (
    idx + THREE < bytes.byteLength &&
    bytes[idx] === CR &&
    bytes[idx + ONE] === LF &&
    bytes[idx + TWO] === CR &&
    bytes[idx + THREE] === LF
  ) {
    return idx + FOUR;
  }
  return -ONE;
};

const findBlankLineEnd = (bytes: Uint8Array): number => {
  for (let idx = ZERO; idx + ONE < bytes.byteLength; idx += ONE) {
    const found = isBlankLineAt(bytes, idx);
    if (found >= ZERO) {
      return found;
    }
  }
  return -ONE;
};

const findResolutionLineEnd = (bytes: Uint8Array, start: number): number => {
  for (let idx = start; idx < bytes.byteLength; idx += ONE) {
    if (bytes[idx] === LF) {
      return idx + ONE;
    }
  }
  return -ONE;
};

const parseResolutionTokens = (
  resText: string,
  dataStart: number,
): Effect.Effect<HdrHeaderMeta, IoFormatError> => {
  const tokens = EffArray.filter(EffString.split(" ")(resText), (item) => item.length > ZERO);
  const height = Math.trunc(Number(tokens[ONE] ?? "0"));
  const width = Math.trunc(Number(tokens[THREE] ?? "0"));
  if (width <= ZERO || height <= ZERO) {
    return Effect.fail(IoFormatError.make({ format: "hdr", reason: "Invalid RGBE dimensions" }));
  }
  return Effect.succeed({
    width,
    height,
    flipY: (tokens[ZERO] ?? "-Y") === "+Y",
    flipX: (tokens[TWO] ?? "+X") === "-X",
    dataStart,
  });
};

const readHdrResolutionLine = (
  bytes: Uint8Array,
  blankEnd: number,
): Effect.Effect<HdrHeaderMeta, IoFormatError> => {
  const dataStart = findResolutionLineEnd(bytes, blankEnd);
  if (dataStart < ZERO) {
    return Effect.fail(
      IoFormatError.make({ format: "hdr", reason: "Missing RGBE resolution line" }),
    );
  }
  const resText = new TextDecoder().decode(bytes.subarray(blankEnd, dataStart));
  return parseResolutionTokens(EffString.trim(resText), dataStart);
};

const parseHdrHeader = (bytes: Uint8Array): Effect.Effect<HdrHeaderMeta, IoFormatError> => {
  const blankEnd = findBlankLineEnd(bytes);
  if (blankEnd < ZERO) {
    return Effect.fail(
      IoFormatError.make({ format: "hdr", reason: "Missing RGBE header terminator" }),
    );
  }
  const magicText = new TextDecoder().decode(bytes.subarray(ZERO, blankEnd));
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
  scanline.fill(buf[spec.dataPos] ?? ZERO, spec.ptr, spec.ptr + spec.count);
  return Effect.succeed({ pos: spec.dataPos + ONE, ptr: spec.ptr + spec.count });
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
  const { isRun, count } = rlePacketInfo(buf[cursor.pos] ?? ZERO);
  if (count === ZERO || cursor.ptr + count > scanline.byteLength) {
    return Effect.fail(IoFormatError.make({ format: "hdr", reason: "Corrupt RGBE RLE scanline" }));
  }
  const spec = { dataPos: cursor.pos + ONE, ptr: cursor.ptr, count };
  if (isRun) {
    return applyRleRun(buf, scanline, spec);
  }
  return applyRleLiteral(buf, scanline, spec);
};

const decodeRleScanline = (
  buf: Uint8Array,
  startPos: number,
  width: number,
): Effect.Effect<Readonly<{ scanline: Uint8Array; nextCursor: number }>, IoFormatError> =>
  Effect.gen(function* readRow() {
    const ptrEnd = width * FOUR;
    const scanline = new Uint8Array(ptrEnd);
    let cursor: RleCursor = { pos: startPos, ptr: ZERO };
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
): void => {
  for (let col = ZERO; col < meta.width; col += ONE) {
    const dst = (meta.row * meta.width + col) * FOUR;
    out[dst] = scanline[col] ?? ZERO;
    out[dst + ONE] = scanline[col + meta.width] ?? ZERO;
    out[dst + TWO] = scanline[col + meta.width * TWO] ?? ZERO;
    out[dst + THREE] = scanline[col + meta.width * THREE] ?? ZERO;
  }
};

const checkRowMarker = (
  buf: Uint8Array,
  pos: number,
  width: number,
): Effect.Effect<void, IoFormatError> => {
  if (pos + FOUR > buf.byteLength) {
    return Effect.fail(IoFormatError.make({ format: "hdr", reason: "Truncated RGBE row header" }));
  }
  const rowWidth = (buf[pos + TWO] ?? ZERO) * BYTE_SHIFT + (buf[pos + THREE] ?? ZERO);
  if (buf[pos] !== TWO || buf[pos + ONE] !== TWO || rowWidth !== width) {
    return Effect.fail(IoFormatError.make({ format: "hdr", reason: "Invalid RGBE row marker" }));
  }
  return Effect.void;
};

const isRleHeader = (buf: Uint8Array, width: number): boolean =>
  EffNumber.between(width, { minimum: RLE_MIN_WIDTH, maximum: RLE_MAX_WIDTH }) &&
  buf.byteLength >= FOUR &&
  buf[ZERO] === TWO &&
  buf[ONE] === TWO &&
  (buf[TWO] ?? ZERO) < RGBE_BIAS;

const readRgbeBytes = (
  buf: Uint8Array,
  width: number,
  height: number,
): Effect.Effect<Uint8Array, IoFormatError> => {
  const expected = width * height * FOUR;
  if (!isRleHeader(buf, width)) {
    if (buf.byteLength < expected) {
      return Effect.fail(IoFormatError.make({ format: "hdr", reason: "Truncated flat RGBE data" }));
    }
    return Effect.succeed(buf.subarray(ZERO, expected));
  }
  return Effect.gen(function* decodeAll() {
    const out = new Uint8Array(expected);
    let pos = ZERO;
    for (let row = ZERO; row < height; row += ONE) {
      yield* checkRowMarker(buf, pos, width);
      const res = yield* decodeRleScanline(buf, pos + FOUR, width);
      pos = res.nextCursor;
      scatterRleRow(out, res.scanline, { row, width });
    }
    return out;
  });
};

const decodeRgbePixel = (
  bytes: Uint8Array,
  srcOff: number,
): readonly [number, number, number, number] => {
  const exp = bytes[srcOff + THREE] ?? ZERO;
  if (exp === ZERO) {
    return [ZERO, ZERO, ZERO, ONE];
  }
  const scale = TWO ** (exp - RGBE_BIAS) / BYTE_MAX;
  return [
    (bytes[srcOff] ?? ZERO) * scale,
    (bytes[srcOff + ONE] ?? ZERO) * scale,
    (bytes[srcOff + TWO] ?? ZERO) * scale,
    ONE,
  ];
};

const flippedIndex = (idx: number, limit: number, flip: boolean): number => {
  if (flip) {
    return limit - ONE - idx;
  }
  return idx;
};

const rgbeToFloatRgba = (raw: Uint8Array, meta: HdrHeaderMeta): Float32Array => {
  const rgba = new Float32Array(meta.width * meta.height * FOUR);
  for (let row = ZERO; row < meta.height; row += ONE) {
    const dstRow = flippedIndex(row, meta.height, meta.flipY);
    for (let col = ZERO; col < meta.width; col += ONE) {
      const dstCol = flippedIndex(col, meta.width, meta.flipX);
      rgba.set(
        decodeRgbePixel(raw, (row * meta.width + col) * FOUR),
        (dstRow * meta.width + dstCol) * FOUR,
      );
    }
  }
  return rgba;
};

export const parseRgbeHdr = (bytes: Uint8Array): Effect.Effect<TextureDescriptor, IoFormatError> =>
  Effect.gen(function* loadHdr() {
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
  while (end < bytes.byteLength && bytes[end] !== ZERO) {
    end += ONE;
  }
  return { text: new TextDecoder().decode(bytes.subarray(start, end)), next: end + ONE };
};

const readDataWindow = (
  view: DataView,
  valOff: number,
): Readonly<{ width: number; height: number }> => {
  const xMin = view.getInt32(valOff, true);
  const yMin = view.getInt32(valOff + FOUR, true);
  const xMax = view.getInt32(valOff + TWO * FOUR, true);
  const yMax = view.getInt32(valOff + THREE * FOUR, true);
  return { width: Math.max(ZERO, xMax - xMin + ONE), height: Math.max(ZERO, yMax - yMin + ONE) };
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
    meta.size >= FOUR * FOUR &&
    meta.valOff + FOUR * FOUR <= meta.byteLength
  ) {
    const dims = readDataWindow(view, meta.valOff);
    return { pos: meta.valOff + meta.size, width: dims.width, height: dims.height, done: false };
  }
  return { ...state, pos: meta.valOff + meta.size };
};

const stepExrAttribute = (bytes: Uint8Array, view: DataView, state: ExrScanState): ExrScanState => {
  const name = readCString(bytes, state.pos);
  if (name.text.length === ZERO) {
    return { ...state, done: true };
  }
  const attrType = readCString(bytes, name.next);
  if (attrType.next + FOUR > bytes.byteLength) {
    return { ...state, done: true };
  }
  const size = view.getInt32(attrType.next, true);
  if (size < ZERO || attrType.next + FOUR + size > bytes.byteLength) {
    return { ...state, done: true };
  }
  return applyExrAttr(view, state, {
    attrName: name.text,
    size,
    valOff: attrType.next + FOUR,
    byteLength: bytes.byteLength,
  });
};

const readExrDimensions = (bytes: Uint8Array): Readonly<{ width: number; height: number }> => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let state: ExrScanState = { pos: TWO * FOUR, width: ZERO, height: ZERO, done: false };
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
  if (bytes.byteLength < TWO * FOUR) {
    return Effect.fail(
      IoFormatError.make({ format: "exr", reason: "Buffer shorter than EXR header" }),
    );
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(ZERO, true);
  if (magic !== EXR_MAGIC) {
    return Effect.fail(
      IoFormatError.make({ format: "exr", reason: "Invalid OpenEXR magic number" }),
    );
  }
  const dims = readExrDimensions(bytes);
  return Effect.succeed({
    magic,
    version: view.getUint32(FOUR, true),
    valid: true,
    width: dims.width,
    height: dims.height,
  });
};

const readGlyphOutline = (entry: Readonly<Record<string, string | number>>): string => {
  const raw = entry[OUTLINE_KEY];
  if (typeof raw === "string") {
    return raw;
  }
  return "";
};

export const parseTypefaceJson = (
  font: Readonly<{
    familyName: string;
    resolution: number;
    ascender: number;
    descender: number;
    glyphs: Readonly<
      Record<string, Readonly<{ ha: number } & Readonly<Record<string, string | number>>>>
    >;
  }>,
): TypefaceFontDescriptor => {
  const glyphs: Record<string, Readonly<{ ha: number; outline: string }>> = {};
  for (const [ch, entry] of EffRecord.toEntries(font.glyphs)) {
    glyphs[ch] = { ha: entry.ha, outline: readGlyphOutline(entry) };
  }
  return {
    familyName: font.familyName,
    resolution: Math.max(ONE, font.resolution),
    ascender: font.ascender,
    descender: font.descender,
    glyphs,
  };
};

/** @hime5 effect-three.io.media.glyph-state */
interface GlyphCursor {
  readonly points: readonly Vec2[];
  readonly cur: Vec2;
  readonly idx: number;
}

const ptAt = (
  tokens: readonly string[],
  idx: number,
  xf: Readonly<{ scale: number; offsetX: number }>,
): Vec2 => ({
  x: xf.offsetX + Number(tokens[idx] ?? "0") * xf.scale,
  y: Number(tokens[idx + ONE] ?? "0") * xf.scale,
});

const stepGlyphQuad = (
  tokens: readonly string[],
  state: GlyphCursor,
  xf: Readonly<{ scale: number; offsetX: number }>,
): GlyphCursor => {
  const end = ptAt(tokens, state.idx + ONE, xf);
  const cp = ptAt(tokens, state.idx + THREE, xf);
  return {
    points: [...state.points, ...sampleQuadBezier([state.cur, cp, end], CURVE_STEPS)],
    cur: end,
    idx: state.idx + THREE + TWO,
  };
};

const stepGlyphCubic = (
  tokens: readonly string[],
  state: GlyphCursor,
  xf: Readonly<{ scale: number; offsetX: number }>,
): GlyphCursor => {
  const end = ptAt(tokens, state.idx + ONE, xf);
  const c1 = ptAt(tokens, state.idx + THREE, xf);
  const c2 = ptAt(tokens, state.idx + THREE + TWO, xf);
  return {
    points: [...state.points, ...sampleCubicBezier([state.cur, c1, c2, end], CURVE_STEPS)],
    cur: end,
    idx: state.idx + THREE + FOUR,
  };
};

const stepGlyphCmd = (
  tokens: readonly string[],
  state: GlyphCursor,
  xf: Readonly<{ scale: number; offsetX: number }>,
): GlyphCursor => {
  const cmd = tokens[state.idx] ?? "";
  if (cmd === "m" || cmd === "l") {
    const end = ptAt(tokens, state.idx + ONE, xf);
    return { points: [...state.points, end], cur: end, idx: state.idx + THREE };
  }
  if (cmd === "q") {
    return stepGlyphQuad(tokens, state, xf);
  }
  if (cmd === "b") {
    return stepGlyphCubic(tokens, state, xf);
  }
  return { ...state, idx: state.idx + ONE };
};

const outlineToContour = (outline: string, scale: number, offsetX: number): readonly Vec2[] => {
  const tokens = EffString.split(" ")(EffString.trim(outline));
  let state: GlyphCursor = { points: [], cur: { x: offsetX, y: ZERO }, idx: ZERO };
  const xf = { scale, offsetX };
  while (state.idx < tokens.length) {
    state = stepGlyphCmd(tokens, state, xf);
  }
  return state.points;
};

const collectTextContours = (
  font: TypefaceFontDescriptor,
  text: string,
  scale: number,
): readonly Vec2[] => {
  let offsetX = ZERO;
  const combined: Vec2[] = [];
  for (const ch of text) {
    const glyph = font.glyphs[ch];
    if (Predicate.isNotUndefined(glyph)) {
      combined.push(...outlineToContour(glyph.outline, scale, offsetX));
      offsetX += glyph.ha * scale;
    }
  }
  return combined;
};

export const createTextGeometry = (
  font: TypefaceFontDescriptor,
  text: string,
  options: Readonly<Partial<{ size: number; depth: number }>> = {},
): BufferGeometry => {
  const size = options.size ?? DEFAULT_FONT_SIZE;
  const depth = options.depth ?? ONE;
  return extrudeGeometry(collectTextContours(font, text, size / font.resolution), depth);
};
