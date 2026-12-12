// npm run lunox: npm run lab with the Dev panel on (VIBEGARDEN_DEVTOOLS=1).
// Takes the same arguments: npm run lunox -- reset, -- at 12, …
process.env.VIBEGARDEN_DEVTOOLS = "1";
await import("./lab.mjs");
