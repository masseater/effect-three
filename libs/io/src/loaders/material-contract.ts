/** @hime5 effect-three.io.types.mtl-material */
export interface MtlMaterialDescriptor {
  readonly name: string;
  readonly diffuse: readonly [number, number, number];
  readonly specular: readonly [number, number, number];
  readonly ambient: readonly [number, number, number];
  readonly shininess: number;
  readonly opacity: number;
}
