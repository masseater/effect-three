import { NOTHING, TWICE, VEC3_SIZE, WHOLE } from "@effect-three/numbers";
import { GpuRenderer } from "@effect-three/renderer/renderer";
import { perspectiveCamera } from "@effect-three/spatial/cameras";
import { createBufferAttribute } from "@effect-three/spatial/geometry";
import { createMesh, createSceneHandle } from "@effect-three/spatial/scene";
import { Array as EffArray, Effect, Option } from "effect";
import { BufferAttribute } from "three/webgpu";
import type { BufferGeometry } from "three/webgpu";

import type { SurfaceCase } from "#/scenes.ts";

import { FACING_LOOK, portBall, upstreamBall, vertexCase } from "./vertex-cases.ts";

/** @hime5 effect-three.pixel-match.swap-plan */
const PLAN = { shrink: 0.9, distance: 4, skipped: 600 } as const;

type PortGeometry = ReturnType<typeof portBall>;

/** @hime5 effect-three.pixel-match.swap-recipe */
interface SwapRecipe {
  readonly name: string;
  readonly upstream: () => BufferGeometry;
  readonly reset: (geometry: PortGeometry) => PortGeometry;
  readonly change: (geometry: PortGeometry) => PortGeometry;
}

const ballPositions = (): Float32Array =>
  Float32Array.from(upstreamBall().getAttribute("position").array);

const smallPositions = (): Float32Array => ballPositions().map((value) => value * PLAN.shrink);

const ballCorners = (): Uint16Array =>
  Option.fromNullOr(upstreamBall().index).pipe(
    Option.map(({ array }) => Uint16Array.from(array)),
    Option.getOrElse(() => new Uint16Array(NOTHING)),
  );

const laterCorners = (): Uint16Array =>
  ballCorners().map((corner, at) => {
    if (at < PLAN.skipped) {
      return NOTHING;
    }
    return corner;
  });

const withCorners = (geometry: PortGeometry, corners: Uint16Array): PortGeometry => {
  if (Option.isSome(geometry.index)) {
    const index = geometry.index.value;
    index.array.set(corners);
    index.needsUpdate = true;
  }
  return geometry;
};

const swappedCase = ({ name, upstream, reset, change }: SwapRecipe): SurfaceCase => {
  const geometry = portBall();
  const drawFirst = Effect.gen(function* drawFirst() {
    const renderer = yield* GpuRenderer;
    const scene = createSceneHandle();
    const first = yield* Effect.sync(() => reset(geometry));
    scene.add(createMesh(first, FACING_LOOK.port(name), { frustumCulled: false }));
    const camera = perspectiveCamera({
      aspect: WHOLE,
      position: { x: 0, y: 0, zz: PLAN.distance },
      depthMode: "webgpu-zero-to-one",
    });
    yield* Effect.orDie(renderer.renderScene({ scene, camera, materials: {} }));
    yield* Effect.sync(() => change(geometry));
  });
  return {
    ...vertexCase({ name, look: FACING_LOOK, upstream, port: () => geometry }),
    before: { port: drawFirst },
  };
};

/** @hime5 effect-three.pixel-match.swap-recipes */
const SWAPS: readonly SwapRecipe[] = [
  {
    name: "vertex positions swapped after a frame",
    upstream: () =>
      upstreamBall().setAttribute("position", new BufferAttribute(smallPositions(), VEC3_SIZE)),
    reset: (geometry) =>
      geometry.setAttribute("position", createBufferAttribute(ballPositions(), VEC3_SIZE)),
    change: (geometry) =>
      geometry.setAttribute("position", createBufferAttribute(smallPositions(), VEC3_SIZE)),
  },
  {
    name: "vertex corners rewritten after a frame",
    upstream: () => upstreamBall().setIndex(new BufferAttribute(laterCorners(), WHOLE)),
    reset: (geometry) => withCorners(geometry, ballCorners()),
    change: (geometry) => withCorners(geometry, laterCorners()),
  },
  {
    name: "vertex corners swapped after a frame",
    upstream: () =>
      upstreamBall().setIndex(
        new BufferAttribute(laterCorners().slice(PLAN.skipped * TWICE), WHOLE),
      ),
    reset: (geometry) => geometry.setIndex(createBufferAttribute(ballCorners(), WHOLE)),
    change: (geometry) =>
      geometry.setIndex(createBufferAttribute(laterCorners().slice(PLAN.skipped * TWICE), WHOLE)),
  },
];

/** @hime5 effect-three.pixel-match.swapped-cases */
export const SWAPPED_CASES: readonly SurfaceCase[] = EffArray.map(swappedCase)(SWAPS);
