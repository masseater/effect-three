import { NOTHING } from "@effect-three/numbers";
import {
  basicMaterial,
  lineBasicMaterial,
  pointsMaterial,
  spriteMaterial,
} from "@effect-three/shading/materials";
import { cameraLookAt, perspectiveCamera } from "@effect-three/spatial/cameras";
import { bufferAttribute, bufferGeometry, spriteGeometry } from "@effect-three/spatial/geometry";
import {
  lineLoopNode,
  lineNode,
  lineSegmentsNode,
  meshNode,
  pointsNode,
  sceneNode,
  spriteNode,
} from "@effect-three/spatial/scene";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Effect, Option } from "effect";
import { double, integer, record } from "fast-check";
import { Object3D, PerspectiveCamera } from "three";

import { GpuRenderer, headlessBackendLive } from "./index.ts";

/** @hime5 effect-three.test.headless-marks.sample-table */
const SAMPLE = { half: 0.5 } as const;

/** @hime5 effect-three.test.headless-marks.frame */
const FRAME = {
  size: 32,
  fov: 50,
  near: 0.1,
  far: 20,
  item: 3,
  step: 1,
  pair: 2,
  runs: 20,
} as const;

/** @hime5 effect-three.test.headless-marks.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [FRAME.item];

/** @hime5 effect-three.test.headless-marks.backend */
const BACKEND = headlessBackendLive({
  width: FRAME.size,
  height: FRAME.size,
  toneMapping: "none",
});

/** @hime5 effect-three.test.headless-marks.unit */
const UNIT = double({ min: 0, max: 1, noNaN: true });

/** @hime5 effect-three.test.headless-marks.plan */
const PLAN = record({
  vertices: integer({ min: 2, max: 9 }),
  eyeX: double({ min: -2, max: 2, noNaN: true }),
  eyeY: double({ min: -2, max: 2, noNaN: true }),
  turn: double({ min: -3, max: 3, noNaN: true }),
  wide: double({ min: 0.5, max: 2, noNaN: true }),
  tall: double({ min: 0.5, max: 2, noNaN: true }),
  centerX: UNIT,
  centerY: UNIT,
});

/** @hime5 effect-three.test.headless-marks.plan-type */
interface Plan {
  readonly vertices: number;
  readonly eyeX: number;
  readonly eyeY: number;
  readonly turn: number;
  readonly wide: number;
  readonly tall: number;
  readonly centerX: number;
  readonly centerY: number;
}

type DrawnNode = ReturnType<typeof meshNode>;

const eyeOf = ({ eyeX, eyeY }: Plan): { x: number; y: number; zz: number } => ({
  x: eyeX,
  y: eyeY,
  zz: 4,
});

const turnCard = (plan: Plan): Object3D => {
  const eye = eyeOf(plan);
  const camera = new PerspectiveCamera();
  camera.position.set(eye.x, eye.y, eye.zz);
  camera.lookAt(NOTHING, NOTHING, NOTHING);
  const card = new Object3D();
  card.quaternion.copy(camera.quaternion);
  card.rotateZ(plan.turn);
  return card;
};

const facingCard = (plan: Plan): DrawnNode => {
  const card = turnCard(plan);
  card.translateX((SAMPLE.half - plan.centerX) * plan.wide);
  card.translateY((SAMPLE.half - plan.centerY) * plan.tall);
  const { position, quaternion } = card;
  return meshNode({
    id: "card",
    materialId: "card",
    geometry: spriteGeometry(),
    position: { x: position.x, y: position.y, zz: position.z },
    quaternion: { x: quaternion.x, y: quaternion.y, zz: quaternion.z, ww: quaternion.w },
    scale: { x: plan.wide, y: plan.tall, zz: 1 },
  });
};

const drawNode = Effect.fn(function* drawNode(
  renderer: GpuRenderer["Service"],
  plan: Plan,
  node: DrawnNode,
): Effect.fn.Return<Readonly<{ pixels: string; primitives: number }>> {
  const view = perspectiveCamera({
    fovDegrees: FRAME.fov,
    aspect: 1,
    near: FRAME.near,
    far: FRAME.far,
    position: eyeOf(plan),
  });
  const { triangles } = yield* renderer.renderScene({
    scene: sceneNode({ id: "root", children: [node] }),
    camera: cameraLookAt(view, { x: 0, y: 0, zz: 0 }),
    materials: {
      card: basicMaterial({ id: "card" }),
      line: lineBasicMaterial({ id: "line" }),
      dots: pointsMaterial({ id: "dots" }),
      sprite: spriteMaterial({ id: "sprite", rotation: plan.turn }),
    },
  });
  const pixels = yield* renderer.readPixels();
  return { pixels: String(pixels), primitives: triangles };
});

const countMarks = (
  renderer: GpuRenderer["Service"],
  plan: Plan,
): Effect.Effect<readonly number[]> => {
  const positions = Float32Array.from({ length: plan.vertices * FRAME.item }, (_value, index) =>
    Math.sin(index),
  );
  const geometry = bufferGeometry({ position: bufferAttribute(positions, FRAME.item) });
  const marks = [
    lineNode({ id: "line", materialId: "line", geometry }),
    lineSegmentsNode({ id: "pairs", materialId: "line", geometry }),
    lineLoopNode({ id: "loop", materialId: "line", geometry }),
    pointsNode({ id: "dots", materialId: "dots", geometry }),
  ];
  const countOf = (mark: DrawnNode): Effect.Effect<number> =>
    Effect.map(drawNode(renderer, plan, mark), ({ primitives }) => primitives);
  return Effect.forEach(marks, countOf, { concurrency: 1 });
};

const inspectMarks = Effect.fn(function* inspectMarks(
  plan: Plan,
): Effect.fn.Return<string, never, GpuRenderer> {
  const renderer = yield* GpuRenderer;
  const sprite = spriteNode({
    id: "sprite",
    materialId: "sprite",
    scale: { x: plan.wide, y: plan.tall, zz: 1 },
    center: { x: plan.centerX, y: plan.centerY },
  });
  const drawn = yield* drawNode(renderer, plan, sprite);
  const card = yield* drawNode(renderer, plan, facingCard(plan));
  const isSame = drawn.pixels === card.pixels && drawn.primitives === card.primitives;
  return String([...(yield* countMarks(renderer, plan)), isSame]);
});

oracleProperty({
  id: "effect-three.renderer.headless-draws-marks",
  owns: [
    "src/renderer/headless/headless-sprite.ts#faceCamera",
    "src/renderer/scene-collect/draw-shapes.ts#shapeDraw",
    "src/renderer/headless/headless-line-raster.ts#rasterizeLineRange",
  ],
  law: {
    statement:
      "A sprite covers the same pixels as a card turned towards the camera, and lines and points draw one primitive per segment or vertex.",
    authority: "three@0.188.0 Sprite placement, and the definition of each topology",
    limits: "2 to 9 vertices, eye within 2 units of the view axis.",
  },
  histories: { arbitrary: PLAN, runs: FRAME.runs, fixedSeeds: FIXED_SEEDS },
  model: ({ vertices }) =>
    String([vertices - FRAME.step, Math.floor(vertices / FRAME.pair), vertices, vertices, true]),
  driver: (plan, observe) =>
    Effect.runPromise(
      inspectMarks(plan).pipe(
        Effect.tap((marks) =>
          Effect.sync(() => {
            observe("marks", marks);
          }),
        ),
        Effect.asVoid,
        Effect.provide(BACKEND),
      ),
    ),
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.head(observations).pipe(
      Option.flatMap(({ value }) =>
        Option.fromUndefinedOr(differs("marks", "marks drawn on the CPU", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
