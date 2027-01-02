import { layerTest } from "@effect-three/spatial/scene";
import { Array as EffArray, Option, Predicate } from "effect";

import { isMutableCamera } from "#/camera/index.ts";
import { isMutableSceneGraph, normalizeCameraInput } from "#/renderer/scene-input/index.ts";
import type { SceneRenderInput } from "#/renderer/scene-input/index.ts";
import type { LightDescriptor } from "#/types.ts";

/** @hime5 effect-three.renderer.scene-graph-lights.light-node */
interface LightNode {
  readonly layers: Readonly<{ mask: number }>;
  readonly toDescriptor: () => LightDescriptor;
}

const isLightNode = (
  node: Readonly<{ isLight: boolean }>,
): node is Readonly<{ isLight: boolean }> & LightNode =>
  node.isLight && Predicate.hasProperty(node, "toDescriptor");

const refreshMatrices = ({ scene, camera }: SceneRenderInput): void => {
  if (isMutableSceneGraph(scene) && scene.matrixWorldAutoUpdate) {
    scene.updateMatrixWorld();
  }
  if (
    isMutableCamera(camera) &&
    camera.matrixWorldAutoUpdate &&
    Option.isNone(camera.getParent())
  ) {
    camera.updateMatrixWorld();
  }
};

const sceneLights = ({
  scene,
  camera,
  cameraLayers,
}: SceneRenderInput): readonly LightDescriptor[] => {
  const found: LightDescriptor[] = [];
  if (isMutableSceneGraph(scene)) {
    const { layersMask } = normalizeCameraInput(camera, cameraLayers);
    scene.traverseVisible((node) => {
      if (isLightNode(node) && layerTest(node.layers.mask, layersMask)) {
        found.push(node.toDescriptor());
      }
    });
  }
  return found;
};

export const prepareSceneInput = (input: SceneRenderInput): SceneRenderInput => {
  refreshMatrices(input);
  const found = sceneLights(input);
  if (EffArray.isReadonlyArrayNonEmpty(found)) {
    return { ...input, lights: [...(input.lights ?? []), ...found] };
  }
  return input;
};
