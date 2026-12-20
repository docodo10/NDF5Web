"use client";

import { memo, useState } from "react";
import { INPUT } from "@/components/dialog-kit";
import type { AccessSettings } from "@/access/contract";
import { t } from "@/lib/i18n";
import { Aside, Box, Field, fieldId, Group, Jump, Line, NumberField, Panel, RadioList, Switch, Unit } from "./parts";

type Security = AccessSettings["security"];
type NumberKey = { [K in keyof Security]: Security[K] extends number ? K : never }[keyof Security];

/** The codes people sign in with, how long they stay signed in, when the owner is alerted, and how long the log is kept. */
export const SecuritySection = memo(function SecuritySection({ value, onChange, alertsMailed, jumpTo }: { value: Security; onChange: (next: Security) => void; alertsMailed: boolean; jumpTo: (id: string) => void }) {
  const set = <K extends keyof Security>(key: K, next: Security[K]) => onChange({ ...value, [key]: next });
  /** One number of this section on its line. The limits are the server's; they are said in words when it refuses. */
  const number = (key: NumberKey, min: number, max: number, label: string, hint: string, unit: string, step = 1) => {
    const path = `security.${key}`;
    return (
      <Line path={path} range={[min, max]} htmlFor={fieldId(path)} label={label} hint={hint}>
        <NumberField id={fieldId(path)} label={label} value={value[key]} onChange={(n) => set(key, n)} min={min} max={max} step={step} />
        {/* One width for every unit, the longest one's, so that the numbers of a box line up. */}
        <Unit className="w-[68px]">{unit}</Unit>
      </Line>
    );
  };
  const toggle = (key: "lockdown" | "bindSession" | "notifyNewDevice" | "blockTor", label: string, hint: string) => {
    const path = `security.${key}`;
    return (
      <Line path={path} htmlFor={fieldId(path)} label={label} hint={hint}>
        <Switch id={fieldId(path)} on={value[key]} onChange={(on) => set(key, on)} label={label} />
      </Line>
    );
  };
  // The list of countries is typed as text, "CA, US"; what is kept is the two-letter codes found in it.
  const [typed, setTyped] = useState(() => value.countries.join(", "));
  const typeCountries = (text: string) => {
    setTyped(text);
    set("countries", [...new Set(text.toUpperCase().split(/[^A-Z]+/).filter((code) => code.length === 2))]);
  };
  const tell = t("Prévenir une adresse sans accès", "Tell an address it has no access");
  const keepAll = value.keepLogDays === 0;
  return (
    <Group id="security" title={t("Sécurité", "Security")} lead={t("Comment on entre, combien de temps on reste connecté, et ce qui vous est signalé.", "How people get in, how long they stay signed in, and what is brought to your attention.")}>
      <Panel
        title={t("Fermer la salle", "Closing the room")}
        description={t("Le bouton d’urgence : si quelque chose vous inquiète, fermez d’abord, regardez ensuite.", "The emergency switch: if something worries you, close first, look afterwards.")}
      >
        <Box>
          {toggle(
            "lockdown",
            t("Salle fermée", "Room closed"),
            t(
              "Activé : plus aucun invité n’entre ni ne reste, aucune demande et aucune clé n’est acceptée. Vous seul pouvez vous connecter. Rien n’est retiré à personne : en rouvrant, chacun retrouve son accès.",
              "On: no guest gets in or stays in, and no request or key is taken. Only you can sign in. Nothing is taken from anyone: when you open again, everyone has their access back.",
            ),
          )}
        </Box>
      </Panel>

      <Panel
        title={t("Protection des accès", "Protecting access")}
        description={t("Ce qui rend un accès volé ou prêté plus difficile à utiliser, et plus vite remarqué.", "What makes a stolen or lent access harder to use, and sooner noticed.")}
      >
        <Box>
          {toggle(
            "bindSession",
            t("Lier chaque session à son navigateur", "Tie each session to its browser"),
            t(
              "Une session utilisée depuis un autre navigateur que celui qui l’a ouverte est coupée, et vous êtes alerté : c’est le signe d’une session copiée.",
              "A session used from a browser other than the one that opened it is ended, and you are alerted: it is the sign of a copied session.",
            ),
          )}
          {toggle(
            "notifyNewDevice",
            t("Prévenir d’une connexion depuis un nouveau navigateur", "Tell of a sign-in from a new browser"),
            t(
              "La personne reçoit un courriel quand son accès sert depuis un navigateur qui ne s’y était jamais connecté. Vous aussi, pour le vôtre.",
              "The person is emailed when their access is used from a browser that had not signed in with it before. So are you, for yours.",
            ),
          )}
          {number("maxOpensPerDay", 0, 100000, t("Documents par jour, par licence", "Documents a day, per license"), t("Au-delà, plus rien ne s’ouvre jusqu’au lendemain et vous êtes alerté. 0 : aucune limite.", "Past it, nothing more opens until the next day and you are alerted. 0: no limit."), t("documents", "documents"), 5)}
        </Box>
      </Panel>

      <Panel
        title={t("D’où viennent les invités", "Where guests come from")}
        description={t(
          "Le pays est celui du réseau par lequel la personne arrive. Un réseau privé (VPN) peut en afficher un autre : c’est un obstacle de plus, pas une preuve. Vous n’y êtes jamais soumis vous-même.",
          "The country is that of the network the person comes through. A private network (VPN) can show another one: this is one more obstacle, not proof. You are never held to it yourself.",
        )}
      >
        <Box className="!py-2.5">
          <Field path="security.countryMode">
            <RadioList
              name={fieldId("security.countryMode")}
              label={t("Pays acceptés", "Countries accepted")}
              value={value.countryMode}
              onChange={(next) => set("countryMode", next as Security["countryMode"])}
              options={[
                { id: "any", label: t("Tous les pays", "Any country"), hint: t("Aucune restriction.", "No restriction.") },
                { id: "allow", label: t("Seulement les pays listés", "Only the countries listed"), hint: t("Un invité dont le pays n’est pas connu est refusé.", "A guest whose country is not known is refused.") },
                { id: "block", label: t("Tous, sauf les pays listés", "All but the countries listed"), hint: t("Les autres entrent comme d’habitude.", "The others come in as usual.") },
              ]}
            />
            {value.countryMode !== "any" && (
              <div className="pb-1.5 pl-[26px]">
                <input
                  id={fieldId("security.countries")}
                  value={typed}
                  onChange={(e) => typeCountries(e.target.value)}
                  placeholder="CA, US, FR"
                  spellCheck={false}
                  aria-label={t("Codes de pays à deux lettres, séparés par des virgules", "Two-letter country codes, separated by commas")}
                  className={`${INPUT} max-w-[420px] font-mono uppercase tracking-[0.06em]`}
                />
                <p data-countries-kept className="mt-1.5 text-[12px] leading-[17px] text-neutral-500">
                  {value.countries.length
                    ? t(`Retenus : ${value.countries.join(", ")}`, `Kept: ${value.countries.join(", ")}`)
                    : value.countryMode === "allow"
                      ? t("Aucun pays retenu : avec cette règle, aucun invité ne pourrait entrer.", "No country kept: with this rule, no guest could come in.")
                      : t("Codes à deux lettres : CA pour le Canada, US pour les États-Unis, FR pour la France.", "Two-letter codes: CA for Canada, US for the United States, FR for France.")}
                </p>
              </div>
            )}
          </Field>
        </Box>
        <Box>
          {toggle("blockTor", t("Refuser le réseau Tor", "Refuse the Tor network"), t("Tor cache d’où vient une personne. Activé : un invité qui arrive par là n’entre pas.", "Tor hides where a person comes from. On: a guest who arrives through it does not get in."))}
        </Box>
      </Panel>

      <Panel
        title={t("Codes envoyés par courriel", "Codes sent by email")}
        description={t("Personne n’a de mot de passe ici : on prouve qu’une adresse est la sienne en tapant le code qui y est envoyé.", "Nobody has a password here: a person proves an address is theirs by typing the code sent to it.")}
      >
        <Box>
          {number("codeDigits", 6, 10, t("Chiffres dans un code", "Digits in a code"), t("Plus un code a de chiffres, plus il est difficile à deviner, et plus il est long à taper.", "The more digits a code has, the harder it is to guess, and the longer it takes to type."), t("chiffres", "digits"))}
          {number("codeMinutes", 3, 30, t("Durée de validité d’un code", "How long a code stays good"), t("Passé ce délai, il faut en demander un nouveau.", "After that, a new one has to be asked for."), t("minutes", "minutes"))}
          {number("codeAttempts", 3, 10, t("Essais permis", "Tries allowed"), t("Le nombre de codes erronés que l’on peut taper avant que le code cesse de fonctionner.", "How many wrong codes may be typed before the code stops working."), t("essais", "tries"))}
          <Line
            path="security.tellUnknown"
            htmlFor={fieldId("security.tellUnknown")}
            label={tell}
            hint={t(
              "Activé : quand quelqu’un tente de se connecter avec une adresse qui n’a aucun accès, cette adresse reçoit un message qui le lui dit, une fois par jour au plus. La page de connexion, elle, ne dit jamais si une adresse a un accès.",
              "On: when someone tries to sign in with an address that has no access, that address receives a message saying so, once a day at most. The sign-in page itself never says whether an address has access.",
            )}
          >
            <Switch id={fieldId("security.tellUnknown")} on={value.tellUnknown} onChange={(on) => set("tellUnknown", on)} label={tell} />
          </Line>
        </Box>
      </Panel>

      <Panel title={t("Rester connecté", "Staying signed in")} description={t("Après ce temps, un nouveau code est demandé.", "After this time, a new code is asked for.")}>
        <Box>
          {number("guestSessionDays", 1, 30, t("Les invités", "Guests"), t("Combien de temps un invité reste connecté sur un appareil. Sa licence peut se terminer avant.", "How long a guest stays signed in on a device. Their license may end sooner."), t("jours", "days"))}
          {number("ownerSessionHours", 1, 72, t("Vous, le propriétaire", "You, the owner"), t("Combien de temps vous restez connecté à la console.", "How long you stay signed in to the console."), t("heures", "hours"))}
          {number("ownerIdleMinutes", 5, 240, t("Vous, sans activité", "You, when idle"), t("Vous êtes déconnecté après ce temps sans rien faire.", "You are signed out after this long without doing anything."), t("minutes", "minutes"), 5)}
          <Aside>
            {t(
              "Ces durées valent à partir de la prochaine connexion : les personnes connectées en ce moment gardent celle qu’elles ont reçue. Pour les invités, le temps sans activité se règle avec chaque type de licence.",
              "These apply from the next sign-in: whoever is signed in now keeps the time they were given. For guests, the time allowed without activity is set with each license type.",
            )}
          </Aside>
        </Box>
      </Panel>

      <Panel
        title={t("Alertes", "Alerts")}
        description={
          <>
            {t("Une alerte est inscrite au journal. ", "An alert is written to the log. ")}
            {alertsMailed ? t("Elle vous est aussi envoyée par courriel. ", "It is also emailed to you. ") : t("Elle ne vous est pas envoyée par courriel en ce moment. ", "It is not emailed to you at the moment. ")}
            <Jump onClick={() => jumpTo("settings-mail")}>{t("Régler les courriels", "Set the emails")}</Jump>
          </>
        }
      >
        <Box>
          {number("alertOpensPerHour", 5, 1000, t("Documents ouverts en une heure", "Documents opened in an hour"), t("Vous êtes alerté quand une même licence ouvre autant de documents en une heure.", "You are alerted when one license opens this many documents within an hour."), t("documents", "documents"), 5)}
          {number("alertWrongCodes", 3, 50, t("Codes erronés en une heure", "Wrong codes in an hour"), t("Vous êtes alerté quand autant de codes erronés sont tapés pour une même adresse en une heure.", "You are alerted when this many wrong codes are typed for one address within an hour."), t("codes", "codes"))}
        </Box>
      </Panel>

      <Panel title={t("Journal", "Log")} description={t("Le journal garde la trace de qui a fait quoi. Une entrée retirée ne revient pas.", "The log keeps track of who did what. An entry removed does not come back.")}>
        <Box className="!py-2.5">
          <Field path="security.keepLogDays" range={[0, 3650]}>
            <RadioList
              name={fieldId("security.keepLogDays")}
              label={t("Durée de conservation du journal", "How long the log is kept")}
              value={keepAll ? "all" : "some"}
              // A year is where "only the most recent" starts from; the number next to it says the rest.
              onChange={(next) => set("keepLogDays", next === "all" ? 0 : 365)}
              options={[
                { id: "all", label: t("Tout garder", "Keep everything"), hint: t("Aucune entrée n’est jamais retirée.", "No entry is ever removed.") },
                {
                  id: "some",
                  label: t("Ne garder que les plus récentes", "Keep only the most recent"),
                  hint: t("Les entrées plus anciennes sont retirées. La vérification du journal continue de fonctionner sur ce qui reste.", "Older entries are removed. Checking that the log is intact keeps working on what remains."),
                },
              ]}
            />
            {/* Zero is how the settings say "everything": in this field it would silently flip the choice above, so the least it takes is one day. */}
            {!keepAll && (
              <div className="flex flex-wrap items-center gap-2 pb-1.5 pl-[26px]">
                <Unit>{t("Garder", "Keep")}</Unit>
                <NumberField id={fieldId("security.keepLogDays")} label={t("Jours de journal gardés", "Days of log kept")} value={value.keepLogDays} onChange={(n) => set("keepLogDays", Math.max(1, n))} min={1} max={3650} step={30} />
                <Unit>{t("jours", "days")}</Unit>
              </div>
            )}
          </Field>
        </Box>
      </Panel>
    </Group>
  );
});
