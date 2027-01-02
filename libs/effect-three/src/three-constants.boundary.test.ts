import type { createColorManagement, sampleCubic } from "@effect-three/math/math";
import type { createRenderTarget, defaultRendererConfig } from "@effect-three/renderer/renderer";
import type { createAnimationMixer, numberKeyframeTrack } from "@effect-three/runtime/animation";
import type { createCubeCamera } from "@effect-three/spatial/cameras";
import type { createBufferAttribute } from "@effect-three/spatial/geometry";
import type { tslNormalMap } from "@effect-three/tsl/tsl";
import { layer as nodeFsLayer } from "@effect/platform-node-shared/NodeFileSystem";
import { Effect, FileSystem, Record as EffRecord, Schema } from "effect";
import type { Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import type {
  animationClip,
  directionalLight,
  standardMaterial,
  texture2D,
  textureFormat,
} from "./index.ts";

type Material = ReturnType<typeof standardMaterial>;
type Attachment = ReturnType<typeof createRenderTarget>["attachments"][number];
type Texture = ReturnType<typeof texture2D>;
type ShadowFilter = NonNullable<ReturnType<typeof directionalLight>["shadow"]>["filter"];
type ToneMapping = ReturnType<typeof defaultRendererConfig>["toneMapping"];
type Clip = ReturnType<typeof animationClip>;
type Track = ReturnType<typeof numberKeyframeTrack>;
type Action = ReturnType<ReturnType<typeof createAnimationMixer>["clipAction"]>;
type FormatOptions = NonNullable<Parameters<typeof textureFormat>[0]>;
type NormalPacking = NonNullable<NonNullable<Parameters<typeof tslNormalMap>[1]>["packing"]>;
type Transfer = ReturnType<ReturnType<typeof createColorManagement>["getTransfer"]>;
type Loop = Parameters<Action["setLoop"]>[0];
type Ending = NonNullable<Parameters<typeof sampleCubic>[0]["endingStart"]>;
type Attribute = ReturnType<typeof createBufferAttribute>;
type System = Parameters<ReturnType<typeof createCubeCamera>["updateCoordinateSystem"]>[0];

/** @hime5 effect-three.test.three-constants.table */
const THREE_CONSTANTS = {
  "./tsl#tslNormalMap.packing": {
    NoNormalPacking: "none",
    NormalRGPacking: "rg",
    NormalGAPacking: "ga",
  } satisfies Record<string, NormalPacking>,
  "./materials#standardMaterial.blending": {
    NoBlending: "none",
    NormalBlending: "normal",
    AdditiveBlending: "additive",
    SubtractiveBlending: "subtractive",
    MultiplyBlending: "multiply",
    CustomBlending: "custom",
  } satisfies Record<string, Material["blending"]>,
  "./renderer#createRenderTarget.attachments.blendMode": {
    MaterialBlending: "material",
  } satisfies Record<string, NonNullable<Attachment["blendMode"]>>,
  "./materials#standardMaterial.blendEquation": {
    AddEquation: "add",
    SubtractEquation: "subtract",
    ReverseSubtractEquation: "reverse-subtract",
    MinEquation: "min",
    MaxEquation: "max",
  } satisfies Record<string, Material["blendEquation"]>,
  "./materials#standardMaterial.blendSrc": {
    ZeroFactor: "zero",
    OneFactor: "one",
    SrcColorFactor: "src-color",
    OneMinusSrcColorFactor: "one-minus-src-color",
    SrcAlphaFactor: "src-alpha",
    OneMinusSrcAlphaFactor: "one-minus-src-alpha",
    DstAlphaFactor: "dst-alpha",
    OneMinusDstAlphaFactor: "one-minus-dst-alpha",
    DstColorFactor: "dst-color",
    OneMinusDstColorFactor: "one-minus-dst-color",
    SrcAlphaSaturateFactor: "src-alpha-saturate",
    ConstantColorFactor: "constant-color",
    OneMinusConstantColorFactor: "one-minus-constant-color",
    ConstantAlphaFactor: "constant-alpha",
    OneMinusConstantAlphaFactor: "one-minus-constant-alpha",
  } satisfies Record<string, Material["blendSrc"]>,
  "./materials#standardMaterial.depthFunc": {
    NeverDepth: "never",
    AlwaysDepth: "always",
    LessDepth: "less",
    LessEqualDepth: "less-equal",
    EqualDepth: "equal",
    GreaterEqualDepth: "greater-equal",
    GreaterDepth: "greater",
    NotEqualDepth: "not-equal",
  } satisfies Record<string, Material["depthFunc"]>,
  "./materials#standardMaterial.stencilFunc": {
    NeverStencilFunc: "never",
    AlwaysStencilFunc: "always",
    LessStencilFunc: "less",
    LessEqualStencilFunc: "less-equal",
    EqualStencilFunc: "equal",
    GreaterEqualStencilFunc: "greater-equal",
    GreaterStencilFunc: "greater",
    NotEqualStencilFunc: "not-equal",
  } satisfies Record<string, Material["stencilFunc"]>,
  "./textures#depthTexture.compareFunction": {
    NeverCompare: "never",
    AlwaysCompare: "always",
    LessCompare: "less",
    LessEqualCompare: "less-equal",
    EqualCompare: "equal",
    GreaterEqualCompare: "greater-equal",
    GreaterCompare: "greater",
    NotEqualCompare: "not-equal",
  } satisfies Record<string, Option.Option.Value<Texture["compareFunction"]>>,
  "./materials#standardMaterial.stencilZPass": {
    ZeroStencilOp: "zero",
    KeepStencilOp: "keep",
    ReplaceStencilOp: "replace",
    IncrementStencilOp: "increment-clamp",
    DecrementStencilOp: "decrement-clamp",
    IncrementWrapStencilOp: "increment-wrap",
    DecrementWrapStencilOp: "decrement-wrap",
    InvertStencilOp: "invert",
  } satisfies Record<string, Material["stencilZPass"]>,
  "./materials#standardMaterial.side": {
    FrontSide: "front",
    BackSide: "back",
    DoubleSide: "double",
    CullFaceBack: "front",
    CullFaceFront: "back",
    CullFaceNone: "double",
  } satisfies Record<string, Material["side"]>,
  "./materials#standardMaterial.combine": {
    MultiplyOperation: "multiply",
    MixOperation: "mix",
    AddOperation: "add",
  } satisfies Record<string, Material["combine"]>,
  "./materials#standardMaterial.normalMapType": {
    TangentSpaceNormalMap: "tangent-space",
    ObjectSpaceNormalMap: "object-space",
  } satisfies Record<string, Material["normalMapType"]>,
  "./materials#standardMaterial.depthPacking": {
    BasicDepthPacking: "basic",
    RGBADepthPacking: "rgba",
    RGBDepthPacking: "rgb",
    RGDepthPacking: "rg",
  } satisfies Record<string, Material["depthPacking"]>,
  "./lights#createDirectionalShadowCaster.filter": {
    BasicShadowMap: "basic",
    PCFShadowMap: "pcf",
    PCFSoftShadowMap: "pcf",
    VSMShadowMap: "vsm",
  } satisfies Record<string, ShadowFilter>,
  "./renderer#defaultRendererConfig.toneMapping": {
    NoToneMapping: "none",
  } satisfies Record<string, ToneMapping>,
  "./textures#dataTexture.mapping": {
    UVMapping: "uv",
    CubeReflectionMapping: "cube-reflection",
    CubeRefractionMapping: "cube-refraction",
    EquirectangularReflectionMapping: "equirectangular-reflection",
    EquirectangularRefractionMapping: "equirectangular-refraction",
  } satisfies Record<string, Texture["mapping"]>,
  "./textures#dataTexture.wrapS": {
    RepeatWrapping: "repeat",
    ClampToEdgeWrapping: "clamp-to-edge",
    MirroredRepeatWrapping: "mirrored-repeat",
  } satisfies Record<string, Texture["wrapS"]>,
  "./textures#dataTexture.minFilter": {
    NearestFilter: "nearest",
    NearestMipmapNearestFilter: "nearest-mipmap-nearest",
    NearestMipMapNearestFilter: "nearest-mipmap-nearest",
    NearestMipmapLinearFilter: "nearest-mipmap-linear",
    NearestMipMapLinearFilter: "nearest-mipmap-linear",
    LinearFilter: "linear",
    LinearMipmapNearestFilter: "linear-mipmap-nearest",
    LinearMipMapNearestFilter: "linear-mipmap-nearest",
    LinearMipmapLinearFilter: "linear-mipmap-linear",
    LinearMipMapLinearFilter: "linear-mipmap-linear",
  } satisfies Record<string, Texture["minFilter"]>,
  "./textures#dataTexture.colorSpace": {
    NoColorSpace: "no-color-space",
    SRGBColorSpace: "srgb",
    LinearSRGBColorSpace: "linear-srgb",
  } satisfies Record<string, Texture["colorSpace"]>,
  "./animation#createAnimationMixer.setLoop": {
    LoopOnce: "once",
    LoopRepeat: "repeat",
    LoopPingPong: "pingpong",
  } satisfies Record<string, Loop>,
  "./animation#numberKeyframeTrack.interpolation": {
    InterpolateDiscrete: "discrete",
    InterpolateLinear: "linear",
    InterpolateSmooth: "smooth",
    InterpolateBezier: "bezier",
  } satisfies Record<string, Track["interpolation"]>,
  "./math#createColorManagement.getTransfer": {
    LinearTransfer: "linear",
    SRGBTransfer: "srgb",
  } satisfies Record<string, Transfer>,
  "./math#sampleCubic.endingStart": {
    ZeroCurvatureEnding: "zero-curvature",
    ZeroSlopeEnding: "zero-slope",
    WrapAroundEnding: "wrap-around",
  } satisfies Record<string, Ending>,
  "./animation#animationClip.blendMode": {
    NormalAnimationBlendMode: "normal",
    AdditiveAnimationBlendMode: "additive",
  } satisfies Record<string, Clip["blendMode"]>,
  "./geometry#createBufferAttribute.usage": {
    StaticDrawUsage: "static-draw",
    DynamicDrawUsage: "dynamic-draw",
    StreamDrawUsage: "stream-draw",
    StaticReadUsage: "static-read",
    DynamicReadUsage: "dynamic-read",
    StreamReadUsage: "stream-read",
    StaticCopyUsage: "static-copy",
    DynamicCopyUsage: "dynamic-copy",
    StreamCopyUsage: "stream-copy",
  } satisfies Record<string, Attribute["usage"]>,
  "./cameras#createCubeCamera.updateCoordinateSystem": {
    WebGLCoordinateSystem: "webgl",
    WebGPUCoordinateSystem: "webgpu",
  } satisfies Record<string, System>,
  "./textures#textureFormat.layout": {
    AlphaFormat: "alpha",
    RedFormat: "red",
    RedIntegerFormat: "red-integer",
    RGFormat: "rg",
    RGIntegerFormat: "rg-integer",
    RGBFormat: "rgb",
    RGBIntegerFormat: "rgb-integer",
    RGBAFormat: "rgba",
    RGBAIntegerFormat: "rgba-integer",
    DepthFormat: "depth",
    DepthStencilFormat: "depth-stencil",
  } satisfies Record<string, NonNullable<FormatOptions["layout"]>>,
  "./textures#textureFormat.type": {
    UnsignedByteType: "unsigned-byte",
    ByteType: "byte",
    ShortType: "short",
    UnsignedShortType: "unsigned-short",
    IntType: "int",
    UnsignedIntType: "unsigned-int",
    HalfFloatType: "half-float",
    FloatType: "float",
    UnsignedShort4444Type: "unsigned-short-4444",
    UnsignedShort5551Type: "unsigned-short-5551",
    UnsignedInt248Type: "unsigned-int-248",
    UnsignedInt5999Type: "unsigned-int-5999",
    UnsignedInt101111Type: "unsigned-int-101111",
  } satisfies Record<string, NonNullable<FormatOptions["type"]>>,
  "./textures#dataTexture.format": {
    RGB_S3TC_DXT1_Format: "bc1-rgb-unorm",
    RGBA_S3TC_DXT1_Format: "bc1-rgba-unorm",
    RGBA_S3TC_DXT3_Format: "bc2-rgba-unorm",
    RGBA_S3TC_DXT5_Format: "bc3-rgba-unorm",
    RED_RGTC1_Format: "bc4-r-unorm",
    SIGNED_RED_RGTC1_Format: "bc4-r-snorm",
    RED_GREEN_RGTC2_Format: "bc5-rg-unorm",
    SIGNED_RED_GREEN_RGTC2_Format: "bc5-rg-snorm",
    RGB_BPTC_UNSIGNED_Format: "bc6h-rgb-ufloat",
    RGB_BPTC_SIGNED_Format: "bc6h-rgb-float",
    RGBA_BPTC_Format: "bc7-rgba-unorm",
    RGB_ETC1_Format: "etc2-rgb8unorm",
    RGB_ETC2_Format: "etc2-rgb8unorm",
    RGBA_ETC2_EAC_Format: "etc2-rgba8unorm",
    R11_EAC_Format: "eac-r11unorm",
    SIGNED_R11_EAC_Format: "eac-r11snorm",
    RG11_EAC_Format: "eac-rg11unorm",
    SIGNED_RG11_EAC_Format: "eac-rg11snorm",
    RGB_PVRTC_4BPPV1_Format: "pvrtc1-4bpp-rgb-unorm",
    RGB_PVRTC_2BPPV1_Format: "pvrtc1-2bpp-rgb-unorm",
    RGBA_PVRTC_4BPPV1_Format: "pvrtc1-4bpp-rgba-unorm",
    RGBA_PVRTC_2BPPV1_Format: "pvrtc1-2bpp-rgba-unorm",
    RGBA_ASTC_4x4_Format: "astc-4x4-unorm",
    RGBA_ASTC_5x4_Format: "astc-5x4-unorm",
    RGBA_ASTC_5x5_Format: "astc-5x5-unorm",
    RGBA_ASTC_6x5_Format: "astc-6x5-unorm",
    RGBA_ASTC_6x6_Format: "astc-6x6-unorm",
    RGBA_ASTC_8x5_Format: "astc-8x5-unorm",
    RGBA_ASTC_8x6_Format: "astc-8x6-unorm",
    RGBA_ASTC_8x8_Format: "astc-8x8-unorm",
    RGBA_ASTC_10x5_Format: "astc-10x5-unorm",
    RGBA_ASTC_10x6_Format: "astc-10x6-unorm",
    RGBA_ASTC_10x8_Format: "astc-10x8-unorm",
    RGBA_ASTC_10x10_Format: "astc-10x10-unorm",
    RGBA_ASTC_12x10_Format: "astc-12x10-unorm",
    RGBA_ASTC_12x12_Format: "astc-12x12-unorm",
  } satisfies Record<string, Texture["format"]>,
} as const;

/** @hime5 effect-three.test.three-constants.ledger */
const LedgerSchema = Schema.Struct({
  three: Schema.Struct({ ported: Schema.Record(Schema.String, Schema.String) }),
});

const constantTargets = (): Readonly<Record<string, string>> => {
  const targets: Record<string, string> = {};
  for (const [place, values] of EffRecord.toEntries(THREE_CONSTANTS)) {
    for (const [name, value] of EffRecord.toEntries<string, string>(values)) {
      targets[name] = `${place}=${value}`;
    }
  }
  return targets;
};

const readPorted = Effect.fn(function* readPorted() {
  const fs = yield* FileSystem.FileSystem;
  const raw = yield* fs.readFileString(`${import.meta.dirname}/three-exports.json`);
  const { three } = yield* Schema.decodeEffect(Schema.fromJsonString(LedgerSchema))(raw);
  return three.ported;
});

describe("three-exports.json records the constants of three", () => {
  it("records each constant as a value that an option of this package accepts", () =>
    Effect.runPromise(
      Effect.gen(function* check() {
        const ported = yield* readPorted();

        expect(ported).toMatchObject(constantTargets());
      }).pipe(Effect.provide(nodeFsLayer)),
    ));
});
