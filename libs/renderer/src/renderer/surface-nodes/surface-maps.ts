import { NOTHING, TWICE, WHOLE } from "@effect-three/numbers";
import {
  tslExpr,
  tslFloat,
  tslTexture,
  tslTextureUv,
  tslVarying,
  tslVec2,
  tslVec3,
} from "@effect-three/tsl/tsl";
import { Array as EffArray, Option, Predicate } from "effect";

import { environmentSource } from "#/renderer/frame-state/index.ts";
import { isTslHookValue } from "#/renderer/material-hooks/index.ts";
import { isTransmissive } from "#/renderer/material-transparency.ts";
import type { MaterialDescriptor } from "#/types.ts";

import { placedVaryings } from "./placed-varyings.ts";
import { inlineColorHook, inlineHook, local, surfaceInput, vertexInput } from "./surface-nodes.ts";
import type { SurfaceNode, TslHookInput } from "./surface-nodes.ts";
import { modelScale, sampleBehind } from "./transmission-source.ts";

type MaterialHooks = MaterialDescriptor["hooks"];

/** @hime5 effect-three.renderer.surface-maps.fragment-maps */
const FRAGMENT_MAPS = [
  "map",
  "alphaMap",
  "aoMap",
  "lightMap",
  "bumpMap",
  "normalMap",
  "emissiveMap",
  "specularMap",
  "roughnessMap",
  "metalnessMap",
  "clearcoatMap",
  "clearcoatRoughnessMap",
  "clearcoatNormalMap",
  "sheenColorMap",
  "sheenRoughnessMap",
  "iridescenceMap",
  "iridescenceThicknessMap",
  "specularIntensityMap",
  "specularColorMap",
  "anisotropyMap",
  "diffuseRoughnessMap",
  "transmissionMap",
  "thicknessMap",
  "gradientMap",
  "matcap",
] as const satisfies readonly (keyof MaterialDescriptor)[];

type SurfaceMapName = (typeof FRAGMENT_MAPS)[number];

export const sampleMap = (
  material: MaterialDescriptor,
  name: SurfaceMapName,
  coord?: SurfaceNode,
): Option.Option<SurfaceNode> =>
  Option.fromUndefinedOr(material[name]).pipe(
    Option.map((texture) => {
      if (Predicate.isUndefined(coord)) {
        return tslExpr(tslTexture(texture));
      }
      const place = tslTextureUv(texture, tslVec2(coord));
      return tslExpr(tslTexture(texture, place));
    }),
  );

/** @hime5 effect-three.renderer.surface-maps.normal-columns */
const NORMAL_COLUMNS = { first: 0, second: 1, third: 2 } as const;

const normalAxis = (name: keyof typeof NORMAL_COLUMNS): SurfaceNode => {
  const column = vertexInput("normalMatrix").element(NORMAL_COLUMNS[name]);
  return tslExpr(tslVarying(tslVec3(column), `v_normalMatrix_${name}`));
};

export const rotateByModel = (vec: SurfaceNode): SurfaceNode =>
  normalAxis("first")
    .mul(vec.x)
    .add(normalAxis("second").mul(vec.y))
    .add(normalAxis("third").mul(vec.zz));

export const usesObjectNormal = (material: MaterialDescriptor): boolean =>
  Predicate.isNotUndefined(material.normalMap) && material.normalMapType === "object-space";

const placementNodes = (material: MaterialDescriptor): readonly Option.Option<TslHookInput>[] => {
  const nodes: Option.Option<TslHookInput>[] = [];
  if (usesObjectNormal(material)) {
    const turned = rotateByModel(tslVec3(WHOLE));
    nodes.push(Option.some(turned));
  }
  nodes.push(...EffArray.map(Option.some<SurfaceNode>)(placedVaryings(material)));
  return nodes;
};

const behindNodes = (material: MaterialDescriptor): readonly Option.Option<TslHookInput>[] => {
  if (!isTransmissive(material)) {
    return [];
  }
  const behind = sampleBehind(material, tslVec2(WHOLE), WHOLE);
  return [Option.some(modelScale()), Option.some(behind)];
};

export const surfaceMapNodes = (
  material: MaterialDescriptor,
): readonly Option.Option<TslHookInput>[] => [
  ...EffArray.map((name: SurfaceMapName) => sampleMap(material, name))(FRAGMENT_MAPS),
  ...placementNodes(material),
  ...behindNodes(material),
];

export const displacementNode = ({
  displacementMap,
}: MaterialDescriptor): Option.Option<SurfaceNode> =>
  Option.fromUndefinedOr(displacementMap).pipe(
    Option.map((texture) => {
      const place = tslTextureUv(texture);
      return tslExpr(tslTexture(texture, place, NOTHING));
    }),
  );

export const layerHookSlots = (
  material: MaterialDescriptor,
): readonly Option.Option<TslHookInput>[] => {
  const { hooks } = material;
  return [
    hooks.clipNode,
    hooks.clipAlphaNode,
    hooks.coverageNode,
    hooks.specularNode,
    hooks.shininessNode,
    hooks.alphaTestNode,
    hooks.lightMapNode,
    hooks.diffuseRoughnessNode,
    hooks.retroreflectivityNode,
    hooks.clearcoatNormalNode,
    hooks.sheenNode,
    hooks.sheenRoughnessNode,
    hooks.iridescenceNode,
    hooks.iridescenceIorNode,
    hooks.iridescenceThicknessNode,
    hooks.specularIntensityNode,
    hooks.specularColorNode,
    hooks.iorNode,
    hooks.anisotropyNode,
    hooks.transmissionNode,
    hooks.thicknessNode,
    hooks.attenuationDistanceNode,
    hooks.attenuationColorNode,
    hooks.dispersionNode,
    environmentSource(material).node,
    hooks.rotationNode,
    hooks.scaleNode,
    hooks.sizeNode,
    hooks.offsetNode,
    hooks.dashScaleNode,
    hooks.dashSizeNode,
    hooks.gapSizeNode,
    hooks.vertexColorNode,
    hooks.depthNode,
    hooks.finishNode,
  ];
};

/** @hime5 effect-three.renderer.surface-maps.source */
interface ValueSource {
  readonly hook: keyof MaterialHooks;
  readonly map?: SurfaceMapName;
  readonly read?: (texel: SurfaceNode) => SurfaceNode;
}

const readColor = (texel: SurfaceNode): SurfaceNode => texel.xyz;

const readAlpha = (texel: SurfaceNode): SurfaceNode => texel.ww;

const readRed = (texel: SurfaceNode): SurfaceNode => texel.x;

const readGreen = (texel: SurfaceNode): SurfaceNode => texel.y;

const readBlue = (texel: SurfaceNode): SurfaceNode => texel.zz;

/** @hime5 effect-three.renderer.surface-maps.sources */
const SOURCES = {
  opacity: { hook: "opacityNode", map: "alphaMap", read: readRed },
  alphaTest: { hook: "alphaTestNode" },
  roughness: { hook: "roughnessNode", map: "roughnessMap", read: readGreen },
  metalness: { hook: "metalnessNode", map: "metalnessMap", read: readBlue },
  emissive: { hook: "emissiveNode", map: "emissiveMap", read: readColor },
  clearcoat: { hook: "clearcoatNode", map: "clearcoatMap", read: readRed },
  clearcoatRoughness: {
    hook: "clearcoatRoughnessNode",
    map: "clearcoatRoughnessMap",
    read: readGreen,
  },
  diffuseRoughness: { hook: "diffuseRoughnessNode", map: "diffuseRoughnessMap", read: readRed },
  retroreflectivity: { hook: "retroreflectivityNode" },
  sheen: { hook: "sheenNode", map: "sheenColorMap", read: readColor },
  sheenRoughness: { hook: "sheenRoughnessNode", map: "sheenRoughnessMap", read: readAlpha },
  iridescence: { hook: "iridescenceNode" },
  iridescenceIor: { hook: "iridescenceIorNode" },
  specularIntensity: {
    hook: "specularIntensityNode",
    map: "specularIntensityMap",
    read: readAlpha,
  },
  specularColor: { hook: "specularColorNode", map: "specularColorMap", read: readColor },
  ior: { hook: "iorNode" },
  transmission: { hook: "transmissionNode", map: "transmissionMap", read: readRed },
  thickness: { hook: "thicknessNode", map: "thicknessMap", read: readGreen },
  attenuationDistance: { hook: "attenuationDistanceNode" },
  attenuationColor: { hook: "attenuationColorNode" },
  dispersion: { hook: "dispersionNode" },
  specular: { hook: "specularNode" },
  shininess: { hook: "shininessNode" },
} as const satisfies Readonly<Record<string, ValueSource>>;

const shapeOf = (node: SurfaceNode): "float" | "vec3" => {
  if (node.type === "vec3") {
    return "vec3";
  }
  return "float";
};

const scaledByMap = (
  material: MaterialDescriptor,
  base: SurfaceNode,
  { map, read = readRed }: ValueSource,
): SurfaceNode => {
  if (Predicate.isUndefined(map)) {
    return base;
  }
  return Option.match(sampleMap(material, map), {
    onNone: () => base,
    onSome: (texel) => base.mul(read(texel)),
  });
};

const fromHook = (hooks: MaterialHooks, name: keyof MaterialHooks): Option.Option<TslHookInput> =>
  hooks[name].pipe(Option.filter(isTslHookValue));

export const surfaceValue = (
  material: MaterialDescriptor,
  name: keyof typeof SOURCES,
): SurfaceNode => {
  const source: ValueSource = SOURCES[name];
  const base = surfaceInput(name);
  return Option.match(fromHook(material.hooks, source.hook), {
    onNone: () => scaledByMap(material, base, source),
    onSome: (hook) => inlineHook(hook, shapeOf(base)),
  });
};

export const occlusionValue = (material: MaterialDescriptor): SurfaceNode => {
  if (Option.isSome(material.hooks.aoNode)) {
    return inlineHook(material.hooks.aoNode.value, "float");
  }
  return Option.match(sampleMap(material, "aoMap"), {
    onNone: () => tslFloat(WHOLE),
    onSome: (texel) => texel.x.sub(WHOLE).mul(surfaceInput("aoMapIntensity")).add(WHOLE),
  });
};

export const lightMapValue = (material: MaterialDescriptor): Option.Option<SurfaceNode> => {
  const { lightMapNode } = material.hooks;
  if (Option.isSome(lightMapNode)) {
    return Option.some(inlineHook(lightMapNode.value, "vec3"));
  }
  return sampleMap(material, "lightMap").pipe(
    Option.map((texel) => texel.xyz.mul(surfaceInput("lightMapIntensity"))),
  );
};

export const specularStrength = (material: MaterialDescriptor): SurfaceNode =>
  sampleMap(material, "specularMap").pipe(
    Option.map(readRed),
    Option.getOrElse(() => tslFloat(WHOLE)),
  );

export const filmThickness = (material: MaterialDescriptor): SurfaceNode => {
  const hook = material.hooks.iridescenceThicknessNode;
  const most = surfaceInput("iridescenceThickness");
  if (Option.isSome(hook)) {
    return inlineHook(hook.value, "float");
  }
  return Option.match(sampleMap(material, "iridescenceThicknessMap"), {
    onNone: () => most,
    onSome: (texel) => {
      const least = surfaceInput("iridescenceThicknessMinimum");
      return most.sub(least).mul(texel.y).add(least);
    },
  });
};

export const anisotropyValue = (material: MaterialDescriptor): SurfaceNode => {
  const { anisotropyNode } = material.hooks;
  const turn = surfaceInput("anisotropy");
  if (Option.isSome(anisotropyNode)) {
    return tslExpr(tslVec2(inlineColorHook(anisotropyNode.value)));
  }
  return Option.match(sampleMap(material, "anisotropyMap"), {
    onNone: () => turn,
    onSome: (texel) => {
      const polar = local(texel);
      const toward = local(polar.xy.mul(TWICE).sub(WHOLE).normalize().mul(polar.zz));
      const along = turn.x.mul(toward.x).sub(turn.y.mul(toward.y));
      const across = turn.y.mul(toward.x).add(turn.x.mul(toward.y));
      return tslExpr(tslVec2(along, across));
    },
  });
};
