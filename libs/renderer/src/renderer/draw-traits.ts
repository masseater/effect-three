import { ONE, TWO, ZERO } from "@effect-three/core/numbers";
import { vec3Cross, vec3Dot } from "@effect-three/math/math";
import { tslAttribute, tslVec4 } from "@effect-three/tsl/tsl";
import { Array as EffArray, Option, Predicate } from "effect";

import type { BufferGeometry, MaterialDescriptor, TslHookInput, Vec3 } from "#/types.ts";

import type { SceneDrawItem } from "./scene-collect-helpers.ts";

/** @hime5 effect-three.renderer.draw-traits.attribute-names */
const ATTRIBUTE_NAMES = {
  color: "color",
  instanceColor: "tslInstanceColor",
  tangent: "tangent",
} as const;

/** @hime5 effect-three.renderer.draw-traits.vertex-color */
const VERTEX_COLOR: TslHookInput = tslAttribute(ATTRIBUTE_NAMES.color, "vec4");

/** @hime5 effect-three.renderer.draw-traits.instance-color */
const INSTANCE_COLOR = tslVec4(tslAttribute(ATTRIBUTE_NAMES.instanceColor, "vec3"), ONE);

/** @hime5 effect-three.renderer.draw-traits.both-colors */
const BOTH_COLORS: TslHookInput = tslAttribute(ATTRIBUTE_NAMES.color, "vec4").mul(INSTANCE_COLOR);

/** @hime5 effect-three.renderer.draw-traits.tangent */
const TANGENT: TslHookInput = tslAttribute(ATTRIBUTE_NAMES.tangent, "vec4");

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

export const dressDraw = (item: SceneDrawItem): SceneDrawItem => {
  const vertexColorNode = colorNodeOf(item);
  const tangentNode = Option.liftPredicate(TANGENT, () =>
    hasAttribute(item.geometry, ATTRIBUTE_NAMES.tangent),
  );
  if (EffArray.getSomes([vertexColorNode, tangentNode]).length === ZERO) {
    return item;
  }
  return {
    ...withInstanceColor(item),
    material: withHooks(item.material, { vertexColorNode, tangentNode }),
  };
};

const columnOf = ({ modelMatrix }: SceneDrawItem, index: number): Vec3 => {
  const start = index * (TWO + TWO);
  return {
    x: modelMatrix[start] ?? ZERO,
    y: modelMatrix[start + ONE] ?? ZERO,
    zz: modelMatrix[start + TWO] ?? ZERO,
  };
};

export const isMirrored = (item: SceneDrawItem): boolean => {
  const turned = vec3Cross(columnOf(item, ZERO), columnOf(item, ONE));
  return item.objectKind !== "sprite" && vec3Dot(turned, columnOf(item, TWO)) < ZERO;
};
