// How an app lets a person sign in, read from its code alone, for tier 2:
// by a password (Supabase's signInWithPassword, Firebase's
// signInWithEmailAndPassword, Auth.js's Credentials, Better Auth's
// emailAndPassword), by a link or code sent by mail (Supabase's
// signInWithOtp, Firebase's email link, Auth.js's Email, Resend and
// Nodemailer providers, Better Auth's magicLink and emailOTP), or through
// another provider alone (Google, GitHub), which the harness can't be.
//
//   { password, mail, providers: ["github", …], providerOnly, sends }
// sends: the app's server sends mail (Resend, Nodemailer), so the mailbox's
// settings and mail-fetch.mjs go to its dev server
const PASSWORD = /signInWithPassword\b|signInWithEmailAndPassword\b|\bCredentials(?:Provider)?\s*\(|next-auth\/providers\/credentials|@auth\/core\/providers\/credentials|emailAndPassword\s*:\s*\{[^}]*enabled\s*:\s*true|signIn\.email\s*\(|signUp\.email\s*\(|\/sign-in\/email\b/;
const MAIL = /signInWithOtp\b|sendSignInLinkToEmail\b|providers\/(?:email|resend|nodemailer|sendgrid|postmark|forwardemail|mailgun)\b|\b(?:Email|Resend|Nodemailer|Sendgrid|Postmark)Provider\s*\(|\bmagicLink\s*\(|\bemailOTP\s*\(|signIn\.magicLink\s*\(|emailOtp\.sendVerificationOtp/;
const PROVIDERS = [
  ["google", /providers\/google\b|\bGoogle(?:Provider)?\s*\(|provider:\s*["']google["']|GoogleAuthProvider|socialProviders\s*:\s*\{[^}]*\bgoogle\s*:/],
  ["github", /providers\/github\b|\bGitHub(?:Provider)?\s*\(|provider:\s*["']github["']|GithubAuthProvider|socialProviders\s*:\s*\{[^}]*\bgithub\s*:/],
  ["discord", /providers\/discord\b|provider:\s*["']discord["']/],
  ["apple", /providers\/apple\b|provider:\s*["']apple["']|OAuthProvider\(["']apple/],
  ["microsoft", /providers\/(?:azure-ad|microsoft-entra-id)\b|provider:\s*["']azure["']/],
  ["another provider", /signInWithOAuth\b|signInWithPopup\b|signInWithRedirect\b|signIn\.social\s*\(|socialProviders\s*:|providers\/[a-z-]+\b|genericOAuth\s*\(/],
];
const SENDS = /from ["'](?:resend|nodemailer)["']|require\(["'](?:resend|nodemailer)["']\)|providers\/(?:resend|nodemailer|email)\b|api\.resend\.com/;

export function signinKinds(texts) {
  const all = texts.join("\n");
  const password = PASSWORD.test(all), mail = MAIL.test(all);
  const providers = PROVIDERS.filter(([, re]) => re.test(all)).map(([name]) => name);
  const named = providers.filter((p) => p !== "another provider");
  return { password, mail, providers: named.length ? named : providers, providerOnly: !password && !mail && providers.length > 0, sends: SENDS.test(all) };
}
// The same, from the app's files as tier 0 scanned them
export async function readKinds(scan) {
  const texts = [];
  for (const file of scan.sources ?? []) { const text = await scan.ctx.read(file).catch(() => null); if (text) texts.push(text); }
  return signinKinds(texts);
}
// Why the harness can't sign in to an app that signs in through another
// provider alone, in words
export const providerOnlyWhy = (kinds) => `provider only: it signs in through ${kinds.providers.join(", ")} alone, which no made-up person can`;
