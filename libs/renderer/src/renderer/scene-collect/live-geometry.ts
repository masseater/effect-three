import { WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Option, Predicate, Record as EffRecord } from "effect";

import type { BufferGeometry } from "#/renderer/contract.ts";

import { geometryKeyOf } from "./geometry-key.ts";

/** @hime5 effect-three.renderer.live-geometry.descriptor-carrier */
interface DescriptorCarrier {
  readonly toDescriptor: () => unknown;
}

/** @hime5 effect-three.renderer.live-geometry.live */
type LiveGeometry = Readonly<Record<string, unknown>>;

export const isDescriptorCarrier = Predicate.compose(
  Predicate.isObject,
  (val): val is DescriptorCarrier & typeof val => Predicate.isFunction(val["toDescriptor"]),
);

const isBufferGeometryObj = Predicate.compose(
  Predicate.isObject,
  (val): val is BufferGeometry & typeof val =>
    "attributes" in val && "index" in val && "groups" in val,
);

export const enrichAttrWithLive = (
  attr: BufferGeometry["attributes"][string],
  live: Readonly<Record<string, unknown>>,
): BufferGeometry["attributes"][string] => {
  const { version, updateRanges } = live;
  const extra: Record<string, unknown> = {};
  if (Predicate.isNumber(version)) {
    extra["version"] = version;
  }
  if (EffArray.isArray(updateRanges)) {
    extra["updateRanges"] = updateRanges;
  }
  return { ...attr, ...extra };
};

const attachLiveAttrMeta = (
  descAttrs: BufferGeometry["attributes"],
  liveMap: unknown,
): BufferGeometry["attributes"] => {
  if (!Predicate.isObject(liveMap)) {
    return descAttrs;
  }
  const next: Record<string, BufferGeometry["attributes"][string]> = { ...descAttrs };
  for (const [name, attr] of EffRecord.toEntries(descAttrs)) {
    const live = liveMap[name];
    if (Predicate.isObject(live)) {
      next[name] = enrichAttrWithLive(attr, live);
    }
  }
  return next;
};

const withLiveIndex = (
  index: BufferGeometry["index"],
  live: unknown,
): Pick<BufferGeometry, "index"> => {
  if (!Option.isOption(live) || Option.isNone(live) || !Predicate.isObject(live.value)) {
    return { index };
  }
  const meta = { ...live.value };
  return { index: index.pipe(Option.map((corners) => enrichAttrWithLive(corners, meta))) };
};

const instancesFed = ({ attributes }: BufferGeometry): number => {
  let fed = Number.POSITIVE_INFINITY;
  for (const { stepMode, count, meshPerAttribute = WHOLE } of EffRecord.values(attributes)) {
    if (stepMode === "instance") {
      fed = Math.min(fed, count * meshPerAttribute);
    }
  }
  if (Number.isFinite(fed)) {
    return fed;
  }
  return WHOLE;
};

const withInstances = (
  desc: BufferGeometry,
  live: LiveGeometry,
): Pick<BufferGeometry, "instanceCount"> => {
  const { instanceCount = Number.POSITIVE_INFINITY } = desc;
  if (live["isInstancedBufferGeometry"] === true) {
    return { instanceCount: Math.min(instanceCount, instancesFed(desc)) };
  }
  return { instanceCount };
};

const enrichMutableGeomDescriptor = (desc: BufferGeometry, live: LiveGeometry): BufferGeometry => {
  const plain = {
    ...desc,
    ...withInstances(desc, live),
    ...withLiveIndex(desc.index, live["index"]),
    attributes: attachLiveAttrMeta(desc.attributes, live["attributes"]),
  };
  if (Predicate.isUndefined(desc.extraAttributes)) {
    return plain;
  }
  const extraAttributes = attachLiveAttrMeta(desc.extraAttributes, live["extraAttributes"]);
  return { ...plain, extraAttributes };
};

const describe = (live: LiveGeometry): Option.Option<BufferGeometry> => {
  if (!isDescriptorCarrier(live)) {
    return Option.none();
  }
  return Option.some(live.toDescriptor()).pipe(Option.filter(isBufferGeometryObj));
};

export const extractGeometryDescriptor = (
  source: unknown,
): Option.Option<Readonly<{ geom: BufferGeometry; cacheKey: object }>> => {
  if (!Predicate.isObject(source)) {
    return Option.none();
  }
  const described = describe(source);
  if (Option.isSome(described)) {
    return Option.some({
      geom: enrichMutableGeomDescriptor(described.value, source),
      cacheKey: geometryKeyOf(source),
    });
  }
  if (isBufferGeometryObj(source)) {
    return Option.some({ geom: source, cacheKey: source });
  }
  return Option.none();
};
