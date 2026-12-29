import { ZERO } from "@effect-three/core/numbers";
import type { DecoderModule } from "draco3dgltf";
import { Effect, Option, Predicate } from "effect";
import type * as Fflate from "fflate";

import { IoFormatError } from "#/types.ts";
import type { BufferGeometry } from "#/types.ts";

import { decodeDracoWithModule } from "./draco.ts";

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

const isDecoderModule = (val: unknown): val is DecoderModule =>
  Predicate.isObject(val) &&
  "Decoder" in val &&
  typeof val["Decoder"] === "function" &&
  "DecoderBuffer" in val &&
  typeof val["DecoderBuffer"] === "function" &&
  "destroy" in val &&
  typeof val["destroy"] === "function";

const importDracoPackage = (): Effect.Effect<unknown, IoFormatError> =>
  Effect.tryPromise({
    try: () => import("draco3dgltf"),
    catch: (cause) => IoFormatError.make({ format: "draco", reason: String(cause) }),
  });

export const loadDracoDecoderModule = (
  config?: Readonly<Record<string, unknown>>,
): Effect.Effect<boolean, IoFormatError> =>
  Effect.gen(function* loadDraco() {
    const dracoMod: unknown = yield* importDracoPackage();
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

const instantiateDracoDecoder = (): Effect.Effect<DecoderModule, IoFormatError> =>
  Effect.gen(function* loadDecoder() {
    const dracoMod: unknown = yield* importDracoPackage();
    const factoryOpt = readDracoFactory(dracoMod);
    if (Option.isNone(factoryOpt)) {
      return yield* IoFormatError.make({
        format: "draco",
        reason: "createDecoderModule not found",
      });
    }
    const instance: unknown = yield* Effect.tryPromise({
      try: () => Promise.resolve(factoryOpt.value()),
      catch: (cause) => IoFormatError.make({ format: "draco", reason: String(cause) }),
    });
    if (!isDecoderModule(instance)) {
      return yield* IoFormatError.make({ format: "draco", reason: "invalid draco decoder module" });
    }
    return instance;
  });

export const decodeDracoGeometry = (
  bytes: Uint8Array,
): Effect.Effect<BufferGeometry, IoFormatError> =>
  Effect.gen(function* decodeDraco() {
    const decoderMod = yield* instantiateDracoDecoder();
    return yield* decodeDracoWithModule(decoderMod, bytes);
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

const validateMeshoptDims = (
  count: number,
  stride: number,
): Effect.Effect<number, IoFormatError> => {
  if (!Number.isInteger(count) || !Number.isInteger(stride) || count < ZERO || stride < ZERO) {
    return Effect.fail(
      IoFormatError.make({
        format: "meshoptimizer",
        reason: "count and stride must be non-negative integers",
      }),
    );
  }
  const byteLength = count * stride;
  if (!Number.isSafeInteger(byteLength)) {
    return Effect.fail(
      IoFormatError.make({ format: "meshoptimizer", reason: "decoded byte length overflow" }),
    );
  }
  return Effect.succeed(byteLength);
};

export const decodeMeshoptBytes = (
  request: Readonly<{
    source: Uint8Array;
    count: number;
    stride: number;
    mode?: "ATTRIBUTES" | "TRIANGLES" | "INDICES";
  }>,
): Effect.Effect<Uint8Array, IoFormatError> =>
  Effect.gen(function* decodeBytes() {
    const byteLength = yield* validateMeshoptDims(request.count, request.stride);
    const meshoptMod = yield* Effect.tryPromise({
      try: () => import("meshoptimizer"),
      catch: (cause) => IoFormatError.make({ format: "meshoptimizer", reason: String(cause) }),
    });
    yield* Effect.tryPromise({
      try: () => meshoptMod.MeshoptDecoder.ready,
      catch: (cause) => IoFormatError.make({ format: "meshoptimizer", reason: String(cause) }),
    });
    return yield* Effect.try({
      try: () => {
        const target = new Uint8Array(byteLength);
        meshoptMod.MeshoptDecoder.decodeGltfBuffer(
          target,
          request.count,
          request.stride,
          request.source,
          request.mode ?? "ATTRIBUTES",
        );
        return target;
      },
      catch: (cause) => IoFormatError.make({ format: "meshoptimizer", reason: String(cause) }),
    });
  });
