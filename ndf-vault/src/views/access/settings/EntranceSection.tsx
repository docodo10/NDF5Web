"use client";

import { memo } from "react";
import type { AccessSettings } from "@/access/contract";
import { BiField } from "@/components/access/kit";
import { t } from "@/lib/i18n";
import { MAX } from "./model";
import { Box, fieldId, Group, Line, Panel, Stack, Switch } from "./parts";

type Entrance = AccessSettings["entrance"];

/** The page everyone arrives at: what it says, and which ways in it offers. */
export const EntranceSection = memo(function EntranceSection({ value, onChange }: { value: Entrance; onChange: (next: Entrance) => void }) {
  const set = <K extends keyof Entrance>(key: K, next: Entrance[K]) => onChange({ ...value, [key]: next });
  const applyOpen = t("Demandes d’accès", "Requests for access");
  const keys = t("Clés de licence", "License keys");
  const position = t("Rang dans la file d’attente", "Place in the queue");
  return (
    <Group id="entrance" title={t("Entrée", "Entrance")} lead={t("La page par laquelle tout le monde arrive : ce qu’elle dit, et les façons d’entrer qu’elle propose.", "The page everyone arrives at: what it says, and which ways in it offers.")}>
      <Panel title={t("Ce que lisent les visiteurs", "What visitors read")} description={t("Affiché en haut de l’entrée, avant tout choix.", "Shown at the top of the entrance, before any choice.")}>
        <Box>
          <Stack path="entrance.title">
            <BiField id={fieldId("entrance.title")} label={t("Titre", "Title")} hint={t("Le nom de cet espace, tel que les visiteurs le voient.", "The name of this room, as visitors see it.")} value={value.title} onChange={(next) => set("title", next)} maxLength={MAX.title} />
          </Stack>
          <Stack path="entrance.intro">
            <BiField
              id={fieldId("entrance.intro")}
              label={t("Introduction", "Introduction")}
              hint={t("Quelques lignes sur ce qu’est cet espace et à qui il s’adresse.", "A few lines on what this room is and who it is for.")}
              value={value.intro}
              onChange={(next) => set("intro", next)}
              rows={3}
              maxLength={MAX.intro}
            />
          </Stack>
        </Box>
      </Panel>

      <Panel
        title={t("Façons d’entrer", "Ways in")}
        description={t("La connexion par un code envoyé par courriel est toujours offerte à qui a déjà un accès. Le reste se règle ici.", "Signing in with a code sent by email is always offered to whoever already has access. The rest is set here.")}
      >
        <Box>
          <Line
            path="entrance.applyOpen"
            htmlFor={fieldId("entrance.applyOpen")}
            label={applyOpen}
            hint={t("Activé : les visiteurs peuvent demander un accès au moyen du formulaire. Désactivé : ils lisent votre note à la place.", "On: visitors can ask for access with the form. Off: they read your note instead.")}
          >
            <Switch id={fieldId("entrance.applyOpen")} on={value.applyOpen} onChange={(on) => set("applyOpen", on)} label={applyOpen} />
          </Line>
          <Stack path="entrance.closedNote">
            <BiField
              id={fieldId("entrance.closedNote")}
              label={t("Note affichée quand les demandes sont fermées", "Note shown while requests are closed")}
              hint={value.applyOpen ? t("Les demandes sont ouvertes : cette note n’est pas affichée pour le moment.", "Requests are open: this note is not shown at the moment.") : t("C’est ce que les visiteurs lisent en ce moment à la place du formulaire.", "This is what visitors read right now in place of the form.")}
              value={value.closedNote}
              onChange={(next) => set("closedNote", next)}
              rows={2}
              maxLength={MAX.closedNote}
            />
          </Stack>
          <Line
            path="entrance.keysEnabled"
            htmlFor={fieldId("entrance.keysEnabled")}
            label={keys}
            hint={t(
              "Activé : une personne qui détient une clé émise par vous peut s’en servir à l’entrée. Désactivé : aucune clé n’est acceptée, même celles déjà remises.",
              "On: someone holding a key you issued can use it at the entrance. Off: no key is accepted, not even the ones already handed out.",
            )}
          >
            <Switch id={fieldId("entrance.keysEnabled")} on={value.keysEnabled} onChange={(on) => set("keysEnabled", on)} label={keys} />
          </Line>
          <Line
            path="entrance.showPosition"
            htmlFor={fieldId("entrance.showPosition")}
            label={position}
            hint={t(
              "Activé : les demandeurs voient leur rang dans la file, sur la page où ils suivent leur demande. Ce rang suit l’importance de chaque demande : il peut monter comme descendre.",
              "On: applicants see their place in the queue on the page where they follow their request. It follows the importance of each request, so it can move both ways.",
            )}
          >
            <Switch id={fieldId("entrance.showPosition")} on={value.showPosition} onChange={(on) => set("showPosition", on)} label={position} />
          </Line>
        </Box>
      </Panel>
    </Group>
  );
});
