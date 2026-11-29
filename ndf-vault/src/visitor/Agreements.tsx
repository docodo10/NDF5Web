"use client";

/**
 * What a guest reads and accepts before seeing anything: the terms of
 * access, and the confidentiality agreement when their license calls for
 * one. The texts are the owner's, shown as written. What is accepted is the
 * version shown: if the owner changed a text meanwhile, the server refuses,
 * and the new text is put in front of the guest instead.
 */
import { Signature } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import type { Agreement, Me } from "@/access/contract";
import { Banner, ErrorNote } from "@/components/access/kit";
import { useAct, useSession, useVisitorApi } from "@/lib/access/provider";
import { errorText, say } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import { LinkRow, Submit, TextLink, useTop } from "./entrance/parts";
import { useToast, VisitorPage } from "./frame";

/** What tells one text from another, version included: a tick given to a text does not carry over to the one that replaces it. */
const keyOf = (a: Agreement) => `${a.kind}:${a.version}`;

export function Agreements({ me }: { me: Me }) {
  const api = useVisitorApi();
  const { setMe, refresh, signOut } = useSession();
  const notify = useToast();
  const [ticked, setTicked] = useState<Set<string>>(() => new Set());
  const [changed, setChanged] = useState(false);
  const act = useAct();
  const refusal = act.error;
  useTop(changed);

  const pending = me.agreements;
  const all = pending.length > 0 && pending.every((a) => ticked.has(keyOf(a)));

  useEffect(() => {
    if (!refusal) return;
    // The text changed while it was being read: what is in force now is fetched, and has to be read again.
    if (refusal.code === "conflict") {
      setChanged(true);
      setTicked(new Set());
    }
    // "unauthorized": the license ended or the session ran out. "forbidden": this is no longer a guest's session. Either way, where things stand is asked again.
    if (refusal.code === "conflict" || refusal.code === "unauthorized" || refusal.code === "forbidden") void refresh();
    // The page is about to give way to the sign-in page: said in a message that outlives it.
    if (refusal.code === "unauthorized") notify(errorText(refusal));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refusal, refresh]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!all || act.busy) return;
    setChanged(false);
    const versions: { terms?: string; nda?: string } = {};
    for (const a of pending) versions[a.kind] = a.version;
    const next = await act.run(() => api.portal.accept(versions));
    if (next) setMe(next);
  };

  const toggle = (a: Agreement, on: boolean) =>
    setTicked((before) => {
      const next = new Set(before);
      if (on) next.add(keyOf(a));
      else next.delete(keyOf(a));
      return next;
    });

  const name = me.person.name || me.person.email;
  return (
    <VisitorPage
      wide
      icon={Signature}
      title={t("Avant d’entrer", "Before you come in")}
      lead={
        pending.length > 1
          ? t(`${name}, votre licence demande de lire et d’accepter les ${pending.length} textes qui suivent.`, `${name}, your license asks you to read and accept the ${pending.length} texts below.`)
          : t(`${name}, votre licence demande de lire et d’accepter le texte qui suit.`, `${name}, your license asks you to read and accept the text below.`)
      }
    >
      <form onSubmit={submit} noValidate data-agreements>
        {changed && (
          <div className="mb-4" data-agreements-changed>
            <Banner tone="warn" role="status">
              {t("Un texte a été modifié pendant votre lecture. Voici la version en vigueur : relisez-la avant de l’accepter.", "A text was changed while you were reading. This is the version now in force: read it again before accepting it.")}
            </Banner>
          </div>
        )}
        <div className="space-y-5">
          {pending.map((a) => {
            const title = say(a.title);
            return (
              <section key={keyOf(a)} data-agreement={a.kind} data-version={a.version} aria-labelledby={`agree-${a.kind}-title`}>
                <h2 id={`agree-${a.kind}-title`} className="text-[14px] font-semibold text-ink">
                  {title}
                </h2>
                {/* Reachable with the keyboard, so that a long text can be scrolled without a mouse. */}
                <div tabIndex={0} role="group" aria-labelledby={`agree-${a.kind}-title`} className="scroll-quiet mt-2 max-h-[38vh] min-h-24 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-line bg-subtle px-4 py-3 text-[13px] leading-[21px] text-neutral-800">
                  {say(a.text)}
                </div>
                <label className="mt-2.5 flex cursor-pointer items-start gap-2.5 rounded-[10px] border border-line px-3 py-2.5">
                  <input id={`agree-${a.kind}`} type="checkbox" checked={ticked.has(keyOf(a))} onChange={(e) => toggle(a, e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-black" />
                  <span className="text-[12.5px] leading-[18px] text-neutral-700">{t(<>J’ai lu et j’accepte : <span className="font-medium text-ink">{title}</span></>, <>I have read and I accept: <span className="font-medium text-ink">{title}</span></>)}</span>
                </label>
              </section>
            );
          })}
        </div>
        {refusal && refusal.code !== "conflict" && refusal.code !== "unauthorized" && refusal.code !== "forbidden" && (
          <div className="mt-4">
            <ErrorNote error={refusal} />
          </div>
        )}
        <div className="mt-5">
          <Submit id="agree-continue" busy={act.busy} disabled={!all}>
            {t("Continuer", "Continue")}
          </Submit>
        </div>
      </form>
      <LinkRow>
        <span className="min-w-0 text-[12px] text-neutral-500 [overflow-wrap:anywhere]">{me.person.email}</span>
        <TextLink id="agree-signout" onClick={() => void signOut()}>
          {t("Se déconnecter", "Sign out")}
        </TextLink>
      </LinkRow>
    </VisitorPage>
  );
}
