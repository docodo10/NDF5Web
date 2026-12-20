"use client";

/**
 * "Before going live": what has to be in place before anyone is invited,
 * each line with what it is and where to go to put it right. Laid out like
 * the security checkup of the vault's own settings, which the owner already
 * knows.
 */
import { CircleAlert, CircleCheck, CircleDashed } from "lucide-react";
import type { Readiness as ReadinessFacts } from "@/access/contract";
import { Card } from "@/components/access/kit";
import { Button } from "@/components/ui";
import { count } from "@/lib/format";
import { t } from "@/lib/i18n";
import type { TabProps } from "../AccessView";
import { TAB_LABEL } from "./Attention";

interface Check {
  id: string;
  ok: boolean;
  /** Worth having, but nothing waits on it. */
  optional?: boolean;
  label: string;
  hint: string;
  /** Where to go to put it right: the tab's name, and the way there. */
  action?: [label: string, go: () => void];
}

function checks(r: ReadinessFacts, go: TabProps["go"]): Check[] {
  const toSettings: Check["action"] = [TAB_LABEL.settings, () => go("settings")];
  return [
    r.server
      ? { id: "server", ok: true, label: t("Un serveur est connecté", "A server is connected"), hint: t("Les demandes arrivent de partout, et vos invités peuvent entrer.", "Requests come in from anywhere, and your guests can sign in.") }
      : {
          id: "server",
          ok: false,
          label: t("Aucun serveur n’est connecté", "No server is connected"),
          hint: t(
            "C’est une démonstration : la page est son propre serveur, et rien ne quitte ce navigateur. Le branchement à un serveur se fait à la mise en ligne du Coffre, pas depuis cette page.",
            "This is a demonstration: the page is its own server, and nothing leaves this browser. Connecting a server is done when the Vault is put online, not from this page.",
          ),
        },
    r.mail
      ? { id: "mail", ok: true, label: t("Les courriels sont vraiment envoyés", "Emails are really sent"), hint: t("Codes de connexion, réponses et rappels partent par le service de courriel.", "Sign-in codes, answers and reminders go out through the mail service.") }
      : {
          id: "mail",
          ok: false,
          label: t("Les courriels ne sont pas envoyés", "Emails are not sent"),
          hint: t(
            "Aucun service de courriel n’est connecté : chaque message est consigné sous « Courriels » et n’atteint personne. Sans courriel, personne ne reçoit de code pour entrer.",
            "No mail service is connected: every message is recorded under “Mail” and reaches nobody. Without email, nobody receives a code to come in.",
          ),
          action: [TAB_LABEL.mail, () => go("mail")],
        },
    r.ownerTwoFactor
      ? { id: "ownerTwoFactor", ok: true, label: t("Votre connexion a une deuxième étape", "Your sign-in has a second step"), hint: t("Une application d’authentification est demandée en plus du code reçu par courriel.", "An authenticator app is asked for on top of the code sent by email.") }
      : {
          id: "ownerTwoFactor",
          ok: false,
          label: t("Votre connexion n’a pas de deuxième étape", "Your sign-in has no second step"),
          hint: t("Ajoutez une application d’authentification : sans elle, qui lit vos courriels peut entrer à votre place.", "Add an authenticator app: without one, whoever reads your email can come in as you."),
          action: toSettings,
        },
    r.termsWritten
      ? { id: "termsWritten", ok: true, label: t("Les conditions d’accès sont rédigées", "The terms of access are written"), hint: t("Vos invités les acceptent avant d’entrer, quand leur licence le demande.", "Your guests accept them before coming in, when their license asks for it.") }
      : {
          id: "termsWritten",
          ok: false,
          label: t("Les conditions d’accès sont encore le texte d’exemple", "The terms of access are still the sample text"),
          hint: t("Remplacez-le par vos conditions avant d’inviter qui que ce soit.", "Replace it with your own terms before inviting anyone."),
          action: toSettings,
        },
    r.ndaWritten
      ? { id: "ndaWritten", ok: true, label: t("L’entente de confidentialité est rédigée", "The confidentiality agreement is written"), hint: t("Elle s’applique aux licences qui la demandent.", "It applies to the licenses that ask for it.") }
      : {
          id: "ndaWritten",
          ok: false,
          label: t("L’entente de confidentialité est encore le texte d’exemple", "The confidentiality agreement is still the sample text"),
          hint: t("Remplacez-le par votre entente avant d’inviter qui que ce soit.", "Replace it with your own agreement before inviting anyone."),
          action: toSettings,
        },
    r.licenseTypes > 0
      ? {
          id: "licenseTypes",
          ok: true,
          label: t(count(r.licenseTypes, "type de licence prêt", "types de licence prêts"), `${count(r.licenseTypes, "license type")} ready`),
          hint: t("Approuver une demande, c’est émettre une licence de l’un de ces types.", "Approving a request issues a license of one of these types."),
        }
      : {
          id: "licenseTypes",
          ok: false,
          label: t("Aucun type de licence", "No license type"),
          hint: t("Créez-en un : sans type, aucune demande ne peut être approuvée.", "Create one: without a type, no request can be approved."),
          action: [TAB_LABEL.licenses, () => go("licenses")],
        },
    r.documents > 0
      ? {
          id: "documents",
          ok: true,
          label: t(`${count(r.documents, "document publié", "documents publiés")} dans la salle`, `${count(r.documents, "document")} published to the room`),
          hint: t("C’est ce que vos invités trouvent en entrant, dans la limite de leur licence.", "This is what your guests find when they come in, as far as their license goes."),
        }
      : {
          id: "documents",
          ok: false,
          label: t("Aucun document n’est publié", "No document is published"),
          hint: t("La salle est vide : un invité qui entre n’y trouverait rien. Publiez depuis votre Coffre ce que vous voulez montrer.", "The room is empty: a guest coming in would find nothing. Publish from your Vault what you want to show."),
          action: [TAB_LABEL.documents, () => go("documents")],
        },
    // Only a real server has a schedule to keep; a demonstration tidies up when the owner looks.
    ...(r.server
      ? [
          r.schedule
            ? { id: "schedule", ok: true, label: t("Le ménage périodique passe", "The scheduled run is coming by"), hint: t("Il consigne la fin des licences, envoie les rappels et oublie ce qui est trop vieux.", "It records the end of licenses, sends reminders and forgets what is too old.") }
            : {
                id: "schedule",
                ok: false,
                label: t("Le ménage périodique ne passe pas", "The scheduled run is not coming by"),
                hint: t(
                  "Depuis plus d’une heure, rien n’a consigné la fin des licences ni envoyé de rappel. Une licence échue n’ouvre rien pour autant. À vérifier chez l’hébergeur : le déclencheur planifié du serveur.",
                  "For more than an hour, nothing has recorded the end of licenses or sent a reminder. An expired license still opens nothing. To check with the host: the server’s scheduled trigger.",
                ),
              },
        ]
      : []),
    r.ai
      ? { id: "ai", ok: true, optional: true, label: t(`Une IA lit les demandes : ${r.ai}`, `An AI reads the requests: ${r.ai}`), hint: t("Elle conseille, et ne décide jamais.", "It advises, and never decides.") }
      : {
          id: "ai",
          ok: false,
          optional: true,
          label: t("Aucune IA n’est connectée", "No AI is connected"),
          hint: t("Facultatif. Sans elle, l’importance des demandes suit vos règles seules.", "Optional. Without one, the importance of requests follows your rules alone."),
        },
  ];
}

export function Readiness({ readiness, go }: { readiness: ReadinessFacts; go: TabProps["go"] }) {
  const all = checks(readiness, go);
  const needed = all.filter((c) => !c.optional);
  const passed = needed.filter((c) => c.ok).length;
  const ready = passed === needed.length;
  return (
    <Card title={t("Avant la mise en ligne", "Before going live")}>
      <div data-readiness={ready ? "ready" : "todo"} className="-my-1.5">
        <div className="flex items-center gap-4 py-2.5">
          <p className="shrink-0 text-[13px] font-medium text-ink">
            <span data-readiness-passed className="text-[20px] font-semibold tabular-nums tracking-[-0.02em]">
              {passed}
            </span>{" "}
            {t("sur", "of")} {needed.length}
          </p>
          <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-neutral-200">
            <div className={`h-full rounded-full transition-[width] duration-300 ${ready ? "bg-emerald-600" : "bg-ink"}`} style={{ width: `${(passed / needed.length) * 100}%` }} />
          </div>
        </div>
        <ul aria-label={t("Ce qui doit être en place avant d’inviter qui que ce soit", "What has to be in place before anyone is invited")}>
          {all.map((c) => (
            <li key={c.id} data-check={c.id} data-ok={c.ok} className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-hair py-2.5">
              {c.ok ? (
                <CircleCheck aria-label={t("En place", "In place")} className="size-[18px] shrink-0 self-start text-emerald-600" strokeWidth={1.75} />
              ) : c.optional ? (
                <CircleDashed aria-label={t("Facultatif", "Optional")} className="size-[18px] shrink-0 self-start text-neutral-400" strokeWidth={1.75} />
              ) : (
                <CircleAlert aria-label={t("À faire", "To do")} className="size-[18px] shrink-0 self-start text-amber-500" strokeWidth={1.75} />
              )}
              <div className="min-w-0 flex-1 basis-[200px]">
                <p className="text-[13px] font-medium leading-[18px] text-ink">{c.label}</p>
                <p className="mt-0.5 text-[12px] leading-[17px] text-neutral-500">{c.hint}</p>
              </div>
              {c.action && (
                <Button size="sm" onClick={c.action[1]}>
                  {c.action[0]}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}
