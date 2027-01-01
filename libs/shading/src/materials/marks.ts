import { ONE, THREE, ZERO } from "@effect-three/core/numbers";

/** @hime5 effect-three.materials.marks.fields */
export interface MaterialMarks {
  readonly size: number;
  readonly sizeAttenuation: boolean;
  readonly rotation: number;
  readonly scale: number;
  readonly dashSize: number;
  readonly gapSize: number;
  readonly dashOffset: number;
}

export const markDefaults = (options: Partial<MaterialMarks>): MaterialMarks => ({
  size: options.size ?? ONE,
  sizeAttenuation: options.sizeAttenuation ?? true,
  rotation: options.rotation ?? ZERO,
  scale: options.scale ?? ONE,
  dashSize: options.dashSize ?? THREE,
  gapSize: options.gapSize ?? ONE,
  dashOffset: options.dashOffset ?? ZERO,
});
