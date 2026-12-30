import { createVec3, vec3, vec4 } from "@effect-three/math/math";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { BufferAttribute as ThreeBufferAttribute } from "three";

import {
  createBufferAttribute,
  createBufferGeometryHandle,
  createInstancedBufferAttribute,
  planeGeometry,
} from "./index.ts";

/** @hime5 effect-three.test.mutable-geo.zero */
const ZERO = 0;

/** @hime5 effect-three.test.mutable-geo.neg-one */
const NEG_ONE = -1;

/** @hime5 effect-three.test.mutable-geo.half */
const HALF = 0.5;

/** @hime5 effect-three.test.mutable-geo.one */
const ONE = 1;

/** @hime5 effect-three.test.mutable-geo.two */
const TWO = 2;

/** @hime5 effect-three.test.mutable-geo.three */
const THREE = 3;

/** @hime5 effect-three.test.mutable-geo.four */
const FOUR = 4;

/** @hime5 effect-three.test.mutable-geo.five */
const FIVE = 5;

/** @hime5 effect-three.test.mutable-geo.six */
const SIX = 6;

/** @hime5 effect-three.test.mutable-geo.seven */
const SEVEN = 7;

/** @hime5 effect-three.test.mutable-geo.eight */
const EIGHT = 8;

/** @hime5 effect-three.test.mutable-geo.nine */
const NINE = 9;

/** @hime5 effect-three.test.mutable-geo.twelve */
const TWELVE = 12;

/** @hime5 effect-three.test.mutable-geo.byte-max */
const BYTE_MAX = 255;

/** @hime5 effect-three.test.mutable-geo.int8-min */
const INT8_MIN = -128;

/** @hime5 effect-three.test.mutable-geo.tol */
const TOL = 1e-4;

/** @hime5 effect-three.test.mutable-geo.authority */
const AUTHORITY = "three@0.188.0 BufferAttribute, InstancedBufferAttribute, and BufferGeometry";

const countRanges = (attr: Readonly<{ updateRanges: readonly unknown[] }>): number =>
  attr.updateRanges.length;

const checkAttributeRangesAndVersion = (): boolean => {
  const attr = createBufferAttribute(new Float32Array(TWELVE), THREE, { usage: "dynamic-draw" });
  const initialVersion = attr.version;
  attr.setXYZ(ZERO, vec3(ONE, TWO, THREE)).setXYZ(ONE, [FOUR, FIVE, SIX]);
  attr.addUpdateRange(ZERO, SIX).addUpdateRange(SIX, THREE);
  attr.needsUpdate = true;
  const afterUpdate =
    attr.stepMode === "vertex" &&
    attr.dynamic &&
    attr.count === FOUR &&
    attr.version === initialVersion + ONE &&
    countRanges(attr) === TWO &&
    attr.getX(ZERO) === ONE &&
    attr.getZ(ONE) === SIX;
  attr.clearUpdateRanges();
  return afterUpdate && countRanges(attr) === ZERO;
};

const checkNormalizedIntAttributes = (): boolean => {
  const ownU8 = createBufferAttribute(new Uint8Array(THREE), THREE, { normalized: true });
  const refU8 = new ThreeBufferAttribute(new Uint8Array(THREE), THREE, true);
  ownU8.setXYZ(ZERO, vec3(ZERO, HALF, ONE));
  refU8.setXYZ(ZERO, ZERO, HALF, ONE);
  const readVec = createVec3().fromBufferAttribute(ownU8, ZERO);
  const ownI8 = createBufferAttribute(new Int8Array([INT8_MIN, ZERO, BYTE_MAX]), THREE, {
    normalized: true,
  });
  const refI8 = new ThreeBufferAttribute(new Int8Array([INT8_MIN, ZERO, BYTE_MAX]), THREE, true);
  return (
    Math.abs(ownU8.getY(ZERO) - refU8.getY(ZERO)) <= TOL &&
    Math.abs(ownU8.getZ(ZERO) - ONE) <= TOL &&
    Math.abs(readVec.y - refU8.getY(ZERO)) <= TOL &&
    ownI8.getX(ZERO) === NEG_ONE &&
    ownI8.getX(ZERO) === refI8.getX(ZERO)
  );
};

const checkInstancedAttribute = (): boolean => {
  const surf = createInstancedBufferAttribute(new Uint8Array(EIGHT), FOUR, {
    normalized: false,
    usage: "dynamic-draw",
  });
  surf.setXYZW(ZERO, vec4(ONE, TWO, { zz: THREE, ww: BYTE_MAX }));
  surf.setComponent(ONE, TWO, SEVEN);
  const cloned = surf.clone();
  const desc = surf.toDescriptor();
  return (
    surf.stepMode === "instance" &&
    !surf.normalized &&
    surf.dynamic &&
    surf.getW(ZERO) === BYTE_MAX &&
    surf.getComponent(ONE, TWO) === SEVEN &&
    cloned.stepMode === "instance" &&
    desc.stepMode === "instance" &&
    checkNormalizedIntAttributes()
  );
};

const buildTriangleHandle = (): ReturnType<typeof createBufferGeometryHandle> => {
  const geo = createBufferGeometryHandle();
  const pos = createBufferAttribute(
    new Float32Array([ZERO, ZERO, ZERO, TWO, ZERO, ZERO, ZERO, TWO, ZERO]),
    THREE,
  );
  const surf = createBufferAttribute(new Uint8Array(TWELVE), FOUR, { normalized: true });
  const shard = createInstancedBufferAttribute(new Float32Array(EIGHT), FOUR, {
    usage: "dynamic-draw",
  });
  geo.setAttribute("position", pos).setAttribute("aSurf", surf).setAttribute("aShard", shard);
  geo.setIndex([ZERO, ONE, TWO]).setDrawRange(ZERO, THREE);
  return geo;
};

const checkGeometryExtraAttrsAndDrawRange = (): boolean => {
  const geo = buildTriangleHandle();
  const hasExtras =
    geo.hasAttribute("aSurf") &&
    geo.hasAttribute("aShard") &&
    Predicate.isUndefined(geo.extraAttributes["position"]) &&
    Predicate.isNotUndefined(geo.extraAttributes["aSurf"]) &&
    Predicate.isNotUndefined(geo.extraAttributes["aShard"]) &&
    geo.drawRange.count === THREE;
  const sphere = geo.computeBoundingSphere();
  geo.deleteAttribute("aSurf");
  const desc = geo.toDescriptor();
  const descExtras = desc.extraAttributes;
  return (
    hasExtras &&
    sphere.radius > ZERO &&
    !geo.hasAttribute("aSurf") &&
    Predicate.isUndefined(geo.extraAttributes["aSurf"]) &&
    Predicate.isNotUndefined(descExtras) &&
    Predicate.isNotUndefined(descExtras["aShard"])
  );
};

const checkGeometryTranslate = (): boolean => {
  const handle = createBufferGeometryHandle(planeGeometry({ width: TWO, height: TWO }));
  const chained = handle.rotateX(Math.PI / TWO).translate(ONE, TWO, FIVE);
  const posAttr = handle.getAttribute("position");
  const shiftedOk = posAttr.pipe(
    Option.map((attr) => {
      const box = handle.computeBoundingBox();
      return (
        Math.abs(box.min.x - ZERO) <= TOL &&
        Math.abs(box.max.x - TWO) <= TOL &&
        Math.abs(box.min.y - TWO) <= TOL &&
        Math.abs(box.max.y - TWO) <= TOL &&
        Math.abs(box.min.zz - FOUR) <= TOL &&
        Math.abs(box.max.zz - SIX) <= TOL &&
        attr.count > ZERO
      );
    }),
    Option.getOrElse(() => false),
  );
  return chained === handle && shiftedOk;
};

const checkGeometryTransformAndDispose = (): boolean => {
  const handle = createBufferGeometryHandle(planeGeometry({ width: TWO, height: TWO }));
  handle.rotateX(Math.PI / TWO);
  const posY = handle.getAttribute("position").pipe(
    Option.map((attr) => Math.abs(attr.getY(ZERO))),
    Option.getOrElse(() => NINE),
  );
  const cloned = handle.clone();
  handle.dispose();
  return (
    posY <= TOL &&
    checkGeometryTranslate() &&
    handle.disposed &&
    !handle.hasAttribute("position") &&
    cloned.hasAttribute("position")
  );
};

const readObs = (observations: readonly Observation[], key: string): unknown => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      return item.value;
    }
  }
  return false;
};

oracleProperty({
  id: "effect-three.spatial.mutable-geometry-and-attributes",
  owns: [
    "src/geometry/mutable-attribute.ts#createBufferAttribute",
    "src/geometry/mutable-attribute.ts#createInstancedBufferAttribute",
    "src/geometry/mutable-geometry.ts#createBufferGeometryHandle",
  ],
  law: {
    statement:
      "Mutable buffer attributes track stepMode, normalized, dynamic, updateRanges, and version; BufferGeometryHandle manages arbitrary extraAttributes, drawRange, bounds, transforms, and dispose.",
    authority: AUTHORITY,
    limits:
      "Enumerated scenarios covering vertex/instance attributes, extraAttributes, drawRange, and dispose.",
  },
  histories: {
    enumerated: [{ caseId: "mutable-geometry-full" }],
  },
  model: () => ({ ok: true }),
  driver: (_plan, observe) => {
    observe("attrRanges", checkAttributeRangesAndVersion());
    observe("instancedAttr", checkInstancedAttribute());
    observe("extraAttrs", checkGeometryExtraAttrsAndDrawRange());
    observe("transformDispose", checkGeometryTransformAndDispose());
  },
  check: (_plan, observations, expected) => {
    const keys: readonly string[] = [
      "attrRanges",
      "instancedAttr",
      "extraAttrs",
      "transformDispose",
    ];
    for (const key of keys) {
      const actual = readObs(observations, key);
      if (!Predicate.isBoolean(actual) || actual !== expected.ok) {
        return Option.getOrElse(
          Option.fromUndefinedOr(differs(key, key, actual, expected.ok)),
          () => pass,
        );
      }
    }
    return pass;
  },
});
