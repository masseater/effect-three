import { createMat4, createQuat, createVec3, vec3 } from "@effect-three/math/math";
import { COLUMN_Z_ROW_W, NOTHING, WHOLE } from "@effect-three/numbers";
import { Option } from "effect";

import { objectClass } from "#/scene/index.ts";
import type {
  DepthMode,
  Mat4,
  MutableMat4,
  MutableObject3D,
  MutableVec3,
  ObjectCopySource,
  SceneNodeBaseOptions,
  Vec3,
  Vec3Target,
} from "#/types.ts";

import type { CameraKind, CameraState, CameraViewOffset } from "./cameras.ts";

/** @hime5 effect-three.cameras.mutable-camera-base.default-near */
export const DEFAULT_CAMERA_NEAR = 0.1;

/** @hime5 effect-three.cameras.mutable-camera-base.default-far */
export const DEFAULT_CAMERA_FAR = 2000;

/** @hime5 effect-three.cameras.mutable-camera-base.viewport */
export interface CameraViewport {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** @hime5 effect-three.cameras.mutable-camera-base.options */
export interface CameraBaseOptions extends SceneNodeBaseOptions {
  readonly near?: number;
  readonly far?: number;
  readonly zoom?: number;
  readonly depthMode?: DepthMode;
  readonly reversedDepth?: boolean;
  readonly viewOffset?: CameraViewOffset;
}

/** @hime5 effect-three.cameras.mutable-camera-base.handle */
export interface MutableCameraBaseHandle extends MutableObject3D {
  near: number;
  far: number;
  zoom: number;
  depthMode: DepthMode;
  reversedDepth: boolean;
  view: Option.Option<CameraViewOffset>;
  viewport: Option.Option<CameraViewport>;
  readonly projectionMatrix: MutableMat4;
  readonly projectionMatrixInverse: MutableMat4;
  readonly matrixWorldInverse: MutableMat4;
  readonly clone: (recursive?: boolean) => MutableCameraBaseHandle;
  readonly toCameraState: () => CameraState;
}

/** @hime5 effect-three.cameras.mutable-camera-base.unit-scale */
const UNIT_SCALE: Vec3 = vec3(WHOLE, WHOLE, WHOLE);

type LensSource = Readonly<
  Pick<
    MutableCameraBaseHandle,
    | "depthMode"
    | "far"
    | "matrixWorldInverse"
    | "near"
    | "projectionMatrix"
    | "projectionMatrixInverse"
    | "reversedDepth"
    | "view"
    | "zoom"
  >
>;

export class MutableCameraBase extends objectClass() implements MutableCameraBaseHandle {
  public near: number;
  public far: number;
  public zoom: number;
  public depthMode: DepthMode;
  public reversedDepth: boolean;
  public view: Option.Option<CameraViewOffset>;
  public viewport: Option.Option<CameraViewport> = Option.none();
  public readonly projectionMatrix: MutableMat4 = createMat4();
  public readonly projectionMatrixInverse: MutableMat4 = createMat4();
  public readonly matrixWorldInverse: MutableMat4 = createMat4();

  public constructor(options: CameraBaseOptions = {}) {
    super("object", { ...options, isCamera: true });
    this.near = options.near ?? DEFAULT_CAMERA_NEAR;
    this.far = options.far ?? DEFAULT_CAMERA_FAR;
    this.zoom = options.zoom ?? WHOLE;
    this.depthMode = options.depthMode ?? "webgpu-zero-to-one";
    this.reversedDepth = options.reversedDepth ?? false;
    this.view = Option.fromUndefinedOr(options.viewOffset);
  }

  #refreshInverse(): void {
    const position = createVec3();
    const turn = createQuat();
    const size = createVec3();
    this.matrixWorld.decompose(position, turn, size);
    if (size.equals(UNIT_SCALE)) {
      this.matrixWorldInverse.copy(this.matrixWorld).invert();
      return;
    }
    this.matrixWorldInverse.compose(position, turn, UNIT_SCALE).invert();
  }

  protected writeProjection(mat: Mat4): void {
    this.projectionMatrix.copy(mat);
    this.projectionMatrixInverse.copy(mat).invert();
  }

  public override updateMatrixWorld(force = false): void {
    super.updateMatrixWorld(force);
    this.#refreshInverse();
  }

  public override updateWorldMatrix(
    updateParents = false,
    updateChildren = false,
    force = false,
  ): boolean {
    const isRefreshed = super.updateWorldMatrix(updateParents, updateChildren, force);
    this.#refreshInverse();
    return isRefreshed;
  }

  public override getWorldDirection(target: Vec3Target = createVec3()): MutableVec3 {
    return super.getWorldDirection(target).negate();
  }

  #copyLens(source: LensSource): void {
    this.near = source.near;
    this.far = source.far;
    this.zoom = source.zoom;
    this.view = source.view;
    this.depthMode = source.depthMode;
    this.reversedDepth = source.reversedDepth;
    this.projectionMatrix.copy(source.projectionMatrix);
    this.projectionMatrixInverse.copy(source.projectionMatrixInverse);
    this.matrixWorldInverse.copy(source.matrixWorldInverse);
  }

  public override copy(source: ObjectCopySource, recursive = true): this {
    super.copy(source, recursive);
    if (source instanceof MutableCameraBase) {
      this.#copyLens(source);
    }
    return this;
  }

  public override clone(recursive = true): MutableCameraBaseHandle {
    return new MutableCameraBase().copy(this, recursive);
  }

  #projectionKind(): CameraKind {
    if (this.projectionMatrix.elements[COLUMN_Z_ROW_W] === NOTHING) {
      return "orthographic";
    }
    return "perspective";
  }

  public toCameraState(): CameraState {
    return {
      kind: this.#projectionKind(),
      depthMode: this.depthMode,
      position: this.position.toImmutable(),
      quaternion: this.quaternion.toImmutable(),
      worldMatrix: this.matrixWorld.toImmutable(),
      viewMatrix: this.matrixWorldInverse.toImmutable(),
      projectionMatrix: this.projectionMatrix.toImmutable(),
      near: this.near,
      far: this.far,
    };
  }
}

export const createCamera = (options: CameraBaseOptions = {}): MutableCameraBaseHandle =>
  new MutableCameraBase(options);
