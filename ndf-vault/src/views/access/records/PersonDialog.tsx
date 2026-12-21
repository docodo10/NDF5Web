"use client";

/**
 * One person, opened: what the room knows about them, the owner's private
 * note, and the two serious things that can be done to them. Blocking and
 * erasing each say exactly what will happen before it happens; what they say
 * follows what the server does (`patchPerson`, `erasePerson`).
 */
import { useState, type ReactNode } from "react";
import type { Person } from "@/access/contract";
import { LIMITS } from "@/access/contract";
import { Badge, Confirm, ErrorNote, Fact, FieldError, licenseTone, TEXTAREA, When } from "@/components/access/kit";
import { ModalShell, Note } from "@/components/dialog-kit";
import { Button } from "@/components/ui";
import { useAccess, useAct, useLoad, useOwnerApi } from "@/lib/access/provider";
import { fieldProblem, formatDay, levelLabel, LICENSE_STATUS, LICENSE_STATUS_HINT } from "@/lib/access/texts";
import { formatDuration } from "@/lib/format";
import { LANGS, t } from "@/lib/i18n";
import { useVault } from "@/lib/store";
import type { TabProps } from "../AccessView";
import { OwnerMark } from "./parts";

/** What a person is called on screen: their name, or their address when they never gave one. */
export const personName = (person: Pick<Person, "name" | "email">) => person.name || person.email;

/** A license that still lets its holder in, or will at their first sign-in. */
const inForce = (person: Person) => person.license !== null && (person.license.status === "active" || person.license.status === "issued");

type Asking = "block" | "unblock" | "erase" | null;

export function PersonDialog({ person, go, onClose, onChanged, onGone }: { person: Person; go: TabProps["go"]; onClose: () => void; onChanged: (person: Person) => void; onGone: () => void }) {
  const api = useOwnerApi();
  const { recount } = useAccess();
  const { notify } = useVault();
  const [note, setNote] = useState(person.note);
  const [asking, setAsking] = useState<Asking>(null);
  const saving = useAct();
  const acting = useAct();
  const name = personName(person);
  const owner = person.role === "owner";
  const license = person.license;

  const saveNote = async () => {
    const updated = await saving.run(() => api.admin.people.update(person.id, { note }));
    if (!updated) return;
    setNote(updated.note);
    onChanged(updated);
    notify(t("Note enregistrée", "Note saved"));
  };

  const setBlocked = async (blocked: boolean) => {
    const updated = await acting.run(() => api.admin.people.update(person.id, { blocked }));
    if (!updated) return;
    setAsking(null);
    onChanged(updated);
    notify(blocked ? t(`Accès bloqué pour ${name}`, `${name} is blocked`) : t(`Blocage levé pour ${name}`, `${name} is unblocked`));
  };

  const erase = async () => {
    const done = await acting.run(() => api.admin.people.erase(person.id));
    if (!done) return;
    // Their waiting requests went with them: the count in the menu has to follow.
    recount();
    onGone();
    notify(t(`Fiche de ${name} effacée`, `${name} was erased`));
  };

  // A refusal that says the person is no longer there: they were erased elsewhere, and there is no card left to go back to.
  const stopAsking = () => {
    const gone = acting.error?.code === "not_found";
    acting.clear();
    setAsking(null);
    if (gone) onGone();
  };
  const close = () => (saving.error?.code === "not_found" ? onGone() : onClose());

  // One dialog at a time: while a confirmation is up, it stands in for the person's own.
  if (asking === "block") {
    return (
      <Confirm title={t(`Bloquer ${name} ?`, `Block ${name}?`)} confirmLabel={t("Bloquer", "Block")} danger busy={acting.busy} error={acting.error} onConfirm={() => void setBlocked(true)} onClose={stopAsking}>
        <p>{t("Dès que vous confirmez :", "As soon as you confirm:")}</p>
        <ul data-consequences className="list-disc space-y-1.5 pl-5">
          <li>{t("Cette personne est déconnectée partout, tout de suite.", "They are signed out everywhere, at once.")}</li>
          <li>{t("Elle ne peut plus se connecter, faire une demande d’accès ni utiliser une clé de licence.", "They can no longer sign in, send a request for access or use a license key.")}</li>
          <li>{t("Elle n’en est pas avisée : l’entrée lui répond comme à tout le monde, et aucun code ne lui parvient.", "They are not told: the entrance answers them as it answers anyone, and no code reaches them.")}</li>
          {license && inForce(person) && (
            <li>
              {t(
                `Sa licence ${license.number} n’est pas modifiée et son temps continue de courir. Si vous débloquez cette personne pendant que la licence est encore en vigueur, elle pourra revenir.`,
                `Their license ${license.number} is not changed and its time keeps running. If you unblock them while it is still in force, they can come back in.`,
              )}
            </li>
          )}
          <li>{t("Aucune nouvelle licence ne peut lui être émise tant qu’elle est bloquée.", "No new license can be issued to them while they are blocked.")}</li>
        </ul>
        <p>{t("Vous pouvez la débloquer à tout moment.", "You can unblock them at any time.")}</p>
      </Confirm>
    );
  }

  if (asking === "unblock") {
    return (
      <Confirm title={t(`Débloquer ${name} ?`, `Unblock ${name}?`)} confirmLabel={t("Débloquer", "Unblock")} busy={acting.busy} error={acting.error} onConfirm={() => void setBlocked(false)} onClose={stopAsking}>
        <p data-consequences>
          {license && inForce(person)
            ? t(`Cette personne pourra de nouveau se connecter avec sa licence ${license.number}, et faire une demande d’accès.`, `They will be able to sign in again with their license ${license.number}, and to ask for access.`)
            : t(
                "Cette personne pourra de nouveau faire une demande d’accès. Elle n’a aucune licence en vigueur : elle ne pourra pas se connecter tant que vous ne lui en émettez pas une.",
                "They will be able to ask for access again. They hold no license in force, so they cannot sign in until you issue one.",
              )}
        </p>
        <p>{t("Elle n’en est pas avisée.", "They are not told.")}</p>
      </Confirm>
    );
  }

  if (asking === "erase") {
    return (
      <Confirm title={t(`Effacer ${name} ?`, `Erase ${name}?`)} confirmLabel={t("Effacer pour de bon", "Erase for good")} danger busy={acting.busy} error={acting.error} onConfirm={() => void erase()} onClose={stopAsking}>
        <p className="font-medium text-ink">{t("C’est définitif : rien de ce qui est effacé ne peut être récupéré.", "This is final: nothing that is erased can be brought back.")}</p>
        <div data-consequences="erased">
          <p className="font-medium text-ink">{t("Ce qui est effacé", "What is erased")}</p>
          <ul className="mt-1.5 list-disc space-y-1.5 pl-5">
            <li>{t("Son nom, son adresse courriel, sa société et votre note.", "Their name, email address, company and your note.")}</li>
            <li>{t("Ses demandes d’accès, avec ce qu’elle y a écrit.", "Their requests for access, with what they wrote in them.")}</li>
            <li>{t("Les questions qu’elle a posées, avec vos réponses.", "The questions they asked, with your answers.")}</li>
            {license && (
              <li>
                {license.status === "issued" || license.status === "active" || license.status === "suspended"
                  ? t(
                      `Sa licence ${license.number}, et toute autre à son nom, est retirée pour de bon et ne porte plus son nom. Cette personne est déconnectée partout.`,
                      `Their license ${license.number}, and any other in their name, is withdrawn for good and no longer carries their name. They are signed out everywhere.`,
                    )
                  : t(`Sa licence ${license.number}, déjà terminée, ne porte plus son nom.`, `Their license ${license.number}, which had already ended, no longer carries their name.`)}
              </li>
            )}
          </ul>
        </div>
        <div data-consequences="kept">
          <p className="font-medium text-ink">{t("Ce qui reste", "What stays")}</p>
          <ul className="mt-1.5 list-disc space-y-1.5 pl-5">
            <li>
              <LogRetention />
            </li>
            <li>{t("Les courriels déjà consignés sous « Courriels » y restent trois mois.", "Emails already recorded under “Mail” stay there for three months.")}</li>
          </ul>
        </div>
        <p>
          {t(
            "Cette personne n’en est pas avisée. L’effacer ne l’empêche pas de refaire une demande : pour tenir quelqu’un à l’écart, bloquez cette personne plutôt.",
            "They are not told. Erasing does not stop them from asking again: to keep someone out, block them instead.",
          )}
        </p>
        {person.blocked && (
          <p className="font-medium text-amber-700">
            {t("Elle est bloquée en ce moment : l’effacer lève ce blocage, puisque rien n’est conservé à son sujet.", "They are blocked at the moment: erasing them lifts the block, since nothing is kept about them.")}
          </p>
        )}
      </Confirm>
    );
  }

  const dirty = note !== person.note;
  return (
    <ModalShell
      title={name}
      description={[person.name ? person.email : "", person.company, person.title].filter(Boolean).join(" · ") || undefined}
      width={520}
      onClose={close}
      onSubmit={() => {
        if (dirty && !saving.busy) void saveNote();
      }}
      footer={
        <>
          {dirty && <span className="mr-auto text-[12px] text-neutral-500">{t("Note non enregistrée", "Note not saved")}</span>}
          <Button onClick={close}>{t("Fermer", "Close")}</Button>
          <Button type="submit" variant="primary" disabled={!dirty || saving.busy}>
            {t("Enregistrer la note", "Save note")}
          </Button>
        </>
      }
    >
      <div data-person-dialog={person.id}>
        {(owner || person.blocked) && (
          <div className="mb-3 flex flex-wrap gap-1.5">
            {owner && <OwnerMark />}
            {person.blocked && <Badge tone="red">{t("Accès bloqué", "Blocked")}</Badge>}
          </div>
        )}

        <dl className="rounded-[10px] border border-line px-3">
          {!owner && (
            <Fact label={t("Licence", "License")}>
              {license ? (
                <span className="inline-flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
                  <button type="button" data-person-license={license.id} onClick={() => go("licenses", license.id)} className="font-medium text-ink underline decoration-neutral-300 underline-offset-2 hover:decoration-ink">
                    {license.number}
                  </button>
                  <Badge tone={licenseTone(license.status)} title={LICENSE_STATUS_HINT[license.status]}>
                    {LICENSE_STATUS[license.status]}
                  </Badge>
                  <span className="font-normal text-neutral-500">{levelLabel(license.level)}</span>
                </span>
              ) : (
                <span className="font-normal text-neutral-500">{t("Aucune", "None")}</span>
              )}
            </Fact>
          )}
          <Fact label={t("Dernière visite", "Last seen")}>{person.lastSeenAt ? <When iso={person.lastSeenAt} /> : <span className="font-normal text-neutral-500">{t("Jamais", "Never")}</span>}</Fact>
          <Fact label={t("Fiche créée le", "Known since")}>{formatDay(person.createdAt)}</Fact>
          <Fact label={t("Langue", "Language")}>{LANGS.find((l) => l.id === person.lang)?.label ?? person.lang}</Fact>
          {!owner && (
            <>
              <Fact label={t("Documents ouverts", "Documents opened")}>
                <span className="tabular-nums">{person.opens}</span>
              </Fact>
              <Fact label={t("Demandes d’accès", "Requests for access")}>
                <span className="tabular-nums">{person.applications}</span>
              </Fact>
              <Fact label={t("Conditions d’accès", "Terms of access")}>
                <Accepted at={person.termsAcceptedAt} plural />
              </Fact>
              <Fact label={t("Entente de confidentialité", "Confidentiality agreement")}>
                <Accepted at={person.ndaAcceptedAt} />
              </Fact>
            </>
          )}
        </dl>

        {!owner && <TimeSpent personId={person.id} />}

        <div className="mt-4">
          <label htmlFor="person-note" className="mb-1.5 block text-[12.5px] font-medium text-neutral-700">
            {t("Votre note", "Your note")}
          </label>
          <textarea id="person-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={LIMITS.note} className={TEXTAREA} />
          <FieldError>{fieldProblem(saving.error?.fields.note)}</FieldError>
          <p className="mt-1.5 text-[12px] text-neutral-500">{t("Vous seul voyez cette note.", "Only you see this note.")}</p>
          {saving.error && !saving.error.fields.note && (
            <div className="mt-2">
              <ErrorNote error={saving.error} />
            </div>
          )}
        </div>

        {owner ? (
          <div className="mt-4">
            <Note>{t("C’est votre propre fiche, celle du propriétaire. Le propriétaire ne peut être ni bloqué ni effacé.", "This is your own entry, as the owner. The owner cannot be blocked or erased.")}</Note>
          </div>
        ) : (
          <div className="mt-4 rounded-[10px] border border-line">
            <Serious
              title={person.blocked ? t("Cette personne est bloquée", "This person is blocked") : t("Bloquer cette personne", "Block this person")}
              text={
                person.blocked
                  ? t("Elle ne peut ni se connecter ni faire de demande, et n’en a pas été avisée.", "They can neither sign in nor ask for access, and were not told.")
                  : t("Elle est déconnectée partout et ne peut plus ni se connecter ni faire de demande. Elle n’en est pas avisée.", "They are signed out everywhere and can no longer sign in or ask for access. They are not told.")
              }
            >
              {person.blocked ? (
                <Button size="sm" data-person-unblock onClick={() => setAsking("unblock")}>
                  {t("Débloquer…", "Unblock…")}
                </Button>
              ) : (
                <Button size="sm" data-person-block onClick={() => setAsking("block")}>
                  {t("Bloquer…", "Block…")}
                </Button>
              )}
            </Serious>
            <div className="h-px bg-hair" />
            <Serious
              title={t("Effacer cette personne", "Erase this person")}
              text={t("Ses coordonnées, ses demandes et ses questions sont supprimées pour de bon, et sa licence est retirée.", "Their details, requests and questions are removed for good, and their license is withdrawn.")}
            >
              <Button size="sm" data-person-erase className="!text-red-600 hover:!bg-red-50" onClick={() => setAsking("erase")}>
                {t("Effacer…", "Erase…")}
              </Button>
            </Serious>
          </div>
        )}
      </div>
    </ModalShell>
  );
}

/**
 * How long this person spent in the room, and with each document. Visits come
 * from the log (sign-in to sign-out, or to the last thing they did); reading
 * time is what their page reported while a document was on screen. Shown on
 * the person's card, and in a card of its own on their license (`bare`: the
 * card gives the title).
 */
export function TimeSpent({ personId, bare = false }: { personId: string; bare?: boolean }) {
  const api = useOwnerApi();
  const activity = useLoad(() => api.admin.people.activity(personId), [personId]);
  const data = activity.data;
  if (!data) {
    return (
      <p data-time-spent="loading" className={`${bare ? "" : "mt-4 "}text-[12.5px] text-neutral-400`}>
        {activity.error ? <ErrorNote error={activity.error} /> : t("Calcul du temps passé…", "Working out the time spent…")}
      </p>
    );
  }
  const visits = data.visits.length;
  const read = data.documents.filter((d) => d.opens > 0 || d.downloads > 0);
  return (
    <section data-time-spent className={bare ? undefined : "mt-4"}>
      {!bare && <h3 className="mb-1.5 text-[12.5px] font-medium text-neutral-700">{t("Temps passé", "Time spent")}</h3>}
      <dl className="rounded-[10px] border border-line px-3">
        <Fact label={t("Dans le Coffre", "In the Vault")}>
          <span data-room-time className="tabular-nums">
            {visits === 0 ? <span className="font-normal text-neutral-500">{t("Aucune visite", "No visit")}</span> : formatDuration(data.roomSeconds)}
          </span>
          {visits > 0 && <span className="font-normal text-neutral-500">{t(` · ${visits} visite${visits > 1 ? "s" : ""}`, ` · ${visits} visit${visits === 1 ? "" : "s"}`)}</span>}
        </Fact>
        <Fact label={t("À lire des documents", "Reading documents")}>
          <span data-read-time className="tabular-nums">{formatDuration(data.readSeconds)}</span>
        </Fact>
      </dl>
      {read.length > 0 && (
        <ul data-read-documents className="mt-2 divide-y divide-hair rounded-[10px] border border-line">
          {read.map((d) => (
            <li key={d.id} data-read-document={d.id} className="flex items-baseline justify-between gap-3 px-3 py-2 text-[13px]">
              <span className="min-w-0 truncate text-ink" title={d.name}>
                {d.name}
              </span>
              <span className="shrink-0 text-right tabular-nums text-neutral-500">
                <span className="font-medium text-ink">{formatDuration(d.seconds)}</span>
                {" · "}
                {t(`${d.opens} ouverture${d.opens > 1 ? "s" : ""}`, `opened ${d.opens}×`)}
                {d.downloads > 0 && t(` · ${d.downloads} téléchargement${d.downloads > 1 ? "s" : ""}`, ` · downloaded ${d.downloads}×`)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {visits > 0 && (
        <details className="mt-2 text-[12.5px] text-neutral-600">
          <summary className="cursor-pointer select-none text-neutral-500 hover:text-ink">{t("Les visites", "The visits")}</summary>
          <ul data-visits className="mt-1.5 space-y-1">
            {data.visits.map((v) => (
              <li key={v.start} className="flex justify-between gap-3">
                <When iso={v.start} exact />
                <span className="tabular-nums">
                  {formatDuration(v.seconds)}
                  {v.ended === "ongoing" ? t(" · en cours", " · ongoing") : v.ended === "idle" ? t(" · sans se déconnecter", " · left without signing out") : ""}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="mt-1.5 text-[12px] leading-[17px] text-neutral-500">
        {t(
          "Une visite va de la connexion à la déconnexion, ou à la dernière action quand la personne part sans se déconnecter. Le temps de lecture ne compte que les moments où le document est à l’écran et où quelqu’un s’en sert.",
          "A visit runs from sign-in to sign-out, or to the last thing they did when they leave without signing out. Reading time only counts the moments a document is on screen and someone is using it.",
        )}
      </p>
    </section>
  );
}

/** `plural` is for the French, where "les conditions" and "l’entente" do not agree the same way. */
function Accepted({ at, plural }: { at: string | null; plural?: boolean }) {
  if (!at) return <span className="font-normal text-neutral-500">{t(plural ? "Pas acceptées" : "Pas acceptée", "Not accepted")}</span>;
  return (
    <time dateTime={at} className="text-emerald-700">
      {t(`${plural ? "Acceptées" : "Acceptée"} le ${formatDay(at)}`, `Accepted ${formatDay(at)}`)}
    </time>
  );
}

function Serious({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-3 py-2.5">
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-ink">{title}</p>
        <p className="text-[12px] leading-[17px] text-neutral-500">{text}</p>
      </div>
      {children}
    </div>
  );
}

/**
 * How long the log goes on naming an erased person. It depends on a setting,
 * so the setting is read rather than a promise made that entries "age out":
 * by default the log keeps everything.
 */
function LogRetention() {
  const api = useOwnerApi();
  const settings = useLoad(() => api.admin.settings.get(), []);
  const days = settings.data?.security.keepLogDays;
  if (days === undefined) {
    if (!settings.error) return <span className="text-neutral-400">{t("Lecture de la durée de conservation du journal…", "Reading how long the log is kept…")}</span>;
    return <>{t("Le journal conserve ses entrées, où figurent son nom et son adresse, aussi longtemps que le prévoient les réglages.", "The log keeps its entries, which show their name and address, for as long as the settings say.")}</>;
  }
  if (days === 0) {
    return (
      <span data-log-kept="0">
        {t(
          "Le journal conserve ses entrées, où figurent son nom et son adresse. Il est réglé pour tout garder : pour qu’elles finissent par disparaître, fixez une durée de conservation dans les réglages.",
          "The log keeps its entries, which show their name and address. It is set to keep everything: for them to age out, set how long the log is kept in the settings.",
        )}
      </span>
    );
  }
  return (
    <span data-log-kept={days}>
      {t(
        `Le journal conserve ses entrées, où figurent son nom et son adresse, jusqu’à ce qu’elles aient ${days} jour${days > 1 ? "s" : ""} : c’est la durée fixée dans les réglages.`,
        `The log keeps its entries, which show their name and address, until they are ${days} day${days === 1 ? "" : "s"} old: the time set in the settings.`,
      )}
    </span>
  );
}
