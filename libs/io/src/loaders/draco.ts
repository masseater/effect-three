import {
  NOTHING,
  NO_ITEMS,
  STEP,
  VEC3_SIZE,
  WHOLE,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { bufferAttribute, bufferGeometry, withBounds } from "@effect-three/spatial/geometry";
import type {
  Attribute,
  Decoder,
  DecoderBuffer,
  DecoderModule,
  DracoFloat32Array,
  DracoInt32Array,
  Mesh,
  PointCloud,
  Status,
} from "draco3dgltf";
import { Effect, Option } from "effect";

import { IoFormatError } from "#/types.ts";
import type { BufferGeometry } from "#/types.ts";

/** @hime5 effect-three.io.draco.decode-context */
interface DracoDecodeContext {
  readonly mod: DecoderModule;
  readonly decoder: Decoder;
}

const dracoError = (reason: string): IoFormatError =>
  IoFormatError.make({ format: "draco", reason });

const withDracoResource = <Resource, Output>(
  mod: DecoderModule,
  create: () => Resource,
  use: (resource: Resource) => Effect.Effect<Output, IoFormatError>,
): Effect.Effect<Output, IoFormatError> =>
  Effect.acquireUseRelease(
    Effect.try({
      try: create,
      catch: (cause) => dracoError(String(cause)),
    }),
    use,
    (resource) =>
      Effect.sync(() => {
        mod.destroy(resource);
      }),
  );

const copyDracoFloats = (dracoFloats: DracoFloat32Array, count: number): Float32Array => {
  const values = new Float32Array(count);
  for (let idx = 0; idx < count; idx += STEP) {
    values[idx] = dracoFloats.GetValue(idx);
  }
  return values;
};

const readFloatAttribute = (
  ctx: DracoDecodeContext,
  pointCloud: PointCloud,
  attribute: Attribute,
): Effect.Effect<ReturnType<typeof bufferAttribute>, IoFormatError> =>
  withDracoResource(
    ctx.mod,
    () => new ctx.mod.DracoFloat32Array(),
    (dracoFloats) =>
      Effect.try({
        try: () => {
          const components = attribute.num_components();
          const count = pointCloud.num_points() * components;
          ctx.decoder.GetAttributeFloatForAllPoints(pointCloud, attribute, dracoFloats);
          return bufferAttribute(copyDracoFloats(dracoFloats, count), components);
        },
        catch: (cause) => dracoError(String(cause)),
      }),
  );

const lookupSemanticAttribute = (
  ctx: DracoDecodeContext,
  pointCloud: PointCloud,
  attrType: number,
): Effect.Effect<Option.Option<Attribute>, IoFormatError> =>
  Effect.try({
    try: () => {
      const attrId = ctx.decoder.GetAttributeId(pointCloud, attrType);
      if (attrId < NOTHING) {
        return Option.none<Attribute>();
      }
      return Option.some(ctx.decoder.GetAttribute(pointCloud, attrId));
    },
    catch: (cause) => dracoError(String(cause)),
  });

const readSemanticAttribute = Effect.fn(function* readSemanticAttribute(
  ctx: DracoDecodeContext,
  pointCloud: PointCloud,
  attrType: number,
): Effect.fn.Return<Option.Option<ReturnType<typeof bufferAttribute>>, IoFormatError> {
  const attrOpt = yield* lookupSemanticAttribute(ctx, pointCloud, attrType);
  if (Option.isNone(attrOpt)) {
    return Option.none();
  }
  if (attrOpt.value.num_components() <= NOTHING) {
    return yield* dracoError("invalid attribute component count");
  }
  const decoded = yield* readFloatAttribute(ctx, pointCloud, attrOpt.value);
  return Option.some(decoded);
});

const withOptionalAttr = (
  attrs: Readonly<Record<string, ReturnType<typeof bufferAttribute>>>,
  name: string,
  attrOpt: Option.Option<ReturnType<typeof bufferAttribute>>,
): Readonly<Record<string, ReturnType<typeof bufferAttribute>>> => {
  if (Option.isSome(attrOpt)) {
    return { ...attrs, [name]: attrOpt.value };
  }
  return attrs;
};

const extractAttributes = Effect.fn(function* extractAttributes(
  ctx: DracoDecodeContext,
  pointCloud: PointCloud,
): Effect.fn.Return<Readonly<Record<string, ReturnType<typeof bufferAttribute>>>, IoFormatError> {
  const posOpt = yield* readSemanticAttribute(ctx, pointCloud, ctx.mod.POSITION);
  if (Option.isNone(posOpt)) {
    return yield* dracoError("missing POSITION attribute");
  }
  const normOpt = yield* readSemanticAttribute(ctx, pointCloud, ctx.mod.NORMAL);
  const uvOpt = yield* readSemanticAttribute(ctx, pointCloud, ctx.mod.TEX_COORD);
  const withNorm = withOptionalAttr({ position: posOpt.value }, "normal", normOpt);
  return withOptionalAttr(withNorm, "uv", uvOpt);
});

const writeFaceTriple = (
  indices: Uint32Array,
  faceIdx: number,
  face: DracoInt32Array,
): Uint32Array => {
  const offset = faceIdx * VEC3_SIZE;
  indices[offset] = face.GetValue(X_OFFSET);
  indices[offset + Y_OFFSET] = face.GetValue(Y_OFFSET);
  indices[offset + Z_OFFSET] = face.GetValue(Z_OFFSET);
  return indices;
};

const fillMeshIndices = (
  ctx: DracoDecodeContext,
  mesh: Mesh,
  face: DracoInt32Array,
): Uint32Array => {
  const numFaces = mesh.num_faces();
  const indices = new Uint32Array(numFaces * VEC3_SIZE);
  for (let faceIdx = 0; faceIdx < numFaces; faceIdx += STEP) {
    ctx.decoder.GetFaceFromMesh(mesh, faceIdx, face);
    writeFaceTriple(indices, faceIdx, face);
  }
  return indices;
};

const extractMeshIndices = (
  ctx: DracoDecodeContext,
  mesh: Mesh,
): Effect.Effect<ReturnType<typeof bufferAttribute>, IoFormatError> =>
  withDracoResource(
    ctx.mod,
    () => new ctx.mod.DracoInt32Array(),
    (face) =>
      Effect.try({
        try: () => bufferAttribute(fillMeshIndices(ctx, mesh, face), WHOLE),
        catch: (cause) => dracoError(String(cause)),
      }),
  );

interface DracoTargetSpec<Target extends PointCloud> {
  readonly create: () => Target;
  readonly decode: (target: Target) => Status;
  readonly readIndex: (
    target: Target,
  ) => Effect.Effect<Option.Option<ReturnType<typeof bufferAttribute>>, IoFormatError>;
}

const decodeDracoTarget = <Target extends PointCloud>(
  ctx: DracoDecodeContext,
  spec: DracoTargetSpec<Target>,
): Effect.Effect<BufferGeometry, IoFormatError> =>
  withDracoResource(ctx.mod, spec.create, (target) =>
    Effect.gen(function* runDecode() {
      const status = yield* Effect.try({
        try: () => spec.decode(target),
        catch: (cause) => dracoError(String(cause)),
      });
      if (!status.ok()) {
        return yield* dracoError(status.error_msg());
      }
      const attrs = yield* extractAttributes(ctx, target);
      const index = yield* spec.readIndex(target);
      return withBounds(bufferGeometry(attrs, { index }));
    }),
  );

const decodeMeshGeometry = (
  ctx: DracoDecodeContext,
  buffer: DecoderBuffer,
): Effect.Effect<BufferGeometry, IoFormatError> =>
  decodeDracoTarget(ctx, {
    create: () => new ctx.mod.Mesh(),
    decode: (mesh) => ctx.decoder.DecodeBufferToMesh(buffer, mesh),
    readIndex: (mesh) => extractMeshIndices(ctx, mesh).pipe(Effect.asSome),
  });

const decodePointCloudGeometry = (
  ctx: DracoDecodeContext,
  buffer: DecoderBuffer,
): Effect.Effect<BufferGeometry, IoFormatError> =>
  decodeDracoTarget(ctx, {
    create: () => new ctx.mod.PointCloud(),
    decode: (pointCloud) => ctx.decoder.DecodeBufferToPointCloud(buffer, pointCloud),
    readIndex: () => Effect.succeedNone,
  });

const decodeBufferWithContext = Effect.fn(function* decodeBufferWithContext(
  ctx: DracoDecodeContext,
  buffer: DecoderBuffer,
  bytes: Uint8Array,
): Effect.fn.Return<BufferGeometry, IoFormatError> {
  const view = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const geoType = yield* Effect.try({
    try: () => {
      buffer.Init(view, bytes.byteLength);
      return ctx.decoder.GetEncodedGeometryType(buffer);
    },
    catch: (cause) => dracoError(String(cause)),
  });
  if (geoType === ctx.mod.TRIANGULAR_MESH) {
    return yield* decodeMeshGeometry(ctx, buffer);
  }
  if (geoType === ctx.mod.POINT_CLOUD) {
    return yield* decodePointCloudGeometry(ctx, buffer);
  }
  return yield* dracoError("unsupported draco geometry type");
});

export const decodeDracoWithModule = (
  mod: DecoderModule,
  bytes: Uint8Array,
): Effect.Effect<BufferGeometry, IoFormatError> => {
  if (bytes.byteLength === NO_ITEMS) {
    return Effect.fail(dracoError("empty draco buffer"));
  }
  return withDracoResource(
    mod,
    () => new mod.Decoder(),
    (decoder) =>
      withDracoResource(
        mod,
        () => new mod.DecoderBuffer(),
        (buffer) => decodeBufferWithContext({ mod, decoder }, buffer, bytes),
      ),
  );
};
