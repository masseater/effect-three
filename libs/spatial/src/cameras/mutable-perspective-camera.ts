import { DEG_TO_RAD, HALF, NEG_ONE, ONE, RAD_TO_DEG, TWO, ZERO } from "@effect-three/core/numbers";
import { createVec3, vec2 } from "@effect-three/math/math";
import { Option } from "effect";

import type { ObjectCopySource, Vec2 } from "#/types.ts";

import type { CameraViewOffset } from "./cameras.ts";
import { perspectiveProjection } from "./cameras.ts";
import type { CameraBaseOptions, MutableCameraBaseHandle } from "./mutable-camera-base.ts";
import { MutableCameraBase } from "./mutable-camera-base.ts";

/** @hime5 effect-three.cameras.mutable-perspective.default-fov */
const DEFAULT_FOV = 50;

/** @hime5 effect-three.cameras.mutable-perspective.default-focus */
const DEFAULT_FOCUS = 10;

/** @hime5 effect-three.cameras.mutable-perspective.default-film-gauge */
const DEFAULT_FILM_GAUGE = 35;

/** @hime5 effect-three.cameras.mutable-perspective.options */
export interface PerspectiveCameraHandleOptions extends CameraBaseOptions {
  readonly fov?: number;
  readonly aspect?: number;
  readonly focus?: number;
  readonly filmGauge?: number;
  readonly filmOffset?: number;
}

/** @hime5 effect-three.cameras.mutable-perspective.view-bounds */
interface ViewBounds {
  readonly min: Vec2;
  readonly max: Vec2;
}

/** @hime5 effect-three.cameras.mutable-perspective.handle */
export interface MutablePerspectiveCamera extends MutableCameraBaseHandle {
  readonly isPerspectiveCamera: true;
  fov: number;
  aspect: number;
  focus: number;
  filmGauge: number;
  filmOffset: number;
  readonly setFocalLength: (focalLength: number) => MutablePerspectiveCamera;
  readonly getFocalLength: () => number;
  readonly getEffectiveFov: () => number;
  readonly getFilmWidth: () => number;
  readonly getFilmHeight: () => number;
  readonly getViewBounds: (distance: number) => ViewBounds;
  readonly getViewSize: (distance: number) => Vec2;
  readonly setViewOffset: (offset: CameraViewOffset) => MutablePerspectiveCamera;
  readonly clearViewOffset: () => MutablePerspectiveCamera;
  readonly updateProjectionMatrix: () => MutablePerspectiveCamera;
  readonly clone: (recursive?: boolean) => MutablePerspectiveCamera;
}

export class MutablePerspectiveCameraImpl
  extends MutableCameraBase
  implements MutablePerspectiveCamera
{
  public readonly isPerspectiveCamera = true;
  public fov: number;
  public aspect: number;
  public focus: number;
  public filmGauge: number;
  public filmOffset: number;

  public constructor(options: PerspectiveCameraHandleOptions = {}) {
    super(options);
    this.fov = options.fov ?? DEFAULT_FOV;
    this.aspect = options.aspect ?? ONE;
    this.focus = options.focus ?? DEFAULT_FOCUS;
    this.filmGauge = options.filmGauge ?? DEFAULT_FILM_GAUGE;
    this.filmOffset = options.filmOffset ?? ZERO;
    this.updateMatrixWorld(true);
    this.updateProjectionMatrix();
  }

  public getFilmWidth(): number {
    return this.filmGauge * Math.min(this.aspect, ONE);
  }

  public getFilmHeight(): number {
    return this.filmGauge / Math.max(this.aspect, ONE);
  }

  public setFocalLength(focalLength: number): this {
    const slope = (HALF * this.getFilmHeight()) / focalLength;
    this.fov = RAD_TO_DEG * TWO * Math.atan(slope);
    return this.updateProjectionMatrix();
  }

  #halfSlope(): number {
    return Math.tan(DEG_TO_RAD * HALF * this.fov);
  }

  public getFocalLength(): number {
    return (HALF * this.getFilmHeight()) / this.#halfSlope();
  }

  public getEffectiveFov(): number {
    return RAD_TO_DEG * TWO * Math.atan(this.#halfSlope() / this.zoom);
  }

  #viewCorner(side: number, distance: number): Vec2 {
    const corner = createVec3(side, side, HALF).applyMatrix4(this.projectionMatrixInverse);
    const reach = -distance / corner.zz;
    return vec2(corner.x * reach, corner.y * reach);
  }

  public getViewBounds(distance: number): ViewBounds {
    return { min: this.#viewCorner(NEG_ONE, distance), max: this.#viewCorner(ONE, distance) };
  }

  public getViewSize(distance: number): Vec2 {
    const { min, max } = this.getViewBounds(distance);
    return vec2(max.x - min.x, max.y - min.y);
  }

  public setViewOffset(offset: CameraViewOffset): this {
    this.aspect = offset.fullWidth / offset.fullHeight;
    this.view = Option.some(offset);
    return this.updateProjectionMatrix();
  }

  public clearViewOffset(): this {
    this.view = Option.none();
    return this.updateProjectionMatrix();
  }

  public updateProjectionMatrix(): this {
    const base = {
      fovDegrees: this.fov,
      aspect: this.aspect,
      near: this.near,
      far: this.far,
      zoom: this.zoom,
      depthMode: this.depthMode,
      reversedDepth: this.reversedDepth,
      filmSkew: this.filmOffset / this.getFilmWidth(),
    };
    let mat = perspectiveProjection(base);
    if (Option.isSome(this.view)) {
      mat = perspectiveProjection({ ...base, viewOffset: this.view.value });
    }
    this.writeProjection(mat);
    return this;
  }

  public override copy(source: ObjectCopySource, recursive = true): this {
    super.copy(source, recursive);
    if (source instanceof MutablePerspectiveCameraImpl) {
      this.fov = source.fov;
      this.aspect = source.aspect;
      this.focus = source.focus;
      this.filmGauge = source.filmGauge;
      this.filmOffset = source.filmOffset;
    }
    return this;
  }

  public override clone(recursive = true): MutablePerspectiveCamera {
    return new MutablePerspectiveCameraImpl().copy(this, recursive);
  }
}

export const createPerspectiveCameraHandle = (
  options: PerspectiveCameraHandleOptions = {},
): MutablePerspectiveCamera => new MutablePerspectiveCameraImpl(options);
