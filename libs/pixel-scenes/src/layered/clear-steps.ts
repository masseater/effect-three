import { NOTHING, WHOLE } from "@effect-three/numbers";
import type { GpuRenderer } from "@effect-three/renderer/renderer";
import { createMeshBasicNodeMaterial } from "@effect-three/shading/materials";
import { cameraLookAt, perspectiveCamera } from "@effect-three/spatial/cameras";
import { boxGeometry } from "@effect-three/spatial/geometry";
import { meshNode, sceneNode } from "@effect-three/spatial/scene";
import { Effect, Predicate } from "effect";
import {
  BoxGeometry,
  Color,
  EqualStencilFunc,
  Mesh,
  MeshBasicNodeMaterial,
  Scene,
} from "three/webgpu";
import type { WebGPURenderer } from "three/webgpu";

import { viewCenter } from "#/classic-painter.ts";

type PortRenderer = Effect.Success<typeof GpuRenderer>;

type Parts = NonNullable<Parameters<PortRenderer["clear"]>[0]>;

/** @hime5 effect-three.pixel-match.cleared-step */
export interface ClearedStep {
  readonly upstream: (renderer: WebGPURenderer) => void;
  readonly port: (renderer: PortRenderer) => Effect.Effect<unknown>;
}

/** @hime5 effect-three.pixel-match.cleared-view */
export const VIEW = { fov: 50, near: 0.1, far: 50, eye: { x: 1.1, y: 0.8, zz: 2.4 } } as const;

type Tint = Parameters<PortRenderer["setClearColor"]>[0];

/** @hime5 effect-three.pixel-match.cleared-port-view */
export const PORT_VIEW = cameraLookAt(
  perspectiveCamera({
    fovDegrees: VIEW.fov,
    aspect: 1,
    near: VIEW.near,
    far: VIEW.far,
    position: VIEW.eye,
    depthMode: "webgpu-zero-to-one",
  }),
  { x: 0, y: 0, zz: 0 },
);

export const tinted = (rgb: Tint): ClearedStep => ({
  upstream: (renderer): void => {
    renderer.setClearColor(new Color(rgb.red, rgb.green, rgb.blue), WHOLE);
  },
  port: (renderer) => renderer.setClearColor(rgb),
});

export const clearedTo = ({
  depth = WHOLE,
  stencil = NOTHING,
}: Readonly<{ depth?: number; stencil?: number }>): ClearedStep => ({
  upstream: (renderer): void => {
    renderer.setClearDepth(depth);
    renderer.setClearStencil(stencil);
  },
  port: (renderer) =>
    Effect.andThen(renderer.setClearDepth(depth), renderer.setClearStencil(stencil)),
});

export const automatic = (parts: Parts): ClearedStep => ({
  upstream: (renderer): void => {
    Object.assign(renderer, {
      autoClearColor: parts.color ?? true,
      autoClearDepth: parts.depth ?? true,
      autoClearStencil: parts.stencil ?? true,
    });
  },
  port: (renderer) => renderer.setAutoClear(parts),
});

export const cleared = (parts: Parts): ClearedStep => ({
  upstream: (renderer): void => {
    renderer.clear(parts.color, parts.depth, parts.stencil);
  },
  port: (renderer) => renderer.clear(parts),
});

/** @hime5 effect-three.pixel-match.cleared-box */
export interface DrawnBox {
  readonly id: string;
  readonly size: number;
  readonly color: Tint;
  readonly stencilRef?: number;
}

const upstreamBoxMaterial = ({ color, stencilRef }: DrawnBox): MeshBasicNodeMaterial => {
  const material = new MeshBasicNodeMaterial({
    color: new Color(color.red, color.green, color.blue),
  });
  if (Predicate.isUndefined(stencilRef)) {
    return material;
  }
  return Object.assign(material, {
    stencilWrite: true,
    stencilFunc: EqualStencilFunc,
    stencilRef,
  });
};

const portStencil = ({
  stencilRef,
}: DrawnBox): Pick<
  NonNullable<Parameters<typeof createMeshBasicNodeMaterial>[0]>,
  "stencilFunc" | "stencilRef" | "stencilWrite"
> => {
  if (Predicate.isUndefined(stencilRef)) {
    return {};
  }
  return { stencilWrite: true, stencilFunc: "equal", stencilRef };
};

export const boxed = (box: DrawnBox): ClearedStep => ({
  upstream: (renderer): void => {
    const scene = new Scene();
    const geometry = new BoxGeometry(box.size, box.size, box.size);
    scene.add(new Mesh(geometry, upstreamBoxMaterial(box)));
    renderer.render(scene, viewCenter(VIEW));
  },
  port: (renderer): Effect.Effect<unknown> => {
    const { id, size, color } = box;
    const geometry = boxGeometry({ width: size, height: size, depth: size });
    const mesh = meshNode({ id, materialId: id, geometry });
    return renderer.renderScene({
      scene: sceneNode({ id: "root", children: [mesh] }),
      camera: PORT_VIEW,
      materials: { [id]: createMeshBasicNodeMaterial({ id, color, ...portStencil(box) }) },
    });
  },
});
