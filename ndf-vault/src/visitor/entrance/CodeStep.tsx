"use client";

/**
 * The step where a code received by email is typed. Asking for access,
 * signing in and using a license key all end here: an address is proven by
 * the code sent to it.
 *
 * What can go wrong, and the way forward each time:
 * - the code is wrong: the tries left are said, and the field is emptied to type again;
 * - no try is left, or the code has run out: the one button becomes "Send a new code";
 * - too many attempts: the button counts down to the moment it works again.
 */
import { useEffect, useState, type FormEvent } from "react";
import type { Challenge, VerifyResult } from "@/access/contract";
import { Banner, CodeInput, ErrorNote, FieldError } from "@/components/access/kit";
import type { AccessError } from "@/lib/access/client";
import { useAct, useVisitorApi } from "@/lib/access/provider";
import { errorText } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import { mailChanged } from "./mail";
import { countdown, DemoMailNote, focusField, LinkRow, Submit, TextLink, useDemo, useRetryIn, useSecondsUntil } from "./parts";

/** Seconds before another code can be asked for: asking over and over is how an address gets locked out for an hour. */
const RESEND_AFTER = 30;

/** A refusal that is not about the digits typed: the server's own words, as a warning when all there is to do is wait. */
function Refusal({ error }: { error: AccessError | null }) {
  if (!error) return null;
  return (
    <div className="mt-3">
      {error.code === "rate_limited" ? (
        <Banner tone="warn" role="alert">
          {errorText(error)}
        </Banner>
      ) : (
        <ErrorNote error={error} />
      )}
    </div>
  );
}

export function CodeStep({
  id,
  challenge: first,
  hedged,
  confirmLabel,
  resend,
  onDone,
  back,
}: {
  /** The id of the field the code is typed in: "apply-code", "signin-code", "key-code". */
  id: string;
  challenge: Challenge;
  /** Signing in: the screen may not say whether a code exists, because the server does not. */
  hedged?: boolean;
  confirmLabel: string;
  /** Asks for a new code the way the first one was asked for. */
  resend: () => Promise<Challenge>;
  onDone: (result: VerifyResult) => void | Promise<void>;
  back: { label: string; onClick: () => void };
}) {
  const api = useVisitorApi();
  const demo = useDemo();
  const [challenge, setChallenge] = useState(first);
  const [code, setCode] = useState("");
  const [sentAt, setSentAt] = useState(() => Date.now());
  const [renewed, setRenewed] = useState(false);
  const verify = useAct();
  const sending = useAct();

  const refusal = verify.error;
  const aboutCode = refusal?.code === "code_wrong" || refusal?.code === "code_expired";
  // No try left, or out of time: this code is dead, and only a new one leads anywhere.
  const dead = refusal?.code === "code_expired" || (refusal?.code === "code_wrong" && refusal.attemptsLeft === 0);
  const wait = useRetryIn(refusal);
  const resendWait = useRetryIn(sending.error);
  const cooling = useSecondsUntil(sentAt + RESEND_AFTER * 1000);

  // A code that was refused is typed again from the start.
  useEffect(() => {
    if (!aboutCode) return;
    setCode("");
    if (!dead) focusField(id);
  }, [refusal, aboutCode, dead, id]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (code.length !== challenge.digits || verify.busy || dead || wait > 0) return;
    setRenewed(false);
    const result = await verify.run(() => api.auth.verify(challenge.challengeId, code));
    // A code accepted writes messages of its own: the request received, the owner told.
    mailChanged();
    if (result) await onDone(result);
  };

  const sendAgain = async () => {
    if (sending.busy || resendWait > 0) return;
    const next = await sending.run(resend);
    if (!next) return;
    setChallenge(next);
    setCode("");
    setSentAt(Date.now());
    setRenewed(true);
    verify.clear();
    mailChanged();
    focusField(id);
  };

  const renewedText = demo
    ? hedged
      ? t("Si cette adresse a un accès, un nouveau code se trouve dans la boîte de courriels. Seul le plus récent fonctionne.", "If this address has access, a new code is in the mailbox. Only the newest one works.")
      : t("Un nouveau code se trouve dans la boîte de courriels. Seul le plus récent fonctionne.", "A new code is in the mailbox. Only the newest one works.")
    : hedged
      ? t("Si cette adresse a un accès, un nouveau code est en route. Seul le plus récent fonctionne.", "If this address has access, a new code is on its way. Only the newest one works.")
      : t("Un nouveau code est en route. Seul le plus récent fonctionne.", "A new code is on its way. Only the newest one works.");

  return (
    <div data-code-step data-code-state={dead ? "dead" : wait > 0 ? "waiting" : "open"}>
      <form onSubmit={submit} noValidate>
        <label htmlFor={id} className="mb-1.5 block text-[12.5px] font-medium text-neutral-700">
          {t(`Code à ${challenge.digits} chiffres`, `${challenge.digits}-digit code`)}
        </label>
        <CodeInput id={id} value={code} onChange={setCode} digits={challenge.digits} autoFocus disabled={verify.busy || dead} />
        {aboutCode && <FieldError>{errorText(refusal)}</FieldError>}
        {renewed && !refusal && (
          <p role="status" data-code-renewed className="mt-1.5 text-[12px] leading-[17px] text-neutral-600">
            {renewedText}
          </p>
        )}
        {!demo && !aboutCode && !renewed && (
          <p className="mt-1.5 text-[12px] leading-[17px] text-neutral-500">{t("Le courriel peut prendre une minute. Regardez aussi dans vos indésirables.", "The email can take a minute. Look in your junk mail too.")}</p>
        )}
        {/* Where the code is, for as long as there is a code worth reading: a dead one sends nobody to the mailbox. */}
        {demo && !dead && (
          <div className="mt-3">
            <DemoMailNote>
              {hedged
                ? t("Démonstration : aucun courriel n’est envoyé. Si cette adresse a un accès, son code se trouve dans la boîte de courriels, dans la barre du haut.", "Demonstration: no email is sent. If this address has access, its code is in the mailbox, in the bar at the top.")
                : t("Démonstration : aucun courriel n’est envoyé. Votre code se trouve dans la boîte de courriels, dans la barre du haut.", "Demonstration: no email is sent. Your code is in the mailbox, in the bar at the top.")}
            </DemoMailNote>
          </div>
        )}
        {!aboutCode && <Refusal error={refusal} />}
        <Refusal error={sending.error} />
        <div className="mt-4">
          {dead ? (
            <Submit id={`${id}-renew`} onClick={() => void sendAgain()} busy={sending.busy} disabled={resendWait > 0}>
              {resendWait > 0 ? t(`Nouveau code possible dans ${countdown(resendWait)}`, `A new code can be sent in ${countdown(resendWait)}`) : t("Envoyer un nouveau code", "Send a new code")}
            </Submit>
          ) : (
            <Submit id={`${id}-submit`} busy={verify.busy} disabled={code.length !== challenge.digits || wait > 0}>
              {wait > 0 ? t(`Réessayer dans ${countdown(wait)}`, `Try again in ${countdown(wait)}`) : confirmLabel}
            </Submit>
          )}
        </div>
      </form>
      <LinkRow>
        {!dead && (
          <TextLink id={`${id}-resend`} onClick={() => void sendAgain()} disabled={sending.busy || cooling > 0 || resendWait > 0}>
            {resendWait > 0
              ? t(`Nouveau code possible dans ${countdown(resendWait)}`, `A new code can be sent in ${countdown(resendWait)}`)
              : cooling > 0
                ? t(`Nouveau code possible dans ${cooling} s`, `A new code can be sent in ${cooling} s`)
                : t("Envoyer un nouveau code", "Send a new code")}
          </TextLink>
        )}
        <TextLink id={`${id}-back`} onClick={back.onClick}>
          {back.label}
        </TextLink>
      </LinkRow>
    </div>
  );
}
