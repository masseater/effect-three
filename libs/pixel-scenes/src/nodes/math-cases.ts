import { NOTHING, TWICE, WHOLE } from "@effect-three/numbers";
import {
  tslAcosh,
  tslAsin,
  tslAsinh,
  tslAtanh,
  tslCameraProjectionMatrix,
  tslCameraViewMatrix,
  tslCbrt,
  tslCeil,
  tslChecker,
  tslCosh,
  tslDegrees,
  tslDifference,
  tslEquirectDirection,
  tslEquirectUV,
  tslFaceForward,
  tslFloat,
  tslFract,
  tslGain,
  tslGetScreenPosition,
  tslGreaterThanEqual,
  tslLengthSq,
  tslLessThan,
  tslLog,
  tslNegate,
  tslNotEqual,
  tslOneMinus,
  tslOrthonormalBasis,
  tslOscSine,
  tslOscSquare,
  tslOscTriangle,
  tslPackNormalToOctahedral,
  tslParabola,
  tslPcurve,
  tslPow2,
  tslPow3,
  tslPow4,
  tslRadians,
  tslRand,
  tslReciprocal,
  tslRemap,
  tslRemapClamp,
  tslRotate,
  tslRotate2D,
  tslRotateUV,
  tslRound,
  tslSaturate,
  tslSelect,
  tslShapeCircle,
  tslSinc,
  tslSinh,
  tslSpherizeUV,
  tslSpritesheetUV,
  tslTan,
  tslTransformDirection,
  tslTransformNormalByInverseViewMatrix,
  tslTriNoise3D,
  tslTrunc,
  tslUnpackNormal,
  tslUnpackOctahedralToNormal,
  tslVec2,
  tslVec3,
  tslVec4,
  tslVogelDiskSample,
} from "@effect-three/tsl/tsl";
import {
  acosh,
  asin,
  asinh,
  atanh,
  cameraProjectionMatrix,
  cameraViewMatrix,
  cbrt,
  ceil,
  checker,
  cosh,
  degrees,
  difference,
  equirectDirection,
  equirectUV,
  faceForward,
  float,
  gain,
  getScreenPosition,
  greaterThanEqual,
  int,
  lengthSq,
  lessThan,
  log,
  negate,
  notEqual,
  oneMinus,
  orthonormalBasis,
  oscSawtooth,
  oscSine,
  oscSquare,
  oscTriangle,
  packNormalToOctahedral,
  parabola,
  pcurve,
  pow2,
  pow3,
  pow4,
  radians,
  rand,
  reciprocal,
  remap,
  remapClamp,
  rotate,
  rotateUV,
  round,
  saturate,
  select,
  shapeCircle,
  sinc,
  sinh,
  spherizeUV,
  spritesheetUV,
  tan,
  transformDirection,
  transformNormalByInverseViewMatrix,
  triNoise3D,
  trunc,
  unpackNormal,
  unpackOctahedralToNormal,
  vec2,
  vec3,
  vogelDiskSample,
} from "three/tsl";
import { ConvertNode } from "three/webgpu";

import { PORT, UPSTREAM } from "#/node-case.ts";
import type { NodeCase } from "#/node-case.ts";

/** @hime5 effect-three.pixel-match.math-cases.sample-table */
const SAMPLE = { quarter: 0.25, half: 0.5, n2: 2, n3: 3, n4: 4 } as const;

/** @hime5 effect-three.pixel-match.math-levels */
const LEVELS = { spread: 7.3, power: 1.7, shrink: 0.9, scale: 0.01, count: 32 } as const;

/** @hime5 effect-three.pixel-match.math-cases.up-wide */
const upWide = UPSTREAM.signed.mul(LEVELS.spread);

/** @hime5 effect-three.pixel-match.math-cases.port-wide */
const portWide = PORT.signed.mul(LEVELS.spread);

/** @hime5 effect-three.pixel-match.math-cases.up-inner */
const upInner = UPSTREAM.signed.mul(LEVELS.shrink);

/** @hime5 effect-three.pixel-match.math-cases.port-inner */
const portInner = PORT.signed.mul(LEVELS.shrink);

/** @hime5 effect-three.pixel-match.math-cases.up-angles */
const upAngles = vec3(WHOLE, SAMPLE.n2, SAMPLE.n3);

/** @hime5 effect-three.pixel-match.math-cases.port-angles */
const portAngles = tslVec3(WHOLE, SAMPLE.n2, SAMPLE.n3);

/** @hime5 effect-three.pixel-match.scalar-cases */
const SCALAR_CASES: readonly NodeCase[] = [
  { name: "tan", upstream: tan(UPSTREAM.signed), port: tslTan(PORT.signed) },
  { name: "asin", upstream: asin(upInner), port: tslAsin(portInner) },
  { name: "sinh", upstream: sinh(UPSTREAM.signed), port: tslSinh(PORT.signed) },
  {
    name: "cosh",
    upstream: cosh(UPSTREAM.signed).mul(SAMPLE.half),
    port: tslCosh(PORT.signed).mul(SAMPLE.half),
  },
  { name: "asinh", upstream: asinh(UPSTREAM.signed), port: tslAsinh(PORT.signed) },
  {
    name: "acosh",
    upstream: acosh(UPSTREAM.unit.add(WHOLE)),
    port: tslAcosh(PORT.unit.add(WHOLE)),
  },
  { name: "atanh", upstream: atanh(upInner), port: tslAtanh(portInner) },
  {
    name: "log",
    upstream: log(UPSTREAM.unit.add(WHOLE)),
    port: tslLog(PORT.unit.add(WHOLE)),
  },
  {
    name: "ceil",
    upstream: ceil(upWide).div(LEVELS.spread),
    port: tslCeil(portWide).div(LEVELS.spread),
  },
  {
    name: "round",
    upstream: round(upWide).div(LEVELS.spread),
    port: tslRound(portWide).div(LEVELS.spread),
  },
  {
    name: "trunc",
    upstream: trunc(upWide).div(LEVELS.spread),
    port: tslTrunc(portWide).div(LEVELS.spread),
  },
  {
    name: "degrees",
    upstream: degrees(UPSTREAM.signed).mul(LEVELS.scale),
    port: tslDegrees(PORT.signed).mul(LEVELS.scale),
  },
  {
    name: "radians",
    upstream: radians(UPSTREAM.unit).mul(LEVELS.count),
    port: tslRadians(PORT.unit).mul(LEVELS.count),
  },
  {
    name: "negate",
    upstream: negate(UPSTREAM.signed),
    port: tslNegate(PORT.signed),
  },
  {
    name: "oneMinus",
    upstream: oneMinus(UPSTREAM.unit),
    port: tslOneMinus(PORT.unit),
  },
  {
    name: "reciprocal",
    upstream: reciprocal(UPSTREAM.unit.add(WHOLE)),
    port: tslReciprocal(PORT.unit.add(WHOLE)),
  },
  { name: "saturate", upstream: saturate(upWide), port: tslSaturate(portWide) },
  { name: "pow2", upstream: pow2(UPSTREAM.signed), port: tslPow2(PORT.signed) },
  { name: "pow3", upstream: pow3(UPSTREAM.signed), port: tslPow3(PORT.signed) },
  { name: "pow4", upstream: pow4(UPSTREAM.signed), port: tslPow4(PORT.signed) },
  { name: "cbrt", upstream: cbrt(UPSTREAM.signed.x), port: tslCbrt(PORT.signed.x) },
  {
    name: "lengthSq",
    upstream: lengthSq(UPSTREAM.signed),
    port: tslLengthSq(PORT.signed),
  },
  {
    name: "difference",
    upstream: difference(UPSTREAM.unit, SAMPLE.half),
    port: tslDifference(PORT.unit, SAMPLE.half),
  },
  {
    name: "faceForward",
    upstream: faceForward(UPSTREAM.normal, UPSTREAM.signed, UPSTREAM.normal),
    port: tslFaceForward(PORT.normal, PORT.signed, PORT.normal),
  },
];

/** @hime5 effect-three.pixel-match.curve-cases */
const CURVE_CASES: readonly NodeCase[] = [
  {
    name: "parabola",
    upstream: parabola(UPSTREAM.uv.x, LEVELS.power),
    port: tslParabola(PORT.uv.x, LEVELS.power),
  },
  {
    name: "gain",
    upstream: gain(UPSTREAM.uv.x, LEVELS.power),
    port: tslGain(PORT.uv.x, LEVELS.power),
  },
  {
    name: "pcurve",
    upstream: pcurve(UPSTREAM.uv.x, LEVELS.power, SAMPLE.n2),
    port: tslPcurve(PORT.uv.x, LEVELS.power, SAMPLE.n2),
  },
  {
    name: "sinc",
    upstream: sinc(UPSTREAM.uv.x, SAMPLE.n4),
    port: tslSinc(PORT.uv.x, SAMPLE.n4),
  },
  { name: "rand", upstream: rand(UPSTREAM.uv), port: tslRand(PORT.uv) },
  {
    name: "triNoise3D",
    upstream: triNoise3D(UPSTREAM.signed, LEVELS.power, float(SAMPLE.n2)),
    port: tslTriNoise3D(PORT.signed, LEVELS.power, SAMPLE.n2),
  },
  {
    name: "orthonormalBasis",
    upstream: orthonormalBasis(UPSTREAM.normal).mul(UPSTREAM.unit),
    port: tslOrthonormalBasis(PORT.normal).mul(PORT.unit),
  },
  {
    name: "oscSine",
    upstream: oscSine(UPSTREAM.uv.x),
    port: tslOscSine(PORT.uv.x),
  },
  {
    name: "oscSquare",
    upstream: oscSquare(UPSTREAM.uv.x),
    port: tslOscSquare(PORT.uv.x),
  },
  {
    name: "oscTriangle",
    upstream: oscTriangle(UPSTREAM.uv.x),
    port: tslOscTriangle(PORT.uv.x),
  },
  {
    name: "oscSawtooth",
    upstream: oscSawtooth(UPSTREAM.uv.x.mul(TWICE)),
    port: tslFract(PORT.uv.x.mul(TWICE)),
  },
  {
    name: "remap",
    upstream: remap(UPSTREAM.uv.x, SAMPLE.quarter, WHOLE, SAMPLE.half, WHOLE),
    port: tslRemap(PORT.uv.x, { inLow: 0.25, inHigh: 1, outLow: 0.5, outHigh: 1 }),
  },
  {
    name: "remapClamp",
    upstream: remapClamp(UPSTREAM.uv.x, SAMPLE.quarter, SAMPLE.half),
    port: tslRemapClamp(PORT.uv.x, { inLow: 0.25, inHigh: 0.5 }),
  },
  {
    name: "checker",
    upstream: checker(UPSTREAM.uv.mul(SAMPLE.n4)),
    port: tslChecker(PORT.uv.mul(SAMPLE.n4)),
  },
  {
    name: "vogelDiskSample",
    upstream: vec3(vogelDiskSample(int(SAMPLE.n3), int(LEVELS.count), UPSTREAM.uv.x), SAMPLE.half),
    port: tslVec3(tslVogelDiskSample(SAMPLE.n3, LEVELS.count, PORT.uv.x), SAMPLE.half),
  },
];

/** @hime5 effect-three.pixel-match.coordinate-cases */
const COORDINATE_CASES: readonly NodeCase[] = [
  {
    name: "rotate 2d",
    upstream: vec3(rotate(UPSTREAM.uv, float(SAMPLE.half)), SAMPLE.half),
    port: tslVec3(tslRotate2D(PORT.uv, SAMPLE.half), SAMPLE.half),
  },
  {
    name: "rotate 3d",
    upstream: rotate(UPSTREAM.unit, upAngles),
    port: tslRotate(PORT.unit, portAngles),
  },
  {
    name: "rotateUV",
    upstream: vec3(rotateUV(UPSTREAM.uv, float(SAMPLE.half)), SAMPLE.half),
    port: tslVec3(tslRotateUV(PORT.uv, SAMPLE.half), SAMPLE.half),
  },
  {
    name: "spherizeUV",
    upstream: vec3(spherizeUV(UPSTREAM.uv, float(SAMPLE.n2)), SAMPLE.half),
    port: tslVec3(tslSpherizeUV(PORT.uv, SAMPLE.n2), SAMPLE.half),
  },
  {
    name: "spritesheetUV",
    upstream: spritesheetUV(vec2(SAMPLE.n4, SAMPLE.n2), UPSTREAM.uv, float(SAMPLE.n3)),
    port: tslVec3(tslSpritesheetUV(tslVec2(SAMPLE.n4, SAMPLE.n2), PORT.uv, SAMPLE.n3), NOTHING),
  },
  {
    name: "equirectUV",
    upstream: vec3(equirectUV(UPSTREAM.normal), SAMPLE.half),
    port: tslVec3(tslEquirectUV(PORT.normal), SAMPLE.half),
  },
  {
    name: "equirectDirection",
    upstream: equirectDirection(UPSTREAM.uv),
    port: tslEquirectDirection(PORT.uv),
  },
  {
    name: "packNormalToOctahedral",
    upstream: vec3(packNormalToOctahedral(UPSTREAM.normal), SAMPLE.half),
    port: tslVec3(tslPackNormalToOctahedral(PORT.normal), SAMPLE.half),
  },
  {
    name: "unpackOctahedralToNormal",
    upstream: unpackOctahedralToNormal(UPSTREAM.signed.xy),
    port: tslUnpackOctahedralToNormal(PORT.signed.xy),
  },
  {
    name: "unpackNormal",
    upstream: unpackNormal(UPSTREAM.signed.xy),
    port: tslUnpackNormal(PORT.signed.xy),
  },
  {
    name: "getScreenPosition",
    upstream: vec3(
      getScreenPosition(UPSTREAM.normal.sub(SAMPLE.n2), cameraProjectionMatrix),
      SAMPLE.half,
    ),
    port: tslVec3(
      tslGetScreenPosition(PORT.normal.sub(SAMPLE.n2), tslCameraProjectionMatrix()),
      SAMPLE.half,
    ),
  },
  {
    name: "transformDirection",
    upstream: transformDirection(UPSTREAM.normal, cameraViewMatrix),
    port: tslTransformDirection(PORT.normal, tslCameraViewMatrix()),
  },
  {
    name: "transformNormalByInverseViewMatrix",
    upstream: transformNormalByInverseViewMatrix(UPSTREAM.normal, cameraViewMatrix),
    port: tslTransformNormalByInverseViewMatrix(PORT.normal, tslCameraViewMatrix()),
  },
  {
    name: "shapeCircle",
    upstream: shapeCircle(UPSTREAM.uv),
    port: tslShapeCircle(PORT.uv),
  },
  {
    name: "comparisons",
    upstream: vec3(
      select(lessThan(UPSTREAM.uv.x, SAMPLE.half), WHOLE, NOTHING),
      select(greaterThanEqual(UPSTREAM.uv.y, SAMPLE.half), WHOLE, NOTHING),
      select(notEqual(UPSTREAM.uv.x, UPSTREAM.uv.y), WHOLE, NOTHING),
    ),
    port: tslVec3(
      tslSelect(tslLessThan(PORT.uv.x, SAMPLE.half), WHOLE, NOTHING),
      tslSelect(tslGreaterThanEqual(PORT.uv.y, SAMPLE.half), WHOLE, NOTHING),
      tslSelect(tslNotEqual(PORT.uv.x, PORT.uv.y), WHOLE, NOTHING),
    ),
  },
];

/** @hime5 effect-three.pixel-match.resize-cases */
const RESIZE_CASES: readonly NodeCase[] = [
  { name: "four numbers as three", upstream: vec3(UPSTREAM.alpha), port: tslVec3(PORT.alpha) },
  {
    name: "two numbers as three",
    upstream: new ConvertNode(UPSTREAM.uv, "vec3"),
    port: tslVec3(PORT.uv),
  },
  {
    name: "three numbers as two",
    upstream: new ConvertNode(new ConvertNode(UPSTREAM.unit, "vec2"), "vec3"),
    port: tslVec3(tslVec2(PORT.unit)),
  },
  {
    name: "three numbers as one",
    upstream: new ConvertNode(new ConvertNode(UPSTREAM.unit, "float"), "vec3"),
    port: tslVec3(tslFloat(PORT.unit)),
  },
  {
    name: "two numbers as four",
    upstream: new ConvertNode(new ConvertNode(UPSTREAM.uv, "vec4"), "vec3"),
    port: tslVec3(tslVec4(PORT.uv)),
  },
];

/** @hime5 effect-three.pixel-match.math-cases */
export const MATH_CASES: readonly NodeCase[] = [
  ...SCALAR_CASES,
  ...CURVE_CASES,
  ...COORDINATE_CASES,
  ...RESIZE_CASES,
];
