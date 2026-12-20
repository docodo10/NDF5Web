/**
 * Sending mail from the server, through Resend's API.
 *
 * The access server only knows a `Mailer`: something that sends one message
 * or throws. Another mail service is another file like this one.
 */
import type { Mailer } from "../src/server/mail";

/** `from` is the address messages come from, on a domain the mail service was told about: "vault@example.com". */
export function resendMailer(apiKey: string, from: string, send: typeof fetch = fetch): Mailer {
  return {
    name: "resend",
    async send(mail) {
      const response = await send("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({
          // A name with anything odd in it must not be able to change who the message says it is from.
          from: `${mail.fromName.replace(/[<>"\r\n]/g, "").trim() || "NDF Vault"} <${from}>`,
          to: [mail.to],
          subject: mail.subject,
          text: mail.text,
          html: mail.html,
          ...(mail.replyTo && { reply_to: mail.replyTo }),
        }),
      });
      if (!response.ok) throw new Error(`mail service answered ${response.status}`);
    },
  };
}
