import {
  MIDPOINT,
  NOTHING,
  TWICE,
  WHOLE,
  W_OFFSET,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import {
  tslAttribute,
  tslDiscard,
  tslExpr,
  tslFloat,
  tslIf,
  tslMod,
  tslRotate2D,
  tslSelect,
  tslVarying,
  tslVec2,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";
import { Option } from "effect";

import type { TslHookInput } from "#/renderer/contract.ts";
import { isRawHook } from "#/renderer/material-hooks/index.ts";
import type { MaterialDescriptor } from "#/types.ts";

import {
  inlineColorHook,
  inlineHook,
  namedNode,
  surfaceInput,
  vertexInput,
} from "./surface-nodes.ts";
import type { SurfaceNode } from "./surface-nodes.ts";

/** @hime5 effect-three.renderer.billboard.node-slot */
type NodeSlot = Option.Option<TslHookInput>;

export const isBillboard = ({ kind }: MaterialDescriptor): boolean =>
  kind === "sprite" || kind === "points";

export const placesOwnView = (material: MaterialDescriptor): boolean =>
  isBillboard(material) || Option.isSome(material.hooks.setupPositionView);

const placedView = (): SurfaceNode => {
  const placed = tslVec3(namedNode("vec3", "viewPos"));
  return tslExpr(tslVarying(placed, "v_positionView"));
};

export const isClipNode = ({ hooks }: MaterialDescriptor): boolean =>
  hooks.vertexNode.pipe(
    Option.filter((hook) => !isRawHook(hook)),
    Option.exists((hook) => inlineColorHook(hook).type === "vec4"),
  );

const clipSpace = (): SurfaceNode => {
  const clip = tslVec4(namedNode("vec4", "clipPos"));
  return tslExpr(tslVarying(clip, "v_clipSpace"));
};

const unprojected = (clip: SurfaceNode): SurfaceNode => {
  const projection = surfaceInput("projection");
  const near = projection.element(Z_OFFSET);
  const far = projection.element(W_OFFSET);
  const scale = near.zz.mul(far.ww).sub(far.zz.mul(near.ww));
  const depth = far.ww.mul(clip.zz).sub(far.zz.mul(clip.ww)).div(scale);
  const weight = near.zz.mul(clip.ww).sub(near.ww.mul(clip.zz)).div(scale);
  const shifted = clip.xy.sub(near.xy.mul(depth)).sub(far.xy.mul(weight));
  const focal = tslVec2(projection.element(X_OFFSET).x, projection.element(Y_OFFSET).y);
  return tslVec3(shifted.div(focal), depth).div(weight);
};

export const ownViewPosition = (material: MaterialDescriptor): Option.Option<SurfaceNode> => {
  if (isClipNode(material)) {
    return Option.some(unprojected(clipSpace()));
  }
  if (placesOwnView(material)) {
    return Option.some(placedView());
  }
  return Option.none();
};

export const ownViewVaryings = (material: MaterialDescriptor): readonly SurfaceNode[] => {
  if (isClipNode(material)) {
    return [clipSpace()];
  }
  if (placesOwnView(material)) {
    return [placedView()];
  }
  return [];
};

const isPerspective = (): SurfaceNode =>
  vertexInput("projection").element(W_OFFSET).ww.equal(NOTHING);

const viewOf = (point: SurfaceNode): SurfaceNode => {
  const placed = namedNode("mat4", "modelMat").mul(tslVec4(point, WHOLE));
  return vertexInput("view").mul(placed).xyz;
};

const scaledBy = (size: SurfaceNode, hook: NodeSlot): SurfaceNode =>
  Option.match(hook, {
    onNone: () => size,
    onSome: (node) => size.mul(tslVec2(inlineColorHook(node))),
  });

const axisLength = (column: number): SurfaceNode =>
  namedNode("mat4", "modelMat").element(column).xyz.length();

const spriteAnchor = ({ hooks }: MaterialDescriptor): SurfaceNode => {
  if (Option.isSome(hooks.positionNode) || Option.isSome(hooks.setupPosition)) {
    return namedNode("vec3", "localPos");
  }
  return tslVec3(NOTHING);
};

const spriteScale = (material: MaterialDescriptor, origin: SurfaceNode): SurfaceNode => {
  const size = tslVec2(axisLength(NOTHING), axisLength(WHOLE));
  const scaled = scaledBy(size, material.hooks.scaleNode);
  if (material.sizeAttenuation) {
    return scaled;
  }
  return scaled.mul(tslSelect(isPerspective(), origin.zz.negate(), WHOLE));
};

const spriteTurn = ({ hooks }: MaterialDescriptor): SurfaceNode =>
  Option.match(hooks.rotationNode, {
    onNone: () => vertexInput("rotation"),
    onSome: (node) => inlineHook(node, "float"),
  });

const spriteView = (material: MaterialDescriptor): SurfaceNode => {
  const origin = viewOf(spriteAnchor(material)).toVar("spriteOrigin");
  const corner = vertexInput("position").xy.sub(vertexInput("center").sub(MIDPOINT));
  const offset = corner.mul(spriteScale(material, origin));
  const turned = tslExpr(tslRotate2D(offset, spriteTurn(material)));
  return tslVec3(origin.xy.add(turned), origin.zz);
};

export const billboardView = (material: MaterialDescriptor): SurfaceNode => {
  if (material.kind === "sprite") {
    return spriteView(material);
  }
  return viewOf(namedNode("vec3", "localPos"));
};

const pointSize = ({ hooks, sizeAttenuation }: MaterialDescriptor): SurfaceNode => {
  const own = Option.match(hooks.sizeNode, {
    onNone: () => tslVec2(vertexInput("pointSize")),
    onSome: (node) => tslVec2(inlineColorHook(node)),
  });
  const size = tslExpr(own).mul(vertexInput("pixelRatio"));
  if (!sizeAttenuation) {
    return scaledBy(size, hooks.scaleNode);
  }
  const reach = vertexInput("pointReach").div(namedNode("vec3", "viewPos").zz.negate());
  const nearness = tslSelect(isPerspective(), reach, WHOLE);
  return scaledBy(size.mul(nearness), hooks.scaleNode);
};

const pointCorner = ({ hooks }: MaterialDescriptor): SurfaceNode => {
  const corner = vertexInput("position").xy;
  return Option.match(hooks.rotationNode, {
    onNone: () => corner,
    onSome: (node) => {
      const turn = inlineHook(node, "float");
      return tslExpr(tslRotate2D(corner, turn));
    },
  });
};

export const spreadPoint = (material: MaterialDescriptor, clip: SurfaceNode): void => {
  if (material.kind === "points") {
    const pixels = pointCorner(material).mul(pointSize(material));
    const spread = pixels.div(vertexInput("viewport").div(TWICE)).mul(clip.ww);
    clip.addAssign(tslVec4(spread, NOTHING, NOTHING));
  }
};

const dashValue = (hook: NodeSlot, name: "dashSize" | "gapSize" | "dashOffset"): SurfaceNode =>
  Option.match(hook, {
    onNone: () => surfaceInput(name),
    onSome: (node) => inlineHook(node, "float"),
  });

export const lineDistance = ({ hooks }: MaterialDescriptor): SurfaceNode => {
  const along = tslExpr(tslAttribute("lineDistance", "float"));
  const scaled = Option.match(hooks.dashScaleNode, {
    onNone: () => along,
    onSome: (node) => along.mul(inlineHook(node, "float")),
  });
  return tslExpr(tslVarying(tslFloat(scaled), "v_lineDistance"));
};

const dashScale = ({ hooks }: MaterialDescriptor): SurfaceNode => {
  if (Option.isSome(hooks.dashScaleNode)) {
    return tslFloat(WHOLE);
  }
  return surfaceInput("dashScale");
};

export const cutDashes = (material: MaterialDescriptor): void => {
  if (material.kind !== "line-dashed") {
    return;
  }
  const { hooks } = material;
  const along = lineDistance(material).mul(dashScale(material));
  const moved = along.add(dashValue(hooks.offsetNode, "dashOffset"));
  const dash = dashValue(hooks.dashSizeNode, "dashSize").toVar("dashLength");
  const period = dash.add(dashValue(hooks.gapSizeNode, "gapSize"));
  tslIf(tslExpr(tslMod(moved, period)).greaterThan(dash), tslDiscard);
};
