import { WHOLE } from "@effect-three/numbers";
import {
  basicMaterial,
  createPointsNodeMaterial,
  createSpriteNodeMaterial,
  lineBasicMaterial,
  lineDashedMaterial,
  pointsMaterial,
  spriteMaterial,
} from "@effect-three/shading/materials";
import {
  bufferAttribute,
  bufferGeometry,
  computeLineDistances,
  sphereGeometry,
} from "@effect-three/spatial/geometry";
import {
  createLineSegments,
  createSceneHandle,
  lineLoopNode,
  lineNode,
  lineSegmentsNode,
  meshNode,
  pointsNode,
  sceneNode,
  spriteNode,
} from "@effect-three/spatial/scene";
import { tslFloat, tslInstanceIndex, tslVec2, tslVec3 } from "@effect-three/tsl/tsl";
import { Array as EffArray, Record as EffRecord } from "effect";
import { float, instanceIndex, vec2, vec3 } from "three/tsl";
import {
  BufferGeometry,
  Float32BufferAttribute,
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  Points,
  PointsMaterial,
  PointsNodeMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SpriteNodeMaterial,
} from "three/webgpu";
import type { Material, Object3D } from "three/webgpu";

import type { SurfaceCase } from "#/scenes.ts";

/** @hime5 effect-three.pixel-match.mark-cases.sample-table */
const SAMPLE = { half: 0.5, n3: 3 } as const;

type PortMaterial = ReturnType<SurfaceCase["port"]>;

type PortScene = ReturnType<NonNullable<SurfaceCase["scene"]>["port"]>;

type PortNode = ReturnType<typeof meshNode>;

/** @hime5 effect-three.pixel-match.mark-recipe */
interface MarkRecipe {
  readonly name: string;
  readonly materials: Pick<SurfaceCase, "upstream" | "port">;
  readonly upstream: (material: Material) => Object3D;
  readonly port: (drawn: Readonly<{ id: string; materialId: string }>) => PortNode;
}

/** @hime5 effect-three.pixel-match.mark-least-lit */
const LEAST_LIT = 60;

const markCase = (recipe: MarkRecipe): SurfaceCase => ({
  name: recipe.name,
  ...recipe.materials,
  lights: [],
  leastLit: LEAST_LIT,
  scene: {
    upstream: (material) => [recipe.upstream(material)],
    port: (material): PortScene => ({
      scene: sceneNode({
        id: recipe.name,
        children: [recipe.port({ id: "mark", materialId: material.id })],
      }),
      materials: { [material.id]: material },
    }),
  },
});

/** @hime5 effect-three.pixel-match.mark-path */
const PATH = {
  start: { x: -0.93, y: -0.71, zz: 0.21 },
  second: { x: 0.87, y: -0.53, zz: 0.37 },
  third: { x: 0.61, y: 0.83, zz: -0.29 },
  fourth: { x: -0.77, y: 0.67, zz: -0.43 },
  fifth: { x: -0.13, y: 0.09, zz: 0.59 },
  last: { x: 0.33, y: -0.17, zz: 0.11 },
} as const;

type PathPoint = (typeof PATH)[keyof typeof PATH];

const flatten = (points: readonly PathPoint[]): readonly number[] =>
  EffArray.flatMap(({ x, y, zz }: PathPoint) => [x, y, zz])(points);

const pathGeometry = (points: readonly PathPoint[]): BufferGeometry =>
  new BufferGeometry().setAttribute(
    "position",
    new Float32BufferAttribute(flatten(points), SAMPLE.n3),
  );

/** @hime5 effect-three.pixel-match.mark-tint */
const TINT = { red: 1, green: 0.5, blue: 0.2 } as const;

const paint = <
  TMat extends Material & {
    color: { setRGB: (...rgb: readonly [number, number, number]) => unknown };
  },
>(
  material: TMat,
): TMat => {
  material.color.setRGB(TINT.red, TINT.green, TINT.blue);
  return material;
};

const upstreamPath = (): BufferGeometry => pathGeometry(EffRecord.values(PATH));

const closedPath = (): BufferGeometry => pathGeometry([...EffRecord.values(PATH), PATH.start]);

const portPath = (): ReturnType<typeof bufferGeometry> => {
  const positions = new Float32Array(flatten(EffRecord.values(PATH)));
  return bufferGeometry({ position: bufferAttribute(positions, SAMPLE.n3) });
};

/** @hime5 effect-three.pixel-match.mark-plain-lines */
const PLAIN_LINES: MarkRecipe["materials"] = {
  upstream: () => paint(new LineBasicMaterial()),
  port: (id) => lineBasicMaterial({ id, color: TINT }),
};

/** @hime5 effect-three.pixel-match.mark-dashes */
const DASHES = { dashSize: 0.2, gapSize: 0.1, scale: 1.3 } as const;

/** @hime5 effect-three.pixel-match.mark-dashed-lines */
const DASHED_LINES: MarkRecipe["materials"] = {
  upstream: () => paint(new LineDashedMaterial(DASHES)),
  port: (id) => lineDashedMaterial({ id, color: TINT, ...DASHES }),
};

/** @hime5 effect-three.pixel-match.mark-lines */
const LINES: readonly SurfaceCase[] = [
  markCase({
    name: "connected line",
    materials: PLAIN_LINES,
    upstream: (material) => new Line(upstreamPath(), material),
    port: (drawn) => lineNode({ ...drawn, geometry: portPath() }),
  }),
  markCase({
    name: "separate lines",
    materials: PLAIN_LINES,
    upstream: (material) => new LineSegments(upstreamPath(), material),
    port: (drawn) => lineSegmentsNode({ ...drawn, geometry: portPath() }),
  }),
  markCase({
    name: "closed line",
    materials: PLAIN_LINES,
    upstream: (material) => new Line(closedPath(), material),
    port: (drawn) => lineLoopNode({ ...drawn, geometry: portPath() }),
  }),
  markCase({
    name: "dashed line",
    materials: DASHED_LINES,
    upstream: (material) => new Line(upstreamPath(), material).computeLineDistances(),
    port: (drawn) => lineNode({ ...drawn, geometry: computeLineDistances(portPath()) }),
  }),
  {
    ...markCase({
      name: "dashed separate lines",
      materials: DASHED_LINES,
      upstream: (material) => new LineSegments(upstreamPath(), material).computeLineDistances(),
      port: (drawn) => lineSegmentsNode({ ...drawn, geometry: portPath() }),
    }),
    scene: {
      upstream: (material) => [new LineSegments(upstreamPath(), material).computeLineDistances()],
      port: (material: PortMaterial): PortScene => {
        const scene = createSceneHandle();
        scene.add(createLineSegments(portPath(), material).computeLineDistances());
        return { scene, materials: {} };
      },
    },
  },
];

/** @hime5 effect-three.pixel-match.mark-ball */
const BALL = { radius: 1, width: 12, height: 8 } as const;

const upstreamBall = (material: Material): Mesh =>
  new Mesh(new SphereGeometry(BALL.radius, BALL.width, BALL.height), material);

const portBall: MarkRecipe["port"] = (drawn) =>
  meshNode({
    ...drawn,
    geometry: sphereGeometry({
      radius: BALL.radius,
      widthSegments: BALL.width,
      heightSegments: BALL.height,
    }),
  });

/** @hime5 effect-three.pixel-match.mark-wires */
const WIRES: readonly SurfaceCase[] = [
  markCase({
    name: "wireframe",
    materials: {
      upstream: () => paint(new MeshBasicMaterial({ wireframe: true })),
      port: (id) => basicMaterial({ id, color: TINT, wireframe: true }),
    },
    upstream: upstreamBall,
    port: portBall,
  }),
  markCase({
    name: "wireframe without an index",
    materials: {
      upstream: () => paint(new MeshBasicMaterial({ wireframe: true })),
      port: (id) => basicMaterial({ id, color: TINT, wireframe: true }),
    },
    upstream: (material) => new Mesh(upstreamPath(), material),
    port: (drawn) => meshNode({ ...drawn, geometry: portPath() }),
  }),
];

/** @hime5 effect-three.pixel-match.mark-dots */
const DOTS: readonly SurfaceCase[] = [
  markCase({
    name: "points",
    materials: {
      upstream: () => paint(new PointsMaterial({ size: 8 })),
      port: (id) => pointsMaterial({ id, color: TINT, size: 8 }),
    },
    upstream: (material) => new Points(new SphereGeometry(BALL.radius), material),
    port: (drawn) => pointsNode({ ...drawn, geometry: sphereGeometry({ radius: BALL.radius }) }),
  }),
];

/** @hime5 effect-three.pixel-match.mark-sprite-pose */
const POSE = {
  center: { x: 0.2, y: 0.9 },
  scale: { x: 1.3, y: 0.7, zz: 1 },
  position: { x: 0.2, y: 0.1, zz: -0.4 },
  turn: 0.6,
} as const;

const upstreamSprite = (material: Material): Sprite => {
  const sprite = Object.assign(new Sprite(), { material });
  sprite.center.set(POSE.center.x, POSE.center.y);
  sprite.scale.set(POSE.scale.x, POSE.scale.y, POSE.scale.zz);
  sprite.position.set(POSE.position.x, POSE.position.y, POSE.position.zz);
  return sprite;
};

const portSprite: MarkRecipe["port"] = (drawn) => spriteNode({ ...drawn, ...POSE });

/** @hime5 effect-three.pixel-match.mark-row */
const ROW = { count: 3, step: 0.6, lift: 0.2 } as const;

/** @hime5 effect-three.pixel-match.mark-in-a-row */
const IN_A_ROW: Pick<MarkRecipe, "upstream" | "port"> = {
  upstream: (material) => Object.assign(upstreamSprite(material), { count: ROW.count }),
  port: (drawn) => spriteNode({ ...drawn, ...POSE, count: ROW.count }),
};

/** @hime5 effect-three.pixel-match.mark-sprites */
const SPRITES: readonly SurfaceCase[] = [
  markCase({
    name: "turned sprite",
    materials: {
      upstream: () => paint(new SpriteMaterial({ rotation: POSE.turn })),
      port: (id) => spriteMaterial({ id, color: TINT, rotation: POSE.turn }),
    },
    upstream: upstreamSprite,
    port: portSprite,
  }),
  markCase({
    name: "sprite that keeps its size",
    materials: {
      upstream: () => paint(new SpriteMaterial({ sizeAttenuation: false })),
      port: (id) => spriteMaterial({ id, color: TINT, sizeAttenuation: false }),
    },
    upstream: upstreamSprite,
    port: portSprite,
  }),
  markCase({
    name: "row of sprites",
    materials: {
      upstream: () => {
        const material = paint(new SpriteNodeMaterial());
        const along = instanceIndex.toFloat().sub(WHOLE).mul(ROW.step);
        return Object.assign(material, {
          positionNode: vec3(along, ROW.lift, along),
          rotationNode: instanceIndex.toFloat(),
          scaleNode: vec2(SAMPLE.half, ROW.step),
        });
      },
      port: (id) => {
        const index = tslFloat(tslInstanceIndex());
        const along = index.sub(WHOLE).mul(ROW.step);
        return createSpriteNodeMaterial({
          id,
          color: TINT,
          positionNode: tslVec3(along, ROW.lift, along),
          rotationNode: index,
          scaleNode: tslVec2(SAMPLE.half, ROW.step),
        }).toDescriptor();
      },
    },
    ...IN_A_ROW,
  }),
];

/** @hime5 effect-three.pixel-match.mark-spot */
const SPOT = { width: 13, height: 7 } as const;

const spotCase = (sizeAttenuation: boolean): SurfaceCase =>
  markCase({
    name: `spots with size attenuation ${String(sizeAttenuation)}`,
    materials: {
      upstream: () => {
        const material = paint(new PointsNodeMaterial({ size: 1, sizeAttenuation }));
        const along = instanceIndex.toFloat().sub(WHOLE).mul(ROW.step);
        return Object.assign(material, {
          positionNode: vec3(along, ROW.lift, along),
          sizeNode: vec2(SPOT.width, SPOT.height),
          rotationNode: float(POSE.turn),
        });
      },
      port: (id) => {
        const along = tslFloat(tslInstanceIndex()).sub(WHOLE).mul(ROW.step);
        return createPointsNodeMaterial({
          id,
          color: TINT,
          sizeAttenuation,
          positionNode: tslVec3(along, ROW.lift, along),
          sizeNode: tslVec2(SPOT.width, SPOT.height),
          rotationNode: tslFloat(POSE.turn),
        }).toDescriptor();
      },
    },
    ...IN_A_ROW,
  });

/** @hime5 effect-three.pixel-match.mark-cases */
export const MARK_CASES: readonly SurfaceCase[] = [
  ...LINES,
  ...WIRES,
  ...DOTS,
  ...SPRITES,
  spotCase(true),
  spotCase(false),
];
