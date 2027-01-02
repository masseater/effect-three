import { NOTHING, WHOLE } from "@effect-three/numbers";
import { Option } from "effect";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { fxaa } from "three/addons/tsl/display/FXAANode.js";
import { ao } from "three/addons/tsl/display/GTAONode.js";
import { float, pass, renderOutput, rtt, uv, vec3, vec4 } from "three/tsl";
import {
  ACESFilmicToneMapping,
  BoxGeometry,
  ConvertNode,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  SRGBColorSpace,
  Scene,
  SphereGeometry,
} from "three/webgpu";

import { GLOW, IMAGE, SHADE, VIEW } from "./post-view.ts";
import type { ShadeOptions } from "./post-view.ts";

/** @hime5 effect-three.pixel-match.post-upstream.sample-table */
const SAMPLE = { quarter: 0.25, half: 0.5 } as const;

export type UpstreamImage = ReturnType<typeof rtt>;

const makeImage = (): UpstreamImage => {
  const spot = uv();
  const edge = spot.x.add(spot.y.mul(IMAGE.tilt)).greaterThan(IMAGE.edge);
  const ring = spot.sub(SAMPLE.quarter).length().lessThan(IMAGE.ring);
  const red = ring.select(float(IMAGE.bright), float(NOTHING));
  const green = edge.select(float(WHOLE), float(NOTHING));
  const blue = edge.select(float(SAMPLE.half), spot.x);
  return rtt(vec4(red, green, blue, WHOLE));
};

const makeScene = (): Scene => {
  const { floor, ball } = VIEW;
  const material = new MeshBasicMaterial();
  const box = new Mesh(new BoxGeometry(floor.width, floor.height, floor.depth), material);
  box.position.y = floor.y;
  const sphere = new SphereGeometry(ball.radius, ball.widthSegments, ball.heightSegments);
  const round = new Mesh(sphere, material);
  round.position.x = ball.x;
  return new Scene().add(box, round);
};

const makeCamera = (): PerspectiveCamera => {
  const { eye } = VIEW;
  const camera = new PerspectiveCamera(VIEW.fov, WHOLE, VIEW.near, VIEW.far);
  camera.position.set(eye.x, eye.y, eye.zz);
  camera.lookAt(NOTHING, NOTHING, NOTHING);
  return camera;
};

const makeShade = (options: ShadeOptions): UpstreamImage => {
  const camera = makeCamera();
  const depth = pass(makeScene(), camera).getTextureNode("depth");
  const shade = ao(depth, depth, camera);
  Object.assign(shade, {
    normalNode: Option.getOrNull(Option.none()),
    resolutionScale: options.resolutionScale,
  });
  shade.radius.value = SHADE.radius;
  shade.thickness.value = SHADE.thickness;
  shade.scale.value = SHADE.scale;
  shade.samples.value = options.samples;
  const level = vec3(shade.getTextureNode().r);
  return rtt(vec4(level, WHOLE));
};

const asImage = (source: object): UpstreamImage => {
  const converted = new ConvertNode(vec4(NOTHING), "vec4");
  return rtt(Object.assign(converted, { node: source }));
};

const makeOutput = (): UpstreamImage => {
  const color = vec4(makeImage().rgb, IMAGE.alpha);
  return asImage(renderOutput(color, ACESFilmicToneMapping, SRGBColorSpace));
};

/** @hime5 effect-three.pixel-match.post-upstream.blank */
const BLANK = vec4(NOTHING);

const makeGlow = (): UpstreamImage => {
  const glow = bloom(BLANK, GLOW.strength, GLOW.radius, GLOW.threshold);
  return asImage(Object.assign(glow, { inputNode: makeImage() }));
};

const makePlainGlow = (): UpstreamImage => {
  const glow = Object.assign(bloom(BLANK), { inputNode: makeImage() });
  return asImage(glow.mul(SAMPLE.quarter));
};

/** @hime5 effect-three.pixel-match.post-upstream.images */
export const UPSTREAM_POST = {
  glow: makeGlow,
  plainGlow: makePlainGlow,
  smooth: (): UpstreamImage => asImage(Object.assign(fxaa(BLANK), { textureNode: makeImage() })),
  output: makeOutput,
  shade: makeShade,
  picture: (): UpstreamImage => asImage(pass(makeScene(), makeCamera())),
} as const;
