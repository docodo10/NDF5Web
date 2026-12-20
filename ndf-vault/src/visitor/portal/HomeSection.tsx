"use client";

/**
 * Where a guest arrives: who they are signed in as, how long their license
 * runs, what is new, and the folders it opens. In that order on a phone,
 * because that is the order of the questions: am I in, until when, what can
 * I read.
 */
import { Inbox, MessageCircleQuestionMark, SearchX } from "lucide-react";
import { useMemo, useState } from "react";
import type { RoomDocument } from "@/access/contract";
import { Button, EmptyState } from "@/components/ui";
import { count } from "@/lib/format";
import { t } from "@/lib/i18n";
import { usePortal } from "./context";
import { LicenseCard } from "./LicenseCard";
import { DocumentList, FolderList, PageTitle, SearchBox, Section } from "./parts";
import { searchDocuments } from "./room";

/** How many new documents the home page lists before offering the rest. */
const FRESH_SHOWN = 5;

/** What a search found, across the whole room, wherever the search was typed. */
export function SearchResults({ query, onClear }: { query: string; onClear: () => void }) {
  const { room } = usePortal();
  const found = useMemo(() => searchDocuments(room.documents, query), [room.documents, query]);
  if (found.length === 0) {
    return (
      <div data-search-results="0" className="rounded-xl border border-line bg-white shadow-xs">
        <EmptyState
          icon={SearchX}
          title={t("Aucun document ne porte ce nom", "No document has that name")}
          hint={t("Vérifiez l’orthographe, ou effacez la recherche pour revoir tout ce que votre licence ouvre.", "Check the spelling, or clear the search to see everything your license opens.")}
        />
        <div className="-mt-8 flex justify-center pb-12">
          <Button onClick={onClear}>{t("Effacer la recherche", "Clear the search")}</Button>
        </div>
      </div>
    );
  }
  return (
    <Section data-search-results={String(found.length)} title={t("Résultats", "Results")} aside={count(found.length, "document")}>
      <DocumentList documents={found} label={t("Résultats de la recherche", "Search results")} showFolder />
    </Section>
  );
}

/** The way to the questions, from the page everyone sees. */
function QuestionsTeaser() {
  const { room, go } = usePortal();
  const waiting = room.questions.filter((q) => q.status === "open").length;
  const answered = room.questions.filter((q) => q.status === "answered").length;
  const state = [
    answered > 0 && t(`${answered} ${answered > 1 ? "réponses reçues" : "réponse reçue"}`, `${answered} answered`),
    waiting > 0 && t(`${waiting} en attente de réponse`, `${waiting} waiting for an answer`),
  ].filter(Boolean);
  return (
    <section data-questions-teaser aria-labelledby="questions-teaser-title" className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-line bg-white p-4 shadow-xs sm:px-5">
      <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-fill text-neutral-700">
        <MessageCircleQuestionMark className="size-[18px]" strokeWidth={1.75} />
      </span>
      <div className="min-w-0 flex-1 basis-[220px]">
        <h2 id="questions-teaser-title" className="text-[14px] font-medium text-ink">
          {t("Une question sur un document ?", "A question about a document?")}
        </h2>
        <p className="text-[12.5px] leading-[18px] text-neutral-500">
          {state.length > 0 ? state.join(" · ") : t("Écrivez à la personne qui gère cette salle ; sa réponse apparaîtra ici.", "Write to the person who manages this room; their answer will appear here.")}
        </p>
      </div>
      <Button data-go-questions onClick={() => go({ view: "portal", section: "questions" })}>
        {room.questions.length > 0 ? t("Voir mes questions", "See my questions") : t("Poser une question", "Ask a question")}
      </Button>
    </section>
  );
}

export function HomeSection() {
  const { me, room, tree } = usePortal();
  const [query, setQuery] = useState("");
  const [allFresh, setAllFresh] = useState(false);
  const name = me.person.name.trim();
  const empty = room.documents.length === 0;

  // The newest first: what changed last is what the visit is most likely for.
  const fresh = useMemo<RoomDocument[]>(() => {
    const ids = new Set(room.fresh);
    return room.documents.filter((d) => ids.has(d.id)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [room.documents, room.fresh]);
  const freshShown = allFresh ? fresh : fresh.slice(0, FRESH_SHOWN);
  const searching = query.trim() !== "";

  return (
    <div className="space-y-6 sm:space-y-8">
      <PageTitle
        title={name ? t(`Bienvenue, ${name}`, `Welcome, ${name}`) : t("Bienvenue", "Welcome")}
        lead={
          empty
            ? t("Votre accès est en place.", "Your access is in place.")
            : t("Voici ce que votre licence ouvre. Chaque document se lit sur cette page, marqué à votre nom.", "Here is what your license opens. Each document is read on this page, marked with your name.")
        }
      />

      <LicenseCard />

      {empty ? (
        // Nothing is drawn of a room with nothing in it: no folders, no search, nothing that would look like something is missing.
        <div data-room-empty className="rounded-xl border border-line bg-white shadow-xs">
          <EmptyState
            icon={Inbox}
            title={t("Rien n’a encore été partagé avec vous", "Nothing has been shared with you yet")}
            hint={t("Les documents apparaîtront ici dès qu’ils seront publiés pour votre licence. Vous n’avez rien à faire d’ici là.", "Documents will appear here as soon as they are published for your license. There is nothing you need to do until then.")}
          />
        </div>
      ) : (
        <>
          <SearchBox value={query} onChange={setQuery} />
          {searching ? (
            <SearchResults query={query} onClear={() => setQuery("")} />
          ) : (
            <>
              {fresh.length > 0 && (
                <Section data-fresh={String(fresh.length)} title={t("Nouveautés depuis votre dernière visite", "New since your last visit")} aside={count(fresh.length, "document")}>
                  <DocumentList documents={freshShown} label={t("Nouveautés depuis votre dernière visite", "New since your last visit")} showFolder />
                  {fresh.length > freshShown.length && (
                    <Button data-fresh-more onClick={() => setAllFresh(true)}>
                      {t(`Afficher ${fresh.length - freshShown.length} de plus`, `Show ${fresh.length - freshShown.length} more`)}
                    </Button>
                  )}
                </Section>
              )}
              {tree.top.length > 0 && (
                <Section data-index title={t("Dossiers", "Folders")}>
                  <FolderList folders={tree.top} label={t("Dossiers", "Folders")} />
                </Section>
              )}
              {tree.loose.length > 0 && (
                <Section data-loose title={t("Documents", "Documents")} aside={count(tree.loose.length, "document")}>
                  <DocumentList documents={tree.loose} label={t("Documents", "Documents")} />
                </Section>
              )}
            </>
          )}
        </>
      )}

      <QuestionsTeaser />
    </div>
  );
}
