import {
  box3Center,
  box3Empty,
  box3ExpandByPoint,
  createBox3,
  createSphere,
  vec3,
  vec3Add,
  vec3DistanceSq,
} from "@effect-three/math/math";
import { FLIPPED, NOTHING, STEP } from "@effect-three/numbers";
import { Option } from "effect";

import type { AttributeView } from "#/buffers/index.ts";
import type { Box3, MutableBox3, MutableSphere, Vec3 } from "#/math-types.ts";

import { readXyz } from "./attribute-slots.ts";
import type { GeometryView } from "./contract.ts";

const boxOf = (attribute: AttributeView): Box3 => {
  let box = box3Empty();
  for (let index = 0; index < attribute.count; index += STEP) {
    box = box3ExpandByPoint(box, readXyz(attribute, index));
  }
  return box;
};

const morphPositions = (geometry: GeometryView): readonly AttributeView[] =>
  geometry.morphAttributes["position"] ?? [];

const boxWithMorphs = (geometry: GeometryView, position: AttributeView): Box3 => {
  let box = boxOf(position);
  for (const morph of morphPositions(geometry)) {
    let { min, max } = boxOf(morph);
    if (geometry.morphTargetsRelative) {
      min = vec3Add(box.min, min);
      max = vec3Add(box.max, max);
    }
    box = box3ExpandByPoint(box3ExpandByPoint(box, min), max);
  }
  return box;
};

export const measureBox = (geometry: GeometryView): MutableBox3 => {
  const box = geometry.getAttribute("position").pipe(
    Option.map((position) => boxWithMorphs(geometry, position)),
    Option.getOrElse(box3Empty),
  );
  return createBox3(box.min, box.max);
};

const boxCenter = (box: Box3): Vec3 => {
  if (box.max.x < box.min.x) {
    return vec3(NOTHING, NOTHING, NOTHING);
  }
  return box3Center(box);
};

const radiusFrom = (geometry: GeometryView, position: AttributeView, center: Vec3): number => {
  let farthest = 0;
  for (let index = 0; index < position.count; index += STEP) {
    farthest = Math.max(farthest, vec3DistanceSq(center, readXyz(position, index)));
  }
  for (const morph of morphPositions(geometry)) {
    for (let index = 0; index < morph.count; index += STEP) {
      let point = readXyz(morph, index);
      if (geometry.morphTargetsRelative) {
        point = vec3Add(point, readXyz(position, index));
      }
      farthest = Math.max(farthest, vec3DistanceSq(center, point));
    }
  }
  return Math.sqrt(farthest);
};

export const measureSphere = (geometry: GeometryView): MutableSphere =>
  geometry.getAttribute("position").pipe(
    Option.map((position) => {
      const center = boxCenter(boxWithMorphs(geometry, position));
      return createSphere(center, radiusFrom(geometry, position, center));
    }),
    Option.getOrElse(() => createSphere(vec3(), FLIPPED)),
  );
