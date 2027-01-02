export {
  createBufferGeometryHandle,
  createInstancedBufferGeometry,
  parseGeometryJson,
} from "#/buffer-geometry/index.ts";
export {
  createBufferAttribute,
  createFloat16BufferAttribute,
  createFloat32BufferAttribute,
  createInstancedBufferAttribute,
  createInstancedInterleavedBuffer,
  createInt16BufferAttribute,
  createInt32BufferAttribute,
  createInt8BufferAttribute,
  createInterleavedBuffer,
  createInterleavedBufferAttribute,
  createUint16BufferAttribute,
  createUint32BufferAttribute,
  createUint8BufferAttribute,
  createUint8ClampedBufferAttribute,
} from "#/buffers/index.ts";
export {
  applyMatrix4ToGeometry,
  centerGeometry,
  computeTangents,
  computeVertexNormals,
  mergeGeometries,
  toNonIndexed,
  translateGeometry,
} from "./attributes.ts";
export { edgesGeometry, wireframeGeometry } from "./edges.ts";
export { extrudeGeometry } from "./extrude.ts";
export { computeLineDistances } from "./line-distances.ts";
export {
  bufferAttribute,
  bufferGeometry,
  computeBoundingBox,
  computeBoundingSphere,
  withBounds,
} from "./mesh-helpers.ts";
export { shapeGeometry } from "./outlines.ts";
export {
  dodecahedronGeometry,
  icosahedronGeometry,
  octahedronGeometry,
  polyhedronGeometry,
  tetrahedronGeometry,
} from "./polyhedra/index.ts";
export { boxGeometry, planeGeometry, spriteGeometry } from "./primitives.ts";
export { quadGeometry } from "./quad.ts";
export { circleGeometry, ringGeometry, sphereGeometry, torusGeometry } from "./rounds.ts";
export { capsuleGeometry, coneGeometry, cylinderGeometry } from "./solids.ts";
export { latheGeometry, torusKnotGeometry, tubeGeometry } from "./sweeps.ts";

export {
  boxLineGeometry,
  convexGeometry,
  decalGeometry,
  kleinSurface,
  loftGeometry,
  mobius3dSurface,
  mobiusSurface,
  parametricGeometry,
  planeSurface,
  roundedBoxGeometry,
  teapotGeometry,
} from "./shapes/index.ts";
export {
  computeMikkTangents,
  computeMorphedAttributes,
  deepCloneAttribute,
  deinterleaveAttribute,
  deinterleaveGeometry,
  edgeSplitGeometry,
  estimateBytesUsed,
  interleaveAttributes,
  mergeAttributes,
  mergeGroups,
  mergeVertices,
  remapAttribute,
  tessellateGeometry,
  toCreasedNormals,
  triangleFanToTriangles,
  triangleStripToTriangles,
} from "./rework/index.ts";
export { lineGeometry, lineSegmentsGeometry, wireframeLineGeometry } from "./wide-lines/index.ts";
export { compressNormals, compressPositions, compressUvs } from "./packing/index.ts";
export {
  colorFromHarmonics,
  createPackedHarmonics,
  harmonicsBand,
  harmonicsFromColor,
  sigmoid,
  splatColorBytes,
  splatCovariance,
  splatGeometry,
  splatHarmonicsDegree,
} from "./splats/index.ts";
