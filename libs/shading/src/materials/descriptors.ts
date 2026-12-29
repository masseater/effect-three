import { ONE, ZERO } from "@effect-three/core/numbers";
import { Option } from "effect";

import type { BlendingMode, MaterialKind, MaterialSide, RgbColor } from "#/types.ts";

/** @hime5 effect-three.materials.descriptors.node-hooks */
export interface NodeMaterialHooks {
  readonly positionNode: Option.Option<string>;
  readonly colorNode: Option.Option<string>;
  readonly normalNode: Option.Option<string>;
  readonly roughnessNode: Option.Option<string>;
  readonly metalnessNode: Option.Option<string>;
  readonly emissiveNode: Option.Option<string>;
  readonly opacityNode: Option.Option<string>;
  readonly vertexNode: Option.Option<string>;
  readonly fragmentNode: Option.Option<string>;
  readonly castShadowNode: Option.Option<string>;
  readonly backdropNode: Option.Option<string>;
  readonly backdropAlphaNode: Option.Option<string>;
}

/** @hime5 effect-three.materials.descriptors.material */
export interface MaterialDescriptor {
  readonly id: string;
  readonly kind: MaterialKind;
  readonly color: RgbColor;
  readonly emissive: RgbColor;
  readonly emissiveIntensity: number;
  readonly opacity: number;
  readonly transparent: boolean;
  readonly alphaTest: number;
  readonly side: MaterialSide;
  readonly blending: BlendingMode;
  readonly depthWrite: boolean;
  readonly depthTest: boolean;
  readonly wireframe: boolean;
  readonly roughness: number;
  readonly metalness: number;
  readonly clearcoat: number;
  readonly clearcoatRoughness: number;
  readonly sheen: number;
  readonly sheenRoughness: number;
  readonly iridescence: number;
  readonly iridescenceIor: number;
  readonly transmission: number;
  readonly thickness: number;
  readonly ior: number;
  readonly anisotropy: number;
  readonly anisotropyRotation: number;
  readonly hooks: NodeMaterialHooks;
}

/** @hime5 effect-three.materials.descriptors.default-ior */
const DEFAULT_IOR = 1.5;

/** @hime5 effect-three.materials.descriptors.default-iridescence-ior */
const DEFAULT_IRIDESCENCE_IOR = 1.3;

/** @hime5 effect-three.materials.descriptors.default-sheen-roughness */
const DEFAULT_SHEEN_ROUGHNESS = 1;

/** @hime5 effect-three.materials.descriptors.white */
const WHITE: RgbColor = { red: ONE, green: ONE, blue: ONE };

/** @hime5 effect-three.materials.descriptors.black */
const BLACK: RgbColor = { red: ZERO, green: ZERO, blue: ZERO };

const emptyHooks = (): NodeMaterialHooks => ({
  positionNode: Option.none(),
  colorNode: Option.none(),
  normalNode: Option.none(),
  roughnessNode: Option.none(),
  metalnessNode: Option.none(),
  emissiveNode: Option.none(),
  opacityNode: Option.none(),
  vertexNode: Option.none(),
  fragmentNode: Option.none(),
  castShadowNode: Option.none(),
  backdropNode: Option.none(),
  backdropAlphaNode: Option.none(),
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
  emissiveIntensity: options.emissiveIntensity ?? ONE,
  opacity: options.opacity ?? ONE,
  transparent: options.transparent ?? false,
  alphaTest: options.alphaTest ?? ZERO,
});

const stateDefaults = (
  options: Partial<MaterialDescriptor>,
): Pick<
  MaterialDescriptor,
  "side" | "blending" | "depthWrite" | "depthTest" | "wireframe" | "roughness" | "metalness"
> => ({
  side: options.side ?? "front",
  blending: options.blending ?? "normal",
  depthWrite: options.depthWrite ?? true,
  depthTest: options.depthTest ?? true,
  wireframe: options.wireframe ?? false,
  roughness: options.roughness ?? ONE,
  metalness: options.metalness ?? ZERO,
});

const coatAndSheenDefaults = (
  options: Partial<MaterialDescriptor>,
): Pick<
  MaterialDescriptor,
  "clearcoat" | "clearcoatRoughness" | "sheen" | "sheenRoughness" | "iridescence" | "iridescenceIor"
> => ({
  clearcoat: options.clearcoat ?? ZERO,
  clearcoatRoughness: options.clearcoatRoughness ?? ZERO,
  sheen: options.sheen ?? ZERO,
  sheenRoughness: options.sheenRoughness ?? DEFAULT_SHEEN_ROUGHNESS,
  iridescence: options.iridescence ?? ZERO,
  iridescenceIor: options.iridescenceIor ?? DEFAULT_IRIDESCENCE_IOR,
});

const opticalDefaults = (
  options: Partial<MaterialDescriptor>,
): Pick<
  MaterialDescriptor,
  "transmission" | "thickness" | "ior" | "anisotropy" | "anisotropyRotation" | "hooks"
> => ({
  transmission: options.transmission ?? ZERO,
  thickness: options.thickness ?? ZERO,
  ior: options.ior ?? DEFAULT_IOR,
  anisotropy: options.anisotropy ?? ZERO,
  anisotropyRotation: options.anisotropyRotation ?? ZERO,
  hooks: options.hooks ?? emptyHooks(),
});

const makeMaterial = (
  kind: MaterialKind,
  options: Partial<MaterialDescriptor> = {},
): MaterialDescriptor => ({
  ...surfaceDefaults(kind, options),
  ...stateDefaults(options),
  ...coatAndSheenDefaults(options),
  ...opticalDefaults(options),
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
  makeMaterial("depth", options);

export const matcapMaterial = (options: Partial<MaterialDescriptor> = {}): MaterialDescriptor =>
  makeMaterial("matcap", options);

export const shadowMaterial = (options: Partial<MaterialDescriptor> = {}): MaterialDescriptor =>
  makeMaterial("shadow", { transparent: true, ...options });

export const spriteMaterial = (options: Partial<MaterialDescriptor> = {}): MaterialDescriptor =>
  makeMaterial("sprite", options);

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
