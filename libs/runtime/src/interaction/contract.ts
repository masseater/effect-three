import type { box3Empty, mat4Identity, plane, sphere } from "@effect-three/math/math";
import type { boxGeometry } from "@effect-three/spatial/geometry";

export type Mat4 = ReturnType<typeof mat4Identity>;

export type Box3 = ReturnType<typeof box3Empty>;

export type Sphere = ReturnType<typeof sphere>;

export type Plane = ReturnType<typeof plane>;

export type BufferGeometry = ReturnType<typeof boxGeometry>;
