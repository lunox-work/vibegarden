// Which of a change's lines say that who gets in, or who may see, read or
// change something, is another now: the ones a person should meet first
// (docs/specs/2027-01-01-logic-for-all-design.md). Told by the words the
// readers write (change-rules.mjs, change-backend.mjs, change-access.mjs,
// change-sql.mjs), which test/change-who.test.mjs takes from the readers
// themselves. Missing one only leaves it among the others
const CHECKED = /(?:^|[\s“])(?:sign-in|checked|lets in|shown to|sign-in asked first”)(?:, for [^:]+)?$/i;
// Rules of a database: a policy, and what goes round it
const MAY = /(?:^|: |: new rule for |: rule for )who (?:can|may) /i, ROUND = /: access rules? |: permission to .+ (?:given to|taken from) |^View .+ whatever the access rules say$|^View .+ only what the access rules let them read$/;
// A route that answers "sign in first" or "not allowed" where it didn't, or no longer
const ANSWERS = /: changed\b.*\((?:401|403)\)/;
const NEW_TABLE = /^(.+): new table$/;

// The names of the tables a change makes: its first rules let nobody in who
// was kept out before
const madeIn = (rules) => new Set(rules.map((rule) => NEW_TABLE.exec(rule.name ?? "")?.[1]).filter(Boolean));
export function saysWho({ name, before = null, after = null }, made = new Set()) {
  if (made.has(/^([^:]+):/.exec(name ?? "")?.[1])) return false;
  // A check that is new with the code it stands in has no side before
  return (before !== null && after !== null && CHECKED.test(name)) || MAY.test(name) || ROUND.test(name) || ANSWERS.test(name);
}
// The lines with those marked and first
export function whoFirst(rules, lines = rules) {
  const made = madeIn(rules), marked = lines.map((line) => (saysWho(line, made) ? { ...line, access: true } : line));
  return [...marked.filter((line) => line.access), ...marked.filter((line) => !line.access)];
}
