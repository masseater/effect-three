import { NOTHING } from "@effect-three/numbers";
import { Option, Predicate } from "effect";

import type {
  BufferGeometryInput,
  CameraMatrixSource,
  FrustumTest,
  MutableBufferGeometry,
  MutableObject3D,
  ObjectCopySource,
  SceneNodeBaseOptions,
  Sphere,
} from "#/types.ts";

import { cullingFrustum } from "./frustum-array.ts";
import { copyMaterialSlot, resolveSceneGeometry } from "./mutable-mesh.ts";
import { MutableObject3DBase } from "./mutable-object.ts";

/** @hime5 effect-three.types.multi-draw-range */
interface MultiDrawRange {
  readonly start: number;
  readonly count: number;
  readonly instanceCount?: number;
  readonly boundingSphere?: Sphere;
  readonly visible?: boolean;
}

/** @hime5 effect-three.scene.mutable-multi-draw.selector */
export type MultiDrawRangeSelector = (camera: CameraMatrixSource) => readonly MultiDrawRange[];

/** @hime5 effect-three.scene.mutable-multi-draw.options */
export interface MultiDrawMeshOptions extends SceneNodeBaseOptions {
  readonly maxDraws: number;
  readonly ranges?: readonly MultiDrawRange[];
  readonly selectRanges?: MultiDrawRangeSelector;
}

/** @hime5 effect-three.scene.mutable-multi-draw.handle */
export interface MutableMultiDrawMesh extends MutableObject3D {
  geometry: MutableBufferGeometry;
  material: unknown;
  readonly maxDraws: number;
  ranges: readonly MultiDrawRange[];
  readonly activeRanges: readonly MultiDrawRange[];
  selectRanges: Option.Option<MultiDrawRangeSelector>;
  readonly setRanges: (ranges: readonly MultiDrawRange[]) => MutableMultiDrawMesh;
  readonly setSelectRanges: (
    selector: Option.Option<MultiDrawRangeSelector>,
  ) => MutableMultiDrawMesh;
  readonly resolveRanges: (camera: CameraMatrixSource) => readonly MultiDrawRange[];
  readonly clone: (recursive?: boolean) => MutableMultiDrawMesh;
}

const isRangeVisibleInFrustum = (range: MultiDrawRange, frustum: FrustumTest): boolean => {
  if (range.visible === false) {
    return false;
  }
  if (Predicate.isUndefined(range.boundingSphere)) {
    return true;
  }
  return frustum.intersectsSphere(range.boundingSphere);
};

class MutableMultiDrawMeshImpl extends MutableObject3DBase implements MutableMultiDrawMesh {
  public geometry: MutableBufferGeometry;
  public material: unknown;
  public readonly maxDraws: number;
  public ranges: readonly MultiDrawRange[];
  public selectRanges: Option.Option<MultiDrawRangeSelector>;
  #activeRanges: readonly MultiDrawRange[] = [];

  public constructor(
    geometry: BufferGeometryInput,
    material: unknown,
    options: MultiDrawMeshOptions,
  ) {
    super("batched-mesh", options);
    this.geometry = resolveSceneGeometry(geometry);
    this.material = material;
    this.maxDraws = Math.max(NOTHING, Math.floor(options.maxDraws));
    this.ranges = options.ranges ?? [];
    this.selectRanges = Option.fromUndefinedOr(options.selectRanges);
  }

  public get activeRanges(): readonly MultiDrawRange[] {
    return this.#activeRanges;
  }

  public setRanges(ranges: readonly MultiDrawRange[]): MutableMultiDrawMesh {
    this.ranges = ranges;
    return this;
  }

  public setSelectRanges(selector: Option.Option<MultiDrawRangeSelector>): MutableMultiDrawMesh {
    this.selectRanges = selector;
    return this;
  }

  #cullRangesByCamera(camera: CameraMatrixSource): readonly MultiDrawRange[] {
    const frustum = cullingFrustum(camera);
    const visible: MultiDrawRange[] = [];
    for (const range of this.ranges) {
      if (visible.length >= this.maxDraws) {
        break;
      }
      if (isRangeVisibleInFrustum(range, frustum)) {
        visible.push(range);
      }
    }
    return visible;
  }

  #pickRanges(camera: CameraMatrixSource): readonly MultiDrawRange[] {
    if (Option.isSome(this.selectRanges)) {
      return this.selectRanges.value(camera).slice(NOTHING, this.maxDraws);
    }
    return this.#cullRangesByCamera(camera);
  }

  public resolveRanges(camera: CameraMatrixSource): readonly MultiDrawRange[] {
    const resolved = this.#pickRanges(camera);
    this.#activeRanges = resolved;
    return resolved;
  }

  public override copy(source: ObjectCopySource, recursive = true): this {
    super.copy(source, recursive);
    if (source instanceof MutableMultiDrawMeshImpl) {
      this.geometry = source.geometry;
      this.material = copyMaterialSlot(source.material);
      this.ranges = source.ranges;
      this.selectRanges = source.selectRanges;
    }
    return this;
  }

  public override clone(recursive = true): MutableMultiDrawMesh {
    return new MutableMultiDrawMeshImpl(this.geometry, this.material, {
      maxDraws: this.maxDraws,
    }).copy(this, recursive);
  }
}

export const createMultiDrawMesh = (
  geometry: BufferGeometryInput,
  material: unknown,
  options: MultiDrawMeshOptions,
): MutableMultiDrawMesh => new MutableMultiDrawMeshImpl(geometry, material, options);
