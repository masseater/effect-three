import { NOTHING, VEC3_SIZE, WHOLE } from "@effect-three/numbers";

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
  size: options.size ?? WHOLE,
  sizeAttenuation: options.sizeAttenuation ?? true,
  rotation: options.rotation ?? NOTHING,
  scale: options.scale ?? WHOLE,
  dashSize: options.dashSize ?? VEC3_SIZE,
  gapSize: options.gapSize ?? WHOLE,
  dashOffset: options.dashOffset ?? NOTHING,
});
