import { ONE, ZERO } from "@effect-three/core/numbers";
import { Number as EffNumber } from "effect";

import {
  vec3,
  vec3Add,
  vec3Cross,
  vec3Length,
  vec3Normalize,
  vec3Scale,
  vec3Sub,
} from "#/math/index.ts";
import type { Vec3 } from "#/types.ts";

/** @hime5 effect-three.curves.frenet.tangent-delta */
const TANGENT_DELTA = 1e-4;

/** @hime5 effect-three.curves.frenet.frames */
interface FrenetFrames {
  readonly tangents: readonly Vec3[];
  readonly normals: readonly Vec3[];
  readonly binormals: readonly Vec3[];
}

const initialFrenetNormal = (tangent: Vec3): Vec3 => {
  const tx = Math.abs(tangent.x);
  const ty = Math.abs(tangent.y);
  const tz = Math.abs(tangent.zz);
  let axis = vec3(ZERO, ZERO, ONE);
  if (tx <= ty && tx <= tz) {
    axis = vec3(ONE, ZERO, ZERO);
  } else if (ty <= tz) {
    axis = vec3(ZERO, ONE, ZERO);
  }
  return vec3Normalize(vec3Cross(tangent, axis));
};

const rodriguesStep = (prevN: Vec3, unitAxis: Vec3, cosA: number): Vec3 => {
  const sinA = Math.sqrt(ONE - cosA * cosA);
  const align =
    (unitAxis.x * prevN.x + unitAxis.y * prevN.y + unitAxis.zz * prevN.zz) * (ONE - cosA);
  const blended = vec3Add(vec3Scale(prevN, cosA), vec3Scale(vec3Cross(unitAxis, prevN), sinA));
  return vec3Normalize(vec3Add(blended, vec3Scale(unitAxis, align)));
};

const transportNormal = (prevN: Vec3, prevT: Vec3, curT: Vec3): Vec3 => {
  const axis = vec3Cross(prevT, curT);
  const axisLen = vec3Length(axis);
  if (axisLen <= Number.EPSILON) {
    return prevN;
  }
  const rawDot = prevT.x * curT.x + prevT.y * curT.y + prevT.zz * curT.zz;
  const cosA = EffNumber.clamp(rawDot, { minimum: -ONE, maximum: ONE });
  return rodriguesStep(prevN, vec3Scale(axis, ONE / axisLen), cosA);
};

const tangentWindow = (param: number, closed: boolean): readonly [number, number] => {
  if (closed) {
    return [(param - TANGENT_DELTA + ONE) % ONE, (param + TANGENT_DELTA) % ONE];
  }
  return [Math.max(ZERO, param - TANGENT_DELTA), Math.min(ONE, param + TANGENT_DELTA)];
};

const sampleTangents = (
  sample: (param: number) => Vec3,
  segments: number,
  closed: boolean,
): readonly Vec3[] => {
  const tangents: Vec3[] = [];
  for (let step = ZERO; step <= segments; step += ONE) {
    const [tLow, tHigh] = tangentWindow(step / segments, closed);
    const diff = vec3Sub(sample(tHigh), sample(tLow));
    tangents.push(vec3Normalize(diff));
  }
  return tangents;
};

const rotateAroundTangent = (normal: Vec3, tangent: Vec3, angle: number): Vec3 => {
  const partA = vec3Scale(normal, Math.cos(angle));
  const crossed = vec3Cross(tangent, normal);
  const partB = vec3Scale(crossed, Math.sin(angle));
  return vec3Normalize(vec3Add(partA, partB));
};

const dotVec3 = (first: Vec3, second: Vec3): number =>
  first.x * second.x + first.y * second.y + first.zz * second.zz;

const twistAngle = (frames: FrenetFrames, segments: number): number => {
  const firstTan = frames.tangents[ZERO] ?? vec3(ZERO, ZERO, ONE);
  const firstN = frames.normals[ZERO] ?? vec3(ONE, ZERO, ZERO);
  const lastN = frames.normals[segments] ?? firstN;
  const theta =
    Math.acos(EffNumber.clamp(dotVec3(firstN, lastN), { minimum: -ONE, maximum: ONE })) / segments;
  if (theta <= Number.EPSILON) {
    return ZERO;
  }
  if (dotVec3(firstTan, vec3Cross(firstN, lastN)) > ZERO) {
    return -theta;
  }
  return theta;
};

const applyTwist = (frames: FrenetFrames, segments: number, stepAngle: number): FrenetFrames => {
  const firstTan = frames.tangents[ZERO] ?? vec3(ZERO, ZERO, ONE);
  const firstN = frames.normals[ZERO] ?? vec3(ONE, ZERO, ZERO);
  const nextNormals: Vec3[] = [firstN];
  const nextBinormals: Vec3[] = [
    frames.binormals[ZERO] ?? vec3Normalize(vec3Cross(firstTan, firstN)),
  ];
  for (let step = ONE; step <= segments; step += ONE) {
    const curT = frames.tangents[step] ?? firstTan;
    const rotN = rotateAroundTangent(frames.normals[step] ?? firstN, curT, stepAngle * step);
    nextNormals.push(rotN);
    nextBinormals.push(vec3Normalize(vec3Cross(curT, rotN)));
  }
  return { tangents: frames.tangents, normals: nextNormals, binormals: nextBinormals };
};

const twistClosedFrames = (frames: FrenetFrames, segments: number): FrenetFrames => {
  if (segments <= ZERO) {
    return frames;
  }
  const stepAngle = twistAngle(frames, segments);
  if (stepAngle === ZERO) {
    return frames;
  }
  return applyTwist(frames, segments, stepAngle);
};

const nextFrenetStep = (
  tangents: readonly Vec3[],
  normals: readonly Vec3[],
  step: number,
): Readonly<{ normal: Vec3; binormal: Vec3 }> => {
  const firstTan = tangents[ZERO] ?? vec3(ZERO, ZERO, ONE);
  const prevT = tangents[step - ONE] ?? firstTan;
  const curT = tangents[step] ?? prevT;
  const nextN = transportNormal(normals[step - ONE] ?? initialFrenetNormal(firstTan), prevT, curT);
  return { normal: nextN, binormal: vec3Normalize(vec3Cross(curT, nextN)) };
};

const propagateFrames = (tangents: readonly Vec3[], segments: number): FrenetFrames => {
  const firstTan = tangents[ZERO] ?? vec3(ZERO, ZERO, ONE);
  const firstNorm = initialFrenetNormal(firstTan);
  const normals: Vec3[] = [firstNorm];
  const binormals: Vec3[] = [vec3Normalize(vec3Cross(firstTan, firstNorm))];
  for (let step = ONE; step <= segments; step += ONE) {
    const next = nextFrenetStep(tangents, normals, step);
    normals.push(next.normal);
    binormals.push(next.binormal);
  }
  return { tangents, normals, binormals };
};

export const curveFrenetFrames = (
  sample: (param: number) => Vec3,
  segments: number,
  closed = false,
): FrenetFrames => {
  const frames = propagateFrames(sampleTangents(sample, segments, closed), segments);
  if (closed) {
    return twistClosedFrames(frames, segments);
  }
  return frames;
};
