"use client";

/**
 * The entrance: the room's name, what it is in the owner's words, and the
 * ways in. Each way in is one large choice that says who it is for.
 */
import { ChevronRight, ClipboardList, FilePen, KeyRound, LogIn } from "lucide-react";
import type { ComponentType } from "react";
import type { PublicInfo } from "@/access/contract";
import { Banner } from "@/components/access/kit";
import { say } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import { statusToken, VisitorPage, type VisitorRoute } from "./frame";

type IconType = ComponentType<{ className?: string; strokeWidth?: number }>;

function Way({ id, icon: Icon, title, hint, onClick }: { id: string; icon: IconType; title: string; hint: string; onClick: () => void }) {
  return (
    <li>
      <button
        type="button"
        id={id}
        data-way={id.replace("enter-", "")}
        onClick={onClick}
        className="group flex w-full items-center gap-3.5 rounded-xl border border-line bg-white px-3.5 py-3 text-left shadow-xs transition-colors duration-150 hover:border-neutral-300 hover:bg-subtle active:bg-fill"
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-fill text-ink">
          <Icon className="size-[18px]" strokeWidth={1.75} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold text-ink">{title}</span>
          <span className="mt-0.5 block text-[12.5px] leading-[18px] text-neutral-500">{hint}</span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-neutral-400 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-ink" strokeWidth={1.75} />
      </button>
    </li>
  );
}

export function Entrance({ info, go }: { info: PublicInfo; go: (route: VisitorRoute) => void }) {
  // A request sent from this device can be followed from here, without the link in the email.
  const following = statusToken.read() !== "";
  const closedNote = say(info.closedNote);
  return (
    <VisitorPage title={say(info.title)} lead={say(info.intro) || undefined}>
      <ul data-ways className="space-y-2.5" aria-label={t("Façons d’entrer", "Ways in")}>
        <Way id="enter-signin" icon={LogIn} title={t("Se connecter", "Sign in")} hint={t("J’ai déjà un accès. Sans mot de passe : un code à usage unique confirme mon adresse courriel.", "I already have access. No password: a one-time code confirms my email address.")} onClick={() => go({ view: "signin" })} />
        {info.applyOpen && !info.locked && (
          <Way id="enter-apply" icon={FilePen} title={t("Demander un accès", "Request access")} hint={t("Je me présente et je dis ce que j’aimerais consulter. Le propriétaire de l’espace décide.", "I say who I am and what I would like to see. The owner of the room decides.")} onClick={() => go({ view: "apply" })} />
        )}
        {info.keysEnabled && !info.locked && (
          <Way id="enter-key" icon={KeyRound} title={t("Utiliser une clé de licence", "Use a license key")} hint={t("On m’a remis une clé qui commence par NDF5.", "I was given a key that starts with NDF5.")} onClick={() => go({ view: "key" })} />
        )}
        {following && (
          <Way id="enter-status" icon={ClipboardList} title={t("Suivre ma demande", "Follow my request")} hint={t("Voir où en est la demande envoyée depuis cet appareil.", "See where the request sent from this device stands.")} onClick={() => go({ view: "status", token: "" })} />
        )}
      </ul>
      {info.locked && (
        <div className="mt-4" data-room-locked>
          <Banner tone="warn" title={t("L’espace est fermé pour le moment", "The room is closed for the moment")}>
            {t("Son propriétaire l’a fermé temporairement. Les accès n’ont pas été retirés : ils fonctionneront de nouveau à la réouverture.", "Its owner has closed it for now. Access has not been taken away: it will work again when the room reopens.")}
          </Banner>
        </div>
      )}
      {!info.applyOpen && !info.locked && (
        <div className="mt-4" data-apply-closed>
          <Banner>{closedNote || t("Les demandes d’accès sont fermées pour le moment.", "Requests for access are closed for the moment.")}</Banner>
        </div>
      )}
    </VisitorPage>
  );
}
