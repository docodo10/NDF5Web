"use client";

/**
 * Questions: what guests write to the owner from their room, and requests
 * for more time on a license. The ones still waiting come first. Answering
 * emails the guest and shows in their room; a question can also be closed
 * without an answer.
 */
import { CalendarClock, MessageCircleQuestion } from "lucide-react";
import { useState } from "react";
import type { Person, RoomQuestion } from "@/access/contract";
import { LIMITS } from "@/access/contract";
import { Badge, Confirm, ErrorNote, FieldError, TEXTAREA, When, type Tone } from "@/components/access/kit";
import { Button, EmptyState } from "@/components/ui";
import { useAccess, useAct, useLoad, useOwnerApi } from "@/lib/access/provider";
import { fieldProblem } from "@/lib/access/texts";
import { localized, t } from "@/lib/i18n";
import { useVault } from "@/lib/store";
import type { TabProps } from "./AccessView";
import { FOCUS_RING, LoadBlock, Panel, PersonMark, showRow, TabIntro, useFocusOnce } from "./records/parts";

const STATUS: Record<RoomQuestion["status"], string> = localized({
  open: ["En attente de réponse", "Waiting for an answer"],
  answered: ["Répondue", "Answered"],
  closed: ["Classée sans réponse", "Closed without an answer"],
});
const STATUS_TONE: Record<RoomQuestion["status"], Tone> = { open: "amber", answered: "green", closed: "neutral" };

const asker = (question: RoomQuestion) => question.personName || question.personEmail || t("Un invité", "A guest");

export function QuestionsTab({ go, focusId }: TabProps) {
  const api = useOwnerApi();
  const questions = useLoad(() => api.admin.questions.list(), []);
  // Only a request for more time needs to know where its sender's license is.
  const wantsLicenses = questions.data?.some((q) => q.kind === "extension") ?? false;
  const people = useLoad(() => (wantsLicenses ? api.admin.people.list() : Promise.resolve<Person[]>([])), [wantsLicenses]);
  const [answering, setAnswering] = useState<string | null>(null);
  const [closing, setClosing] = useState<RoomQuestion | null>(null);
  // Another tab sent the owner here for one question: it is brought into view.
  useFocusOnce(focusId, questions.data, (list, id) => list.some((q) => q.id === id) && showRow(id));

  const licenseOf = (question: RoomQuestion) => people.data?.find((p) => p.id === question.personId)?.license ?? null;

  return (
    <div data-questions>
      <TabIntro title={t("Questions", "Questions")}>
        {t(
          "Ce que vos invités vous écrivent depuis leur espace, et leurs demandes de prolongation. Votre réponse leur est envoyée par courriel et s’affiche dans leur espace.",
          "What your guests write to you from their room, and their requests for more time. Your answer is emailed to them and shown in their room.",
        )}
      </TabIntro>

      <LoadBlock state={questions}>
        {(list) => {
          if (list.length === 0) {
            return (
              <Panel>
                <EmptyState
                  icon={MessageCircleQuestion}
                  title={t("Aucune question pour l’instant", "No questions yet")}
                  hint={t("Quand un invité vous écrit depuis son espace, ou demande plus de temps, sa question apparaît ici et vous pouvez y répondre.", "When a guest writes to you from their room, or asks for more time, their question shows here and you can answer it.")}
                />
              </Panel>
            );
          }
          const waiting = list.filter((q) => q.status === "open");
          const done = list.filter((q) => q.status !== "open");
          const card = (question: RoomQuestion) => (
            <QuestionCard
              key={question.id}
              question={question}
              license={question.kind === "extension" ? licenseOf(question) : null}
              answering={answering === question.id}
              onAnswer={() => setAnswering(question.id)}
              onCancel={() => setAnswering(null)}
              onAnswered={(next) => {
                setAnswering(null);
                questions.set(next);
              }}
              onClose={() => setClosing(question)}
              go={go}
            />
          );
          return (
            <div className="max-w-[880px] space-y-8">
              <section data-questions-open>
                <h3 className="mb-2.5 text-[12.5px] font-medium text-neutral-500">{t(`En attente de réponse (${waiting.length})`, `Waiting for an answer (${waiting.length})`)}</h3>
                {waiting.length ? <div className="space-y-3">{waiting.map(card)}</div> : <p className="rounded-xl border border-line bg-white px-4 py-3.5 text-[13px] text-neutral-500 shadow-xs">{t("Aucune question n’attend de réponse.", "No question is waiting for an answer.")}</p>}
              </section>
              {done.length > 0 && (
                <section data-questions-done>
                  <h3 className="mb-2.5 text-[12.5px] font-medium text-neutral-500">{t(`Répondues ou classées (${done.length})`, `Answered or closed (${done.length})`)}</h3>
                  <div className="space-y-3">{done.map(card)}</div>
                </section>
              )}
            </div>
          );
        }}
      </LoadBlock>

      {closing && (
        <CloseConfirm
          question={closing}
          onClose={() => setClosing(null)}
          onClosed={(next) => {
            setClosing(null);
            questions.set(next);
          }}
          reload={() => void questions.reload()}
        />
      )}
    </div>
  );
}

function QuestionCard({
  question,
  license,
  answering,
  onAnswer,
  onCancel,
  onAnswered,
  onClose,
  go,
}: {
  question: RoomQuestion;
  license: Person["license"];
  answering: boolean;
  onAnswer: () => void;
  onCancel: () => void;
  onAnswered: (questions: RoomQuestion[]) => void;
  onClose: () => void;
  go: TabProps["go"];
}) {
  const name = asker(question);
  const extension = question.kind === "extension";
  return (
    <article data-question={question.id} data-status={question.status} data-kind={question.kind} data-focus-id={question.id} className={`rounded-xl border border-line bg-white shadow-xs ${FOCUS_RING}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 pt-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <PersonMark id={question.personId} name={question.personName} email={question.personEmail} />
          <div className="min-w-0 leading-tight">
            <p className="truncate text-[13.5px] font-medium text-ink">{name}</p>
            {question.personName && <p className="truncate text-[12.5px] text-neutral-500">{question.personEmail}</p>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] text-neutral-500">
          {extension && (
            <Badge>
              <CalendarClock aria-hidden className="size-3.5" strokeWidth={1.75} />
              {t("Demande de prolongation", "Asks for more time")}
            </Badge>
          )}
          {/* The open ones sit under a heading that already says they are waiting. */}
          {question.status !== "open" && <Badge tone={STATUS_TONE[question.status]}>{STATUS[question.status]}</Badge>}
          <When iso={question.createdAt} />
        </div>
      </div>

      <div className="px-4 pb-3.5 pt-3">
        <h4 className="break-words text-[14px] font-semibold text-ink">{question.subject}</h4>
        {question.documentId && (
          <p className="mt-1 text-[12.5px] text-neutral-500" data-question-document>
            {question.documentName ? (
              <>
                {t("À propos de", "About")} <span className="break-words font-medium text-neutral-700">{question.documentName}</span>
              </>
            ) : (
              t("À propos d’un document qui n’est plus dans la salle", "About a document that is no longer in the room")
            )}
          </p>
        )}
        {question.body ? (
          <p data-question-body className="mt-2 whitespace-pre-wrap break-words text-[13px] leading-5 text-neutral-700">
            {question.body}
          </p>
        ) : (
          <p className="mt-2 text-[13px] text-neutral-400">{t("Aucun message n’accompagne cette demande.", "No message came with this request.")}</p>
        )}

        {question.status === "answered" && (
          <div data-question-answer className="mt-3 rounded-[10px] border border-line bg-subtle px-3 py-2.5">
            <p className="text-[12px] font-medium text-neutral-500">
              {t("Votre réponse", "Your answer")}
              {question.answeredAt && (
                <>
                  {" · "}
                  <When iso={question.answeredAt} />
                </>
              )}
            </p>
            <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-5 text-neutral-700">{question.answer}</p>
          </div>
        )}
      </div>

      {question.status !== "answered" && (
        <div className="border-t border-hair px-4 py-3">
          {extension && question.status === "open" && (
            <p className="mb-2.5 text-[12.5px] leading-[18px] text-neutral-500">
              {t("Le temps se donne à partir de sa licence ; répondre ici lui fait savoir ce que vous avez décidé.", "More time is given from their license; answering here lets them know what you decided.")}
            </p>
          )}
          {answering ? (
            <AnswerBox question={question} onCancel={onCancel} onAnswered={onAnswered} />
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button data-question-answer-open onClick={onAnswer}>
                {question.status === "closed" ? t("Répondre quand même", "Answer after all") : t("Répondre", "Answer")}
              </Button>
              {extension && license && (
                <Button data-question-license={license.id} onClick={() => go("licenses", license.id)}>
                  {t("Ouvrir sa licence", "Open their license")}
                </Button>
              )}
              {question.status === "open" && (
                <Button variant="ghost" data-question-close onClick={onClose}>
                  {t("Classer sans répondre…", "Close without answering…")}
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

function AnswerBox({ question, onCancel, onAnswered }: { question: RoomQuestion; onCancel: () => void; onAnswered: (questions: RoomQuestion[]) => void }) {
  const api = useOwnerApi();
  const { mode } = useAccess();
  const { notify } = useVault();
  const [text, setText] = useState("");
  const act = useAct();
  const name = asker(question);
  const ready = text.trim().length > 0 && !act.busy;

  const send = async () => {
    const next = await act.run(() => api.admin.questions.answer(question.id, text.trim()));
    if (!next) return;
    // In the demonstration nothing goes out: saying "sent" there would not be true.
    notify(mode === "demo" ? t(`Réponse enregistrée. Le courriel à ${name} se lit sous « Courriels ».`, `Answer recorded. The email to ${name} can be read under “Mail”.`) : t(`Réponse envoyée à ${name}`, `Answer sent to ${name}`));
    onAnswered(next);
  };

  const field = `answer-${question.id}`;
  return (
    <form
      data-question-form
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) void send();
      }}
    >
      <label htmlFor={field} className="mb-1.5 block text-[12.5px] font-medium text-neutral-700">
        {t(`Votre réponse à ${name}`, `Your answer to ${name}`)}
      </label>
      <textarea id={field} autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={LIMITS.body} className={TEXTAREA} />
      <FieldError>{fieldProblem(act.error?.fields.answer)}</FieldError>
      <p className="mt-1.5 text-[12px] leading-[17px] text-neutral-500">
        {mode === "demo"
          ? t(
              "Votre réponse s’affichera dans son espace. Dans cette démonstration, aucun courriel ne part : le message est consigné sous « Courriels ».",
              "Your answer will show in their room. In this demonstration no email goes out: the message is recorded under “Mail”.",
            )
          : t(`Votre réponse sera envoyée par courriel à ${question.personEmail} et s’affichera dans son espace.`, `Your answer will be emailed to ${question.personEmail} and shown in their room.`)}
      </p>
      {act.error && !act.error.fields.answer && (
        <div className="mt-2">
          <ErrorNote error={act.error} />
        </div>
      )}
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button onClick={onCancel}>{t("Annuler", "Cancel")}</Button>
        <Button type="submit" variant="primary" disabled={!ready}>
          {t("Envoyer la réponse", "Send the answer")}
        </Button>
      </div>
    </form>
  );
}

function CloseConfirm({ question, onClose, onClosed, reload }: { question: RoomQuestion; onClose: () => void; onClosed: (questions: RoomQuestion[]) => void; reload: () => void }) {
  const api = useOwnerApi();
  const { notify } = useVault();
  const act = useAct();
  const name = asker(question);
  const close = async () => {
    const next = await act.run(() => api.admin.questions.close(question.id));
    if (!next) {
      // Refused: it was answered or closed in the meantime. What is behind the dialog is brought up to date.
      reload();
      return;
    }
    notify(t("Question classée", "Question closed"));
    onClosed(next);
  };
  return (
    <Confirm title={t("Classer cette question sans y répondre ?", "Close this question without answering?")} confirmLabel={t("Classer sans répondre", "Close without answering")} busy={act.busy} error={act.error} onConfirm={() => void close()} onClose={onClose}>
      <p data-consequences>
        {t(
          `Dans son espace, ${name} verra sa question « ${question.subject} » comme classée, sans réponse. Aucun courriel ne lui est envoyé.`,
          `In their room, ${name} will see their question “${question.subject}” as closed, without an answer. No email is sent to them.`,
        )}
      </p>
      <p>{t("Vous pourrez encore y répondre plus tard.", "You can still answer it later.")}</p>
    </Confirm>
  );
}
