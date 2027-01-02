import { NOTHING } from "@effect-three/numbers";
import { tslDiscard, tslIf } from "@effect-three/tsl/tsl";
import { Array as EffArray, Option } from "effect";

import {
  emitNodeBlock,
  inlineColorHook,
  inlineHook,
  sampleMap,
  surfaceInput,
} from "#/renderer/surface-nodes/index.ts";
import type { SurfaceNode } from "#/renderer/surface-nodes/index.ts";
import type { MaterialDescriptor } from "#/types.ts";

import { declareAliases } from "./stage-aliases.ts";

const paintedAlpha = ({ hooks }: MaterialDescriptor): Option.Option<SurfaceNode> =>
  hooks.colorNode.pipe(
    Option.map(inlineColorHook),
    Option.filter((color) => color.type === "vec4"),
    Option.map((color) => color.ww),
  );

const mapAlpha = (material: MaterialDescriptor): Option.Option<SurfaceNode> =>
  Option.map(sampleMap(material, "map"), (texel) => texel.ww);

const veilAlpha = (material: MaterialDescriptor): Option.Option<SurfaceNode> =>
  Option.map(sampleMap(material, "alphaMap"), (texel) => texel.x);

const multiplyAlpha = (
  left: Option.Option<SurfaceNode>,
  right: Option.Option<SurfaceNode>,
): Option.Option<SurfaceNode> => {
  if (Option.isNone(left)) {
    return right;
  }
  return Option.match(right, {
    onNone: () => left,
    onSome: (factor) => Option.some(left.value.mul(factor)),
  });
};

const castAlpha = (material: MaterialDescriptor): Option.Option<SurfaceNode> => {
  const painted = multiplyAlpha(paintedAlpha(material), mapAlpha(material));
  return multiplyAlpha(painted, veilAlpha(material));
};

const cutByAlpha = (material: MaterialDescriptor): void => {
  if (material.alphaTest <= NOTHING) {
    return;
  }
  const alpha = castAlpha(material);
  if (Option.isSome(alpha)) {
    tslIf(alpha.value.lessThanEqual(surfaceInput("alphaTest")), tslDiscard);
  }
};

export const shadowFragLines = (
  material: MaterialDescriptor,
  dialect: Parameters<typeof declareAliases>[1],
): readonly string[] => {
  const { hooks } = material;
  const written = emitNodeBlock(dialect, "cast", () => {
    const mask = Option.orElse(hooks.maskShadowNode, () => hooks.maskNode);
    if (Option.isSome(hooks.clipNode)) {
      tslIf(inlineHook(hooks.clipNode.value, "bool").not(), tslDiscard);
    }
    if (Option.isSome(mask)) {
      tslIf(inlineHook(mask.value, "bool").not(), tslDiscard);
    }
    if (Option.isSome(hooks.castShadowNode)) {
      inlineHook(hooks.castShadowNode.value, "vec4").toVar("castShadow");
    }
    cutByAlpha(material);
  });
  const corpus = EffArray.join(written, "\n");
  return [
    ...declareAliases({ stage: "fragment", side: material.side, material }, dialect, corpus),
    ...written,
  ];
};
