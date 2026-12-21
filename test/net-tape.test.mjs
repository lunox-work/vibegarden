import assert from "node:assert/strict";
import test from "node:test";
import { keyOf, normal } from "../scripts/net-tape.mjs";

const ask = (url, method = "GET", body = null) => ({ url: () => url, method: () => method, postData: () => body });

test("ids in a path are one name", () => {
  assert.equal(normal("/applications/123"), "/applications/{id}");
  assert.equal(normal("/rows/3f2b8c1e-1111-4222-8333-444455556666/notes"), "/rows/{id}/notes");
  assert.equal(normal("/api/items"), "/api/items");
});

test("a request is kept by method, host where it isn't the app's own, path and the names of its query", () => {
  assert.equal(keyOf(ask("http://127.0.0.1:5173/api/items/7?b=2&a=1"), "http://127.0.0.1:5173"), "GET /api/items/{id}?a&b");
  assert.equal(keyOf(ask("https://x.example.com/rest/v1/rows?select=*"), "http://127.0.0.1:5173"), "GET x.example.com/rest/v1/rows?select");
  assert.equal(keyOf(ask("http://127.0.0.1:5173/graphql", "POST", JSON.stringify({ operationName: "Rows" })), "http://127.0.0.1:5173"), "POST /graphql#Rows");
});
