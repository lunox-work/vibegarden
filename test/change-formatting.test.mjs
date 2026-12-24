// Whether a commit only reformats code (src/change-formatting.mjs)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { drawnBy, formattingOnly, MOST_FILES, sameShape } from "../src/change-formatting.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

test("what a formatter changes reads the same: spaces, comments, semicolons, trailing commas, quotes, brackets and the order of classes", () => {
  const same = (a, b, path = "src/a.tsx") => assert.equal(sameShape(a, b, path), true, `${a} | ${b}`);
  same("const a = 1;\nexport default a;", "const a = 1\n\nexport default a");
  same(`import { a, b } from "./x";`, `import {\n  a,\n  b,\n} from './x'`);
  same("<div className='p-4 flex h-16'>Hi</div>", '<div className="flex h-16 p-4">Hi</div>');
  same("// note\nconst a = 1 /* why */", "const a = 1");
  same("<p>{/* unused */}Hi</p>", "<p>Hi</p>");
  same("const f = (x) => x", "const f = x => x");
  same("return (\n  <div>Hi</div>\n)", "return <div>Hi</div>");
  same("cn('text-sm font-bold', a && 'mt-1 sr-only')", "cn('font-bold text-sm', a && 'sr-only mt-1')");
  same("main { @apply text-sm p-4 w-full }", "main {\n  @apply w-full p-4 text-sm;\n}", "src/index.css");
});

test("anything a page can show is a change: words, a class a formatter broke, the order of words or imports, a space JSX keeps", () => {
  const differs = (a, b, path = "src/a.tsx") => assert.equal(sameShape(a, b, path), false, `${a} | ${b}`);
  differs("<p>Sign in</p>", "<p>Log in</p>");
  differs("<div className='text-sm flex p-4'>", "<div className='text-smp-4 flex'>");
  differs("title='Sign in now'", "title='now Sign in'");
  differs("import './a.css'\nimport './b.css'", "import './b.css'\nimport './a.css'");
  differs("<p>Hello<b>x</b></p>", '<p>Hello{" "}<b>x</b></p>');
  differs("const a = 1", "const a = 2");
  // Not code or style: compared
  differs('{"a": 1}', '{ "a": 1 }', "package.json");
  differs("# Hi", "# Hi\n", "src/page.md");
});

test("what shows only once somebody touches the page is set aside where that is asked for, and nothing else is", () => {
  const rest = (a, b) => sameShape(a, b, "src/a.tsx", { rest: true });
  for (const [a, b] of [
    ["<a rel='noopener noreferrer'>x</a>", "<a rel='noopener'>x</a>"], ["<tr className='border-b transition-colors'>", "<tr className='border-b'>"],
    ["cn('bg-muted group-hover/row:bg-red', a)", "cn('bg-muted duration-200 hover:bg-blue', a)"], ["<tr key={1}>", "<tr key={1} className='group/row'>"],
    ["<button aria-label='Open'>", "<button>"],
  ]) { assert.equal(rest(a, b), true, `${a} | ${b}`); assert.equal(sameShape(a, b, "src/a.tsx"), false, "a change all the same"); }
  for (const [a, b] of [
    ["<p className='p-4 flex'>", "<p className='p-2 flex'>"], ["<p className='flex data-[state=open]:mt-1'>", "<p className='flex'>"], ["<p className='flex sm:mt-1'>", "<p className='flex'>"],
    ["<p>hover over it</p>", "<p>over it</p>"], ["say('active - now')", "say('now')"], ["<a href='/a'>", "<a href='/b'>"],
  ]) assert.equal(rest(a, b), false, `${a} | ${b}`);
});

test("a commit is formatting only where every file it changed reads the same at both commits, and none was added or removed", async (t) => {
  const repo = await tempFolder(t, "formatting", {});
  const git = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
  git("init", "-q");
  const commit = async (files) => {
    for (const [path, text] of Object.entries(files)) await writeFile(join(repo, path), text);
    git("add", ".");
    git("commit", "-qm", "step");
    return git("rev-parse", "HEAD");
  };
  const a = await commit({ "a.tsx": "<div className='p-4 flex'>Hi</div>;\n" });
  const b = await commit({ "a.tsx": '<div className="flex p-4">Hi</div>\n' });
  const c = await commit({ "a.tsx": '<div className="flex p-4">Hello</div>\n' });
  const d = await commit({ "b.tsx": "export {}\n" });
  assert.equal(await formattingOnly(repo, { before: { rev: a }, after: { rev: b } }, ["a.tsx"]), true);
  assert.equal(await formattingOnly(repo, { before: { rev: b }, after: { rev: c } }, ["a.tsx"]), false);
  // Added: not there before
  assert.equal(await formattingOnly(repo, { before: { rev: c }, after: { rev: d } }, ["b.tsx"]), false);
  // A version of saved files, or too many files: compared as any other
  assert.equal(await formattingOnly(repo, { before: { rev: a, files: {} }, after: { rev: b } }, ["a.tsx"]), false);
  assert.equal(await formattingOnly(repo, { before: { rev: a }, after: { rev: b } }, Array.from({ length: MOST_FILES + 1 }, () => "a.tsx")), false);
});

test("how much of what is drawn a commit changed: elements, classes and text, not types, order, paths or a state no page is opened in", async (t) => {
  const repo = await tempFolder(t, "drawn", {});
  const git = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
  git("init", "-q");
  const commit = async (text, path = "a.tsx") => {
    await writeFile(join(repo, path), text);
    git("add", ".");
    git("commit", "-qm", "step");
    return git("rev-parse", "HEAD");
  };
  const read = [], by = async (text, path = "a.tsx") => { const now = { commit: await commit(text, path), paths: [path] }; read.push(now); return (await drawnBy(repo, [now]))[0]; };
  await commit("import a from './a'\nconst b: JSX.Element = <p className='p-4 flex'>Hi there</p>\n");
  assert.equal(await by("import a from './b'\nconst b: React.JSX.Element = <p className='flex p-4 hover:p-2 dark:p-1'>Hi there</p>\n"), 0);
  assert.equal(await by("import a from './b'\nconst b: React.JSX.Element = <p className='flex p-2'>Hi you</p>\n"), 4, "two words gone, two come");
  assert.equal(await by("import a from './b'\nconst b: React.JSX.Element = <div><p className='flex p-2'>Hi you</p></div>\n"), 1);
  assert.equal(await by("<b className='mt-1'>New</b>\n", "b.tsx"), 3, "a file that wasn't there");
  assert.equal(await by("words\n", "notes.txt"), 0);
  assert.deepEqual(await drawnBy(repo, read), [0, 4, 1, 3, 0], "many at once");
});
