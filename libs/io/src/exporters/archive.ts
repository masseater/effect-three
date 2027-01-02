import {
  BYTE_MAX,
  NOTHING,
  NO_ITEMS,
  SQUARED,
  STEP,
  TRIANGLE_CORNERS,
  TWICE,
  VEC2_SIZE,
  VEC3_SIZE,
  VEC4_SIZE,
  WHOLE,
  WORD_BYTES,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Array as EffArray, Effect, Option, Predicate, Schema } from "effect";
import type * as Fflate from "fflate";

import { GltfDocSchema, IoFormatError } from "#/types.ts";
import type { BufferGeometry, GltfDocument, NamedMeshSpec } from "#/types.ts";

/** @hime5 effect-three.io.archive.glb-magic */
const GLB_MAGIC = 1_179_937_895;

/** @hime5 effect-three.io.archive.glb-version */
const GLB_VERSION = 2;

/** @hime5 effect-three.io.archive.glb-json-type */
const GLB_CHUNK_JSON = 1_313_821_514;

/** @hime5 effect-three.io.archive.glb-bin-type */
const GLB_CHUNK_BIN = 5_130_562;

/** @hime5 effect-three.io.archive.glb-header-bytes */
const GLB_HEADER_BYTES = 12;

/** @hime5 effect-three.io.archive.chunk-header-bytes */
const CHUNK_HEADER_BYTES = 8;

/** @hime5 effect-three.io.archive.space-byte */
const SPACE_BYTE = 0x20;

/** @hime5 effect-three.io.archive.rgbe-bias */
const RGBE_BIAS = 128;

/** @hime5 effect-three.io.archive.rgbe-eps */
const RGBE_EPS = 1e-32;

/** @hime5 effect-three.io.archive.gltf-float */
const GLTF_FLOAT = 5126;

/** @hime5 effect-three.io.archive.gltf-uint */
const GLTF_UINT = 5125;

/** @hime5 effect-three.io.archive.gltf-array-buf */
const GLTF_ARRAY_BUFFER = 34_962;

/** @hime5 effect-three.io.archive.gltf-elem-buf */
const GLTF_ELEMENT_BUFFER = 34_963;

/** @hime5 effect-three.io.archive.gltf-tri-mode */
const GLTF_TRIANGLES = 4;

/** @hime5 effect-three.io.archive.usdz-align */
const USDZ_ALIGN_BYTES = 64;

/** @hime5 effect-three.io.archive.zip-local-header */
const ZIP_LOCAL_HEADER_BYTES = 30;

/** @hime5 effect-three.io.archive.zip-extra-id */
const ZIP_EXTRA_FIELD_ID = 12_345;

/** @hime5 effect-three.io.archive.usdz-filename */
const USDZ_FILENAME = "scene.usda";

/** @hime5 effect-three.io.archive.base64-chars */
const BASE64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** @hime5 effect-three.io.archive.b64-shift-a */
const B64_SIXTEEN = 65_536;

/** @hime5 effect-three.io.archive.b64-shift-b */
const B64_EIGHT = 256;

/** @hime5 effect-three.io.archive.b64-six-bit */
const B64_STEP = 64;

/** @hime5 effect-three.io.archive.b64-twelve-bit */
const B64_MID = 4096;

/** @hime5 effect-three.io.archive.b64-eighteen-bit */
const B64_TOP = 262_144;

const encodeGltfDoc = Schema.encodeEffect(GltfDocSchema);

const floatArrayToNumbers = (arr: Float32Array): readonly number[] => {
  const out: number[] = [];
  for (let idx = 0; idx < arr.length; idx += STEP) {
    out.push(arr[idx] ?? NOTHING);
  }
  return out;
};

const readFloatAttr = (geometry: BufferGeometry, key: string): readonly number[] => {
  const attr = geometry.attributes[key];
  if (Predicate.isNotUndefined(attr) && attr.array instanceof Float32Array) {
    return floatArrayToNumbers(attr.array);
  }
  return [];
};

const sequentialIndices = (positionsLen: number): readonly number[] => {
  const vertCount = Math.floor(positionsLen / VEC3_SIZE);
  const out: number[] = [];
  for (let idx = 0; idx < vertCount; idx += STEP) {
    out.push(idx);
  }
  return out;
};

const readMeshSpec = (spec: NamedMeshSpec): GltfDocument["meshes"][number] => {
  const positions = readFloatAttr(spec.geometry, "position");
  const normals = readFloatAttr(spec.geometry, "normal");
  if (Option.isSome(spec.geometry.index)) {
    const indices: number[] = [];
    for (let idx = 0; idx < spec.geometry.index.value.count; idx += STEP) {
      indices.push(spec.geometry.index.value.array[idx] ?? NOTHING);
    }
    return { name: spec.name, positions, normals, indices };
  }
  return { name: spec.name, positions, normals, indices: sequentialIndices(positions.length) };
};

const padToFour = (bytes: Uint8Array, fill: number): Uint8Array => {
  const rem = bytes.length % WORD_BYTES;
  if (rem === NOTHING) {
    return bytes;
  }
  const padded = new Uint8Array(bytes.length + (WORD_BYTES - rem));
  padded.fill(fill);
  padded.set(bytes, NOTHING);
  return padded;
};

/** @hime5 effect-three.io.archive.vec3-bounds */
interface Vec3Bounds {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

const expandBounds = (acc: Vec3Bounds, pt: readonly [number, number, number]): Vec3Bounds => ({
  min: [
    Math.min(acc.min[X_OFFSET], pt[X_OFFSET]),
    Math.min(acc.min[Y_OFFSET], pt[Y_OFFSET]),
    Math.min(acc.min[Z_OFFSET], pt[Z_OFFSET]),
  ],
  max: [
    Math.max(acc.max[X_OFFSET], pt[X_OFFSET]),
    Math.max(acc.max[Y_OFFSET], pt[Y_OFFSET]),
    Math.max(acc.max[Z_OFFSET], pt[Z_OFFSET]),
  ],
});

const computeVec3Bounds = (positions: readonly number[]): Vec3Bounds => {
  const first: readonly [number, number, number] = [
    positions[X_OFFSET] ?? NOTHING,
    positions[Y_OFFSET] ?? NOTHING,
    positions[Z_OFFSET] ?? NOTHING,
  ];
  let acc: Vec3Bounds = { min: first, max: first };
  for (let idx = 3; idx + Z_OFFSET < positions.length; idx += VEC3_SIZE) {
    acc = expandBounds(acc, [
      positions[idx] ?? NOTHING,
      positions[idx + Y_OFFSET] ?? NOTHING,
      positions[idx + Z_OFFSET] ?? NOTHING,
    ]);
  }
  return acc;
};

/** @hime5 effect-three.io.archive.gltf-pack-state */
interface GltfPackState {
  readonly chunks: readonly Uint8Array[];
  readonly byteOffset: number;
  readonly bufferViews: readonly Readonly<{
    buffer: number;
    byteOffset: number;
    byteLength: number;
    target?: number;
  }>[];
  readonly accessors: readonly Readonly<{
    bufferView: number;
    componentType: number;
    count: number;
    type: string;
    min?: readonly number[];
    max?: readonly number[];
  }>[];
  readonly gltfMeshes: readonly Readonly<{
    name?: string;
    primitives: readonly Readonly<{
      attributes: Readonly<{ POSITION: number; NORMAL?: number }>;
      indices?: number;
      mode?: number;
    }>[];
  }>[];
  readonly nodes: readonly Readonly<{ name?: string; mesh?: number }>[];
}

const emptyPackState = (): GltfPackState => ({
  chunks: [],
  byteOffset: 0,
  bufferViews: [],
  accessors: [],
  gltfMeshes: [],
  nodes: [],
});

const appendRawChunk = (
  state: GltfPackState,
  raw: Uint8Array,
  target: number,
): Readonly<{ state: GltfPackState; viewIdx: number }> => {
  const viewIdx = state.bufferViews.length;
  const view = { buffer: 0, byteOffset: state.byteOffset, byteLength: raw.byteLength, target };
  return {
    viewIdx,
    state: {
      ...state,
      chunks: [...state.chunks, raw],
      byteOffset: state.byteOffset + raw.byteLength,
      bufferViews: [...state.bufferViews, view],
    },
  };
};

const bytesOfTyped = (typed: Float32Array | Uint32Array): Uint8Array =>
  new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);

const appendVec3Accessor = (
  state: GltfPackState,
  values: readonly number[],
  withBounds: boolean,
): Readonly<{ state: GltfPackState; accIdx: number }> => {
  const pushed = appendRawChunk(state, bytesOfTyped(new Float32Array(values)), GLTF_ARRAY_BUFFER);
  const accIdx = pushed.state.accessors.length;
  const base = {
    bufferView: pushed.viewIdx,
    componentType: GLTF_FLOAT,
    count: Math.floor(values.length / VEC3_SIZE),
    type: "VEC3",
  };
  let accessor: GltfPackState["accessors"][number] = base;
  if (withBounds && values.length >= TRIANGLE_CORNERS) {
    accessor = { ...base, ...computeVec3Bounds(values) };
  }
  return { accIdx, state: { ...pushed.state, accessors: [...pushed.state.accessors, accessor] } };
};

const appendOptionalNormals = (
  state: GltfPackState,
  normals: readonly number[],
): Readonly<{ state: GltfPackState; normalIdx: Option.Option<number> }> => {
  if (normals.length < TRIANGLE_CORNERS) {
    return { state, normalIdx: Option.none() };
  }
  const res = appendVec3Accessor(state, normals, false);
  return { state: res.state, normalIdx: Option.some(res.accIdx) };
};

const appendOptionalIndices = (
  state: GltfPackState,
  indices: readonly number[],
): Readonly<{ state: GltfPackState; indicesIdx: Option.Option<number> }> => {
  if (indices.length === NO_ITEMS) {
    return { state, indicesIdx: Option.none() };
  }
  const pushed = appendRawChunk(state, bytesOfTyped(new Uint32Array(indices)), GLTF_ELEMENT_BUFFER);
  const accIdx = pushed.state.accessors.length;
  const accessor = {
    bufferView: pushed.viewIdx,
    componentType: GLTF_UINT,
    count: indices.length,
    type: "SCALAR",
  };
  return {
    indicesIdx: Option.some(accIdx),
    state: { ...pushed.state, accessors: [...pushed.state.accessors, accessor] },
  };
};

const packSingleMesh = (state: GltfPackState, spec: NamedMeshSpec): GltfPackState => {
  const data = readMeshSpec(spec);
  const posRes = appendVec3Accessor(state, data.positions, true);
  const normRes = appendOptionalNormals(posRes.state, data.normals);
  const idxRes = appendOptionalIndices(normRes.state, data.indices);
  const meshIdx = idxRes.state.gltfMeshes.length;
  const attrs = Option.match(normRes.normalIdx, {
    onNone: () => ({ POSITION: posRes.accIdx }),
    onSome: (normal) => ({ POSITION: posRes.accIdx, NORMAL: normal }),
  });
  const primitive = Option.match(idxRes.indicesIdx, {
    onNone: () => ({ attributes: attrs, mode: GLTF_TRIANGLES }),
    onSome: (indices) => ({ attributes: attrs, indices, mode: GLTF_TRIANGLES }),
  });
  return {
    ...idxRes.state,
    gltfMeshes: [...idxRes.state.gltfMeshes, { name: data.name, primitives: [primitive] }],
    nodes: [...idxRes.state.nodes, { name: data.name, mesh: meshIdx }],
  };
};

const concatBytes = (chunks: readonly Uint8Array[], totalLen: number): Uint8Array => {
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const chunk of chunks) {
    out.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  return out;
};

const packGltfScene = (
  meshes: readonly NamedMeshSpec[],
): Readonly<{ state: GltfPackState; binBytes: Uint8Array; sceneNodes: readonly number[] }> => {
  let state = emptyPackState();
  const sceneNodes: number[] = [];
  for (let idx = 0; idx < meshes.length; idx += STEP) {
    const spec = meshes[idx];
    if (Predicate.isNotUndefined(spec)) {
      state = packSingleMesh(state, spec);
      sceneNodes.push(idx);
    }
  }
  return {
    state,
    binBytes: padToFour(concatBytes(state.chunks, state.byteOffset), NOTHING),
    sceneNodes,
  };
};

const base64Char = (val: number, active: boolean): string => {
  if (active) {
    return BASE64_CHARS[val % B64_STEP] ?? "A";
  }
  return "=";
};

const encodeBase64Triplet = (bytes: Uint8Array, idx: number): string => {
  const valid = Math.min(VEC3_SIZE, bytes.length - idx);
  const triple =
    (bytes[idx] ?? NOTHING) * B64_SIXTEEN +
    (bytes[idx + Y_OFFSET] ?? NOTHING) * B64_EIGHT +
    (bytes[idx + Z_OFFSET] ?? NOTHING);
  const c0 = BASE64_CHARS[Math.floor(triple / B64_TOP) % B64_STEP] ?? "A";
  const c1 = BASE64_CHARS[Math.floor(triple / B64_MID) % B64_STEP] ?? "A";
  const c2 = base64Char(Math.floor(triple / B64_STEP), valid >= VEC2_SIZE);
  const c3 = base64Char(triple, valid >= VEC3_SIZE);
  return `${c0}${c1}${c2}${c3}`;
};

const toBase64 = (bytes: Uint8Array): string => {
  let out = "";
  for (let idx = 0; idx < bytes.length; idx += VEC3_SIZE) {
    out += encodeBase64Triplet(bytes, idx);
  }
  return out;
};

const buildGltfPayload = (
  packed: Readonly<{ state: GltfPackState; binBytes: Uint8Array; sceneNodes: readonly number[] }>,
  uri: Option.Option<string>,
): typeof GltfDocSchema.Type => ({
  asset: { version: "2.0", generator: "@r_masseater/effect-three" },
  scene: 0,
  scenes: [{ nodes: [...packed.sceneNodes] }],
  nodes: [...packed.state.nodes],
  meshes: [...packed.state.gltfMeshes],
  accessors: [...packed.state.accessors],
  bufferViews: [...packed.state.bufferViews],
  buffers: [
    Option.match(uri, {
      onNone: () => ({ byteLength: packed.binBytes.byteLength }),
      onSome: (val) => ({ byteLength: packed.binBytes.byteLength, uri: val }),
    }),
  ],
});

export const exportGltfJson = (
  meshes: readonly NamedMeshSpec[],
): Effect.Effect<string, IoFormatError> => {
  const packed = packGltfScene(meshes);
  const dataUri = `data:application/octet-stream;base64,${toBase64(packed.binBytes)}`;
  return encodeGltfDoc(buildGltfPayload(packed, Option.some(dataUri))).pipe(
    Effect.mapError((cause) => IoFormatError.make({ format: "gltf", reason: String(cause) })),
  );
};

const writeGlbHeader = (view: DataView, totalLength: number, jsonLength: number): DataView => {
  view.setUint32(NOTHING, GLB_MAGIC, true);
  view.setUint32(WORD_BYTES, GLB_VERSION, true);
  view.setUint32(TWICE * WORD_BYTES, totalLength, true);
  view.setUint32(GLB_HEADER_BYTES, jsonLength, true);
  view.setUint32(GLB_HEADER_BYTES + WORD_BYTES, GLB_CHUNK_JSON, true);
  return view;
};

const assembleGlbBytes = (jsonChunk: Uint8Array, binChunk: Uint8Array): Uint8Array => {
  const binHeaderOff = GLB_HEADER_BYTES + CHUNK_HEADER_BYTES + jsonChunk.length;
  const binDataOff = binHeaderOff + CHUNK_HEADER_BYTES;
  const out = new Uint8Array(binDataOff + binChunk.length);
  const view = new DataView(out.buffer);
  writeGlbHeader(view, out.length, jsonChunk.length);
  out.set(jsonChunk, GLB_HEADER_BYTES + CHUNK_HEADER_BYTES);
  view.setUint32(binHeaderOff, binChunk.length, true);
  view.setUint32(binHeaderOff + WORD_BYTES, GLB_CHUNK_BIN, true);
  out.set(binChunk, binDataOff);
  return out;
};

export const exportGlbBinary = (
  meshes: readonly NamedMeshSpec[],
): Effect.Effect<Uint8Array, IoFormatError> => {
  const packed = packGltfScene(meshes);
  return encodeGltfDoc(buildGltfPayload(packed, Option.none())).pipe(
    Effect.mapBoth({
      onFailure: (cause) => IoFormatError.make({ format: "glb", reason: String(cause) }),
      onSuccess: (jsonStr) =>
        assembleGlbBytes(padToFour(new TextEncoder().encode(jsonStr), SPACE_BYTE), packed.binBytes),
    }),
  );
};

const formatUsdaPoints = (positions: readonly number[]): readonly string[] => {
  const pts: string[] = [];
  for (let idx = 0; idx + Z_OFFSET < positions.length; idx += VEC3_SIZE) {
    pts.push(
      `(${String(positions[idx] ?? NOTHING)}, ${String(positions[idx + Y_OFFSET] ?? NOTHING)}, ${String(positions[idx + Z_OFFSET] ?? NOTHING)})`,
    );
  }
  return pts;
};

const formatUsdaIndices = (indices: readonly number[]): readonly string[] => {
  const out: string[] = [];
  for (const idx of indices) {
    out.push(String(idx));
  }
  return out;
};

const formatUsdaMesh = (spec: NamedMeshSpec): string => {
  const data = readMeshSpec(spec);
  const counts: string[] = [];
  const faces = Math.floor(data.indices.length / VEC3_SIZE);
  for (let face = 0; face < faces; face += STEP) {
    counts.push("3");
  }
  return EffArray.join(
    [
      `def Mesh "${spec.name}" {`,
      `  int[] faceVertexCounts = [${EffArray.join(counts, ", ")}]`,
      `  int[] faceVertexIndices = [${EffArray.join(formatUsdaIndices(data.indices), ", ")}]`,
      `  point3f[] points = [${EffArray.join(formatUsdaPoints(data.positions), ", ")}]`,
      "}",
    ],
    "\n",
  );
};

const buildUsdaBytes = (meshes: readonly NamedMeshSpec[]): Uint8Array => {
  const blocks: string[] = ['#usda 1.0\n(\n  defaultPrim = "Scene"\n)\ndef Xform "Scene" {'];
  for (const spec of meshes) {
    blocks.push(formatUsdaMesh(spec));
  }
  blocks.push("}");
  return new TextEncoder().encode(EffArray.join(blocks, "\n"));
};

const usdzZipEntryOptions = (filename: string): Fflate.AsyncZipOptions => {
  const fixedLen = ZIP_LOCAL_HEADER_BYTES + filename.length;
  if (fixedLen % USDZ_ALIGN_BYTES === NOTHING) {
    return { level: 0 };
  }
  const extraMod = (fixedLen + WORD_BYTES) % USDZ_ALIGN_BYTES;
  const padLen = (USDZ_ALIGN_BYTES - extraMod) % USDZ_ALIGN_BYTES;
  return { level: 0, extra: { [ZIP_EXTRA_FIELD_ID]: new Uint8Array(padLen) } };
};

const zipWithFflate = (
  fflateMod: typeof Fflate,
  bytes: Uint8Array,
): Effect.Effect<Uint8Array, IoFormatError> =>
  Effect.callback<Uint8Array, IoFormatError>((resume) => {
    fflateMod.zip(
      { [USDZ_FILENAME]: [bytes, usdzZipEntryOptions(USDZ_FILENAME)] },
      (failure, archive) => {
        if (Predicate.isNotNull(failure)) {
          const reason = String(failure);
          resume(Effect.fail(IoFormatError.make({ format: "usdz", reason })));
        } else {
          resume(Effect.succeed(archive));
        }
      },
    );
  });

export const exportUsdzArchive = Effect.fn(function* exportUsdzArchive(
  meshes: readonly NamedMeshSpec[],
): Effect.fn.Return<Uint8Array, IoFormatError> {
  const fflateMod = yield* Effect.tryPromise({
    try: () => import("fflate"),
    catch: (cause) => IoFormatError.make({ format: "usdz", reason: String(cause) }),
  });
  return yield* zipWithFflate(fflateMod, buildUsdaBytes(meshes));
});

const quantizeRgbe = (
  rgb: readonly [number, number, number],
  peak: number,
): readonly [number, number, number, number] => {
  const biasedExp = Math.floor(Math.log2(peak)) + WHOLE + RGBE_BIAS;
  if (biasedExp <= NOTHING) {
    return [NOTHING, NOTHING, NOTHING, NOTHING];
  }
  if (biasedExp > BYTE_MAX) {
    return [BYTE_MAX, BYTE_MAX, BYTE_MAX, BYTE_MAX];
  }
  const scale = SQUARED ** -(biasedExp - RGBE_BIAS) * BYTE_MAX;
  return [
    Math.min(BYTE_MAX, Math.round(rgb[X_OFFSET] * scale)),
    Math.min(BYTE_MAX, Math.round(rgb[Y_OFFSET] * scale)),
    Math.min(BYTE_MAX, Math.round(rgb[Z_OFFSET] * scale)),
    biasedExp,
  ];
};

const encodeRgbePixel = (
  rgbFloat: Float32Array,
  pixelIdx: number,
): readonly [number, number, number, number] => {
  const srcOff = pixelIdx * VEC3_SIZE;
  const rgb: readonly [number, number, number] = [
    Math.max(NOTHING, rgbFloat[srcOff] ?? NOTHING),
    Math.max(NOTHING, rgbFloat[srcOff + Y_OFFSET] ?? NOTHING),
    Math.max(NOTHING, rgbFloat[srcOff + Z_OFFSET] ?? NOTHING),
  ];
  const peak = Math.max(rgb[X_OFFSET], rgb[Y_OFFSET], rgb[Z_OFFSET]);
  if (peak < RGBE_EPS) {
    return [NOTHING, NOTHING, NOTHING, NOTHING];
  }
  return quantizeRgbe(rgb, peak);
};

export const encodeRgbeHdr = (
  width: number,
  height: number,
  rgbFloat: Float32Array,
): Uint8Array => {
  const header = `#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${String(height)} +X ${String(width)}\n`;
  const headerBytes = new TextEncoder().encode(header);
  const pixelCount = width * height;
  const out = new Uint8Array(headerBytes.length + pixelCount * VEC4_SIZE);
  out.set(headerBytes, NOTHING);
  for (let idx = 0; idx < pixelCount; idx += STEP) {
    out.set(encodeRgbePixel(rgbFloat, idx), headerBytes.length + idx * VEC4_SIZE);
  }
  return out;
};

export const namedMeshSpec = (name: string, geometry: BufferGeometry): NamedMeshSpec => ({
  name,
  geometry,
});
