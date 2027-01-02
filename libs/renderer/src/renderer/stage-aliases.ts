import { ONE, THREE, ZERO } from "@effect-three/numbers";
import {
  textureSampleNode,
  tslBool,
  tslExpr,
  tslFloat,
  tslSelect,
  tslVec2,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";
import { Array as EffArray, Option, Predicate, Record as EffRecord } from "effect";

import type { MaterialDescriptor } from "#/types.ts";

import { ownViewPosition } from "./billboard.ts";
import type { HookStage, ShaderDialect } from "./material-tsl-hooks.ts";
import { hasShaderIdent } from "./material-tsl-light-bindings.ts";
import { stageInputLines } from "./stage-inputs.ts";
import {
  emitNodeBlock,
  namedNode,
  rawGeometry,
  surfaceInput,
  vertexInput,
} from "./surface-nodes.ts";
import type { SurfaceNode } from "./surface-nodes.ts";
import { surfaceTangents, vertexTangents } from "./tangent-aliases.ts";

/** @hime5 effect-three.renderer.stage-aliases.min-depth */
const MIN_DEPTH_RANGE = 0.0001;

/** @hime5 effect-three.renderer.stage-aliases.table */
type AliasTable = Readonly<Record<string, () => SurfaceNode>>;

const rotateBy = (view: SurfaceNode, direction: SurfaceNode): SurfaceNode =>
  view.mul(tslVec4(direction, ZERO)).xyz.normalize();

const worldNormalOf = (normal: SurfaceNode): SurfaceNode =>
  namedNode("mat3", "vertNormMat").mul(normal).normalize();

const placedAliases = (world: SurfaceNode, normal: SurfaceNode): AliasTable => {
  const worldNormal = (): SurfaceNode => worldNormalOf(normal);
  const viewNormal = (): SurfaceNode => rotateBy(vertexInput("view"), worldNormal());
  return {
    tsl_positionWorld: () => world.xyz,
    tsl_positionView: () => vertexInput("view").mul(world).xyz,
    tsl_normalWorld: worldNormal,
    tsl_normalWorldGeometry: worldNormal,
    tsl_normalView: viewNormal,
    tsl_normalViewGeometry: viewNormal,
    tsl_modelViewProjection: () => vertexInput("viewProjection").mul(world),
  };
};

const vertexAliases = (): AliasTable => {
  const position = vertexInput("position");
  const normal = vertexInput("normal");
  return {
    tsl_positionGeometry: () => position,
    tsl_positionLocal: () => position,
    tsl_normalGeometry: () => normal,
    tsl_normalLocal: () => normal,
    ...placedAliases(namedNode("mat4", "modelMat").mul(tslVec4(position, ONE)), normal),
    tsl_modelWorldMatrix: () => vertexInput("model"),
    tsl_modelNormalMatrix: () => vertexInput("normalMatrix"),
    tsl_uv: () => vertexInput("mapUv"),
    tsl_vertexIndex: () => vertexInput("vertexIndex"),
    tsl_instanceIndex: () => vertexInput("instanceIndex"),
    tsl_cameraPosition: () => vertexInput("cameraPosition"),
    tsl_cameraViewMatrix: () => vertexInput("view"),
    tsl_cameraProjectionMatrix: () => vertexInput("projection"),
    tsl_cameraWorldMatrix: () => vertexInput("cameraWorld"),
    tsl_lightPosition: () => tslVec3(ZERO),
  };
};

const isOrthographic = (): SurfaceNode => surfaceInput("projection").element(THREE).ww.equal(ONE);

const viewDirection = (): SurfaceNode => {
  const offset = surfaceInput("cameraPosition").sub(surfaceInput("worldPosition"));
  return tslSelect(
    isOrthographic(),
    tslVec3(ZERO, ZERO, ONE),
    rotateBy(surfaceInput("view"), offset),
  );
};

const screenUv = (): SurfaceNode =>
  surfaceInput("fragCoord").xy.div(surfaceInput("resolution").max(ONE));

const viewportLinearDepth = (): SurfaceNode => {
  const sampled = textureSampleNode("tsl_viewport_depth_texture", tslVec2(screenUv()));
  const depth = tslExpr(sampled).x.toVar("viewportDepth");
  const near = surfaceInput("near");
  const far = surfaceInput("far");
  const range = far.sub(depth.mul(far.sub(near))).max(MIN_DEPTH_RANGE);
  return near.mul(depth).div(range).clamp(ZERO, ONE);
};

const cameraAliases = (): AliasTable => ({
  tsl_cameraPosition: () => surfaceInput("cameraPosition"),
  tsl_cameraViewMatrix: () => surfaceInput("view"),
  tsl_cameraProjectionMatrix: () => surfaceInput("projection"),
  tsl_cameraWorldMatrix: () => surfaceInput("cameraWorld"),
  tsl_cameraNear: () => surfaceInput("near"),
  tsl_cameraFar: () => surfaceInput("far"),
  tsl_toneMappingExposure: () => surfaceInput("exposure"),
  tsl_materialRefractionRatio: () => surfaceInput("refractionRatio"),
  tsl_screenUV: screenUv,
  tsl_screen_coord: () => surfaceInput("fragCoord"),
  tsl_screenSize: () => surfaceInput("resolution"),
  tsl_lightPosition: () => surfaceInput("firstLight"),
  tsl_viewportLinearDepth: viewportLinearDepth,
});

const ownViewAliases = (view: SurfaceNode): AliasTable => ({
  tsl_positionView: () => view,
  tsl_positionViewDirection: () =>
    tslSelect(isOrthographic(), tslVec3(ZERO, ZERO, ONE), view.negate().normalize()),
});

const surfaceAliases = (): AliasTable => {
  const position = surfaceInput("worldPosition");
  const local = surfaceInput("localPosition");
  const view = surfaceInput("view");
  const facing = namedNode("vec3", "faceNormal");
  const smooth = namedNode("vec3", "geomNormal");
  return {
    tsl_positionWorld: () => position,
    tsl_positionGeometry: () => rawGeometry("position"),
    tsl_positionLocal: () => local,
    tsl_positionView: () => view.mul(tslVec4(position, ONE)).xyz,
    tsl_positionViewDirection: viewDirection,
    tsl_normalWorld: () => facing,
    tsl_normalWorldGeometry: () => smooth,
    tsl_normalView: () => rotateBy(view, facing),
    tsl_normalViewGeometry: () => rotateBy(view, smooth),
    tsl_normalGeometry: () => rawGeometry("normal"),
    tsl_normalLocal: () => rawGeometry("normal"),
    tsl_modelWorldMatrix: () => surfaceInput("model"),
    tsl_modelNormalMatrix: () => surfaceInput("normalMatrix"),
    tsl_uv: () => surfaceInput("mapUv"),
    ...cameraAliases(),
  };
};

const seenFront = ({ stage, side }: AliasScope): SurfaceNode => {
  if (stage === "vertex") {
    return tslBool(true);
  }
  if (side === "back") {
    return tslBool(false);
  }
  return surfaceInput("frontFacing");
};

const sideSign = ({ stage, side }: AliasScope): SurfaceNode => {
  if (side === "back") {
    return tslFloat(-ONE);
  }
  if (side === "double" && stage === "fragment") {
    return tslSelect(surfaceInput("frontFacing"), tslFloat(ONE), -ONE);
  }
  return tslFloat(ONE);
};

const facingAliases = (scope: AliasScope): AliasTable => {
  const turn = (): SurfaceNode => sideSign(scope);
  return {
    tsl_frontFacing: () => seenFront(scope),
    tsl_sideDirection: turn,
    tsl_facetDirection: (): SurfaceNode => {
      if (Predicate.isNotUndefined(scope.material) && scope.material.flatShading) {
        return turn();
      }
      return tslFloat(ONE);
    },
  };
};

const writeAliases = (
  table: AliasTable,
  corpus: string,
  write: (name: string, value: SurfaceNode) => void,
): void => {
  for (const [name, read] of EffRecord.toEntries(table)) {
    if (hasShaderIdent(corpus, name)) {
      write(name, read());
    }
  }
};

/** @hime5 effect-three.renderer.stage-aliases.by-stage */
const STAGE_ALIASES = { vertex: vertexAliases, fragment: surfaceAliases };

/** @hime5 effect-three.renderer.stage-aliases.scope */
interface AliasScope {
  readonly stage: HookStage;
  readonly side: MaterialDescriptor["side"];
  readonly material?: MaterialDescriptor;
}

const tangentAliases = (scope: AliasScope): AliasTable => {
  if (scope.stage === "vertex") {
    const normal = (): SurfaceNode =>
      rotateBy(vertexInput("view"), worldNormalOf(vertexInput("normal")));
    return vertexTangents(normal, () => sideSign(scope));
  }
  return Option.match(Option.fromUndefinedOr(scope.material), {
    onNone: () => ({}),
    onSome: surfaceTangents,
  });
};

const aliasTable = (scope: AliasScope): AliasTable => {
  const ownView = Option.fromUndefinedOr(scope.material).pipe(Option.flatMap(ownViewPosition));
  return {
    ...STAGE_ALIASES[scope.stage](),
    ...facingAliases(scope),
    ...tangentAliases(scope),
    ...Option.match(ownView, { onNone: () => ({}), onSome: ownViewAliases }),
  };
};

export const declareAliases = (
  scope: AliasScope,
  dialect: ShaderDialect,
  corpus: string,
): readonly string[] =>
  emitNodeBlock(dialect, "alias", () => {
    writeAliases(aliasTable(scope), corpus, (name, value) => {
      value.toVar(name);
    });
  });

export const syncPlacedAliases = (corpus: string): void => {
  const table = placedAliases(namedNode("vec4", "worldPos"), namedNode("vec3", "localNorm"));
  writeAliases(table, corpus, (name, value) => {
    namedNode(value.type, name).assign(value);
  });
};

export const withStageInputs = (
  stage: HookStage,
  dialect: ShaderDialect,
  lines: readonly string[],
): readonly string[] => [...stageInputLines(stage, dialect, EffArray.join(lines, "\n")), ...lines];
