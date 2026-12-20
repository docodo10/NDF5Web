"use client";

/**
 * The owner's own sign-in: the authenticator app that adds a second step to
 * it, and the devices the owner is signed in on. Unlike the settings above
 * it, what is done here is done at once: none of it waits for "Save".
 */
import clsx from "clsx";
import { Download, ExternalLink, MonitorSmartphone } from "lucide-react";
import { useState } from "react";
import type { Device, OwnerSecurity } from "@/access/contract";
import { Badge, Banner, Confirm, CopyButton, ErrorNote, FieldError, Loading, LoadState } from "@/components/access/kit";
import { Field, INPUT, ModalShell } from "@/components/dialog-kit";
import { Button } from "@/components/ui";
import { useAct, useLoad, useOwnerApi } from "@/lib/access/provider";
import { errorText, formatInstant, fromNow } from "@/lib/access/texts";
import { formatMoment } from "@/lib/format";
import { getLang, t } from "@/lib/i18n";
import { useVault } from "@/lib/store";
import { saveToDisk } from "@/lib/uploads";
import { Aside, Box, Group, Line, Panel } from "./parts";

/** The code of an authenticator app is always six digits, whatever length the codes sent by email have. */
const APP_DIGITS = 6;

type Open = null | { kind: "setup"; replacing: boolean } | { kind: "remove" } | { kind: "signOut"; device: Device | null };

export function OwnerSignIn({ demo, ownerEmail }: { demo: boolean; ownerEmail: string }) {
  const api = useOwnerApi();
  const { notify } = useVault();
  const security = useLoad(() => api.admin.security.get(), []);
  const [open, setOpen] = useState<Open>(null);
  const act = useAct();

  const signOut = async (device: Device | null) => {
    const next = await act.run(() => api.admin.security.endDevices(device?.id));
    if (!next) return;
    security.set(next);
    setOpen(null);
    notify(device ? t("Appareil déconnecté", "Device signed out") : t("Vos autres appareils sont déconnectés", "Your other devices are signed out"));
  };

  return (
    <Group
      id="signin"
      title={t("Votre connexion", "Your sign-in")}
      lead={t(
        "Comment vous, le propriétaire, entrez dans la console. Ce qui se fait ici prend effet tout de suite : ce n’est pas un réglage à enregistrer.",
        "How you, the owner, get into the console. What is done here takes effect at once: it is not a setting to save.",
      )}
    >
      <div data-owner-signin>
        <LoadState state={security}>
          {(state) => (
            <>
              <Panel
                title={t("Deuxième étape", "Second step")}
                description={
                  ownerEmail
                    ? t(
                        `Vous vous connectez avec un code envoyé à ${ownerEmail}. Une application d’authentification, sur votre téléphone, y ajoute un second code : votre boîte de courriel seule ne suffit plus pour entrer.`,
                        `You sign in with a code sent to ${ownerEmail}. An authenticator app on your phone adds a second code to it: your mailbox alone is then no longer enough to get in.`,
                      )
                    : t(
                        "Vous vous connectez avec un code envoyé à votre adresse. Une application d’authentification, sur votre téléphone, y ajoute un second code : votre boîte de courriel seule ne suffit plus pour entrer.",
                        "You sign in with a code sent to your address. An authenticator app on your phone adds a second code to it: your mailbox alone is then no longer enough to get in.",
                      )
                }
              >
                <Box>
                  <div data-two-factor={state.twoFactor ? "on" : "off"}>
                    <Line
                      label={t("Application d’authentification", "Authenticator app")}
                      hint={
                        state.twoFactor
                          ? t(`Ajoutée le ${formatInstant(state.enabledAt)}. Son code est demandé à chaque connexion, après celui reçu par courriel.`, `Added on ${formatInstant(state.enabledAt)}. Its code is asked for at each sign-in, after the one received by email.`)
                          : t("Aucune : le code reçu par courriel suffit pour entrer comme propriétaire.", "None: the code received by email is all it takes to get in as the owner.")
                      }
                    >
                      {state.twoFactor ? (
                        <>
                          <Badge tone="green">{t("Activée", "On")}</Badge>
                          <Button size="sm" id="owner-replace-app" onClick={() => setOpen({ kind: "setup", replacing: true })}>
                            {t("Refaire l’installation", "Set up again")}
                          </Button>
                          <Button size="sm" id="owner-remove-app" onClick={() => setOpen({ kind: "remove" })}>
                            {t("Retirer", "Remove")}
                          </Button>
                        </>
                      ) : (
                        <>
                          <Badge>{t("Désactivée", "Off")}</Badge>
                          <Button size="sm" id="owner-add-app" onClick={() => setOpen({ kind: "setup", replacing: false })}>
                            {t("Ajouter une application", "Add an app")}
                          </Button>
                        </>
                      )}
                    </Line>
                  </div>
                  {state.twoFactor && (
                    <Line
                      label={t("Codes de secours", "Recovery codes")}
                      hint={
                        state.recoveryCodesLeft <= 2
                          ? t("Pour le jour où vous n’avez pas votre téléphone : chacun remplace une fois le code de l’application. Il en reste peu : refaites l’installation pour en recevoir de nouveaux.", "For the day you do not have your phone: each one stands in once for the app’s code. Few are left: set the app up again to be given new ones.")
                          : t("Pour le jour où vous n’avez pas votre téléphone : chacun remplace une fois le code de l’application.", "For the day you do not have your phone: each one stands in once for the app’s code.")
                      }
                    >
                      <span data-recovery-left={state.recoveryCodesLeft}>
                        <Badge tone={state.recoveryCodesLeft <= 2 ? "amber" : "neutral"}>{t(`${state.recoveryCodesLeft} restant${state.recoveryCodesLeft > 1 ? "s" : ""}`, `${state.recoveryCodesLeft} left`)}</Badge>
                      </span>
                    </Line>
                  )}
                  {demo && (
                    <Aside>
                      {t(
                        `Dans la démonstration, la console s’ouvre sans connexion : cette deuxième étape ne vous y est donc jamais demandée. Pour l’essayer, connectez-vous à l’entrée des visiteurs avec ${ownerEmail || "votre adresse"}.`,
                        `In the demonstration the console opens without signing in, so this second step is never asked of you here. To try it, sign in at the visitors’ entrance with ${ownerEmail || "your address"}.`,
                      )}
                    </Aside>
                  )}
                </Box>
              </Panel>

              <Panel
                title={t("Appareils connectés", "Devices signed in")}
                description={t("Les navigateurs où vous êtes connecté comme propriétaire en ce moment. Déconnectez ceux que vous ne reconnaissez pas.", "The browsers where you are signed in as the owner right now. Sign out any you do not recognize.")}
              >
                <Box>
                  <ul aria-label={t("Appareils connectés", "Devices signed in")}>
                    {state.devices.map((device) => (
                      <li key={device.id} data-device={device.id} data-current={device.current ? "true" : undefined} className="flex min-h-[52px] flex-wrap items-center gap-x-3 gap-y-2 border-t border-hair py-2.5 first:border-t-0">
                        <MonitorSmartphone aria-hidden className="size-4 shrink-0 text-neutral-400" strokeWidth={1.75} />
                        <div className="min-w-0 flex-1 basis-[200px]">
                          <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-ink">
                            {deviceName(device.label)}
                            {device.current && <Badge tone="green">{t("Cet appareil", "This device")}</Badge>}
                          </p>
                          <p className="text-[12px] leading-[17px] text-neutral-500" title={formatInstant(device.createdAt)}>
                            {t(`Connecté ${fromNow(device.createdAt)} · actif ${fromNow(device.lastSeenAt)}`, `Signed in ${fromNow(device.createdAt)} · active ${fromNow(device.lastSeenAt)}`)}
                            {device.country && ` · ${countryName(device.country)}`}
                          </p>
                        </div>
                        {!device.current && (
                          <Button size="sm" onClick={() => (act.clear(), setOpen({ kind: "signOut", device }))}>
                            {t("Déconnecter", "Sign out")}
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                  {state.devices.some((device) => !device.current) && (
                    <div className="flex justify-end border-t border-hair py-2.5">
                      <Button size="sm" id="owner-signout-others" onClick={() => (act.clear(), setOpen({ kind: "signOut", device: null }))}>
                        {t("Déconnecter tous les autres", "Sign out all the others")}
                      </Button>
                    </div>
                  )}
                  {demo && <Aside>{t("Dans la démonstration, chaque chargement de cette page compte comme une nouvelle connexion : c’est pourquoi un même navigateur peut apparaître plusieurs fois.", "In the demonstration every load of this page counts as a new sign-in, which is why one browser may be listed several times.")}</Aside>}
                </Box>
              </Panel>
            </>
          )}
        </LoadState>
      </div>

      {open?.kind === "setup" && (
        <SetupDialog
          replacing={open.replacing}
          onClose={() => setOpen(null)}
          onEnabled={() => void security.reload()}
          onDone={() => {
            setOpen(null);
            notify(t("Application d’authentification ajoutée", "Authenticator app added"));
          }}
        />
      )}
      {open?.kind === "remove" && (
        <RemoveDialog
          onClose={() => setOpen(null)}
          onRemoved={(next) => {
            security.set(next);
            setOpen(null);
            notify(t("Application d’authentification retirée", "Authenticator app removed"));
          }}
        />
      )}
      {open?.kind === "signOut" && (
        <Confirm
          title={open.device ? t("Déconnecter cet appareil ?", "Sign this device out?") : t("Déconnecter tous vos autres appareils ?", "Sign out all your other devices?")}
          confirmLabel={t("Déconnecter", "Sign out")}
          busy={act.busy}
          error={act.error}
          onConfirm={() => void signOut(open.device)}
          onClose={() => setOpen(null)}
        >
          <p>
            {open.device
              ? t(`Il faudra s’y connecter de nouveau pour revenir dans la console (${deviceName(open.device.label)}).`, `Signing in again will be needed there to come back into the console (${deviceName(open.device.label)}).`)
              : t("Seul cet appareil reste connecté. Les autres devront se connecter de nouveau.", "Only this device stays signed in. The others will have to sign in again.")}
          </p>
        </Confirm>
      )}
    </Group>
  );
}

/** A browser the server could not put a name to comes back under one fixed English label: said here in the language of the interface. */
const deviceName = (label: string): string => (label === "Unknown device" ? t("Appareil non reconnu", "Unrecognized device") : label);

/** "Canada" for "CA", in the language of the interface; the two letters when the browser cannot say. */
function countryName(code: string): string {
  try {
    return new Intl.DisplayNames([getLang() === "fr" ? "fr-CA" : "en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Where the code shown by the authenticator app is typed. Six digits, never more. */
function AppCode({ id, value, onChange, focused }: { id: string; value: string; onChange: (value: string) => void; focused?: boolean }) {
  return (
    <input
      id={id}
      {...(focused ? { "data-autofocus": true } : {})}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, APP_DIGITS))}
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9]*"
      placeholder={"•".repeat(APP_DIGITS)}
      aria-label={t("Code à 6 chiffres de l’application d’authentification", "6-digit code from the authenticator app")}
      className={clsx(INPUT, "h-12 text-center font-mono text-[22px] font-semibold tracking-[0.4em] placeholder:font-sans placeholder:tracking-[0.3em] placeholder:text-neutral-300")}
    />
  );
}

/* -------------------------------------------------------------------- Setup */

/**
 * Adds an authenticator app, in two steps: the key to give the app and a
 * first code to prove it was taken down right, then the recovery codes,
 * shown this once.
 */
function SetupDialog(props: { replacing: boolean; onClose: () => void; onEnabled: () => void; onDone: () => void }) {
  const api = useOwnerApi();
  const [current, setCurrent] = useState("");
  const [started, setStarted] = useState<{ secret: string; uri: string } | null>(null);
  const prove = useAct();
  // Adding a first app needs nothing more than the open session. Replacing one takes a code from the app in force: a session left open on a desk must not be enough to take the second step over.
  if (!props.replacing || started) return <SetupSteps {...props} started={started} />;
  const begin = async () => {
    if (current.trim().length < APP_DIGITS || prove.busy) return;
    const key = await prove.run(() => api.auth.totpSetup(current));
    if (!key) return setCurrent("");
    setStarted(key);
  };
  return (
    <ModalShell
      title={t("Refaire l’installation de l’application", "Set the authenticator app up again")}
      description={t("D’abord, un code de l’application actuelle : c’est ce qui prouve que c’est bien vous qui la remplacez.", "First, a code from the current app: it is what proves that you are the one replacing it.")}
      onClose={props.onClose}
      onSubmit={() => void begin()}
      width={440}
      footer={
        <>
          <Button onClick={props.onClose}>{t("Annuler", "Cancel")}</Button>
          <Button type="submit" variant="primary" id="owner-app-prove" disabled={current.trim().length < APP_DIGITS || prove.busy}>
            {prove.busy ? t("Vérification…", "Checking…") : t("Continuer", "Continue")}
          </Button>
        </>
      }
    >
      <Field label={t("Code de l’application actuelle", "Code from the current app")} hint={t("Vous n’avez plus l’application ? Un de vos codes de secours fait l’affaire : il sera utilisé.", "You no longer have the app? One of your recovery codes will do: it will be used up.")}>
        <input id="owner-app-current" data-autofocus value={current} onChange={(e) => setCurrent(e.target.value.slice(0, 24))} autoComplete="one-time-code" spellCheck={false} className={clsx(INPUT, "font-mono tracking-[0.08em]")} />
      </Field>
      <ErrorNote error={prove.error} />
    </ModalShell>
  );
}

function SetupSteps({ replacing, onClose, onEnabled, onDone, started }: { replacing: boolean; onClose: () => void; onEnabled: () => void; onDone: () => void; started: { secret: string; uri: string } | null }) {
  const api = useOwnerApi();
  // Asking for the key is what starts the setup; it is asked once, when the dialog opens (or was, with the current app's code, when one is being replaced).
  const setup = useLoad(async () => started ?? (await api.auth.totpSetup()), []);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [kept, setKept] = useState(false);
  const act = useAct();

  const enable = async () => {
    if (code.length !== APP_DIGITS || act.busy) return;
    const result = await act.run(() => api.auth.totpEnable(code));
    if (!result) return setCode("");
    setCodes(result.recoveryCodes);
    onEnabled();
  };

  if (codes) {
    const save = () => {
      const text = t(
        `Coffre NFD — codes de secours du propriétaire\r\n\r\n${codes.join("\r\n")}\r\n\r\nCréés le ${formatMoment(new Date())}.\r\nChaque code remplace une fois le code de l’application d’authentification.\r\nGardez-les ailleurs que sur votre téléphone.\r\n`,
        `NDF Vault — the owner’s recovery codes\r\n\r\n${codes.join("\r\n")}\r\n\r\nCreated on ${formatMoment(new Date())}.\r\nEach code stands in once for the code of the authenticator app.\r\nKeep them somewhere other than your phone.\r\n`,
      );
      void saveToDisk(t("codes-de-secours-ndf-vault.txt", "ndf-vault-recovery-codes.txt"), new Blob([text], { type: "text/plain" }));
    };
    return (
      <ModalShell
        title={t("Notez vos codes de secours", "Save your recovery codes")}
        // The codes exist nowhere else in readable form: the dialog only closes once the owner says they are kept.
        onClose={() => kept && onDone()}
        onSubmit={() => kept && onDone()}
        width={480}
        footer={
          <Button type="submit" variant="primary" id="owner-codes-done" disabled={!kept}>
            {t("Terminer", "Done")}
          </Button>
        }
      >
        <Banner tone="ok">{t("L’application d’authentification est ajoutée : son code vous sera demandé à chaque connexion.", "The authenticator app is added: its code will be asked of you at each sign-in.")}</Banner>
        <p className="mt-3 text-[13px] leading-5 text-neutral-600">
          {t(
            "Le jour où vous n’avez pas votre téléphone, un de ces codes remplace celui de l’application. Chacun ne sert qu’une fois. Ils ne seront plus jamais affichés.",
            "The day you do not have your phone, one of these codes stands in for the app’s. Each works once only. They will never be shown again.",
          )}
        </p>
        <div className="mt-3 rounded-xl border border-line bg-subtle px-4 py-3.5">
          <ul data-owner-recovery-codes className="grid grid-cols-2 gap-x-6 gap-y-1.5 font-mono text-[14px] font-semibold tracking-[0.04em] text-ink" aria-label={t("Codes de secours", "Recovery codes")}>
            {codes.map((c) => (
              <li key={c} data-owner-recovery-code className="select-all">
                {c}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <CopyButton text={codes.join("\n")} label={t("Tout copier", "Copy all")} />
            <Button size="sm" icon={Download} onClick={save}>
              {t("Enregistrer (.txt)", "Save (.txt)")}
            </Button>
          </div>
        </div>
        <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-[10px] border border-line px-3 py-2.5">
          <input id="owner-codes-saved" type="checkbox" checked={kept} onChange={(e) => setKept(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-black" />
          <span className="text-[12.5px] leading-[18px] text-neutral-700">{t("J’ai mis ces codes en lieu sûr, ailleurs que sur mon téléphone.", "I have put these codes somewhere safe, other than on my phone.")}</span>
        </label>
      </ModalShell>
    );
  }

  return (
    <ModalShell
      title={replacing ? t("Refaire l’installation de l’application", "Set the authenticator app up again") : t("Ajouter une application d’authentification", "Add an authenticator app")}
      description={
        replacing
          ? t("L’application actuelle continue de fonctionner jusqu’à ce que la nouvelle soit confirmée. Vous recevrez ensuite de nouveaux codes de secours ; les anciens ne fonctionneront plus.", "The current app keeps working until the new one is confirmed. You will then be given new recovery codes; the old ones will stop working.")
          : t("Une application comme celles qu’on utilise pour une banque ou une messagerie : elle affiche un code qui change toutes les 30 secondes.", "An app like the ones used for a bank or a mail account: it shows a code that changes every 30 seconds.")
      }
      onClose={onClose}
      onSubmit={() => void enable()}
      width={480}
      footer={
        <>
          <Button onClick={onClose}>{t("Annuler", "Cancel")}</Button>
          <Button type="submit" variant="primary" id="owner-app-enable" disabled={!setup.data || code.length !== APP_DIGITS || act.busy}>
            {act.busy ? t("Vérification…", "Checking…") : t("Activer", "Turn on")}
          </Button>
        </>
      }
    >
      {setup.data ? (
        <>
          <p className="text-[12.5px] font-semibold text-neutral-700">{t("1. Donnez cette clé à l’application", "1. Give the app this key")}</p>
          <div className="mt-1.5 rounded-xl border border-line bg-subtle px-4 py-3.5">
            <p data-totp-secret={setup.data.secret} className="select-all break-words font-mono text-[15px] font-semibold leading-6 tracking-[0.04em] text-ink">
              {setup.data.secret.match(/.{1,4}/g)?.join(" ")}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <CopyButton text={setup.data.secret} label={t("Copier la clé", "Copy the key")} />
              <a href={setup.data.uri} data-totp-uri className="inline-flex h-8 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-line bg-white px-3 text-[12.5px] font-medium text-neutral-800 shadow-xs transition-colors duration-150 hover:bg-subtle">
                <ExternalLink className="size-4 shrink-0" strokeWidth={1.75} />
                {t("Ouvrir dans mon application", "Open in my authenticator app")}
              </a>
            </div>
          </div>
          <p className="mt-2 text-[12px] leading-[17px] text-neutral-500">
            {t(
              "Le lien fonctionne quand l’application est sur cet appareil. Sinon, dans l’application, choisissez d’entrer une clé à la main et tapez celle-ci. Si elle demande un type : basée sur le temps, 6 chiffres.",
              "The link works when the app is on this device. Otherwise, in the app, choose to enter a key by hand and type this one. If it asks for a type: time-based, 6 digits.",
            )}
          </p>
          <p className="mt-4 text-[12.5px] font-semibold text-neutral-700">{t("2. Tapez le code que l’application affiche", "2. Type the code the app shows")}</p>
          <div className="mt-1.5">
            <AppCode id="owner-app-code" value={code} onChange={(next) => (act.clear(), setCode(next))} />
          </div>
          <FieldError>{errorText(act.error)}</FieldError>
        </>
      ) : setup.error ? (
        <Banner
          tone="error"
          action={
            <Button size="sm" onClick={() => void setup.reload()}>
              {t("Réessayer", "Try again")}
            </Button>
          }
        >
          {errorText(setup.error)}
        </Banner>
      ) : (
        <Loading />
      )}
    </ModalShell>
  );
}

/* ------------------------------------------------------------------- Remove */

function RemoveDialog({ onClose, onRemoved }: { onClose: () => void; onRemoved: (next: OwnerSecurity) => void }) {
  const api = useOwnerApi();
  const [code, setCode] = useState("");
  const act = useAct();
  const remove = async () => {
    if (code.trim().length < APP_DIGITS || act.busy) return;
    const next = await act.run(() => api.admin.security.totpDisable(code.trim()));
    if (next) onRemoved(next);
    else setCode("");
  };
  return (
    <ModalShell
      title={t("Retirer l’application d’authentification ?", "Remove the authenticator app?")}
      onClose={onClose}
      onSubmit={() => void remove()}
      footer={
        <>
          <Button onClick={onClose}>{t("Annuler", "Cancel")}</Button>
          <Button type="submit" variant="primary" id="owner-app-remove" disabled={code.trim().length < APP_DIGITS || act.busy} className="!bg-red-600 hover:!bg-red-700">
            {t("Retirer l’application", "Remove the app")}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-[13px] leading-5 text-neutral-600">
        <p>{t("Le code reçu par courriel suffira de nouveau pour entrer comme propriétaire, et vos codes de secours ne serviront plus. Vos autres appareils seront déconnectés.", "The code received by email will again be all it takes to get in as the owner, and your recovery codes will stop working. Your other devices will be signed out.")}</p>
        <p className="font-medium text-ink">{t("Pour confirmer, tapez le code que l’application affiche en ce moment.", "To confirm, type the code the app shows right now.")}</p>
      </div>
      <div className="mt-3">
        {/* A code from the app, or a recovery code when the phone is gone: both are taken here. */}
        <input id="owner-remove-code" data-autofocus value={code} onChange={(e) => (act.clear(), setCode(e.target.value.slice(0, 24)))} autoComplete="one-time-code" spellCheck={false} aria-label={t("Code de l’application, ou code de secours", "Code from the app, or a recovery code")} placeholder={t("Code de l’application, ou code de secours", "Code from the app, or a recovery code")} className={clsx(INPUT, "font-mono tracking-[0.04em] placeholder:font-sans placeholder:tracking-normal")} />
      </div>
      <FieldError>{act.error?.code === "code_wrong" ? t("Ce code n’est pas accepté. Un code ne sert qu’une fois : si vous venez de l’utiliser, attendez le suivant.", "That code is not accepted. A code works once only: if you just used this one, wait for the next.") : errorText(act.error)}</FieldError>
      <p className="mt-3 text-[12px] leading-[17px] text-neutral-500">
        {t(
          "Vous n’avez plus l’application ? Fermez ceci et choisissez plutôt « Refaire l’installation » : l’ancienne application n’y est pas nécessaire.",
          "No longer have the app? Close this and choose “Set up again” instead: it does not need the old app.",
        )}
      </p>
    </ModalShell>
  );
}
