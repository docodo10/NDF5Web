"use client";

/**
 * One message, as it was written. In the demonstration this is where a
 * "sent" message is read, its code included; on a real server the record
 * holds the same text with the code masked.
 */
import type { MailItem } from "@/access/contract";
import { Badge, CopyButton, Fact, type Tone } from "@/components/access/kit";
import { ModalShell } from "@/components/dialog-kit";
import { Button } from "@/components/ui";
import { formatInstant, MAIL_KIND } from "@/lib/access/texts";
import { LANGS, localized, t } from "@/lib/i18n";

export const MAIL_STATUS: Record<MailItem["status"], string> = localized({
  sent: ["Envoyé", "Sent"],
  queued: ["En cours d’envoi", "On its way"],
  failed: ["Échec de l’envoi", "Sending failed"],
  demo: ["Non envoyé", "Not sent"],
});

export const MAIL_TONE: Record<MailItem["status"], Tone> = { sent: "green", queued: "blue", failed: "red", demo: "neutral" };

/** What each status means, in one sentence. "Sent" is as far as the room can tell: the mail service took it. */
export const MAIL_STATUS_HINT: Record<MailItem["status"], string> = localized({
  sent: ["Remis au service de courriel.", "Handed to the mail service."],
  queued: ["En route vers le service de courriel.", "On its way to the mail service."],
  failed: ["Le service de courriel l’a refusé ou n’a pas répondu : la personne ne l’a pas reçu.", "The mail service refused it or did not answer: the person did not receive it."],
  demo: ["Consigné seulement : aucun service de courriel n’est connecté, rien n’est parti.", "Recorded only: no mail service is connected, so nothing went out."],
});

/** A code on a line of its own, when the record holds one in the clear: 6 to 10 digits, as the owner's settings allow. */
export const codeIn = (text: string): string => text.match(/^\d{6,10}$/m)?.[0] ?? "";

export function MailDialog({ mail, onClose }: { mail: MailItem; onClose: () => void }) {
  const code = codeIn(mail.text);
  return (
    <ModalShell title={mail.subject || MAIL_KIND[mail.kind]} description={MAIL_KIND[mail.kind]} width={560} onClose={onClose} footer={<Button onClick={onClose}>{t("Fermer", "Close")}</Button>}>
      <div data-mail-dialog={mail.id}>
        <dl className="rounded-[10px] border border-line px-3">
          <Fact label={t("À", "To")}>
            <span className="break-all">{mail.to}</span>
          </Fact>
          <Fact label={t("Écrit le", "Written")}>
            <time dateTime={mail.at}>{formatInstant(mail.at)}</time>
          </Fact>
          <Fact label={t("Langue", "Language")}>{LANGS.find((l) => l.id === mail.lang)?.label ?? mail.lang}</Fact>
          <Fact label={t("État", "Status")}>
            <Badge tone={MAIL_TONE[mail.status]}>{MAIL_STATUS[mail.status]}</Badge>
          </Fact>
        </dl>
        <p data-mail-status-hint className="mt-2 text-[12.5px] leading-[18px] text-neutral-500">
          {MAIL_STATUS_HINT[mail.status]}
        </p>
        {mail.status === "failed" && mail.error && (
          <p data-mail-error className="mt-2 break-words rounded-lg border border-red-200 bg-red-50 px-3 py-2 font-mono text-[12px] leading-[18px] text-red-900">
            {mail.error}
          </p>
        )}

        <div className="mb-1.5 mt-4 flex items-center justify-between gap-3">
          <p className="text-[12.5px] font-medium text-neutral-700">{t("Le message, tel qu’il a été écrit", "The message, as it was written")}</p>
          {code && <CopyButton text={code} label={t("Copier le code", "Copy the code")} />}
        </div>
        <pre data-mail-text className="whitespace-pre-wrap break-words rounded-[10px] border border-line bg-subtle px-3.5 py-3 font-sans text-[13px] leading-5 text-ink">
          {mail.text}
        </pre>
      </div>
    </ModalShell>
  );
}
