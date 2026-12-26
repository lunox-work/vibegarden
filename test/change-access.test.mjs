// Who may read and write what, as an app's access rules say it.
// docs/specs/2026-12-23-backend-changes-design.md
import assert from "node:assert/strict";
import { test } from "node:test";
import { accessLines } from "../src/change-access.mjs";

const rules = (inside) => `rules_version = '2';\nservice cloud.firestore {\n  match /databases/{database}/documents {\n    function mine(id) { return request.auth.uid == id; }\n    function role() { return get(/databases/$(database)/documents/people/$(request.auth.uid)).data.role; }\n${inside}\n  }\n}\n`;
const said = (a, b) => accessLines(a === null ? null : rules(a), rules(b)).map((l) => ((l.before ?? l.after) === null ? l.name : `${l.name}: ${l.before ?? "—"} → ${l.after}`));

test("who may do what is said for each kind of thing, before and after", () => {
  assert.deepEqual(said("match /notes/{id} { allow read: if true; }", "match /notes/{id} { allow read: if request.auth != null; }"), ["Who may read notes: anyone → anyone signed in"]);
  assert.deepEqual(said("match /notes/{id} { allow write: if request.auth != null; }", "match /notes/{id} { allow write: if mine(resource.data.ownerId); }"), ["Who may write notes: anyone signed in → only their own"]);
  assert.deepEqual(said("", "match /jobs/{id} { allow create: if role() == 'manager'; }"), ["Who may create jobs: nobody → only the role “manager”"]);
  assert.deepEqual(said(null, "match /notes/{id} { allow get, list; allow delete: if false; }"), ["Who may read notes: — → anyone", "Who may delete notes: — → nobody"]);
  assert.deepEqual(said("match /people/{id} { match /notes/{note} { allow update: if mine(id); } }", "match /people/{id} { match /notes/{note} { allow update: if mine(id) && request.resource.data.title is string; } }"), ["To change notes of people: now also checks “title”"]);
});

test("a wider rule counts for what it holds, a rule only put otherwise says nothing, and one not understood is never “anyone”", () => {
  assert.deepEqual(said("match /{all=**} { allow read: if true; }", "match /{all=**} { allow read: if true; }\nmatch /notes/{id} { allow read: if request.auth != null; }"), [], "still open by the other");
  assert.deepEqual(said("match /notes/{id} { allow read: if mine(id); }", "match /notes/{id} { allow read: if request.auth.uid == id; /* the same */ }"), []);
  assert.deepEqual(said("match /notes/{id} { allow read: if true; }", "match /notes/{id} { allow read: if open(id); }"), ["Who may read notes: anyone → only those a check of its own lets in"]);
});
