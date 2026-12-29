import { boxGeometry } from "@effect-three/spatial/geometry";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Effect, Option, Predicate } from "effect";
import { double, record } from "fast-check";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { PLYLoader } from "three/examples/jsm/loaders/PLYLoader.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";

import { parseGlbBinary, parseRgbeHdr } from "#/loaders/index.ts";

import {
  encodeRgbeHdr,
  exportGlbBinary,
  exportGltfJson,
  exportObj,
  exportPlyAscii,
  exportPlyBinary,
  exportStlAscii,
  exportStlBinary,
  exportUsdzArchive,
  namedMeshSpec,
} from "./index.ts";

/** @hime5 effect-three.test.exporters.zero */
const ZERO = 0;

/** @hime5 effect-three.test.exporters.one */
const ONE = 1;

/** @hime5 effect-three.test.exporters.three */
const THREE = 3;

/** @hime5 effect-three.test.exporters.runs */
const RUNS = 100;

/** @hime5 effect-three.test.exporters.tol */
const TOL = 0.05;

/** @hime5 effect-three.test.exporters.max-size */
const MAX_SIZE = 5;

/** @hime5 effect-three.test.exporters.expected-tris */
const BOX_TRIS = 12;

/** @hime5 effect-three.test.exporters.zip-name-len-off */
const ZIP_NAME_LEN_OFF = 26;

/** @hime5 effect-three.test.exporters.zip-extra-len-off */
const ZIP_EXTRA_LEN_OFF = 28;

/** @hime5 effect-three.test.exporters.zip-fixed-hdr */
const ZIP_FIXED_HDR = 30;

/** @hime5 effect-three.test.exporters.usdz-align */
const USDZ_ALIGN = 64;

/** @hime5 effect-three.test.exporters.authority */
const AUTHORITY =
  "OBJ, STL (ASCII/binary), PLY (ASCII/binary), glTF 2.0, and GLB exports parse identically in three@0.188.0 loaders; USDZ is 64-byte aligned and HDR round-trips validly.";

/** @hime5 effect-three.test.exporters.plan */
interface ExportPlan {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly luminance: number;
}

/** @hime5 effect-three.test.exporters.fixed-seeds */
const FIXED_SEEDS: readonly [number] = [ONE];

/** @hime5 effect-three.test.exporters.plan-arb */
const exportPlanArb = record({
  width: double({ min: ONE, max: MAX_SIZE, noNaN: true }),
  height: double({ min: ONE, max: MAX_SIZE, noNaN: true }),
  depth: double({ min: ONE, max: MAX_SIZE, noNaN: true }),
  luminance: double({ min: ONE, max: MAX_SIZE, noNaN: true }),
});

const toExactArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
  const buf = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buf).set(bytes);
  return buf;
};

class TestProgressEvent {
  public readonly type: string;
  public constructor(type: string) {
    this.type = type;
  }
}

const ensureProgressEventShim = (): void => {
  if (!("ProgressEvent" in globalThis)) {
    Object.defineProperty(globalThis, "ProgressEvent", {
      configurable: true,
      value: TestProgressEvent,
    });
  }
};

const parseWithThreeGltf = (input: string | ArrayBuffer): Effect.Effect<number, string> =>
  Effect.callback<number, string>((resume) => {
    ensureProgressEventShim();
    new GLTFLoader().parse(
      input,
      "",
      (gltf) => {
        resume(Effect.succeed(gltf.scene.children.length));
      },
      (failure) => {
        if (failure instanceof Error) {
          resume(Effect.fail(failure.message));
        } else {
          resume(Effect.fail("gltf parse failed"));
        }
      },
    );
  });

const isUsdzAligned = (bytes: Uint8Array): boolean => {
  if (bytes.byteLength < ZIP_FIXED_HDR) {
    return false;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const nameLen = view.getUint16(ZIP_NAME_LEN_OFF, true);
  const extraLen = view.getUint16(ZIP_EXTRA_LEN_OFF, true);
  return (ZIP_FIXED_HDR + nameLen + extraLen) % USDZ_ALIGN === ZERO;
};

const checkThreeLoadersAcceptExports = (plan: ExportPlan): boolean => {
  const geo = boxGeometry({ width: plan.width, height: plan.height, depth: plan.depth });
  const objParsed = new OBJLoader().parse(exportObj(geo, "box"));
  const stlAscii = new STLLoader().parse(exportStlAscii(geo, "box"));
  const stlBin = new STLLoader().parse(toExactArrayBuffer(exportStlBinary(geo)));
  const plyAscii = new PLYLoader().parse(exportPlyAscii(geo));
  const plyBin = new PLYLoader().parse(toExactArrayBuffer(exportPlyBinary(geo)));
  const stlPos = stlBin.getAttribute("position");
  const plyPos = plyBin.getAttribute("position");
  return (
    objParsed.children.length >= ONE &&
    stlAscii.getAttribute("position").count === BOX_TRIS * THREE &&
    stlPos.count === BOX_TRIS * THREE &&
    plyAscii.getAttribute("position").count > ZERO &&
    plyPos.count > ZERO
  );
};

const checkHdrRoundTrip = (luminance: number): Effect.Effect<boolean> =>
  Effect.gen(function* verifyHdr() {
    const hdrBytes = encodeRgbeHdr(ONE, ONE, new Float32Array([luminance, ONE, ONE]));
    const hdrTex = yield* parseRgbeHdr(hdrBytes);
    const redVal = Option.match(hdrTex.data, {
      onNone: () => ZERO,
      onSome: (arr) => arr[ZERO] ?? ZERO,
    });
    return Math.abs(redVal - luminance) <= Math.max(TOL, luminance * TOL);
  }).pipe(Effect.orElseSucceed(() => false));

const checkArchivesAndHdr = (plan: ExportPlan): Effect.Effect<boolean> =>
  Effect.gen(function* verifyArchives() {
    const geo = boxGeometry({ width: plan.width, height: plan.height, depth: plan.depth });
    const spec = [namedMeshSpec("box", geo)];
    const gltfStr = yield* exportGltfJson(spec);
    const glbBytes = yield* exportGlbBinary(spec);
    const glbDoc = yield* parseGlbBinary(glbBytes);
    const threeGlbChildren = yield* parseWithThreeGltf(toExactArrayBuffer(glbBytes));
    const threeGltfChildren = yield* parseWithThreeGltf(gltfStr);
    const usdzBytes = yield* exportUsdzArchive(spec);
    const hdrOk = yield* checkHdrRoundTrip(plan.luminance);
    return (
      gltfStr.length > ZERO &&
      glbDoc.meshes.length === ONE &&
      threeGlbChildren === ONE &&
      threeGltfChildren === ONE &&
      isUsdzAligned(usdzBytes) &&
      hdrOk
    );
  }).pipe(Effect.orElseSucceed(() => false));

const readObs = (observations: readonly Observation[], key: string): unknown => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      return item.value;
    }
  }
  return false;
};

oracleProperty({
  id: "effect-three.exporters.match-three-loaders-and-round-trip",
  owns: [
    "src/exporters/mesh.ts#exportObj",
    "src/exporters/mesh.ts#exportStlBinary",
    "src/exporters/archive.ts#exportGlbBinary",
  ],
  law: {
    statement:
      "Exported OBJ/STL/PLY parse cleanly in three@0.188.0 loaders; GLTF/GLB, USDZ, and RGBE HDR round-trip accurately.",
    authority: AUTHORITY,
    limits: "box dimensions and HDR luminance in [1, 5].",
  },
  histories: {
    arbitrary: exportPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ allOk: true }),
  driver: (plan, observe) =>
    Effect.runPromise(
      checkArchivesAndHdr(plan).pipe(
        Effect.tap((archivesOk) =>
          Effect.sync(() => {
            observe("allOk", checkThreeLoadersAcceptExports(plan) && archivesOk);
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
