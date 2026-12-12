// A dev script's own options: `--name value` and bare `--flag`. Reads the
// array it is given, so a script that shifts its verb off first sees the rest
export function options(argv) {
  const opt = (name, fallback = null) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : fallback; };
  const flag = (name) => argv.includes(name);
  return { opt, flag };
}
