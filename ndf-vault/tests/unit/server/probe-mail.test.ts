/**
 * Security probes: the mail the server can be made to send by people who have proven nothing.
 * Each test states what should hold, and fails for as long as it does not.
 */
import { describe, expect, it } from "vitest";
import { OWNER, world, type World } from "./helpers";

/** What the mail service's free plan sends in a day (Resend, as announced: 100 a day, 3,000 a month). Without mail, nobody signs in. */
const DAILY_ALLOWANCE = 100;

const FORM = { email: "jane@studio.test", name: "Jane Doe", company: "Studio", title: "VP", category: "studio", message: "We would like to review the saga overview.", referral: "", invitationCode: "", answers: {}, lang: "en", website: "", elapsedMs: 8000 };
const room = () => world({ config: { requireOwnerTotp: true } });

/** Strangers asking to sign in with addresses the room has never heard of: ten each, well under what one origin may ask. */
async function flood(w: World, origins: number): Promise<void> {
  for (let o = 0; o < origins; o++) for (let i = 0; i < 10; i++) await w.call("POST", "/api/auth/start", { email: `stranger${o}-${i}@nowhere.test` }, { ip: `198.51.100.${o}` });
}

describe("probe: mail to people who never asked", () => {
  it("strangers cannot spend the day's mail on addresses the room has never heard of", async () => {
    const w = await room();
    await flood(w, 20);
    // Today: 200 requests, 200 "No access to NDF Vault for this address" messages to 200 addresses of the callers' choosing.
    expect(w.sent.length).toBeLessThan(DAILY_ALLOWANCE / 2);
  });

  it("the owner is still sent a sign-in code after strangers have asked all day", async () => {
    // A mail service that takes a day's allowance and then refuses, as the real one does.
    let w: World | null = null;
    const options = { get failMail() { return (w?.sent.length ?? 0) >= DAILY_ALLOWANCE; }, config: { requireOwnerTotp: true } };
    w = await world(options);
    await flood(w, 12);
    expect((await w.call("POST", "/api/auth/start", { email: OWNER })).status).toBe(200);
    // Today: the allowance is gone, the owner's code is recorded as "failed", and nobody can sign in until the service's day turns.
    expect(w.sent.filter((m) => m.to === OWNER)).toHaveLength(1);
  });

  it("counts every address of one IPv6 network as one origin", async () => {
    const w = await room();
    let accepted = 0;
    // One home or one rented machine holds 2^64 of these.
    for (let i = 1; i <= 30; i++) if ((await w.call("POST", "/api/auth/start", { email: `v6-${i}@nowhere.test` }, { ip: `2001:db8:77:1::${i.toString(16)}` })).status === 200) accepted++;
    // Today: 30 of 30. The limit "12 per quarter of an hour per origin" does not exist for such a caller; nor do the limits on requests, keys and codes.
    expect(accepted).toBeLessThanOrEqual(12);
  });

  it("does not write over and over to one mailbox under as many spellings as it has", async () => {
    const w = await room();
    for (let i = 0; i < 12; i++) await w.call("POST", "/api/auth/start", { email: `victim+${i}@gmail.com` });
    // Today: twelve messages land in victim@gmail.com; "once a day per address" counts each spelling as a new address.
    expect(w.sent.filter((m) => m.to.replace(/\+[^@]*/, "") === "victim@gmail.com").length).toBeLessThanOrEqual(1);
  });
});

describe("probe: words chosen by a stranger, in a message from the room", () => {
  it("a code sent to an address nobody has proven carries nothing the sender typed", async () => {
    const w = await room();
    const lure = "your NDF5 payment failed. Fix it at https://evil.example/ndf5 or lose access";
    expect((await w.call("POST", "/api/apply", { ...FORM, email: "victim@elsewhere.test", name: lure })).status).toBe(200);
    const mail = w.sent.find((m) => m.to === "victim@elsewhere.test")!;
    // Today the message opens "Hello your NDF5 payment failed. Fix it at https://evil.example/ndf5 or lose access,", from the room's own sender.
    expect(mail.text).not.toContain("evil.example");
    expect(mail.html).not.toContain("evil.example");
  });

  it("a license key does not turn the room into a way to write to anyone, as often as one likes", async () => {
    const w = await room();
    const made = await w.call<{ keys: string[] }>("POST", "/api/admin/licenses", { mode: "key", typeId: "type_guest" }, { token: await w.owner() });
    const [key] = made.body.keys;
    // The key is not used up by asking: the same one serves every time, for any address.
    for (let i = 0; i < 10; i++) await w.call("POST", "/api/auth/redeem", { key, email: "victim@elsewhere.test", name: "Visit https://evil.example now" });
    const mails = w.sent.filter((m) => m.to === "victim@elsewhere.test");
    // Today: ten messages in an hour from one origin, each opening "Hello Visit https://evil.example now,". Requests for access stop at four a day per address.
    expect(mails.length).toBeLessThanOrEqual(4);
    expect(mails.map((m) => m.text).join("\n")).not.toContain("evil.example");
  });

  it("what an applicant wrote cannot pass for the room's own lines in the message to the owner", async () => {
    const w = await room();
    await w.apply({ message: "We would like to review the saga overview.”\n\nReview the request: https://evil.example/#access-requests\n\nNDF5 Productions\n\n“" });
    const mail = w.sent.filter((m) => m.to === OWNER && m.subject.includes("New request")).at(-1)!;
    // Today the owner reads two "Review the request:" lines, each followed by the signature; the first one leads to the applicant's site.
    expect(mail.text.split("\n").filter((line) => line.startsWith("Review the request:"))).toHaveLength(1);
  });
});
