// The line that lets the garden answer for a sign-in library, added to the
// app's own files as its dev server compiles them, never to the files:
//
//   import NextAuth from "next-auth";
//   → import __vg0 from "next-auth"; const NextAuth = <the garden's, or __vg0>;
//
// In a server without the garden, or a browser that isn't the garden's, each
// name is the library's own. An app with a sign-in of its own has the
// functions that say who is here answered the same way (own: names by
// file). Lines stay where they were. Used by the Vite plugin and, through
// src/host/stand-in-loader.cjs, by Next
import { STAND_IN_LIBS } from "./stand-in-wrap.mjs";
import { DATABASE_LIBS } from "./stand-in-db.mjs";
import { OWN_EXPORT, ownNamesIn } from "./stand-in-own.mjs";

const LIBS = { ...STAND_IN_LIBS, ...DATABASE_LIBS };
const names = Object.keys(LIBS).map((n) => n.replace(/[/-]/g, "\\$&")).join("|");
// Cheap enough to ask of every file: one that may have something to answer
export const MENTIONS = new RegExp(`["'](?:${names})["']|\\bPrismaClient\\b|${OWN_EXPORT.source}`);
// An import at the start of a line, or after another on the same line
// Prisma's client where the app generates it into a folder of its own
const PRISMA = /(?<=^|;)([ \t]*)import\s+\{([^}]*\bPrismaClient\b[^}]*)\}\s*from\s*(["'])([.@~#][^"']*)\3[ \t]*;?/gm;
const IMPORT = new RegExp(`(?<=^|;)([ \\t]*)import\\s+(?!type\\b)(?:([\\w$]+)\\s*,?\\s*)?(?:\\{([^}]*)\\}\\s*)?from\\s*(["'])(${names})\\4[ \\t]*;?`, "gm");
const through = (lib, name, real) => `(globalThis[Symbol.for("vibegarden.stand-in")]?.wrap(${JSON.stringify(lib)}, ${JSON.stringify(name)}, ${real}) ?? ${real})`;

export function withStandIn(text, { key = null } = {}) {
  // Asked twice of one file, where two of a bundler's rules match it
  if (text.includes(`Symbol.for("vibegarden.stand-in")`)) return null;
  if (!MENTIONS.test(text)) return null;
  let n = 0, changed = false;
  const own = key ? ownNamesIn(text) : [];
  let out = text.replace(PRISMA, (all, indent, named, quote, from) => {
    if (/@prisma\/client$/.test(from) || /\btype\s+PrismaClient\b/.test(named)) return all;
    const local = /\bPrismaClient\s+as\s+([\w$]+)/.exec(named)?.[1] ?? "PrismaClient", real = `__vg${n++}`;
    changed = true;
    return `${indent}import {${named.replace(/\bPrismaClient(?:\s+as\s+[\w$]+)?/, `PrismaClient as ${real}`)}} from ${quote}${from}${quote}; const ${local} = ${through("@prisma/client", "PrismaClient", real)};`;
  }).replace(IMPORT, (all, indent, main, named, quote, lib) => {
    const answered = LIBS[lib], lines = [];
    const take = (name, local) => { const real = `__vg${n++}`; lines.push(`${local} = ${through(lib, name, real)}`); return real; };
    const first = main && answered.includes("default") ? take("default", main) : main;
    const rest = named?.replace(/([\w$]+)(?:\s+as\s+([\w$]+))?/g, (said, name, local, at, whole) => {
      if (/\btype\s+$/.test(whole.slice(0, at)) || name === "type" || !answered.includes(name)) return said;
      return `${name} as ${take(name, local ?? name)}`;
    });
    if (!lines.length) return all;
    changed = true;
    return `${indent}import ${[first, rest === undefined ? null : `{${rest}}`].filter(Boolean).join(", ")} from ${quote}${lib}${quote}; const ${lines.join(", ")};`;
  });
  for (const name of own) {
    const declared = new RegExp(`\\bexport\\s+(?:async\\s+)?function\\s+${name}\\b`), held = new RegExp(`\\bexport\\s+const\\s+(${name}\\b)`);
    if (held.test(out)) out = out.replace(held, "export let $1");
    else if (!declared.test(out)) continue;
    changed = true;
    out += `\n;${name} = ${through(`own:${key}#${name}`, name, name)};`;
  }
  return changed ? out : null;
}
