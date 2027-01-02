import { Array as EffArray, Record as EffRecord } from "effect";

import { PICTURES } from "#/loaded/index.ts";

import { SOUND_FILE } from "./sound-file.ts";

/** @hime5 effect-three.pixel-match.load-sources */
export const SOURCES = {
  picture: PICTURES.solid,
  brokenPicture: "data:image/png;base64,AAAA",
  sound: SOUND_FILE,
  note: "data:text/plain;charset=utf-8,caf%C3%A9",
  emptyList: "data:application/json,[]",
  brokenList: "data:application/json,{",
  clips: `data:application/json,[{"name":"walk","duration":1,"blendMode":2500,"uuid":"clip","tracks":[{"name":"foot.position","type":"vector","times":[0,1],"values":[0,0,0,1,2,3]}]}]`,
  shape: `data:application/json,{"data":{"attributes":{"position":{"itemSize":3,"type":"Float32Array","array":[0,0,0,1,0,0,0,1,0],"normalized":false}},"index":{"type":"Uint16Array","array":[0,1,2]}}}`,
  missing: "/no-such-directory/no-such-file.bin",
} as const;

/** @hime5 effect-three.pixel-match.load-plan */
const PLAN = {
  image: ["picture", "brokenPicture"],
  bitmap: ["picture", "brokenPicture"],
  texture: ["picture", "brokenPicture"],
  sound: ["sound", "brokenPicture"],
  text: ["note", "emptyList", "missing"],
  latinText: ["note"],
  json: ["clips", "brokenList"],
  bytes: ["note", "missing"],
  blob: ["note"],
  markup: ["note"],
  clips: ["clips", "emptyList", "note", "brokenList"],
  geometry: ["shape", "emptyList", "brokenList"],
  texels: ["note"],
  flatBlocks: ["note"],
  sharpBlocks: ["note"],
  cubeBlocks: ["note"],
  faceBlocks: ["note"],
} as const satisfies Readonly<Record<string, readonly (keyof typeof SOURCES)[]>>;

export type LoadKind = keyof typeof PLAN;

/** @hime5 effect-three.pixel-match.load-script */
export interface LoadScript {
  readonly name: string;
  readonly kind: LoadKind;
  readonly source: keyof typeof SOURCES;
  readonly isCached: boolean;
}

/** @hime5 effect-three.pixel-match.cache-choices */
const CACHE_CHOICES = [false, true] as const;

const scriptsFor = (
  kind: LoadKind,
  sources: readonly LoadScript["source"][],
): readonly LoadScript[] =>
  EffArray.flatMap((source: LoadScript["source"]) =>
    EffArray.map((isCached: boolean) => ({
      name: `${kind} from ${source}, cached ${String(isCached)}`,
      kind,
      source,
      isCached,
    }))(CACHE_CHOICES),
  )(sources);

export const loadScripts = (): readonly LoadScript[] =>
  EffArray.flatMap((kind: LoadKind) => scriptsFor(kind, PLAN[kind]))(EffRecord.keys(PLAN));
