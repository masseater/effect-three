import { WHOLE, Z_OFFSET } from "@effect-three/numbers";
import { basicMaterial, createNodeMaterial } from "@effect-three/shading/materials";
import {
  boxGeometry,
  createBufferAttribute,
  createBufferGeometryHandle,
  createInstancedBufferAttribute,
  sphereGeometry,
} from "@effect-three/spatial/geometry";
import {
  createMesh,
  createMultiDrawMesh,
  createSceneHandle,
  meshNode,
  sceneNode,
} from "@effect-three/spatial/scene";
import { tslAttribute, tslPositionGeometry, tslVec4 } from "@effect-three/tsl/tsl";
import { Array as EffArray, Record as EffRecord } from "effect";
import { attribute, positionGeometry, vec4 } from "three/tsl";
import {
  AddEquation,
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  CustomBlending,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  MultiplyBlending,
  NoBlending,
  OneFactor,
  OneMinusSrcAlphaFactor,
  SphereGeometry,
  SubtractiveBlending,
} from "three/webgpu";
import type { MeshBasicMaterialParameters } from "three/webgpu";

import type { SurfaceCase } from "#/scenes.ts";

/** @hime5 effect-three.pixel-match.draw-cases.sample-table */
const SAMPLE = { n3: 3 } as const;

type SceneSource = NonNullable<SurfaceCase["scene"]>;

/** @hime5 effect-three.pixel-match.draw-view */
const VIEW = {
  wall: { width: 3, height: 1.3, depth: 0.2 },
  wallDepth: -1.2,
  ball: { radius: 1, widthSegments: 32, heightSegments: 16 },
  quadScale: 0.6,
} as const;

/** @hime5 effect-three.pixel-match.draw-wall-color */
const WALL = { red: 0.3, green: 0.6, blue: 0.2 } as const;

/** @hime5 effect-three.pixel-match.draw-veil-color */
const VEIL = { red: 0.7, green: 0.2, blue: 0.5 } as const;

const packed = (rows: readonly Readonly<Record<string, number>>[]): readonly number[] =>
  EffArray.flatMap(EffRecord.values<string, number>)(rows);

/** @hime5 effect-three.pixel-match.draw-quad */
const QUAD = {
  position: new Float32Array(
    packed([
      { x: -1, y: -1, zz: 0 },
      { x: 1, y: -1, zz: 0 },
      { x: 1, y: 1, zz: 0 },
      { x: -1, y: 1, zz: 0 },
    ]),
  ),
  index: new Uint16Array(
    packed([
      { from: 0, over: 1, to: 2 },
      { from: 0, over: 2, to: 3 },
    ]),
  ),
  offsets: new Float32Array(
    packed([
      { x: -0.6, y: 0.3, zz: 0, size: 0.8 },
      { x: 0.5, y: -0.2, zz: 0.4, size: 0.5 },
      { x: 0.1, y: 0.6, zz: -0.3, size: 0.9 },
      { x: 9, y: 9, zz: 9, size: 1 },
    ]),
  ),
  tints: new Float32Array(
    packed([
      { red: 0.9, green: 0.1, blue: 0.2, alpha: 0.5 },
      { red: 0.1, green: 0.8, blue: 0.3, alpha: 0.7 },
      { red: 0.2, green: 0.3, blue: 0.9, alpha: 0.2 },
      { red: 1, green: 1, blue: 1, alpha: 1 },
    ]),
  ),
  drawn: 3,
  width: 4,
} as const;

/** @hime5 effect-three.pixel-match.draw-spans */
const SPANS = [
  { start: 0, count: 1200 },
  { start: 1500, count: 600 },
  { start: 2400, count: 480 },
] as const;

/** @hime5 effect-three.pixel-match.behind-wall */
export const BEFORE_WALL: SceneSource = {
  upstream: (material) => {
    const back = new MeshBasicNodeMaterial();
    back.color.setRGB(WALL.red, WALL.green, WALL.blue);
    const { width, height, depth } = VIEW.wall;
    const wall = new Mesh(new BoxGeometry(width, height, depth), back);
    wall.position.setComponent(Z_OFFSET, VIEW.wallDepth);
    const { radius, widthSegments, heightSegments } = VIEW.ball;
    return [wall, new Mesh(new SphereGeometry(radius, widthSegments, heightSegments), material)];
  },
  port: (material) => {
    const { radius, widthSegments, heightSegments } = VIEW.ball;
    const wall = meshNode({
      id: "wall",
      materialId: "wall",
      geometry: boxGeometry(VIEW.wall),
      position: { x: 0, y: 0, zz: VIEW.wallDepth },
    });
    const ball = meshNode({
      id: "ball",
      materialId: "veil",
      geometry: sphereGeometry({ radius, widthSegments, heightSegments }),
    });
    return {
      scene: sceneNode({ id: "root", children: [wall, ball] }),
      materials: { wall: basicMaterial({ id: "wall", color: WALL }), veil: material },
    };
  },
};

/** @hime5 effect-three.pixel-match.blend-recipe */
interface BlendRecipe {
  readonly name: string;
  readonly upstream: MeshBasicMaterialParameters;
  readonly port: NonNullable<Parameters<typeof basicMaterial>[0]>;
}

const blendCase = ({ name, upstream, port }: BlendRecipe): SurfaceCase => ({
  name,
  upstream: (): MeshBasicNodeMaterial => {
    const material = new MeshBasicNodeMaterial({ opacity: 0.5, ...upstream });
    material.color.setRGB(VEIL.red, VEIL.green, VEIL.blue);
    return material;
  },
  port: (id) => basicMaterial({ id, color: VEIL, opacity: 0.5, ...port }),
  lights: [],
  scene: BEFORE_WALL,
});

/** @hime5 effect-three.pixel-match.blend-recipes */
const BLEND_RECIPES: readonly BlendRecipe[] = [
  { name: "opaque ignores opacity", upstream: {}, port: {} },
  { name: "normal blending", upstream: { transparent: true }, port: { transparent: true } },
  {
    name: "premultiplied normal blending",
    upstream: { transparent: true, premultipliedAlpha: true },
    port: { transparent: true, premultipliedAlpha: true },
  },
  {
    name: "additive blending",
    upstream: { transparent: true, blending: AdditiveBlending },
    port: { transparent: true, blending: "additive" },
  },
  {
    name: "premultiplied additive blending",
    upstream: { transparent: true, blending: AdditiveBlending, premultipliedAlpha: true },
    port: { transparent: true, blending: "additive", premultipliedAlpha: true },
  },
  {
    name: "subtractive blending",
    upstream: { transparent: true, blending: SubtractiveBlending, premultipliedAlpha: true },
    port: { transparent: true, blending: "subtractive", premultipliedAlpha: true },
  },
  {
    name: "multiply blending",
    upstream: { transparent: true, blending: MultiplyBlending, premultipliedAlpha: true },
    port: { transparent: true, blending: "multiply", premultipliedAlpha: true },
  },
  {
    name: "no blending",
    upstream: { transparent: true, blending: NoBlending, opacity: 1 },
    port: { transparent: true, blending: "none", opacity: 1 },
  },
  {
    name: "custom blending",
    upstream: {
      transparent: true,
      blending: CustomBlending,
      blendEquation: AddEquation,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
    },
    port: {
      transparent: true,
      blending: "custom",
      blendEquation: "add",
      blendSrc: "one",
      blendDst: "one-minus-src-alpha",
    },
  },
];

const upstreamBatch = (): InstancedBufferGeometry => {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(QUAD.position, SAMPLE.n3));
  geometry.setIndex(new BufferAttribute(QUAD.index, WHOLE));
  geometry.setAttribute("offset", new InstancedBufferAttribute(QUAD.offsets, QUAD.width));
  geometry.setAttribute("tint", new InstancedBufferAttribute(QUAD.tints, QUAD.width));
  geometry.instanceCount = QUAD.drawn;
  return geometry;
};

const portBatch = (): ReturnType<typeof createBufferGeometryHandle> => {
  const geometry = createBufferGeometryHandle();
  geometry.setAttribute("position", createBufferAttribute(QUAD.position, SAMPLE.n3));
  geometry.setIndex(createBufferAttribute(QUAD.index, WHOLE));
  geometry.setAttribute("offset", createInstancedBufferAttribute(QUAD.offsets, QUAD.width));
  geometry.setAttribute("tint", createInstancedBufferAttribute(QUAD.tints, QUAD.width));
  geometry.instanceCount = QUAD.drawn;
  return geometry;
};

/** @hime5 effect-three.pixel-match.batch-case */
const BATCH_CASE: SurfaceCase = {
  name: "instanced quads with custom blending",
  upstream: () => {
    const material = new MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      forceSinglePass: true,
      blending: CustomBlending,
      blendEquation: AddEquation,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
    });
    const offset = attribute<"vec4">("offset", "vec4");
    material.positionNode = positionGeometry.mul(VIEW.quadScale).mul(offset.w).add(offset.xyz);
    material.colorNode = vec4(attribute<"vec4">("tint", "vec4"));
    return material;
  },
  port: (id) => {
    const offset = tslAttribute("offset", "vec4");
    return createNodeMaterial({
      id,
      transparent: true,
      depthWrite: false,
      side: "double",
      forceSinglePass: true,
      blending: "custom",
      blendSrc: "one",
      blendDst: "one-minus-src-alpha",
      positionNode: tslPositionGeometry().mul(VIEW.quadScale).mul(offset.ww).add(offset.xyz),
      colorNode: tslVec4(tslAttribute("tint", "vec4")),
    }).toDescriptor();
  },
  lights: [],
  scene: {
    upstream: (material) => [
      Object.assign(new Mesh(upstreamBatch(), material), { frustumCulled: false }),
    ],
    port: (material) => {
      const scene = createSceneHandle();
      scene.add(createMesh(portBatch(), material, { frustumCulled: false }));
      return { scene, materials: {} };
    },
  },
};

/** @hime5 effect-three.pixel-match.multi-draw-case */
const MULTI_DRAW_CASE: SurfaceCase = {
  name: "several ranges of one geometry",
  upstream: () => {
    const material = new MeshBasicNodeMaterial();
    material.color.setRGB(VEIL.red, VEIL.green, VEIL.blue);
    return material;
  },
  port: (id) => basicMaterial({ id, color: VEIL }),
  lights: [],
  scene: {
    upstream: (material) => {
      const { radius, widthSegments, heightSegments } = VIEW.ball;
      return EffArray.map(({ start, count }: (typeof SPANS)[number]) => {
        const geometry = new SphereGeometry(radius, widthSegments, heightSegments);
        geometry.setDrawRange(start, count);
        return new Mesh(geometry, material);
      })(SPANS);
    },
    port: (material) => {
      const { radius, widthSegments, heightSegments } = VIEW.ball;
      const scene = createSceneHandle();
      const geometry = sphereGeometry({ radius, widthSegments, heightSegments });
      scene.add(createMultiDrawMesh(geometry, material, { maxDraws: SPANS.length, ranges: SPANS }));
      return { scene, materials: {} };
    },
  },
};

/** @hime5 effect-three.pixel-match.draw-cases */
export const DRAW_CASES: readonly SurfaceCase[] = [
  ...EffArray.map(blendCase)(BLEND_RECIPES),
  BATCH_CASE,
  MULTI_DRAW_CASE,
];
