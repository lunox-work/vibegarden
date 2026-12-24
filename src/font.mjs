// Overpass, the garden's one typeface: a sign-painter's sans, chosen so the
// tree's page names read like the stops on a metro map. Its Latin subset,
// upright and italic, each one variable file for every weight, is inlined
// as data so a saved garden reads the same offline and the browser fetches
// nothing. Characters outside the subset fall back to the system's sans.
// Copyright 2021 The Overpass Project Authors, under the SIL Open Font
// License 1.1: src/viewer/fonts/OFL.txt
import { readFileSync } from "node:fs";

export const FONT_FAMILY = "Overpass";
const FILES = { normal: "overpass-latin.woff2", italic: "overpass-latin-italic.woff2" };
// The subset the files hold (Fontsource's "latin"), without the middle dot
// (U+00B7): theirs has no width, so "Member · Signed in" lost its space
const RANGE = "U+0000-00B6,U+00B8-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD";

const urls = {};
// A data: URL for one style's file, read once
export function fontUrl(style = "normal") {
  return (urls[style] ??= `data:font/woff2;base64,${readFileSync(new URL(`./viewer/fonts/${FILES[style]}`, import.meta.url)).toString("base64")}`);
}

let css = null;
// The @font-face rules the viewer's stylesheet starts with
export function fontCss() {
  return (css ??= "/* Overpass: Copyright 2021 The Overpass Project Authors, SIL Open Font License 1.1 */\n" +
    Object.keys(FILES).map((style) => `@font-face{font-family:"${FONT_FAMILY}";font-style:${style};font-weight:100 900;font-display:block;src:url(${fontUrl(style)}) format("woff2");unicode-range:${RANGE}}`).join("\n") + "\n");
}
