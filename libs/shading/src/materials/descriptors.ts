import { NOTHING, WHOLE } from "@effect-three/numbers";
import { Option } from "effect";

import type {
  DepthFuncMode,
  RgbColor,
  SetupFogHook,
  SetupPositionHook,
  TslHookInput,
  TslMrtHookInput,
} from "#/types.ts";

import type {
  BeforeDrawHook,
  BlendEquationMode,
  BlendFactorMode,
  BlendingMode,
  MaterialKind,
  MaterialSide,
} from "./contract.ts";
import { packLayerHooks } from "./layer-hooks.ts";
import type { LayerNodeHooks } from "./layer-hooks.ts";
import type { LightingModel } from "./lighting-model.ts";
import { mapDefaults, mapLevelDefaults } from "./maps.ts";
import type { MaterialMapLevels, MaterialMaps } from "./maps.ts";
import { rasterDefaults } from "./raster.ts";
import type { MaterialRaster } from "./raster.ts";
import { reflectionDefaults } from "./reflection.ts";
import type { MaterialReflection } from "./reflection.ts";
import { traitDefaults } from "./traits.ts";
import type { MaterialTraits } from "./traits.ts";

/** @hime5 effect-three.materials.descriptors.node-hooks */
export interface NodeMaterialHooks extends LayerNodeHooks {
  readonly positionNode: Option.Option<TslHookInput>;
  readonly vertexNode: Option.Option<TslHookInput>;
  readonly fragmentNode: Option.Option<TslHookInput>;
  readonly colorNode: Option.Option<TslHookInput>;
  readonly opacityNode: Option.Option<TslHookInput>;
  readonly normalNode: Option.Option<TslHookInput>;
  readonly roughnessNode: Option.Option<TslHookInput>;
  readonly metalnessNode: Option.Option<TslHookInput>;
  readonly emissiveNode: Option.Option<TslHookInput>;
  readonly aoNode: Option.Option<TslHookInput>;
  readonly clearcoatNode: Option.Option<TslHookInput>;
  readonly clearcoatRoughnessNode: Option.Option<TslHookInput>;
  readonly outputNode: Option.Option<TslHookInput>;
  readonly mrtNode: Option.Option<TslMrtHookInput>;
  readonly maskNode: Option.Option<TslHookInput>;
  readonly maskShadowNode: Option.Option<TslHookInput>;
  readonly castShadowPositionNode: Option.Option<TslHookInput>;
  readonly castShadowNode: Option.Option<TslHookInput>;
  readonly backdropNode: Option.Option<TslHookInput>;
  readonly backdropAlphaNode: Option.Option<TslHookInput>;
  readonly setupPosition: Option.Option<SetupPositionHook>;
  readonly setupPositionView: Option.Option<SetupPositionHook>;
  readonly setupFog: Option.Option<SetupFogHook>;
  readonly onBeforeDraw: Option.Option<BeforeDrawHook>;
  readonly lightingModel: Option.Option<LightingModel>;
}

/** @hime5 effect-three.materials.descriptors.material */
export interface MaterialDescriptor
  extends MaterialMaps, MaterialMapLevels, MaterialReflection, MaterialRaster, MaterialTraits {
  readonly id: string;
  readonly kind: MaterialKind;
  readonly color: RgbColor;
  readonly emissive: RgbColor;
  readonly emissiveIntensity: number;
  readonly opacity: number;
  readonly transparent: boolean;
  readonly alphaTest: number;
  readonly alphaHash: boolean;
  readonly alphaToCoverage: boolean;
  readonly vertexColors: boolean;
  readonly side: MaterialSide;
  readonly shadowSide: MaterialSide | undefined;
  readonly blending: BlendingMode;
  readonly blendEquation: BlendEquationMode;
  readonly blendSrc: BlendFactorMode;
  readonly blendDst: BlendFactorMode;
  readonly blendEquationAlpha: BlendEquationMode;
  readonly blendSrcAlpha: BlendFactorMode;
  readonly blendDstAlpha: BlendFactorMode;
  readonly depthWrite: boolean;
  readonly depthTest: boolean;
  readonly depthFunc: DepthFuncMode;
  readonly depthPacking: "basic" | "rg" | "rgb" | "rgba";
  readonly wireframe: boolean;
  readonly fog: boolean;
  readonly toneMapped: boolean;
  readonly forceSinglePass: boolean;
  readonly polygonOffset: boolean;
  readonly polygonOffsetFactor: number;
  readonly polygonOffsetUnits: number;
  readonly premultipliedAlpha: boolean;
  readonly roughness: number;
  readonly metalness: number;
  readonly clearcoat: number;
  readonly clearcoatRoughness: number;
  readonly flatShading: boolean;
  readonly specularColor: RgbColor;
  readonly specularIntensity: number;
  readonly shininess: number;
  readonly diffuseRoughness: number;
  readonly retroreflectivity: number;
  readonly sheen: number;
  readonly sheenColor: RgbColor;
  readonly sheenRoughness: number;
  readonly iridescence: number;
  readonly iridescenceIor: number;
  readonly iridescenceThickness: number;
  readonly transmission: number;
  readonly thickness: number;
  readonly attenuationDistance: number;
  readonly attenuationColor: RgbColor;
  readonly dispersion: number;
  readonly ior: number;
  readonly anisotropy: number;
  readonly anisotropyRotation: number;
  readonly hooks: NodeMaterialHooks;
}

/** @hime5 effect-three.materials.descriptors.default-ior */
const DEFAULT_IOR = 1.5;

/** @hime5 effect-three.materials.descriptors.default-iridescence-ior */
const DEFAULT_IRIDESCENCE_IOR = 1.3;

/** @hime5 effect-three.materials.descriptors.default-iridescence-thickness */
const DEFAULT_IRIDESCENCE_THICKNESS = 400;

/** @hime5 effect-three.materials.descriptors.default-shininess */
const DEFAULT_SHININESS = 30;

/** @hime5 effect-three.materials.descriptors.phong-specular */
const PHONG_SPECULAR_LINEAR = 0.0056053916;

/** @hime5 effect-three.materials.descriptors.default-sheen-roughness */
const DEFAULT_SHEEN_ROUGHNESS = 1;

/** @hime5 effect-three.materials.descriptors.white */
const WHITE: RgbColor = { red: 1, green: 1, blue: 1 };

/** @hime5 effect-three.materials.descriptors.black */
const BLACK: RgbColor = { red: 0, green: 0, blue: 0 };

const defaultSpecularColor = (kind: MaterialKind): RgbColor => {
  if (kind === "phong") {
    return {
      red: PHONG_SPECULAR_LINEAR,
      green: PHONG_SPECULAR_LINEAR,
      blue: PHONG_SPECULAR_LINEAR,
    };
  }
  return WHITE;
};

const emptyNodeHooks = (): NodeMaterialHooks => ({
  positionNode: Option.none(),
  vertexNode: Option.none(),
  fragmentNode: Option.none(),
  colorNode: Option.none(),
  opacityNode: Option.none(),
  normalNode: Option.none(),
  roughnessNode: Option.none(),
  metalnessNode: Option.none(),
  emissiveNode: Option.none(),
  aoNode: Option.none(),
  clearcoatNode: Option.none(),
  clearcoatRoughnessNode: Option.none(),
  outputNode: Option.none(),
  mrtNode: Option.none(),
  maskNode: Option.none(),
  maskShadowNode: Option.none(),
  castShadowPositionNode: Option.none(),
  castShadowNode: Option.none(),
  backdropNode: Option.none(),
  backdropAlphaNode: Option.none(),
  setupPosition: Option.none(),
  setupPositionView: Option.none(),
  setupFog: Option.none(),
  onBeforeDraw: Option.none(),
  lightingModel: Option.none(),
  ...packLayerHooks({}),
});

const surfaceDefaults = (
  kind: MaterialKind,
  options: Partial<MaterialDescriptor>,
): Pick<
  MaterialDescriptor,
  | "id"
  | "kind"
  | "color"
  | "emissive"
  | "emissiveIntensity"
  | "opacity"
  | "transparent"
  | "alphaTest"
> => ({
  id: options.id ?? `${kind}-material`,
  kind,
  color: options.color ?? WHITE,
  emissive: options.emissive ?? BLACK,
  emissiveIntensity: options.emissiveIntensity ?? WHOLE,
  opacity: options.opacity ?? WHOLE,
  transparent: options.transparent ?? false,
  alphaTest: options.alphaTest ?? NOTHING,
});

const grainDefaults = ({
  alphaHash = false,
  alphaToCoverage = false,
  vertexColors = false,
}: Partial<MaterialDescriptor>): Pick<
  MaterialDescriptor,
  "alphaHash" | "alphaToCoverage" | "vertexColors"
> => ({
  alphaHash,
  alphaToCoverage,
  vertexColors,
});

const blendDefaults = (
  options: Partial<MaterialDescriptor>,
): Pick<
  MaterialDescriptor,
  | "blending"
  | "blendEquation"
  | "blendSrc"
  | "blendDst"
  | "blendEquationAlpha"
  | "blendSrcAlpha"
  | "blendDstAlpha"
> => {
  const {
    blending = "normal",
    blendEquation = "add",
    blendSrc = "src-alpha",
    blendDst = "one-minus-src-alpha",
    blendEquationAlpha = blendEquation,
    blendSrcAlpha = blendSrc,
    blendDstAlpha = blendDst,
  } = options;
  return {
    blending,
    blendEquation,
    blendSrc,
    blendDst,
    blendEquationAlpha,
    blendSrcAlpha,
    blendDstAlpha,
  };
};

const depthStateDefaults = (
  options: Partial<MaterialDescriptor>,
): Pick<
  MaterialDescriptor,
  "side" | "shadowSide" | "depthWrite" | "depthTest" | "depthFunc" | "depthPacking" | "wireframe"
> => ({
  side: options.side ?? "front",
  shadowSide: options.shadowSide,
  depthWrite: options.depthWrite ?? true,
  depthTest: options.depthTest ?? true,
  depthFunc: options.depthFunc ?? "less-equal",
  depthPacking: options.depthPacking ?? "basic",
  wireframe: options.wireframe ?? false,
});

const pbrBaseDefaults = (
  options: Partial<MaterialDescriptor>,
): Pick<MaterialDescriptor, "roughness" | "metalness"> => ({
  roughness: options.roughness ?? WHOLE,
  metalness: options.metalness ?? NOTHING,
});

const renderFlagDefaults = (
  options: Partial<MaterialDescriptor>,
): Pick<MaterialDescriptor, "fog" | "toneMapped" | "forceSinglePass" | "premultipliedAlpha"> => ({
  fog: options.fog ?? true,
  toneMapped: options.toneMapped ?? true,
  forceSinglePass: options.forceSinglePass ?? false,
  premultipliedAlpha: options.premultipliedAlpha ?? false,
});

const polygonOffsetDefaults = (
  options: Partial<MaterialDescriptor>,
): Pick<MaterialDescriptor, "polygonOffset" | "polygonOffsetFactor" | "polygonOffsetUnits"> => ({
  polygonOffset: options.polygonOffset ?? false,
  polygonOffsetFactor: options.polygonOffsetFactor ?? NOTHING,
  polygonOffsetUnits: options.polygonOffsetUnits ?? NOTHING,
});

const specularDefaults = (
  kind: MaterialKind,
  options: Partial<MaterialDescriptor>,
): Pick<
  MaterialDescriptor,
  | "flatShading"
  | "specularColor"
  | "specularIntensity"
  | "shininess"
  | "diffuseRoughness"
  | "retroreflectivity"
> => ({
  flatShading: options.flatShading ?? false,
  specularColor: options.specularColor ?? defaultSpecularColor(kind),
  specularIntensity: options.specularIntensity ?? WHOLE,
  shininess: options.shininess ?? DEFAULT_SHININESS,
  diffuseRoughness: options.diffuseRoughness ?? NOTHING,
  retroreflectivity: options.retroreflectivity ?? NOTHING,
});

const coatAndSheenDefaults = (
  options: Partial<MaterialDescriptor>,
): Pick<
  MaterialDescriptor,
  | "clearcoat"
  | "clearcoatRoughness"
  | "sheen"
  | "sheenColor"
  | "sheenRoughness"
  | "iridescence"
  | "iridescenceIor"
  | "iridescenceThickness"
> => ({
  clearcoat: options.clearcoat ?? NOTHING,
  clearcoatRoughness: options.clearcoatRoughness ?? NOTHING,
  sheen: options.sheen ?? NOTHING,
  sheenColor: options.sheenColor ?? BLACK,
  sheenRoughness: options.sheenRoughness ?? DEFAULT_SHEEN_ROUGHNESS,
  iridescence: options.iridescence ?? NOTHING,
  iridescenceIor: options.iridescenceIor ?? DEFAULT_IRIDESCENCE_IOR,
  iridescenceThickness: options.iridescenceThickness ?? DEFAULT_IRIDESCENCE_THICKNESS,
});

const volumeDefaults = (
  options: Partial<MaterialDescriptor>,
): Pick<
  MaterialDescriptor,
  "transmission" | "thickness" | "attenuationDistance" | "attenuationColor" | "dispersion"
> => ({
  transmission: options.transmission ?? NOTHING,
  thickness: options.thickness ?? NOTHING,
  attenuationDistance: options.attenuationDistance ?? Number.POSITIVE_INFINITY,
  attenuationColor: options.attenuationColor ?? WHITE,
  dispersion: options.dispersion ?? NOTHING,
});

const opticalDefaults = (
  options: Partial<MaterialDescriptor>,
): Pick<MaterialDescriptor, "ior" | "anisotropy" | "anisotropyRotation" | "hooks"> => ({
  ior: options.ior ?? DEFAULT_IOR,
  anisotropy: options.anisotropy ?? NOTHING,
  anisotropyRotation: options.anisotropyRotation ?? NOTHING,
  hooks: options.hooks ?? emptyNodeHooks(),
});

export const makeMaterial = (
  kind: MaterialKind,
  options: Partial<MaterialDescriptor> = {},
): MaterialDescriptor => ({
  ...surfaceDefaults(kind, options),
  ...grainDefaults(options),
  ...blendDefaults(options),
  ...depthStateDefaults(options),
  ...pbrBaseDefaults(options),
  ...renderFlagDefaults(options),
  ...polygonOffsetDefaults(options),
  ...specularDefaults(kind, options),
  ...coatAndSheenDefaults(options),
  ...volumeDefaults(options),
  ...opticalDefaults(options),
  ...mapDefaults(options),
  ...mapLevelDefaults(options),
  ...reflectionDefaults(options),
  ...rasterDefaults(options),
  ...traitDefaults(options),
});

export const basicMaterial = (options: Partial<MaterialDescriptor> = {}): MaterialDescriptor =>
  makeMaterial("basic", options);

export const lambertMaterial = (options: Partial<MaterialDescriptor> = {}): MaterialDescriptor =>
  makeMaterial("lambert", options);

export const phongMaterial = (options: Partial<MaterialDescriptor> = {}): MaterialDescriptor =>
  makeMaterial("phong", options);

export const toonMaterial = (options: Partial<MaterialDescriptor> = {}): MaterialDescriptor =>
  makeMaterial("toon", options);

export const normalMaterial = (options: Partial<MaterialDescriptor> = {}): MaterialDescriptor =>
  makeMaterial("normal", options);

export const depthMaterial = (options: Partial<MaterialDescriptor> = {}): MaterialDescriptor =>
  makeMaterial("depth", { toneMapped: false, ...options });

export const matcapMaterial = (options: Partial<MaterialDescriptor> = {}): MaterialDescriptor =>
  makeMaterial("matcap", options);

export const shadowMaterial = (options: Partial<MaterialDescriptor> = {}): MaterialDescriptor =>
  makeMaterial("shadow", { transparent: true, color: BLACK, ...options });

export const spriteMaterial = (options: Partial<MaterialDescriptor> = {}): MaterialDescriptor =>
  makeMaterial("sprite", { transparent: true, ...options });

export const pointsMaterial = (options: Partial<MaterialDescriptor> = {}): MaterialDescriptor =>
  makeMaterial("points", options);

export const lineBasicMaterial = (options: Partial<MaterialDescriptor> = {}): MaterialDescriptor =>
  makeMaterial("line-basic", options);

export const lineDashedMaterial = (options: Partial<MaterialDescriptor> = {}): MaterialDescriptor =>
  makeMaterial("line-dashed", options);

export const standardMaterial = (options: Partial<MaterialDescriptor> = {}): MaterialDescriptor =>
  makeMaterial("standard", options);

export const physicalMaterial = (options: Partial<MaterialDescriptor> = {}): MaterialDescriptor =>
  makeMaterial("physical", options);

export const shaderMaterial = (options: Partial<MaterialDescriptor> = {}): MaterialDescriptor =>
  makeMaterial("shader", options);

export const rawShaderMaterial = (options: Partial<MaterialDescriptor> = {}): MaterialDescriptor =>
  makeMaterial("raw-shader", options);

export const nodeMaterial = (options: Partial<MaterialDescriptor> = {}): MaterialDescriptor =>
  makeMaterial("node", options);

export const withNodeHooks = (
  material: MaterialDescriptor,
  hooks: Partial<NodeMaterialHooks>,
): MaterialDescriptor => ({
  ...material,
  hooks: { ...material.hooks, ...hooks },
});

export const cloneMaterial = (material: MaterialDescriptor): MaterialDescriptor => ({
  ...material,
  color: { ...material.color },
  emissive: { ...material.emissive },
  specularColor: { ...material.specularColor },
  sheenColor: { ...material.sheenColor },
  hooks: { ...material.hooks },
});
