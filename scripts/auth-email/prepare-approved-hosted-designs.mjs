// Offline only: no provider credentials, HTTP request, deployment or email send.
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  APPROVED_HOSTED_EMAIL_SLUGS,
  styleApprovedHostedEmail,
} from "../../src/lib/kova-approved-customer-email-style.mjs";

const [input, output, ...extra] = process.argv.slice(2);
if (!input || !output || extra.length || resolve(input) === resolve(output))
  throw new Error(
    "Usage: node scripts/auth-email/prepare-approved-hosted-designs.mjs input.json output.json",
  );
const records = JSON.parse(await readFile(input, "utf8"));
if (
  !Array.isArray(records) ||
  records.length !== APPROVED_HOSTED_EMAIL_SLUGS.length ||
  new Set(records.map((record) => record?.slug)).size !== records.length ||
  !records.every(
    (record) =>
      APPROVED_HOSTED_EMAIL_SLUGS.includes(record?.slug) && typeof record.subject === "string",
  )
)
  throw new Error(
    "Expected exactly the seven approved hosted templates with slug, subject, and HTML.",
  );
const prepared = records.map((record) => ({
  ...record,
  html: styleApprovedHostedEmail(record.slug, record.html),
}));
await writeFile(output, JSON.stringify(prepared, null, 2) + "\n", { flag: "wx", mode: 0o600 });
console.log("Prepared seven hosted email templates offline. No configuration changed.");
