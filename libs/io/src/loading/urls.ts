import { NOTHING, NO_ITEMS, STEP } from "@effect-three/numbers";
import { Option, String as EffString } from "effect";

/** @hime5 effect-three.io.loading.url-patterns */
const URL_PATTERN = {
  origin: /(?<origin>^https?:\/\/[^/]+).*/iu,
  complete: /^(?:https?:)?\/\/|^data:.*,.*$|^blob:.*$/iu,
} as const;

export const extractUrlBase = (url: string): string =>
  EffString.lastIndexOf("/")(url).pipe(
    Option.map((slash) => EffString.slice(NOTHING, slash + STEP)(url)),
    Option.getOrElse(() => "./"),
  );

const baseFor = (url: string, path: string): string => {
  if (EffString.startsWith("/")(url)) {
    return EffString.replace(URL_PATTERN.origin, "$<origin>")(path);
  }
  return path;
};

export const resolveLoadUrl = (url: string, path: string): string => {
  if (url.length === NO_ITEMS || URL_PATTERN.complete.test(url)) {
    return url;
  }
  return `${baseFor(url, path)}${url}`;
};
