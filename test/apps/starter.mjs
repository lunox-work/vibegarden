// 2. A starter SaaS in React Router: the end-to-end run's own app
// (test/fixtures/e2e-app.mjs). A dashboard behind a cookie sign-in, a page
// that answers HTTP 500, and a changelog nothing links to.
import { E2E_PAGES, serveE2eApp, typeSignin, writeE2eApp } from "../fixtures/e2e-app.mjs";

export default {
  name: "starter",
  title: "Starter SaaS",
  stack: "React Router in code, a server sign-in with a cookie",
  host: "proxy",
  pages: Object.keys(E2E_PAGES),
  write: writeE2eApp,
  serve: (t) => serveE2eApp(t),
  type: (page) => typeSignin(page),
  // No sign-in code the scan knows: Member comes from the sign-in
  journeys: ["guest"],
  signins: [{ who: "member", path: "/dashboard" }],
  // Visitor is sent to sign in. Member can open Dashboard and Team by
  // address, so they are saplings in Member's journey.
  expected: {
    guest: {
      opened: ["/", "/blog", "/login", "/pricing"],
      pending: ["/dashboard", "/dashboard/team"],
      fallen: { "/broken": "failed" },
      sapling: ["/changelog"],
    },
    member: {
      // One tree for both: Visitor's sign-in gate keeps the dashboard on
      // it, where Member opened it with no link leading there
      opened: ["/", "/blog", "/dashboard", "/dashboard/team", "/login", "/pricing"],
      pending: [],
      fallen: { "/broken": "failed" },
      sapling: ["/changelog"],
    },
  },
};
