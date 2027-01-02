import { NOTHING, TWICE, WHOLE } from "@effect-three/numbers";
import { createMeshBasicNodeMaterial } from "@effect-three/shading/materials";
import {
  tslNormalize,
  tslScreenCoordinate,
  tslVec2,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";
import type { tslAbs } from "@effect-three/tsl/tsl";
import { Predicate } from "effect";
import { normalize, screenCoordinate, vec3, vec4 } from "three/tsl";
import { ConvertNode, MeshBasicNodeMaterial, Node } from "three/webgpu";
import type { CompressedTexture, DataTexture } from "three/webgpu";

import { FRAME_SIZE } from "./pixels.ts";
import type { SurfaceCase } from "./scenes.ts";

export { FRAME_SIZE } from "./pixels.ts";

/** @hime5 effect-three.pixel-match.node-case.sample-table */
const SAMPLE = { quarter: 0.25, half: 0.5 } as const;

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
const upstreamTilt = vec3(upstreamCoord.sub(SAMPLE.half), upstreamCoord.x.sub(SAMPLE.quarter));

/** @hime5 effect-three.pixel-match.node-case.port-tilt */
const portTilt = tslVec3(portCoord.sub(SAMPLE.half), portCoord.x.sub(SAMPLE.quarter));

/** @hime5 effect-three.pixel-match.upstream-inputs */
export const UPSTREAM = {
  uv: upstreamCoord,
  unit: vec3(upstreamCoord, upstreamCoord.x.mul(upstreamCoord.y)),
  signed: vec3(upstreamCoord.mul(TWICE).sub(WHOLE), upstreamCoord.x.sub(upstreamCoord.y)),
  normal: normalize(upstreamTilt),
  alpha: vec4(upstreamCoord, SAMPLE.half, upstreamCoord.x.mul(SAMPLE.half).add(SAMPLE.quarter)),
} as const;

/** @hime5 effect-three.pixel-match.port-inputs */
export const PORT = {
  uv: portCoord,
  unit: tslVec3(portCoord, portCoord.x.mul(portCoord.y)),
  signed: tslVec3(portCoord.mul(TWICE).sub(WHOLE), portCoord.x.sub(portCoord.y)),
  normal: tslVec3(tslNormalize(portTilt)),
  alpha: tslVec4(portCoord, SAMPLE.half, portCoord.x.mul(SAMPLE.half).add(SAMPLE.quarter)),
} as const;

const portColor = (node: PortInput): ReturnType<typeof tslVec4> => tslVec4(tslVec3(node), WHOLE);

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

const isVec3Node = Predicate.compose(
  Predicate.isObjectKeyword,
  (value): value is Node<"vec3"> => value instanceof Node,
);

export const asVec3 = (value: unknown): Node<"vec3"> => {
  if (isVec3Node(value)) {
    return value;
  }
  return vec3(NOTHING);
};

export const mappedMaterial = (
  name: string,
  map: DataTexture | CompressedTexture,
): MeshBasicNodeMaterial =>
  Object.assign(new MeshBasicNodeMaterial({ map }), { customProgramCacheKey: () => name });
