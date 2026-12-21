/**
 * Addresses made to be thrown away. A request or a license key is never given to one:
 * nobody can be reached there a day later, and nothing says who held it.
 * Kept apart from the scoring rules: the list is large, and only the server's checks need it.
 */
import { emailDomain } from "./check";
import { DISPOSABLE_LIST } from "./disposable-domains";

let domains: Set<string> | null = null;

/** True when the address is at a throwaway service, or at one of its subdomains. */
export function isDisposable(email: string): boolean {
  domains ??= new Set(DISPOSABLE_LIST.split("\n"));
  const parts = emailDomain(email).split(".");
  for (let i = 0; i < parts.length - 1; i++) if (domains.has(parts.slice(i).join("."))) return true;
  return false;
}
