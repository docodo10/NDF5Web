"use client";

/**
 * The demonstration's mailbox: what the server in the page would have
 * emailed, newest first, each message as it was written. Nothing in it went
 * to anyone. A code can be copied; a link back into the page is followed
 * inside the page, never as a link to the outside.
 */
import clsx from "clsx";
import { ChevronDown, CornerDownRight, Mail, X } from "lucide-react";
import { useState } from "react";
import type { MailItem } from "@/access/contract";
import { Banner, CopyButton, Loading, When } from "@/components/access/kit";
import { EmptyState, IconButton } from "@/components/ui";
import type { Loaded } from "@/lib/access/provider";
import { errorText } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import { readMailText } from "./mail";
import { Retry, TALL_ON_PHONE } from "./parts";

function Message({ item, open, fresh, onToggle, onFollow }: { item: MailItem; open: boolean; fresh: boolean; onToggle: () => void; onFollow: (hash: string) => void }) {
  return (
    <li data-mail={item.id} data-mail-kind={item.kind} data-mail-to={item.to} data-mail-new={fresh || undefined} className="border-t border-hair first:border-t-0">
      <button type="button" aria-expanded={open} aria-controls={`mail-${item.id}`} onClick={onToggle} className="flex w-full items-start gap-2.5 px-4 py-3 text-left transition-colors duration-150 hover:bg-subtle">
        <span aria-hidden className={clsx("mt-[7px] size-2 shrink-0 rounded-full", fresh ? "bg-ink" : "bg-neutral-200")} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate text-[12px] text-neutral-500">
              {t("À", "To")} <span className="font-medium text-neutral-700">{item.to}</span>
              {/* What the owner is told is in the same mailbox: said, so that it is not taken for a message to the visitor. */}
              {item.kind.startsWith("owner.") && <> · {t("le propriétaire", "the owner")}</>}
            </span>
            <span className="shrink-0 text-[11.5px] text-neutral-500">
              <When iso={item.at} />
            </span>
          </span>
          <span className={clsx("mt-0.5 block break-words text-[13px] text-ink", fresh ? "font-semibold" : "font-medium")}>
            {fresh && <span className="sr-only">{t("Nouveau : ", "New: ")}</span>}
            {item.subject}
          </span>
        </span>
        <ChevronDown aria-hidden className={clsx("mt-1 size-4 shrink-0 text-neutral-400 transition-transform duration-150", open && "rotate-180")} strokeWidth={1.75} />
      </button>
      {open && (
        <div id={`mail-${item.id}`} data-mail-text className="pb-4 pl-[34px] pr-4 text-[13px] leading-[19px] text-neutral-800">
          {readMailText(item.text).map((line, i) =>
            line.kind === "code" ? (
              <div key={i} className="my-1 flex flex-wrap items-center gap-x-3 gap-y-2">
                <span data-mail-code className="select-all font-mono text-[22px] font-semibold leading-8 tracking-[0.16em] text-ink">
                  {line.code}
                </span>
                <span className={TALL_ON_PHONE}>
                  <CopyButton text={line.code} label={t("Copier le code", "Copy the code")} />
                </span>
              </div>
            ) : (
              // A line is shown as it was written. A link in it becomes a button of its own under the words that lead to it, large enough for a finger.
              <div key={i} className="min-h-[19px]">
                {line.parts.some((part) => part.kind === "text" && part.text.trim()) && <p className="whitespace-pre-wrap break-words">{line.parts.map((part) => (part.kind === "text" ? part.text : "")).join("").trimEnd()}</p>}
                {line.parts.map(
                  (part, j) =>
                    part.kind === "link" && (
                      <button key={j} type="button" data-mail-link={part.hash} onClick={() => onFollow(part.hash)} className="mt-1 flex min-h-9 w-full items-center gap-2 rounded-lg border border-line bg-white px-2.5 py-1.5 text-left text-[12.5px] font-medium leading-[17px] text-ink shadow-xs transition-colors duration-150 hover:bg-subtle active:bg-fill">
                        <CornerDownRight aria-hidden className="size-4 shrink-0 text-neutral-400" strokeWidth={1.75} />
                        <span className="min-w-0 break-all">{part.text}</span>
                      </button>
                    ),
                )}
              </div>
            ),
          )}
        </div>
      )}
    </li>
  );
}

export function MailboxPanel({ mail, fresh, onClose, onFollow }: { mail: Loaded<MailItem[]>; /** The messages that arrived since the mailbox was last looked at. */ fresh: Set<string>; onClose: () => void; onFollow: (hash: string) => void }) {
  // The newest message is the one a person came for: it is open, and so are the few that arrived with it. The others open when asked.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const list = mail.data;
  const opened = (item: MailItem, at: number) => toggled[item.id] ?? (at === 0 || (at < 3 && fresh.has(item.id)));
  return (
    <>
      <div className="flex items-start justify-between gap-3 border-b border-hair px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-[14px] font-semibold text-ink">{t("Boîte de courriels", "Mailbox")}</h2>
          <p className="mt-0.5 text-[12px] leading-[17px] text-neutral-500">{t("Ce que la démonstration aurait envoyé par courriel. Rien n’est parti vers qui que ce soit.", "What the demonstration would have emailed. Nothing went to anyone.")}</p>
        </div>
        <IconButton icon={X} label={t("Fermer la boîte de courriels", "Close the mailbox")} variant="ghost" size="sm" onClick={onClose} className="-mr-1.5 max-sm:size-9" />
      </div>
      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto" data-mail-list>
        {list === undefined ? (
          mail.error ? (
            <div className="p-4">
              <Banner tone="error" action={<Retry onClick={() => void mail.reload()} />}>
                {errorText(mail.error)}
              </Banner>
            </div>
          ) : (
            <Loading />
          )
        ) : list.length === 0 ? (
          <EmptyState icon={Mail} title={t("Aucun message pour l’instant", "No messages yet")} hint={t("Les codes et les nouvelles d’une demande ou d’une licence apparaissent ici, au lieu de partir par courriel.", "Codes, and news of a request or a license, appear here instead of going out by email.")} />
        ) : (
          <ol aria-label={t("Messages, du plus récent au plus ancien", "Messages, newest first")}>
            {list.map((item, i) => (
              <Message key={item.id} item={item} open={opened(item, i)} fresh={fresh.has(item.id)} onToggle={() => setToggled((s) => ({ ...s, [item.id]: !opened(item, i) }))} onFollow={onFollow} />
            ))}
          </ol>
        )}
      </div>
    </>
  );
}
