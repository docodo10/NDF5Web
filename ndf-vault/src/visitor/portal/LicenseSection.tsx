"use client";

/**
 * The license in full, in plain words: what it opens, how documents are
 * protected, when it ends; then the devices signed in under it, and what
 * the guest can change about themselves.
 */
import clsx from "clsx";
import { Download, Eye, Monitor, ScanLine, ScrollText, Smartphone, Stamp, Tablet } from "lucide-react";
import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import type { Device, Lang } from "@/access/contract";
import { LIMITS } from "@/access/contract";
import { Badge, Confirm, CopyButton, ErrorNote, Fact, licenseTone, LoadState, SELECT } from "@/components/access/kit";
import { Button } from "@/components/ui";
import { useAct, useLoad, useSession, useVisitorApi } from "@/lib/access/provider";
import { fieldProblem, formatDay, formatInstant, fromNow, levelHint, levelLabel, LICENSE_STATUS, LICENSE_STATUS_HINT } from "@/lib/access/texts";
import { count } from "@/lib/format";
import { getLang, LANGS, t } from "@/lib/i18n";
import { useToast } from "../frame";
import { HOME, usePortal, useRefusal } from "./context";
import { leftText, licenseName, MoreTime, TimeLine } from "./LicenseCard";
import { FIELD, LabeledField, PageTitle, ProtectionBadge, protectionHint } from "./parts";
import { endingSoon, possibleProtections, timeLeft } from "./room";

type IconType = ComponentType<{ className?: string; strokeWidth?: number }>;

const BOX = "rounded-xl border border-line bg-white shadow-xs";

/** A title and a sentence on one side, what they are about on the other; stacked on a phone. */
function Panel({ id, title, description, children }: { id: string; title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section data-panel={id} aria-labelledby={`license-${id}`} className="grid gap-x-10 gap-y-3 border-t border-line py-7 first:border-t-0 first:pt-0 lg:grid-cols-[260px_minmax(0,1fr)]">
      <div>
        <h2 id={`license-${id}`} className="text-[14px] font-semibold text-ink">
          {title}
        </h2>
        {description && <p className="mt-1 text-[13px] leading-[19px] text-neutral-500">{description}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function Point({ icon: Icon, title, children }: { icon: IconType; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3 border-t border-hair py-3 first:border-t-0">
      <span aria-hidden className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-fill text-neutral-700">
        <Icon className="size-4" strokeWidth={1.75} />
      </span>
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-ink">{title}</p>
        <p className="text-[12.5px] leading-[18px] text-neutral-500">{children}</p>
      </div>
    </li>
  );
}

/* ---------------------------------------------------------------- Devices */

const deviceIcon = (label: string): IconType => (/iPhone|Android/.test(label) ? Smartphone : /iPad/.test(label) ? Tablet : Monitor);

/** The server names a device in a few words ("Chrome · Windows"); the one case it has no name for is said in the language of the page. */
const deviceLabel = (device: Device): string => (!device.label || device.label === "Unknown device" ? t("Appareil inconnu", "Unknown device") : device.label);

function countryName(code: string): string {
  if (!code) return "";
  try {
    return new Intl.DisplayNames([getLang()], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

function Devices() {
  const api = useVisitorApi();
  const { me, room } = usePortal();
  const notify = useToast();
  const devices = useLoad(() => api.portal.devices(), []);
  useRefusal(devices.error);
  const end = useAct();
  useRefusal(end.error);
  const [ending, setEnding] = useState<Device | null>(null);

  const signOut = async () => {
    if (!ending) return;
    const done = await end.run(() => api.portal.endDevice(ending.id));
    if (!done) return;
    setEnding(null);
    notify(done.ended ? t("Cet appareil est déconnecté.", "That device has been signed out.") : t("Cet appareil était déjà déconnecté.", "That device was already signed out."));
    await devices.reload();
  };

  const allowed = room.license.maxDevices;
  return (
    <Panel
      id="devices"
      title={t("Appareils connectés", "Devices signed in")}
      description={
        <>
          {t(`Cette licence peut servir sur ${allowed} appareil${allowed > 1 ? "s" : ""} à la fois.`, `This license can be used on ${allowed} device${allowed === 1 ? "" : "s"} at a time.`)}{" "}
          {t(
            `Sur celui-ci, vous restez connecté jusqu’au ${formatInstant(me.sessionExpiresAt)} au plus tard, moins longtemps s’il reste sans activité.`,
            `On this one you stay signed in until ${formatInstant(me.sessionExpiresAt)} at the latest, and for less time if it is left without activity.`,
          )}
        </>
      }
    >
      <div className={clsx(BOX, "px-4 py-1")}>
        <LoadState state={devices}>
          {(list) => (
            <ul data-devices={String(list.length)}>
              {list.map((d) => {
                const Icon = deviceIcon(d.label);
                const country = countryName(d.country);
                return (
                  <li key={d.id} data-device={d.id} data-device-current={d.current || undefined} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 border-t border-hair py-3 first:border-t-0 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                    <span aria-hidden className="flex size-9 shrink-0 items-center justify-center self-start rounded-lg bg-fill text-neutral-700 sm:self-center">
                      <Icon className="size-[18px]" strokeWidth={1.75} />
                    </span>
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] font-medium text-ink">
                        {deviceLabel(d)}
                        {d.current && <Badge tone="green">{t("Cet appareil", "This device")}</Badge>}
                      </p>
                      <p className="mt-0.5 text-[12.5px] leading-[18px] text-neutral-500">
                        {t(`Connecté le ${formatInstant(d.createdAt)}`, `Signed in ${formatInstant(d.createdAt)}`)} · {t(`dernière activité ${fromNow(d.lastSeenAt)}`, `last active ${fromNow(d.lastSeenAt)}`)}
                        {country && ` · ${country}`}
                      </p>
                    </div>
                    {!d.current && (
                      <Button size="sm" data-end-device={d.id} onClick={() => setEnding(d)} className="col-start-2 mt-2.5 justify-self-start max-sm:h-9 sm:col-start-3 sm:mt-0">
                        {t("Déconnecter cet appareil", "Sign this device out")}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </LoadState>
      </div>
      {ending && (
        <Confirm
          title={t("Déconnecter cet appareil ?", "Sign this device out?")}
          confirmLabel={t("Déconnecter", "Sign it out")}
          busy={end.busy}
          error={end.error?.code === "unauthorized" ? null : end.error}
          onConfirm={() => void signOut()}
          onClose={() => {
            setEnding(null);
            end.clear();
          }}
        >
          <p>
            <span className="font-medium text-ink">{deviceLabel(ending)}</span>, {t(`connecté le ${formatInstant(ending.createdAt)}.`, `signed in ${formatInstant(ending.createdAt)}.`)}
          </p>
          <p>{t("La personne qui l’utilise devra se connecter de nouveau, avec un nouveau code.", "Whoever is using it will have to sign in again, with a new code.")}</p>
        </Confirm>
      )}
    </Panel>
  );
}

/* ---------------------------------------------------------------- Details */

function Details() {
  const api = useVisitorApi();
  const { me } = usePortal();
  const { setMe } = useSession();
  const notify = useToast();
  const act = useAct();
  useRefusal(act.error);
  const person = me.person;
  const [name, setName] = useState(person.name);
  const [company, setCompany] = useState(person.company);
  const [lang, setLang] = useState<Lang>(person.lang);
  // What the server kept (trimmed, tidied) replaces what was typed.
  useEffect(() => {
    setName(person.name);
    setCompany(person.company);
    setLang(person.lang);
  }, [person.name, person.company, person.lang]);

  const fields = act.error?.code === "invalid" ? act.error.fields : {};
  const changed = name.trim() !== person.name || company.trim() !== person.company || lang !== person.lang;

  const save = async () => {
    const next = await act.run(() => api.portal.profile({ name, company, lang }));
    if (!next) return;
    setMe(next);
    notify(t("Vos coordonnées sont enregistrées.", "Your details are saved."));
  };
  const discard = () => {
    setName(person.name);
    setCompany(person.company);
    setLang(person.lang);
    act.clear();
  };

  return (
    <Panel id="details" title={t("Vos coordonnées", "Your details")} description={t("Votre nom est celui qui figure sur les documents que vous ouvrez.", "Your name is the one that appears on the documents you open.")}>
      <form
        data-profile
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className={clsx(BOX, "p-4 sm:p-5")}
      >
        <LabeledField id="profile-name" label={t("Nom", "Name")} error={fieldProblem(fields.name)}>
          <input id="profile-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={LIMITS.name} autoComplete="name" aria-required aria-invalid={fields.name ? true : undefined} className={FIELD} />
        </LabeledField>
        <LabeledField id="profile-company" label={t("Société", "Company")} error={fieldProblem(fields.company)}>
          <input id="profile-company" value={company} onChange={(e) => setCompany(e.target.value)} maxLength={LIMITS.company} autoComplete="organization" aria-invalid={fields.company ? true : undefined} className={FIELD} />
        </LabeledField>
        <div className="mb-4">
          <p className="mb-1.5 text-[12.5px] font-medium text-neutral-700">{t("Adresse courriel", "Email address")}</p>
          <p data-profile-email className="break-all text-[13px] font-medium text-ink">
            {person.email}
          </p>
          <p className="mt-1.5 text-[12px] leading-[17px] text-neutral-500">{t("C’est l’adresse avec laquelle vous vous connectez. Elle ne peut pas être modifiée ici.", "This is the address you sign in with. It cannot be changed here.")}</p>
        </div>
        <LabeledField
          id="profile-lang"
          label={t("Langue des courriels que vous recevez", "Language of the emails you receive")}
          hint={t("Pour la langue de cette page, utilisez EN / FR en haut de l’écran.", "For the language of this page, use EN / FR at the top of the screen.")}
        >
          <select id="profile-lang" value={lang} onChange={(e) => setLang(e.target.value === "fr" ? "fr" : "en")} aria-describedby="profile-lang-hint" className={clsx(SELECT, "max-sm:h-10 max-sm:text-[16px]")}>
            {LANGS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </LabeledField>
        {act.error && act.error.code !== "invalid" && act.error.code !== "unauthorized" && (
          <div className="mb-4">
            <ErrorNote error={act.error} />
          </div>
        )}
        <div className="mt-5 flex justify-end gap-2">
          {changed && <Button onClick={discard}>{t("Annuler les changements", "Discard changes")}</Button>}
          <Button type="submit" variant="primary" disabled={!changed || act.busy} data-save-profile>
            {t("Enregistrer", "Save")}
          </Button>
        </div>
      </form>
    </Panel>
  );
}

/* ------------------------------------------------------------------- Page */

export function LicenseSection() {
  const { room, go } = usePortal();
  const license = room.license;
  const left = timeLeft(license.expiresAt);
  const documents = room.documents.length;
  const folders = new Set(room.documents.map((d) => d.folderId)).size;
  const protections = possibleProtections(license);

  return (
    <div className="space-y-6 sm:space-y-8">
      <PageTitle
        crumbs={[{ label: t("Accueil", "Home"), onClick: () => go(HOME) }, { label: t("Ma licence", "My license") }]}
        title={t("Ma licence", "My license")}
        lead={t("Ce que votre licence ouvre, comment les documents sont protégés, et quand elle se termine.", "What your license opens, how documents are protected, and when it ends.")}
      />

      <div>
        <Panel id="license" title={t("La licence", "The license")} description={t("Le numéro est la référence à citer quand vous écrivez au sujet de votre accès.", "The number is the reference to quote when you write about your access.")}>
          <dl className={clsx(BOX, "px-4 py-1.5")}>
            <Fact label={t("Numéro", "Number")}>
              <span className="inline-flex flex-wrap items-center justify-end gap-2">
                <span data-license-number className="font-mono text-[12.5px] tracking-wide">
                  {license.number}
                </span>
                <CopyButton text={license.number} />
              </span>
            </Fact>
            <Fact label={t("Type", "Type")}>{licenseName(license)}</Fact>
            <Fact label={t("État", "Status")}>
              <Badge tone={licenseTone(license.status)} title={LICENSE_STATUS_HINT[license.status]}>
                {LICENSE_STATUS[license.status]}
              </Badge>
            </Fact>
            {license.activatedAt && <Fact label={t("Utilisée depuis le", "In use since")}>{formatDay(license.activatedAt)}</Fact>}
            <Fact label={t("Fin", "Ends")}>{license.expiresAt ? formatDay(license.expiresAt) : t("Sans date de fin", "No end date")}</Fact>
          </dl>
        </Panel>

        <Panel id="opens" title={t("Ce qu’elle ouvre", "What it opens")} description={t("Le niveau de la licence, et ce que la salle contient pour vous aujourd’hui.", "The level of the license, and what the room holds for you today.")}>
          <div className={clsx(BOX, "px-4 py-1 text-[13px] leading-5 text-neutral-600")}>
            <div className="py-3">
              <p className="font-medium text-ink">{levelLabel(license.level)}</p>
              <p>{levelHint(license.level)}</p>
            </div>
            <div className="border-t border-hair py-3">
              <p data-license-opens className="font-medium text-ink">
                {documents > 0
                  ? t(`En ce moment, elle ouvre ${count(documents, "document")} dans ${count(folders, "dossier")}.`, `Right now it opens ${count(documents, "document")} in ${count(folders, "folder")}.`)
                  : t("Rien n’a encore été publié pour cette licence.", "Nothing has been published for this license yet.")}
              </p>
              <p>{t("La salle montre tout ce que cette licence ouvre, et rien d’autre. Des documents peuvent s’ajouter ou être retirés à tout moment.", "The room shows everything this license opens, and nothing else. Documents can be added or taken out at any time.")}</p>
            </div>
          </div>
        </Panel>

        <Panel id="protection" title={t("Protection des documents", "How documents are protected")} description={t("Ce qui accompagne chaque document que vous ouvrez.", "What comes with every document you open.")}>
          <ul className={clsx(BOX, "px-4 py-1")}>
            <Point icon={Stamp} title={t("Votre nom figure sur chaque page", "Your name is on every page")}>
              {t("Chaque page que vous ouvrez porte votre nom, votre adresse courriel, la date et un code propre à cette ouverture.", "Each page you open carries your name, your email address, the date and a code that belongs to that opening alone.")}
            </Point>
            <Point icon={ScrollText} title={t("Chaque ouverture est consignée", "Every opening is recorded")}>
              {t("La salle garde la trace du document ouvert, du moment, et de la licence utilisée.", "The room keeps a record of which document was opened, when, and under which license.")}
            </Point>
            {license.allowDownload ? (
              <Point icon={Download} title={t("Certains documents peuvent être téléchargés", "Some documents can be downloaded")}>
                {t("Ceux qui sont marqués « Standard » ont un bouton de téléchargement. Les autres se lisent ici, à l’écran.", "Those marked “Standard” have a download button. The others are read here, on screen.")}
              </Point>
            ) : license.protection === "high" ? (
              <Point icon={ScanLine} title={t("Les documents s’ouvrent en lecture protégée", "Documents open in protected reading")}>
                {t("Seule la bande que vous lisez est nette ; le reste de la page demeure flou. Rien ne peut être téléchargé.", "Only the band you are reading is sharp; the rest of the page stays blurred. Nothing can be downloaded.")}
              </Point>
            ) : (
              <Point icon={Eye} title={t("Les documents se lisent ici, à l’écran", "Documents are read here, on screen")}>
                {t("Cette licence ne permet pas le téléchargement.", "This license does not allow downloading.")}
              </Point>
            )}
          </ul>
          <div className={clsx(BOX, "mt-3 px-4 py-3")}>
            <p className="text-[12.5px] font-medium text-neutral-700">{t("Ce que disent les étiquettes des documents", "What the labels on documents mean")}</p>
            <ul data-protection-legend className="mt-2 space-y-2">
              {protections.map((p) => (
                <li key={p} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] leading-[18px] text-neutral-600">
                  <ProtectionBadge protection={p} />
                  <span>{protectionHint(p)}</span>
                </li>
              ))}
            </ul>
          </div>
        </Panel>

        <Panel
          id="time"
          title={t("Durée", "When it ends")}
          description={license.expiresAt ? t("Après la date de fin, la salle se referme pour vous jusqu’à ce que la licence soit prolongée.", "After the end date, the room closes for you until the license is extended.") : undefined}
        >
          <div className={clsx(BOX, "p-4")}>
            {license.expiresAt ? (
              <>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[13px]">
                  <p className="text-neutral-600">
                    {t(
                      <>
                        Elle se termine le <span className="font-semibold text-ink">{formatInstant(license.expiresAt)}</span>
                      </>,
                      <>
                        It ends on <span className="font-semibold text-ink">{formatInstant(license.expiresAt)}</span>
                      </>,
                    )}
                  </p>
                  <p className={clsx("font-medium tabular-nums", endingSoon(left) ? "text-amber-700" : "text-ink")}>{leftText(left)}</p>
                </div>
                <div className="mt-2.5">
                  <TimeLine license={license} />
                </div>
                <div className="mt-4">
                  <MoreTime />
                </div>
              </>
            ) : (
              <p className="text-[13px] font-medium text-ink">{t("Cette licence n’a pas de date de fin.", "This license has no end date.")}</p>
            )}
          </div>
        </Panel>

        <Devices />
        <Details />
      </div>
    </div>
  );
}
