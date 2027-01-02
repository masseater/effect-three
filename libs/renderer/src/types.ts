import type { color, mat3Identity, mat4Identity, vec2, vec3 } from "@effect-three/math/math";
import type {
  createCustomPointLight,
  createDirectionalShadowCaster,
  directionalLight,
  fog,
} from "@effect-three/shading/lights";
import type {
  createLightingModel,
  createNodeMaterial,
  normalizeTslHook,
  standardMaterial,
} from "@effect-three/shading/materials";
import type {
  createCanvasTexture,
  createCubeRenderTarget,
  createCubeTextureHandle,
  createDataArrayTexture,
  createDataTextureHandle,
  createDepthTexture,
  createStorageTexture,
  renderTarget,
  texture2D,
} from "@effect-three/shading/textures";
import type {
  createOrthographicCameraHandle,
  createPerspectiveCameraHandle,
  perspectiveCamera,
} from "@effect-three/spatial/cameras";
import type { boxGeometry } from "@effect-three/spatial/geometry";
import type {
  batchedMeshNode,
  createObject3D,
  createSceneHandle,
  meshNode,
  sceneNode,
} from "@effect-three/spatial/scene";
import type { Effect, Fiber, Option } from "effect";

export type Vec2 = ReturnType<typeof vec2>;
export type Vec3 = ReturnType<typeof vec3>;
export type Mat3 = ReturnType<typeof mat3Identity>;
export type Mat4 = ReturnType<typeof mat4Identity>;
export type RgbColor = ReturnType<typeof color>;
export type TextureDescriptor = ReturnType<typeof texture2D>;
export type TextureFormat = TextureDescriptor["format"];
export type TextureKind = TextureDescriptor["kind"];
export type TextureFilterMode = TextureDescriptor["minFilter"];
export type TextureWrapMode = TextureDescriptor["wrapS"];
export type TextureColorSpace = TextureDescriptor["colorSpace"];
/** @hime5 effect-three.renderer.types.texture-data-array */
export type TextureDataArray = Option.Option.Value<TextureDescriptor["data"]>;
export type TextureLevel = TextureDescriptor["levels"][number];
export type RenderTargetDescriptor = ReturnType<typeof renderTarget>;
export type MaterialDescriptor = ReturnType<typeof standardMaterial>;
export type MaterialKind = MaterialDescriptor["kind"];
export type BlendEquationMode = MaterialDescriptor["blendEquation"];
export type BlendFactorMode = MaterialDescriptor["blendSrc"];
export type DepthFuncMode = MaterialDescriptor["depthFunc"];
export type StencilOpMode = MaterialDescriptor["stencilFail"];
export type TslHookInput = Parameters<typeof normalizeTslHook>[0];
export type LightingModel = ReturnType<typeof createLightingModel>;
export type NodeMaterialHandle = ReturnType<typeof createNodeMaterial>;
export type LightDescriptor = ReturnType<typeof directionalLight>;
export type FogDescriptor = ReturnType<typeof fog>;
export type DirectionalShadowCasterHandle = ReturnType<typeof createDirectionalShadowCaster>;
export type CustomPointLightHandle = ReturnType<typeof createCustomPointLight>;
export type BufferGeometry = ReturnType<typeof boxGeometry>;
export type BufferAttribute = BufferGeometry["attributes"][string];
export type AttributeStepMode = NonNullable<BufferAttribute["stepMode"]>;
export type SceneNode = ReturnType<typeof sceneNode>;
export type MeshNode = ReturnType<typeof meshNode>;
export type BatchedMeshNode = ReturnType<typeof batchedMeshNode>;
export type MutableObject3D = ReturnType<typeof createObject3D>;
export type MutableScene = ReturnType<typeof createSceneHandle>;
export type CameraState = ReturnType<typeof perspectiveCamera>;
export type MutablePerspectiveCamera = ReturnType<typeof createPerspectiveCameraHandle>;
export type MutableOrthographicCamera = ReturnType<typeof createOrthographicCameraHandle>;
export type DataTextureHandle = ReturnType<typeof createDataTextureHandle>;
export type DataArrayTextureHandle = ReturnType<typeof createDataArrayTexture>;
export type StorageTextureHandle = ReturnType<typeof createStorageTexture>;
export type DepthTextureHandle = ReturnType<typeof createDepthTexture>;
export type CanvasTextureHandle = ReturnType<typeof createCanvasTexture>;
export type CubeTextureHandle = ReturnType<typeof createCubeTextureHandle>;
export type CubeRenderTargetHandle = ReturnType<typeof createCubeRenderTarget>;

/** @hime5 effect-three.types.mutable-texture-union */
export type TextureHandleLike =
  | DataTextureHandle
  | DataArrayTextureHandle
  | StorageTextureHandle
  | DepthTextureHandle
  | CanvasTextureHandle
  | CubeTextureHandle;

/** @hime5 effect-three.types.texture-input */
export type TextureInput = TextureDescriptor | TextureHandleLike;

/** @hime5 effect-three.types.material-input */
export type MaterialInput = MaterialDescriptor | NodeMaterialHandle;

/** @hime5 effect-three.types.camera-input */
export type CameraInput = CameraState | MutablePerspectiveCamera | MutableOrthographicCamera;

/** @hime5 effect-three.types.scene-input */
export type SceneGraphInput = SceneNode | MutableScene | MutableObject3D;

/** @hime5 effect-three.types.light-input */
export type LightInput = LightDescriptor | DirectionalShadowCasterHandle | CustomPointLightHandle;

/** @hime5 effect-three.types.backend-kind */
export type BackendKind = "webgpu" | "webgl2" | "headless";

export type CoordinateSystemKind = Exclude<BackendKind, "headless">;

/** @hime5 effect-three.types.draw-primitive-topology */
export type DrawPrimitiveTopology = "triangle-list" | "line-list" | "line-strip" | "point-list";

/** @hime5 effect-three.types.tone-mapping-kind */
export type ToneMappingKind =
  | "none"
  | "linear"
  | "reinhard"
  | "cineon"
  | "aces-filmic"
  | "agx"
  | "neutral";

/** @hime5 effect-three.types.clock-mode */
export type ClockMode = "manual" | "fixed-step" | "animation-frame";

/** @hime5 effect-three.types.gpu-query-kind */
export type GpuQueryKind = "timestamp" | "occlusion";

/** @hime5 effect-three.types.xr-session-mode */
export type XrSessionMode = "inline" | "immersive-vr" | "immersive-ar";

/** @hime5 effect-three.types.render-stats */
export interface RenderStats {
  readonly frame: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly instances: number;
  readonly backend: BackendKind;
}

/** @hime5 effect-three.types.draw-command */
export interface DrawCommand {
  readonly id: string;
  readonly geometryId: string;
  readonly materialId: string;
  readonly vertexCount: number;
  readonly indexCount: number;
  readonly instanceCount: number;
  readonly firstInstance: number;
  readonly isBatched: boolean;
}

/** @hime5 effect-three.types.render-bundle */
export interface RenderBundleDescriptor {
  readonly id: string;
  readonly commands: readonly DrawCommand[];
  readonly colorFormat: TextureFormat;
  readonly depthFormat: TextureFormat;
  readonly sampleCount: number;
}

/** @hime5 effect-three.types.pass-kind */
export type PassKind =
  | "scene"
  | "bloom"
  | "fxaa"
  | "smaa"
  | "taa"
  | "traa"
  | "ssao"
  | "gtao"
  | "ssr"
  | "dof"
  | "motion-blur"
  | "outline"
  | "lut3d"
  | "film"
  | "vignette"
  | "color-grading"
  | "shader";

/** @hime5 effect-three.types.post-pass */
export interface PostPassDescriptor {
  readonly id: string;
  readonly kind: PassKind;
  readonly enabled: boolean;
  readonly strength: number;
  readonly threshold: number;
  readonly radius: number;
  readonly parameters: Readonly<Record<string, number>>;
}

/** @hime5 effect-three.types.viewport-rect */
export interface ViewportRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** @hime5 effect-three.types.mrt-blend-mode */
export type MrtAttachmentBlendMode = "material" | Exclude<MaterialDescriptor["blending"], "custom">;

/** @hime5 effect-three.types.mrt-attachment-spec */
export interface MrtAttachmentSpec {
  readonly name: string;
  readonly format: TextureFormat;
  readonly filter?: TextureFilterMode;
  readonly blendMode?: MrtAttachmentBlendMode;
}

/** @hime5 effect-three.types.render-target-options */
export interface RenderTargetHandleOptions {
  readonly id?: string;
  readonly width?: number;
  readonly height?: number;
  readonly format?: TextureFormat;
  readonly colorCount?: number;
  readonly hasDepth?: boolean;
  readonly depthBuffer?: boolean;
  readonly stencilBuffer?: boolean;
  readonly depthTexture?: DepthTextureHandle | TextureDescriptor;
  readonly colorSpace?: TextureColorSpace;
  readonly wrapS?: TextureWrapMode;
  readonly wrapT?: TextureWrapMode;
  readonly minFilter?: TextureFilterMode;
  readonly magFilter?: TextureFilterMode;
  readonly mipmaps?: boolean;
  readonly anisotropy?: number;
  readonly samples?: number;
  readonly attachments?: readonly MrtAttachmentSpec[];
}

/** @hime5 effect-three.types.render-target-handle */
export interface RenderTargetHandle {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly format: TextureFormat;
  readonly colorCount: number;
  readonly hasDepth: boolean;
  readonly colorSpace: TextureColorSpace;
  readonly samples: number;
  readonly attachments: readonly MrtAttachmentSpec[];
  readonly texture: TextureDescriptor;
  readonly depthTexture: Option.Option<TextureDescriptor>;
  readonly version: number;
  readonly disposed: boolean;
  readonly setSize: (width: number, height: number) => void;
  readonly getAttachment: (name: string) => Option.Option<TextureDescriptor>;
  readonly setAttachmentBlendMode: (name: string, mode: MrtAttachmentBlendMode) => void;
  readonly addAttachment: (spec: MrtAttachmentSpec) => void;
  readonly dispose: () => void;
  readonly toDescriptor: () => RenderTargetDescriptor;
}

/** @hime5 effect-three.types.texture-region-upload */
export interface TextureRegionUpload {
  readonly mipLevel?: number;
  readonly origin?: readonly [number, number, number];
  readonly size: readonly [number, number, number];
  readonly data: TextureDataArray;
  readonly bytesPerRow: number;
  readonly rowsPerImage?: number;
  readonly offset?: number;
}

/** @hime5 effect-three.types.resource-log-entry */
export interface ResourceLogEntry {
  readonly type: string;
  readonly name: string;
}

/** @hime5 effect-three.types.frame-info */
export interface FrameInfo {
  readonly frame: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly instances: number;
  readonly resourceLog: readonly ResourceLogEntry[];
}

/** @hime5 effect-three.types.backend-adapter-info */
export interface BackendAdapterInfo {
  readonly vendor: string;
  readonly architecture: string;
  readonly description: string;
  readonly isFallbackAdapter: boolean;
}

/** @hime5 effect-three.types.backend-info */
export interface BackendInfo {
  readonly backend: BackendKind;
  readonly isWebGpu: boolean;
  readonly isEmulated: boolean;
  readonly coordinateSystem: CoordinateSystemKind;
  readonly hasTimestampQueries: boolean;
  readonly adapter: BackendAdapterInfo;
}

/** @hime5 effect-three.types.device-lost-info */
export interface DeviceLostInfo {
  readonly reason: string;
  readonly message: string;
}

/** @hime5 effect-three.types.render-inspector */
export interface RenderInspector {
  readonly beginRender?: () => void;
  readonly finishRender?: () => void;
}

/** @hime5 effect-three.types.pass-timing-entry */
export interface PassTimingEntry {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly startMs: number;
  readonly deltaMs: number;
}

/** @hime5 effect-three.types.profile-result */
export interface ProfileResult {
  readonly totalMs: number;
  readonly passes: readonly PassTimingEntry[];
}

/** @hime5 effect-three.types.renderer-host-like */
export interface RendererHostLike {
  readonly backend: BackendKind;
  readonly setRenderTarget: (target: RenderTargetHandle | null) => Effect.Effect<void>;
  readonly getRenderTarget: Effect.Effect<Option.Option<RenderTargetHandle>>;
  readonly setViewport: (rect: ViewportRect | null) => Effect.Effect<void>;
  readonly renderFullscreenQuad: (
    target: RenderTargetHandle | null,
    material: MaterialInput,
  ) => Effect.Effect<void>;
  readonly compileAsync: (shaderSource: string) => Effect.Effect<Fiber.Fiber<number>>;
  readonly getDrawingBufferSize: Effect.Effect<Readonly<{ width: number; height: number }>>;
  readonly getBackendInfo: Effect.Effect<BackendInfo>;
  readonly getToneMapping: Effect.Effect<ToneMappingKind>;
  readonly updateFrame: (delta?: number) => Effect.Effect<number>;
  readonly renderScene: (input: {
    readonly scene: SceneGraphInput;
    readonly camera: CameraInput;
    readonly materials: Readonly<Record<string, MaterialInput>>;
    readonly lights?: readonly LightInput[];
    readonly shadowCasters?: readonly DirectionalShadowCasterHandle[];
    readonly textures?: Readonly<Record<string, TextureInput>>;
    readonly clearColor?: RgbColor;
    readonly clearAlpha?: number;
  }) => Effect.Effect<RenderStats>;
}
