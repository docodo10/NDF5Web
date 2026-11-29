"use client";

/**
 * Asking for more time on a license. The request goes to the owner as a
 * question of its own kind; nothing changes until the owner decides.
 */
import clsx from "clsx";
import { useState } from "react";
import { ErrorNote, TEXTAREA } from "@/components/access/kit";
import { ModalShell } from "@/components/dialog-kit";
import { Button } from "@/components/ui";
import { LIMITS } from "@/access/contract";
import { useAct, useVisitorApi } from "@/lib/access/provider";
import { fieldProblem, formatDay } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import { useToast } from "../frame";
import { usePortal, useRefusal } from "./context";
import { FIELD, LabeledField } from "./parts";

export function MoreTimeDialog({ onClose }: { onClose: () => void }) {
  const api = useVisitorApi();
  const { room, setQuestions } = usePortal();
  const notify = useToast();
  const act = useAct();
  useRefusal(act.error);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const fields = act.error?.code === "invalid" ? act.error.fields : {};

  const send = async () => {
    const questions = await act.run(() => api.portal.ask({ kind: "extension", subject, body }));
    if (!questions) return;
    setQuestions(questions);
    notify(t("Votre demande est envoyée.", "Your request has been sent."));
    onClose();
  };

  // One tap answers the question for most people; the field stays free for anything else.
  const choices = [t("Une semaine de plus", "One more week"), t("Deux semaines de plus", "Two more weeks"), t("Un mois de plus", "One more month")];
  const ends = room.license.expiresAt;

  return (
    <ModalShell
      title={t("Demander plus de temps", "Ask for more time")}
      description={t(
        "Votre demande va à la personne qui gère cette salle. C’est elle qui décide ; sa réponse apparaîtra sous « Questions ».",
        "Your request goes to the person who manages this room. They decide; their answer will appear under “Questions”.",
      )}
      onClose={onClose}
      onSubmit={() => void send()}
      footer={
        <>
          <Button onClick={onClose}>{t("Annuler", "Cancel")}</Button>
          <Button type="submit" variant="primary" disabled={act.busy} data-send-more-time>
            {t("Envoyer la demande", "Send request")}
          </Button>
        </>
      }
    >
      <LabeledField
        id="more-time-subject"
        label={t("De combien de temps avez-vous besoin ?", "How much more time do you need?")}
        hint={ends ? t(`Votre licence se termine le ${formatDay(ends)}.`, `Your license ends on ${formatDay(ends)}.`) : undefined}
        error={fieldProblem(fields.subject)}
      >
        <div className="mb-2 flex flex-wrap gap-1.5">
          {choices.map((choice) => {
            const on = subject === choice;
            return (
              <button
                key={choice}
                type="button"
                aria-pressed={on}
                onClick={() => setSubject(choice)}
                className={clsx(
                  "h-8 rounded-lg border px-3 text-[12.5px] font-medium shadow-xs transition-colors duration-150 max-sm:h-9",
                  on ? "border-ink bg-ink text-white" : "border-line bg-white text-neutral-700 hover:bg-subtle",
                )}
              >
                {choice}
              </button>
            );
          })}
        </div>
        {/* Not focused on arrival: on a phone the keyboard would cover the choices above. */}
        <input
          id="more-time-subject"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          maxLength={LIMITS.subject}
          autoComplete="off"
          aria-invalid={fields.subject ? true : undefined}
          aria-describedby={ends ? "more-time-subject-hint" : undefined}
          placeholder={t("Par exemple : deux semaines de plus", "For example: two more weeks")}
          className={FIELD}
        />
      </LabeledField>
      <LabeledField id="more-time-body" label={t("Pourquoi (facultatif)", "Why (optional)")} error={fieldProblem(fields.body)}>
        <textarea id="more-time-body" value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={LIMITS.body} aria-invalid={fields.body ? true : undefined} className={clsx(TEXTAREA, "max-sm:text-[16px]")} />
      </LabeledField>
      {act.error && act.error.code !== "invalid" && act.error.code !== "unauthorized" && (
        <div className="mt-4">
          <ErrorNote error={act.error} />
        </div>
      )}
    </ModalShell>
  );
}
