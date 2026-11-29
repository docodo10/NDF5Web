"use client";

/**
 * Asking for access. The form is the one the owner set up: which fields it
 * has, which are required, the owner's own questions. It is cut into short
 * steps so that a phone shows one thing at a time, and it ends with the code
 * that proves the address: only then does the request reach the owner.
 */
import { FilePen, MailCheck } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ApplyInput, BuiltinField, Challenge, PublicInfo, Question, VerifyResult } from "@/access/contract";
import { LIMITS } from "@/access/contract";
import { Banner, ErrorNote } from "@/components/access/kit";
import { useAct, useSession, useVisitorApi } from "@/lib/access/provider";
import { say } from "@/lib/access/texts";
import { getLang, t } from "@/lib/i18n";
import { CodeStep } from "./entrance/CodeStep";
import { mailChanged } from "./entrance/mail";
import { Address, AreaField, focusField, LinkRow, SelectField, Steps, Submit, TextField, TextLink, useDemo, useTop } from "./entrance/parts";
import { statusToken, VisitorPage, type VisitorRoute } from "./frame";

type Step = "you" | "request" | "code";

/** What was typed, under the names the server gives the fields: the problems it reports come back under the same names. */
type Values = Record<string, string>;

const YOU = ["name", "email", "company", "title"];
const answerField = (q: Question) => `answers.${q.id}`;
const idOf = (field: string) => (field.startsWith("answers.") ? `apply-q-${field.slice(8)}` : field === "invitationCode" ? "apply-invitation" : `apply-${field}`);

export function Apply({ info, go }: { info: PublicInfo; go: (route: VisitorRoute) => void }) {
  const api = useVisitorApi();
  const { setMe } = useSession();
  const demo = useDemo();
  const { fields: rule, categories, questions, invitation } = info.form;
  const on = (field: BuiltinField) => rule[field] !== "hidden";
  // A form with nothing to ask beyond who the person is has one step less.
  const hasRequest = on("category") || on("message") || on("referral") || invitation || questions.length > 0;

  const [step, setStep] = useState<Step>("you");
  const [values, setValues] = useState<Values>({});
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [sent, setSent] = useState<{ challenge: Challenge; email: string; input: ApplyInput } | null>(null);
  const [closed, setClosed] = useState(!info.applyOpen);
  // The server reads a form that comes back faster than anyone types as a robot's: it is told how long this one was on screen.
  const shownAt = useRef(Date.now());
  const act = useAct();
  useTop(step);

  const value = (field: string) => values[field] ?? "";
  const set = (field: string) => (next: string) => {
    setValues((v) => ({ ...v, [field]: next }));
    if (problems[field]) setProblems(({ [field]: _, ...rest }) => rest);
  };
  /** A choice is kept as its place in the list: its words change with the language, and the server expects them as shown. */
  const answer = (q: Question) => (q.kind === "choice" ? say(q.options[Number(value(answerField(q)) || -1)]) : value(answerField(q)));

  /** The fields of the form in the order they are shown, with the step each sits on. */
  const order = [...YOU.filter((f) => f === "name" || f === "email" || on(f as BuiltinField)), ...(["category", "message"] as const).filter(on), ...questions.map(answerField), ...(on("referral") ? ["referral"] : []), ...(invitation ? ["invitationCode"] : [])];
  const stepOf = (field: string): Step => (YOU.includes(field) ? "you" : "request");

  /** What can be seen to be missing before asking the server, in the server's own terms. */
  const missing = (only?: Step) => {
    const out: Record<string, string> = {};
    const required = (field: string) => field === "name" || field === "email" || (field.startsWith("answers.") ? questions.find((q) => answerField(q) === field)?.required : rule[field as BuiltinField] === "required");
    for (const field of order) {
      if (only && stepOf(field) !== only) continue;
      if (required(field) && !value(field).trim()) out[field] = "required";
    }
    if ((!only || only === "you") && !out.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value("email").trim())) out.email = "email";
    return out;
  };

  /** Shows what is wrong, on the step where the first problem is, with the cursor in it. */
  const show = (found: Record<string, string>) => {
    setProblems(found);
    const first = order.find((field) => found[field]);
    if (!first) return;
    setStep(stepOf(first));
    focusField(idOf(first));
  };

  const input = (): ApplyInput => ({
    email: value("email"),
    name: value("name"),
    company: on("company") ? value("company") : "",
    title: on("title") ? value("title") : "",
    category: on("category") ? value("category") : "",
    message: on("message") ? value("message") : "",
    referral: on("referral") ? value("referral") : "",
    invitationCode: invitation ? value("invitationCode") : "",
    answers: Object.fromEntries(questions.map((q) => [q.id, answer(q)] as const).filter(([, a]) => a.trim())),
    lang: getLang(),
    // Sent exactly as it was typed: a person cannot reach this field, so for a person it is empty.
    website: value("website"),
    elapsedMs: Date.now() - shownAt.current,
  });

  const send = async () => {
    const found = missing();
    if (Object.keys(found).length) return show(found);
    const asked = input();
    const challenge = await act.run(() => api.pub.apply(asked));
    if (!challenge) return;
    setSent({ challenge, email: asked.email.trim(), input: asked });
    setStep("code");
    mailChanged();
  };

  // What the server refused: each field's problem goes under its field, and a form closed meanwhile says so.
  const refusal = act.error;
  useEffect(() => {
    if (refusal?.code === "invalid") show(refusal.fields);
    if (refusal?.code === "closed") setClosed(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refusal]);

  const next = (e: FormEvent) => {
    e.preventDefault();
    if (act.busy) return;
    if (step === "you" && hasRequest) {
      const found = missing("you");
      if (Object.keys(found).length) return show(found);
      setStep("request");
      focusField(idOf(order.find((field) => stepOf(field) === "request") ?? ""));
      return;
    }
    void send();
  };

  const done = (result: VerifyResult) => {
    if (result.kind === "session") return setMe(result.me);
    // What lets this device follow the request without the link in the email.
    statusToken.write(result.token);
    go({ view: "status", token: "" });
  };

  const entrance = (
    <TextLink id="apply-to-entrance" onClick={() => go({ view: "enter" })}>
      {t("Retour à l’entrée", "Back to the entrance")}
    </TextLink>
  );

  if (closed) {
    return (
      <VisitorPage icon={FilePen} title={t("Les demandes sont fermées", "Requests are closed")} lead={say(info.closedNote) || t("Les demandes d’accès sont fermées pour le moment.", "Requests for access are closed for the moment.")} footer={entrance}>
        <div data-apply-closed>
          <Submit id="apply-closed-signin" onClick={() => go({ view: "signin" })}>
            {t("J’ai déjà un accès : me connecter", "I already have access: sign in")}
          </Submit>
        </div>
      </VisitorPage>
    );
  }

  const labels = hasRequest ? [t("Vous", "About you"), t("Votre demande", "Your request"), t("Confirmation", "Confirmation")] : [t("Vous", "About you"), t("Confirmation", "Confirmation")];
  const steps = <Steps labels={labels} current={step === "you" ? 0 : step === "request" ? 1 : labels.length - 1} />;

  if (step === "code" && sent) {
    const address = <Address>{sent.email}</Address>;
    return (
      <VisitorPage
        wide
        icon={MailCheck}
        title={t("Confirmez votre adresse", "Confirm your address")}
        lead={
          demo
            ? t(<>Un code a été créé pour {address}. Entrez-le ici : votre demande part vers le propriétaire une fois l’adresse confirmée.</>, <>A code was written for {address}. Type it here: your request goes to the owner once the address is confirmed.</>)
            : t(<>Nous avons envoyé un code à {address}. Entrez-le ici : votre demande part vers le propriétaire une fois l’adresse confirmée.</>, <>We emailed a code to {address}. Type it here: your request goes to the owner once the address is confirmed.</>)
        }
        footer={entrance}
      >
        <div data-apply-step="code">
          {steps}
          <CodeStep
            id="apply-code"
            challenge={sent.challenge}
            confirmLabel={t("Envoyer ma demande", "Send my request")}
            // A new code means the form is sent again: the server replaces the attempt that was never confirmed.
            resend={() => api.pub.apply({ ...sent.input, elapsedMs: Date.now() - shownAt.current })}
            onDone={done}
            back={{ label: t("Modifier ma demande", "Change my request"), onClick: () => setStep(hasRequest ? "request" : "you") }}
          />
        </div>
      </VisitorPage>
    );
  }

  const optional = (field: BuiltinField) => rule[field] === "optional";
  const shownProblem = Object.keys(problems).length > 0;

  return (
    <VisitorPage
      wide
      icon={FilePen}
      title={step === "you" ? t("Demander un accès", "Request access") : t("Votre demande", "Your request")}
      lead={step === "you" ? t("Dites-nous qui vous êtes. Le propriétaire de cet espace décide de chaque demande.", "Tell us who you are. The owner of this room decides on each request.") : t("Dites ce que vous aimeriez consulter, et pourquoi.", "Say what you would like to see, and why.")}
      footer={
        <>
          {entrance}
          {statusToken.read() && (
            <TextLink id="apply-to-status" onClick={() => go({ view: "status", token: "" })}>
              {t("Suivre la demande déjà envoyée depuis cet appareil", "Follow the request already sent from this device")}
            </TextLink>
          )}
        </>
      }
    >
      <form onSubmit={next} noValidate data-apply-step={step} className="relative">
        {steps}
        {/* A field no person sees or reaches. Whatever fills it in is not a person. */}
        <div aria-hidden="true" className="pointer-events-none absolute -left-[9999px] size-px overflow-hidden">
          <label htmlFor="apply-website">Website</label>
          <input id="apply-website" name="website" type="text" tabIndex={-1} autoComplete="off" value={value("website")} onChange={(e) => set("website")(e.target.value)} />
        </div>

        {step === "you" && (
          <>
            <TextField id="apply-name" label={t("Nom complet", "Full name")} value={value("name")} onChange={set("name")} problem={problems.name} autoComplete="name" maxLength={LIMITS.name} autoFocus />
            <TextField
              id="apply-email"
              type="email"
              label={t("Adresse courriel", "Email address")}
              value={value("email")}
              onChange={set("email")}
              problem={problems.email}
              autoComplete="email"
              inputMode="email"
              maxLength={LIMITS.email}
              hint={t("C’est avec cette adresse que vous vous connecterez si l’accès est accordé.", "This is the address you will sign in with if access is granted.")}
            />
            {on("company") && <TextField id="apply-company" label={t("Société", "Company")} optional={optional("company")} value={value("company")} onChange={set("company")} problem={problems.company} autoComplete="organization" maxLength={LIMITS.company} />}
            {on("title") && <TextField id="apply-title" label={t("Fonction", "Job title")} optional={optional("title")} value={value("title")} onChange={set("title")} problem={problems.title} autoComplete="organization-title" maxLength={LIMITS.title} />}
          </>
        )}

        {step === "request" && (
          <>
            {on("category") && (
              <SelectField
                id="apply-category"
                label={t("Ce qui vous décrit le mieux", "What best describes you")}
                optional={optional("category")}
                value={value("category")}
                onChange={set("category")}
                problem={problems.category}
                placeholder={t("Choisir…", "Choose…")}
                options={categories.map((c) => ({ value: c.id, label: say(c.label) }))}
              />
            )}
            {on("message") && (
              <AreaField
                id="apply-message"
                label={t("Votre message", "Your message")}
                optional={optional("message")}
                value={value("message")}
                onChange={set("message")}
                problem={problems.message}
                rows={5}
                maxLength={LIMITS.message}
                hint={t("Quelques phrases : votre rôle, et les documents que vous aimeriez consulter.", "A few sentences: your role, and the documents you would like to see.")}
              />
            )}
            {questions.map((q) => {
              const field = answerField(q);
              const common = { id: idOf(field), label: say(q.label), optional: !q.required, value: value(field), onChange: set(field), problem: problems[field] };
              if (q.kind === "choice") return <SelectField key={q.id} {...common} placeholder={t("Choisir…", "Choose…")} options={q.options.map((o, i) => ({ value: String(i), label: say(o) }))} />;
              if (q.kind === "long") return <AreaField key={q.id} {...common} maxLength={LIMITS.answer} />;
              return <TextField key={q.id} {...common} maxLength={LIMITS.answer} />;
            })}
            {on("referral") && (
              <TextField
                id="apply-referral"
                label={t("Recommandé par", "Referred by")}
                optional={optional("referral")}
                value={value("referral")}
                onChange={set("referral")}
                problem={problems.referral}
                maxLength={LIMITS.referral}
                hint={t("La personne qui vous a parlé de cet espace, s’il y a lieu.", "The person who told you about this room, if someone did.")}
              />
            )}
            {invitation && (
              <TextField id="apply-invitation" label={t("Code d’invitation", "Invitation code")} optional value={value("invitationCode")} onChange={set("invitationCode")} problem={problems.invitationCode} autoComplete="off" maxLength={60} hint={t("Si on vous en a remis un.", "If you were given one.")} />
            )}
          </>
        )}

        {refusal && (refusal.code !== "invalid" || shownProblem) && (
          <div className="mt-4">
            {refusal.code === "rate_limited" ? (
              <Banner tone="warn" role="alert">
                {t("Trop de demandes ont été envoyées depuis cet endroit ou pour cette adresse. Réessayez plus tard.", "Too many requests were sent from this place or for this address. Try again later.")}
              </Banner>
            ) : (
              <ErrorNote error={refusal} />
            )}
          </div>
        )}

        <div className="mt-5">
          <Submit id="apply-next" busy={act.busy}>
            {t("Continuer", "Continue")}
          </Submit>
        </div>
        {step === "request" && (
          <LinkRow>
            <TextLink id="apply-back" onClick={() => setStep("you")}>
              {t("Retour : qui vous êtes", "Back: about you")}
            </TextLink>
          </LinkRow>
        )}
      </form>
    </VisitorPage>
  );
}
