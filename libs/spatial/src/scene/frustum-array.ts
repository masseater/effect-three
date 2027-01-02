import { createFrustum, createMat4 } from "@effect-three/math/math";
import { NO_ITEMS } from "@effect-three/numbers";
import { Array as EffArray, pipe } from "effect";
import type { Option } from "effect";

import type { CameraMatrixSource, FrustumTest, MutableFrustum, Object3DChildRef } from "#/types.ts";

type Side = Pick<MutableFrustum, "containsPoint" | "intersectsBox" | "intersectsSphere">;

/** @hime5 effect-three.scene.frustum-array.views */
interface CameraViews {
  readonly cameras: readonly CameraMatrixSource[];
}

/** @hime5 effect-three.scene.frustum-array.handle */
interface FrustumArray extends Side {
  readonly setFromArrayCamera: (views: CameraViews) => FrustumArray;
  readonly getFrustum: (index: number) => Option.Option<MutableFrustum>;
  readonly intersectsObject: (object: Pick<Object3DChildRef, "intersectsFrustum">) => boolean;
  readonly copy: (source: Readonly<{ frustums: readonly MutableFrustum[] }>) => FrustumArray;
  readonly clone: () => FrustumArray;
  readonly frustums: readonly MutableFrustum[];
}

export const viewFrustum = (camera: CameraMatrixSource): MutableFrustum =>
  createFrustum().setFromProjectionMatrix(
    createMat4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    camera.depthMode ?? "webgpu-zero-to-one",
    camera.reversedDepth ?? false,
  );

class FrustumArrayImpl implements FrustumArray {
  #frustums: readonly MutableFrustum[] = [];

  public get frustums(): readonly MutableFrustum[] {
    return this.#frustums;
  }

  public setFromArrayCamera({ cameras }: CameraViews): this {
    this.#frustums = EffArray.map(viewFrustum)(cameras);
    return this;
  }

  public getFrustum(index: number): Option.Option<MutableFrustum> {
    return EffArray.get(this.#frustums, index);
  }

  #some(test: (frustum: MutableFrustum) => boolean): boolean {
    return pipe(this.#frustums, EffArray.some(test));
  }

  public intersectsObject(object: Pick<Object3DChildRef, "intersectsFrustum">): boolean {
    return object.intersectsFrustum(this);
  }

  public intersectsSphere(target: Parameters<Side["intersectsSphere"]>[0]): boolean {
    return this.#some((frustum) => frustum.intersectsSphere(target));
  }

  public intersectsBox(target: Parameters<Side["intersectsBox"]>[0]): boolean {
    return this.#some((frustum) => frustum.intersectsBox(target));
  }

  public containsPoint(point: Parameters<Side["containsPoint"]>[0]): boolean {
    return this.#some((frustum) => frustum.containsPoint(point));
  }

  public copy({ frustums }: Readonly<{ frustums: readonly MutableFrustum[] }>): this {
    this.#frustums = EffArray.map((frustum: MutableFrustum) => frustum.clone())(frustums);
    return this;
  }

  public clone(): FrustumArray {
    return new FrustumArrayImpl().copy(this);
  }
}

/** @hime5 effect-three.scene.frustum-array.no-views */
const NO_VIEWS: CameraViews = { cameras: [] };

export const createFrustumArray = (views = NO_VIEWS): FrustumArray =>
  new FrustumArrayImpl().setFromArrayCamera(views);

const hasViews = (camera: CameraMatrixSource): camera is CameraMatrixSource & CameraViews =>
  "cameras" in camera && EffArray.isArray(camera.cameras) && camera.cameras.length > NO_ITEMS;

export const cullingFrustum = (camera: CameraMatrixSource): FrustumTest => {
  if (hasViews(camera)) {
    return createFrustumArray(camera);
  }
  return viewFrustum(camera);
};
