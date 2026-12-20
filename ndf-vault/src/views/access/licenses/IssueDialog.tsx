"use client";

/**
 * Issuing a license without a request: to an address, or as keys to hand
 * out. And, after keys were made, the one time they are shown.
 */
import clsx from "clsx";
import { ChevronDown, Download, KeyRound, Mail } from "lucide-react";
import { useEffect, useState } from "react";
import type { AccessSettings, AccessTab, Lang, License, LicenseType } from "@/access/contract";
import { LIMITS } from "@/access/contract";
import { Banner, CopyButton, ErrorNote, FieldError, SELECT, TEXTAREA } from "@/components/access/kit";
import { Field, INPUT, ModalShell } from "@/components/dialog-kit";
import { Button, SegmentedTabs } from "@/components/ui";
import type { IssueInput } from "@/lib/access/client";
import { useAct, useOwnerApi } from "@/lib/access/provider";
import { durationText, errorText, fieldProblem, formatInstant, say } from "@/lib/access/texts";
import { getLang, LANGS, t } from "@/lib/i18n";
import { saveToDisk } from "@/lib/uploads";
import { termsOf, type TermsValue } from "../parts/TermsEditor";
import type { IssuedKeys } from "./keys-once";
import { MailNote, SELECT_ARROWS, TAP, TermsForm, Tick, type MailDelivery } from "./parts";
import { dayOf, termsLine } from "./words";

/** As many as the page will ask the server for in one go; the server issues them a few per request. */
const MAX_KEYS = LIMITS.keys;

export function IssueDialog({ types, settings, delivery, onClose, onIssued, onKeys, go }: {
  /** The types that can be issued: archived ones left out. */
  types: LicenseType[];
  /** For the type proposed first and whether keys are accepted. May still be loading. */
  settings: AccessSettings | undefined;
  delivery: MailDelivery;
  onClose: () => void;
  onIssued: (license: License, told: boolean) => void;
  onKeys: (keys: IssuedKeys) => void;
  go: (tab: AccessTab, focusId?: string) => void;
}) {
  const api = useOwnerApi();
  const act = useAct();
  const [mode, setMode] = useState<"email" | "key">("email");
  const [typeId, setTypeId] = useState(() => (types.find((x) => x.id === settings?.licenses.defaultTypeId) ?? types[0])?.id ?? "");
  const type = types.find((x) => x.id === typeId);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  // Null while the type is used as it is.
  const [adjusted, setAdjusted] = useState<TermsValue | null>(null);
  const [notify, setNotify] = useState(true);
  const [message, setMessage] = useState("");
  const [lang, setLang] = useState<Lang>(getLang());
  const [count, setCount] = useState(1);
  const [note, setNote] = useState("");
  const fields = act.error?.code === "invalid" ? act.error.fields : {};
  const terms = adjusted ?? (type ? termsOf(type) : null);

  const pickType = (id: string) => {
    setTypeId(id);
    // Adjustments were made to the other type: they do not carry over.
    setAdjusted(null);
  };

  const submit = async () => {
    if (!type || act.busy) return;
    const input: IssueInput =
      mode === "email"
        ? { mode, typeId: type.id, email, name, company, notify, lang, ...(notify && message.trim() ? { message } : {}), ...(adjusted ? { terms: adjusted } : {}) }
        : { mode, typeId: type.id, count, note };
    const result = await act.run(() => api.admin.licenses.issue(input));
    if (!result) return;
    if (mode === "email") onIssued(result.licenses[0], notify);
    else onKeys({ items: result.keys.map((key, i) => ({ key, number: result.licenses[i]?.number ?? "" })), typeName: type.name, at: new Date().toISOString() });
  };

  if (!types.length) {
    return (
      <ModalShell
        title={t("Émettre une licence", "Issue a license")}
        onClose={onClose}
        footer={
          <>
            <Button onClick={onClose}>{t("Fermer", "Close")}</Button>
          </>
        }
      >
        <Banner tone="warn" title={t("Il faut d’abord un type de licence", "A license type is needed first")}>
          {t("Une licence est toujours émise à partir d’un type, qui dit ce qu’elle ouvre et combien de temps elle dure. Créez-en un sous « Types », puis revenez ici.", "A license is always issued from a type, which says what it opens and how long it lasts. Create one under “Types”, then come back here.")}
        </Banner>
      </ModalShell>
    );
  }

  return (
    <ModalShell
      title={t("Émettre une licence", "Issue a license")}
      description={t("Sans passer par une demande : pour quelqu’un que vous connaissez déjà.", "Without going through a request: for someone you already know.")}
      width={600}
      onClose={onClose}
      onSubmit={() => void submit()}
      footer={
        <>
          <Button onClick={onClose}>{t("Annuler", "Cancel")}</Button>
          <Button type="submit" variant="primary" disabled={act.busy || !type} data-action="issue-submit">
            {mode === "email" ? t("Émettre la licence", "Issue the license") : count > 1 ? t(`Créer ${count} clés`, `Create ${count} keys`) : t("Créer la clé", "Create the key")}
          </Button>
        </>
      }
    >
      <div data-issue-dialog className={clsx(SELECT_ARROWS, TAP)}>
        <SegmentedTabs
          label={t("Façon d’émettre la licence", "How to issue the license")}
          value={mode}
          onChange={(next) => {
            setMode(next);
            act.clear();
          }}
          items={[
            { id: "email", label: t("À une adresse", "To an address"), icon: Mail },
            { id: "key", label: t("Sous forme de clés", "As keys"), icon: KeyRound },
          ]}
        />
        <p className="mb-4 mt-2.5 text-[12.5px] leading-[18px] text-neutral-500">
          {mode === "email"
            ? t("La personne se connecte avec cette adresse, grâce à un code reçu par courriel. Vous savez d’avance qui entre.", "The person signs in with this address, using a code sent to it by email. You know in advance who comes in.")
            : t("Une clé se remet de la main à la main. La personne qui la saisit à l’entrée, avec son nom et son adresse, devient titulaire de la licence. Chaque clé sert une fois, pour une personne.", "A key is handed over by you. Whoever types it at the entrance, with their name and address, becomes the holder of the license. Each key works once, for one person.")}
        </p>

        {mode === "key" && settings && !settings.entrance.keysEnabled && (
          <div className="mb-4">
            <Banner
              tone="warn"
              title={t("Les clés ne sont pas acceptées à l’entrée", "Keys are not accepted at the entrance")}
              action={
                <Button size="sm" onClick={() => go("settings")}>
                  {t("Réglages", "Settings")}
                </Button>
              }
            >
              {t("Vous pouvez en créer, mais personne ne pourra s’en servir tant que les clés de licence ne sont pas réactivées dans les réglages de l’entrée.", "You can create some, but nobody will be able to use them until license keys are turned back on in the entrance settings.")}
            </Banner>
          </div>
        )}

        {mode === "email" && (
          <>
            <Field label={t("Adresse courriel", "Email address")}>
              <input id="issue-email" data-autofocus value={email} onChange={(e) => setEmail(e.target.value)} inputMode="email" autoComplete="off" autoCapitalize="off" spellCheck={false} maxLength={LIMITS.email} placeholder="name@company.com" className={INPUT} />
              <FieldError>{fieldProblem(fields.email)}</FieldError>
            </Field>
            {/* `Field` drops the margin under the last of a group: here another field follows the pair. */}
            <div className="grid gap-x-4 sm:grid-cols-2 [&>label:last-child]:!mb-4">
              <Field label={t("Nom (facultatif)", "Name (optional)")}>
                <input id="issue-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" maxLength={LIMITS.name} className={INPUT} />
                <FieldError>{fieldProblem(fields.name)}</FieldError>
              </Field>
              <Field label={t("Société (facultatif)", "Company (optional)")}>
                <input id="issue-company" value={company} onChange={(e) => setCompany(e.target.value)} autoComplete="off" maxLength={LIMITS.company} className={INPUT} />
                <FieldError>{fieldProblem(fields.company)}</FieldError>
              </Field>
            </div>
          </>
        )}

        <Field label={t("Type de licence", "License type")}>
          <select id="issue-type" value={typeId} onChange={(e) => pickType(e.target.value)} className={SELECT}>
            {types.map((x) => (
              <option key={x.id} value={x.id}>
                {say(x.name)}
              </option>
            ))}
          </select>
          <FieldError>{fieldProblem(fields.typeId)}</FieldError>
        </Field>

        {terms && (
          <div className="mb-4 rounded-[10px] border border-line bg-subtle px-3 py-2.5" data-issue-summary>
            <p className="text-[13px] font-medium text-ink">{termsLine(terms)}</p>
            <p className="mt-0.5 text-[12.5px] leading-[18px] text-neutral-600">
              {durationText(terms.durationDays, terms.starts)}
              {" · "}
              {t(`${terms.maxDevices} appareil${terms.maxDevices > 1 ? "s" : ""} à la fois`, `${terms.maxDevices} device${terms.maxDevices === 1 ? "" : "s"} at once`)}
            </p>
            {mode === "email" && type && (
              <button
                type="button"
                id="issue-adjust"
                aria-expanded={adjusted !== null}
                onClick={() => setAdjusted(adjusted ? null : termsOf(type))}
                className="mt-1.5 inline-flex min-h-9 items-center gap-1.5 text-[12.5px] font-medium text-neutral-700 underline-offset-2 hover:text-ink hover:underline"
              >
                <ChevronDown className={clsx("size-3.5 transition-transform duration-150", adjusted && "rotate-180")} strokeWidth={2} />
                {adjusted ? t("Reprendre le type tel quel", "Use the type as it is") : t("Ajuster pour cette personne", "Adjust for this person")}
              </button>
            )}
          </div>
        )}

        {mode === "email" && adjusted && (
          <div className="mb-5 border-b border-hair pb-5" data-issue-terms>
            <p className="mb-3 text-[12.5px] leading-[18px] text-neutral-500">{t("Ces réglages valent pour cette licence seulement : le type ne change pas.", "These settings apply to this license only: the type does not change.")}</p>
            <TermsForm value={adjusted} onChange={setAdjusted} errors={fields} idPrefix="issue" />
          </div>
        )}

        {mode === "email" && (
          <>
            <div className="rounded-[10px] border border-line px-3 py-1">
              <Tick id="issue-notify" checked={notify} onChange={setNotify}>
                <span className="font-medium">{t("Prévenir cette personne par courriel", "Tell this person by email")}</span>
                <span className="block text-[12.5px] leading-[18px] text-neutral-500">
                  {notify
                    ? t("Elle reçoit un message qui annonce son accès et mène à la page de connexion.", "They receive a message that announces their access and leads to the sign-in page.")
                    : t("Rien ne lui est envoyé. À vous de lui dire qu’elle peut se connecter avec cette adresse.", "Nothing is sent to them. It is up to you to say that they can sign in with this address.")}
                </span>
              </Tick>
            </div>
            {notify && (
              <div className="mt-4">
                <MailNote delivery={delivery} />
                <div className={clsx("grid gap-x-4 sm:grid-cols-[minmax(0,1fr)_160px]", delivery === "demo" || delivery === "recorded" ? "mt-4" : undefined)}>
                  <Field label={t("Quelques mots pour elle (facultatif)", "A few words for them (optional)")} hint={t("Cités tels quels dans le courriel.", "Quoted as they are in the email.")}>
                    <textarea id="issue-message" value={message} onChange={(e) => setMessage(e.target.value)} rows={3} maxLength={LIMITS.message} className={TEXTAREA} />
                    <FieldError>{fieldProblem(fields.message)}</FieldError>
                  </Field>
                  <Field label={t("Langue du courriel", "Language of the email")} hint={t("Sauf si cette personne a déjà choisi la sienne.", "Unless this person has already chosen theirs.")}>
                    <select id="issue-lang" value={lang} onChange={(e) => setLang(e.target.value as Lang)} className={SELECT}>
                      {LANGS.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
              </div>
            )}
          </>
        )}

        {mode === "key" && (
          <>
            <Field label={t("Nombre de clés", "Number of keys")} hint={t(`De 1 à ${MAX_KEYS}. Chaque clé crée une licence distincte.`, `From 1 to ${MAX_KEYS}. Each key makes a separate license.`)}>
              <input
                id="issue-count"
                type="number"
                min={1}
                max={MAX_KEYS}
                value={count}
                onChange={(e) => {
                  const n = Math.round(Number(e.target.value));
                  setCount(Number.isFinite(n) && e.target.value.trim() !== "" ? Math.min(MAX_KEYS, Math.max(1, n)) : 1);
                }}
                className={clsx(INPUT, "!w-28")}
              />
              <FieldError>{fieldProblem(fields.count)}</FieldError>
            </Field>
            <Field label={t("Note pour vous (facultatif)", "A note for yourself (optional)")} hint={t("À qui ces clés sont destinées, par exemple. Vous seul la voyez, sur chacune de ces licences.", "Who these keys are meant for, for example. Only you see it, on each of these licenses.")}>
              <textarea id="issue-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={LIMITS.note} className={TEXTAREA} />
              <FieldError>{fieldProblem(fields.note)}</FieldError>
            </Field>
            <Banner tone="info">{t("Les clés s’affichent une seule fois, juste après leur création. Préparez-vous à les copier ou à les enregistrer.", "The keys are shown once, right after they are created. Be ready to copy or save them.")}</Banner>
          </>
        )}

        {act.error && act.error.code !== "invalid" && (
          <div className="mt-4">
            {act.error.code === "conflict" ? (
              // The one conflict issuing can meet: the server will not give a license to someone the owner blocked.
              <Banner
                tone="error"
                action={
                  <Button size="sm" onClick={() => go("people")}>
                    {t("Personnes", "People")}
                  </Button>
                }
              >
                {t("Cette personne est bloquée : elle ne peut pas recevoir de licence. Débloquez-la d’abord sous « Personnes ».", "This person is blocked: they cannot be given a license. Unblock them first under “People”.")}
              </Banner>
            ) : (
              <ErrorNote error={act.error} />
            )}
          </div>
        )}
        {act.error?.code === "invalid" && (
          <div className="mt-4">
            <Banner tone="error">{errorText(act.error)}</Banner>
          </div>
        )}
      </div>
    </ModalShell>
  );
}

/* ------------------------------------------------------------ Keys, once */

function keysFile(issued: IssuedKeys): string {
  const head = t(
    `Coffre NFD — clés de licence\r\nCréées le ${formatInstant(issued.at)} · Type : ${say(issued.typeName)}\r\n\r\nChaque clé laisse entrer une personne, une seule fois : elle la saisit à l’entrée, avec son nom et son adresse courriel.\r\nCes clés ne peuvent pas être affichées de nouveau.\r\n\r\n`,
    `NDF Vault — license keys\r\nCreated on ${formatInstant(issued.at)} · Type: ${say(issued.typeName)}\r\n\r\nEach key lets one person in, once: they type it at the entrance, with their name and email address.\r\nThese keys cannot be displayed again.\r\n\r\n`,
  );
  return head + issued.items.map((item) => `${item.number}    ${item.key}`).join("\r\n") + "\r\n";
}

/**
 * The keys just created, shown for the only time. Nothing closes this dialog
 * by accident: Escape, a click outside and the close button all lead to the
 * same request, to confirm first that the keys were copied or saved.
 */
export function KeysDialog({ issued, onDone }: { issued: IssuedKeys; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  const [nudged, setNudged] = useState(false);
  const [file, setFile] = useState<"" | "saved" | "failed">("");
  const n = issued.items.length;

  // Leaving the page would lose the keys as surely as closing the dialog: the browser asks first.
  useEffect(() => {
    const ask = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, []);

  const close = () => {
    if (saved) onDone();
    else setNudged(true);
  };
  const download = async () => {
    const result = await saveToDisk(t(`cles-de-licence-ndf-vault-${dayOf(Date.parse(issued.at))}.txt`, `ndf-vault-license-keys-${dayOf(Date.parse(issued.at))}.txt`), new Blob([keysFile(issued)], { type: "text/plain" }));
    setFile(result === "saved" ? "saved" : result === "failed" ? "failed" : "");
  };

  return (
    <ModalShell
      title={n > 1 ? t(`${n} clés créées`, `${n} keys created`) : t("Clé créée", "Key created")}
      width={520}
      onClose={close}
      onSubmit={close}
      footer={
        <Button type="submit" variant="primary" disabled={!saved} data-action="keys-done">
          {t("Terminé", "Done")}
        </Button>
      }
    >
      <div data-issued-keys className={TAP}>
        <Banner tone="warn" title={n > 1 ? t("Copiez-les ou enregistrez-les maintenant", "Copy or save them now") : t("Copiez-la ou enregistrez-la maintenant", "Copy or save it now")}>
          {n > 1
            ? t("Ces clés ne s’affichent que cette fois. Une fois cette fenêtre fermée, elles ne peuvent plus être affichées : le Coffre n’en garde aucune copie lisible. Chaque clé sert une seule fois, pour une seule personne.", "These keys are shown this once. After this window is closed they cannot be displayed again: the Vault keeps no readable copy. Each key works once, for one person.")
            : t("Cette clé ne s’affiche que cette fois. Une fois cette fenêtre fermée, elle ne peut plus être affichée : le Coffre n’en garde aucune copie lisible. Elle sert une seule fois, pour une seule personne.", "This key is shown this once. After this window is closed it cannot be displayed again: the Vault keeps no readable copy. It works once, for one person.")}
        </Banner>

        <ul className="mt-4 divide-y divide-hair rounded-xl border border-line">
          {issued.items.map((item) => (
            <li key={item.key} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 py-2.5">
              <div className="min-w-0">
                <p data-key className="select-all break-all font-mono text-[14px] font-semibold tracking-[0.02em] text-ink">
                  {item.key}
                </p>
                <p data-key-license className="text-[12px] tabular-nums text-neutral-500">
                  {t(`Licence ${item.number}`, `License ${item.number}`)}
                </p>
              </div>
              <CopyButton text={item.key} />
            </li>
          ))}
        </ul>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {n > 1 && <CopyButton text={issued.items.map((item) => item.key).join("\n")} label={t("Tout copier", "Copy all")} />}
          <Button size="sm" icon={Download} onClick={() => void download()} data-action="keys-download">
            {t("Enregistrer (.txt)", "Save (.txt)")}
          </Button>
          {file === "saved" && <span className="text-[12.5px] text-neutral-500">{t("Fichier enregistré.", "File saved.")}</span>}
        </div>
        {file === "failed" && (
          <div className="mt-3">
            <Banner tone="error">{t("Le fichier n’a pas pu être enregistré ici. Copiez les clés à la place.", "The file could not be saved here. Copy the keys instead.")}</Banner>
          </div>
        )}

        <label htmlFor="keys-saved" className={clsx("mt-4 flex cursor-pointer items-start gap-2.5 rounded-[10px] border px-3 py-2.5 transition-colors duration-150", nudged && !saved ? "border-amber-400 bg-amber-50" : "border-line")}>
          <input id="keys-saved" type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-black" />
          <span className="text-[12.5px] leading-[18px] text-neutral-700">
            {n > 1
              ? t(
                  <>J’ai copié ou enregistré ces clés. <span className="font-medium text-ink">Elles ne seront plus affichées.</span></>,
                  <>I have copied or saved these keys. <span className="font-medium text-ink">They will not be shown again.</span></>,
                )
              : t(
                  <>J’ai copié ou enregistré cette clé. <span className="font-medium text-ink">Elle ne sera plus affichée.</span></>,
                  <>I have copied or saved this key. <span className="font-medium text-ink">It will not be shown again.</span></>,
                )}
          </span>
        </label>
        {nudged && !saved && (
          <p role="alert" data-keys-nudge className="mt-2 text-[12.5px] font-medium leading-[18px] text-amber-800">
            {t("Pour fermer, cochez d’abord la case ci-dessus : fermer cette fenêtre fait disparaître les clés pour de bon.", "To close, tick the box above first: closing this window makes the keys disappear for good.")}
          </p>
        )}
      </div>
    </ModalShell>
  );
}
