"use client";

/**
 * The AI's reading of the whole room: where things stand, and what it would
 * deal with first. Advice, written when the owner asks for it, kept until
 * the next one, and shown with the model that wrote it and when.
 */
import { Sparkles } from "lucide-react";
import type { Digest } from "@/access/contract";
import { Card, When } from "@/components/access/kit";
import { Button } from "@/components/ui";
import { useAct, useOwnerApi } from "@/lib/access/provider";
import { t } from "@/lib/i18n";
import { AdviceBadge, AiRefusal, DemoAiNote, Spinner, useConnectedAi } from "../requests/parts";

export function RoomDigest({ digest, onChanged }: { digest: Digest | null; onChanged: () => Promise<void> }) {
  const api = useOwnerApi();
  const act = useAct();
  const connected = useConnectedAi(act.error);

  const ask = async () => {
    const written = await act.run(() => api.admin.digest());
    // The server keeps the reading: what is on screen is read again from it, with everything else it knows now.
    if (written) await onChanged();
  };

  const button = (
    <Button icon={act.busy ? Spinner : Sparkles} disabled={act.busy} onClick={() => void ask()} data-digest-ask>
      {act.busy ? t("Lecture en cours…", "Reading the room…") : digest ? t("Demander une nouvelle lecture", "Ask for a new reading") : t("Demander à l’IA de lire la salle", "Ask the AI to read the room")}
    </Button>
  );

  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <span className="truncate">{t("La salle, lue par l’IA", "The AI’s reading of the room")}</span>
          <AdviceBadge />
        </span>
      }
    >
      <div data-digest={act.busy ? "reading" : digest ? "written" : "none"}>
        {digest ? (
          <>
            <p data-digest-text className="whitespace-pre-wrap break-words border-l-2 border-neutral-300 pl-3 text-[13.5px] leading-[21px] text-ink">
              {digest.text}
            </p>
            {digest.actions.length > 0 && (
              <>
                <h3 className="mt-4 text-[12px] font-medium text-neutral-500">{t("Ce qu’elle ferait d’abord", "What it would do first")}</h3>
                <ol data-digest-actions className="mt-1.5 list-decimal space-y-1 pl-5 text-[13px] leading-[19px] text-neutral-800 marker:text-neutral-400">
                  {digest.actions.map((action, i) => (
                    <li key={i}>{action}</li>
                  ))}
                </ol>
              </>
            )}
            <p data-digest-model className="mt-4 border-t border-hair pt-3 text-[12px] leading-[17px] text-neutral-500">
              {t("Écrit par", "Written by")} <span className="font-medium text-neutral-700">{digest.model}</span> · <When iso={digest.at} />. {t("L’IA conseille ; vous décidez.", "The AI advises; you decide.")}
            </p>
          </>
        ) : (
          <p className="text-[13px] leading-[19px] text-neutral-600">
            {t(
              "Aucune lecture pour l’instant. Sur demande, l’IA résume où en sont les choses et dit ce dont elle s’occuperait d’abord. Elle conseille ; vous décidez.",
              "No reading so far. When asked, the AI sums up where things stand and says what it would deal with first. It advises; you decide.",
            )}
          </p>
        )}

        <div className="mt-3.5">{button}</div>
        {act.error && (
          <div className="mt-3">
            <AiRefusal error={act.error} connected={connected} none={t("Rien n’a été envoyé, et il n’y a pas de lecture à demander. Tout le reste fonctionne sans IA.", "Nothing was sent, and there is no reading to ask for. Everything else works without an AI.")} />
          </div>
        )}
        <p className="mt-2.5 text-[12px] leading-[17px] text-neutral-500">
          {t(
            "Lui sont alors envoyés : la liste « À voir », ce qui attend dans la file, les licences qui se terminent et les alertes récentes, noms compris.",
            "It is then sent the “Needs your attention” list, what is waiting in the queue, the licenses about to end and the recent alerts, names included.",
          )}
          <DemoAiNote />
        </p>
      </div>
    </Card>
  );
}
