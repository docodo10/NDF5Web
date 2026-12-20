"use client";

import { memo } from "react";
import type { AccessSettings } from "@/access/contract";
import { Badge } from "@/components/access/kit";
import { Button } from "@/components/ui";
import { t } from "@/lib/i18n";
import { blend } from "@/server/priority";
import { Aside, Box, fieldId, Group, Line, NumberField, Panel, Switch } from "./parts";

type Ai = AccessSettings["ai"];

/** Which AI the server says is connected: its name, "" for none, null while that is not known. */
export interface Connected {
  name: string | null;
  /** The question could not be answered; `retry` asks again. */
  failed: boolean;
  retry: () => void;
}

// The figures of the worked example: a request the rules place in the middle, which the AI reads as important.
const RULES_SAY = 40;
const AI_READS = 90;

/** The AI that reads requests: whether it does so on its own, and how far its reading counts. */
export const AiSection = memo(function AiSection({ value, onChange, connected, demo }: { value: Ai; onChange: (next: Ai) => void; connected: Connected; demo: boolean }) {
  const assess = t("Lire chaque nouvelle demande", "Read each new request");
  const weight = t("Poids de sa lecture", "Weight of its reading");
  const none = connected.name === "";
  return (
    <Group
      id="ai"
      title={t("IA", "AI")}
      lead={t(
        "Une IA peut lire les demandes et vous dire ce qu’elle en pense. Elle conseille ; elle ne décide jamais : elle ne peut ni approuver une demande, ni émettre une licence, ni changer un réglage.",
        "An AI can read requests and tell you what it makes of them. It advises; it never decides: it cannot approve a request, issue a license or change a setting.",
      )}
    >
      <Panel title={t("La lecture des demandes", "Reading requests")} description={t("Son avis s’affiche avec la demande, présenté comme un conseil : un résumé, ce qu’il vaut la peine de vérifier, et sa propre idée de l’importance.", "Its opinion is shown with the request, as advice: a summary, what is worth checking, and its own idea of the importance.")}>
        <Box>
          <Line
            label={t("IA connectée", "AI connected")}
            hint={
              connected.failed
                ? t("Impossible de savoir pour le moment si une IA est connectée.", "It could not be found out just now whether an AI is connected.")
                : connected.name === null
                  ? t("Vérification en cours…", "Checking…")
                  : none
                    ? demo
                      ? t("Aucune IA n’est disponible là où cette page est affichée : l’importance suit vos règles seules.", "No AI is available where this page is shown: importance follows your rules alone.")
                      : t("Aucune IA n’est connectée au serveur : l’importance suit vos règles seules.", "No AI is connected to the server: importance follows your rules alone.")
                    : demo
                      ? t("Dans la démonstration, c’est votre propre assistant : il ne lit une demande que lorsque vous le lui demandez, et la première fois il vous demande la permission.", "In the demonstration it is your own assistant: it reads a request only when you ask it to, and the first time it asks your permission.")
                      : t("C’est elle qui lit les demandes et qui écrit le résumé de la vue d’ensemble.", "It is the one that reads requests and writes the summary on the overview.")
            }
          >
            <span data-ai-connected={connected.name ?? ""}>
              {connected.failed ? (
                <Button size="sm" onClick={connected.retry}>
                  {t("Réessayer", "Try again")}
                </Button>
              ) : connected.name === null ? null : none ? (
                <Badge>{t("Aucune", "None")}</Badge>
              ) : (
                <Badge tone="green">{connected.name}</Badge>
              )}
            </span>
          </Line>
          <Line
            path="ai.assess"
            htmlFor={fieldId("ai.assess")}
            label={assess}
            hint={
              demo
                ? t("Sur un serveur, l’IA lit chaque demande dès son arrivée dans la file. Dans la démonstration, elle attend toujours que vous le lui demandiez, depuis la demande elle-même.", "On a server, the AI reads each request as soon as it enters the queue. In the demonstration it always waits to be asked, from the request itself.")
                : t("Activé : l’IA lit chaque demande dès son arrivée dans la file. Désactivé : elle ne lit que les demandes pour lesquelles vous le lui demandez.", "On: the AI reads each request as soon as it enters the queue. Off: it reads only the requests you ask it to.")
            }
          >
            <Switch id={fieldId("ai.assess")} on={value.assess} onChange={(on) => onChange({ ...value, assess: on })} label={assess} />
          </Line>
          <Line
            path="ai.weight"
            range={[0, 50]}
            htmlFor={fieldId("ai.weight")}
            label={weight}
            hint={
              <>
                {t("Jusqu’où sa lecture déplace l’importance d’une demande. À 0, elle ne change rien ; à 50, elle compte autant que vos règles. Une lecture dont elle est peu sûre compte pour moitié. ", "How far its reading moves a request’s importance. At 0 it changes nothing; at 50 it counts as much as your rules. A reading it is unsure of counts for half. ")}
                <span data-ai-example>
                  {t(
                    `Par exemple : une demande que vos règles placent à ${RULES_SAY} et que l’IA lit à ${AI_READS} passe à ${blend(RULES_SAY, AI_READS, value.weight, [])}.`,
                    `For example: a request your rules put at ${RULES_SAY}, which the AI reads as ${AI_READS}, moves to ${blend(RULES_SAY, AI_READS, value.weight, [])}.`,
                  )}
                </span>
              </>
            }
          >
            <NumberField id={fieldId("ai.weight")} label={weight} value={value.weight} onChange={(n) => onChange({ ...value, weight: n })} min={0} max={50} step={5} />
          </Line>
          <Aside>
            {t(
              "Quand elle lit une demande, ce que le demandeur a écrit lui est envoyé : son nom, son adresse, sa société, son titre, sa catégorie, son message, sa recommandation et ses réponses à vos questions, avec le pays d’où vient la demande et les noms de vos catégories et de vos types de licence.",
              "When it reads a request, what the applicant wrote is sent to it: their name, address, company, title, category, message, referral and answers to your questions, along with the country the request came from and the names of your categories and license types.",
            )}
          </Aside>
          <Aside>{t("Une importance que vous avez réglée à la main sur une demande n’est jamais modifiée par l’IA.", "An importance you set by hand on a request is never changed by the AI.")}</Aside>
        </Box>
      </Panel>
    </Group>
  );
});
