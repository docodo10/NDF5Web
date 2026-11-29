"use client";

/**
 * Signing in. Nobody has a password: an address is proven by typing the code
 * sent to it. The server answers "send me a code" the same way whether or
 * not the address has access, and so does this screen: it never says more
 * than "if this address has access".
 *
 * A guest who gives the right code is in. The owner has one more step on
 * this same screen (see `entrance/OwnerSteps`), which is also where a reload
 * part-way through lands.
 */
import { LogIn, MailCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import type { Challenge, VerifyResult } from "@/access/contract";
import { LIMITS } from "@/access/contract";
import { Banner, ErrorNote } from "@/components/access/kit";
import { useAct, useSession, useVisitorApi } from "@/lib/access/provider";
import { errorText } from "@/lib/access/texts";
import { getLang, t } from "@/lib/i18n";
import { CodeStep } from "./entrance/CodeStep";
import { takeEmail } from "./entrance/handoff";
import { mailChanged } from "./entrance/mail";
import { Enroll, OwnerIn, SecondStep } from "./entrance/OwnerSteps";
import { Address, countdown, focusField, Submit, TextField, TextLink, useDemo, useRetryIn, useTop } from "./entrance/parts";
import { hashToVisitorRoute, statusToken, VisitorPage, type VisitorRoute } from "./frame";

export function SignIn({ go }: { go: (route: VisitorRoute) => void }) {
  const api = useVisitorApi();
  const { me, setMe } = useSession();
  const demo = useDemo();
  // An approved request knows which address its license was issued to: the page starts with it.
  const [email, setEmail] = useState(takeEmail);
  const [asked, setAsked] = useState<{ challenge: Challenge; email: string } | null>(null);
  const [problem, setProblem] = useState("");
  /** Why the person is back at the start, when a sign-in under way was closed by the server. */
  const [closed, setClosed] = useState(false);
  const act = useAct();
  const wait = useRetryIn(act.error);
  useTop(asked ? "code" : me ? me.stage : "email");

  // The owner's steps, and where a reload in the middle of them resumes.
  if (me?.role === "owner") {
    const lost = () => {
      setAsked(null);
      setClosed(true);
    };
    if (me.stage === "totp") return <SecondStep me={me} onLost={lost} />;
    if (me.stage === "totp-enroll") return <Enroll me={me} onLost={lost} />;
    return <OwnerIn me={me} />;
  }

  const start = (address: string) => api.auth.start(address, getLang());

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (act.busy || wait > 0) return;
    const address = email.trim();
    // Only what can be seen without asking: whether an address has access is never looked at here.
    const found = !address ? "required" : /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address) ? "" : "email";
    setProblem(found);
    if (found) return focusField("signin-email");
    setClosed(false);
    const challenge = await act.run(() => start(address));
    if (!challenge) return;
    setAsked({ challenge, email: address });
    mailChanged();
  };
  const refusal = act.error;
  const fieldProblem = problem || (refusal?.code === "invalid" ? refusal.fields.email : "");

  const done = (result: VerifyResult) => {
    // A code asked for from this page signs someone in; anything else is a request, and is followed where requests are.
    if (result.kind !== "session") {
      statusToken.write(result.token);
      return go({ view: "status", token: "" });
    }
    setAsked(null);
    setMe(result.me);
    // A guest who was on their way to a page of the room lands on it; from anywhere else, on the room's first page.
    if (result.me.role === "guest" && hashToVisitorRoute(window.location.hash).view !== "portal") go({ view: "portal", section: "home" });
  };

  const entrance = (
    <TextLink id="signin-to-entrance" onClick={() => go({ view: "enter" })}>
      {t("Retour à l’entrée", "Back to the entrance")}
    </TextLink>
  );

  if (asked) {
    const address = <Address>{asked.email}</Address>;
    return (
      <VisitorPage
        icon={MailCheck}
        title={t("Entrez votre code", "Enter your code")}
        // The same words whether or not the address has access: the server does not tell, and neither does this page.
        lead={
          demo
            ? t(<>Si {address} a un accès, un code a été créé pour cette adresse.</>, <>If {address} has access, a code was written for that address.</>)
            : t(<>Si {address} a un accès, un code est en route vers cette adresse.</>, <>If {address} has access, a code is on its way to that address.</>)
        }
        footer={entrance}
      >
        <div data-signin-step="code">
          <CodeStep
            id="signin-code"
            hedged
            challenge={asked.challenge}
            confirmLabel={t("Se connecter", "Sign in")}
            resend={() => start(asked.email)}
            onDone={done}
            back={{
              label: t("Utiliser une autre adresse", "Use another address"),
              onClick: () => {
                setAsked(null);
                focusField("signin-email");
              },
            }}
          />
        </div>
      </VisitorPage>
    );
  }

  return (
    <VisitorPage icon={LogIn} title={t("Se connecter", "Sign in")} lead={t("Entrez l’adresse courriel à laquelle votre accès a été accordé. Aucun mot de passe : un code à usage unique suffit.", "Enter the email address your access was granted to. No password: a one-time code is all it takes.")} footer={entrance}>
      <form onSubmit={submit} noValidate data-signin-step="email">
        {closed && (
          <div className="mb-4" data-signin-closed>
            <Banner tone="warn" role="status">
              {t("Cette connexion a été fermée : trop de codes erronés, ou trop de temps sans activité. Recommencez avec un nouveau code par courriel.", "That sign-in was closed: too many wrong codes, or too long without activity. Start again with a new code by email.")}
            </Banner>
          </div>
        )}
        <TextField
          id="signin-email"
          type="email"
          label={t("Adresse courriel", "Email address")}
          value={email}
          onChange={(next) => {
            setEmail(next);
            setProblem("");
          }}
          problem={fieldProblem}
          autoComplete="email"
          inputMode="email"
          maxLength={LIMITS.email}
          autoFocus
        />
        {refusal && refusal.code !== "invalid" && (
          <div className="mb-4">
            {refusal.code === "rate_limited" ? (
              <Banner tone="warn" role="alert">
                {errorText(refusal)}
              </Banner>
            ) : (
              <ErrorNote error={refusal} />
            )}
          </div>
        )}
        <Submit id="signin-send" busy={act.busy} disabled={wait > 0}>
          {wait > 0 ? t(`Réessayer dans ${countdown(wait)}`, `Try again in ${countdown(wait)}`) : t("M’envoyer un code", "Send me a code")}
        </Submit>
      </form>
    </VisitorPage>
  );
}
