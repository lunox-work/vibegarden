import assert from "node:assert/strict";
import test from "node:test";
import { DEMO_EMAIL, DEMO_ID, demoToken, demoWho } from "../src/demo/account.mjs";
import { answerFor } from "../src/demo/answer.mjs";
import { graphqlIn } from "../src/demo/graphql.mjs";
import { readDemo } from "../src/demo/read.mjs";
import { readQuery, savesInGraphql } from "../src/graphql-read.mjs";
import { appContext, walk } from "../src/routes/files.mjs";
import { isSource } from "../src/source-files.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const journeys = ["guest", "member", "admin"];
async function demoOf(t, files = {}) {
  const root = await tempFolder(t, "graphql", { "package.json": { dependencies: { react: "18", "@apollo/client": "3" } }, "src/types.ts": 'export enum Role { Admin = "ADMIN", Member = "MEMBER" }\nexport interface User { id: string; email: string; role: Role }\n', ...files });
  const all = await walk(root);
  return readDemo(appContext(root, all), all.filter(isSource));
}
const post = (demo, body, { role = "member", reads = false, headers = {}, url = "https://api.example.test/graphql", more = {} } = {}) => answerFor({ method: "POST", url: new URL(url), headers, body }, { ...demo, reads: () => reads, own: () => false }, { ...demoWho(role, journeys, demo.shapes), ...more }, { answer: () => null });

test("a question is read as written: names, aliases, arguments, fragments, comments and text with brackets in it", () => {
  const { operations, fragments } = readQuery('# who { is }\nquery A($id: ID! = "}{") @live { mine: user(id: $id, note: "a ) } \\" b", all: [{ a: 1 }]) @include(if: true) { ...Bits ... on Admin { level } ... @skip(if: false) { x } } }\nfragment Bits on User { id }');
  assert.equal(operations[0].name, "A");
  const [mine] = operations[0].fields;
  assert.deepEqual([mine.name, mine.as, mine.fields.map((f) => f.spread ?? f.on)], ["user", "mine", ["Bits", "Admin", null]]);
  assert.deepEqual(fragments.get("Bits").fields.map((f) => f.name), ["id"]);
  for (const text of ["red shoes", "", "query", "query {", "{ a } b", "*[_type == 'post']{title}", "type A { b: C }", "select * from users"]) assert.equal(readQuery(text), null, text);
});

test("only GraphQL is taken for it", () => {
  const at = (body, url = "https://x.test/graphql") => graphqlIn({ method: "POST", url: new URL(url), body });
  assert.ok(at({ query: "{ me { id } }" }));
  assert.ok(at({ query: "query { me { id } }" }, "https://x.test/api"));
  assert.equal(at({ query: "{ me { id } }" }, "https://x.test/search"), null);
  for (const body of [{ query: "shoes" }, { query: { a: 1 } }, { structuredQuery: {} }, [], {}, undefined, "text", null, [null]]) assert.equal(at(body), null);
  assert.equal(graphqlIn({ method: "GET", url: new URL("https://x.test/search?query=shoes") }), null);
  assert.ok(graphqlIn({ method: "GET", url: new URL("https://x.test/graphql?query={me{id}}") }));
});

test("who is signed in is the demo login's person, with just the fields asked for and the role of the user", async (t) => {
  const demo = await demoOf(t), body = { query: "query { me { id email role __typename teams { id name } } }" };
  const { me } = post(demo, body).body.data;
  assert.deepEqual([me.id, me.email, me.role], [DEMO_ID, DEMO_EMAIL, "MEMBER"]);
  assert.deepEqual(Object.keys(me).sort(), ["__typename", "email", "id", "role", "teams"]);
  assert.equal(me.teams.length, 1, "a team of theirs");
  assert.equal(post(demo, body, { role: "admin" }).body.data.me.role, "ADMIN");
});

test("lists are empty, pages of one too, and one thing has a value for each field", async (t) => {
  const demo = await demoOf(t);
  const { data } = post(demo, { query: "{ projects { id } ordersConnection { edges { node { id } } nodes { id } totalCount pageInfo { hasNextPage } } dashboardStats { total } project(id: 1) { id owner { email } comments { id } } errors { message } }" }).body;
  assert.deepEqual(data.projects, []);
  assert.deepEqual(data.ordersConnection, { edges: [], nodes: [], totalCount: 0, pageInfo: { hasNextPage: false } });
  assert.equal(data.dashboardStats.total, 0);
  assert.equal(data.project.owner.email, DEMO_EMAIL);
  assert.deepEqual([data.project.comments, data.errors], [[], []]);
  // The forgiving way: one of each
  assert.equal(post(demo, { query: "{ projects { id } }" }, { more: { rows: true } }).body.data.projects.length, 1);
});

test("other users are nobody's to see: a list of them holds this person only where it is asked for by their id", async (t) => {
  const demo = await demoOf(t), query = "query Q($id: uuid) { users(where: { id: { _eq: $id } }) { id } }";
  assert.deepEqual(post(demo, { query, variables: { id: DEMO_ID } }).body.data.users, [{ id: DEMO_ID }]);
  assert.deepEqual(post(demo, { query, variables: { id: "7" } }).body.data.users, []);
});

test("a union is the one that isn't an error, and its fields are that one's", async (t) => {
  const { viewer } = post(await demoOf(t), { query: "{ viewer { __typename ... on AuthError { message } ... on Account { id } } }" }).body.data;
  assert.deepEqual(viewer, { __typename: "Account", id: DEMO_ID });
});

test("whatever saves is dropped, alone or among questions; a session renewed isn't sent on", async (t) => {
  const demo = await demoOf(t), save = { query: "mutation { saveNote(text: \"a\") { id } }" };
  for (const reads of [false, true]) {
    assert.deepEqual(post(demo, save, { reads }), { drop: true });
    assert.deepEqual(post(demo, [{ query: "{ me { id } }" }, save], { reads }), { drop: true });
    const renewed = post(demo, { query: "mutation { refreshToken { accessToken user { id } } }" }, { reads });
    assert.equal(renewed.forward, undefined);
    assert.equal(renewed.body.data.refreshToken.user.id, DEMO_ID);
  }
});

test("several at once are answered in their order, and one known by its hash alone is asked for in full", async (t) => {
  const demo = await demoOf(t);
  const { body } = post(demo, [{ query: "{ me { id } }" }, { query: "{ projects { id } }" }]);
  assert.deepEqual(body, [{ data: { me: { id: DEMO_ID } } }, { data: { projects: [] } }]);
  assert.equal(post(demo, { operationName: "Me", extensions: { persistedQuery: { version: 1, sha256Hash: "ab" } } }).body.errors[0].message, "PersistedQueryNotFound");
});

test("an address the settings say only reads is asked as a visitor, and what it says is kept but for who is signed in", async (t) => {
  const demo = await demoOf(t), got = post(demo, { query: "{ me { id } posts { id } plans { id } }" }, { reads: true });
  assert.equal(got.forward, true);
  assert.deepEqual(got.patch(200, { data: { me: null, posts: [{ id: 1 }], plans: [] } }).body, { data: { me: { id: DEMO_ID }, posts: [{ id: 1 }], plans: [] } });
  assert.deepEqual(got.patch(401, { message: "no" }).body, got.empty.body);
});

test("a POST the settings say reads goes on without the made-up token, like any other read", async (t) => {
  const demo = await demoOf(t), who = demoWho("member", journeys, demo.shapes), headers = { authorization: `Bearer ${demoToken(who, demo.shapes)}` };
  const got = post(demo, { term: "a" }, { reads: true, headers, url: "https://api.example.test/search" });
  assert.equal(got?.forward, true);
  assert.deepEqual(post(demo, { term: "a" }, { headers, url: "https://api.example.test/search" }), { drop: true });
});

test("a request saves where it holds a mutation, however it is sent", () => {
  const save = 'mutation Save($t: String!) { saveNote(text: $t) { id } }', ask = "query Notes { notes { id } }";
  const json = (...all) => JSON.stringify(all.length > 1 ? all : all[0]);
  for (const body of [json({ query: save }), json({ query: `# a note\n${save}` }), json({ query: `fragment A on Note { id } ${save}` }), json({ query: ask }, { query: save }), save,
    `--x\r\nContent-Disposition: form-data; name="operations"\r\n\r\n${json({ query: save, variables: { f: null } })}\r\n--x--`,
    json({ query: `${ask} ${save}` }), json({ query: `${ask} ${save}`, operationName: "Save" }), json({ query: "mutation { broken(" + " {" })]) assert.equal(savesInGraphql(body), true, body);
  for (const body of [json({ query: ask }), json({ query: `${ask} ${save}`, operationName: "Notes" }), json({ query: '{ notes(kind: "mutation { a }") { id } }' }), json({ query: "{ mutation { id } }" }), json({ term: "mutation" }), "a mutation of the gene", "", null, undefined]) assert.equal(savesInGraphql(body), false, String(body));
});
