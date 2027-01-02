import { HALF, ONE, QUARTER, TWO, ZERO } from "@effect-three/numbers";
import { createMeshBasicNodeMaterial } from "@effect-three/shading/materials";
import {
  tslNormalize,
  tslScreenCoordinate,
  tslVec2,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";
import type { tslAbs } from "@effect-three/tsl/tsl";
import { normalize, screenCoordinate, vec3, vec4 } from "three/tsl";
import { ConvertNode, MeshBasicNodeMaterial, Node } from "three/webgpu";
import type { CompressedTexture, DataTexture } from "three/webgpu";

import { FRAME_SIZE } from "./pixels.ts";
import type { SurfaceCase } from "./scenes.ts";

type PortInput = Exclude<Parameters<typeof tslAbs>[0], undefined>;

/** @hime5 effect-three.pixel-match.node-case */
export interface NodeCase {
  readonly name: string;
  readonly upstream: Node | Node<"vec3"> | Node<"float">;
  readonly port: PortInput;
}

/** @hime5 effect-three.pixel-match.node-case.upstream-coord */
const upstreamCoord = screenCoordinate.xy.div(FRAME_SIZE);

/** @hime5 effect-three.pixel-match.node-case.port-coord */
const portCoord = tslVec2(tslScreenCoordinate().xy.div(FRAME_SIZE));

/** @hime5 effect-three.pixel-match.node-case.upstream-tilt */
const upstreamTilt = vec3(upstreamCoord.sub(HALF), upstreamCoord.x.sub(QUARTER));

/** @hime5 effect-three.pixel-match.node-case.port-tilt */
const portTilt = tslVec3(portCoord.sub(HALF), portCoord.x.sub(QUARTER));

/** @hime5 effect-three.pixel-match.upstream-inputs */
export const UPSTREAM = {
  uv: upstreamCoord,
  unit: vec3(upstreamCoord, upstreamCoord.x.mul(upstreamCoord.y)),
  signed: vec3(upstreamCoord.mul(TWO).sub(ONE), upstreamCoord.x.sub(upstreamCoord.y)),
  normal: normalize(upstreamTilt),
  alpha: vec4(upstreamCoord, HALF, upstreamCoord.x.mul(HALF).add(QUARTER)),
} as const;

/** @hime5 effect-three.pixel-match.port-inputs */
export const PORT = {
  uv: portCoord,
  unit: tslVec3(portCoord, portCoord.x.mul(portCoord.y)),
  signed: tslVec3(portCoord.mul(TWO).sub(ONE), portCoord.x.sub(portCoord.y)),
  normal: tslVec3(tslNormalize(portTilt)),
  alpha: tslVec4(portCoord, HALF, portCoord.x.mul(HALF).add(QUARTER)),
} as const;

const portColor = (node: PortInput): ReturnType<typeof tslVec4> => tslVec4(tslVec3(node), ONE);

export const nodeSurface = (test: NodeCase): SurfaceCase => ({
  name: test.name,
  upstream: (): MeshBasicNodeMaterial => {
    const material = new MeshBasicNodeMaterial();
    material.outputNode = new ConvertNode(new ConvertNode(test.upstream, "vec3"), "vec4");
    return material;
  },
  port: (id) =>
    createMeshBasicNodeMaterial({ id, outputNode: portColor(test.port) }).toDescriptor(),
  lights: [],
});

const isVec3Node = (value: unknown): value is Node<"vec3"> => value instanceof Node;

export const asVec3 = (value: unknown): Node<"vec3"> => {
  if (isVec3Node(value)) {
    return value;
  }
  return vec3(ZERO);
};

export const mappedMaterial = (
  name: string,
  map: DataTexture | CompressedTexture,
): MeshBasicNodeMaterial =>
  Object.assign(new MeshBasicNodeMaterial({ map }), { customProgramCacheKey: () => name });
