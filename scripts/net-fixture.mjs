#!/usr/bin/env node
// A mechanism test for bench arm A (docs/runs/2026-12-21-recorded-network.md):
// the lab's app has no data requests, so this adds some. SYNTHETIC: a stub
// backend on this machine whose answers change with every ask, and 8 commits
// on 3 days (a copy of the app's repository) whose 404 page asks it. The copy
// is changed, never the lab.
//
//   node scripts/net-fixture.mjs --app <copy of the lab's app> [--port 5300]   # adds the commits
//   node scripts/net-fixture.mjs --serve [--port 5300]                           # the stub backend
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { options } from "./args.mjs";

const { opt, flag } = options(process.argv.slice(2));
const port = Number(opt("--port", "5300"));

if (flag("--serve")) {
  let asked = 0;
  createServer((req, res) => {
    asked++;
    const url = new URL(req.url, "http://x");
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("content-type", "application/json");
    // Every answer carries when it was made: the data of a backend that moves on
    const stamp = `stamp ${asked}`;
    if (url.pathname === "/api/items") return res.end(JSON.stringify({ stamp, items: ["Rose", "Fern", "Moss"] }));
    if (url.pathname.startsWith("/api/items/")) return res.end(JSON.stringify({ stamp, name: "Rose", water: "weekly" }));
    if (url.pathname === "/api/stats") return res.end(JSON.stringify({ stamp, count: 3 }));
    if (url.pathname === "/api/legacy") return res.end(JSON.stringify({ stamp, note: "old" }));
    res.statusCode = 404; res.end("{}");
  }).listen(port, "127.0.0.1", () => console.log(`stub backend on ${port}`));
} else {
  const app = resolve(opt("--app", ""));
  const base = `http://127.0.0.1:${port}/api`;
  const file = join(app, "src/features/errors/not-found-error.tsx");
  const git = (...a) => execFileSync("git", ["-C", app, ...a], { env: { ...process.env, GIT_AUTHOR_DATE: process.env.DAY, GIT_COMMITTER_DATE: process.env.DAY } });
  const page = ({ asks, heading, tone }) => `import { useEffect, useState } from 'react'
import { useNavigate, useRouter } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'

const asks: string[] = ${JSON.stringify(asks.map((a) => `${base}${a}`))}

function Garden() {
  const [shown, setShown] = useState<string[]>([])
  useEffect(() => {
    Promise.all(asks.map((a) => fetch(a).then((r) => r.json()))).then((all) => setShown(all.map((x) => JSON.stringify(x))))
  }, [])
  return <pre className='text-xs ${tone}'>{shown.join('\\n')}</pre>
}

export function NotFoundError() {
  const navigate = useNavigate()
  const { history } = useRouter()
  return (
    <div className='h-svh'>
      <div className='m-auto flex h-full w-full flex-col items-center justify-center gap-2'>
        <h1 className='text-[7rem] leading-tight font-bold'>404</h1>
        <span className='font-medium'>${heading}</span>
        <Garden />
        <div className='mt-6 flex gap-4'>
          <Button variant='outline' onClick={() => history.go(-1)}>
            Go Back
          </Button>
          <Button onClick={() => navigate({ to: '/' })}>Back to Home</Button>
        </div>
      </div>
    </div>
  )
}
`;
  const steps = [
    ["2026-12-19T10:00:00", "page asks the garden's items", { asks: ["/items"], heading: "Oops! Page Not Found!", tone: "" }],
    ["2026-12-19T14:00:00", "softer words", { asks: ["/items"], heading: "Nothing here", tone: "" }],
    ["2026-12-20T09:00:00", "ask one item too", { asks: ["/items", "/items/7"], heading: "Nothing here", tone: "" }],
    ["2026-12-20T12:00:00", "greyer text", { asks: ["/items", "/items/7"], heading: "Nothing here", tone: "text-muted-foreground" }],
    ["2026-12-20T16:00:00", "new heading", { asks: ["/items", "/items/7"], heading: "We looked everywhere", tone: "text-muted-foreground" }],
    ["2026-12-21T09:00:00", "ask the legacy note too", { asks: ["/items", "/items/7", "/legacy"], heading: "We looked everywhere", tone: "text-muted-foreground" }],
    ["2026-12-21T11:00:00", "ask stats instead of the legacy note", { asks: ["/items", "/items/7", "/stats"], heading: "We looked everywhere", tone: "text-muted-foreground" }],
    ["2026-12-21T13:00:00", "bolder heading", { asks: ["/items", "/items/7", "/stats"], heading: "We looked everywhere, twice", tone: "text-muted-foreground" }],
  ];
  for (const [day, message, spec] of steps) {
    writeFileSync(file, page(spec));
    process.env.DAY = day;
    git("add", "-A");
    git("-c", "user.name=fixture", "-c", "user.email=fixture@example.com", "commit", "-q", "-m", message);
  }
  console.log(`${steps.length} commits added to ${app}`);
}
