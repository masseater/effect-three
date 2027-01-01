import { HALF, ONE, QUARTER, ZERO } from "@effect-three/core/numbers";
import {
  tslBloom,
  tslFxaa,
  tslGtao,
  tslPass,
  tslRenderOutput,
  tslRtt,
} from "@effect-three/renderer/postprocessing";
import { basicMaterial } from "@effect-three/shading/materials";
import { cameraLookAt, perspectiveCamera } from "@effect-three/spatial/cameras";
import { boxGeometry, sphereGeometry } from "@effect-three/spatial/geometry";
import { meshNode, sceneNode } from "@effect-three/spatial/scene";
import { tslUv, tslVec3, tslVec4 } from "@effect-three/tsl/tsl";
import { Option } from "effect";

import { GLOW, IMAGE, SHADE, VIEW } from "./post-view.ts";
import type { ShadeOptions } from "./post-view.ts";

export type PortImage = ReturnType<typeof tslRtt>;

const makeImage = (): PortImage => {
  const spot = tslUv();
  const edge = spot.x.add(spot.y.mul(IMAGE.tilt)).greaterThan(IMAGE.edge);
  const ring = spot.sub(QUARTER).length().lessThan(IMAGE.ring);
  const red = ring.select(IMAGE.bright, ZERO);
  const green = edge.select(ONE, ZERO);
  const blue = edge.select(HALF, spot.x);
  return tslRtt(tslVec4(red, green, blue, ONE));
};

const makePass = (): ReturnType<typeof tslPass> => {
  const { floor, ball } = VIEW;
  const children = [
    meshNode({
      id: "floor",
      geometry: boxGeometry(floor),
      materialId: "plain",
      position: { x: ZERO, y: floor.y, zz: ZERO },
    }),
    meshNode({
      id: "ball",
      geometry: sphereGeometry(ball.radius, ball.widthSegments, ball.heightSegments),
      materialId: "plain",
      position: { x: ball.x, y: ZERO, zz: ZERO },
    }),
  ];
  const camera = cameraLookAt(
    perspectiveCamera({
      fovDegrees: VIEW.fov,
      aspect: ONE,
      near: VIEW.near,
      far: VIEW.far,
      position: VIEW.eye,
    }),
    { x: ZERO, y: ZERO, zz: ZERO },
  );
  const scene = sceneNode({ id: "post-root", children });
  return tslPass(scene, camera, { materials: { plain: basicMaterial({ id: "plain" }) } });
};

const makeShade = (options: ShadeOptions): PortImage => {
  const seen = makePass();
  const depth = seen.getTextureNode("depth");
  const shade = tslGtao(depth, Option.getOrNull(Option.none()), seen.camera);
  shade.resolutionScale = options.resolutionScale;
  shade.radius.value = SHADE.radius;
  shade.thickness.value = SHADE.thickness;
  shade.scale.value = SHADE.scale;
  shade.samples.value = options.samples;
  const level = tslVec3(shade.getTextureNode().x);
  return tslRtt(tslVec4(level, ONE));
};

const makeOutput = (): PortImage => {
  const color = tslVec4(makeImage().rgb, IMAGE.alpha);
  return tslRtt(tslRenderOutput(color, { toneMapping: "aces-filmic" }));
};

/** @hime5 effect-three.pixel-match.post-port.images */
export const PORT_POST = {
  glow: (): PortImage => tslRtt(tslBloom(makeImage(), GLOW)),
  plainGlow: (): PortImage => tslRtt(tslBloom(makeImage()).mul(QUARTER)),
  smooth: (): PortImage => tslRtt(tslFxaa(makeImage())),
  output: makeOutput,
  shade: makeShade,
} as const;
