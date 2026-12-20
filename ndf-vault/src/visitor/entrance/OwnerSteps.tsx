"use client";

/**
 * What the owner goes through after the code received by email: the code of
 * an authenticator app, asked at every sign-in once one is set up, or the
 * setting up of one the first time. The session exists but opens nothing
 * until this step is passed, and the server closes it after a few wrong
 * codes: the emailed code then has to be earned again.
 */
import { Download, LayoutDashboard, ShieldCheck, Smartphone } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import type { Me } from "@/access/contract";
import { Banner, CopyButton, ErrorNote, Loading } from "@/components/access/kit";
import { Button } from "@/components/ui";
import type { AccessError } from "@/lib/access/client";
import { useAct, useLoad, useSession, useVisitorApi } from "@/lib/access/provider";
import { errorText, formatInstant } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import { saveToDisk } from "@/lib/uploads";
import { VisitorPage } from "../frame";
import { Address, countdown, DigitsField, focusField, LinkRow, Retry, Submit, TALL_ON_PHONE, TextField, TextLink, useDemo, useRetryIn, useTop } from "./parts";

/** An authenticator app shows six digits, whatever length the owner chose for the codes sent by email. */
const APP_DIGITS = 6;

/** Why a sign-in that was under way has to start again. */
export type Lost = "closed";

/** The refusals that mean this screen no longer shows where the sign-in stands. */
function useLostSession(error: AccessError | null, onLost: (why: Lost) => void): void {
  const { refresh } = useSession();
  useEffect(() => {
    if (!error) return;
    // The session is gone: closed after too many wrong codes, or left open too long.
    if (error.code === "unauthorized") onLost("closed");
    // "forbidden" and "conflict": the step is not the one shown any more. Finished in another tab, or the app was removed meanwhile.
    if (error.code === "unauthorized" || error.code === "forbidden" || error.code === "conflict") void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error]);
}

const stale = (error: AccessError | null) => error?.code === "unauthorized" || error?.code === "forbidden" || error?.code === "conflict";

const who = (me: Me) => <Address>{me.person.email}</Address>;

function SignOutLink({ id }: { id: string }) {
  const { signOut } = useSession();
  return (
    <TextLink id={id} onClick={() => void signOut()}>
      {t("Se déconnecter", "Sign out")}
    </TextLink>
  );
}

/* --------------------------------------------------------- The second step */

/** Stage "totp": the code of the authenticator app, or one of the recovery codes. */
export function SecondStep({ me, onLost }: { me: Me; onLost: (why: Lost) => void }) {
  const api = useVisitorApi();
  const { setMe, signOut } = useSession();
  const [way, setWay] = useState<"app" | "recovery">("app");
  const [code, setCode] = useState("");
  const act = useAct();
  const refusal = act.error;
  useLostSession(refusal, onLost);
  useTop(way);

  const field = way === "app" ? "signin-totp" : "signin-recovery";
  const wrong = refusal?.code === "code_wrong";
  // After the last try the server closes this sign-in at the next code, right or wrong: the way on is to start again.
  const spent = wrong && refusal.attemptsLeft === 0;
  const ready = way === "app" ? code.length === APP_DIGITS : code.replace(/[\s\-_.]/g, "").length >= 10;

  useEffect(() => {
    if (!wrong) return;
    setCode("");
    if (!spent) focusField(field);
  }, [refusal, wrong, spent, field]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || act.busy || spent) return;
    const next = await act.run(() => api.auth.totp(code));
    if (next) setMe(next);
  };

  const change = (to: "app" | "recovery") => {
    setWay(to);
    setCode("");
    act.clear();
    focusField(to === "app" ? "signin-totp" : "signin-recovery");
  };

  return (
    <VisitorPage
      icon={ShieldCheck}
      title={t("Deuxième étape", "Second step")}
      lead={
        way === "app"
          ? t(<>Connecté en tant que {who(me)}. Il reste à entrer le code de votre application d’authentification.</>, <>Signed in as {who(me)}. One thing left: the code from your authenticator app.</>)
          : t(<>Connecté en tant que {who(me)}. Il reste à entrer un de vos codes de secours, à la place du code de l’application.</>, <>Signed in as {who(me)}. One thing left: one of your recovery codes, in place of the app’s code.</>)
      }
    >
      <form onSubmit={submit} noValidate data-owner-step="totp" data-way={way}>
        {way === "app" ? (
          <DigitsField
            id="signin-totp"
            label={t("Code de l’application d’authentification", "Code from the authenticator app")}
            value={code}
            onChange={setCode}
            digits={APP_DIGITS}
            autoFocus
            disabled={act.busy || spent}
            error={wrong ? errorText(refusal) : undefined}
            hint={t("Le code change toutes les 30 secondes, et chacun ne sert qu’une fois.", "The code changes every 30 seconds, and each one works once.")}
          />
        ) : (
          <TextField
            id="signin-recovery"
            mono
            label={t("Code de secours", "Recovery code")}
            value={code}
            onChange={setCode}
            placeholder="XXXXX-XXXXX"
            autoComplete="off"
            maxLength={40}
            autoFocus
            disabled={act.busy || spent}
            error={wrong ? errorText(refusal) : undefined}
            hint={t("Un des codes notés quand l’application a été ajoutée. Chacun ne sert qu’une fois.", "One of the codes written down when the app was added. Each one works once.")}
          />
        )}
        {refusal && !wrong && !stale(refusal) && (
          <div className="mb-4">
            <ErrorNote error={refusal} />
          </div>
        )}
        {spent ? (
          <Submit id="signin-totp-restart" onClick={() => void signOut()}>
            {t("Recommencer la connexion", "Start signing in again")}
          </Submit>
        ) : (
          <Submit id="signin-totp-submit" busy={act.busy} disabled={!ready}>
            {t("Ouvrir la console", "Open the console")}
          </Submit>
        )}
      </form>
      <LinkRow>
        {/* Once no try is left, the other kind of code would be refused just the same: only starting again is offered. */}
        {spent ? (
          <span />
        ) : way === "app" ? (
          <TextLink id="signin-use-recovery" onClick={() => change("recovery")}>
            {t("Utiliser un code de secours", "Use a recovery code")}
          </TextLink>
        ) : (
          <TextLink id="signin-use-app" onClick={() => change("app")}>
            {t("Utiliser l’application", "Use the app")}
          </TextLink>
        )}
        <SignOutLink id="signin-totp-signout" />
      </LinkRow>
    </VisitorPage>
  );
}

/* ---------------------------------------------------------------- Setting up */

/** The recovery codes, shown once: they leave the screen only when the owner says they are kept somewhere. */
function RecoveryCodes({ codes, me }: { codes: string[]; me: Me }) {
  const { setMe } = useSession();
  const [saved, setSaved] = useState(false);
  useTop("codes");
  const save = () => {
    const list = codes.join("\r\n");
    const text = t(
      `Coffre NFD — codes de secours\r\n\r\n${list}\r\n\r\nCréés le ${formatInstant(new Date().toISOString())} pour ${me.person.email}.\r\nChaque code remplace une fois le code de l’application d’authentification.\r\nGardez-les ailleurs que sur le téléphone où se trouve l’application.\r\n`,
      `NDF Vault — recovery codes\r\n\r\n${list}\r\n\r\nCreated on ${formatInstant(new Date().toISOString())} for ${me.person.email}.\r\nEach code takes the place of the authenticator app’s code, once.\r\nKeep them somewhere other than the phone the app is on.\r\n`,
    );
    void saveToDisk(t("codes-de-secours-ndf-vault.txt", "ndf-vault-recovery-codes.txt"), new Blob([text], { type: "text/plain" }));
  };
  return (
    <VisitorPage
      wide
      icon={ShieldCheck}
      title={t("Gardez vos codes de secours", "Keep your recovery codes")}
      lead={t(
        "La deuxième étape est en place. Si vous n’avez plus votre téléphone, un de ces codes remplace le code de l’application. Chacun ne sert qu’une fois.",
        "The second step is on. If you no longer have your phone, one of these codes takes the place of the app’s code. Each one works once.",
      )}
    >
      <div data-owner-step="recovery-codes">
        <div className="rounded-xl border border-line bg-subtle px-4 py-3.5">
          <p className="text-[11.5px] font-semibold uppercase tracking-[0.1em] text-neutral-500">{t("Codes de secours", "Recovery codes")}</p>
          <ul data-recovery-codes className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1.5">
            {codes.map((code) => (
              <li key={code} className="select-all font-mono text-[15px] font-semibold tracking-[0.02em] text-ink max-sm:text-[14px]">
                {code}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <span className={TALL_ON_PHONE}>
              <CopyButton text={codes.join("\n")} />
            </span>
            <Button size="sm" icon={Download} onClick={save} className="max-sm:h-9">
              {t("Enregistrer (.txt)", "Save (.txt)")}
            </Button>
          </div>
        </div>
        <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-[10px] border border-line px-3 py-2.5">
          <input id="signin-codes-saved" type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-black" />
          <span className="text-[12.5px] leading-[18px] text-neutral-700">
            {t(
              <>J’ai gardé ces codes dans un endroit sûr, <span className="font-medium text-ink">ailleurs que sur mon téléphone</span>. Ils ne seront plus affichés.</>,
              <>I have kept these codes in a safe place, <span className="font-medium text-ink">somewhere other than my phone</span>. They will not be shown again.</>,
            )}
          </span>
        </label>
        <div className="mt-4">
          <Submit id="signin-codes-continue" disabled={!saved} onClick={() => setMe(me)}>
            {t("Continuer", "Continue")}
          </Submit>
        </div>
      </div>
    </VisitorPage>
  );
}

/** Stage "totp-enroll": the console does not open until the owner's sign-in has a second step. */
export function Enroll({ me, onLost }: { me: Me; onLost: (why: Lost) => void }) {
  const api = useVisitorApi();
  // Asking for a key makes a new one: the server keeps only the last, so it is asked for once, when this step opens.
  const setup = useLoad(() => api.auth.totpSetup(), []);
  const [code, setCode] = useState("");
  const [remade, setRemade] = useState(false);
  const [done, setDone] = useState<{ codes: string[]; me: Me } | null>(null);
  const act = useAct();
  const refusal = act.error;
  const wait = useRetryIn(refusal);
  useLostSession(setup.error, onLost);

  const wrong = refusal?.code === "code_wrong";
  const { reload } = setup;
  // Here a "conflict" is not a lost session: the server no longer holds the key on screen. A new one is asked for, and the owner is told to use it.
  const remake = refusal?.code === "conflict";
  useLostSession(remake ? null : refusal, onLost);
  useEffect(() => {
    if (!wrong && !remake) return;
    setCode("");
    if (wrong) return focusField("signin-totp-new");
    setRemade(true);
    void reload();
  }, [refusal, wrong, remake, reload]);

  if (done) return <RecoveryCodes codes={done.codes} me={done.me} />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (code.length !== APP_DIGITS || act.busy || wait > 0) return;
    const result = await act.run(() => api.auth.totpEnable(code));
    if (result) setDone({ codes: result.recoveryCodes, me: result.me });
  };

  const NUMBER = "flex size-6 shrink-0 items-center justify-center rounded-full bg-ink text-[12px] font-semibold tabular-nums text-white";

  return (
    <VisitorPage
      wide
      icon={Smartphone}
      title={t("Ajoutez une deuxième étape", "Add a second step")}
      lead={t(
        <>Connecté en tant que {who(me)}. Avant que la console s’ouvre, votre connexion doit avoir une deuxième étape : le code d’une application d’authentification sur votre téléphone, en plus du code reçu par courriel.</>,
        <>Signed in as {who(me)}. Before the console opens, your sign-in needs a second step: the code of an authenticator app on your phone, on top of the code received by email.</>,
      )}
    >
      <div data-owner-step="totp-enroll">
        {setup.data === undefined ? (
          setup.error && !stale(setup.error) ? (
            <Banner tone="error" action={<Retry onClick={() => void reload()} />}>
              {errorText(setup.error)}
            </Banner>
          ) : (
            <Loading />
          )
        ) : (
          <form onSubmit={submit} noValidate>
            <ol className="space-y-5">
              <li className="flex gap-3">
                <span aria-hidden className={NUMBER}>
                  1
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-[13.5px] font-semibold leading-6 text-ink">{t("Ajoutez le Coffre NFD dans votre application d’authentification", "Add NDF Vault to your authenticator app")}</h2>
                  <p className="mt-0.5 text-[12.5px] leading-[18px] text-neutral-600">
                    {t("Sur le téléphone où l’application est installée, le bouton l’ouvre directement. Sinon, choisissez dans l’application d’entrer une clé à la main, et recopiez celle-ci.", "On the phone where the app is installed, the button opens it directly. Otherwise, choose to enter a key by hand in the app, and copy this one.")}
                  </p>
                  {remade && (
                    <div className="mt-2.5" data-totp-remade>
                      <Banner tone="warn" role="status">
                        {t("La clé a dû être refaite. Supprimez de l’application celle que vous aviez ajoutée, et ajoutez celle-ci.", "The key had to be made again. Remove the one you had added from the app, and add this one.")}
                      </Banner>
                    </div>
                  )}
                  <div className="mt-2.5 rounded-xl border border-line bg-subtle px-3.5 py-3">
                    <p className="text-[11.5px] font-semibold uppercase tracking-[0.1em] text-neutral-500">{t("Clé de configuration", "Setup key")}</p>
                    <p data-totp-secret className="mt-1.5 select-all break-words font-mono text-[15px] font-semibold leading-7 tracking-[0.02em] text-ink">
                      {setup.data.secret.match(/.{1,4}/g)?.join(" ")}
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <span className={TALL_ON_PHONE}>
                        <CopyButton text={setup.data.secret} label={t("Copier la clé", "Copy the key")} />
                      </span>
                      <a id="signin-totp-open" href={setup.data.uri} className="inline-flex h-8 shrink-0 items-center max-sm:h-9 justify-center gap-2 whitespace-nowrap rounded-lg border border-line bg-white px-3 text-[12.5px] font-medium text-neutral-800 shadow-xs transition-colors duration-150 hover:bg-subtle active:bg-fill">
                        <Smartphone className="size-4 shrink-0" strokeWidth={1.75} />
                        {t("Ouvrir dans mon application", "Open in my authenticator app")}
                      </a>
                    </div>
                  </div>
                  <p className="mt-2 text-[12px] leading-[17px] text-neutral-500">{t("Une nouvelle clé est créée chaque fois que cette page s’ouvre : seule la dernière fonctionne.", "A new key is made each time this page opens: only the latest one works.")}</p>
                </div>
              </li>
              <li className="flex gap-3">
                <span aria-hidden className={NUMBER}>
                  2
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-[13.5px] font-semibold leading-6 text-ink">{t("Entrez le code que l’application affiche", "Type the code the app shows")}</h2>
                  <div className="mt-2">
                    <DigitsField
                      id="signin-totp-new"
                      label={t(`Code à ${APP_DIGITS} chiffres de l’application`, `${APP_DIGITS}-digit code from the app`)}
                      value={code}
                      onChange={setCode}
                      digits={APP_DIGITS}
                      disabled={act.busy}
                      error={wrong ? t("Ce code n’est pas le bon. Vérifiez que la clé ajoutée est bien celle-ci, puis entrez le code affiché maintenant.", "That code is not right. Check that the key you added is this one, then type the code shown now.") : undefined}
                    />
                  </div>
                </div>
              </li>
            </ol>
            {refusal && !wrong && !stale(refusal) && (
              <div className="mt-4">
                {refusal.code === "rate_limited" ? (
                  <Banner tone="warn" role="alert">
                    {errorText(refusal)}
                  </Banner>
                ) : (
                  <ErrorNote error={refusal} />
                )}
              </div>
            )}
            <div className="mt-5">
              <Submit id="signin-totp-enable" busy={act.busy} disabled={code.length !== APP_DIGITS || wait > 0}>
                {wait > 0 ? t(`Réessayer dans ${countdown(wait)}`, `Try again in ${countdown(wait)}`) : t("Activer la deuxième étape", "Turn on the second step")}
              </Submit>
            </div>
          </form>
        )}
      </div>
      <LinkRow>
        <SignOutLink id="signin-enroll-signout" />
      </LinkRow>
    </VisitorPage>
  );
}

/* --------------------------------------------------------------------- In */

/**
 * Stage "ready", seen from the entrance. Connected to a server this never
 * shows: an owner who is in gets the vault. In the demonstration the person
 * at the screen is the owner already, and signing in as the owner on the
 * visitor's side leads here.
 */
export function OwnerIn({ me }: { me: Me }) {
  const demo = useDemo();
  return (
    <VisitorPage
      icon={ShieldCheck}
      title={t("Connecté comme propriétaire", "Signed in as the owner")}
      lead={
        <>
          {t(<>{who(me)} est l’adresse du propriétaire de cet espace : elle ouvre la console d’accès, pas l’espace des invités.</>, <>{who(me)} is the address of this room’s owner: it opens the access console, not the guests’ room.</>)}
          {demo && <> {t("Dans cette démonstration, la console vous était déjà ouverte.", "In this demonstration, the console was open to you already.")}</>}
        </>
      }
    >
      <div data-owner-step="ready">
        <Submit id="signin-owner-console" onClick={() => void (window.location.hash = "#access")}>
          <LayoutDashboard className="size-4" strokeWidth={1.75} />
          {t("Ouvrir la console d’accès", "Open the access console")}
        </Submit>
      </div>
      <LinkRow>
        <SignOutLink id="signin-owner-signout" />
      </LinkRow>
    </VisitorPage>
  );
}
