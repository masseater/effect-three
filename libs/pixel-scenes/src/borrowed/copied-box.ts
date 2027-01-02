import { quatFromAxisAngle } from "@effect-three/math/math";
import { NOTHING, WHOLE } from "@effect-three/numbers";
import type { GpuRenderer } from "@effect-three/renderer/renderer";
import { basicMaterial } from "@effect-three/shading/materials";
import { perspectiveCamera } from "@effect-three/spatial/cameras";
import { boxGeometry } from "@effect-three/spatial/geometry";
import { meshNode, sceneNode } from "@effect-three/spatial/scene";
import { BoxGeometry, Mesh, MeshBasicNodeMaterial, PerspectiveCamera, Scene } from "three/webgpu";

/** @hime5 effect-three.pixel-match.copied-lens */
const LENS = { fov: 50, near: 1, far: 4, distance: 2.5, turn: 0.6 } as const;

type PortView = Parameters<GpuRenderer["Service"]["renderScene"]>[0];

export const upstreamBox = (): Readonly<{ scene: Scene; camera: PerspectiveCamera }> => {
  const scene = new Scene();
  const box = new Mesh(new BoxGeometry(), new MeshBasicNodeMaterial());
  box.rotation.y = LENS.turn;
  scene.add(box);
  const camera = new PerspectiveCamera(LENS.fov, WHOLE, LENS.near, LENS.far);
  camera.position.set(NOTHING, NOTHING, LENS.distance);
  return { scene, camera };
};

export const portBox = (): PortView => {
  const box = meshNode({
    id: "copied-box",
    materialId: "copied-box",
    geometry: boxGeometry(),
    quaternion: quatFromAxisAngle({ x: 0, y: 1, zz: 0 }, LENS.turn),
  });
  return {
    scene: sceneNode({ id: "copied-root", children: [box] }),
    materials: { "copied-box": basicMaterial({ id: "copied-box" }) },
    camera: perspectiveCamera({
      fovDegrees: LENS.fov,
      aspect: WHOLE,
      near: LENS.near,
      far: LENS.far,
      position: { x: 0, y: 0, zz: LENS.distance },
      depthMode: "webgpu-zero-to-one",
    }),
  };
};
