import { Array as EffArray, Order, Predicate, Record as EffRecord } from "effect";
import { LinearFilter } from "three";

/** @hime5 effect-three.pixel-match.compared-keys */
const COMPARED_KEYS = new Set(["name", "duration", "uuid", "tracks", "times", "values"]);

const isCompared = (key: string): boolean =>
  COMPARED_KEYS.has(key) || Number.isInteger(Number(key));

const leavesOf = (part: unknown): readonly string[] => {
  if (!Predicate.isObjectKeyword(part)) {
    return [String(part)];
  }
  const entries = EffRecord.toEntries({ ...part });
  return EffArray.flatMap(([key, inner]: readonly [string, unknown]) => {
    if (isCompared(key)) {
      return leavesOf(inner);
    }
    return [];
  })(entries);
};

export const inOrder = (lines: readonly string[]): readonly string[] =>
  EffArray.sortWith(lines, (line) => line, Order.String);

const sizeOf = (item: unknown): string => {
  if (Predicate.hasProperty(item, "width") && Predicate.hasProperty(item, "height")) {
    return `${String(item.width)}x${String(item.height)}`;
  }
  return "unsized";
};

const countOf = (items: unknown): string => String(EffArray.ensure(items).length);

const filterOf = (texture: object): string => {
  const isSharp =
    Predicate.hasProperty(texture, "minFilter") &&
    (texture.minFilter === "linear" || texture.minFilter === LinearFilter);
  return `sharp ${String(isSharp)}`;
};

const describeOwnFaces = (texture: Readonly<{ faceLevels: unknown }>): string => {
  const faces = EffArray.map((levels: unknown) => `${sizeOf(texture)} ${countOf(levels)}`)(
    EffArray.ensure(texture.faceLevels),
  );
  return `${filterOf(texture)} ${EffArray.join(",")(faces)}`;
};

const describeOwnTexture = (texture: Readonly<{ levels: unknown }>): string =>
  `${filterOf(texture)} ${sizeOf(texture)} ${countOf(texture.levels)}`;

const describeFace = (face: unknown): string => {
  if (Predicate.hasProperty(face, "mipmaps")) {
    return `${sizeOf(face)} ${countOf(face.mipmaps)}`;
  }
  return sizeOf(face);
};

const describeUpstreamTexture = (
  texture: Readonly<{ image: unknown; mipmaps: unknown }>,
): string => {
  if (EffArray.isArray(texture.image)) {
    const faces = EffArray.map(describeFace)(texture.image);
    return `${filterOf(texture)} ${EffArray.join(",")(faces)}`;
  }
  return `${filterOf(texture)} ${sizeOf(texture.image)} ${countOf(texture.mipmaps)}`;
};

const describeTexture = (loaded: object): string => {
  if (Predicate.hasProperty(loaded, "faceLevels")) {
    return describeOwnFaces(loaded);
  }
  if (Predicate.hasProperty(loaded, "levels")) {
    return describeOwnTexture(loaded);
  }
  if (Predicate.hasProperty(loaded, "image") && Predicate.hasProperty(loaded, "mipmaps")) {
    return describeUpstreamTexture(loaded);
  }
  return EffArray.join(",")(inOrder(leavesOf(loaded)));
};

const describeShape = (attributes: unknown): string => {
  if (!Predicate.hasProperty(attributes, "position")) {
    return "empty shape";
  }
  const { position } = attributes;
  if (!Predicate.hasProperty(position, "array")) {
    return "flat shape";
  }
  return `shape ${String(position.array)}`;
};

const describeFile = (loaded: object): string => {
  if (Predicate.hasProperty(loaded, "attributes")) {
    return describeShape(loaded.attributes);
  }
  if (loaded instanceof ArrayBuffer) {
    return `bytes ${String(new Uint8Array(loaded))}`;
  }
  if (loaded instanceof Blob) {
    return `blob ${String(loaded.size)} ${loaded.type}`;
  }
  if (loaded instanceof Document) {
    return `markup ${loaded.documentElement.outerHTML}`;
  }
  return describeTexture(loaded);
};

export const describeLoaded = (loaded: unknown): string => {
  if (!Predicate.isObjectKeyword(loaded)) {
    return String(loaded);
  }
  if (loaded instanceof AudioBuffer) {
    return `sound ${String(loaded.length)} ${String(loaded.numberOfChannels)}`;
  }
  if (loaded instanceof HTMLImageElement || loaded instanceof ImageBitmap) {
    return `picture ${sizeOf(loaded)}`;
  }
  return describeFile(loaded);
};
