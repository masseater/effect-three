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

/** @hime5 effect-three.test.mutable-geo.flipped */
const FLIPPED = -1;

/** @hime5 effect-three.test.mutable-geo.nothing */
const NOTHING = 0;

/** @hime5 effect-three.test.mutable-geo.no-items */
const NO_ITEMS = 0;

/** @hime5 effect-three.test.mutable-geo.sample-table */
const SAMPLE = {
  n0: 0,
  half: 0.5,
  n1: 1,
  n2: 2,
  n3: 3,
  n4: 4,
  n5: 5,
  n6: 6,
  n7: 7,
  n8: 8,
  n9: 9,
  n12: 12,
} as const;

/** @hime5 effect-three.test.mutable-geo.step */
const STEP = 1;

/** @hime5 effect-three.test.mutable-geo.twice */
const TWICE = 2;

/** @hime5 effect-three.test.mutable-geo.whole */
const WHOLE = 1;

/** @hime5 effect-three.test.mutable-geo.y-offset */
const Y_OFFSET = 1;

/** @hime5 effect-three.test.mutable-geo.z-offset */
const Z_OFFSET = 2;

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
  const attr = createBufferAttribute(new Float32Array(SAMPLE.n12), SAMPLE.n3, {
    usage: "dynamic-draw",
  });
  const initialVersion = attr.version;
  attr
    .setXYZ(NOTHING, vec3(WHOLE, SAMPLE.n2, SAMPLE.n3))
    .setXYZ(WHOLE, [SAMPLE.n4, SAMPLE.n5, SAMPLE.n6]);
  attr.addUpdateRange(NOTHING, SAMPLE.n6).addUpdateRange(SAMPLE.n6, SAMPLE.n3);
  attr.needsUpdate = true;
  const afterUpdate =
    attr.stepMode === "vertex" &&
    attr.dynamic &&
    attr.count === SAMPLE.n4 &&
    attr.version === initialVersion + STEP &&
    countRanges(attr) === SAMPLE.n2 &&
    attr.getX(NOTHING) === WHOLE &&
    attr.getZ(WHOLE) === SAMPLE.n6;
  attr.clearUpdateRanges();
  return afterUpdate && countRanges(attr) === NOTHING;
};

const checkNormalizedIntAttributes = (): boolean => {
  const ownU8 = createBufferAttribute(new Uint8Array(SAMPLE.n3), SAMPLE.n3, { normalized: true });
  const refU8 = new ThreeBufferAttribute(new Uint8Array(SAMPLE.n3), SAMPLE.n3, true);
  ownU8.setXYZ(NOTHING, vec3(NOTHING, SAMPLE.half, WHOLE));
  refU8.setXYZ(NOTHING, NOTHING, SAMPLE.half, WHOLE);
  const readVec = createVec3().fromBufferAttribute(ownU8, NOTHING);
  const ownI8 = createBufferAttribute(new Int8Array([INT8_MIN, NOTHING, BYTE_MAX]), SAMPLE.n3, {
    normalized: true,
  });
  const refI8 = new ThreeBufferAttribute(
    new Int8Array([INT8_MIN, NOTHING, BYTE_MAX]),
    SAMPLE.n3,
    true,
  );
  return (
    Math.abs(ownU8.getY(NOTHING) - refU8.getY(NOTHING)) <= TOL &&
    Math.abs(ownU8.getZ(NOTHING) - STEP) <= TOL &&
    Math.abs(readVec.y - refU8.getY(NOTHING)) <= TOL &&
    ownI8.getX(NOTHING) === FLIPPED &&
    ownI8.getX(NOTHING) === refI8.getX(NOTHING)
  );
};

const checkInstancedAttribute = (): boolean => {
  const surf = createInstancedBufferAttribute(new Uint8Array(SAMPLE.n8), SAMPLE.n4, {
    normalized: false,
    usage: "dynamic-draw",
  });
  surf.setXYZW(NOTHING, vec4(WHOLE, SAMPLE.n2, { zz: 3, ww: BYTE_MAX }));
  surf.setComponent(Y_OFFSET, Z_OFFSET, SAMPLE.n7);
  const cloned = surf.clone();
  const desc = surf.toDescriptor();
  return (
    surf.stepMode === "instance" &&
    !surf.normalized &&
    surf.dynamic &&
    surf.getW(NOTHING) === BYTE_MAX &&
    surf.getComponent(WHOLE, SAMPLE.n2) === SAMPLE.n7 &&
    cloned.stepMode === "instance" &&
    desc.stepMode === "instance" &&
    checkNormalizedIntAttributes()
  );
};

const buildTriangleHandle = (): ReturnType<typeof createBufferGeometryHandle> => {
  const geo = createBufferGeometryHandle();
  const pos = createBufferAttribute(
    new Float32Array([
      SAMPLE.n0,
      SAMPLE.n0,
      SAMPLE.n0,
      SAMPLE.n2,
      SAMPLE.n0,
      SAMPLE.n0,
      SAMPLE.n0,
      SAMPLE.n2,
      SAMPLE.n0,
    ]),
    SAMPLE.n3,
  );
  const surf = createBufferAttribute(new Uint8Array(SAMPLE.n12), SAMPLE.n4, { normalized: true });
  const shard = createInstancedBufferAttribute(new Float32Array(SAMPLE.n8), SAMPLE.n4, {
    usage: "dynamic-draw",
  });
  geo.setAttribute("position", pos).setAttribute("aSurf", surf).setAttribute("aShard", shard);
  geo.setIndex([SAMPLE.n0, SAMPLE.n1, SAMPLE.n2]).setDrawRange(NOTHING, SAMPLE.n3);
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
    geo.drawRange.count === SAMPLE.n3;
  const sphere = geo.computeBoundingSphere();
  geo.deleteAttribute("aSurf");
  const desc = geo.toDescriptor();
  const descExtras = desc.extraAttributes;
  return (
    hasExtras &&
    sphere.radius > NOTHING &&
    !geo.hasAttribute("aSurf") &&
    Predicate.isUndefined(geo.extraAttributes["aSurf"]) &&
    Predicate.isNotUndefined(descExtras) &&
    Predicate.isNotUndefined(descExtras["aShard"])
  );
};

const checkGeometryTranslate = (): boolean => {
  const handle = createBufferGeometryHandle(planeGeometry({ width: 2, height: 2 }));
  const chained = handle.rotateX(Math.PI / TWICE).translate(WHOLE, SAMPLE.n2, SAMPLE.n5);
  const posAttr = handle.getAttribute("position");
  const shiftedOk = posAttr.pipe(
    Option.map((attr) => {
      const box = handle.computeBoundingBox();
      return (
        Math.abs(box.min.x - NOTHING) <= TOL &&
        Math.abs(box.max.x - SAMPLE.n2) <= TOL &&
        Math.abs(box.min.y - SAMPLE.n2) <= TOL &&
        Math.abs(box.max.y - SAMPLE.n2) <= TOL &&
        Math.abs(box.min.zz - SAMPLE.n4) <= TOL &&
        Math.abs(box.max.zz - SAMPLE.n6) <= TOL &&
        attr.count > NO_ITEMS
      );
    }),
    Option.getOrElse(() => false),
  );
  return chained === handle && shiftedOk;
};

const checkGeometryTransformAndDispose = (): boolean => {
  const handle = createBufferGeometryHandle(planeGeometry({ width: 2, height: 2 }));
  handle.rotateX(Math.PI / TWICE);
  const posY = handle.getAttribute("position").pipe(
    Option.map((attr) => Math.abs(attr.getY(NOTHING))),
    Option.getOrElse(() => SAMPLE.n9),
  );
  const cloned = handle.clone();
  handle.dispose();
  return (
    posY <= TOL &&
    checkGeometryTranslate() &&
    handle.disposed &&
    handle.hasAttribute("position") &&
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
    "src/buffers/mutable-attribute.ts#createBufferAttribute",
    "src/buffers/mutable-attribute.ts#createInstancedBufferAttribute",
    "src/buffer-geometry/mutable-geometry.ts#createBufferGeometryHandle",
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
