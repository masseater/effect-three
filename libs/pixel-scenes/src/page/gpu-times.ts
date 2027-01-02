import { NOTHING } from "@effect-three/numbers";
import { GpuRenderer, createGpuTimer } from "@effect-three/renderer/renderer";
import { basicMaterial } from "@effect-three/shading/materials";
import { perspectiveCamera } from "@effect-three/spatial/cameras";
import { boxGeometry } from "@effect-three/spatial/geometry";
import { meshNode, sceneNode } from "@effect-three/spatial/scene";
import { Effect, Exit, Option, Predicate } from "effect";
import {
  BoxGeometry,
  GPUTimer,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
} from "three/webgpu";
import type { WebGPURenderer } from "three/webgpu";

import { acquirePort, makeUpstream } from "#/screens.ts";
import type { PixelBackend } from "#/screens.ts";

type PortRenderer = Effect.Success<typeof GpuRenderer>;

type PortSpan = Option.Option.Value<
  Effect.Success<Effect.Success<ReturnType<typeof createGpuTimer>["end"]>>
>;

/** @hime5 effect-three.pixel-match.gpu-times.wants */
const WANTS = { antialias: false, stencil: false } as const;

/** @hime5 effect-three.pixel-match.gpu-times.view */
const VIEW = { fov: 50, aspect: 1, near: 0.1, far: 10, distance: 3 } as const;

/** @hime5 effect-three.pixel-match.gpu-times.reading */
interface TimeReading {
  readonly start: number | null;
  readonly end: number | null;
  readonly delta: number;
}

/** @hime5 effect-three.pixel-match.gpu-times.timer-habits */
interface TimerHabits {
  readonly earlyEnd: boolean;
  readonly doubleBegin: boolean;
  readonly idle: string;
  readonly drawn: string;
}

const describeReading = (reading: TimeReading | null): string => {
  if (Predicate.isNull(reading)) {
    return "unsupported";
  }
  const { start, end, delta } = reading;
  const hasStamps = Predicate.isNotNull(start) && Predicate.isNotNull(end);
  return `stamps ${String(hasStamps)}, took time ${String(delta > NOTHING)}, negative ${String(delta < NOTHING)}`;
};

const succeeds = <TFailure>(attempt: Effect.Effect<unknown, TFailure>): Effect.Effect<boolean> =>
  attempt.pipe(Effect.exit, Effect.map(Exit.isSuccess));

const upstreamDraw = (renderer: WebGPURenderer): Effect.Effect<void> => {
  const scene = new Scene();
  scene.add(new Mesh(new BoxGeometry(), new MeshBasicMaterial()));
  const camera = new PerspectiveCamera(VIEW.fov, VIEW.aspect, VIEW.near, VIEW.far);
  camera.position.set(NOTHING, NOTHING, VIEW.distance);
  return Effect.sync(() => {
    renderer.render(scene, camera);
  });
};

interface TimerSteps<TFailure> {
  readonly draw: Effect.Effect<unknown, TFailure>;
  readonly begin: Effect.Effect<void, TFailure>;
  readonly read: Effect.Effect<string, TFailure>;
}

const followHabits = Effect.fn(function* followHabits<TFailure>({
  draw,
  begin,
  read,
}: TimerSteps<TFailure>) {
  yield* draw;
  const earlyEnd = yield* succeeds(read);
  yield* begin;
  const doubleBegin = yield* succeeds(begin);
  const idle = yield* read;
  yield* Effect.andThen(begin, draw);
  const drawn = yield* read;
  return { earlyEnd, doubleBegin, idle, drawn };
}, Effect.orDie);

const upstreamHabits = (renderer: WebGPURenderer): Effect.Effect<TimerHabits> => {
  const timer = new GPUTimer(renderer);
  return followHabits({
    draw: upstreamDraw(renderer),
    begin: Effect.sync(() => {
      timer.begin();
    }),
    read: Effect.promise(() => timer.end()).pipe(Effect.map(describeReading)),
  });
};

const portDraw = (renderer: PortRenderer): ReturnType<PortRenderer["renderScene"]> => {
  const box = meshNode({ id: "box", materialId: "box", geometry: boxGeometry({}) });
  return renderer.renderScene({
    scene: sceneNode({ id: "root", children: [box] }),
    materials: { box: basicMaterial({ id: "box" }) },
    camera: perspectiveCamera({
      fovDegrees: VIEW.fov,
      aspect: VIEW.aspect,
      near: VIEW.near,
      far: VIEW.far,
      position: { x: 0, y: 0, zz: VIEW.distance },
      depthMode: "webgpu-zero-to-one",
    }),
  });
};

const plainReading = ({ start, end, delta }: PortSpan): TimeReading => ({
  start: Option.getOrNull(start),
  end: Option.getOrNull(end),
  delta,
});

/** @hime5 effect-three.pixel-match.gpu-times.port-habits */
const portHabits = GpuRenderer.pipe(
  Effect.flatMap((renderer) => {
    const timer = createGpuTimer(renderer);
    return followHabits({
      draw: portDraw(renderer),
      begin: timer.begin,
      read: Effect.flatten(timer.end).pipe(
        Effect.map((span) =>
          span.pipe(Option.map(plainReading), Option.getOrNull, describeReading),
        ),
      ),
    });
  }),
);

export const recordGpuTimes = (
  backend: PixelBackend,
): Effect.Effect<Readonly<{ port: TimerHabits; upstream: TimerHabits }>> =>
  Effect.scoped(
    Effect.gen(function* measure() {
      const upstream = yield* makeUpstream(backend, WANTS);
      const { context } = yield* acquirePort(backend, WANTS);
      return {
        port: yield* portHabits.pipe(Effect.provide(context)),
        upstream: yield* upstreamHabits(upstream),
      };
    }),
  );
