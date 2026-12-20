"use client";

/**
 * Using a license key. A key is a license nobody holds yet: whoever was
 * handed one says who they are, proves their address with a code like anyone
 * else, and the key becomes their license. The server never says why a key
 * is refused, and neither does this screen.
 */
import { KeyRound, MailCheck } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import type { Challenge, PublicInfo, VerifyResult } from "@/access/contract";
import { LIMITS } from "@/access/contract";
import { Banner, ErrorNote } from "@/components/access/kit";
import { useAct, useSession, useVisitorApi } from "@/lib/access/provider";
import { errorText } from "@/lib/access/texts";
import { getLang, t } from "@/lib/i18n";
import { CodeStep } from "./entrance/CodeStep";
import { mailChanged } from "./entrance/mail";
import { Address, countdown, focusField, Submit, TextField, TextLink, useDemo, useRetryIn, useTop } from "./entrance/parts";
import { hashToVisitorRoute, statusToken, VisitorPage, type VisitorRoute } from "./frame";

const FIELDS = ["key", "name", "email", "company"] as const;
type Field = (typeof FIELDS)[number];

export function Redeem({ info, go }: { info: PublicInfo; go: (route: VisitorRoute) => void }) {
  const api = useVisitorApi();
  const { setMe } = useSession();
  const demo = useDemo();
  const [values, setValues] = useState<Record<Field, string>>({ key: "", name: "", email: "", company: "" });
  const [problems, setProblems] = useState<Partial<Record<Field, string>>>({});
  const [asked, setAsked] = useState<{ challenge: Challenge; input: { key: string; email: string; name: string; company: string } } | null>(null);
  const [closed, setClosed] = useState(!info.keysEnabled);
  const act = useAct();
  const refusal = act.error;
  const wait = useRetryIn(refusal);
  useTop(asked ? "code" : "key");

  const set = (field: Field) => (next: string) => {
    setValues((v) => ({ ...v, [field]: next }));
    if (problems[field]) setProblems((p) => ({ ...p, [field]: undefined }));
  };

  /** Shows what is wrong under each field, with the cursor in the first one. */
  const show = (found: Partial<Record<Field, string>>) => {
    setProblems(found);
    const first = FIELDS.find((field) => found[field]);
    if (first) focusField(`redeem-${first}`);
  };

  // What the server refused: a field's problem goes under the field, and keys turned off meanwhile is said as such.
  useEffect(() => {
    if (refusal?.code === "invalid") show(refusal.fields);
    if (refusal?.code === "closed") setClosed(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refusal]);

  const redeem = (input: { key: string; email: string; name: string; company: string }) => api.auth.redeem({ ...input, lang: getLang() });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (act.busy || wait > 0) return;
    const input = { key: values.key.trim(), name: values.name.trim(), email: values.email.trim(), company: values.company.trim() };
    // Only what can be seen to be missing. Whether the key is good is for the server to say, and it says it one way only.
    const found: Partial<Record<Field, string>> = {};
    if (!input.key) found.key = "required";
    if (!input.name) found.name = "required";
    if (!input.email) found.email = "required";
    else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(input.email)) found.email = "email";
    if (Object.keys(found).length) return show(found);
    setProblems({});
    const challenge = await act.run(() => redeem(input));
    if (!challenge) return;
    setAsked({ challenge, input });
    mailChanged();
  };

  const done = (result: VerifyResult) => {
    if (result.kind !== "session") {
      statusToken.write(result.token);
      return go({ view: "status", token: "" });
    }
    setMe(result.me);
    if (hashToVisitorRoute(window.location.hash).view !== "portal") go({ view: "portal", section: "home" });
  };

  const entrance = (
    <TextLink id="redeem-to-entrance" onClick={() => go({ view: "enter" })}>
      {t("Retour à l’entrée", "Back to the entrance")}
    </TextLink>
  );

  if (closed) {
    return (
      <VisitorPage icon={KeyRound} title={t("Les clés ne sont pas acceptées", "Keys are not accepted")} lead={t("Les clés de licence ne peuvent pas être utilisées pour le moment. Si un accès vous a déjà été accordé, connectez-vous avec votre adresse courriel.", "License keys cannot be used at the moment. If you were already given access, sign in with your email address.")} footer={entrance}>
        <div data-redeem-closed>
          <Submit id="redeem-closed-signin" onClick={() => go({ view: "signin" })}>
            {t("Se connecter", "Sign in")}
          </Submit>
        </div>
      </VisitorPage>
    );
  }

  if (asked) {
    const address = <Address>{asked.input.email}</Address>;
    return (
      <VisitorPage
        icon={MailCheck}
        title={t("Confirmez votre adresse", "Confirm your address")}
        lead={
          demo
            ? t(<>Un code a été créé pour {address}. Entrez-le ici : la clé devient alors votre licence.</>, <>A code was written for {address}. Type it here: the key then becomes your license.</>)
            : t(<>Nous avons envoyé un code à {address}. Entrez-le ici : la clé devient alors votre licence.</>, <>We emailed a code to {address}. Type it here: the key then becomes your license.</>)
        }
        footer={entrance}
      >
        <div data-redeem-step="code">
          <CodeStep
            id="redeem-code"
            challenge={asked.challenge}
            confirmLabel={t("Activer ma licence", "Activate my license")}
            resend={() => redeem(asked.input)}
            onDone={done}
            back={{
              label: t("Modifier ce que j’ai entré", "Change what I entered"),
              onClick: () => {
                setAsked(null);
                focusField("redeem-key");
              },
            }}
          />
        </div>
      </VisitorPage>
    );
  }

  return (
    <VisitorPage icon={KeyRound} title={t("Utiliser une clé de licence", "Use a license key")} lead={t("Entrez la clé qu’on vous a remise, et dites qui vous êtes. Une clé ne sert qu’à une seule personne : elle devient votre licence.", "Enter the key you were given, and say who you are. A key works for one person only: it becomes your license.")} footer={entrance}>
      <form onSubmit={submit} noValidate data-redeem-step="key">
        <TextField id="redeem-key" mono label={t("Clé de licence", "License key")} value={values.key} onChange={set("key")} problem={problems.key} placeholder="NDF5-XXXXX-XXXXX-XXXXX" autoComplete="off" maxLength={60} autoFocus />
        <TextField id="redeem-name" label={t("Nom complet", "Full name")} value={values.name} onChange={set("name")} problem={problems.name} autoComplete="name" maxLength={LIMITS.name} />
        <TextField
          id="redeem-email"
          type="email"
          label={t("Adresse courriel", "Email address")}
          value={values.email}
          onChange={set("email")}
          problem={problems.email}
          autoComplete="email"
          inputMode="email"
          maxLength={LIMITS.email}
          hint={t("C’est avec cette adresse que vous vous connecterez ensuite.", "This is the address you will sign in with from then on.")}
        />
        <TextField id="redeem-company" label={t("Société", "Company")} optional value={values.company} onChange={set("company")} problem={problems.company} autoComplete="organization" maxLength={LIMITS.company} />
        {refusal && refusal.code !== "invalid" && (
          <div className="mb-4" data-redeem-refused={refusal.code}>
            {refusal.code === "key_invalid" || refusal.code === "rate_limited" ? (
              // One calm sentence: the key did not work, and nothing here says why.
              <Banner tone="warn" role="alert">
                {errorText(refusal)}
              </Banner>
            ) : (
              <ErrorNote error={refusal} />
            )}
          </div>
        )}
        <Submit id="redeem-send" busy={act.busy} disabled={wait > 0}>
          {wait > 0 ? t(`Réessayer dans ${countdown(wait)}`, `Try again in ${countdown(wait)}`) : t("Continuer", "Continue")}
        </Submit>
      </form>
    </VisitorPage>
  );
}
