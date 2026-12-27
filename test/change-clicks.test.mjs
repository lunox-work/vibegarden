// Where a press ends (src/change-clicks.mjs): followed through what it calls,
// held against the other version, and silent past what can't be followed
import assert from "node:assert/strict";
import { test } from "node:test";
import { clicksReader, newEnds, sameSites } from "../src/change-clicks.mjs";
import { factsSaid } from "../src/change-facts.mjs";
import { codeReach } from "../src/code-reach.mjs";
import { servesActions } from "../src/parse-code.mjs";

const reader = (files, more) => { const names = new Set(Object.keys(files)), ctx = { files: names, has: (f) => names.has(f), aliases: [], read: async (f) => files[f] ?? null }; return clicksReader(codeReach(ctx, { names: false }), { read: ctx.read, ...more }); };
const endsIn = async (files, file = "App.tsx", more) => (await reader(files, more).of(file)).map((s) => [s.words ?? s.own, [...s.ends].sort()]);
// What the only control of a file newly leads to, and no longer
const between = async (before, after, file = "App.tsx") => { const [[x, y]] = sameSites(await reader(before).of(file), await reader(after).of(file)); return { more: newEnds(y, x), less: newEnds(x, y) }; };
const HEART = `import useFavorite from "./useFavorite";\nexport function Heart({ id }) { const { toggle } = useFavorite(id); return <div onClick={toggle} />; }`;

test("a press is followed through a hook, and a store it opens a dialog with", async () => {
  const files = {
    "App.tsx": HEART,
    "useFavorite.ts": `import { useCallback } from "react"; import useLoginModal from "./useLoginModal";\nexport default function useFavorite(id) { const loginModal = useLoginModal(); const toggle = useCallback(async () => { if (!id) return loginModal.onOpen(); await fetch(\`/api/favorites/\${id}\`, { method: "POST" }); }, [id]); return { toggle }; }`,
    "useLoginModal.ts": `import { create } from "zustand";\nexport default create((set) => ({ isOpen: false, onOpen: () => set({ isOpen: true }) }));`,
  };
  assert.deepEqual(await endsIn(files), [["toggle", ["call send to /api/favorites/…", "shows login modal"]]]);
});
test("a store's own function, picked out of it, a mutation's options and a context's value are followed", async () => {
  assert.deepEqual(await endsIn({
    "App.tsx": `import { useCart } from "./cart";\nexport function Clear() { const clear = useCart((s) => s.clear); return <button onClick={() => clear()}>Empty the cart</button>; }`,
    "cart.ts": `import { create } from "zustand"; import { persist } from "zustand/middleware";\nexport const useCart = create()(persist((set) => ({ items: [], clear: () => { localStorage.setItem("cart", "[]"); set({ items: [] }); } }), { name: "cart" }));`,
  }), [["Empty the cart", ["keep cart"]]]);
  assert.deepEqual(await endsIn({
    "App.tsx": `import { useMutation } from "@tanstack/react-query"; import { supabase } from "./db";\nexport function Remove({ id }) { const remove = useMutation({ mutationFn: () => supabase.from("notes").delete().eq("id", id) }); return <button onClick={() => remove.mutate()}>Remove note</button>; }`,
  }), [["Remove note", ["delete notes"]]]);
  assert.deepEqual(await endsIn({
    "App.tsx": `import { useContext } from "react"; import { Auth } from "./auth";\nexport function Out() { const { leave } = useContext(Auth); return <button onClick={leave}>Leave the team</button>; }`,
    "auth.tsx": `import { createContext } from "react";\nexport const Auth = createContext(null);\nexport function Provider({ children }) { const leave = async () => { await fetch("/api/leave", { method: "POST" }); }; return <Auth.Provider value={{ leave }}>{children}</Auth.Provider>; }`,
  }), [["Leave the team", ["call send to /api/leave"]]]);
});
test("a button that did nothing, and one that goes somewhere or asks first", async () => {
  const page = (does) => ({ "App.tsx": `import { useRouter } from "next/navigation";\nexport function Card({ id }) { const router = useRouter(); return <button onClick={${does}}>Delete list</button>; }` });
  assert.deepEqual(await between(page("() => {}"), page("() => { if (confirm('Sure?')) router.push(`/lists/${id}/gone`); }")), { more: ["sure first", "go /lists/…/gone"], less: [] });
});
test("the same end by another way is no news", async () => {
  const one = { "App.tsx": `export function Save() { return <button onClick={() => { localStorage.setItem("draft", "x"); }}>Save draft</button>; }` };
  const two = { "App.tsx": `import { useDraft } from "./draft";\nexport function Save() { const { save } = useDraft(); return <button onClick={save}>Save draft</button>; }`, "draft.ts": `export function useDraft() { const save = () => localStorage.setItem("draft", "x"); return { save }; }` };
  assert.deepEqual(await between(one, two), { more: [], less: [] });
  // Asked through its own address before, of the table itself now
  const asks = async (f) => (f === "call send to /api/notes" ? ["add notes"] : []);
  const [[x, y]] = sameSites(await reader({ "App.tsx": `export function Add() { return <button onClick={() => fetch("/api/notes", { method: "POST" })}>Add note</button>; }` }, { asks }).of("App.tsx"), await reader({ "App.tsx": `import { supabase } from "./db";\nexport function Add() { return <button onClick={() => supabase.from("notes").insert({})}>Add note</button>; }` }).of("App.tsx"));
  assert.deepEqual([newEnds(y, x), newEnds(x, y)], [[], []]);
});
test("nothing is claimed past a name that can't be followed", async () => {
  const with_ = (does, from = "") => ({ "App.tsx": `${from}\nexport function Pay() { return <button onClick={${does}}>Pay now</button>; }` });
  assert.deepEqual(await between(with_("() => startPay()", `import { startPay } from "pay-kit";`), with_(`() => fetch("/api/pay", { method: "POST" })`)), { more: [], less: [] });
});
test("an offer in a message is a press of its own, and two that read alike aren't told apart", async () => {
  assert.deepEqual(await endsIn({ "App.tsx": `import { toast } from "sonner"; import { supabase } from "./db";\nexport function Trash({ id }) { return <button onClick={() => toast("Moved", { action: { label: "Undo", onClick: () => supabase.from("notes").insert({ id }) } })}>Move to trash</button>; }` }), [["Move to trash", ["offers Undo"]]]);
  const two = (a, b = "/b") => ({ "App.tsx": `export function Two() { return <><button onClick={() => { location.href = "${a}"; }}>Open it</button><button onClick={() => { location.href = "${b}"; }}>Open it</button></>; }` });
  assert.deepEqual(sameSites(await reader(two("/a")).of("App.tsx"), await reader(two("/c")).of("App.tsx")).flatMap(([x, y]) => newEnds(y, x)), ["go /c"], "the one left over");
  assert.deepEqual(sameSites(await reader(two("/a")).of("App.tsx"), await reader(two("/c", "/d")).of("App.tsx")), []);
});
test("a menu's item written as data is a control by its label", async () => {
  const menu = (does) => ({ "App.tsx": `import { useNavigate } from "react-router";\nexport function Menu() { const navigate = useNavigate(); const items = [{ label: "Settings", onClick: () => ${does} }]; return <Items items={items} />; }` });
  assert.deepEqual(await between(menu(`console.log("later")`), menu(`navigate("/settings/profile")`)), { more: ["go /settings/profile"], less: [] });
});
test("a Vue file's markup, and a name that Nuxt brings in by itself", async () => {
  const files = { "Add.vue": `<script setup>\nconst modal = useAddModal()\n</script>\n<template><form @submit.prevent="modal.save"><button type="submit">Add expense</button></form></template>`, "store/add.ts": `import { defineStore } from "pinia";\nexport const useAddModal = defineStore("add", () => { const save = () => $fetch("/api/expenses", { method: "POST" }); return { save }; });` };
  assert.deepEqual(await endsIn(files, "Add.vue", { auto: async (name) => (name === "useAddModal" ? "store/add.ts" : null) }), [["Add expense", ["call send to /api/expenses"]]]);
});
test("what a part does as it opens, through a hook of the app's too", async () => {
  const open = await reader({ "App.tsx": `import { useGuard } from "./guard";\nexport function Page() { useGuard(); return <p />; }`, "guard.ts": `import { useEffect } from "react"; import { useRouter } from "next/navigation";\nexport function useGuard() { const router = useRouter(); useEffect(() => { router.replace("/login"); }, []); }` }).opening("App.tsx");
  assert.deepEqual([...open.get("Page").ends], ["go /login"]);
});
test("in words", () => {
  assert.equal(factsSaid({ state: "changed", gains: ["leads it\tshows login modal", "leads it\tcall send to /api/favorites/…"] }), "pressing it can now send to /api/favorites/… and open the login modal");
  assert.equal(factsSaid({ state: "changed", gains: ["leads button Logout\tgo /", "leads opening\tgo /"], losses: ["leads button Save\tadd notes"] }), "“Logout” and opening it can now go to the first page, “Save” can no longer add to notes");
  assert.equal(factsSaid({ state: "changed", gains: ["press Accept\taccept", "press Decline\tdecline", "with button Accept\tchange appointments", "with button Decline\tchange appointments"] }), "now has the buttons “Accept” and “Decline”, to change appointments");
});
test("a file that is commented out is read at once", () => {
  assert.equal(servesActions(`${"// // const a = 1; // /* b */\n".repeat(400)}export {}`), false);
  assert.equal(servesActions(`/* what it is */\n// a note\n"use server";\nexport async function a() {}`), true);
  assert.equal(servesActions("/* never closed"), false);
});

test("what waits for something else to change saves nothing as it opens, and a name nothing declares claims nothing", async () => {
  const page = (deps) => ({ "App.tsx": `import { useEffect } from "react";\nimport { api } from "./api";\nexport function Page({ done }) { const add = api.score.add.useMutation(); useEffect(() => { void add.mutateAsync({ done }); }, [${deps}]); return <p />; }` });
  const [once, later] = await Promise.all(["", "done"].map(async (deps) => (await reader(page(deps)).opening("App.tsx")).get("Page")));
  assert.deepEqual([[...once.ends], [...later.ends]].map((all) => all.some((f) => /^(?:does|call|add)/.test(f))), [true, false]);
  const next = (top) => ({ "App.tsx": `import { useForm } from "./form";\nexport function Next() { ${top}\n return <button onClick={() => { check(); }}>Next page</button>; }`, "form.ts": `import { useState } from "react";\nexport function useForm() { const [, setLoginModalOpen] = useState(false), [, setIsFormValid] = useState(false); const check = () => { setIsFormValid(true); setLoginModalOpen(true); }; return { check }; }` });
  assert.deepEqual(await between(next("const { check } = useForm();"), next("// const { check } = useForm();")), { more: [], less: [] });
  assert.deepEqual(await endsIn(next("const { check } = useForm();")), [["Next page", ["shows login modal"]]]);
});
test("a press that now opens a question on the page has lost nothing: the next button does it", async () => {
  const page = (does) => ({ "App.tsx": `import { useState } from "react";\nexport function Row({ id }) { const [confirmDeleteId, setConfirmDeleteId] = useState(null), [loading, setLoading] = useState(false); const showToast = (text) => { document.title = text; }; return <button onClick={() => { ${does} }}>Delete note</button>; }` });
  const removes = `if (confirm("Sure?")) fetch("/api/notes", { method: "DELETE" });`, less = async (does) => (await between(page(removes), page(does))).less;
  assert.deepEqual(await less("setConfirmDeleteId(id);"), []);
  // What only spins, tells or closes, or is commented out, does nothing for it
  for (const does of ["setLoading(true);", "// setConfirmDeleteId(id);\n", "setConfirmDeleteId(null);", `showToast("Coming soon");`]) assert.equal((await less(does)).length, 2, does);
});
