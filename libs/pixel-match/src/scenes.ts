import { ONE, ZERO } from "@effect-three/core/numbers";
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
  FloatType,
  LinearSRGBColorSpace,
  Mesh,
  PerspectiveCamera,
  RenderTarget,
  Scene,
  SphereGeometry,
  WebGPURenderer,
} from "three/webgpu";
import type { Light, Material, Object3D } from "three/webgpu";

import { paintClassic } from "./classic-painter.ts";
import { encodeSrgbByte, FRAME_SIZE, readCanvas } from "./pixels.ts";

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

export type PixelBackend = Exclude<ReturnType<typeof detectGpuBackend>, "headless">;

/** @hime5 effect-three.pixel-match.light-pair */
export interface LightPair {
  readonly upstream: () => Light;
  readonly port: () => PortLight;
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
  readonly leastLit?: number;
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

const makeUpstream = (
  backend: PixelBackend,
  stencil: boolean,
): Effect.Effect<WebGPURenderer, never, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.gen(function* start() {
      const renderer = new WebGPURenderer({
        forceWebGL: backend === "webgl2",
        antialias: false,
        stencil,
      });
      renderer.setSize(FRAME_SIZE, FRAME_SIZE, false);
      renderer.setClearColor(ZERO, ONE);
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
  const camera = new PerspectiveCamera(VIEW.fov, ONE, VIEW.near, VIEW.far);
  camera.position.set(VIEW.eye.x, VIEW.eye.y, VIEW.eye.zz);
  camera.lookAt(ZERO, ZERO, ZERO);
  return camera;
};

const readUpstreamTarget = (
  renderer: WebGPURenderer,
  view: Readonly<{ scene: Scene; camera: PerspectiveCamera }>,
): Effect.Effect<ArrayLike<number>> =>
  Effect.gen(function* read() {
    const target = new RenderTarget(FRAME_SIZE, FRAME_SIZE, {
      type: FloatType,
      colorSpace: LinearSRGBColorSpace,
      stencilBuffer: renderer.stencil,
    });
    renderer.setRenderTarget(target);
    renderer.render(view.scene, view.camera);
    const linear = yield* Effect.promise(() =>
      renderer.readRenderTargetPixelsAsync(target, ZERO, ZERO, FRAME_SIZE, FRAME_SIZE),
    );
    renderer.setRenderTarget(Option.getOrNull(Option.none()));
    target.dispose();
    return Array.from(linear, encodeSrgbByte);
  });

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
  if (backend === "webgl2") {
    renderer.render(scene, camera);
    return readCanvas(renderer.domElement);
  }
  return readUpstreamTarget(renderer, { scene, camera });
};

const makePort = (
  backend: PixelBackend,
  stencil: boolean,
): Readonly<{ canvas: HTMLCanvasElement; layer: ReturnType<typeof webGpuBackendLive> }> => {
  const canvas = document.createElement("canvas");
  canvas.width = FRAME_SIZE;
  canvas.height = FRAME_SIZE;
  const options = {
    canvas,
    width: FRAME_SIZE,
    height: FRAME_SIZE,
    toneMapping: "none",
    preserveDrawingBuffer: true,
    stencil,
  } as const;
  if (backend === "webgl2") {
    return { canvas, layer: webGl2BackendLive(options) };
  }
  return { canvas, layer: webGpuBackendLive(options) };
};

const portCamera = ({ camera }: SurfaceCase): PortCamera => {
  if (Predicate.isNotUndefined(camera)) {
    return camera.port();
  }
  return cameraLookAt(
    perspectiveCamera({
      fovDegrees: VIEW.fov,
      aspect: ONE,
      near: VIEW.near,
      far: VIEW.far,
      position: VIEW.eye,
      depthMode: "webgpu-zero-to-one",
    }),
    { x: ZERO, y: ZERO, zz: ZERO },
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

const renderPort = (
  canvas: HTMLCanvasElement,
  backend: PixelBackend,
  surface: SurfaceCase,
): Effect.Effect<ArrayLike<number>, never, GpuRenderer> =>
  Effect.gen(function* render() {
    const renderer = yield* GpuRenderer;
    const surroundings = yield* portSurroundings(surface);
    yield* renderer.renderScene({
      ...surroundings,
      ...portFog(surface),
      ...portScene(surface),
      camera: portCamera(surface),
      lights: EffArray.map((light: LightPair) => light.port())(surface.lights),
      clearColor: { red: ZERO, green: ZERO, blue: ZERO },
    });
    if (backend === "webgl2") {
      return yield* readCanvas(canvas);
    }
    return yield* renderer.readPixels({
      x: ZERO,
      y: ZERO,
      width: FRAME_SIZE,
      height: FRAME_SIZE,
    });
  }).pipe(Effect.orDie);

const runBefore = (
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

/** @hime5 effect-three.pixel-match.frames */
export interface FramePair {
  readonly upstream: ArrayLike<number>;
  readonly port: ArrayLike<number>;
}

const acquirePort = (
  backend: PixelBackend,
  hasStencil: boolean,
): Effect.Effect<
  Readonly<{ canvas: HTMLCanvasElement; context: Context.Context<GpuRenderer> }>,
  never,
  Scope.Scope
> =>
  Effect.gen(function* acquire() {
    const { canvas, layer } = makePort(backend, hasStencil);
    const runtime = yield* Effect.acquireRelease(
      Effect.sync(() => ManagedRuntime.make(layer)),
      (made) => made.disposeEffect,
    );
    const context = yield* Effect.orDie(runtime.contextEffect);
    return { canvas, context };
  });

const wantsStencil = ({ hasStencil = false }: SurfaceCase): boolean => hasStencil;

export const renderAll = (
  backend: PixelBackend,
  surfaces: readonly SurfaceCase[],
): Effect.Effect<ReadonlyMap<string, FramePair>> =>
  Effect.scoped(
    Effect.gen(function* run() {
      const stencil = EffArray.some<SurfaceCase>(wantsStencil)(surfaces);
      const renderer = yield* makeUpstream(backend, stencil);
      const { canvas, context } = yield* acquirePort(backend, stencil);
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
