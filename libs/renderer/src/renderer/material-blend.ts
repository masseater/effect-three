import { ZERO } from "@effect-three/core/numbers";
import { Option } from "effect";

import type {
  BlendEquationMode,
  BlendFactorMode,
  MaterialDescriptor,
  MrtAttachmentSpec,
} from "#/types.ts";

/** @hime5 effect-three.renderer.material-blend.part */
type BlendPart = readonly [
  src: BlendFactorMode,
  dst: BlendFactorMode,
  equation?: BlendEquationMode | undefined,
];

export {
  resolveGpuBlendFactor,
  resolveGpuBlendOperation,
  resolveGpuTextureFormat,
} from "./texture-formats.ts";

/** @hime5 effect-three.renderer.material-blend.spec */
export interface MaterialBlend {
  readonly color: BlendPart;
  readonly alpha: BlendPart;
}

/** @hime5 effect-three.renderer.material-blend.presets-shape */
type PresetBlends = Readonly<
  Record<Exclude<MaterialDescriptor["blending"], "none" | "custom">, MaterialBlend>
>;

/** @hime5 effect-three.renderer.material-blend.keep-alpha */
const KEEP_ALPHA: BlendPart = ["zero", "one"];

/** @hime5 effect-three.renderer.material-blend.cover-alpha */
const COVER_ALPHA: BlendPart = ["one", "one-minus-src-alpha"];

/** @hime5 effect-three.renderer.material-blend.presets */
const PRESETS: PresetBlends = {
  normal: { color: ["src-alpha", "one-minus-src-alpha"], alpha: COVER_ALPHA },
  additive: { color: ["src-alpha", "one"], alpha: ["one", "one"] },
  subtractive: { color: ["zero", "one-minus-src-color"], alpha: KEEP_ALPHA },
  multiply: { color: ["dst-color", "one-minus-src-alpha"], alpha: KEEP_ALPHA },
};

/** @hime5 effect-three.renderer.material-blend.premultiplied-presets */
const PREMULTIPLIED_PRESETS: PresetBlends = {
  ...PRESETS,
  normal: { color: COVER_ALPHA, alpha: COVER_ALPHA },
  additive: { color: ["one", "one"], alpha: ["one", "one"] },
};

const customBlend = (material: MaterialDescriptor): MaterialBlend => ({
  color: [material.blendSrc, material.blendDst, material.blendEquation],
  alpha: [material.blendSrcAlpha, material.blendDstAlpha, material.blendEquationAlpha],
});

export const isTransmissive = ({ kind, transmission, hooks }: MaterialDescriptor): boolean =>
  kind === "physical" && (transmission > ZERO || Option.isSome(hooks.transmissionNode));

export const isOpaqueMaterial = (material: MaterialDescriptor): boolean =>
  !material.transparent && material.blending === "normal";

export const resolveMaterialBlend = (
  material: MaterialDescriptor,
): Option.Option<MaterialBlend> => {
  const { blending } = material;
  if (blending === "none" || isOpaqueMaterial(material)) {
    return Option.none();
  }
  if (blending === "custom") {
    return Option.some(customBlend(material));
  }
  if (material.premultipliedAlpha) {
    return Option.some(PREMULTIPLIED_PRESETS[blending]);
  }
  return Option.some(PRESETS[blending]);
};

export const resolveAttachmentBlend = (
  attachment: Pick<MrtAttachmentSpec, "blendMode">,
  material: MaterialDescriptor,
): Option.Option<MaterialBlend> => {
  const { blendMode = "material" } = attachment;
  if (blendMode === "none") {
    return Option.none();
  }
  if (blendMode === "material") {
    return resolveMaterialBlend(material);
  }
  return Option.some(PRESETS[blendMode]);
};
