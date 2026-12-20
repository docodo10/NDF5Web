"use client";

import clsx from "clsx";
import { X } from "lucide-react";
import { memo, useState } from "react";
import type { AccessSettings, LicenseType } from "@/access/contract";
import { INPUT } from "@/components/dialog-kit";
import { Button } from "@/components/ui";
import type { Loaded } from "@/lib/access/provider";
import { errorText, say } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import type { TabProps } from "../AccessView";
import { MAX } from "./model";
import { Box, Field, fieldId, Group, Jump, Line, NumberField, Panel, RadioList, Select, Stack, Unit } from "./parts";

type Licenses = AccessSettings["licenses"];

/** What every new license starts from, and what happens around its end. */
export const LicensesSection = memo(function LicensesSection({ value, onChange, types, go }: { value: Licenses; onChange: (next: Licenses) => void; types: Loaded<LicenseType[]>; go: TabProps["go"] }) {
  const set = <K extends keyof Licenses>(key: K, next: Licenses[K]) => onChange({ ...value, [key]: next });
  const open = (types.data ?? []).filter((type) => !type.archived);
  const known = (types.data ?? []).find((type) => type.id === value.defaultTypeId);
  const proposed = t("Type proposé en premier", "Type proposed first");
  const prefix = t("Début des numéros de licence", "Start of license numbers");
  return (
    <Group
      id="licenses"
      title={t("Licences", "Licenses")}
      lead={t("Ce qui vaut pour toutes les licences. Ce qu’une licence ouvre et combien de temps elle dure se règle par type, sous « Licences ».", "What holds for every license. What a license opens and how long it lasts is set type by type, under “Licenses”.")}
    >
      <Panel
        title={t("Nouvelles licences", "New licenses")}
        description={
          <>
            {t("Le point de départ quand vous approuvez une demande ou émettez une licence. ", "Where things start when you approve a request or issue a license. ")}
            <Jump onClick={() => go("licenses")}>{t("Voir les licences et leurs types", "See the licenses and their types")}</Jump>
          </>
        }
      >
        <Box>
          <Line
            path="licenses.defaultTypeId"
            words={t("Ce type de licence n’existe plus. Choisissez-en un autre.", "This license type no longer exists. Choose another one.")}
            htmlFor={fieldId("licenses.defaultTypeId")}
            label={proposed}
            hint={
              <>
                {t("Le type déjà choisi quand vous approuvez une demande. Vous pouvez toujours en prendre un autre à ce moment-là.", "The type already selected when you approve a request. You can always pick another one then.")}
                {types.error && !types.data && <span className="block text-red-600">{t("Les types de licence n’ont pas pu être chargés. ", "The license types could not be loaded. ")}{errorText(types.error)}</span>}
              </>
            }
          >
            <Select id={fieldId("licenses.defaultTypeId")} value={value.defaultTypeId} onChange={(e) => set("defaultTypeId", e.target.value)}>
              <option value="">{t("Aucun : je choisis chaque fois", "None: I choose each time")}</option>
              {open.map((type) => (
                <option key={type.id} value={type.id}>
                  {say(type.name)}
                </option>
              ))}
              {value.defaultTypeId && !open.some((type) => type.id === value.defaultTypeId) && (
                <option value={value.defaultTypeId}>{known ? t(`${say(known.name)} (type archivé)`, `${say(known.name)} (archived type)`) : types.data ? t("Un type qui n’existe plus", "A type that no longer exists") : t("Le type déjà choisi", "The type already chosen")}</option>
              )}
            </Select>
          </Line>
          <Line
            path="licenses.numberPrefix"
            htmlFor={fieldId("licenses.numberPrefix")}
            label={prefix}
            hint={t(
              `Un numéro de licence se lit ${value.numberPrefix || "…"}-L-20261219-7K3M : ce début, le jour où la licence est émise, puis quatre lettres et chiffres tirés au hasard. Il n’est pas attribué dans l’ordre : qui en tient un ne peut pas en déduire combien de personnes ont un accès. Lettres et chiffres seulement. Un changement vaut pour les licences émises ensuite.`,
              `A license number reads ${value.numberPrefix || "…"}-L-20261219-7K3M: this start, the day the license is issued, then four letters and digits drawn at random. It is not given in order: whoever holds one cannot work out from it how many people have access. Letters and digits only. A change applies to the licenses issued from then on.`,
            )}
          >
            {/* The server keeps capitals and digits only: what it would drop is not let in, so that what is shown is what is saved. */}
            <input id={fieldId("licenses.numberPrefix")} value={value.numberPrefix} onChange={(e) => set("numberPrefix", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} maxLength={MAX.prefix} autoCapitalize="characters" autoCorrect="off" spellCheck={false} className={clsx(INPUT, "!w-36 font-mono tracking-[0.04em]")} />
          </Line>
        </Box>
      </Panel>

      <Panel title={t("Avant la fin d’une licence", "Before a license ends")} description={t("Un courriel rappelle au titulaire que son accès se termine, et qu’il peut demander plus de temps.", "An email reminds the holder that their access is ending, and that they can ask for more time.")}>
        <Box>
          <Reminders value={value.remindDays} onChange={(next) => set("remindDays", next)} />
        </Box>
      </Panel>

      <Panel
        title={t("Un appareil de trop", "One device too many")}
        description={t("Chaque type de licence fixe le nombre d’appareils connectés en même temps. Ceci décide de ce qui arrive au suivant.", "Each license type sets how many devices may be signed in at once. This decides what happens to the next one.")}
      >
        <Box className="!py-2.5">
          <Field path="licenses.onDeviceLimit">
            <RadioList
              name={fieldId("licenses.onDeviceLimit")}
              label={t("Quand quelqu’un se connecte sur un appareil de trop", "When someone signs in on one device too many")}
              value={value.onDeviceLimit}
              onChange={(next) => set("onDeviceLimit", next)}
              options={[
                { id: "oldest-out", label: t("Déconnecter le plus ancien", "Sign the oldest one out"), hint: t("La nouvelle connexion réussit, et l’appareil connecté depuis le plus longtemps est déconnecté.", "The new sign-in works, and the device that has been signed in the longest is signed out.") },
                { id: "refuse", label: t("Refuser le nouveau", "Refuse the new one"), hint: t("La nouvelle connexion est refusée tant que le titulaire ne s’est pas déconnecté ailleurs.", "The new sign-in is refused until the holder has signed out somewhere else.") },
              ]}
            />
          </Field>
        </Box>
      </Panel>
    </Group>
  );
});

/** The days before the end on which a reminder goes out. */
function Reminders({ value, onChange }: { value: number[]; onChange: (next: number[]) => void }) {
  const [days, setDays] = useState(14);
  const full = value.length >= MAX.remindDays;
  const label = t("Rappels avant la fin", "Reminders before the end");
  // Kept from the furthest to the nearest, as the server keeps them.
  const add = () => onChange([...new Set([...value, Math.min(60, Math.max(1, days))])].sort((a, b) => b - a));
  return (
    <Stack path="licenses.remindDays" label={label} htmlFor="settings-reminder-days" hint={t("Jusqu’à 5 rappels, chacun de 1 à 60 jours avant la fin. Sans rappel dans la liste, aucun n’est envoyé.", "Up to 5 reminders, each from 1 to 60 days before the end. With none in the list, none is sent.")}>
      {value.length === 0 ? (
        <p className="mb-2 text-[13px] text-neutral-500">{t("Aucun rappel : les titulaires ne sont pas prévenus avant la fin.", "No reminder: holders are not told before the end.")}</p>
      ) : (
        <ul className="mb-2 flex flex-wrap gap-1.5" aria-label={label}>
          {value.map((day) => (
            <li key={day} data-reminder={day} className="inline-flex h-8 items-center rounded-lg border border-line bg-white pl-2.5 pr-0.5 text-[12.5px] font-medium text-neutral-700">
              {t(`${day} jour${day > 1 ? "s" : ""} avant`, `${day} day${day === 1 ? "" : "s"} before`)}
              <button
                type="button"
                aria-label={t(`Retirer le rappel à ${day} jour${day > 1 ? "s" : ""}`, `Remove the reminder at ${day} day${day === 1 ? "" : "s"}`)}
                onClick={() => onChange(value.filter((d) => d !== day))}
                className="relative flex size-7 shrink-0 items-center justify-center rounded-md text-neutral-400 transition-colors duration-150 before:absolute before:-inset-1 before:content-[''] hover:text-ink"
              >
                <X className="size-3.5" strokeWidth={2} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <NumberField id="settings-reminder-days" label={t("Jours avant la fin, pour un nouveau rappel", "Days before the end, for a new reminder")} value={days} onChange={setDays} min={1} max={60} />
        <Unit>{t("jours avant la fin", "days before the end")}</Unit>
        <Button size="sm" id="settings-add-reminder" onClick={add} disabled={full || value.includes(days) || days < 1 || days > 60}>
          {t("Ajouter ce rappel", "Add this reminder")}
        </Button>
      </div>
    </Stack>
  );
}
