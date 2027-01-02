import { NOTHING, STEP, WHOLE } from "@effect-three/numbers";
import { storedTexels, texelFormat } from "@effect-three/shading/textures";
import { Option, Predicate } from "effect";

import type { TextureDataArray, TextureFormat, TextureInput } from "#/types.ts";

import { isTextureHandle, normalizeTextureInput } from "./targets.ts";

/** @hime5 effect-three.renderer.targets.headless-stored-tex */
export interface HeadlessStoredTex {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly format: TextureFormat;
  readonly bpp: number;
  readonly getMip: (mip: number) => Uint8Array | undefined;
  readonly ensureMip: (mip: number, byteLen: number) => Uint8Array;
  readonly getCubeFaces: () => readonly (TextureDataArray | undefined)[];
  readonly setCubeFace: (faceIdx: number, data: TextureDataArray) => void;
}

/** @hime5 effect-three.renderer.targets.cube-face-count */
const CUBE_FACE_COUNT = 6;

const initMip0Bytes = (
  desc: ReturnType<typeof normalizeTextureInput>,
  byteLen: number,
): Uint8Array => {
  const mip0 = new Uint8Array(byteLen);
  if (Option.isSome(desc.data)) {
    const raw = storedTexels(desc.format, desc.data.value);
    const rawBytes = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
    mip0.set(rawBytes.subarray(NOTHING, Math.min(rawBytes.byteLength, mip0.byteLength)));
  }
  return mip0;
};

const initCubeFaceList = (input: TextureInput): (TextureDataArray | undefined)[] => {
  const faces: (TextureDataArray | undefined)[] = [];
  if (isTextureHandle(input) && "faces" in input) {
    for (let idx = 0; idx < CUBE_FACE_COUNT; idx += STEP) {
      const face = input.faces[idx];
      if (Predicate.isUndefined(face)) {
        faces.push(face);
      } else {
        faces.push(storedTexels(input.format, face));
      }
    }
  }
  return faces;
};

export const buildHeadlessStoredTex = (
  input: TextureInput,
  bppForFormat: (fmt: TextureFormat) => number,
): HeadlessStoredTex => {
  const desc = normalizeTextureInput(input);
  const width = Math.max(WHOLE, Math.trunc(desc.width));
  const height = Math.max(WHOLE, Math.trunc(desc.height));
  const depth = Math.max(WHOLE, Math.trunc(desc.depth));
  const bpp = bppForFormat(desc.format);
  const mips = new Map<number, Uint8Array>([
    [NOTHING, initMip0Bytes(desc, width * height * depth * bpp)],
  ]);
  const cubeFaces = initCubeFaceList(input);
  return {
    width,
    height,
    depth,
    format: texelFormat(desc.format).stored,
    bpp,
    getMip: (mip: number): Uint8Array | undefined => mips.get(mip),
    ensureMip: (mip: number, byteLen: number): Uint8Array =>
      mips.getOrInsertComputed(mip, () => new Uint8Array(byteLen)),
    getCubeFaces: (): readonly (TextureDataArray | undefined)[] => cubeFaces,
    setCubeFace: (faceIdx: number, data: TextureDataArray): void => {
      cubeFaces[faceIdx] = storedTexels(desc.format, data);
    },
  };
};

const isRawTexInputObj = Predicate.compose(
  Predicate.isObjectKeyword,
  (raw): raw is TextureInput =>
    "toDescriptor" in raw || ("id" in raw && "kind" in raw && "format" in raw),
);

export const extractSampleableFromRawTex = (
  raw: unknown,
): Option.Option<
  Readonly<{
    width: number;
    height: number;
    depth: number;
    format: TextureFormat;
    rawData?: TextureDataArray;
    cubeFaces?: readonly (TextureDataArray | undefined)[];
  }>
> => {
  if (!isRawTexInputObj(raw) || !isTextureHandle(raw)) {
    return Option.none();
  }
  const desc = raw.toDescriptor();
  if ("faces" in raw) {
    return Option.some({
      width: desc.width,
      height: desc.height,
      depth: CUBE_FACE_COUNT,
      format: desc.format,
      cubeFaces: raw.faces,
    });
  }
  if (Option.isSome(desc.data)) {
    return Option.some({
      width: desc.width,
      height: desc.height,
      depth: desc.depth,
      format: desc.format,
      rawData: desc.data.value,
    });
  }
  return Option.some({
    width: desc.width,
    height: desc.height,
    depth: desc.depth,
    format: desc.format,
  });
};
