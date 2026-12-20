"use client";

import clsx from "clsx";
import { ChevronDown } from "lucide-react";
import { memo, useState } from "react";
import type { AccessSettings, Bi, Lang, MailKind } from "@/access/contract";
import { Badge, Banner, BiField } from "@/components/access/kit";
import { INPUT } from "@/components/dialog-kit";
import { Button } from "@/components/ui";
import { MAIL_KIND } from "@/lib/access/texts";
import { getLang, LANGS, t } from "@/lib/i18n";
import { formatDay, tr } from "@/server/lang";
import { renderMail, type MailData } from "@/server/mail";
import { CUSTOM_MAIL } from "@/server/settings";
import type { TabProps } from "../AccessView";
import { MAX } from "./model";
import { Box, Field, fieldId, Group, InkBadge, Line, Panel, Segmented, Select, Stack, Switch, useProblemsUnder } from "./parts";

type Mail = AccessSettings["mail"];

/** Whether messages really leave: in the demonstration never, on a server only with a mail service connected. */
export type Sending = "demo" | "on" | "off" | "unknown";

const EMPTY: Bi = { en: "", fr: "" };

/** The emails: who they come from, what the owner is told, and the owner's own wording of the messages guests receive. */
export const MailSection = memo(function MailSection({ value, onChange, settings, sending, ownerEmail, go }: { value: Mail; onChange: (next: Mail) => void; settings: AccessSettings; sending: Sending; ownerEmail: string; go: TabProps["go"] }) {
  const set = <K extends keyof Mail>(key: K, next: Mail[K]) => onChange({ ...value, [key]: next });
  const fromName = t("Nom de l’expéditeur", "Sender name");
  const replyTo = t("Adresse de réponse", "Replies go to");
  const requests = t("Nouvelles demandes", "New requests");
  const questions = t("Questions des invités", "Guests’ questions");
  const alerts = t("Alertes de sécurité", "Security alerts");
  const digest = t("Résumé périodique", "Regular summary");
  const language = t("Votre langue", "Your language");
  return (
    <Group
      id="mail"
      title={t("Courriels", "Emails")}
      lead={t("Les messages que le Coffre écrit : ceux que reçoivent les invités, et ceux qui vous préviennent.", "The messages the Vault writes: the ones guests receive, and the ones that keep you informed.")}
      notice={
        sending === "demo" ? (
          <div data-mail-notice="demo">
            <Banner
              tone="info"
              action={
                <Button size="sm" onClick={() => go("mail")}>
                  {t("Ouvrir « Courriels »", "Open “Mail”")}
                </Button>
              }
            >
              {t("Dans la démonstration, aucun courriel ne quitte ce navigateur : chaque message s’affiche sous « Courriels » au lieu d’être envoyé.", "In the demonstration no email leaves this browser: each message is shown under “Mail” instead of being sent.")}
            </Banner>
          </div>
        ) : sending === "off" ? (
          <div data-mail-notice="off">
            <Banner tone="warn" title={t("Aucun service de courriel n’est connecté", "No mail service is connected")}>
              {t("Les messages sont écrits et consignés sous « Courriels », mais personne ne les reçoit.", "Messages are written and recorded under “Mail”, but nobody receives them.")}
            </Banner>
          </div>
        ) : undefined
      }
    >
      <Panel title={t("De la part de qui", "Who they come from")} description={t("Ce que les destinataires voient autour de chaque message.", "What recipients see around every message.")}>
        <Box>
          <Line path="mail.fromName" htmlFor={fieldId("mail.fromName")} label={fromName} hint={t("Le nom affiché comme expéditeur.", "The name shown as the sender.")}>
            <input id={fieldId("mail.fromName")} value={value.fromName} onChange={(e) => set("fromName", e.target.value)} maxLength={MAX.fromName} className={clsx(INPUT, "!w-56 max-w-full")} />
          </Line>
          <Line
            path="mail.replyTo"
            htmlFor={fieldId("mail.replyTo")}
            label={replyTo}
            hint={t("Là où arrive la réponse d’un invité à un message. Laissée vide, les réponses vont à l’adresse d’envoi.", "Where a guest’s reply to a message arrives. Left empty, replies go to the address the messages are sent from.")}
          >
            <input id={fieldId("mail.replyTo")} type="email" value={value.replyTo} onChange={(e) => set("replyTo", e.target.value)} maxLength={254} autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder={t("aucune", "none")} className={clsx(INPUT, "!w-64 max-w-full")} />
          </Line>
          <Stack path="mail.signature">
            <BiField id={fieldId("mail.signature")} label={t("Signature", "Signature")} hint={t("Les dernières lignes de chaque message.", "The last lines of every message.")} value={value.signature} onChange={(next) => set("signature", next)} rows={2} maxLength={MAX.signature} />
          </Stack>
        </Box>
      </Panel>

      <Panel
        title={t("Ce dont vous êtes prévenu", "What you are told")}
        description={
          ownerEmail
            ? t(`Envoyé à ${ownerEmail}, l’adresse du propriétaire. Tout reste visible dans la console, prévenu ou non.`, `Sent to ${ownerEmail}, the owner’s address. Everything stays visible in the console, told or not.`)
            : t("Envoyé à l’adresse du propriétaire. Tout reste visible dans la console, prévenu ou non.", "Sent to the owner’s address. Everything stays visible in the console, told or not.")
        }
      >
        <Box>
          <Line path="mail.notifyApplications" htmlFor={fieldId("mail.notifyApplications")} label={requests} hint={t("Un message quand une demande entre dans la file, et quand un demandeur répond à votre question.", "A message when a request enters the queue, and when an applicant answers your question.")}>
            <Select id={fieldId("mail.notifyApplications")} value={value.notifyApplications} onChange={(e) => set("notifyApplications", e.target.value as Mail["notifyApplications"])}>
              <option value="all">{t("Toutes les demandes", "Every request")}</option>
              <option value="high">{t("Les demandes prioritaires seulement", "Only the high ones")}</option>
              <option value="none">{t("Aucune", "None")}</option>
            </Select>
          </Line>
          <Line path="mail.notifyQuestions" htmlFor={fieldId("mail.notifyQuestions")} label={questions} hint={t("Un message quand un invité pose une question, ou demande plus de temps, depuis l’espace documentaire.", "A message when a guest asks a question, or asks for more time, from inside the room.")}>
            <Switch id={fieldId("mail.notifyQuestions")} on={value.notifyQuestions} onChange={(on) => set("notifyQuestions", on)} label={questions} />
          </Line>
          <Line
            path="mail.notifyAlerts"
            htmlFor={fieldId("mail.notifyAlerts")}
            label={alerts}
            hint={t(
              "Un message quand quelque chose d’inhabituel se produit, au plus un toutes les six heures pour une même chose. Les alertes sont inscrites au journal dans tous les cas.",
              "A message when something unusual happens, at most one every six hours for the same thing. Alerts are written to the log either way.",
            )}
          >
            <Switch id={fieldId("mail.notifyAlerts")} on={value.notifyAlerts} onChange={(on) => set("notifyAlerts", on)} label={alerts} />
          </Line>
          <Line path="mail.digest" label={digest} hint={t("Ce qui demande votre attention, réuni en un seul message. Rien n’est envoyé quand rien ne le demande.", "What needs your attention, gathered in one message. Nothing is sent when nothing does.")}>
            <Segmented
              name={fieldId("mail.digest")}
              label={digest}
              value={value.digest}
              onChange={(next) => set("digest", next)}
              options={[
                { id: "daily", label: t("Chaque jour", "Daily") },
                { id: "weekly", label: t("Chaque semaine", "Weekly") },
                { id: "off", label: t("Jamais", "Never") },
              ]}
            />
          </Line>
          <Line path="mail.ownerLang" label={language} hint={t("La langue des messages que vous recevez, et de ce que l’IA écrit pour vous.", "The language of the messages you receive, and of what the AI writes for you.")}>
            <Segmented name={fieldId("mail.ownerLang")} label={language} value={value.ownerLang} onChange={(next) => set("ownerLang", next)} options={LANGS.map((l) => ({ id: l.id, label: l.label }))} />
          </Line>
        </Box>
      </Panel>

      <Panel
        title={t("Messages aux invités", "Messages to guests")}
        description={t(
          "Chaque message a une rédaction intégrée. Vous pouvez y mettre votre propre objet et vos premières lignes ; le reste du message (les détails, le lien, votre signature) ne change pas.",
          "Each message has a built-in wording. You can put your own subject and opening lines in its place; the rest of the message (the details, the link, your signature) does not change.",
        )}
      >
        <ul className="space-y-2" aria-label={t("Messages aux invités", "Messages to guests")}>
          {CUSTOM_MAIL.map((kind) => (
            <li key={kind}>
              <Message
                kind={kind}
                value={value.custom[kind]}
                settings={settings}
                onChange={(entry) => {
                  const custom = { ...value.custom };
                  if (entry) custom[kind] = entry;
                  else delete custom[kind];
                  set("custom", custom);
                }}
              />
            </li>
          ))}
        </ul>
      </Panel>
    </Group>
  );
});

/* ----------------------------------------------------------------- Messages */

/** What the server fills in for each message. A placeholder not listed for a message is replaced by nothing. */
const FILLED: Partial<Record<MailKind, string[]>> = {
  "apply.received": ["name", "reference"],
  "apply.approved": ["name", "reference", "number", "license", "date", "days"],
  "apply.declined": ["name", "reference"],
  "apply.info": ["name", "reference"],
  "license.issued": ["name", "number", "license", "date", "days"],
  "license.expiring": ["name", "days", "date"],
  "license.expired": ["name"],
  "license.extended": ["name", "date"],
};

function placeholderText(name: string, kind: MailKind): string {
  switch (name) {
    case "name":
      return t("le nom de la personne", "the person’s name");
    case "reference":
      return t("la référence de sa demande", "the reference of their request");
    case "number":
      return t("le numéro de la licence", "the license number");
    case "license":
      return t("le nom du type de licence", "the name of the license type");
    case "date":
      return t("le jour où l’accès se termine", "the day access ends");
    default:
      return kind === "license.expiring" ? t("le nombre de jours qui restent", "the number of days left") : t("le nombre de jours d’accès", "the number of days of access");
  }
}

// Stand-ins the preview is rendered with, then turned back into the placeholders they stand for: a day and a number no real message would carry.
const A_DAY = "2099-12-31T12:00:00.000Z";
const A_COUNT = 424_242;

/** A message as the server writes it, with the placeholders left in sight where each person's details will go. */
function preview(kind: MailKind, lang: Lang, settings: AccessSettings): { subject: string; text: string } {
  const words = tr(lang, "(vos quelques mots, si vous en ajoutez)", "(your own words, if you add any)");
  const base: MailData = { name: "{name}", link: tr(lang, "(le lien)", "(the link)") };
  const access: MailData = { licenseNumber: "{number}", licenseType: "{license}", days: A_COUNT, email: tr(lang, "(son adresse)", "(their address)") };
  const data: Partial<Record<MailKind, MailData>> = {
    "apply.received": { ...base, reference: "{reference}" },
    "apply.approved": { ...base, ...access, reference: "{reference}", message: words },
    "apply.declined": { ...base, reference: "{reference}", message: words },
    "apply.info": { ...base, reference: "{reference}", message: tr(lang, "(votre question)", "(your question)") },
    "license.issued": { ...base, ...access, message: words },
    "license.expiring": { ...base, days: A_COUNT, until: A_DAY },
    "license.expired": { name: "{name}" },
    "license.extended": { ...base, until: A_DAY },
  };
  const mail = renderMail(kind, lang, data[kind] ?? base, settings);
  const back = (text: string) => text.split(formatDay(A_DAY, lang)).join("{date}").split(String(A_COUNT)).join("{days}");
  return { subject: back(mail.subject), text: back(mail.text) };
}

function Message({ kind, value, settings, onChange }: { kind: MailKind; value: { subject: Bi; intro: Bi } | undefined; settings: AccessSettings; onChange: (entry: { subject: Bi; intro: Bi } | null) => void }) {
  const base = `mail.custom.${kind}`;
  const refused = useProblemsUnder(base);
  const [opened, setOpened] = useState(false);
  const [lang, setLang] = useState<Lang>(getLang());
  const open = opened || refused;
  const entry = value ?? { subject: EMPTY, intro: EMPTY };
  const own = [entry.subject.en, entry.subject.fr, entry.intro.en, entry.intro.fr].some((text) => text.trim());
  const filled = FILLED[kind] ?? [];
  const shown = open ? preview(kind, lang, settings) : null;
  const panel = `settings-message-${kind.replace(".", "-")}`;
  return (
    <div data-message={kind} className="rounded-xl border border-line bg-white shadow-xs">
      <button type="button" aria-expanded={open} aria-controls={panel} onClick={() => setOpened(!open)} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-4 py-2 text-left">
        <span className="min-w-0 flex-1 text-[13px] font-medium text-ink">{MAIL_KIND[kind]}</span>
        {own ? <InkBadge>{t("Votre rédaction", "Your wording")}</InkBadge> : <Badge>{t("Rédaction intégrée", "Built-in wording")}</Badge>}
        <ChevronDown aria-hidden className={clsx("size-4 shrink-0 text-neutral-400 transition-transform duration-150", open && "rotate-180")} strokeWidth={1.75} />
      </button>
      {open && shown && (
        <div id={panel} className="border-t border-hair px-4 pb-4 pt-3">
          <Field path={`${base}.subject`} className="mb-4">
            <BiField id={fieldId(`${base}.subject`)} label={t("Objet", "Subject")} hint={t("Laissé vide : l’objet intégré.", "Left empty: the built-in subject.")} value={entry.subject} onChange={(subject) => onChange({ ...entry, subject })} maxLength={MAX.mailSubject} />
          </Field>
          <Field path={`${base}.intro`}>
            <BiField
              id={fieldId(`${base}.intro`)}
              label={t("Premières lignes", "Opening lines")}
              hint={t("Ce qui suit la salutation. Laissé vide : les lignes intégrées.", "What follows the greeting. Left empty: the built-in lines.")}
              value={entry.intro}
              onChange={(intro) => onChange({ ...entry, intro })}
              rows={3}
              maxLength={MAX.mailIntro}
            />
          </Field>
          <div className="mt-3 text-[12px] leading-[18px] text-neutral-500" data-placeholders>
            <p>{t("Dans votre objet et vos lignes, ceci est remplacé pour chaque personne :", "In your subject and your lines, these are replaced for each person:")}</p>
            <ul className="mt-1 space-y-0.5">
              {filled.map((name) => (
                <li key={name}>
                  <code className="rounded border border-line bg-subtle px-1 py-px font-mono text-[11.5px] text-neutral-700">{`{${name}}`}</code> {placeholderText(name, kind)}
                </li>
              ))}
            </ul>
            {(kind === "apply.approved" || kind === "license.issued") && (
              <p className="mt-1">
                {t(
                  "De {date} et {days}, un seul a une valeur dans un même message : la date quand la fin est déjà fixée, le nombre de jours quand le temps ne commence qu’à la première connexion.",
                  "Of {date} and {days}, only one has a value in any one message: the date when the end is already set, the number of days when time only starts at the first sign-in.",
                )}
              </p>
            )}
            {kind === "license.extended" && <p className="mt-1">{t("{date} est vide quand la licence n’a plus de date de fin.", "{date} is empty when the license no longer has an end date.")}</p>}
          </div>

          <div className="mt-4 rounded-[10px] border border-line bg-subtle" data-preview={lang}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
              <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-neutral-500">{t("Le message, tel qu’il part", "The message, as it goes out")}</p>
              <Segmented name={`${panel}-lang`} label={t("Langue de l’aperçu", "Language of the preview")} value={lang} onChange={setLang} options={LANGS.map((l) => ({ id: l.id, label: l.label }))} />
            </div>
            <div className="px-3 py-3 text-[13px] leading-5 text-neutral-800" lang={lang}>
              <p className="font-semibold text-ink" data-preview-subject>
                {shown.subject}
              </p>
              <p className="mt-2 whitespace-pre-wrap" data-preview-text>
                {shown.text}
              </p>
            </div>
            <p className="border-t border-line px-3 py-2 text-[12px] leading-[17px] text-neutral-500">
              {t(
                "Chaque invité le reçoit dans sa langue. Ce qui est entre accolades ou entre parenthèses est rempli pour chaque personne.",
                "Each guest receives it in their own language. What is in braces or in parentheses is filled in for each person.",
              )}
            </p>
          </div>

          {own && (
            <div className="mt-3 flex justify-end">
              <Button size="sm" onClick={() => onChange(null)}>
                {t("Revenir à la rédaction intégrée", "Go back to the built-in wording")}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
