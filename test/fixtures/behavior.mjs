import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { putFiles, tempFolder } from "./folder.mjs";

export const quote = (minimum) => `export function GET(request, { fixture }) {
  const total = Number(new URL(request.url).searchParams.get("total"));
  const fee = total >= ${minimum} ? 0 : fixture.fee;
  const details = ${minimum} === 25 ? { region: "local", currency: "USD" } : { currency: "USD", region: "local" };
  return Response.json({ fee, clock: new Date().toISOString(), nonce: Math.random(), details });
}\n`;

export const delivery = {
  id: "delivery-fee", title: "Delivery fee", module: "api/quote.mjs", path: "/api/quote",
  clock: "2026-02-02T12:00:00Z",
  observe: [{ title: "Delivery", pointer: "/fee", labels: { 0: "Free delivery", 5: "$5 delivery" } }],
  cases: [{ id: "cart", title: "A cart", query: { total: 10 }, fixture: { fee: 5 } }],
  vary: { query: "total", values: [30, 40] },
};

export async function behaviorFixture(t) {
  const root = await tempFolder(t, "behavior");
  const repo = join(root, "app"), out = join(root, "out");
  await putFiles(repo, {
    "package.json": { name: "checkout-demo", private: true, type: "module", dependencies: { next: "16" } },
    "app/page.tsx": "export default function Home() { return <main>Checkout</main>; }\n",
    ".vibegarden/tests.json": { settings: { behavior: [delivery] } },
    "api/quote.mjs": quote(25),
  });
  const git = (...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-b", "main");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "fixture@example.test");
  git("config", "commit.gpgsign", "false");
  const commit = async (title, files = {}) => {
    await putFiles(repo, files);
    git("add", "-A");
    git("commit", "-m", title);
    return git("rev-parse", "HEAD");
  };
  const start = await commit("Add checkout quotes");
  return { repo, out, start, commit, git };
}
