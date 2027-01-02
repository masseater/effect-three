import type { vec2, vec3 } from "@effect-three/math/math";
import type { texture2D } from "@effect-three/shading/textures";
import type { boxGeometry } from "@effect-three/spatial/geometry";
import { Schema } from "effect";

export type Vec2 = ReturnType<typeof vec2>;
export type Vec3 = ReturnType<typeof vec3>;
export type BufferGeometry = ReturnType<typeof boxGeometry>;
export type TextureDescriptor = ReturnType<typeof texture2D>;

const taggedError = Schema.TaggedError;

export class IoFormatError extends taggedError<IoFormatError, { readonly brand: unique symbol }>()(
  "IoFormatError",
  { format: Schema.String, reason: Schema.String },
) {}

/** @hime5 effect-three.io.types.mtl-material */
export interface MtlMaterialDescriptor {
  readonly name: string;
  readonly diffuse: readonly [number, number, number];
  readonly specular: readonly [number, number, number];
  readonly ambient: readonly [number, number, number];
  readonly shininess: number;
  readonly opacity: number;
}

/** @hime5 effect-three.io.types.named-mesh */
export interface NamedMeshSpec {
  readonly name: string;
  readonly geometry: BufferGeometry;
}

/** @hime5 effect-three.io.types.gltf-document */
export interface GltfDocument {
  readonly asset: Readonly<{ version: string; generator: string }>;
  readonly meshes: readonly Readonly<{
    name: string;
    positions: readonly number[];
    normals: readonly number[];
    indices: readonly number[];
  }>[];
}

/** @hime5 effect-three.io.types.gltf-buffer-schema */
export const GltfBufferSchema = Schema.Struct({
  byteLength: Schema.Finite,
  uri: Schema.optional(Schema.String),
});

/** @hime5 effect-three.io.types.gltf-buffer-view-schema */
export const GltfBufferViewSchema = Schema.Struct({
  buffer: Schema.Finite,
  byteOffset: Schema.optional(Schema.Finite),
  byteLength: Schema.Finite,
  byteStride: Schema.optional(Schema.Finite),
  target: Schema.optional(Schema.Finite),
});

/** @hime5 effect-three.io.types.gltf-finite-array */
export const GltfFiniteArraySchema = Schema.Array(Schema.Finite);

/** @hime5 effect-three.io.types.gltf-accessor-schema */
export const GltfAccessorSchema = Schema.Struct({
  bufferView: Schema.Finite,
  byteOffset: Schema.optional(Schema.Finite),
  componentType: Schema.Finite,
  count: Schema.Finite,
  type: Schema.String,
  min: GltfFiniteArraySchema.pipe(Schema.optional),
  max: GltfFiniteArraySchema.pipe(Schema.optional),
});

/** @hime5 effect-three.io.types.gltf-primitive-schema */
export const GltfPrimitiveSchema = Schema.Struct({
  attributes: Schema.Struct({
    POSITION: Schema.Finite,
    NORMAL: Schema.optional(Schema.Finite),
  }),
  indices: Schema.optional(Schema.Finite),
  mode: Schema.optional(Schema.Finite),
});

/** @hime5 effect-three.io.types.gltf-mesh-schema */
export const GltfMeshSchema = Schema.Struct({
  name: Schema.optional(Schema.String),
  primitives: Schema.Array(GltfPrimitiveSchema),
});

/** @hime5 effect-three.io.types.gltf-scene-schema */
export const GltfSceneSchema = Schema.Struct({
  nodes: GltfFiniteArraySchema,
});

/** @hime5 effect-three.io.types.gltf-node-schema */
export const GltfNodeSchema = Schema.Struct({
  name: Schema.optional(Schema.String),
  mesh: Schema.optional(Schema.Finite),
});

/** @hime5 effect-three.io.types.gltf-doc-schema */
export const GltfDocSchema = Schema.Struct({
  asset: Schema.Struct({
    version: Schema.String,
    generator: Schema.optional(Schema.String),
  }),
  scene: Schema.optional(Schema.Finite),
  scenes: Schema.Array(GltfSceneSchema).pipe(Schema.optional),
  nodes: Schema.Array(GltfNodeSchema).pipe(Schema.optional),
  meshes: Schema.Array(GltfMeshSchema),
  accessors: Schema.Array(GltfAccessorSchema),
  bufferViews: Schema.Array(GltfBufferViewSchema),
  buffers: Schema.Array(GltfBufferSchema),
}).pipe(Schema.fromJsonString);

/** @hime5 effect-three.io.types.svg-segment */
export interface SvgContour {
  readonly points: readonly Vec2[];
  readonly closed: boolean;
}

/** @hime5 effect-three.io.types.typeface-glyph */
export interface TypefaceGlyph {
  readonly ha: number;
  readonly outline: string;
}

/** @hime5 effect-three.io.types.typeface-font */
export interface TypefaceFontDescriptor {
  readonly familyName: string;
  readonly resolution: number;
  readonly ascender: number;
  readonly descender: number;
  readonly underlineThickness: number;
  readonly boundingBox: Readonly<{ xMin: number; xMax: number; yMin: number; yMax: number }>;
  readonly glyphs: Readonly<Record<string, TypefaceGlyph>>;
}
