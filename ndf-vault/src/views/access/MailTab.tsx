"use client";

/**
 * Mail: every message the room wrote, whether or not it could be sent.
 * In the demonstration nothing leaves the browser, so this is where a
 * "sent" message is read, its code included. On a real server it is the
 * record of what went out, with codes masked.
 */
import { Mail, RefreshCw } from "lucide-react";
import { useState } from "react";
import type { MailItem } from "@/access/contract";
import { Badge, Banner, When } from "@/components/access/kit";
import { SearchField } from "@/components/files/Explorer";
import { EmptyState, IconButton } from "@/components/ui";
import { useAccess, useLoad, useOwnerApi } from "@/lib/access/provider";
import { MAIL_KIND } from "@/lib/access/texts";
import { count } from "@/lib/format";
import { t } from "@/lib/i18n";
import { fold } from "@/lib/search";
import type { TabProps } from "./AccessView";
import { MAIL_STATUS, MAIL_STATUS_HINT, MAIL_TONE, MailDialog } from "./records/MailDialog";
import { LoadBlock, Panel, TabIntro, TableFrame, TD, TH, TR, useFocusOnce } from "./records/parts";

export function MailTab({ focusId }: TabProps) {
  const api = useOwnerApi();
  const { mode } = useAccess();
  const mail = useLoad(() => api.admin.mail.list(), []);
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  // Another tab sent the owner here for one message: it opens on arrival.
  useFocusOnce(focusId, mail.data, (list, id) => list.some((m) => m.id === id) && setOpenId(id));
  const open = mail.data?.find((m) => m.id === openId) ?? null;

  return (
    <div data-mail-tab>
      <TabIntro
        title={t("Courriels", "Mail")}
        actions={
          <>
            <SearchField value={query} onChange={setQuery} placeholder={t("Adresse, objet ou genre", "Address, subject or kind")} />
            <IconButton icon={RefreshCw} label={t("Actualiser", "Refresh")} data-mail-refresh disabled={mail.loading} onClick={() => void mail.reload()} />
          </>
        }
      >
        {t(
          "Tous les messages que la salle écrit : codes, décisions, rappels, et ce qui vous est adressé. Les 200 plus récents, conservés trois mois.",
          "Every message the room writes: codes, decisions, reminders, and what is addressed to you. The 200 most recent, kept for three months.",
        )}
      </TabIntro>

      {mode === "demo" && (
        <div className="mb-3" data-mail-demo>
          <Banner tone="info" title={t("Rien de ce qui figure ici n’a été envoyé à qui que ce soit", "Nothing listed here was sent to anyone")}>
            {t("Dans cette démonstration, les messages sont seulement consignés, codes compris : c’est ici qu’ils se lisent.", "In this demonstration messages are only recorded, codes included: this is where they are read.")}
          </Banner>
        </div>
      )}
      <p className="mb-4 text-[12.5px] text-neutral-500" data-mail-masking>
        {mode === "demo"
          ? t("Sur un vrai serveur, les codes sont masqués dans ce registre.", "On a real server, codes are masked in this record.")
          : t("Les codes sont masqués dans ce registre : un code ne se lit que dans le courriel lui-même.", "Codes are masked in this record: a code can only be read in the email itself.")}
      </p>

      <LoadBlock state={mail}>{(list) => <Messages mail={list} query={query} onOpen={setOpenId} />}</LoadBlock>

      {open && <MailDialog mail={open} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function Messages({ mail, query, onOpen }: { mail: MailItem[]; query: string; onOpen: (id: string) => void }) {
  // Filtered by what is on screen: the kinds are named in the language of the interface.
  const needle = fold(query.trim());
  const shown = needle ? mail.filter((m) => fold(`${m.to} ${m.subject} ${MAIL_KIND[m.kind]}`).includes(needle)) : mail;

  if (mail.length === 0) {
    return (
      <Panel>
        <EmptyState icon={Mail} title={t("Aucun message pour l’instant", "No messages yet")} hint={t("Les codes, les décisions et les rappels que la salle écrit seront consignés ici.", "The codes, decisions and reminders the room writes will be recorded here.")} />
      </Panel>
    );
  }
  if (shown.length === 0) {
    return (
      <Panel>
        <EmptyState icon={Mail} title={t("Aucun message ne correspond", "No message matches")} hint={t("Essayez une autre adresse ou un autre mot de l’objet.", "Try another address or another word of the subject.")} />
      </Panel>
    );
  }

  return (
    <>
      <TableFrame label={t("Messages", "Messages")}>
        <thead>
          <tr className="bg-subtle">
            <th scope="col" className={`${TH} hidden w-[236px] pl-4 @min-[760px]:table-cell`}>
              {t("À", "To")}
            </th>
            <th scope="col" className={`${TH} hidden w-[214px] @min-[980px]:table-cell`}>
              {t("Genre", "Kind")}
            </th>
            <th scope="col" className={`${TH} pl-4 @min-[760px]:pl-3`}>
              {t("Objet", "Subject")}
            </th>
            <th scope="col" className={`${TH} hidden w-[112px] @min-[560px]:table-cell`}>
              {t("Quand", "When")}
            </th>
            <th scope="col" className={`${TH} w-[128px] pr-4`}>
              {t("État", "Status")}
            </th>
          </tr>
        </thead>
        <tbody>
          {shown.map((m) => (
            <tr key={m.id} data-mail={m.id} data-kind={m.kind} data-to={m.to} data-status={m.status} onClick={() => onOpen(m.id)} className={`${TR} cursor-pointer hover:bg-subtle/70`}>
              <td className={`${TD} hidden truncate pl-4 @min-[760px]:table-cell`} title={m.to}>
                {m.to}
              </td>
              <td className={`${TD} hidden truncate @min-[980px]:table-cell`} title={MAIL_KIND[m.kind]}>
                {MAIL_KIND[m.kind]}
              </td>
              <td className={`${TD} pl-4 @min-[760px]:pl-3`}>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpen(m.id);
                  }}
                  title={m.subject}
                  className="line-clamp-2 block max-w-full break-words text-left text-[13.5px] font-medium text-ink underline-offset-2 hover:underline @min-[560px]:line-clamp-1"
                >
                  {m.subject || MAIL_KIND[m.kind]}
                </button>
                {m.status === "failed" && m.error && (
                  <p data-mail-error title={m.error} className="truncate text-[12px] text-red-700">
                    {m.error}
                  </p>
                )}
                {/* On a narrow screen the columns are gone: who it was for and what it was are said here. */}
                <p className="truncate text-[12.5px] text-neutral-500 @min-[760px]:hidden">{m.to}</p>
                <p className="truncate text-[12px] text-neutral-500 @min-[980px]:hidden">
                  {MAIL_KIND[m.kind]}
                  <span className="@min-[560px]:hidden">
                    {" · "}
                    <When iso={m.at} />
                  </span>
                </p>
              </td>
              <td className={`${TD} hidden @min-[560px]:table-cell`}>
                <When iso={m.at} />
              </td>
              <td className={`${TD} pr-4`}>
                <Badge tone={MAIL_TONE[m.status]} title={m.status === "failed" && m.error ? `${MAIL_STATUS_HINT.failed} ${m.error}` : MAIL_STATUS_HINT[m.status]}>
                  {MAIL_STATUS[m.status]}
                </Badge>
              </td>
            </tr>
          ))}
        </tbody>
      </TableFrame>
      <p className="mt-3 text-[12.5px] text-neutral-500" data-mail-count>
        {shown.length === mail.length ? t(count(mail.length, "message"), count(mail.length, "message")) : t(`${shown.length} sur ${count(mail.length, "message")}`, `${shown.length} of ${count(mail.length, "message")}`)}
      </p>
    </>
  );
}
