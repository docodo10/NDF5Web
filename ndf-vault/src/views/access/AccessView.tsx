"use client";

/**
 * The access console: who is asking to come in, who may, what they opened,
 * and how all of that is set up. One page, one tab per subject.
 */
import { Eye } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { AccessTab } from "@/access/contract";
import { Banner } from "@/components/access/kit";
import { Button, PageHeader, SegmentedTabs, type TabItem } from "@/components/ui";
import { useAccess } from "@/lib/access/provider";
import { t } from "@/lib/i18n";
import { useVault } from "@/lib/store";
import { DocumentsTab } from "./DocumentsTab";
import { LicensesTab } from "./LicensesTab";
import { LogTab } from "./LogTab";
import { MailTab } from "./MailTab";
import { OverviewTab } from "./OverviewTab";
import { PeopleTab } from "./PeopleTab";
import { QuestionsTab } from "./QuestionsTab";
import { RequestsTab } from "./RequestsTab";
import { SettingsTab } from "./SettingsTab";

/** What every tab is given. */
export interface TabProps {
  /** Goes to another tab, optionally opening one thing there: a request, a license, a person. */
  go: (tab: AccessTab, focusId?: string) => void;
  /** The thing to open on arrival, when another tab sent the owner here for it. Read once. */
  focusId: string;
}

function tabs(waiting: number): TabItem<AccessTab>[] {
  return [
    { id: "overview", label: t("Vue d’ensemble", "Overview") },
    { id: "requests", label: waiting ? t(`Demandes (${waiting})`, `Requests (${waiting})`) : t("Demandes", "Requests") },
    { id: "licenses", label: t("Licences", "Licenses") },
    { id: "people", label: t("Personnes", "People") },
    { id: "documents", label: t("Documents", "Documents") },
    { id: "questions", label: t("Questions", "Questions") },
    { id: "log", label: t("Journal", "Log") },
    { id: "mail", label: t("Courriels", "Mail") },
    { id: "settings", label: t("Réglages", "Settings") },
  ];
}

export function AccessView({ tab }: { tab: AccessTab }) {
  const { navigate } = useVault();
  const { mode, waiting, recount } = useAccess();
  // Opening the console, or moving within it, is when the count of waiting requests should be right.
  useEffect(() => recount(), [recount, tab]);
  const [focusId, setFocusId] = useState("");
  const go = useCallback(
    (next: AccessTab, id = "") => {
      setFocusId(id);
      navigate({ view: "access", tab: next });
    },
    [navigate],
  );
  const props: TabProps = { go, focusId };

  return (
    <div data-access-console>
      <PageHeader
        title={t("Accès", "Access")}
        description={t("Qui demande à entrer, qui le peut, et ce qui a été consulté.", "Who is asking to come in, who may, and what was opened.")}
        actions={
          mode === "demo" ? (
            <Button icon={Eye} onClick={() => void (window.location.hash = "#enter")}>
              {t("Voir l’entrée des visiteurs", "See the visitors’ entrance")}
            </Button>
          ) : undefined
        }
      />
      {mode === "demo" && (
        <div className="mt-5" data-demo-notice>
          <Banner tone="warn" title={t("Démonstration : aucun serveur n’est connecté", "Demonstration: no server is connected")}>
            {t(
              "Tout fonctionne comme sur le vrai serveur, mais dans ce navigateur seulement : personne d’autre ne peut faire de demande, et les courriels s’affichent sous « Courriels » au lieu d’être envoyés.",
              "Everything works as on the real server, but in this browser only: nobody else can send a request, and emails are shown under “Mail” instead of being sent.",
            )}
          </Banner>
        </div>
      )}
      <div className="mt-6">
        <SegmentedTabs items={tabs(waiting)} value={tab} onChange={(next) => go(next)} label={t("Sections de la console d’accès", "Sections of the access console")} />
      </div>
      <div className="mt-6" data-access-tab={tab}>
        {tab === "overview" && <OverviewTab {...props} />}
        {tab === "requests" && <RequestsTab {...props} />}
        {tab === "licenses" && <LicensesTab {...props} />}
        {tab === "people" && <PeopleTab {...props} />}
        {tab === "documents" && <DocumentsTab {...props} />}
        {tab === "questions" && <QuestionsTab {...props} />}
        {tab === "log" && <LogTab {...props} />}
        {tab === "mail" && <MailTab {...props} />}
        {tab === "settings" && <SettingsTab {...props} />}
      </div>
    </div>
  );
}
