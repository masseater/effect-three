import { Effect, Option, Predicate } from "effect";
import type * as Fflate from "fflate";

import { IoFormatError } from "#/types.ts";

const unzlibWithFflate = (
  fflateMod: typeof Fflate,
  compressed: Uint8Array,
): Effect.Effect<Uint8Array, IoFormatError> =>
  Effect.callback<Uint8Array, IoFormatError>((resume) => {
    fflateMod.unzlib(compressed, (failure, out) => {
      if (Predicate.isNotNull(failure)) {
        const reason = String(failure);
        resume(Effect.fail(IoFormatError.make({ format: "fbx-zlib", reason })));
      } else {
        resume(Effect.succeed(out));
      }
    });
  });

export const inflateFbxStream = (
  compressed: Uint8Array,
): Effect.Effect<Uint8Array, IoFormatError> =>
  Effect.gen(function* inflate() {
    const fflateMod = yield* Effect.tryPromise({
      try: () => import("fflate"),
      catch: (cause) => IoFormatError.make({ format: "fbx-zlib", reason: String(cause) }),
    });
    return yield* unzlibWithFflate(fflateMod, compressed);
  });

export const parseKtx2Container = (
  bytes: Uint8Array,
): Effect.Effect<
  Readonly<{ pixelWidth: number; pixelHeight: number; vkFormat: number }>,
  IoFormatError
> =>
  Effect.gen(function* parseKtx2() {
    const ktxMod = yield* Effect.tryPromise({
      try: () => import("ktx-parse"),
      catch: (cause) => IoFormatError.make({ format: "ktx2", reason: String(cause) }),
    });
    return yield* Effect.try({
      try: () => {
        const container = ktxMod.read(bytes);
        return {
          pixelWidth: container.pixelWidth,
          pixelHeight: container.pixelHeight,
          vkFormat: container.vkFormat,
        };
      },
      catch: (cause) => IoFormatError.make({ format: "ktx2", reason: String(cause) }),
    });
  });

/** @hime5 effect-three.io.codecs.draco-factory */
type DracoFactory = (config?: Readonly<Record<string, unknown>>) => unknown;

const isDracoFactory = (val: unknown): val is DracoFactory => typeof val === "function";

const readDracoFactory = (mod: unknown): Option.Option<DracoFactory> => {
  if (!Predicate.isObject(mod)) {
    return Option.none();
  }
  if ("createDecoderModule" in mod && isDracoFactory(mod["createDecoderModule"])) {
    return Option.some(mod["createDecoderModule"]);
  }
  const def = mod["default"];
  if (
    Predicate.isObject(def) &&
    "createDecoderModule" in def &&
    isDracoFactory(def["createDecoderModule"])
  ) {
    return Option.some(def["createDecoderModule"]);
  }
  return Option.none();
};

export const loadDracoDecoderModule = (
  config?: Readonly<Record<string, unknown>>,
): Effect.Effect<boolean, IoFormatError> =>
  Effect.gen(function* loadDraco() {
    const dracoMod: unknown = yield* Effect.tryPromise({
      try: () => import("draco3dgltf"),
      catch: (cause) => IoFormatError.make({ format: "draco", reason: String(cause) }),
    });
    const factoryOpt = readDracoFactory(dracoMod);
    if (Option.isNone(factoryOpt)) {
      return false;
    }
    if (Predicate.isNotUndefined(config)) {
      yield* Effect.try({
        try: () => factoryOpt.value(config),
        catch: (cause) => IoFormatError.make({ format: "draco", reason: String(cause) }),
      });
    }
    return true;
  });

export const decodeMeshoptBuffer = (
  request?: Readonly<{ count: number; stride: number; source: Uint8Array }>,
): Effect.Effect<boolean, IoFormatError> =>
  Effect.gen(function* decodeMeshopt() {
    const meshoptMod = yield* Effect.tryPromise({
      try: () => import("meshoptimizer"),
      catch: (cause) => IoFormatError.make({ format: "meshoptimizer", reason: String(cause) }),
    });
    const available = typeof meshoptMod.MeshoptDecoder.decodeVertexBuffer === "function";
    if (available && Predicate.isNotUndefined(request)) {
      yield* Effect.tryPromise({
        try: () => meshoptMod.MeshoptDecoder.ready,
        catch: (cause) => IoFormatError.make({ format: "meshoptimizer", reason: String(cause) }),
      });
      const target = new Uint8Array(request.count * request.stride);
      meshoptMod.MeshoptDecoder.decodeVertexBuffer(
        target,
        request.count,
        request.stride,
        request.source,
      );
    }
    return available;
  });
