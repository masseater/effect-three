import { NOTHING, WHOLE } from "@effect-three/numbers";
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

/** @hime5 effect-three.pixel-match.post-port.sample-table */
const SAMPLE = { quarter: 0.25, half: 0.5 } as const;

export type PortImage = ReturnType<typeof tslRtt>;

const makeImage = (): PortImage => {
  const spot = tslUv();
  const edge = spot.x.add(spot.y.mul(IMAGE.tilt)).greaterThan(IMAGE.edge);
  const ring = spot.sub(SAMPLE.quarter).length().lessThan(IMAGE.ring);
  const red = ring.select(IMAGE.bright, NOTHING);
  const green = edge.select(WHOLE, NOTHING);
  const blue = edge.select(SAMPLE.half, spot.x);
  return tslRtt(tslVec4(red, green, blue, WHOLE));
};

const makePass = (): ReturnType<typeof tslPass> => {
  const { floor, ball } = VIEW;
  const children = [
    meshNode({
      id: "floor",
      geometry: boxGeometry(floor),
      materialId: "plain",
      position: { x: 0, y: floor.y, zz: 0 },
    }),
    meshNode({
      id: "ball",
      geometry: sphereGeometry(ball),
      materialId: "plain",
      position: { x: ball.x, y: 0, zz: 0 },
    }),
  ];
  const camera = cameraLookAt(
    perspectiveCamera({
      fovDegrees: VIEW.fov,
      aspect: 1,
      near: VIEW.near,
      far: VIEW.far,
      position: VIEW.eye,
    }),
    { x: 0, y: 0, zz: 0 },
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
  return tslRtt(tslVec4(level, WHOLE));
};

const makeOutput = (): PortImage => {
  const color = tslVec4(makeImage().rgb, IMAGE.alpha);
  return tslRtt(tslRenderOutput(color, { toneMapping: "aces-filmic" }));
};

/** @hime5 effect-three.pixel-match.post-port.images */
export const PORT_POST = {
  glow: (): PortImage => tslRtt(tslBloom(makeImage(), GLOW)),
  plainGlow: (): PortImage => tslRtt(tslBloom(makeImage()).mul(SAMPLE.quarter)),
  smooth: (): PortImage => tslRtt(tslFxaa(makeImage())),
  output: makeOutput,
  shade: makeShade,
  picture: (): PortImage => tslRtt(makePass().getTextureNode()),
} as const;
