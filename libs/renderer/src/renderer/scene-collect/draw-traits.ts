import { NO_ITEMS, WHOLE } from "@effect-three/numbers";
import { tslAttribute, tslFloat, tslVec4 } from "@effect-three/tsl/tsl";
import { Array as EffArray, Option, Predicate } from "effect";

import type { BufferGeometry, ClipPlanes, TslHookInput } from "#/renderer/contract.ts";
import type { SceneDrawItem } from "#/renderer/scene-input/index.ts";
import type { MaterialDescriptor } from "#/types.ts";

import { clipAlphaNodeOf, clipNodeOf, hardwareCutOf } from "./clip-node.ts";
import { isMarkKind } from "./draw-shapes.ts";

/** @hime5 effect-three.renderer.draw-traits.attribute-names */
const ATTRIBUTE_NAMES = {
  color: "color",
  instanceColor: "tslInstanceColor",
  tangent: "tangent",
} as const;

/** @hime5 effect-three.renderer.draw-traits.vertex-color */
const VERTEX_COLOR: TslHookInput = tslAttribute(ATTRIBUTE_NAMES.color, "vec4");

/** @hime5 effect-three.renderer.draw-traits.instance-color */
const INSTANCE_COLOR = tslVec4(tslAttribute(ATTRIBUTE_NAMES.instanceColor, "vec3"), WHOLE);

/** @hime5 effect-three.renderer.draw-traits.both-colors */
const BOTH_COLORS: TslHookInput = tslAttribute(ATTRIBUTE_NAMES.color, "vec4").mul(INSTANCE_COLOR);

/** @hime5 effect-three.renderer.draw-traits.tangent */
const TANGENT: TslHookInput = tslAttribute(ATTRIBUTE_NAMES.tangent, "vec4");

/** @hime5 effect-three.renderer.draw-traits.coverage */
const COVERAGE: TslHookInput = tslFloat(WHOLE);

/** @hime5 effect-three.renderer.draw-traits.keys */
const KEYS = new WeakMap<object, WeakMap<object, object>>();

const hasAttribute = (
  { attributes, extraAttributes = {} }: BufferGeometry,
  name: (typeof ATTRIBUTE_NAMES)[keyof typeof ATTRIBUTE_NAMES],
): boolean => name in attributes || name in extraAttributes;

const colorNodeOf = ({
  geometry,
  material,
  instanceColor,
}: SceneDrawItem): Option.Option<TslHookInput> => {
  const isPainted = material.vertexColors && hasAttribute(geometry, ATTRIBUTE_NAMES.color);
  if (Predicate.isUndefined(instanceColor)) {
    return Option.liftPredicate(VERTEX_COLOR, () => isPainted);
  }
  if (isPainted) {
    return Option.some(BOTH_COLORS);
  }
  return Option.some(INSTANCE_COLOR);
};

const withInstanceColor = (item: SceneDrawItem): SceneDrawItem => {
  const { geometry, geometryKey = geometry, instanceColor } = item;
  if (Predicate.isUndefined(instanceColor)) {
    return item;
  }
  const byColor = KEYS.getOrInsertComputed(geometryKey, () => new WeakMap());
  const extraAttributes = {
    ...geometry.extraAttributes,
    [ATTRIBUTE_NAMES.instanceColor]: instanceColor.attribute,
  };
  return {
    ...item,
    geometry: { ...geometry, extraAttributes },
    geometryKey: byColor.getOrInsertComputed(instanceColor.source, () => ({})),
  };
};

const withHooks = (
  material: MaterialDescriptor,
  hooks: Partial<MaterialDescriptor["hooks"]>,
): MaterialDescriptor => ({ ...material, hooks: { ...material.hooks, ...hooks } });

const facetedDraw = (item: SceneDrawItem): SceneDrawItem => {
  if ("normal" in item.geometry.attributes || isMarkKind(item.objectKind)) {
    return item;
  }
  return { ...item, material: { ...item.material, flatShading: true } };
};

const clippedDraw = (item: SceneDrawItem): SceneDrawItem => {
  if (Predicate.isUndefined(item.clipping)) {
    return item;
  }
  const clipNode = clipNodeOf(item.clipping);
  if (Option.isNone(clipNode)) {
    return item;
  }
  return { ...item, material: withHooks(item.material, { clipNode }) };
};

export const dressDraw = (drawn: SceneDrawItem): SceneDrawItem => {
  const item = clippedDraw(facetedDraw(drawn));
  const vertexColorNode = colorNodeOf(item);
  const tangentNode = Option.liftPredicate(TANGENT, () =>
    hasAttribute(item.geometry, ATTRIBUTE_NAMES.tangent),
  );
  if (EffArray.getSomes([vertexColorNode, tangentNode]).length === NO_ITEMS) {
    return item;
  }
  return {
    ...withInstanceColor(item),
    material: withHooks(item.material, { vertexColorNode, tangentNode }),
  };
};

const cutByHardware = (item: SceneDrawItem, clipping: ClipPlanes): SceneDrawItem =>
  Option.match(hardwareCutOf(clipping), {
    onNone: () => item,
    onSome: ({ left, clipDistanceNode, clipDistanceTailNode }) => {
      const hooks = { clipNode: clipNodeOf(left), clipDistanceNode, clipDistanceTailNode };
      return { ...item, clipping: left, material: withHooks(item.material, hooks) };
    },
  });

const coverClip = (item: SceneDrawItem): SceneDrawItem => {
  const coverageNode = Option.some(COVERAGE);
  if (Predicate.isUndefined(item.clipping)) {
    return { ...item, material: withHooks(item.material, { coverageNode }) };
  }
  const clipAlphaNode = clipAlphaNodeOf(item.clipping);
  const hooks = { coverageNode, clipAlphaNode, clipNode: Option.none() };
  return { ...item, material: withHooks(item.material, hooks) };
};

export const coveredDraw =
  (cutsInHardware: boolean) =>
  (item: SceneDrawItem): SceneDrawItem => {
    let cut = item;
    if (cutsInHardware && Predicate.isNotUndefined(item.clipping)) {
      cut = cutByHardware(item, item.clipping);
    }
    if (!item.material.alphaToCoverage) {
      return cut;
    }
    return coverClip(cut);
  };
