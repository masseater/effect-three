import { FLIPPED, MIDPOINT, NOTHING, WHOLE } from "@effect-three/numbers";
import {
  assignStmt,
  compileGlsl300,
  compileWgsl,
  shaderProgram,
  textureLoadNode,
  textureSampleNode,
  tslIVec2,
  tslScreenCoordinate,
  tslVec2,
  tslVec4,
  tslVertexIndex,
  varyingNode,
} from "@effect-three/tsl/tsl";

import type { SurfaceNode } from "#/renderer/surface-nodes/index.ts";

import { fullscreenCorner, fullscreenUv } from "./vertex-blocks.ts";

type ShaderProgram = ReturnType<typeof shaderProgram>;

/** @hime5 effect-three.renderer.screen-copy-shaders.varyings */
const COPY_VARYINGS = [{ name: "vUv", type: "vec2", location: 0 }] as const;

/** @hime5 effect-three.renderer.screen-copy-shaders.source */
export const COPY_SOURCE = "uCopyTex";

const copyVertex = (uv: (corner: SurfaceNode) => SurfaceNode): ShaderProgram => {
  const corner = fullscreenCorner(tslVertexIndex());
  const coord = tslVec2(uv(corner));
  return shaderProgram("vertex", tslVec4(corner, NOTHING, WHOLE), {
    varyings: COPY_VARYINGS,
    statements: [assignStmt("vUv", coord)],
  });
};

/** @hime5 effect-three.renderer.screen-copy-shaders.copied */
const COPIED = {
  color: "texture",
  depth: "texture-depth",
  "depth-samples": "texture-depth-samples",
} as const;

export type CopiedPart = keyof typeof COPIED;

const settledDepth = (): ShaderProgram => {
  const texel = tslIVec2(tslScreenCoordinate());
  return shaderProgram("fragment", textureLoadNode(COPY_SOURCE, texel), {
    bindings: [{ name: COPY_SOURCE, kind: COPIED["depth-samples"], type: "vec4", bindingIndex: 0 }],
    writes: "depth",
  });
};

const copyFragment = (part: CopiedPart = "color"): ShaderProgram => {
  if (part === "depth-samples") {
    return settledDepth();
  }
  return shaderProgram("fragment", textureSampleNode(COPY_SOURCE, varyingNode("vec2", "vUv")), {
    bindings: [
      { name: COPY_SOURCE, kind: COPIED[part], type: "vec4", bindingIndex: 0 },
      { name: `${COPY_SOURCE}_sampler`, kind: "sampler", type: "void", bindingIndex: 1 },
    ],
    varyings: COPY_VARYINGS,
    writes: part,
  });
};

/** @hime5 effect-three.renderer.screen-copy-shaders.stages */
interface CopyShaders {
  readonly vertex: string;
  readonly fragment: string;
}

const turnedUv = (corner: SurfaceNode): SurfaceNode => corner.mul(MIDPOINT).add(MIDPOINT);

const mirroredUv = (corner: SurfaceNode): SurfaceNode =>
  fullscreenUv(corner.mul(tslVec2(FLIPPED, WHOLE)));

/** @hime5 effect-three.renderer.screen-copy-shaders.turns */
const TURNED_UV = { kept: fullscreenUv, turned: turnedUv, mirrored: mirroredUv } as const;

export type CopyTurn = keyof typeof TURNED_UV;

export const wgslCopyShaders = (
  turn: CopyTurn = "kept",
  part: CopiedPart = "color",
): CopyShaders => ({
  vertex: compileWgsl(copyVertex(TURNED_UV[turn])),
  fragment: compileWgsl(copyFragment(part)),
});

export const glslCopyShaders = (): CopyShaders => ({
  vertex: compileGlsl300(copyVertex(turnedUv)),
  fragment: compileGlsl300(copyFragment()),
});
