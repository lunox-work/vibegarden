// Captions use plain text and never repeat a value entered in a secret field.
const SECRET_FIELD = /\b(?:passwords?|passphrases?|passcodes?|tokens?|secrets?|keys?|pins?|otp|totp|one[ -]+time[ -]+codes?|(?:verification|recovery|security|2[ -]*fa|mfa)[ -]+codes?)\b/i;
const MASK = "••••";

function isSecretField(target) {
  const field = target?.name ?? target?.label ?? target?.text ?? target?.placeholder ?? "";
  return SECRET_FIELD.test(field.replace(/([A-Z])([A-Z][a-z])/g, "$1 $2").replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/([a-z])(\d)/gi, "$1 $2").replace(/[_-]+/g, " "));
}

const renderedValue = (value) => typeof value === "string" ? value : value.repeat.repeat(value.times);

export function captionValue(target, value) {
  return isSecretField(target) ? MASK : value;
}

// Another caption may mention a value from an earlier fill, for example a
// check for the pasted token. Mask that reference as well.
export function captionFilter(steps) {
  const secrets = new Set();
  for (const step of steps) {
    if (isSecretField(step.fill ?? step.select)) secrets.add(renderedValue(step.value));
  }
  const matches = [...secrets].filter(Boolean).sort((a, b) => b.length - a.length).map((secret) => {
    if (secret.length > 2) return secret;
    const short = secret.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?<![\\p{L}\\p{N}])${short}(?![\\p{L}\\p{N}])`, "gu");
  });
  return (text) => matches.reduce((value, match) => value.replaceAll(match, MASK), text);
}

function timecode(ms) {
  const n = Math.max(0, Math.round(ms));
  const pad = (value, size = 2) => String(value).padStart(size, "0");
  return `${pad(Math.floor(n / 3600000))}:${pad(Math.floor(n / 60000) % 60)}:${pad(Math.floor(n / 1000) % 60)}.${pad(n % 1000, 3)}`;
}

const escapeText = (text) => text.replace(/\s+/g, " ").trim().replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function webVtt(steps, expect) {
  const entries = [...steps, ...expect];
  let end = 0;
  const cues = entries.map((entry, i) => {
    const ran = Number.isFinite(entry.at);
    const at = ran ? entry.at : end;
    const next = entries[i + 1]?.at;
    end = Math.max(at + 1, next ?? (ran ? at + entry.ms : at + 1000));
    return `${i + 1}\n${timecode(at)} --> ${timecode(end)}\n${escapeText(ran ? entry.text : `Didn't run: ${entry.text}`)}\n\n`;
  });
  return "WEBVTT\n\n" + cues.join("");
}
