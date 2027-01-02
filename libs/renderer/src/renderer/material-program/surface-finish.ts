import { NOTHING, X_OFFSET } from "@effect-three/numbers";
import { tslVec4 } from "@effect-three/tsl/tsl";
import { Array as EffArray, Option, pipe } from "effect";

import { toneMappedNode } from "#/output-color/index.ts";
import type { TslHookInput } from "#/renderer/contract.ts";
import { isRawHook, resolveFogHookOption } from "#/renderer/material-hooks/index.ts";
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

const replaceBy = (hook: Option.Option<TslHookInput>, name: string): void => {
  if (Option.isSome(hook)) {
    publishOutput();
    replaceOutput(inlineColorHook(hook.value), name);
  }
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
  const { fragmentNode, outputNode, finishNode } = ctx.material.hooks;
  if (Option.isSome(fragmentNode) && isReplaced(ctx)) {
    replaceOutput(inlineColorHook(fragmentNode.value), "tsl_frag_hook");
  } else {
    litColor().assign(litColor().max(NOTHING));
  }
  tslVec4(litColor(), outAlpha()).toVar("tsl_output");
  applyFog(ctx);
  multiplyByAlpha(ctx);
  if (!isReplaced(ctx)) {
    replaceBy(outputNode, "outOverride");
    replaceBy(finishNode, "outFinish");
  }
};

const unwritten = (index: number, shaded: SurfaceNode): SurfaceNode => {
  if (index === X_OFFSET) {
    return shaded;
  }
  return tslVec4(NOTHING, NOTHING, NOTHING, NOTHING);
};

const writeOutputs = ({ outputs }: FragCompileContext, color: SurfaceNode): void => {
  const shaded = tslVec4(color, outAlpha()).toVar("outColor");
  if (
    pipe(
      outputs,
      EffArray.some(({ node }) => Option.isSome(node)),
    )
  ) {
    namedNode("vec4", "tsl_output").assign(shaded);
  }
  for (const [index, { variable, node }] of outputs.entries()) {
    const written = Option.match(node, {
      onNone: () => unwritten(index, shaded),
      onSome: (hook) => shapeNode(inlineColorHook(hook), "vec4"),
    });
    written.toVar(variable);
  }
};

export const finishBlock = (ctx: FragCompileContext): void => {
  const { material } = ctx;
  let color = litColor();
  if (material.toneMapped) {
    color = toneMappedNode(ctx.toneMapping, color, surfaceInput("exposure"));
  }
  writeOutputs(ctx, color);
  if (Option.isSome(material.hooks.depthNode)) {
    inlineHook(material.hooks.depthNode.value, "float").toVar("outDepth");
  }
};
