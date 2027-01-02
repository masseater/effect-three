import { FOUR, NEG_ONE, ONE, SIX, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { createCubeRenderTarget, createCubeTextureHandle } from "@effect-three/shading/textures";
import { cameraLookAt, perspectiveCamera } from "@effect-three/spatial/cameras";
import { Array as EffArray, Effect, Option, Predicate } from "effect";
import type { Scope } from "effect";

import type {
  BackendInfo,
  CubeRenderTargetHandle,
  CubeTextureHandle,
  MaterialInput,
  RenderTargetHandle,
  TextureInput,
  TextureRegionUpload,
  Vec3,
  ViewportRect,
} from "#/types.ts";

import { markPrefiltered } from "./environment-store.ts";
import { environmentTexture } from "./material-environment.ts";
import type { EnvironmentMap, EnvironmentTexture } from "./material-environment.ts";
import { createPmremFilters, CUBE_FACE_AXES, filterForLevel } from "./pmrem-filters.ts";
import type { CubeFaceAxes, CubeFilter, PmremFilters } from "./pmrem-filters.ts";
import type { CubeFaceWrite, PmremOptions, SceneRenderInput } from "./scene-types.ts";
import { createRenderTarget, normalizeTextureInput } from "./targets.ts";

/** @hime5 effect-three.renderer.pmrem.capture */
const CAPTURE = {
  size: 256,
  fovDegrees: 90,
  near: 0.1,
  far: 100,
  format: "rgba16float",
  bytesPerTexel: 8,
  halvesPerTexel: 4,
} as const;

/** @hime5 effect-three.renderer.pmrem.convert */
const CONVERT = { smallest: 256, spread: 0.25 } as const;

/** @hime5 effect-three.renderer.pmrem.host */
export interface PmremRenderHost {
  readonly getBackendInfo: Effect.Effect<BackendInfo>;
  readonly setRenderTarget: (target: RenderTargetHandle | null) => Effect.Effect<void>;
  readonly getRenderTarget: Effect.Effect<Option.Option<RenderTargetHandle>>;
  readonly setViewport: (rect: ViewportRect | null) => Effect.Effect<void>;
  readonly getViewport: Effect.Effect<Option.Option<ViewportRect>>;
  readonly renderFullscreenQuad: (
    target: RenderTargetHandle | null,
    material: MaterialInput,
  ) => Effect.Effect<void>;
  readonly readRenderTargetPixels: (target: RenderTargetHandle) => Effect.Effect<Uint8Array>;
  readonly initTexture: (texture: TextureInput) => Effect.Effect<void>;
  readonly writeCubeFace: (
    target: CubeRenderTargetHandle,
    face: CubeFaceWrite,
  ) => Effect.Effect<void>;
  readonly uploadTextureRegion: (
    texture: TextureInput,
    region: TextureRegionUpload,
  ) => Effect.Effect<void>;
}

/** @hime5 effect-three.renderer.pmrem.face-pixels */
type FacePixels = readonly (Uint16Array | Uint8Array)[];

type FaceFormat = Extract<TextureInput["format"], "rgba16float" | "rgba8unorm">;

/** @hime5 effect-three.renderer.pmrem.session */
interface PmremSession {
  readonly host: PmremRenderHost;
  readonly filters: PmremFilters;
  readonly readsBottomUp: boolean;
  readonly size: number;
}

/** @hime5 effect-three.renderer.pmrem.filters-by-host */
const FILTERS = new WeakMap<PmremRenderHost, PmremFilters>();

const pointAlong = (from: Vec3, [x, y, zz]: CubeFaceAxes["forward"]): Vec3 => ({
  x: from.x + x,
  y: from.y + y,
  zz: from.zz + zz,
});

const faceCamera = (
  { forward, down }: CubeFaceAxes,
  options: PmremOptions,
): ReturnType<typeof perspectiveCamera> => {
  const { near = CAPTURE.near, far = CAPTURE.far } = options;
  const position = options.position ?? { x: ZERO, y: ZERO, zz: ZERO };
  const camera = perspectiveCamera({
    fovDegrees: CAPTURE.fovDegrees,
    aspect: ONE,
    near,
    far,
    position,
  });
  const [x, y, zz] = down;
  return cameraLookAt(camera, pointAlong(position, forward), { x, y, zz });
};

const acquireFaceTarget = (
  size: number,
  spec: Readonly<{ hasDepth: boolean; format?: FaceFormat }>,
): Effect.Effect<RenderTargetHandle, never, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.sync(() =>
      createRenderTarget({
        id: `pmrem-face-${String(size)}-${String(spec.hasDepth)}`,
        width: size,
        height: size,
        format: CAPTURE.format,
        ...spec,
      }),
    ),
    (target) =>
      Effect.sync(() => {
        target.dispose();
      }),
  );

const readHalves = (
  host: PmremRenderHost,
  target: RenderTargetHandle,
): Effect.Effect<Uint16Array> =>
  host
    .readRenderTargetPixels(target)
    .pipe(
      Effect.map(
        (bytes) => new Uint16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.length / TWO)),
      ),
    );

const readFace = (
  host: PmremRenderHost,
  target: RenderTargetHandle,
): Effect.Effect<FacePixels[number]> => {
  if (target.texture.format === CAPTURE.format) {
    return readHalves(host, target);
  }
  return host.readRenderTargetPixels(target);
};

const flipRows = (pixels: Uint16Array, size: number): Uint16Array => {
  const stride = size * CAPTURE.halvesPerTexel;
  const flipped = new Uint16Array(pixels.length);
  for (let row = ZERO; row < size; row += ONE) {
    flipped.set(pixels.subarray(row * stride, (row + ONE) * stride), (size - ONE - row) * stride);
  }
  return flipped;
};

/** @hime5 effect-three.renderer.pmrem.capture-source */
interface CaptureSource {
  readonly input: SceneRenderInput;
  readonly renderScene: (input: SceneRenderInput) => Effect.Effect<unknown>;
}

const captureFaces = (
  session: PmremSession,
  { input, renderScene }: CaptureSource,
  options: PmremOptions,
): Effect.Effect<FacePixels> =>
  Effect.gen(function* capture() {
    const { host, size } = session;
    const target = yield* acquireFaceTarget(size, { hasDepth: true });
    yield* host.setRenderTarget(target);
    return yield* Effect.forEach(
      CUBE_FACE_AXES,
      (face) =>
        renderScene({ ...input, camera: faceCamera(face, options) }).pipe(
          Effect.andThen(readHalves(host, target)),
          Effect.map((pixels) => {
            if (session.readsBottomUp) {
              return pixels;
            }
            return flipRows(pixels, size);
          }),
        ),
      { concurrency: ONE },
    );
  }).pipe(Effect.scoped);

const filterFaces = (
  session: PmremSession,
  filter: Pick<CubeFilter, "aim" | "material">,
  { size, format = CAPTURE.format }: Readonly<{ size: number; format?: FaceFormat }>,
): Effect.Effect<FacePixels> =>
  Effect.gen(function* draw() {
    const { host, readsBottomUp } = session;
    const target = yield* acquireFaceTarget(size, { hasDepth: false, format });
    let downSign = ONE;
    if (readsBottomUp) {
      downSign = NEG_ONE;
    }
    return yield* Effect.forEach(
      CUBE_FACE_AXES,
      (face) => {
        filter.aim(face, downSign);
        return host
          .renderFullscreenQuad(target, filter.material)
          .pipe(Effect.andThen(readFace(host, target)));
      },
      { concurrency: ONE },
    );
  }).pipe(Effect.scoped);

const acquireSourceCube = (
  spec: Readonly<{ id: string; faces: FacePixels; size: number; mipmaps: boolean }>,
): Effect.Effect<CubeTextureHandle, never, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.sync(() =>
      createCubeTextureHandle({
        ...spec,
        format: CAPTURE.format,
        isRenderTargetTexture: true,
      }),
    ),
    (cube) =>
      Effect.sync(() => {
        cube.dispose();
      }),
  );

const blurFaces = (
  session: PmremSession,
  faces: FacePixels,
  sigma: number,
): Effect.Effect<FacePixels> => {
  if (sigma <= ZERO) {
    return Effect.succeed(faces);
  }
  const { blur } = session.filters;
  const { size } = session;
  const blurOnce = (input: FacePixels, id: string): Effect.Effect<FacePixels> =>
    acquireSourceCube({ id, faces: input, size, mipmaps: false }).pipe(
      Effect.flatMap((source) => {
        blur.read(source);
        return filterFaces(session, blur, { size });
      }),
      Effect.scoped,
    );
  blur.setSigma(Math.min(sigma, Math.PI) / Math.SQRT2);
  return blurOnce(faces, "pmrem-sharp").pipe(
    Effect.flatMap((half) => blurOnce(half, "pmrem-half-blurred")),
  );
};

const uploadLevel = (
  host: PmremRenderHost,
  cube: CubeTextureHandle,
  level: Readonly<{ lod: number; size: number; faces: FacePixels }>,
): Effect.Effect<void> =>
  Effect.forEach(
    EffArray.zip(EffArray.range(ZERO, SIX - ONE), level.faces),
    ([face, data]) =>
      host.uploadTextureRegion(cube, {
        mipLevel: level.lod,
        origin: [ZERO, ZERO, face],
        size: [level.size, level.size, ONE],
        data,
        bytesPerRow: level.size * CAPTURE.bytesPerTexel,
      }),
    { concurrency: ONE, discard: true },
  );

const prefilterLevels = (
  session: PmremSession,
  target: CubeRenderTargetHandle,
  faces: FacePixels,
): Effect.Effect<void> =>
  Effect.gen(function* prefilter() {
    const { host, filters, size } = session;
    const maxLod = target.texture.mipLevelCount - ONE;
    const source = yield* acquireSourceCube({ id: "pmrem-source", faces, size, mipmaps: true });
    yield* host.initTexture(target.texture);
    for (let lod = ZERO; lod <= maxLod; lod += ONE) {
      const levelSize = size / TWO ** lod;
      const filter = filterForLevel(filters, { lod, maxLod, size });
      filter.read(source);
      const filtered = yield* filterFaces(session, filter, { size: levelSize });
      yield* uploadLevel(host, target.texture, { lod, size: levelSize, faces: filtered });
    }
  }).pipe(Effect.scoped);

const resolveCubeTarget = ({ target, size }: PmremOptions): CubeRenderTargetHandle => {
  if (Predicate.isNotUndefined(target)) {
    markPrefiltered(target.texture);
    return target;
  }
  const exponent = Math.floor(Math.log2(Math.max(ONE, size ?? CAPTURE.size)));
  const made = createCubeRenderTarget({
    id: "pmrem-env",
    size: TWO ** exponent,
    format: CAPTURE.format,
    mipmaps: true,
    hasDepth: false,
  });
  made.texture.mipLevelCount = Math.max(ONE, exponent - THREE + ONE);
  markPrefiltered(made.texture);
  return made;
};

export const keepTargets = <TVal>(
  host: PmremRenderHost,
  run: Effect.Effect<TVal>,
): Effect.Effect<TVal> =>
  Effect.gen(function* keep() {
    const target = yield* host.getRenderTarget;
    const viewport = yield* host.getViewport;
    const restoreViewport = host.setViewport(Option.getOrNull(viewport));
    const restoreTarget = host.setRenderTarget(Option.getOrNull(target));
    const restore = restoreViewport.pipe(Effect.andThen(restoreTarget));
    yield* host.setViewport(Option.getOrNull(Option.none()));
    return yield* run.pipe(Effect.ensuring(restore));
  });

const openSession = (host: PmremRenderHost, size: number): Effect.Effect<PmremSession> =>
  host.getBackendInfo.pipe(
    Effect.map(({ coordinateSystem }) => ({
      host,
      filters: FILTERS.getOrInsertComputed(host, createPmremFilters),
      readsBottomUp: coordinateSystem === "webgl2",
      size,
    })),
  );

export const executePmremFromScene = (
  host: PmremRenderHost,
  source: CaptureSource,
  options: PmremOptions = {},
): Effect.Effect<CubeRenderTargetHandle> =>
  keepTargets(
    host,
    Effect.gen(function* run() {
      const target = resolveCubeTarget(options);
      const session = yield* openSession(host, target.size);
      const captured = yield* captureFaces(session, source, options);
      const faces = yield* blurFaces(session, captured, options.sigma ?? ZERO);
      yield* prefilterLevels(session, target, faces);
      return target;
    }),
  );

const isSheet = (texture: EnvironmentTexture): texture is TextureInput => texture.kind !== "cube";

const isCube = (texture: EnvironmentTexture): texture is CubeTextureHandle =>
  texture.kind === "cube";

const facesFromMap = (
  session: PmremSession,
  texture: EnvironmentTexture,
  { spread, format }: Readonly<{ spread: number; format: FaceFormat }>,
): Effect.Effect<FacePixels> => {
  const { size, filters } = session;
  const { copy, unroll } = filters;
  if (isSheet(texture)) {
    unroll.read(texture);
    unroll.setSpread(spread);
    return filterFaces(session, unroll, { size, format });
  }
  if (isCube(texture)) {
    copy.read(texture);
    copy.setMirror(!texture.isRenderTargetTexture);
  }
  return filterFaces(session, copy, { size, format });
};

const prefilteredSize = (texture: EnvironmentTexture): number => {
  let extent = texture.width;
  if (isSheet(texture)) {
    extent = texture.width / FOUR;
  }
  return Math.max(CONVERT.smallest, TWO ** Math.floor(Math.log2(extent)));
};

export const executePmremFromMap = (
  host: PmremRenderHost,
  map: EnvironmentMap,
  options: PmremOptions = {},
): Effect.Effect<CubeRenderTargetHandle> =>
  keepTargets(
    host,
    Effect.gen(function* run() {
      const texture = environmentTexture(map);
      const target = resolveCubeTarget({ size: prefilteredSize(texture), ...options });
      const session = yield* openSession(host, target.size);
      const faces = yield* facesFromMap(session, texture, {
        spread: CONVERT.spread,
        format: CAPTURE.format,
      });
      yield* prefilterLevels(session, target, faces);
      return target;
    }),
  );

const mirrorFormat = (texture: EnvironmentTexture): FaceFormat => {
  if (!isSheet(texture)) {
    return CAPTURE.format;
  }
  const { format, colorSpace } = normalizeTextureInput(texture);
  if (format === "rgba8unorm" && colorSpace !== "srgb") {
    return format;
  }
  return CAPTURE.format;
};

export const executeCubeFromMap = (
  host: PmremRenderHost,
  map: EnvironmentMap,
): Effect.Effect<CubeTextureHandle> =>
  keepTargets(
    host,
    Effect.gen(function* run() {
      const texture = environmentTexture(map);
      const { id, height, minFilter, magFilter, mapping } = texture;
      const format = mirrorFormat(texture);
      const session = yield* openSession(host, height);
      const faces = yield* facesFromMap(session, texture, { spread: ZERO, format });
      return createCubeTextureHandle({
        id: `${id}-cube`,
        size: height,
        faces,
        minFilter,
        magFilter,
        mapping,
        format,
        mipmaps: true,
        isRenderTargetTexture: true,
      });
    }),
  );
