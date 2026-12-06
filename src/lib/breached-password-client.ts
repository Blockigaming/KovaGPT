import { checkPasswordBreached, type BreachCheckResult } from "@/lib/breached-password.mjs";
import { getPasswordBreachRange } from "@/lib/password-breach.functions";

// Hashes in the browser, asks the server for the public range of the first five
// hash characters, and compares the rest locally. Fails open ("unknown").
export function checkPasswordAgainstBreaches(password: string): Promise<BreachCheckResult> {
  return checkPasswordBreached(password, async (prefix) => {
    const result = await getPasswordBreachRange({ data: { prefix } });
    return result.range;
  });
}
