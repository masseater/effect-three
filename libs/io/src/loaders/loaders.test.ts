import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Effect, Option, Predicate, Schema } from "effect";
import { double, record } from "fast-check";
import { zlib } from "fflate";
import { BoxGeometry, FloatType, Mesh, MeshBasicMaterial } from "three";
import { OBJExporter } from "three/examples/jsm/exporters/OBJExporter.js";
import { PLYExporter } from "three/examples/jsm/exporters/PLYExporter.js";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";

import {
  createLoadingManager,
  createTextGeometry,
  decodeDracoGeometry,
  decodeMeshoptBuffer,
  decodeMeshoptBytes,
  inflateFbxStream,
  loadDracoDecoderModule,
  parseColladaXml,
  parseFbxAscii,
  parseKtx2Container,
  parseMtl,
  parseObj,
  parsePly,
  parseRgbeHdr,
  parseStl,
  parseSvgPathData,
  parseTypefaceJson,
  parseUncompressedExr,
} from "./index.ts";

/** @hime5 effect-three.test.loaders.nothing */
const NOTHING = 0;

/** @hime5 effect-three.test.loaders.sample-table */
const SAMPLE = { n0: 0, n1: 1, n2: 2, n3: 3, n4: 4, n6: 6, n8: 8 } as const;

/** @hime5 effect-three.test.loaders.step */
const STEP = 1;

/** @hime5 effect-three.test.loaders.twice */
const TWICE = 2;

/** @hime5 effect-three.test.loaders.whole */
const WHOLE = 1;

/** @hime5 effect-three.test.loaders.word-bytes */
const WORD_BYTES = 4;

/** @hime5 effect-three.test.loaders.x-offset */
const X_OFFSET = 0;

/** @hime5 effect-three.test.loaders.y-offset */
const Y_OFFSET = 1;

/** @hime5 effect-three.test.loaders.z-offset */
const Z_OFFSET = 2;

/** @hime5 effect-three.test.loaders.runs */
const RUNS = 100;

/** @hime5 effect-three.test.loaders.max-size */
const MAX_SIZE = 5;

/** @hime5 effect-three.test.loaders.exr-magic */
const EXR_MAGIC = 20_000_630;

/** @hime5 effect-three.test.loaders.sample-byte */
const SAMPLE_BYTE = 42;

/** @hime5 effect-three.test.loaders.font-res */
const FONT_RES = 100;

/** @hime5 effect-three.test.loaders.font-asc */
const FONT_ASC = 80;

/** @hime5 effect-three.test.loaders.font-desc */
const FONT_DESC = -20;

/** @hime5 effect-three.test.loaders.glyph-ha */
const GLYPH_HA = 50;

/** @hime5 effect-three.test.loaders.hdr-tol */
const HDR_TOL = 1e-6;

/** @hime5 effect-three.test.loaders.rle-run-base */
const RLE_RUN_BASE = 128;

/** @hime5 effect-three.test.loaders.hdr-exp */
const HDR_EXP = 128;

/** @hime5 effect-three.test.loaders.hdr-val-a */
const HDR_VAL_A = 120;

/** @hime5 effect-three.test.loaders.hdr-val-b */
const HDR_VAL_B = 200;

/** @hime5 effect-three.test.loaders.hdr-val-c */
const HDR_VAL_C = 64;

/** @hime5 effect-three.test.loaders.hdr-val-d */
const HDR_VAL_D = 180;

/** @hime5 effect-three.test.loaders.hdr-val-e */
const HDR_VAL_E = 30;

/** @hime5 effect-three.test.loaders.hdr-val-f */
const HDR_VAL_F = 90;

/** @hime5 effect-three.test.loaders.ply-vert-stride */
const PLY_VERT_STRIDE = 13;

/** @hime5 effect-three.test.loaders.ply-face-bytes */
const PLY_FACE_BYTES = 17;

/** @hime5 effect-three.test.loaders.ply-red */
const PLY_RED = 255;

/** @hime5 effect-three.test.loaders.authority */
const AUTHORITY =
  "OBJ, STL (ASCII/binary), and PLY exported by three@0.188.0 parse validly; RLE HDR matches three@0.188.0 HDRLoader; dynamic binary PLY, multiline FBX, Collada, SVG Bezier, Font q/b, EXR, LoadingManager, and codecs succeed.";

/** @hime5 effect-three.test.loaders.plan */
interface LoaderPlan {
  readonly extentX: number;
  readonly extentY: number;
  readonly extentZ: number;
}

/** @hime5 effect-three.test.loaders.fixed-seeds */
const FIXED_SEEDS: readonly [number] = [WHOLE];

/** @hime5 effect-three.test.loaders.plan-arb */
const loaderPlanArb = record({
  extentX: double({ min: 1, max: MAX_SIZE, noNaN: true }),
  extentY: double({ min: 1, max: MAX_SIZE, noNaN: true }),
  extentZ: double({ min: 1, max: MAX_SIZE, noNaN: true }),
});

const positionCount = (geo: ReturnType<typeof parseObj>): number => {
  const pos = geo.attributes["position"];
  if (Predicate.isNotUndefined(pos)) {
    return pos.count;
  }
  return NOTHING;
};

const taggedError = Schema.TaggedError;

class TestZlibError extends taggedError<TestZlibError, { readonly brand: unique symbol }>()(
  "TestZlibError",
  { reason: Schema.String },
) {}

const ensureRafShim = (): void => {
  if (!("requestAnimationFrame" in globalThis)) {
    Object.defineProperty(globalThis, "requestAnimationFrame", {
      configurable: true,
      value: (frameFn: FrameRequestCallback): number => {
        frameFn(NOTHING);
        return NOTHING;
      },
    });
  }
};

const decodePlyResult = (result: string | ArrayBuffer): string => {
  if (typeof result === "string") {
    return result;
  }
  return new TextDecoder().decode(result);
};

const exportPlyTextFromThree = (mesh: Mesh): string => {
  ensureRafShim();
  let captured = "";
  new PLYExporter().parse(
    mesh,
    (result) => {
      captured = decodePlyResult(result);
    },
    { binary: false },
  );
  return captured;
};

const buildRleHdr8x1 = (): Uint8Array => {
  const header = new TextEncoder().encode("#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1 +X 8\n");
  const scanline = new Uint8Array([
    SAMPLE.n2,
    SAMPLE.n2,
    SAMPLE.n0,
    SAMPLE.n8,
    RLE_RUN_BASE + WORD_BYTES,
    HDR_VAL_A,
    SAMPLE.n4,
    HDR_VAL_B,
    HDR_VAL_C,
    HDR_VAL_D,
    HDR_VAL_E,
    RLE_RUN_BASE + SAMPLE.n8,
    HDR_VAL_F,
    RLE_RUN_BASE + SAMPLE.n8,
    HDR_VAL_C,
    RLE_RUN_BASE + SAMPLE.n8,
    HDR_EXP,
  ]);
  const out = new Uint8Array(header.byteLength + scanline.byteLength);
  out.set(header, NOTHING);
  out.set(scanline, header.byteLength);
  return out;
};

const writePlyQuad = (view: DataView, offset: number): void => {
  view.setUint8(offset, WORD_BYTES);
  view.setInt32(offset + STEP, NOTHING, true);
  view.setInt32(offset + STEP + WORD_BYTES, WHOLE, true);
  view.setInt32(offset + STEP + SAMPLE.n8, SAMPLE.n2, true);
  view.setInt32(offset + STEP + SAMPLE.n8 + WORD_BYTES, SAMPLE.n3, true);
};

const writePlyVertsAndQuad = (view: DataView): void => {
  const verts: readonly (readonly [number, number, number])[] = [
    [NOTHING, NOTHING, NOTHING],
    [WHOLE, NOTHING, NOTHING],
    [WHOLE, WHOLE, NOTHING],
    [NOTHING, WHOLE, NOTHING],
  ];
  let offset = 0;
  for (const [px, py, pz] of verts) {
    view.setFloat32(offset, px, true);
    view.setFloat32(offset + WORD_BYTES, py, true);
    view.setFloat32(offset + SAMPLE.n8, pz, true);
    view.setUint8(offset + SAMPLE.n8 + WORD_BYTES, PLY_RED);
    offset += PLY_VERT_STRIDE;
  }
  writePlyQuad(view, offset);
};

const buildBinaryPlyQuad = (): Uint8Array => {
  const headerLines = [
    "ply",
    "format binary_little_endian 1.0",
    "element vertex 4",
    "property float x",
    "property float y",
    "property float z",
    "property uchar red",
    "element face 1",
    "property list uchar int vertex_indices",
    "end_header\n",
  ];
  const header = new TextEncoder().encode(EffArray.join(headerLines, "\n"));
  const body = new ArrayBuffer(SAMPLE.n4 * PLY_VERT_STRIDE + PLY_FACE_BYTES);
  writePlyVertsAndQuad(new DataView(body));
  const out = new Uint8Array(header.byteLength + body.byteLength);
  out.set(header, NOTHING);
  out.set(new Uint8Array(body), header.byteLength);
  return out;
};

const floatsMatch = (actual: ArrayLike<number>, expected: ArrayLike<number>): boolean => {
  if (actual.length !== expected.length) {
    return false;
  }
  for (let idx = 0; idx < actual.length; idx += STEP) {
    const lhs = actual[idx] ?? NOTHING;
    const rhs = expected[idx] ?? NOTHING;
    if (Math.abs(lhs - rhs) > HDR_TOL) {
      return false;
    }
  }
  return true;
};

const matchesFloatArray = (actual: Option.Option<unknown>, expected: unknown): boolean =>
  Option.isSome(actual) &&
  actual.value instanceof Float32Array &&
  expected instanceof Float32Array &&
  floatsMatch(actual.value, expected);

const checkRleHdrParity = Effect.fn(function* checkRleHdrParity() {
  const hdrBytes = buildRleHdr8x1();
  const tex = yield* parseRgbeHdr(hdrBytes);
  const copy = new Uint8Array(hdrBytes).buffer;
  const threeHdr = new HDRLoader().setDataType(FloatType).parse(copy);
  return (
    tex.width === SAMPLE.n8 && tex.height === WHOLE && matchesFloatArray(tex.data, threeHdr.data)
  );
});

const checkBinaryPlyQuad = (): boolean => {
  const geo = parsePly(buildBinaryPlyQuad());
  const hasPos = positionCount(geo) === WORD_BYTES;
  const noNormals = Predicate.isUndefined(geo.attributes["normal"]);
  const hasQuadTris = Option.isSome(geo.index) && geo.index.value.count === SAMPLE.n6;
  return hasPos && noNormals && hasQuadTris;
};

const checkThreeExporterParity = (plan: LoaderPlan): Effect.Effect<boolean> =>
  Effect.sync(() => {
    const mesh = new Mesh(
      new BoxGeometry(plan.extentX, plan.extentY, plan.extentZ),
      new MeshBasicMaterial(),
    );
    const objGeo = parseObj(new OBJExporter().parse(mesh));
    const stlAscii = parseStl(new STLExporter().parse(mesh));
    const stlBinRaw = new STLExporter().parse(mesh, { binary: true });
    const stlBin = parseStl(
      new Uint8Array(stlBinRaw.buffer, stlBinRaw.byteOffset, stlBinRaw.byteLength),
    );
    const plyVerts = positionCount(parsePly(exportPlyTextFromThree(mesh)));
    return (
      positionCount(objGeo) > NOTHING &&
      positionCount(stlAscii) > NOTHING &&
      positionCount(stlBin) > NOTHING &&
      plyVerts > NOTHING
    );
  });

const checkSceneAndFontFormats = (): boolean => {
  const mtl = parseMtl("newmtl matA\nKd 0.2 0.4 0.6\nd 0.8");
  const fbx = parseFbxAscii(
    "Vertices: *9 {\na: 0,0,0,\n1,0,0,\n0,1,0\n}\nPolygonVertexIndex: *3 {\na: 0,\n1,-3\n}",
  );
  const dae = parseColladaXml("<float_array>0\t0 0\n1 0\t0\n0 1 0</float_array><p>0\n1\t2</p>");
  const svg = parseSvgPathData("M 0 0 L 10-20 Q 5 5 10 0 C 1 2 3 4 5 6 Z m 1 1 2 2");
  const firstContour = svg[X_OFFSET];
  const glyphKey = "A";
  const outlineKey = "o";
  const font = parseTypefaceJson({
    familyName: "Test",
    resolution: FONT_RES,
    ascender: FONT_ASC,
    descender: FONT_DESC,
    underlineThickness: 1,
    boundingBox: { xMin: 0, xMax: FONT_RES, yMin: FONT_DESC, yMax: FONT_ASC },
    glyphs: {
      [glyphKey]: { ha: GLYPH_HA, [outlineKey]: "m 0 0 q 25 50 10 30 b 50 0 30 40 45 20" },
    },
  });
  const textGeo = createTextGeometry(font, "A", { size: MAX_SIZE, depth: 1 });
  return (
    Predicate.isNotUndefined(mtl["matA"]) &&
    Option.isSome(fbx.index) &&
    Option.isSome(dae.index) &&
    svg.length === SAMPLE.n2 &&
    Predicate.isNotUndefined(firstContour) &&
    firstContour.points.length > WORD_BYTES &&
    positionCount(textGeo) > NOTHING &&
    checkBinaryPlyQuad()
  );
};

const zlibAsync = (bytes: Uint8Array): Effect.Effect<Uint8Array, TestZlibError> =>
  Effect.callback<Uint8Array, TestZlibError>((resume) => {
    zlib(bytes, (failure, out) => {
      if (Predicate.isNotNull(failure)) {
        const reason = String(failure);
        resume(Effect.fail(TestZlibError.make({ reason })));
      } else {
        resume(Effect.succeed(out));
      }
    });
  });

const checkExrAndManager = Effect.fn(function* checkExrAndManager() {
  const manager = yield* createLoadingManager();
  yield* manager.itemStart("a.glb");
  yield* manager.itemEnd("a.glb");
  const prog = yield* manager.progress;
  const exrBuf = new ArrayBuffer(TWICE * SAMPLE.n4);
  new DataView(exrBuf).setUint32(NOTHING, EXR_MAGIC, true);
  const exr = yield* parseUncompressedExr(new Uint8Array(exrBuf));
  return prog === WHOLE && exr.valid;
});

const encodeDracoTri = Effect.fn(function* encodeDraco(
  tri: readonly [Float32Array, Float32Array, Float32Array],
) {
  const pkg = yield* Effect.promise(() => import("draco3dgltf"));
  const mod = yield* Effect.promise(() => pkg.createEncoderModule());
  const encoder = new mod.Encoder();
  const builder = new mod.MeshBuilder();
  const mesh = new mod.Mesh();
  const encoded = new mod.DracoInt8Array();
  const release = Effect.sync(() => {
    for (const obj of [encoded, mesh, builder, encoder]) {
      mod.destroy(obj);
    }
  });
  return yield* Effect.sync(() => {
    encoder.SetEncodingMethod(mod.MESH_SEQUENTIAL_ENCODING);
    builder.AddFloatAttribute(mesh, mod.POSITION, SAMPLE.n3, SAMPLE.n3, tri[X_OFFSET]);
    builder.AddFloatAttribute(mesh, mod.NORMAL, SAMPLE.n3, SAMPLE.n3, tri[Y_OFFSET]);
    builder.AddFloatAttribute(mesh, mod.TEX_COORD, SAMPLE.n3, SAMPLE.n2, tri[Z_OFFSET]);
    builder.AddFacesToMesh(mesh, WHOLE, new Uint32Array([SAMPLE.n0, SAMPLE.n1, SAMPLE.n2]));
    const size = encoder.EncodeMeshToDracoBuffer(mesh, encoded);
    return Uint8Array.from({ length: size }, (_val, idx) => encoded.GetValue(idx));
  }).pipe(Effect.ensuring(release));
});

const checkDracoRoundTrip = Effect.fn(function* verifyDraco(plan: LoaderPlan) {
  const { extentX: dx, extentY: dy } = plan;
  const pos = new Float32Array([
    NOTHING,
    NOTHING,
    NOTHING,
    dx,
    NOTHING,
    NOTHING,
    NOTHING,
    dy,
    NOTHING,
  ]);
  const norm = new Float32Array([
    NOTHING,
    NOTHING,
    WHOLE,
    NOTHING,
    NOTHING,
    WHOLE,
    NOTHING,
    NOTHING,
    WHOLE,
  ]);
  const uv = new Float32Array([NOTHING, NOTHING, WHOLE, NOTHING, NOTHING, WHOLE]);
  const bytes = yield* encodeDracoTri([pos, norm, uv]);
  const geo = yield* decodeDracoGeometry(bytes);
  const bad = yield* Effect.isFailure(decodeDracoGeometry(new Uint8Array([SAMPLE.n1, SAMPLE.n2])));
  const { position, normal, uv: uvAttr } = geo.attributes;
  return (
    bad &&
    Option.isSome(geo.boundingBox) &&
    Option.isSome(geo.index) &&
    Predicate.isNotUndefined(position) &&
    floatsMatch(position.array, pos) &&
    Predicate.isNotUndefined(normal) &&
    floatsMatch(normal.array, norm) &&
    Predicate.isNotUndefined(uvAttr) &&
    floatsMatch(uvAttr.array, uv) &&
    floatsMatch(geo.index.value.array, [SAMPLE.n0, SAMPLE.n1, SAMPLE.n2])
  );
});

const checkMeshoptRoundTrip = Effect.fn(function* verifyMeshopt() {
  const { MeshoptEncoder: enc } = yield* Effect.promise(() => import("meshoptimizer"));
  yield* Effect.promise(() => enc.ready);
  const raw = new Uint8Array([
    SAMPLE.n1,
    SAMPLE.n2,
    SAMPLE.n3,
    SAMPLE.n4,
    SAMPLE.n6,
    SAMPLE.n8,
    SAMPLE_BYTE,
    PLY_RED,
  ]);
  const src = enc.encodeGltfBuffer(raw, SAMPLE.n2, WORD_BYTES, "ATTRIBUTES");
  const dec = yield* decodeMeshoptBytes({ source: src, count: 2, stride: WORD_BYTES });
  const tri = new Uint8Array(new Uint32Array([SAMPLE.n0, SAMPLE.n1, SAMPLE.n2]).buffer);
  const mode = "TRIANGLES";
  const triSrc = enc.encodeGltfBuffer(tri, SAMPLE.n3, WORD_BYTES, mode);
  const triDec = yield* decodeMeshoptBytes({ source: triSrc, count: 3, stride: WORD_BYTES, mode });
  return (
    floatsMatch(dec, raw) &&
    floatsMatch(triDec, tri) &&
    (yield* Effect.isFailure(
      decodeMeshoptBytes({ source: src, count: -WHOLE, stride: WORD_BYTES }),
    ))
  );
});

const checkAsyncCodecsAndManager = Effect.fn(
  function* checkAsyncCodecsAndManager(plan: LoaderPlan) {
    const baseOk = yield* checkExrAndManager();
    const hdrOk = yield* checkRleHdrParity();
    const compressed = yield* zlibAsync(new Uint8Array([SAMPLE_BYTE]));
    const inflated = yield* inflateFbxStream(compressed);
    const dracoOk = (yield* loadDracoDecoderModule()) && (yield* checkDracoRoundTrip(plan));
    const meshoptOk = (yield* decodeMeshoptBuffer()) && (yield* checkMeshoptRoundTrip());
    const ktxRejected = yield* Effect.isFailure(
      parseKtx2Container(new Uint8Array([SAMPLE.n1, SAMPLE.n2])),
    );
    return (
      baseOk && hdrOk && inflated[X_OFFSET] === SAMPLE_BYTE && dracoOk && meshoptOk && ktxRejected
    );
  },
  Effect.catchTags({
    IoFormatError: () => Effect.succeed(false),
    TestZlibError: () => Effect.succeed(false),
  }),
);

const readObs = (observations: readonly Observation[], key: string): unknown => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      return item.value;
    }
  }
  return false;
};

oracleProperty({
  id: "effect-three.loaders.parse-three-exports-and-codecs",
  owns: [
    "src/loaders/mesh.ts#parseObj",
    "src/loaders/mesh.ts#parseStl",
    "src/loaders/codecs.ts#inflateFbxStream",
    "src/loaders/codecs.ts#decodeDracoGeometry",
    "src/loaders/codecs.ts#decodeMeshoptBytes",
  ],
  law: {
    statement:
      "Parsers consume three@0.188.0 exporter outputs validly, RLE HDR matches HDRLoader, and dynamic codecs load cleanly.",
    authority: AUTHORITY,
    limits: "box dimensions in [1, 5].",
  },
  histories: {
    arbitrary: loaderPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ allOk: true }),
  driver: (plan, observe) =>
    Effect.runPromise(
      Effect.all([checkThreeExporterParity(plan), checkAsyncCodecsAndManager(plan)], {
        concurrency: 1,
      }).pipe(
        Effect.tap(([meshOk, codecOk]) =>
          Effect.sync(() => {
            observe("allOk", meshOk && codecOk && checkSceneAndFontFormats());
          }),
        ),
        Effect.asVoid,
      ),
    ),
  check: (_plan, observations, expected) => {
    const val = readObs(observations, "allOk");
    if (!Predicate.isBoolean(val) || val !== expected.allOk) {
      return Option.fromUndefinedOr(differs("allOk", "allOk", val, expected.allOk)).pipe(
        Option.getOrElse(() => pass),
      );
    }
    return pass;
  },
});
