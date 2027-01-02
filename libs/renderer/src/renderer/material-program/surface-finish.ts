import { MIDPOINT, NOTHING, WHOLE } from "@effect-three/numbers";
import { tslVec4 } from "@effect-three/tsl/tsl";
import { Option } from "effect";

import { toneMappedNode } from "#/output-color/index.ts";
import {
  extractMrtNormalHookInput,
  isRawHook,
  resolveFogHookOption,
} from "#/renderer/material-hooks/index.ts";
import {
  inlineColorHook,
  inlineHook,
  namedNode,
  outAlpha,
  shapeNode,
  surfaceInput,
} from "#/renderer/surface-nodes/index.ts";
import type { SurfaceNode } from "#/renderer/surface-nodes/index.ts";

import type { FragCompileContext } from "./material-shader-slots.ts";

const litColor = (): SurfaceNode => namedNode("vec3", "litColor");

const replaceOutput = (value: SurfaceNode, name: string): void => {
  if (value.type !== "vec4") {
    litColor().assign(shapeNode(value, "vec3"));
    return;
  }
  const whole = value.toVar(name);
  litColor().assign(whole.xyz);
  outAlpha().assign(whole.ww);
};

const publishOutput = (): void => {
  namedNode("vec4", "tsl_output").assign(tslVec4(litColor(), outAlpha()));
};

const applyFog = (ctx: FragCompileContext): void => {
  const fog = resolveFogHookOption(ctx.material, ctx.sceneFogNode, ctx.coord);
  if (Option.isSome(fog)) {
    publishOutput();
    replaceOutput(shapeNode(inlineColorHook(fog.value), "vec4"), "fogged");
  }
};

const multiplyByAlpha = (ctx: FragCompileContext): void => {
  if (ctx.material.premultipliedAlpha) {
    litColor().mulAssign(outAlpha());
  }
};

const isReplaced = ({ material }: FragCompileContext): boolean =>
  Option.exists(material.hooks.fragmentNode, (hook) => !isRawHook(hook));

export const overrideBlock = (ctx: FragCompileContext): void => {
  const { fragmentNode, outputNode } = ctx.material.hooks;
  if (Option.isSome(fragmentNode) && isReplaced(ctx)) {
    replaceOutput(inlineColorHook(fragmentNode.value), "tsl_frag_hook");
  } else {
    litColor().assign(litColor().max(NOTHING));
  }
  tslVec4(litColor(), outAlpha()).toVar("tsl_output");
  applyFog(ctx);
  multiplyByAlpha(ctx);
  if (Option.isSome(outputNode) && !isReplaced(ctx)) {
    publishOutput();
    replaceOutput(inlineColorHook(outputNode.value), "outOverride");
  }
};

const writeNormal = ({ material }: FragCompileContext): void => {
  const packed = namedNode("vec3", "vNormal").normalize().mul(MIDPOINT).add(MIDPOINT);
  const written = material.hooks.mrtNode.pipe(
    extractMrtNormalHookInput,
    Option.map((hook) => inlineHook(hook, "vec4")),
    Option.getOrElse(() => tslVec4(packed, WHOLE)),
  );
  written.toVar("outNormal");
};

export const finishBlock = (ctx: FragCompileContext): void => {
  const { material } = ctx;
  let color = litColor();
  if (material.toneMapped) {
    color = toneMappedNode(ctx.toneMapping, color, surfaceInput("exposure"));
  }
  tslVec4(color, outAlpha()).toVar("outColor");
  if (ctx.hasMrtNormal) {
    writeNormal(ctx);
  }
  if (Option.isSome(material.hooks.depthNode)) {
    inlineHook(material.hooks.depthNode.value, "float").toVar("outDepth");
  }
};
