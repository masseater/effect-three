import { MutableLineImpl } from "./mutable-drawables.ts";
import { MutableMeshImpl } from "./mutable-mesh.ts";
import { MutableObject3DBase } from "./mutable-object.ts";

export const objectClass = (): typeof MutableObject3DBase => MutableObject3DBase;

export const meshClass = (): typeof MutableMeshImpl => MutableMeshImpl;

export const lineClass = (): typeof MutableLineImpl => MutableLineImpl;
