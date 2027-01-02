import { Array as EffArray, Option, Predicate, String as EffString } from "effect";

import type { TslHookInput } from "#/renderer/contract.ts";
import type { MaterialDescriptor, MaterialKind } from "#/types.ts";

export type EnvironmentMap = NonNullable<MaterialDescriptor["envMap"]>;

export type EnvironmentTexture = Exclude<EnvironmentMap, Readonly<{ isCube: true }>>;

/** @hime5 effect-three.renderer.material-environment.mirror-kinds */
const MIRROR_KINDS: readonly MaterialKind[] = ["basic", "lambert", "phong"];

/** @hime5 effect-three.renderer.material-environment.lit-kinds */
const LIT_KINDS: readonly MaterialKind[] = ["standard", "physical"];

export const isMirrorKind = (kind: MaterialKind): boolean => EffArray.contains(MIRROR_KINDS, kind);

export const isEnvironmentLit = (kind: MaterialKind): boolean => EffArray.contains(LIT_KINDS, kind);

export const isEnvironmentMap = Predicate.compose(
  Predicate.isObject,
  (value): value is EnvironmentMap & typeof value =>
    ("isCube" in value && "texture" in value) || ("kind" in value && "width" in value),
);

export const environmentTexture = (map: EnvironmentMap): EnvironmentTexture => {
  if ("isCube" in map) {
    return map.texture;
  }
  return map;
};

const mapInNode = (node: TslHookInput): Option.Option<EnvironmentMap> => {
  if (Predicate.isObject(node) && "textureName" in node && "value" in node) {
    return Option.some(node.value).pipe(Option.filter(isEnvironmentMap));
  }
  return Option.none();
};

/** @hime5 effect-three.renderer.material-environment.source */
interface EnvironmentSource {
  readonly map: Option.Option<EnvironmentMap>;
  readonly node: Option.Option<TslHookInput>;
}

export const environmentSource = ({
  envMap,
  hooks,
}: Pick<MaterialDescriptor, "envMap"> & {
  readonly hooks: Pick<MaterialDescriptor["hooks"], "envNode">;
}): EnvironmentSource => {
  const { envNode } = hooks;
  if (Option.isNone(envNode)) {
    return { map: Option.fromUndefinedOr(envMap), node: envNode };
  }
  const map = mapInNode(envNode.value);
  if (Option.isSome(map)) {
    return { map, node: Option.none() };
  }
  return { map, node: envNode };
};

/** @hime5 effect-three.renderer.material-environment.features */
interface EnvironmentFeatures {
  readonly samplesEnvironment: boolean;
  readonly reflects: boolean;
  readonly refracts: boolean;
}

const isRefraction = (map: EnvironmentMap): boolean =>
  EffString.endsWith("refraction")(environmentTexture(map).mapping);

export const environmentFeatures = (material: MaterialDescriptor): EnvironmentFeatures => {
  const { map, node } = environmentSource(material);
  const reflects = isMirrorKind(material.kind) && (Option.isSome(map) || Option.isSome(node));
  const isLit = isEnvironmentLit(material.kind) && Option.isNone(node);
  return {
    samplesEnvironment: isLit || (reflects && Option.isSome(map)),
    reflects,
    refracts: Option.exists(map, isRefraction),
  };
};
