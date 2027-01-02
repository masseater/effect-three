import { NOTHING, WORD_BYTES } from "@effect-three/numbers";
import { Array as EffArray, Number as EffNumber, Predicate } from "effect";

import type { BufferAttribute } from "#/renderer/contract.ts";
import type {
  AttrUpdateRange,
  WebGpuBufferLike,
  WebGpuDeviceLike,
} from "#/renderer/scene-input/index.ts";

import { alignBufferSize } from "./webgpu-pack.ts";

const writeAlignedByteSpan = (
  device: WebGpuDeviceLike,
  buffer: WebGpuBufferLike,
  spec: Readonly<{
    view: ArrayBufferView;
    alignedOff: number;
    copyLen: number;
    alignedLen: number;
  }>,
): void => {
  if (spec.alignedOff + spec.alignedLen <= spec.view.byteLength) {
    device.queue.writeBuffer(
      buffer,
      spec.alignedOff,
      spec.view.buffer,
      spec.view.byteOffset + spec.alignedOff,
      spec.alignedLen,
    );
    return;
  }
  const staging = new Uint8Array(spec.alignedLen);
  staging.set(
    new Uint8Array(spec.view.buffer, spec.view.byteOffset + spec.alignedOff, spec.copyLen),
  );
  device.queue.writeBuffer(buffer, spec.alignedOff, staging.buffer, NOTHING, spec.alignedLen);
};

export const uploadSingleGpuRange = (
  device: WebGpuDeviceLike,
  buffer: WebGpuBufferLike,
  spec: Readonly<{ view: ArrayBufferView; elemBytes: number; range: AttrUpdateRange }>,
): void => {
  const rawOff = Math.max(NOTHING, Math.trunc(spec.range.start) * spec.elemBytes);
  const avail = Math.max(NOTHING, spec.view.byteLength - rawOff);
  const rawLen = EffNumber.clamp(Math.trunc(spec.range.count) * spec.elemBytes, {
    minimum: 0,
    maximum: avail,
  });
  if (rawLen <= NOTHING) {
    return;
  }
  const alignedOff = Math.floor(rawOff / WORD_BYTES) * WORD_BYTES;
  const copyLen = Math.min(spec.view.byteLength, rawOff + rawLen) - alignedOff;
  writeAlignedByteSpan(device, buffer, {
    view: spec.view,
    alignedOff,
    copyLen,
    alignedLen: alignBufferSize(copyLen),
  });
};

export const readOptionalAttrVersion = (attr?: BufferAttribute): number => {
  if (Predicate.isNotUndefined(attr) && "version" in attr && Predicate.isNumber(attr.version)) {
    return attr.version;
  }
  return NOTHING;
};

const isRangeObj = Predicate.compose(
  Predicate.isObject,
  (item): item is AttrUpdateRange & typeof item =>
    Predicate.isNumber(item["start"]) && Predicate.isNumber(item["count"]),
);

export const readOptionalUpdateRanges = (attr?: BufferAttribute): readonly AttrUpdateRange[] => {
  if (
    Predicate.isUndefined(attr) ||
    !("updateRanges" in attr) ||
    !EffArray.isArray(attr.updateRanges)
  ) {
    return [];
  }
  const out: AttrUpdateRange[] = [];
  for (const item of attr.updateRanges) {
    if (isRangeObj(item)) {
      out.push({ start: item.start, count: item.count });
    }
  }
  return out;
};
