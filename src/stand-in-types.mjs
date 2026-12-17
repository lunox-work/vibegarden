// The worker behind readOwn (src/stand-in-own.mjs): a value of the type each
// function returns, for each person. A union gives the member that is that
// person, else the first that isn't nobody; a name says what a string is.
// A function is { $vibegarden: "function" }, a date { $vibegarden: "date" }
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import ts from "typescript";
import { ownNamesIn } from "./stand-in-own.mjs";

const ID = "00000000-0000-4000-8000-000000000000", DATE = "2026-01-01T00:00:00.000Z", LATER = "2100-01-01T00:00:00.000Z", DEEP = 6;
const NOBODY = new Set(["loading", "unauthenticated", "anonymous", "idle", "error", "pending", "signed-out", "signedOut", "guest", "expired", "none"]);
const PERSONAL = /^(?:user|email|role|persona|session|status|userId|user_id|currentUser|me|profile|account)$/;
const OFF = /^(?:is)?(?:loading|pending|initiali[sz]ing|refreshing|error|fetching|suspended|disabled|deleted|banned|expired)/i, ON = /^(?:is)?(?:signedIn|loggedIn|authenticated|authed|ready|loaded|active|verified|enabled|emailVerified)|^(?:can|has|allow)/i;

export function standInTypes({ dir, files, people }) {
  const config = ["tsconfig.app.json", "tsconfig.json", "jsconfig.json"].map((f) => join(dir, f)).find(existsSync);
  const parsed = config ? ts.parseJsonConfigFileContent(ts.readConfigFile(config, ts.sys.readFile).config ?? {}, ts.sys, dir) : { options: {} };
  const program = ts.createProgram(files.map((f) => resolve(dir, f)), { ...parsed.options, noEmit: true, skipLibCheck: true, allowJs: true, types: [], composite: false, incremental: false, strict: true, jsx: ts.JsxEmit.Preserve, moduleResolution: parsed.options.moduleResolution ?? ts.ModuleResolutionKind.Bundler, module: parsed.options.module ?? ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext });
  const checker = program.getTypeChecker(), F = ts.TypeFlags, out = {};
  const literal = (t) => (t.flags & F.StringLiteral || t.flags & F.NumberLiteral ? t.value : t.flags & F.BooleanLiteral ? checker.typeToString(t) === "true" : undefined);

  function valueOf(type, name, fields, at, depth) {
    if (/^(?:error|failureReason|reason)$/i.test(name)) return null;
    if (type.isUnion()) {
      const parts = type.types.filter((t) => !(t.flags & (F.Null | F.Undefined | F.Void)));
      if (!parts.length) return null;
      if (parts.every((t) => t.flags & F.BooleanLiteral)) return boolean(name, fields);
      const literals = parts.map(literal).filter((v) => v !== undefined);
      if (literals.length === parts.length) return literals.find((v) => v === fields[name]) ?? literals.find((v) => Object.values(fields).includes(v)) ?? literals.find((v) => !NOBODY.has(v) && v !== false) ?? literals[0];
      return valueOf(parts.map((t) => [t, fits(t, fields, at)]).sort((a, b) => b[1] - a[1])[0][0], name, fields, at, depth);
    }
    const known = literal(type);
    if (known !== undefined) return known;
    if (type.flags & (F.Null | F.Undefined | F.Void | F.Never)) return null;
    if (type.flags & F.BooleanLike) return boolean(name, fields);
    if (type.flags & F.StringLike) return string(name, fields);
    if (type.flags & F.NumberLike) return /expir/i.test(name) ? 4102444800 : 0;
    if (type.flags & F.BigIntLike) return 0;
    if (type.flags & (F.Any | F.Unknown)) return fields[name] ?? (/^(?:user|currentUser|me)$/.test(name) ? { id: ID, email: "someone@example.test", name: "Someone", ...fields } : null);
    if (type.getCallSignatures().length) return { $vibegarden: "function" };
    if (type.symbol?.name === "Date") return { $vibegarden: "date" };
    if (checker.isArrayType(type) || checker.isTupleType(type)) {
      // The roles or permissions someone holds: theirs; any other list is empty
      const of = checker.getTypeArguments(type)[0], each = of?.isUnion() ? of.types.map(literal).filter((v) => v !== undefined) : [];
      return /roles?$/i.test(name) && fields.role !== undefined ? [fields.role] : /^(?:permissions|scopes|features|grants|capabilities)$/i.test(name) ? each : [];
    }
    if (depth >= DEEP) return null;
    const props = checker.getPropertiesOfType(type);
    if (props.length > 80 || ["Map", "Set", "WeakMap", "Headers", "Response", "Request", "URL"].includes(type.symbol?.name)) return null;
    return Object.fromEntries(props.filter((p) => !p.name.startsWith("__")).map((p) => [p.name, valueOf(checker.getTypeOfSymbolAtLocation(p, at), p.name, fields, at, depth + 1)]));
  }
  // How well a member of a union is this person: their own value for a
  // field, then anyone there at all
  function fits(type, fields, at) {
    if (!(type.flags & F.Object)) return -1;
    let n = 0;
    for (const p of checker.getPropertiesOfType(type)) {
      const t = checker.getTypeOfSymbolAtLocation(p, at), v = literal(t);
      if (p.name in fields) n += v === fields[p.name] ? 20 : v !== undefined ? -20 : 2;
      if (v !== undefined && NOBODY.has(v)) n -= 30;
      if (v === true && ON.test(p.name)) n += 5;
      if (v === false && ON.test(p.name)) n -= 5;
      if (/^(?:user|email|id)$/.test(p.name) && !(t.flags & (F.Null | F.Undefined))) n += 3;
    }
    return n;
  }
  const boolean = (name, fields) => {
    const is = /^is([A-Z]\w*)$/.exec(name)?.[1]?.toLowerCase();
    if (is && Object.values(fields).some((v) => String(v).toLowerCase().replace(/[_-]/g, "") === is)) return true;
    return OFF.test(name) ? false : ON.test(name);
  };
  const string = (name, fields) => {
    if (fields[name] !== undefined) return String(fields[name]);
    if (/(?:^|_)id$|Id$|^sub$/.test(name)) return ID;
    if (/e-?mail/i.test(name)) return "someone@example.test";
    if (/role/i.test(name) && fields.role) return String(fields.role);
    if (/expir/i.test(name)) return LATER;
    if (/(?:At|_at|date)$/i.test(name)) return DATE;
    if (/(?:url|image|avatar|picture|token|secret)$/i.test(name)) return "";
    return /name$/i.test(name) ? "Someone" : "";
  };

  for (const file of files) {
    const source = program.getSourceFile(resolve(dir, file));
    const module = source && checker.getSymbolAtLocation(source);
    if (!module) continue;
    const names = new Set(ownNamesIn(source.text));
    for (const symbol of checker.getExportsOfModule(module)) {
      if (!names.has(symbol.name)) continue;
      const type = checker.getTypeOfSymbolAtLocation(symbol, source), signature = type.getCallSignatures()[0];
      if (!signature) continue;
      // getUser(id) looks someone up; it doesn't say who is here
      const asked = signature.getParameters()[0], first = asked && checker.getTypeOfSymbolAtLocation(asked, source);
      if (first && first.flags & (F.StringLike | F.NumberLike)) continue;
      const returned = checker.getReturnTypeOfSignature(signature), awaited = checker.getAwaitedType(returned) ?? returned, isAsync = awaited !== returned;
      if (awaited.flags & (F.Any | F.Unknown)) continue;
      const values = {};
      for (const [who, fields] of Object.entries(people)) {
        const value = valueOf(awaited, "user", fields, source, 0);
        if (value && typeof value === "object" && Object.keys(value).some((k) => PERSONAL.test(k))) values[who] = value;
      }
      if (Object.keys(values).length) out[`${file}#${symbol.name}`] = { async: isAsync, values };
    }
  }
  return out;
}
if (parentPort && workerData?.files) parentPort.postMessage(standInTypes(workerData));
