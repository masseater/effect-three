import { Option, Predicate } from "effect";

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

type BlendSource = Pick<
  MaterialDescriptor,
  | "blending"
  | "premultipliedAlpha"
  | "blendSrc"
  | "blendDst"
  | "blendEquation"
  | "blendSrcAlpha"
  | "blendDstAlpha"
  | "blendEquationAlpha"
>;

const customBlend = (material: BlendSource): MaterialBlend => ({
  color: [material.blendSrc, material.blendDst, material.blendEquation],
  alpha: [material.blendSrcAlpha, material.blendDstAlpha, material.blendEquationAlpha],
});

const replacesBehind = ({ transparent, blending }: MaterialDescriptor): boolean =>
  !transparent && blending === "normal";

const resolveBlend = (material: BlendSource): Option.Option<MaterialBlend> => {
  const { blending } = material;
  if (blending === "none") {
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

export const resolveMaterialBlend = (
  material: MaterialDescriptor,
): Option.Option<MaterialBlend> => {
  if (replacesBehind(material)) {
    return Option.none();
  }
  return resolveBlend(material);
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
  if (Predicate.isString(blendMode)) {
    return Option.some(PRESETS[blendMode]);
  }
  return resolveBlend(blendMode);
};
