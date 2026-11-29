"use client";

/**
 * The guest's questions to the owner, with the answers, and the form to ask
 * one. With no question asked yet, the form comes first; afterwards the
 * answers do, because they are what a guest comes back for.
 */
import clsx from "clsx";
import { LoaderCircle } from "lucide-react";
import { useRef, useState, type RefObject } from "react";
import type { RoomDocument, RoomQuestion } from "@/access/contract";
import { LIMITS } from "@/access/contract";
import { Badge, ErrorNote, SELECT, TEXTAREA, When, type Tone } from "@/components/access/kit";
import { Button } from "@/components/ui";
import { useAccess, useAct, useVisitorApi } from "@/lib/access/provider";
import { fieldProblem } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import { LINK, useToast } from "../frame";
import { HOME, usePortal, useRefusal } from "./context";
import { FIELD, LabeledField, PageTitle, Section } from "./parts";
import { documentName, folderName, type RoomTree } from "./room";

const STATUS_TONE: Record<RoomQuestion["status"], Tone> = { open: "neutral", answered: "green", closed: "neutral" };

function statusLabel(status: RoomQuestion["status"]): string {
  switch (status) {
    case "open":
      return t("En attente de réponse", "Waiting for an answer");
    case "answered":
      return t("Répondue", "Answered");
    case "closed":
      return t("Classée", "Closed");
  }
}

function QuestionCard({ question }: { question: RoomQuestion }) {
  const { room, docs } = usePortal();
  // The document a question is about can be opened from it, for as long as the license still opens that document.
  const about = question.documentId ? room.documents.find((d) => d.id === question.documentId) : undefined;
  const opening = about !== undefined && docs.opening === about.id;
  return (
    <li data-question={question.id} data-question-status={question.status} className="rounded-xl border border-line bg-white p-4 shadow-xs sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={STATUS_TONE[question.status]}>{statusLabel(question.status)}</Badge>
          {question.kind === "extension" && <Badge>{t("Demande de plus de temps", "Request for more time")}</Badge>}
        </div>
        <p className="text-[12.5px] text-neutral-500">
          {t("Posée", "Asked")} <When iso={question.createdAt} />
        </p>
      </div>
      <h3 className="mt-2.5 break-words text-[14.5px] font-semibold leading-5 text-ink">{question.subject}</h3>
      {question.documentName && (
        <p className="mt-1 text-[12.5px] leading-[18px] text-neutral-500">
          {t("À propos de", "About")}{" "}
          {about ? (
            <button type="button" onClick={() => docs.open(about.id, [about.id])} className={clsx(LINK, "break-words text-left")}>
              {question.documentName}
            </button>
          ) : (
            <span className="break-words font-medium text-neutral-600">{question.documentName}</span>
          )}
          {opening && <LoaderCircle aria-hidden className="ml-1.5 inline size-3.5 animate-spin align-[-2px]" strokeWidth={2} />}
        </p>
      )}
      {question.body && <p className="mt-2 whitespace-pre-wrap break-words text-[13px] leading-5 text-neutral-700">{question.body}</p>}
      {question.status === "answered" && (
        <div data-answer className="mt-3.5 rounded-[10px] border border-line bg-subtle px-3.5 py-3">
          <p className="text-[12px] font-medium text-neutral-500">
            {t("Réponse", "Answer")}
            {question.answeredAt && (
              <>
                {" · "}
                <When iso={question.answeredAt} />
              </>
            )}
          </p>
          <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-5 text-ink">{question.answer}</p>
        </div>
      )}
      {question.status === "closed" && (
        <p className="mt-3 text-[12.5px] leading-[18px] text-neutral-500">
          {question.kind === "extension"
            ? t("Classée sans réponse écrite. La date de fin de votre licence est indiquée sous « Ma licence ».", "Closed without a written answer. Your license’s end date is shown under “My license”.")
            : t("Classée sans réponse écrite.", "Closed without a written answer.")}
        </p>
      )}
    </li>
  );
}

/** The documents a question can be about, filed as the room files them. */
function documentChoices(tree: RoomTree, documents: RoomDocument[]): { loose: RoomDocument[]; groups: { label: string; documents: RoomDocument[] }[] } {
  const groups: { label: string; documents: RoomDocument[] }[] = [];
  const seen = new Set<string>();
  const walk = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    const inside = tree.inFolder(id);
    if (inside.length) groups.push({ label: tree.path(id).map((f) => (f.index ? `${f.index} ${folderName(f)}` : folderName(f))).join(" › "), documents: inside });
    tree.children(id).forEach((child) => walk(child.id));
  };
  tree.top.forEach((f) => walk(f.id));
  const filed = new Set(groups.flatMap((g) => g.documents.map((d) => d.id)));
  return { loose: documents.filter((d) => !filed.has(d.id)), groups };
}

function AskForm({ focusRef }: { focusRef: RefObject<HTMLInputElement | null> }) {
  const api = useVisitorApi();
  const { room, tree, setQuestions } = usePortal();
  const notify = useToast();
  const act = useAct();
  useRefusal(act.error);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [documentId, setDocumentId] = useState("");
  const fields = act.error?.code === "invalid" ? act.error.fields : {};
  const choices = documentChoices(tree, room.documents);

  const send = async () => {
    const questions = await act.run(() => api.portal.ask({ kind: "question", subject, body, ...(documentId && { documentId }) }));
    if (!questions) return;
    setQuestions(questions);
    setSubject("");
    setBody("");
    setDocumentId("");
    notify(t("Votre question est envoyée.", "Your question has been sent."));
  };

  return (
    <form
      data-ask-form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
      className="rounded-xl border border-line bg-white p-4 shadow-xs sm:p-5"
    >
      <LabeledField id="question-subject" label={t("Objet", "Subject")} error={fieldProblem(fields.subject)}>
        <input ref={focusRef} id="question-subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={LIMITS.subject} autoComplete="off" aria-required aria-invalid={fields.subject ? true : undefined} placeholder={t("En quelques mots", "In a few words")} className={FIELD} />
      </LabeledField>
      <LabeledField id="question-body" label={t("Votre question", "Your question")} error={fieldProblem(fields.body)}>
        <textarea id="question-body" value={body} onChange={(e) => setBody(e.target.value)} rows={5} maxLength={LIMITS.body} aria-required aria-invalid={fields.body ? true : undefined} className={clsx(TEXTAREA, "max-sm:text-[16px]")} />
      </LabeledField>
      {room.documents.length > 0 && (
        <LabeledField id="question-document" label={t("À propos d’un document (facultatif)", "About a document (optional)")}>
          <select id="question-document" value={documentId} onChange={(e) => setDocumentId(e.target.value)} className={clsx(SELECT, "max-sm:h-10 max-sm:text-[16px]")}>
            <option value="">{t("Aucun document en particulier", "No particular document")}</option>
            {choices.loose.map((d) => (
              <option key={d.id} value={d.id}>
                {documentName(d)}
              </option>
            ))}
            {choices.groups.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {documentName(d)}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </LabeledField>
      )}
      {act.error && act.error.code !== "invalid" && act.error.code !== "unauthorized" && (
        <div className="mb-4">
          <ErrorNote error={act.error} />
        </div>
      )}
      <div className="mt-5 flex justify-end">
        <Button type="submit" variant="primary" disabled={act.busy} data-send-question className="max-sm:w-full">
          {t("Envoyer la question", "Send question")}
        </Button>
      </div>
    </form>
  );
}

export function QuestionsSection() {
  const { room, go } = usePortal();
  const { mode } = useAccess();
  const subject = useRef<HTMLInputElement>(null);
  const asked = room.questions.length > 0;

  const form = (
    <Section data-ask title={asked ? t("Poser une autre question", "Ask another question") : t("Poser une question", "Ask a question")}>
      <AskForm focusRef={subject} />
    </Section>
  );

  return (
    <div className="space-y-6 sm:space-y-8">
      <PageTitle
        crumbs={[{ label: t("Accueil", "Home"), onClick: () => go(HOME) }, { label: t("Questions", "Questions") }]}
        title={t("Questions", "Questions")}
        lead={
          // Only a real server sends anything: the demonstration must not promise an email nobody will get.
          mode === "remote"
            ? t("Écrivez à la personne qui gère cette salle. Sa réponse apparaîtra ici, et vous sera aussi envoyée par courriel.", "Write to the person who manages this room. Their answer will appear here, and will also be emailed to you.")
            : t("Écrivez à la personne qui gère cette salle. Sa réponse apparaîtra ici.", "Write to the person who manages this room. Their answer will appear here.")
        }
        actions={
          asked ? (
            <Button
              data-ask-jump
              className="lg:hidden"
              onClick={() => {
                subject.current?.scrollIntoView({ block: "center" });
                subject.current?.focus({ preventScroll: true });
              }}
            >
              {t("Poser une autre question", "Ask another question")}
            </Button>
          ) : undefined
        }
      />

      {asked ? (
        <div className="grid gap-x-8 gap-y-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
          <Section data-questions={String(room.questions.length)} title={t("Vos questions", "Your questions")} aside={String(room.questions.length)}>
            <ul className="space-y-3">
              {room.questions.map((q) => (
                <QuestionCard key={q.id} question={q} />
              ))}
            </ul>
          </Section>
          {form}
        </div>
      ) : (
        <div className="max-w-[560px]">{form}</div>
      )}
    </div>
  );
}
