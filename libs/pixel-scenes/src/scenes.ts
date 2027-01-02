import { NOTHING, VEC4_SIZE, WHOLE } from "@effect-three/numbers";
import type { detectGpuBackend } from "@effect-three/renderer/renderer";
import { GpuRenderer, webGl2BackendLive, webGpuBackendLive } from "@effect-three/renderer/renderer";
import type { standardMaterial } from "@effect-three/shading/materials";
import { cameraLookAt, perspectiveCamera } from "@effect-three/spatial/cameras";
import { boxGeometry, sphereGeometry } from "@effect-three/spatial/geometry";
import { meshNode, sceneNode } from "@effect-three/spatial/scene";
import { Array as EffArray, Effect, ManagedRuntime, Option, Predicate } from "effect";
import type { Context, Scope } from "effect";
import {
  BoxGeometry,
  Color,
  DataUtils,
  FloatType,
  HalfFloatType,
  LinearSRGBColorSpace,
  Mesh,
  RenderTarget,
  Scene,
  SphereGeometry,
  WebGPURenderer,
} from "three/webgpu";
import type { Light, Material, Object3D, PerspectiveCamera } from "three/webgpu";

import { paintClassic, viewCenter } from "./classic-painter.ts";
import { FRAME_SIZE, encodeTexels, readCanvas } from "./pixels.ts";

type PortLight = NonNullable<
  Parameters<Effect.Success<typeof GpuRenderer>["renderScene"]>[0]["lights"]
>[number];

type PortMaterial = ReturnType<typeof standardMaterial>;

type PortEnvironment = NonNullable<
  Parameters<Effect.Success<typeof GpuRenderer>["renderScene"]>[0]["environment"]
>;

type PortFog = NonNullable<Parameters<Effect.Success<typeof GpuRenderer>["renderScene"]>[0]["fog"]>;

type PortCamera = Parameters<Effect.Success<typeof GpuRenderer>["renderScene"]>[0]["camera"];

type PortScene = Pick<
  Parameters<Effect.Success<typeof GpuRenderer>["renderScene"]>[0],
  "scene" | "materials"
>;

export type PixelBackend = Exclude<Effect.Success<typeof detectGpuBackend>, "headless">;

/** @hime5 effect-three.pixel-match.light-pair */
export interface LightPair {
  readonly upstream: () => Light;
  readonly port: () => PortLight;
}

/** @hime5 effect-three.pixel-match.screen-wash */
interface ScreenWash {
  readonly color: Readonly<{ red: number; green: number; blue: number }>;
  readonly alpha?: number;
}

/** @hime5 effect-three.pixel-match.black-wash */
const BLACK_WASH: Required<ScreenWash> = { color: { red: 0, green: 0, blue: 0 }, alpha: 1 };

type PortRenderer = Effect.Success<typeof GpuRenderer>;

/** @hime5 effect-three.pixel-match.scene-drive */
interface SceneDrive {
  readonly upstream: (renderer: WebGPURenderer, scene: Scene, camera: PerspectiveCamera) => void;
  readonly port: (
    renderer: PortRenderer,
    input: Parameters<PortRenderer["renderScene"]>[0],
  ) => ReturnType<PortRenderer["renderScene"]>;
}

/** @hime5 effect-three.pixel-match.surface-case */
export interface SurfaceCase {
  readonly name: string;
  readonly upstream: () => Material;
  readonly port: (id: string) => PortMaterial;
  readonly lights: readonly LightPair[];
  readonly hasFloor?: boolean;
  readonly isClassic?: boolean;
  readonly hasStencil?: boolean;
  readonly isSmoothed?: boolean;
  readonly leastLit?: number;
  readonly wash?: ScreenWash;
  readonly scene?: Readonly<{
    upstream: (material: Material) => readonly Object3D[];
    port: (material: PortMaterial) => PortScene;
  }>;
  readonly camera?: Readonly<{ upstream: () => PerspectiveCamera; port: () => PortCamera }>;
  readonly fog?: Readonly<{ upstream: NonNullable<Scene["fog"]>; port: PortFog }>;
  readonly environment?: Readonly<{
    upstream: (renderer: WebGPURenderer, scene: Scene) => void;
    port: Effect.Effect<PortEnvironment, never, GpuRenderer>;
  }>;
  readonly before?: Readonly<{
    upstream?: (renderer: WebGPURenderer) => void;
    port: Effect.Effect<void, never, GpuRenderer>;
  }>;
  readonly drive?: SceneDrive;
}

/** @hime5 effect-three.pixel-match.view */
const VIEW = {
  fov: 50,
  near: 0.1,
  far: 50,
  eye: { x: 0.9, y: 0.7, zz: 2.8 },
  radius: 1,
  widthSegments: 32,
  heightSegments: 16,
  floor: { width: 5, height: 0.2, depth: 5 },
  floorPosition: { x: 0, y: -1.1, zz: 0 },
} as const;

/** @hime5 effect-three.pixel-match.screen-wants */
interface ScreenWants {
  readonly antialias: boolean;
  readonly stencil: boolean;
}

const makeUpstream = (
  backend: PixelBackend,
  wants: ScreenWants,
): Effect.Effect<WebGPURenderer, never, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.gen(function* start() {
      const renderer = new WebGPURenderer({
        forceWebGL: backend === "webgl2",
        ...wants,
      });
      renderer.setSize(FRAME_SIZE, FRAME_SIZE, false);
      renderer.setClearColor(NOTHING, WHOLE);
      yield* Effect.promise(() => renderer.init());
      return renderer;
    }),
    (renderer) => Effect.promise(() => Promise.resolve(renderer.dispose())),
  );

const upstreamFloor = (material: Material): Mesh => {
  const { width, height, depth } = VIEW.floor;
  const floor = new Mesh(new BoxGeometry(width, height, depth), material);
  floor.position.y = VIEW.floorPosition.y;
  return floor;
};

const upstreamMeshes = (surface: SurfaceCase): readonly Object3D[] => {
  const material = surface.upstream();
  if (Predicate.isNotUndefined(surface.scene)) {
    return surface.scene.upstream(material);
  }
  const sphere = new SphereGeometry(VIEW.radius, VIEW.widthSegments, VIEW.heightSegments);
  const ball = new Mesh(sphere, material);
  if (surface.hasFloor !== true) {
    return [ball];
  }
  return EffArray.map((mesh: Mesh) =>
    Object.assign(mesh, { castShadow: true, receiveShadow: true }),
  )([ball, upstreamFloor(material)]);
};

const upstreamScene = (surface: SurfaceCase): Scene => {
  const scene = new Scene();
  scene.add(...upstreamMeshes(surface));
  if (Predicate.isNotUndefined(surface.fog)) {
    scene.fog = surface.fog.upstream;
  }
  for (const light of surface.lights) {
    scene.add(light.upstream());
  }
  return scene;
};

const upstreamCamera = ({ camera: given }: SurfaceCase): PerspectiveCamera => {
  if (Predicate.isNotUndefined(given)) {
    return given.upstream();
  }
  return viewCenter(VIEW);
};

const texelType = ({ samples }: WebGPURenderer): typeof FloatType | typeof HalfFloatType => {
  if (samples > NOTHING) {
    return HalfFloatType;
  }
  return FloatType;
};

const linearOf =
  ({ type }: Pick<RenderTarget["texture"], "type">) =>
  (texel: number): number => {
    if (type === HalfFloatType) {
      return DataUtils.fromHalfFloat(texel);
    }
    return texel;
  };

/** @hime5 effect-three.pixel-match.upstream-view */
interface UpstreamView extends Pick<SurfaceCase, "drive"> {
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
}

const readUpstreamTarget = Effect.fn(function* readUpstreamTarget(
  renderer: WebGPURenderer,
  view: UpstreamView,
): Effect.fn.Return<ArrayLike<number>> {
  const target = new RenderTarget(FRAME_SIZE, FRAME_SIZE, {
    type: texelType(renderer),
    samples: renderer.samples,
    colorSpace: LinearSRGBColorSpace,
    stencilBuffer: renderer.stencil,
  });
  renderer.setRenderTarget(target);
  renderer.render(view.scene, view.camera);
  const texels = yield* Effect.promise(() =>
    renderer.readRenderTargetPixelsAsync(target, NOTHING, NOTHING, FRAME_SIZE, FRAME_SIZE),
  );
  renderer.setRenderTarget(Option.getOrNull(Option.none()));
  target.dispose();
  return encodeTexels(Array.from(texels, linearOf(target.texture)));
});

const fromTopRow = (backend: PixelBackend, texels: readonly number[]): readonly number[] => {
  if (backend === "webgpu") {
    return texels;
  }
  const rows = EffArray.chunksOf(texels, FRAME_SIZE * VEC4_SIZE);
  return EffArray.flatten(EffArray.reverse(rows));
};

const readUpstreamOutput = Effect.fn(function* readUpstreamOutput(
  renderer: WebGPURenderer,
  backend: PixelBackend,
  draw: () => void,
): Effect.fn.Return<ArrayLike<number>> {
  const target = new RenderTarget(FRAME_SIZE, FRAME_SIZE, {
    samples: renderer.samples,
    stencilBuffer: renderer.stencil,
  });
  renderer.setOutputRenderTarget(target);
  draw();
  const texels = yield* Effect.promise(() =>
    renderer.readRenderTargetPixelsAsync(target, NOTHING, NOTHING, FRAME_SIZE, FRAME_SIZE),
  );
  renderer.setOutputRenderTarget(Option.getOrNull(Option.none()));
  target.dispose();
  return fromTopRow(backend, [...texels]);
});

const washUpstream = (
  renderer: WebGPURenderer,
  { wash = BLACK_WASH }: SurfaceCase,
): Effect.Effect<void> =>
  Effect.sync(() => {
    const { red, green, blue } = wash.color;
    renderer.setClearColor(new Color(red, green, blue), wash.alpha);
  });

const paintUpstream = (
  renderer: WebGPURenderer,
  backend: PixelBackend,
  { drive, scene, camera }: UpstreamView,
): Effect.Effect<ArrayLike<number>> => {
  if (Predicate.isNotUndefined(drive) && backend === "webgl2" && renderer.samples === NOTHING) {
    drive.upstream(renderer, scene, camera);
    return readCanvas(renderer.domElement);
  }
  if (Predicate.isNotUndefined(drive)) {
    return readUpstreamOutput(renderer, backend, () => {
      drive.upstream(renderer, scene, camera);
    });
  }
  if (backend === "webgl2") {
    renderer.render(scene, camera);
    return readCanvas(renderer.domElement);
  }
  return readUpstreamTarget(renderer, { scene, camera });
};

const renderUpstream = (
  renderer: WebGPURenderer,
  backend: PixelBackend,
  surface: SurfaceCase,
): Effect.Effect<ArrayLike<number>> => {
  const scene = upstreamScene(surface);
  if (Predicate.isNotUndefined(surface.environment)) {
    surface.environment.upstream(renderer, scene);
  }
  const camera = upstreamCamera(surface);
  if (surface.isClassic === true) {
    return paintClassic(scene, camera);
  }
  return paintUpstream(renderer, backend, { ...surface, scene, camera });
};

const portLayer = (
  canvas: HTMLCanvasElement,
  backend: PixelBackend,
  wants: ScreenWants,
): ReturnType<typeof webGpuBackendLive> => {
  canvas.width = FRAME_SIZE;
  canvas.height = FRAME_SIZE;
  const options = {
    canvas,
    width: FRAME_SIZE,
    height: FRAME_SIZE,
    toneMapping: "none",
    preserveDrawingBuffer: true,
    ...wants,
  } as const;
  if (backend === "webgl2") {
    return webGl2BackendLive(options);
  }
  return webGpuBackendLive(options);
};

const portCamera = ({ camera }: SurfaceCase): PortCamera => {
  if (Predicate.isNotUndefined(camera)) {
    return camera.port();
  }
  return cameraLookAt(
    perspectiveCamera({
      fovDegrees: VIEW.fov,
      aspect: 1,
      near: VIEW.near,
      far: VIEW.far,
      position: VIEW.eye,
      depthMode: "webgpu-zero-to-one",
    }),
    { x: 0, y: 0, zz: 0 },
  );
};

const portMeshes = ({ name, hasFloor = false }: SurfaceCase): ReturnType<typeof sceneNode> => {
  const shared = { materialId: name, castShadow: hasFloor, receiveShadow: hasFloor };
  const geometry = sphereGeometry(VIEW);
  const sphere = meshNode({ ...shared, id: "sphere", geometry });
  if (!hasFloor) {
    return sceneNode({ id: "root", children: [sphere] });
  }
  const floor = meshNode({
    ...shared,
    id: "floor",
    geometry: boxGeometry(VIEW.floor),
    position: VIEW.floorPosition,
  });
  return sceneNode({ id: "root", children: [sphere, floor] });
};

const portScene = (surface: SurfaceCase): PortScene => {
  const material = surface.port(surface.name);
  if (Predicate.isNotUndefined(surface.scene)) {
    return surface.scene.port(material);
  }
  return { scene: portMeshes(surface), materials: { [surface.name]: material } };
};

const portFog = ({ fog }: SurfaceCase): Readonly<{ fog?: PortFog }> => {
  if (Predicate.isUndefined(fog)) {
    return {};
  }
  return { fog: fog.port };
};

const portSurroundings = ({
  environment,
}: SurfaceCase): Effect.Effect<Readonly<{ environment?: PortEnvironment }>, never, GpuRenderer> => {
  if (Predicate.isUndefined(environment)) {
    return Effect.succeed({});
  }
  return environment.port.pipe(Effect.map((made) => ({ environment: made })));
};

const paintPort = (
  renderer: PortRenderer,
  { drive }: SurfaceCase,
  input: Parameters<PortRenderer["renderScene"]>[0],
): ReturnType<PortRenderer["renderScene"]> => {
  if (Predicate.isUndefined(drive)) {
    return renderer.renderScene(input);
  }
  return drive.port(renderer, input);
};

const renderPort = Effect.fn(function* renderPort(
  canvas: HTMLCanvasElement,
  backend: PixelBackend,
  surface: SurfaceCase,
) {
  const renderer = yield* GpuRenderer;
  const surroundings = yield* portSurroundings(surface);
  const { wash = BLACK_WASH } = surface;
  const input = {
    ...surroundings,
    ...portFog(surface),
    ...portScene(surface),
    camera: portCamera(surface),
    lights: EffArray.map((light: LightPair) => light.port())(surface.lights),
    clearColor: wash.color,
    clearAlpha: wash.alpha ?? WHOLE,
  };
  yield* paintPort(renderer, surface, input);
  if (backend === "webgl2") {
    return yield* readCanvas(canvas);
  }
  return yield* renderer.readPixels({
    x: 0,
    y: 0,
    width: FRAME_SIZE,
    height: FRAME_SIZE,
  });
}, Effect.orDie);

const runOwnSteps = (
  renderer: WebGPURenderer,
  surface: SurfaceCase,
): Effect.Effect<void, never, GpuRenderer> => {
  const { before } = surface;
  if (Predicate.isUndefined(before)) {
    return Effect.void;
  }
  const { upstream } = before;
  if (Predicate.isUndefined(upstream)) {
    return before.port;
  }
  return Effect.andThen(
    Effect.sync(() => {
      upstream(renderer);
    }),
    before.port,
  );
};

const runBefore = (
  renderer: WebGPURenderer,
  surface: SurfaceCase,
): Effect.Effect<void, never, GpuRenderer> =>
  Effect.andThen(washUpstream(renderer, surface), runOwnSteps(renderer, surface));

/** @hime5 effect-three.pixel-match.frames */
export interface FramePair {
  readonly upstream: ArrayLike<number>;
  readonly port: ArrayLike<number>;
}

const acquirePort = Effect.fn(function* acquirePort(
  backend: PixelBackend,
  wants: ScreenWants,
): Effect.fn.Return<
  Readonly<{ canvas: HTMLCanvasElement; context: Context.Context<GpuRenderer> }>,
  never,
  Scope.Scope
> {
  const canvas = yield* Effect.sync(() => document.createElement("canvas"));
  const layer = portLayer(canvas, backend, wants);
  const runtime = yield* Effect.acquireRelease(
    Effect.sync(() => ManagedRuntime.make(layer)),
    (made) => made.disposeEffect,
  );
  const context = yield* Effect.orDie(runtime.contextEffect);
  return { canvas, context };
});

const wantsStencil = ({ hasStencil = false }: SurfaceCase): boolean => hasStencil;

export const wantsSmoothing = ({ isSmoothed = false }: SurfaceCase): boolean => isSmoothed;

export const renderAll = (
  backend: PixelBackend,
  surfaces: readonly SurfaceCase[],
): Effect.Effect<ReadonlyMap<string, FramePair>> =>
  Effect.scoped(
    Effect.gen(function* run() {
      const wants = {
        antialias: EffArray.some<SurfaceCase>(wantsSmoothing)(surfaces),
        stencil: EffArray.some<SurfaceCase>(wantsStencil)(surfaces),
      };
      const renderer = yield* makeUpstream(backend, wants);
      const { canvas, context } = yield* acquirePort(backend, wants);
      const frames = new Map<string, FramePair>();
      for (const surface of surfaces) {
        yield* runBefore(renderer, surface).pipe(Effect.provide(context));
        const upstream = yield* renderUpstream(renderer, backend, surface);
        const port = yield* renderPort(canvas, backend, surface).pipe(Effect.provide(context));
        frames.set(surface.name, { upstream, port });
      }
      return frames;
    }),
  );
