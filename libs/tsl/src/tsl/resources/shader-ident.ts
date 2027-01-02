import { String as EffString } from "effect";

/** @hime5 effect-three.tsl.resources.ident-valid-char */
const VALID_IDENT_CHAR_RE = /^[A-Za-z0-9_]$/u;

/** @hime5 effect-three.tsl.resources.ident-unsafe-start */
const UNSAFE_START_RE = /^[0-9_]/u;

const cleanIdentChar = (ch: string): string => {
  if (VALID_IDENT_CHAR_RE.test(ch)) {
    return ch;
  }
  return "_";
};

const mapIdentChars = (raw: string): string => {
  let out = "";
  for (const ch of raw) {
    const clean = cleanIdentChar(ch);
    if (clean === "_" && EffString.endsWith("_")(out)) {
      out += "u";
    }
    out += clean;
  }
  return out;
};

export const sanitizeShaderIdent = (raw: string): string => {
  if (EffString.isEmpty(raw)) {
    return "";
  }
  const cleaned = mapIdentChars(raw);
  if (UNSAFE_START_RE.test(cleaned)) {
    return `n${cleaned}`;
  }
  return cleaned;
};
