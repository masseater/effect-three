import { ONE, ZERO } from "@effect-three/core/numbers";
import {
  tslBool,
  tslExpr,
  tslFloat,
  tslFn,
  tslInline,
  tslVec3,
  tslVec4,
  varRefNode,
} from "@effect-three/tsl/tsl";
import type { tslMix } from "@effect-three/tsl/tsl";
import { Option, Predicate, Record as EffRecord, String as EffString } from "effect";

import type { TslHookInput } from "#/types.ts";

import { compileHookInput, readHookExpr } from "./material-tsl-hooks.ts";
import type { ShaderDialect } from "./material-tsl-hooks.ts";
import { hasShaderIdent } from "./material-tsl-light-bindings.ts";

export type SurfaceNode = ReturnType<typeof tslMix>;

export type NodeInput = Parameters<typeof tslMix>[0];

type NodeTag = SurfaceNode["type"];

/** @hime5 effect-three.renderer.surface-nodes.input-spec */
interface SurfaceInputSpec {
  readonly type: NodeTag;
  readonly wgsl: string;
  readonly glsl: string;
}

/** @hime5 effect-three.renderer.surface-nodes.inputs */
const SURFACE_INPUTS = {
  baseColor: { type: "vec3", wgsl: "uMaterial.uBaseColor.xyz", glsl: "uBaseColor" },
  opacity: { type: "float", wgsl: "uMaterial.uBaseColor.w", glsl: "uOpacity" },
  alphaTest: { type: "float", wgsl: "uMaterial.uRenderParams.y", glsl: "uAlphaTest" },
  hasAlbedoMap: { type: "float", wgsl: "uMaterial.uRenderParams.z", glsl: "uHasAlbedoMap" },
  exposure: { type: "float", wgsl: "uMaterial.uRenderParams.x", glsl: "uExposure" },
  roughness: { type: "float", wgsl: "uMaterial.uPbrParams.x", glsl: "uRoughness" },
  metalness: { type: "float", wgsl: "uMaterial.uPbrParams.y", glsl: "uMetalness" },
  clearcoat: { type: "float", wgsl: "uMaterial.uPbrParams.z", glsl: "uClearcoat" },
  clearcoatRoughness: {
    type: "float",
    wgsl: "uMaterial.uPbrParams.w",
    glsl: "uClearcoatRoughness",
  },
  emissive: {
    type: "vec3",
    wgsl: "uMaterial.uEmissive.xyz * uMaterial.uEmissive.w",
    glsl: "uEmissive * uEmissiveIntensity",
  },
  ambient: { type: "vec3", wgsl: "uMaterial.uAmbientColor.xyz", glsl: "uAmbientColor" },
  hemiSky: { type: "vec3", wgsl: "uMaterial.uHemiSky.xyz", glsl: "uHemiSky" },
  hemiGround: { type: "vec3", wgsl: "uMaterial.uHemiGround.xyz", glsl: "uHemiGround" },
  hemiDir: { type: "vec3", wgsl: "uMaterial.uHemiDir.xyz", glsl: "uHemiDir" },
  hasHemi: { type: "float", wgsl: "uMaterial.uHemiSky.w", glsl: "uHasHemi" },
  specular: { type: "vec4", wgsl: "uMaterial.uSpecular", glsl: "uSpecular" },
  sheen: { type: "vec4", wgsl: "uMaterial.uSheen", glsl: "uSheen" },
  film: { type: "vec4", wgsl: "uMaterial.uFilm", glsl: "uFilm" },
  lobes: { type: "vec4", wgsl: "uMaterial.uLobes", glsl: "uLobes" },
  environment: { type: "vec4", wgsl: "uMaterial.uEnvironment", glsl: "uEnvironment" },
  envRotation: { type: "mat4", wgsl: "uMaterial.uEnvRotation", glsl: "uEnvRotation" },
  frontFacing: { type: "bool", wgsl: "inFrag.isFront", glsl: "gl_FrontFacing" },
  lightCount: { type: "int", wgsl: "i32(uMaterial.uAmbientColor.w)", glsl: "uLightCount" },
} as const satisfies Readonly<Record<string, SurfaceInputSpec>>;

type SurfaceInputName = keyof typeof SURFACE_INPUTS;

const inputIdent = (name: string): string => `in_${name}`;

export const namedNode = (type: NodeTag, name: string): SurfaceNode =>
  tslExpr(varRefNode(type, name));

export const surfaceInput = (name: SurfaceInputName): SurfaceNode =>
  namedNode(SURFACE_INPUTS[name].type, inputIdent(name));

export const surfaceInputLines = (dialect: ShaderDialect, corpus: string): readonly string[] => {
  const specs: Readonly<Record<string, SurfaceInputSpec>> = SURFACE_INPUTS;
  const lines: string[] = [];
  for (const [name, spec] of EffRecord.toEntries(specs)) {
    const ident = inputIdent(name);
    if (hasShaderIdent(corpus, ident)) {
      lines.push(
        {
          wgsl: `  let ${ident} = ${spec.wgsl};`,
          glsl: `  ${spec.type} ${ident} = ${spec.glsl};`,
        }[dialect],
      );
    }
  }
  return lines;
};

/** @hime5 effect-three.renderer.surface-nodes.block-state */
const BLOCK = { name: "", locals: ZERO };

export const outAlpha = (): SurfaceNode => namedNode("float", "outAlpha");

export const local = (value: Parameters<typeof tslExpr>[0]): SurfaceNode => {
  const name = `${BLOCK.name}_${String(BLOCK.locals)}`;
  BLOCK.locals += ONE;
  return tslExpr(value).toVar(name);
};

const toFloat = (node: SurfaceNode): SurfaceNode => {
  if (EffString.includes("vec")(node.type)) {
    return node.x;
  }
  return tslFloat(node);
};

const toVec3 = (node: SurfaceNode): SurfaceNode => {
  if (node.type === "vec4") {
    return node.xyz;
  }
  return tslVec3(node);
};

const toVec4 = (node: SurfaceNode): SurfaceNode => {
  if (node.type === "vec3") {
    return tslVec4(node, ONE);
  }
  return tslVec4(node);
};

/** @hime5 effect-three.renderer.surface-nodes.shapers */
const SHAPERS = {
  float: toFloat,
  bool: tslBool,
  vec3: toVec3,
  vec4: toVec4,
} satisfies Partial<Record<NodeTag, (node: SurfaceNode) => SurfaceNode>>;

type HookShape = keyof typeof SHAPERS;

export const shapeNode = (node: SurfaceNode, shape: HookShape): SurfaceNode => {
  if (node.type === shape) {
    return node;
  }
  return SHAPERS[shape](node);
};

export const inlineColorHook = (hook: TslHookInput): SurfaceNode => {
  if (Predicate.isString(hook)) {
    return namedNode("vec3", `(${hook})`);
  }
  return Option.match(readHookExpr(hook), {
    onNone: () => tslVec3(ZERO),
    onSome: tslInline,
  });
};

export const inlineHook = (hook: TslHookInput, shape: HookShape): SurfaceNode => {
  if (Predicate.isString(hook)) {
    return namedNode(shape, `(${hook})`);
  }
  return shapeNode(inlineColorHook(hook), shape);
};

export const emitNodeBlock = (
  dialect: ShaderDialect,
  name: string,
  body: () => void,
): readonly string[] => {
  BLOCK.name = `et_${name}`;
  BLOCK.locals = ZERO;
  const block = tslFn(body)();
  return Option.match(compileHookInput(Option.some(block), dialect), {
    onNone: () => [],
    onSome: (compiled) => compiled.statements,
  });
};
