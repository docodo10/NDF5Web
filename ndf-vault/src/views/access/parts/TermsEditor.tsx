"use client";

/**
 * What a license allows and how long it lasts, as a form. The same form
 * edits a license type, adjusts a type for one person when approving or
 * issuing, and changes a license already issued.
 */
import clsx from "clsx";
import type { Level, LicenseTerms, LicenseTiming, LicenseType, Protection } from "@/access/contract";
import { FieldError, SELECT } from "@/components/access/kit";
import { Field, INPUT, Toggle } from "@/components/dialog-kit";
import { fieldProblem, levelHint, levelLabel, ROOM_PROTECTION } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import { useVault } from "@/lib/store";

export type TermsValue = LicenseTerms & LicenseTiming;

/** The terms and timing of a type, as the form holds them. */
export const termsOf = (type: Pick<LicenseType, keyof TermsValue>): TermsValue => ({
  level: type.level, folders: type.folders, protection: type.protection, allowDownload: type.allowDownload, maxDevices: type.maxDevices, requireTerms: type.requireTerms, requireNda: type.requireNda, idleMinutes: type.idleMinutes,
  durationDays: type.durationDays, starts: type.starts, activateWithinDays: type.activateWithinDays,
});

/** What a new type starts from. */
export const DEFAULT_TERMS: TermsValue = { level: 1, folders: ["*"], protection: "view", allowDownload: false, maxDevices: 2, requireTerms: true, requireNda: false, idleMinutes: 60, durationDays: 14, starts: "activation", activateWithinDays: 30 };

const IDLE = [15, 30, 60, 120, 240, 480];
const number = (raw: string, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(raw));
  return Number.isFinite(n) && raw.trim() !== "" ? Math.min(max, Math.max(min, n)) : fallback;
};

/**
 * `timing` false leaves out how long the license lasts: for a license already
 * issued, time is changed by extending it, not here.
 * `errors` are the server's remarks, by field name ("level", "folders"…).
 */
export function TermsEditor({ value, onChange, errors = {}, idPrefix, timing = true }: { value: TermsValue; onChange: (next: TermsValue) => void; errors?: Record<string, string>; idPrefix: string; timing?: boolean }) {
  const { folders } = useVault();
  const set = <K extends keyof TermsValue>(key: K, next: TermsValue[K]) => onChange({ ...value, [key]: next });
  const all = value.folders.includes("*");
  // The numbered folders of the index, and what sits directly under them.
  const roots = folders.filter((f) => f.parentId === null).map((f) => f.id);
  const listed = folders.filter((f) => f.parentId !== null && roots.includes(f.parentId)).flatMap((top) => [{ folder: top, depth: 0 }, ...folders.filter((f) => f.parentId === top.id).map((child) => ({ folder: child, depth: 1 }))]);
  const toggleFolder = (id: string) => set("folders", value.folders.includes(id) ? value.folders.filter((f) => f !== id) : [...value.folders.filter((f) => f !== "*"), id]);

  return (
    <div data-terms-editor>
      <div className="grid gap-x-4 sm:grid-cols-2">
        <Field label={t("Niveau", "Level")} hint={levelHint(value.level)}>
          <select id={`${idPrefix}-level`} value={value.level} onChange={(e) => set("level", Number(e.target.value) as Level)} className={SELECT}>
            {[1, 2, 3].map((level) => (
              <option key={level} value={level}>
                {levelLabel(level)}
              </option>
            ))}
          </select>
          <FieldError>{fieldProblem(errors.level)}</FieldError>
        </Field>
        <Field label={t("Protection des documents", "Document protection")} hint={t("La protection la plus faible appliquée à ce que cette licence ouvre.", "The least protection applied to what this license opens.")}>
          <select
            id={`${idPrefix}-protection`}
            value={value.protection}
            onChange={(e) => onChange({ ...value, protection: e.target.value as Protection, allowDownload: e.target.value === "standard" ? value.allowDownload : false })}
            className={SELECT}
          >
            {(["standard", "view", "high"] as const).map((p) => (
              <option key={p} value={p}>
                {ROOM_PROTECTION[p]}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <fieldset className="mb-4">
        <legend className="mb-1.5 text-[12.5px] font-medium text-neutral-700">{t("Dossiers ouverts", "Folders opened")}</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] text-ink">
          <label className="flex items-center gap-2">
            <input type="radio" name={`${idPrefix}-scope`} checked={all} onChange={() => set("folders", ["*"])} className="accent-ink" />
            {t("Tous les dossiers", "All folders")}
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name={`${idPrefix}-scope`} checked={!all} onChange={() => set("folders", [])} className="accent-ink" />
            {t("Seulement ceux-ci", "Only these")}
          </label>
        </div>
        {!all && (
          <div className="scroll-quiet mt-2 max-h-44 overflow-y-auto rounded-lg border border-line p-2">
            {listed.map(({ folder, depth }) => (
              <label key={folder.id} className="flex items-center gap-2 rounded-md px-1.5 py-1 text-[13px] text-ink hover:bg-subtle" style={{ paddingLeft: 6 + depth * 18 }}>
                <input type="checkbox" checked={value.folders.includes(folder.id)} onChange={() => toggleFolder(folder.id)} className="accent-ink" />
                {folder.index && <span className="w-5 text-[12px] font-semibold tabular-nums text-neutral-400">{folder.index}</span>}
                <span className="truncate">{folder.name}</span>
              </label>
            ))}
          </div>
        )}
        {!all && <p className="mt-1.5 text-[12px] text-neutral-500">{t("Un dossier coché ouvre aussi ses sous-dossiers.", "A ticked folder also opens its subfolders.")}</p>}
        <FieldError>{fieldProblem(errors.folders)}</FieldError>
      </fieldset>

      {timing && (
        <div className="grid gap-x-4 sm:grid-cols-2">
          <Field label={t("Durée", "Duration")}>
            <div className="flex items-center gap-2">
              <select id={`${idPrefix}-ends`} value={value.durationDays === null ? "none" : "days"} onChange={(e) => set("durationDays", e.target.value === "none" ? null : (value.durationDays ?? 30))} className={clsx(SELECT, "min-w-0 flex-1")}>
                <option value="days">{t("Un nombre de jours", "A number of days")}</option>
                <option value="none">{t("Sans date de fin", "No end date")}</option>
              </select>
              {value.durationDays !== null && (
                <input id={`${idPrefix}-days`} type="number" min={1} max={3650} value={value.durationDays} onChange={(e) => set("durationDays", number(e.target.value, 1, 3650, 1))} aria-label={t("Nombre de jours", "Number of days")} className={clsx(INPUT, "w-24")} />
              )}
            </div>
            <FieldError>{fieldProblem(errors.durationDays)}</FieldError>
          </Field>
          {value.durationDays !== null && (
            <Field label={t("Les jours comptent à partir de", "The days count from")}>
              <select id={`${idPrefix}-starts`} value={value.starts} onChange={(e) => set("starts", e.target.value as TermsValue["starts"])} className={SELECT}>
                <option value="activation">{t("La première connexion", "The first sign-in")}</option>
                <option value="issue">{t("L’émission de la licence", "The day the license is issued")}</option>
              </select>
            </Field>
          )}
          <Field label={t("Délai pour s’en servir", "Deadline to start using it")} hint={t("Une licence jamais utilisée dans ce délai s’éteint.", "A license never used within this time lapses.")}>
            <div className="flex items-center gap-2">
              <select id={`${idPrefix}-deadline`} value={value.activateWithinDays === null ? "none" : "days"} onChange={(e) => set("activateWithinDays", e.target.value === "none" ? null : (value.activateWithinDays ?? 30))} className={clsx(SELECT, "min-w-0 flex-1")}>
                <option value="days">{t("Un nombre de jours", "A number of days")}</option>
                <option value="none">{t("Aucun délai", "No deadline")}</option>
              </select>
              {value.activateWithinDays !== null && (
                <input id={`${idPrefix}-within`} type="number" min={1} max={365} value={value.activateWithinDays} onChange={(e) => set("activateWithinDays", number(e.target.value, 1, 365, 1))} aria-label={t("Nombre de jours", "Number of days")} className={clsx(INPUT, "w-24")} />
              )}
            </div>
          </Field>
        </div>
      )}

      <div className="grid gap-x-4 sm:grid-cols-2">
        <Field label={t("Appareils en même temps", "Devices at once")}>
          <input id={`${idPrefix}-devices`} type="number" min={1} max={10} value={value.maxDevices} onChange={(e) => set("maxDevices", number(e.target.value, 1, 10, 1))} className={INPUT} />
          <FieldError>{fieldProblem(errors.maxDevices)}</FieldError>
        </Field>
        <Field label={t("Déconnexion après inactivité", "Sign out when idle for")}>
          <select id={`${idPrefix}-idle`} value={value.idleMinutes} onChange={(e) => set("idleMinutes", Number(e.target.value))} className={SELECT}>
            {[...new Set([...IDLE, value.idleMinutes])].sort((a, b) => a - b).map((m) => (
              <option key={m} value={m}>
                {m < 60 ? t(`${m} minutes`, `${m} minutes`) : t(`${m / 60} h`, `${m / 60} h`)}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div className="rounded-lg border border-line px-3 py-1">
        <Toggle on={value.allowDownload} onChange={(on) => onChange({ ...value, allowDownload: on, protection: on ? "standard" : value.protection })} label={t("Téléchargement permis", "Downloads allowed")} hint={t("Seulement avec la protection Standard, et pour les documents qui le permettent.", "Only with Standard protection, and for documents that allow it.")} />
        <div className="h-px bg-hair" />
        <Toggle on={value.requireTerms} onChange={(on) => set("requireTerms", on)} label={t("Conditions d’accès à accepter", "Terms of access to accept")} />
        <div className="h-px bg-hair" />
        <Toggle on={value.requireNda} onChange={(on) => set("requireNda", on)} label={t("Entente de confidentialité à accepter", "Confidentiality agreement to accept")} />
      </div>
    </div>
  );
}
