import {
  CUBE_FACES,
  FLIPPED,
  LAST_OFFSET,
  NOTHING,
  SQUARED,
  STEP,
  TWICE,
  VEC3_SIZE,
  VEC4_SIZE,
  WHOLE,
} from "@effect-three/numbers";
import { createCubeRenderTarget, createCubeTextureHandle } from "@effect-three/shading/textures";
import { cameraLookAt, perspectiveCamera } from "@effect-three/spatial/cameras";
import { Array as EffArray, Effect, Option, Predicate } from "effect";
import type { Scope } from "effect";

import type { CubeRenderTargetHandle, Vec3 } from "#/renderer/contract.ts";
import { environmentTexture, markPrefiltered } from "#/renderer/frame-state/index.ts";
import type { EnvironmentMap, EnvironmentTexture } from "#/renderer/frame-state/index.ts";
import type {
  CubeFaceWrite,
  PmremOptions,
  SceneRenderInput,
} from "#/renderer/scene-input/index.ts";
import { createRenderTarget, normalizeTextureInput } from "#/renderer/targets/index.ts";
import type {
  BackendInfo,
  CubeTextureHandle,
  MaterialInput,
  RenderTargetHandle,
  TextureInput,
  TextureRegionUpload,
  ViewportRect,
} from "#/types.ts";

import { CUBE_FACE_AXES, createPmremFilters, filterForLevel } from "./pmrem-filters.ts";
import type { CubeFaceAxes, CubeFilter, PmremFilters } from "./pmrem-filters.ts";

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
  const position = options.position ?? { x: 0, y: 0, zz: 0 };
  const camera = perspectiveCamera({
    fovDegrees: CAPTURE.fovDegrees,
    aspect: 1,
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
        (bytes) =>
          new Uint16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.length / TWICE)),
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
  for (let row = 0; row < size; row += STEP) {
    flipped.set(
      pixels.subarray(row * stride, (row + STEP) * stride),
      (size - LAST_OFFSET - row) * stride,
    );
  }
  return flipped;
};

/** @hime5 effect-three.renderer.pmrem.capture-source */
interface CaptureSource {
  readonly input: SceneRenderInput;
  readonly renderScene: (input: SceneRenderInput) => Effect.Effect<unknown>;
}

const captureFaces = Effect.fn(function* captureFaces(
  session: PmremSession,
  { input, renderScene }: CaptureSource,
  options: PmremOptions,
) {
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
    { concurrency: 1 },
  );
}, Effect.scoped);

const filterFaces = Effect.fn(function* filterFaces(
  session: PmremSession,
  filter: Pick<CubeFilter, "aim" | "material">,
  { size, format = CAPTURE.format }: Readonly<{ size: number; format?: FaceFormat }>,
) {
  const { host, readsBottomUp } = session;
  const target = yield* acquireFaceTarget(size, { hasDepth: false, format });
  let downSign = 1;
  if (readsBottomUp) {
    downSign = FLIPPED;
  }
  return yield* Effect.forEach(
    CUBE_FACE_AXES,
    (face) => {
      filter.aim(face, downSign);
      return host
        .renderFullscreenQuad(target, filter.material)
        .pipe(Effect.andThen(readFace(host, target)));
    },
    { concurrency: 1 },
  );
}, Effect.scoped);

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
  if (sigma <= NOTHING) {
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
    EffArray.zip(EffArray.range(NOTHING, CUBE_FACES - STEP), level.faces),
    ([face, data]) =>
      host.uploadTextureRegion(cube, {
        mipLevel: level.lod,
        origin: [NOTHING, NOTHING, face],
        size: [level.size, level.size, WHOLE],
        data,
        bytesPerRow: level.size * CAPTURE.bytesPerTexel,
      }),
    { concurrency: 1, discard: true },
  );

const prefilterLevels = Effect.fn(function* prefilterLevels(
  session: PmremSession,
  target: CubeRenderTargetHandle,
  faces: FacePixels,
) {
  const { host, filters, size } = session;
  const maxLod = target.texture.mipLevelCount - LAST_OFFSET;
  const source = yield* acquireSourceCube({ id: "pmrem-source", faces, size, mipmaps: true });
  yield* host.initTexture(target.texture);
  for (let lod = 0; lod <= maxLod; lod += STEP) {
    const levelSize = size / SQUARED ** lod;
    const filter = filterForLevel(filters, { lod, maxLod, size });
    filter.read(source);
    const filtered = yield* filterFaces(session, filter, { size: levelSize });
    yield* uploadLevel(host, target.texture, { lod, size: levelSize, faces: filtered });
  }
}, Effect.scoped);

const resolveCubeTarget = ({ target, size }: PmremOptions): CubeRenderTargetHandle => {
  if (Predicate.isNotUndefined(target)) {
    markPrefiltered(target.texture);
    return target;
  }
  const exponent = Math.floor(Math.log2(Math.max(WHOLE, size ?? CAPTURE.size)));
  const made = createCubeRenderTarget({
    id: "pmrem-env",
    size: SQUARED ** exponent,
    format: CAPTURE.format,
    mipmaps: true,
    hasDepth: false,
  });
  made.texture.mipLevelCount = Math.max(WHOLE, exponent - VEC3_SIZE + WHOLE);
  markPrefiltered(made.texture);
  return made;
};

export const keepTargets = Effect.fn(function* keepTargets<TVal>(
  host: PmremRenderHost,
  run: Effect.Effect<TVal>,
): Effect.fn.Return<TVal> {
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
      const faces = yield* blurFaces(session, captured, options.sigma ?? NOTHING);
      yield* prefilterLevels(session, target, faces);
      return target;
    }),
  );

const isSheet = (texture: EnvironmentTexture): texture is TextureInput => texture.kind !== "cube";

const isCube = (texture: EnvironmentTexture): texture is CubeTextureHandle =>
  texture.kind === "cube";

const readingFilter = (
  { copy, unroll }: PmremFilters,
  texture: EnvironmentTexture,
  spread: number,
): Pick<CubeFilter, "aim" | "material"> => {
  if (isSheet(texture)) {
    unroll.read(texture);
    unroll.setSpread(spread);
    return unroll;
  }
  if (isCube(texture)) {
    copy.read(texture);
    copy.setMirror(!texture.isRenderTargetTexture);
  }
  return copy;
};

const facesFromMap = (
  session: PmremSession,
  texture: EnvironmentTexture,
  { spread, format }: Readonly<{ spread: number; format: FaceFormat }>,
): Effect.Effect<FacePixels> =>
  filterFaces(session, readingFilter(session.filters, texture, spread), {
    size: session.size,
    format,
  });

const prefilteredSize = (texture: EnvironmentTexture): number => {
  let extent = texture.width;
  if (isSheet(texture)) {
    extent = texture.width / VEC4_SIZE;
  }
  return Math.max(CONVERT.smallest, SQUARED ** Math.floor(Math.log2(extent)));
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
      const faces = yield* facesFromMap(session, texture, { spread: 0, format });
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

export const shadeFaces = Effect.fn(function* shadeFaces(
  { host, size }: Pick<PmremSession, "host" | "size">,
  target: CubeRenderTargetHandle,
  {
    filter,
    format,
  }: Readonly<{ filter: Pick<CubeFilter, "aim" | "material">; format: FaceFormat }>,
) {
  const source = yield* acquireFaceTarget(size, { hasDepth: false, format });
  yield* Effect.forEach(
    CUBE_FACE_AXES,
    (axes, face) => {
      filter.aim(axes, FLIPPED);
      const isLast = face === CUBE_FACES - STEP;
      return host
        .renderFullscreenQuad(source, filter.material)
        .pipe(Effect.andThen(host.writeCubeFace(target, { source, face, level: 0, isLast })));
    },
    { concurrency: 1, discard: true },
  );
}, Effect.scoped);

export const captureMap = (
  host: PmremRenderHost,
  target: CubeRenderTargetHandle,
  map: EnvironmentMap,
): Effect.Effect<void> =>
  openSession(host, target.size).pipe(
    Effect.flatMap((session) =>
      shadeFaces(session, target, {
        filter: readingFilter(session.filters, environmentTexture(map), CONVERT.spread),
        format: CAPTURE.format,
      }),
    ),
  );

export const executeEquirectToCube = (
  host: PmremRenderHost,
  target: CubeRenderTargetHandle,
  texture: TextureInput,
): Effect.Effect<void> =>
  keepTargets(
    host,
    Effect.gen(function* run() {
      const sheet = normalizeTextureInput(texture);
      target.texture.minFilter = sheet.minFilter;
      target.texture.magFilter = sheet.magFilter;
      const session = yield* openSession(host, target.size);
      session.filters.unroll.read(texture);
      session.filters.unroll.setSpread(NOTHING);
      yield* shadeFaces(session, target, {
        filter: session.filters.unroll,
        format: mirrorFormat(sheet),
      });
    }),
  );
