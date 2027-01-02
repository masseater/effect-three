import {
  FLIPPED,
  MIDPOINT,
  NOTHING,
  VEC2_SIZE,
  VEC3_SIZE,
  WHOLE,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import {
  tslCross,
  tslMat3,
  tslMat4,
  tslPositionLocal,
  tslSelect,
  tslUInt,
  tslVec2,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";
import { Array as EffArray, Option, String as EffString } from "effect";

import type { TslHookInput } from "#/renderer/contract.ts";
import { isRawHook, resolveSetupHookOption } from "#/renderer/material-hooks/index.ts";
import type { ShaderDialect } from "#/renderer/material-hooks/index.ts";
import {
  billboardView,
  displacementNode,
  emitNodeBlock,
  hasShaderIdent,
  inlineColorHook,
  isBillboard,
  isClipNode,
  local,
  namedNode,
  placesOwnView,
  shapeNode,
  spreadPoint,
  vertexInput,
} from "#/renderer/surface-nodes/index.ts";
import type { SurfaceNode } from "#/renderer/surface-nodes/index.ts";
import type { CoordinateSystemKind, MaterialDescriptor } from "#/types.ts";

import { nameClipGaps } from "./clip-distances.ts";
import { declareAliases, syncPlacedAliases, withStageInputs } from "./stage-aliases.ts";

/** @hime5 effect-three.renderer.vertex-blocks.source */
export interface VertexSource {
  readonly material: MaterialDescriptor;
  readonly coord: CoordinateSystemKind;
  readonly hasInstanceMatrix: boolean;
}

/** @hime5 effect-three.renderer.vertex-blocks.parts */
export interface VertexParts {
  readonly rawLines: readonly string[];
  readonly varyingLines: readonly string[];
  readonly isShadow: boolean;
}

const localPos = (): SurfaceNode => namedNode("vec3", "localPos");

const localNorm = (): SurfaceNode => namedNode("vec3", "localNorm");

const worldPos = (): SurfaceNode => namedNode("vec4", "worldPos");

const clipPos = (): SurfaceNode => namedNode("vec4", "clipPos");

const instanceMatrix = (): SurfaceNode =>
  tslMat4(
    vertexInput("instance0"),
    vertexInput("instance1"),
    vertexInput("instance2"),
    vertexInput("instance3"),
  );

const turnedCofactors = (instance: SurfaceNode): SurfaceNode => {
  const axis = (index: number): SurfaceNode => local(instance.element(index).xyz);
  const [right, up, back] = [axis(X_OFFSET), axis(Y_OFFSET), axis(Z_OFFSET)];
  const first = local(tslCross(up, back));
  const turn = local(right.dot(first).sign());
  const second = tslCross(back, right).mul(turn);
  return tslMat3(first.mul(turn), second, tslCross(right, up).mul(turn));
};

const modelBlock = (hasInstanceMatrix: boolean): void => {
  const model = vertexInput("model");
  if (!hasInstanceMatrix) {
    model.toVar("modelMat");
    vertexInput("normalMatrix").toVar("vertNormMat");
    return;
  }
  const instance = instanceMatrix().toVar("instanceMat");
  model.mul(instance).toVar("modelMat");
  vertexInput("normalMatrix").mul(turnedCofactors(instance)).toVar("vertNormMat");
};

const placeBy = (hook: Option.Option<TslHookInput>): void => {
  if (Option.isNone(hook)) {
    return;
  }
  const placed = inlineColorHook(hook.value);
  if (EffString.startsWith("vec")(placed.type)) {
    localPos().assign(shapeNode(placed, "vec3"));
  }
};

const displace = (material: MaterialDescriptor): void => {
  const texel = displacementNode(material);
  if (Option.isSome(texel)) {
    const level = vertexInput("displacement");
    const lift = texel.value.x.mul(level.x).add(level.y);
    localPos().addAssign(localNorm().normalize().mul(lift));
    tslPositionLocal().assign(localPos());
  }
};

const placeLocal = ({ material, coord }: VertexSource, isShadow: boolean): void => {
  const { hooks } = material;
  displace(material);
  if (isShadow && Option.isSome(hooks.castShadowPositionNode)) {
    placeBy(hooks.castShadowPositionNode);
    return;
  }
  placeBy(resolveSetupHookOption(hooks.setupPosition, coord, "vertex"));
  placeBy(hooks.positionNode);
};

const publishLocals = (corpus: string): void => {
  if (hasShaderIdent(corpus, "tsl_positionLocal")) {
    tslPositionLocal().assign(localPos());
  }
};

const syncLocals = (written: string): void => {
  if (EffString.includes("tsl_positionLocal =")(written)) {
    localPos().assign(namedNode("vec3", "tsl_positionLocal"));
  }
  if (EffString.includes("tsl_normalLocal =")(written)) {
    localNorm().assign(namedNode("vec3", "tsl_normalLocal"));
  }
};

const nodeClip = (): SurfaceNode => namedNode("vec4", "nodeClip");

const nodeBlock = ({ hooks }: MaterialDescriptor): void => {
  if (Option.isNone(hooks.vertexNode) || isRawHook(hooks.vertexNode.value)) {
    return;
  }
  const placed = inlineColorHook(hooks.vertexNode.value);
  if (placed.type === "vec4") {
    placed.toVar("nodeClip");
    return;
  }
  worldPos().assign(shapeNode(placed, "vec4"));
};

const clipThrough = (view: SurfaceNode): void => {
  const viewPos = view.toVar("viewPos");
  clipPos().assign(vertexInput("projection").mul(tslVec4(viewPos, WHOLE)));
};

const clipByView = ({ material, coord }: VertexSource): void => {
  const hook = resolveSetupHookOption(material.hooks.setupPositionView, coord, "vertex");
  if (Option.isSome(hook)) {
    clipThrough(shapeNode(inlineColorHook(hook.value), "vec3"));
  } else if (isBillboard(material)) {
    clipThrough(billboardView(material));
    spreadPoint(material, clipPos());
  }
};

const projectPlaced = ({ material }: VertexSource): SurfaceNode => {
  if (Option.isSome(material.hooks.vertexNode)) {
    return vertexInput("viewProjection").mul(worldPos());
  }
  const seen = vertexInput("view")
    .mul(namedNode("mat4", "modelMat"))
    .mul(tslVec4(localPos(), WHOLE));
  return vertexInput("projection").mul(tslVec4(seen.xyz, WHOLE));
};

const placeClip = (source: VertexSource, isShadow: boolean): void => {
  projectPlaced(source).toVar("clipPos");
  if (isShadow && placesOwnView(source.material)) {
    vertexInput("view").mul(worldPos()).xyz.toVar("viewPos");
  }
  if (!isShadow) {
    clipByView(source);
    if (isClipNode(source.material)) {
      clipPos().assign(nodeClip());
    }
  }
};

const placeInstance = ({ hasInstanceMatrix }: VertexSource): void => {
  if (hasInstanceMatrix) {
    const placed = namedNode("mat4", "instanceMat").mul(tslVec4(localPos(), WHOLE));
    localPos().assign(placed.xyz);
  }
};

const clipBlock = (source: VertexSource, isShadow: boolean): void => {
  placeClip(source, isShadow);
  namedNode("mat3", "vertNormMat").mul(localNorm()).normalize().toVar("worldNormal");
  vertexInput("mapUv").toVar("mapUv");
  placeInstance(source);
  nameClipGaps(source.material);
};

/** @hime5 effect-three.renderer.vertex-blocks.lines */
interface VertexLines {
  readonly local: readonly string[];
  readonly node: readonly string[];
  readonly clip: readonly string[];
}

const hookLines = (
  source: VertexSource,
  dialect: ShaderDialect,
  isShadow: boolean,
): VertexLines => ({
  local: emitNodeBlock(dialect, "local", () => {
    placeLocal(source, isShadow);
  }),
  node: emitNodeBlock(dialect, "node", () => {
    if (!isShadow) {
      nodeBlock(source.material);
    }
  }),
  clip: emitNodeBlock(dialect, "clip", () => {
    clipBlock(source, isShadow);
  }),
});

const openLines = (
  source: VertexSource,
  dialect: ShaderDialect,
  corpus: string,
): readonly string[] => [
  ...emitNodeBlock(dialect, "model", () => {
    modelBlock(source.hasInstanceMatrix);
  }),
  ...declareAliases({ stage: "vertex", side: source.material.side }, dialect, corpus),
  ...emitNodeBlock(dialect, "open", () => {
    vertexInput("position").toVar("localPos");
    vertexInput("normal").toVar("localNorm");
  }),
];

/** @hime5 effect-three.renderer.vertex-blocks.fragment */
export interface VertexFragment {
  readonly corpus: string;
  readonly lines: readonly string[];
}

export const vertexFragment = (
  source: VertexSource,
  dialect: ShaderDialect,
  { rawLines, varyingLines, isShadow }: VertexParts,
): VertexFragment => {
  const { local: placed, node, clip } = hookLines(source, dialect, isShadow);
  const corpus = EffArray.join([...placed, ...node, ...rawLines, ...clip, ...varyingLines], "\n");
  const world = emitNodeBlock(dialect, "world", () => {
    syncLocals(EffArray.join(placed, "\n"));
    publishLocals(corpus);
    namedNode("mat4", "modelMat").mul(tslVec4(localPos(), WHOLE)).toVar("worldPos");
    syncPlacedAliases(corpus);
  });
  const lines = [
    ...openLines(source, dialect, corpus),
    ...placed,
    ...world,
    ...node,
    ...rawLines,
    ...clip,
  ];
  return { corpus, lines: withStageInputs("vertex", dialect, lines) };
};

export const fullscreenCorner = (index: SurfaceNode): SurfaceNode => {
  const along = tslSelect(index.equal(tslUInt(VEC2_SIZE)), VEC3_SIZE, FLIPPED);
  const up = tslSelect(index.equal(tslUInt(NOTHING)), VEC3_SIZE, FLIPPED);
  return tslVec2(along, up);
};

export const fullscreenUv = (corner: SurfaceNode): SurfaceNode =>
  corner.mul(tslVec2(MIDPOINT, -MIDPOINT)).add(MIDPOINT);

export const fullscreenLines = (dialect: ShaderDialect): readonly string[] =>
  withStageInputs(
    "vertex",
    dialect,
    emitNodeBlock(dialect, "screen", () => {
      const corner = fullscreenCorner(vertexInput("vertexIndex")).toVar("corner");
      const flat = tslVec3(corner, NOTHING).toVar("localPos");
      const world = tslVec4(flat, WHOLE).toVar("worldPos");
      world.toVar("clipPos");
      tslVec3(NOTHING, NOTHING, WHOLE).toVar("worldNormal");
      fullscreenUv(corner).toVar("mapUv");
    }),
  );
