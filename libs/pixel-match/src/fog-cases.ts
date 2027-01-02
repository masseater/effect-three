import { HALF, ONE, TWO } from "@effect-three/core/numbers";
import { fog, fogExp2 } from "@effect-three/shading/lights";
import {
  basicMaterial,
  createMeshBasicNodeMaterial,
  createSpriteNodeMaterial,
  standardMaterial,
} from "@effect-three/shading/materials";
import { sphereGeometry } from "@effect-three/spatial/geometry";
import { createMesh, createSceneHandle, createSprite } from "@effect-three/spatial/scene";
import {
  tslCameraProjectionMatrix,
  tslCameraViewMatrix,
  tslExponentialHeightFogFactor,
  tslFog,
  tslOutput,
  tslPositionLocal,
  tslPositionView,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";
import {
  cameraProjectionMatrix,
  cameraViewMatrix,
  exponentialHeightFogFactor,
  float,
  fog as fogNode,
  output,
  positionLocal,
  positionView,
  vec3,
  vec4,
} from "three/tsl";
import {
  Color,
  Fog,
  FogExp2,
  Mesh,
  MeshBasicMaterial,
  MeshBasicNodeMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  Sprite,
  SpriteNodeMaterial,
} from "three/webgpu";
import type { Object3D } from "three/webgpu";

import type { SurfaceCase } from "./scenes.ts";
import { ALL_LIGHTS } from "./surface-cases.ts";

/** @hime5 effect-three.pixel-match.fog-tints */
const TINT = {
  mist: { red: 0.3, green: 0.5, blue: 0.8 },
  ball: { red: 0.9, green: 0.4, blue: 0.2 },
} as const;

/** @hime5 effect-three.pixel-match.fog-reach */
const REACH = {
  near: 1.8,
  far: 3.6,
  density: 0.35,
  height: 0.4,
  fine: 32,
  coarse: 16,
  leastLit: 60,
} as const;

/** @hime5 effect-three.pixel-match.fog-pose */
const POSE = { scale: 1.4, zz: -0.8 } as const;

type PortMaterial = ReturnType<SurfaceCase["port"]>;
type PortScene = ReturnType<NonNullable<SurfaceCase["scene"]>["port"]>;

const upstreamColor = ({ red, green, blue }: (typeof TINT)[keyof typeof TINT]): Color =>
  new Color().setRGB(red, green, blue);

/** @hime5 effect-three.pixel-match.fog-linear */
const LINEAR: NonNullable<SurfaceCase["fog"]> = {
  upstream: Object.assign(new Fog(ONE, REACH.near, REACH.far), { color: upstreamColor(TINT.mist) }),
  port: fog({ color: TINT.mist, near: REACH.near, far: REACH.far }),
};

/** @hime5 effect-three.pixel-match.fog-dense */
const DENSE: NonNullable<SurfaceCase["fog"]> = {
  upstream: Object.assign(new FogExp2(ONE, REACH.density), { color: upstreamColor(TINT.mist) }),
  port: fogExp2({ color: TINT.mist, density: REACH.density }),
};

const upstreamNodes = (nodes: Partial<MeshBasicNodeMaterial>): MeshBasicNodeMaterial =>
  Object.assign(new MeshBasicNodeMaterial(), { color: upstreamColor(TINT.ball) }, nodes);

/** @hime5 effect-three.pixel-match.fog-cases */
export const FOG_CASES: readonly SurfaceCase[] = [
  {
    name: "ball in linear fog",
    upstream: () => new MeshStandardMaterial({ color: upstreamColor(TINT.ball) }),
    port: (id) => standardMaterial({ id, color: TINT.ball }),
    lights: ALL_LIGHTS,
    hasFloor: true,
    fog: LINEAR,
  },
  {
    name: "ball in exponential fog",
    upstream: () => new MeshStandardMaterial({ color: upstreamColor(TINT.ball) }),
    port: (id) => standardMaterial({ id, color: TINT.ball }),
    lights: ALL_LIGHTS,
    hasFloor: true,
    fog: DENSE,
  },
  {
    name: "ball that ignores fog",
    upstream: () => new MeshBasicMaterial({ color: upstreamColor(TINT.ball), fog: false }),
    port: (id) => basicMaterial({ id, color: TINT.ball, fog: false }),
    lights: [],
    fog: DENSE,
  },
  {
    name: "see-through ball in fog",
    upstream: () =>
      new MeshBasicMaterial({
        color: upstreamColor(TINT.ball),
        transparent: true,
        opacity: HALF,
        premultipliedAlpha: true,
      }),
    port: (id) =>
      basicMaterial({
        id,
        color: TINT.ball,
        transparent: true,
        opacity: HALF,
        premultipliedAlpha: true,
      }),
    lights: [],
    fog: LINEAR,
  },
  {
    name: "output node over fog",
    upstream: () => upstreamNodes({ outputNode: vec4(output.rgb.mul(HALF), output.a) }),
    port: (id): PortMaterial => {
      const surface = tslOutput();
      const outputNode = tslVec4(surface.xyz.mul(HALF), surface.ww);
      return createMeshBasicNodeMaterial({ id, color: TINT.ball, outputNode }).toDescriptor();
    },
    lights: [],
    fog: LINEAR,
  },
  {
    name: "fog on a ball placed by a vertex node",
    leastLit: REACH.leastLit,
    upstream: (): MeshBasicNodeMaterial => {
      const placed = vec4(positionLocal.mul(HALF).add(vec3(HALF, ONE, ONE).mul(HALF)), ONE);
      const vertexNode = cameraProjectionMatrix.mul(cameraViewMatrix).mul(placed);
      return upstreamNodes({ vertexNode });
    },
    port: (id): PortMaterial => {
      const moved = tslPositionLocal()
        .mul(HALF)
        .add(tslVec3(HALF, ONE, ONE).mul(HALF));
      const camera = tslCameraProjectionMatrix().mul(tslCameraViewMatrix());
      const vertexNode = camera.mul(tslVec4(moved, ONE));
      return createMeshBasicNodeMaterial({ id, color: TINT.ball, vertexNode }).toDescriptor();
    },
    lights: [],
    fog: LINEAR,
  },
  {
    name: "fog that lies low",
    upstream: (): MeshBasicNodeMaterial => {
      const thick = exponentialHeightFogFactor(float(ONE), float(REACH.height));
      const mist = vec3(TINT.mist.red, TINT.mist.green, TINT.mist.blue);
      return upstreamNodes({ outputNode: fogNode(mist, thick) });
    },
    port: (id): PortMaterial => {
      const thick = tslExponentialHeightFogFactor(ONE, REACH.height);
      const mist = tslVec3(TINT.mist.red, TINT.mist.green, TINT.mist.blue);
      const outputNode = tslFog(mist, thick);
      return createMeshBasicNodeMaterial({ id, color: TINT.ball, outputNode }).toDescriptor();
    },
    lights: [],
  },
  {
    name: "sprite in fog",
    leastLit: REACH.leastLit,
    upstream: (): SpriteNodeMaterial => {
      const material = new SpriteNodeMaterial();
      const depth = positionView.z.negate().div(TWO).fract();
      return Object.assign(material, { colorNode: vec3(depth, ONE, HALF) });
    },
    port: (id): PortMaterial => {
      const depth = tslPositionView().zz.negate().div(TWO).fract();
      return createSpriteNodeMaterial({ id, colorNode: tslVec3(depth, ONE, HALF) }).toDescriptor();
    },
    lights: [],
    fog: LINEAR,
    scene: {
      upstream: (material): readonly Object3D[] => {
        const sprite = Object.assign(new Sprite(), { material });
        sprite.translateZ(POSE.zz);
        sprite.scale.setScalar(POSE.scale);
        const ball = new Mesh(
          new SphereGeometry(HALF, REACH.fine, REACH.coarse),
          new MeshBasicMaterial(),
        );
        return [sprite, ball];
      },
      port: (material): PortScene => {
        const scene = createSceneHandle({ fog: LINEAR.port });
        const sprite = createSprite(material, {
          position: { x: 0, y: 0, zz: POSE.zz },
          scale: { x: POSE.scale, y: POSE.scale, zz: POSE.scale },
        });
        const geometry = sphereGeometry({
          radius: HALF,
          widthSegments: REACH.fine,
          heightSegments: REACH.coarse,
        });
        scene.add(sprite, createMesh(geometry, basicMaterial({ id: "white" })));
        return { scene, materials: {} };
      },
    },
  },
];
