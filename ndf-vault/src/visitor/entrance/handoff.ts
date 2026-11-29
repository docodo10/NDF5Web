/**
 * The address a sign-in should start with, when the page before it knows
 * which one it is: an approved request says which address its license was
 * issued to. Kept for one use, and never beyond this visit.
 */
let held = "";

export const rememberEmail = (email: string): void => {
  held = email;
};

/** Reads the address, and forgets it. */
export function takeEmail(): string {
  const email = held;
  held = "";
  return email;
}
