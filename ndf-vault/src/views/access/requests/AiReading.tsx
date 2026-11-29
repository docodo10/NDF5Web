"use client";

/**
 * What the AI made of one request. It is advice, and is shown as advice: in
 * a block of its own, under its own name, with the model that wrote it and
 * when, apart from what the applicant wrote and from what the rules counted.
 */
import { Sparkles } from "lucide-react";
import type { AccessSettings, Application, Assessment, LicenseType } from "@/access/contract";
import { When } from "@/components/access/kit";
import { Button } from "@/components/ui";
import { useAct, useOwnerApi } from "@/lib/access/provider";
import { say } from "@/lib/access/texts";
import { localized, t } from "@/lib/i18n";
import { AdviceBadge, AiRefusal, DemoAiNote, Section, Spinner, useConnectedAi } from "./parts";
import { categoryLabel, isWaiting } from "./words";

const CONFIDENCE: Record<Assessment["confidence"], string> = localized({ low: ["Faible", "Low"], medium: ["Moyenne", "Medium"], high: ["Élevée", "High"] });

/** How far this reading moves the importance, as the owner's settings have it. */
function weightText(application: Application, assessment: Assessment, settings: AccessSettings | undefined): string {
  if (!settings || !isWaiting(application)) return "";
  if (application.flags.includes("blocked_domain")) {
    return t("Ce domaine est exclu : la demande reste au bas de la file, quoi qu’en dise l’IA.", "This domain is shut out: the request stays at the bottom of the queue whatever the AI reads.");
  }
  if (application.prioritySource === "owner") {
    return t("Vous avez réglé l’importance à la main : cette lecture ne la change pas.", "You set the importance by hand: this reading does not change it.");
  }
  const weight = settings.ai.weight;
  if (weight <= 0) return t("Vos réglages ne donnent aucun poids à cette lecture : l’importance suit vos règles seules.", "Your settings give this reading no weight: the importance follows your rules alone.");
  if (assessment.confidence === "low") {
    return t(`L’IA se dit peu sûre : sa lecture compte alors pour moitié moins, soit ${weight / 2} % de l’importance.`, `The AI says it is unsure: its reading then counts half as much, ${weight / 2}% of the importance.`);
  }
  return t(`Vos réglages laissent cette lecture compter pour ${weight} % de l’importance ; vos règles font le reste.`, `Your settings let this reading count for ${weight}% of the importance; your rules do the rest.`);
}

export function AiReading({ application, settings, types, onChanged }: { application: Application; settings: AccessSettings | undefined; types: LicenseType[] | undefined; onChanged: () => Promise<void> }) {
  const api = useOwnerApi();
  const act = useAct();
  const connected = useConnectedAi(act.error);
  const assessment = application.assessment;
  const waiting = isWaiting(application);

  const read = async () => {
    const updated = await act.run(() => api.admin.applications.assess(application.id));
    // The reading may have moved the request in the queue: what is on screen is read again from the server.
    if (updated) await onChanged();
  };

  const suggested = assessment?.suggestedTypeId ? types?.find((type) => type.id === assessment.suggestedTypeId) : undefined;
  const weight = assessment ? weightText(application, assessment, settings) : "";
  const fact = "flex items-baseline justify-between gap-4 border-t border-hair py-2 text-[13px] first:border-t-0";

  return (
    <Section
      name="ai"
      title={
        <>
          {t("Lecture de l’IA", "AI reading")}
          <AdviceBadge />
        </>
      }
    >
      <div data-ai-state={act.busy ? "reading" : assessment ? "read" : "unread"}>
        {assessment ? (
          <div data-assessment className="space-y-3.5">
            <blockquote data-ai-summary className="border-l-2 border-neutral-300 pl-3 text-[13.5px] leading-[21px] text-ink">
              {assessment.summary || <span className="text-neutral-500">{t("L’IA n’a pas donné de résumé.", "The AI gave no summary.")}</span>}
            </blockquote>

            {assessment.reasons.length > 0 && (
              <div>
                <h4 className="text-[12px] font-medium text-neutral-500">{t("Ses raisons", "Its reasons")}</h4>
                <ul data-ai-reasons className="mt-1 list-disc space-y-0.5 pl-[18px] text-[13px] leading-[19px] text-neutral-800 marker:text-neutral-300">
                  {assessment.reasons.map((reason, i) => (
                    <li key={i}>{reason}</li>
                  ))}
                </ul>
              </div>
            )}

            {assessment.flags.length > 0 && (
              <div>
                <h4 className="text-[12px] font-medium text-neutral-500">{t("À vérifier, selon elle", "Worth checking, it says")}</h4>
                <ul data-ai-flags className="mt-1 list-disc space-y-0.5 pl-[18px] text-[13px] leading-[19px] text-neutral-800 marker:text-amber-400">
                  {assessment.flags.map((flag, i) => (
                    <li key={i}>{flag}</li>
                  ))}
                </ul>
              </div>
            )}

            <dl>
              <div className={fact}>
                <dt className="text-neutral-500">{t("Importance, selon elle", "Importance, in its reading")}</dt>
                <dd data-ai-priority className="text-right font-medium tabular-nums text-ink">
                  {t(`${assessment.priority} sur 100`, `${assessment.priority} out of 100`)}
                </dd>
              </div>
              <div className={fact}>
                <dt className="text-neutral-500">{t("Sa confiance", "Its confidence")}</dt>
                <dd data-ai-confidence={assessment.confidence} className="text-right font-medium text-ink">
                  {CONFIDENCE[assessment.confidence]}
                </dd>
              </div>
              {suggested && (
                <div className={fact}>
                  <dt className="text-neutral-500">{t("Licence qu’elle suggère", "License it suggests")}</dt>
                  <dd data-ai-type={suggested.id} className="text-right font-medium text-ink">
                    {say(suggested.name)}
                  </dd>
                </div>
              )}
              {assessment.category && (
                <div className={fact}>
                  <dt className="text-neutral-500">{t("Catégorie qu’elle aurait choisie", "Category it would have chosen")}</dt>
                  <dd className="text-right font-medium text-ink">{categoryLabel(settings, assessment.category)}</dd>
                </div>
              )}
            </dl>

            {weight && <p className="text-[12.5px] leading-[18px] text-neutral-600">{weight}</p>}

            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-hair pt-3">
              <p data-ai-model className="text-[12px] leading-[17px] text-neutral-500">
                {t("Écrit par", "Written by")} <span className="font-medium text-neutral-700">{assessment.model}</span> · <When iso={assessment.at} />
              </p>
              {waiting && (
                <Button size="sm" icon={act.busy ? Spinner : Sparkles} disabled={act.busy} onClick={() => void read()} data-ai-ask>
                  {act.busy ? t("Lecture…", "Reading…") : t("Relire", "Read again")}
                </Button>
              )}
            </div>
          </div>
        ) : waiting ? (
          <div>
            <p className="text-[13px] leading-[19px] text-neutral-600">
              {t("L’IA n’a pas lu cette demande. Elle peut la résumer, dire ce qui mérite d’être vérifié et suggérer une licence. Elle conseille ; vous décidez.", "The AI has not read this request. It can sum it up, say what is worth checking and suggest a license. It advises; you decide.")}
            </p>
            <div className="mt-3">
              <Button icon={act.busy ? Spinner : Sparkles} disabled={act.busy} onClick={() => void read()} data-ai-ask>
                {act.busy ? t("Lecture…", "Reading…") : t("Demander à l’IA de la lire", "Ask the AI to read it")}
              </Button>
            </div>
            <p className="mt-2.5 text-[12px] leading-[17px] text-neutral-500">
              {t(`Ce que ${application.name} a écrit, avec son nom et son adresse, est alors envoyé à l’IA.`, `What ${application.name} wrote, with their name and address, is then sent to the AI.`)}
              <DemoAiNote />
            </p>
          </div>
        ) : (
          <p className="text-[13px] leading-[19px] text-neutral-500">{t("L’IA n’a pas lu cette demande avant qu’elle soit décidée.", "The AI did not read this request before it was decided.")}</p>
        )}

        {act.error && (
          <div className="mt-3">
            <AiRefusal error={act.error} connected={connected} none={t("Rien n’a été envoyé. L’importance de chaque demande suit alors vos règles seules.", "Nothing was sent. The importance of each request then follows your rules alone.")} />
          </div>
        )}
      </div>
    </Section>
  );
}
