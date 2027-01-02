import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as EffArray } from "effect";
import { constantFrom, integer, record } from "fast-check";
import {
  CubeCamera,
  CubeRenderTarget,
  PerspectiveCamera,
  WebGLCoordinateSystem,
  WebGPUCoordinateSystem,
} from "three/webgpu";

import { createCubeCamera } from "./index.ts";

/** @hime5 effect-three.test.cube-parity.plan */
const CUBE_PLAN = {
  runs: 200,
  tenth: 10,
  near: 0.2,
  far: 40,
  across: 50,
  spin: 30,
  slack: 1e-5,
} as const;

/** @hime5 effect-three.test.cube-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.cube-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.cube-parity.systems */
const SYSTEMS = { webgl: WebGLCoordinateSystem, webgpu: WebGPUCoordinateSystem } as const;

/** @hime5 effect-three.test.cube-parity.case */
interface CubeCase {
  readonly system: keyof typeof SYSTEMS;
  readonly x: number;
  readonly y: number;
  readonly depth: number;
  readonly turn: number;
  readonly layer: number;
}

/** @hime5 effect-three.test.cube-parity.face */
interface FaceState {
  readonly layers: Readonly<{ mask: number }>;
  readonly matrixWorld: Readonly<{ elements: readonly number[] }>;
  readonly projectionMatrix: Readonly<{ elements: readonly number[] }>;
}

const ownFaces = (plan: CubeCase): readonly (readonly number[])[] => {
  const { near, far } = CUBE_PLAN;
  const camera = createCubeCamera({ near, far, renderTarget: "target" });
  camera.position.set(plan.x, plan.y, plan.depth);
  camera.rotation.y = plan.turn;
  camera.layers.set(plan.layer);
  camera.updateMatrixWorld();
  camera.updateCoordinateSystem(plan.system);
  return EffArray.map((face: FaceState) => [
    ...face.matrixWorld.elements,
    ...face.projectionMatrix.elements,
    face.layers.mask,
  ])(camera.faces);
};

const upstreamFace = (face: PerspectiveCamera): readonly number[] => {
  face.coordinateSystem = WebGPUCoordinateSystem;
  face.updateProjectionMatrix();
  return [...face.matrixWorld.elements, ...face.projectionMatrix.elements, face.layers.mask];
};

const upstreamCamera = (plan: CubeCase): CubeCamera => {
  const camera = new CubeCamera(CUBE_PLAN.near, CUBE_PLAN.far, new CubeRenderTarget());
  camera.position.set(plan.x, plan.y, plan.depth);
  camera.rotation.y = plan.turn;
  camera.layers.set(plan.layer);
  camera.updateMatrixWorld();
  camera.coordinateSystem = SYSTEMS[plan.system];
  camera.updateCoordinateSystem();
  return camera;
};

const upstreamFaces = (plan: CubeCase): readonly (readonly number[])[] => {
  const faces: PerspectiveCamera[] = [];
  for (const child of upstreamCamera(plan).children) {
    if (child instanceof PerspectiveCamera) {
      faces.push(child);
    }
  }
  return EffArray.map(upstreamFace)(faces);
};

const widestGap = (plan: CubeCase): number => {
  const upstream = upstreamFaces(plan).flat();
  const own = ownFaces(plan).flat();
  const gaps = EffArray.zipWith(own, upstream, (left, right) => Math.abs(left - right));
  return Math.max(Math.abs(own.length - upstream.length), ...gaps);
};

/** @hime5 effect-three.test.cube-parity.place */
const placeHistory = integer({ min: -CUBE_PLAN.across, max: CUBE_PLAN.across }).map(
  (step) => step / CUBE_PLAN.tenth,
);

oracleProperty({
  id: "effect-three.cameras.cube-parity",
  owns: ["src/cameras/cube-camera.ts#createCubeCamera"],
  law: {
    statement: "The six cameras of a cube camera stand and look as in three.",
    authority: "three@0.188.0 CubeCamera",
    limits: "The captured images are compared in pixel-match.",
  },
  histories: {
    arbitrary: record({
      system: constantFrom("webgl", "webgpu"),
      x: placeHistory,
      y: placeHistory,
      depth: placeHistory,
      turn: integer({ min: -CUBE_PLAN.spin, max: CUBE_PLAN.spin }).map(
        (step) => step / CUBE_PLAN.tenth,
      ),
      layer: integer({ min: 0, max: 5 }),
    }),
    runs: CUBE_PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: (plan, observe) => {
    observe("faces", widestGap(plan) < CUBE_PLAN.slack);
  },
  check: (_plan, observations, expected) => {
    for (const { checkpoint, value } of observations) {
      if (value !== expected) {
        return differs(checkpoint, "three cube cameras", value, expected) ?? pass;
      }
    }
    return pass;
  },
});
