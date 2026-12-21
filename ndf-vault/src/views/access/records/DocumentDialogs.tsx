"use client";

/**
 * The dialogs of the documents tab: who can open a published document and
 * how it is protected in the room, and the list of what the vault holds
 * that is not in the room yet.
 */
import { FileUp } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import type { AdminDocument, DownloadedCopy, Level, Protection } from "@/access/contract";
import { Banner, ErrorNote, SELECT } from "@/components/access/kit";
import { Field, ModalShell, Note } from "@/components/dialog-kit";
import { SearchField } from "@/components/files/Explorer";
import { FileIcon } from "@/components/files/FileTable";
import { Button } from "@/components/ui";
import { useAct, useOwnerApi } from "@/lib/access/provider";
import { formatInstant, levelHint, levelLabel, ROOM_PROTECTION } from "@/lib/access/texts";
import { sha256Hex } from "@/lib/crypto";
import { bestMatch, type PageReading } from "@/lib/trace-mark";
import { readFoundCopy } from "@/lib/trace-read";
import { count, formatSize, fullName } from "@/lib/format";
import { localized, t } from "@/lib/i18n";
import { fold } from "@/lib/search";
import { useVault } from "@/lib/store";
import type { VaultFile } from "@/lib/types";
import { folderTrail } from "./vault-compare";

/** What each protection means for a guest, in one sentence. Nothing here says a document cannot be copied: a screen can always be photographed. */
export const PROTECTION_SAYS: Record<Protection, string> = localized({
  standard: ["Les invités le lisent à l’écran, et peuvent le télécharger quand leur licence permet les téléchargements.", "Guests read it on screen, and can download it when their license allows downloads."],
  view: ["Les invités le lisent à l’écran seulement : le téléchargement ne leur est pas offert.", "Guests read it on screen only: downloading is not offered to them."],
  high: ["Consultation seule, dans la lecture protégée, où une seule bande de la page est nette à la fois.", "View only, in the protected reading view, where only one band of the page is sharp at a time."],
});

/**
 * Changes who can open a published document and how it is protected, and
 * nothing else: the room keeps the content it has, whatever became of the
 * vault's copy since.
 */
export function LevelDialog({ doc, vaultFile, onClose, reload }: { doc: AdminDocument; vaultFile: VaultFile | null; onClose: () => void; reload: () => void }) {
  const api = useOwnerApi();
  const { readOriginal, notify } = useVault();
  const [level, setLevel] = useState<Level>(doc.level);
  const [protection, setProtection] = useState<Protection>(doc.protection);
  const act = useAct();
  const [waiting, setWaiting] = useState(false);
  const name = fullName(doc);
  const changed = level !== doc.level || protection !== doc.protection;

  const save = async () => {
    setWaiting(false);
    const outcome = await act.run(async () => {
      const result = await api.admin.documents.publish(doc.id, { folderId: doc.folderId, name: doc.name, ext: doc.ext, kind: doc.kind, mime: doc.mime, size: doc.size, sha256: doc.sha256, pages: doc.pages, level, protection });
      if (!result.needsContent) return "saved" as const;
      // The room turned out not to hold this content (an earlier publication was cut short). The vault can send it again only if it still has the very same bytes.
      if (!vaultFile || vaultFile.deleted || vaultFile.sha256 !== doc.sha256) return "waiting" as const;
      const original = await readOriginal(vaultFile);
      if (original.status !== "ok") return "waiting" as const;
      await api.admin.documents.store(doc.id, original.blob);
      return "saved" as const;
    });
    if (!outcome) return;
    reload();
    if (outcome === "waiting") return setWaiting(true);
    notify(t(`${name} : ${levelLabel(level)}, ${ROOM_PROTECTION[protection]}`, `${name}: ${levelLabel(level)}, ${ROOM_PROTECTION[protection]}`));
    onClose();
  };

  return (
    <ModalShell
      title={t("Niveau et protection", "Level and protection")}
      description={name}
      width={480}
      onClose={onClose}
      onSubmit={() => {
        if (changed && !act.busy) void save();
      }}
      footer={
        <>
          <Button onClick={onClose}>{t("Annuler", "Cancel")}</Button>
          <Button type="submit" variant="primary" disabled={!changed || act.busy}>
            {t("Enregistrer", "Save")}
          </Button>
        </>
      }
    >
      <div data-level-dialog={doc.id}>
        <Field label={t("Qui peut l’ouvrir", "Who can open it")} hint={levelHint(level)}>
          <select id="document-level" value={level} onChange={(e) => setLevel(Number(e.target.value) as Level)} className={SELECT}>
            {([1, 2, 3] as const).map((l) => (
              <option key={l} value={l}>
                {t(`${levelLabel(l)} et au-dessus`, `${levelLabel(l)} and above`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("Protection dans la salle", "Protection in the room")} hint={`${PROTECTION_SAYS[protection]} ${t("La licence de chaque invité peut l’alourdir, jamais l’alléger.", "Each guest’s license can make it stricter, never lighter.")}`}>
          <select id="document-protection" value={protection} onChange={(e) => setProtection(e.target.value as Protection)} className={SELECT}>
            {(["standard", "view", "high"] as const).map((p) => (
              <option key={p} value={p}>
                {ROOM_PROTECTION[p]}
              </option>
            ))}
          </select>
        </Field>
        <Note>{t("Le changement vaut dès l’enregistrement, pour tous les invités. Le contenu du document dans la salle ne change pas.", "The change applies as soon as it is saved, for every guest. The document’s content in the room does not change.")}</Note>
        {waiting && (
          <div className="mt-3">
            <Banner tone="warn">
              {t(
                "C’est enregistré, mais la salle n’a pas le contenu de ce document : les invités ne le voient pas. Publiez-le de nouveau à partir du Coffre.",
                "This is saved, but the room does not hold this document’s content: guests do not see it. Publish it again from the Vault.",
              )}
            </Banner>
          </div>
        )}
        {act.error && (
          <div className="mt-3">
            <ErrorNote error={act.error} />
          </div>
        )}
      </div>
    </ModalShell>
  );
}

/**
 * What a guest receives when they download a PDF or a Word document. Every
 * copy carries their name and its copy number on every page. By default it
 * stays a text PDF: sharp, light, quick to print. For a document that needs
 * more, the owner can have the pages burned into pictures, with nothing left
 * to select and delete, each carrying the copy's hidden mark. A Word document always
 * leaves as a PDF: the one the owner saved from Word when they give it here,
 * which keeps the pictures, headers and layout; otherwise one the Vault sets
 * from the text.
 */
export function CopiesDialog({ doc, onClose, reload }: { doc: AdminDocument; onClose: () => void; reload: () => void }) {
  const api = useOwnerApi();
  const { notify } = useVault();
  const act = useAct();
  const input = useRef<HTMLInputElement>(null);
  const [wrongType, setWrongType] = useState(false);
  const [burned, setBurned] = useState(doc.burnedCopies === true);
  const name = fullName(doc);
  const word = doc.kind === "docx";
  const version = doc.pdfVersion ?? null;

  const choose = async (next: boolean) => {
    if (next === burned || act.busy) return;
    const done = await act.run(() => api.admin.documents.setCopies(doc.id, next));
    if (!done) return;
    setBurned(done.burnedCopies);
    reload();
    notify(done.burnedCopies ? t(`${name} : copies gravées dans la page`, `${name}: copies burned into the page`) : t(`${name} : copies en texte`, `${name}: copies as text`));
  };

  const attach = async (file: File) => {
    setWrongType(false);
    const head = new TextDecoder().decode(await file.slice(0, 5).arrayBuffer());
    if (head !== "%PDF-") return setWrongType(true);
    const done = await act.run(async () => api.admin.documents.attachPdf(doc.id, file, await sha256Hex(file)));
    if (!done) return;
    reload();
    notify(t(`${name} : version PDF jointe`, `${name}: PDF version attached`));
    onClose();
  };

  const remove = async () => {
    const done = await act.run(() => api.admin.documents.removePdf(doc.id));
    if (!done) return;
    reload();
    notify(t(`${name} : version PDF retirée`, `${name}: PDF version removed`));
    onClose();
  };

  const option = (value: boolean, title: string, says: string) => (
    <label className={`flex cursor-pointer gap-3 rounded-[10px] border px-3.5 py-3 ${burned === value ? "border-ink" : "border-line hover:border-neutral-300"}`}>
      <input type="radio" name="copies" className="mt-0.5 accent-[#111]" checked={burned === value} disabled={act.busy} onChange={() => void choose(value)} data-copies={value ? "burned" : "text"} />
      <span>
        <span className="block text-[13.5px] font-medium text-ink">{title}</span>
        <span className="mt-0.5 block text-[12.5px] leading-relaxed text-neutral-500">{says}</span>
      </span>
    </label>
  );

  return (
    <ModalShell
      title={t("Copies des invités", "Guests’ copies")}
      description={name}
      width={520}
      onClose={onClose}
      footer={
        <>
          {word && version && (
            <Button data-pdf-remove disabled={act.busy} onClick={() => void remove()} className="mr-auto">
              {t("Retirer la version PDF", "Remove the PDF version")}
            </Button>
          )}
          <Button onClick={onClose}>{t("Fermer", "Close")}</Button>
          {word && (
            <Button variant="primary" icon={FileUp} data-pdf-choose disabled={act.busy} onClick={() => input.current?.click()}>
              {version ? t("Remplacer la version PDF…", "Replace the PDF version…") : t("Joindre la version PDF…", "Attach the PDF version…")}
            </Button>
          )}
        </>
      }
    >
      <div data-copies-dialog={doc.id} data-pdf-version={version ? "attached" : "none"} data-burned={burned ? "yes" : "no"}>
        <p className="text-[13.5px] leading-relaxed text-ink">
          {t(
            "Chaque copie qu’un invité télécharge porte son nom sur chaque page, avec le numéro de copie que garde le journal.",
            "Every copy a guest downloads carries their name on every page, with the copy number the log keeps.",
          )}
        </p>
        <div className="mt-3 space-y-2" role="radiogroup" aria-label={t("Comment le nom est posé", "How the name is put on")}>
          {option(
            false,
            t("PDF en texte (recommandé)", "Text PDF (recommended)"),
            t(
              "Net, léger, rapide à imprimer ; le texte se cherche et se copie. Le nom est posé par-dessus le texte : un éditeur de PDF comme Acrobat Pro peut l’effacer, et il n’y a pas de marque cachée.",
              "Sharp, small, quick to print; the text can be searched and copied. The name is laid over the text: a PDF editor such as Acrobat Pro can erase it, and there is no hidden mark.",
            ),
          )}
          {option(
            true,
            t("Gravé dans la page, avec marque cachée", "Burned into the page, with a hidden mark"),
            t(
              "Pour vos documents les plus sensibles. Chaque page devient une image : le nom en fait partie, rien ne se sélectionne ni ne s’efface, et une marque invisible propre à chaque copie permet de retrouver qui l’a téléchargée même si le nom est retouché. En échange, le texte ne se cherche plus, le fichier est bien plus lourd (environ 100 à 150 Ko par page, jusqu’à 20 Mo), il s’imprime plus lentement et un peu moins net.",
              "For your most sensitive documents. Each page becomes a picture: the name is part of it, nothing can be selected or erased, and an invisible mark unique to each copy tells who downloaded it even if the name is retouched. In exchange, the text can no longer be searched, the file is much larger (about 100 to 150 KB a page, up to 20 MB), and it prints more slowly and a little less sharp.",
            ),
          )}
        </div>
        {word && (
          <>
            <h3 className="mt-5 text-[13.5px] font-semibold text-ink">{t("Version PDF", "PDF version")}</h3>
            <p className="mt-1 text-[13px] leading-relaxed text-neutral-600">
              {t("Un document Word sort toujours en PDF : dans un PDF, le filigrane ne s’enlève pas comme dans Word.", "A Word document always leaves as a PDF: in a PDF, the watermark cannot be removed the way it can in Word.")}
            </p>
            <div className="mt-2 rounded-[10px] border border-line px-3.5 py-3 text-[13px]" data-pdf-state>
              {version ? (
                <>
                  <p className="font-medium text-ink">{t("Ils reçoivent votre version PDF", "They receive your PDF version")}</p>
                  <p className="mt-0.5 text-neutral-500">
                    {formatSize(version.size)} · {t(`jointe le ${formatInstant(version.at)}`, `attached ${formatInstant(version.at)}`)}
                  </p>
                </>
              ) : (
                <>
                  <p className="font-medium text-ink">{t("Ils reçoivent un PDF préparé par le Coffre", "They receive a PDF prepared by the Vault")}</p>
                  <p className="mt-0.5 text-neutral-500">
                    {t(
                      "Le texte, les titres, le gras, les listes et les tableaux y sont ; les images, les en-têtes, les pieds de page et la mise en page exacte de Word n’y sont pas.",
                      "It has the text, headings, bold, lists and tables; it does not have Word’s pictures, headers, footers or exact layout.",
                    )}
                  </p>
                </>
              )}
            </div>
            <Note>
              {t(
                "Pour que vos invités reçoivent le document tel que dans Word, enregistrez-le en PDF dans Word (Fichier, Enregistrer sous, PDF) et joignez ce PDF ici. Il est retiré tout seul quand vous publiez un nouveau contenu pour ce document.",
                "For guests to receive the document as it looks in Word, save it as a PDF in Word (File, Save As, PDF) and attach that PDF here. It is removed on its own when you publish new content for this document.",
              )}
            </Note>
            <input
              ref={input}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              data-pdf-input
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void attach(file);
              }}
            />
          </>
        )}
        {wrongType && (
          <div className="mt-3">
            <Banner tone="warn">{t("Ce fichier n’est pas un PDF. Choisissez le PDF enregistré depuis Word.", "This file is not a PDF. Choose the PDF saved from Word.")}</Banner>
          </div>
        )}
        {act.error && (
          <div className="mt-3">
            <ErrorNote error={act.error} />
          </div>
        )}
      </div>
    </ModalShell>
  );
}

type Traced = { state: "reading" } | { state: "unreadable" } | { state: "done"; found: DownloadedCopy | null; checked: number; pages: number; score: number };

/**
 * Finds whose copy a file found outside the room was. Its pages are compared,
 * in this browser, with the hidden mark of every copy guests downloaded.
 */
export function TraceDialog({ onClose }: { onClose: () => void }) {
  const api = useOwnerApi();
  const act = useAct();
  const input = useRef<HTMLInputElement>(null);
  const [traced, setTraced] = useState<Traced | null>(null);
  const [fileName, setFileName] = useState("");

  const trace = async (file: File) => {
    setFileName(file.name);
    setTraced({ state: "reading" });
    const list = await act.run(() => api.admin.documents.downloads());
    if (!list) return setTraced(null);
    let pages: PageReading[];
    try {
      pages = await readFoundCopy(file);
    } catch {
      return setTraced({ state: "unreadable" });
    }
    const byCode = new Map(list.downloads.map((d) => [d.code, d]));
    const { code, scores } = bestMatch(pages, [...byCode.keys()]);
    setTraced({ state: "done", found: code ? (byCode.get(code) ?? null) : null, checked: byCode.size, pages: pages.length, score: scores[0]?.score ?? 0 });
  };

  return (
    <ModalShell
      title={t("Retrouver une copie", "Trace a copy")}
      width={520}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t("Fermer", "Close")}</Button>
          <Button variant="primary" icon={FileUp} data-trace-choose disabled={traced?.state === "reading"} onClick={() => input.current?.click()}>
            {traced ? t("Choisir un autre fichier…", "Choose another file…") : t("Choisir le fichier…", "Choose the file…")}
          </Button>
        </>
      }
    >
      <div data-trace-dialog data-trace={traced?.state === "done" ? (traced.found ? "found" : "none") : (traced?.state ?? "idle")}>
        <p className="text-[13.5px] leading-relaxed text-ink">
          {t(
            "Un document trouvé hors de la salle : choisissez le fichier (PDF ou image). Ses pages sont comparées à la marque cachée de chaque copie téléchargée par vos invités, ici dans votre navigateur ; le fichier n’est envoyé nulle part.",
            "A document found outside the room: choose the file (PDF or picture). Its pages are compared with the hidden mark of every copy your guests downloaded, here in your browser; the file is not sent anywhere.",
          )}
        </p>
        <Note>
          {t(
            "Seules les copies gravées dans la page et les images portent une marque cachée. Fonctionne sur le fichier lui-même ou une page tirée de lui, même si le nom a été retouché ; ne reconnaît pas une photo d’écran ni une page recadrée. Une copie en texte n’a pas de marque cachée : son numéro de copie est imprimé au bas de ses pages, et le journal dit à qui il appartient.",
            "Only copies burned into the page, and pictures, carry a hidden mark. Works on the file itself or a page taken from it, even if the name was retouched; it does not recognize a photo of a screen or a cropped page. A text copy has no hidden mark: its copy number is printed at the foot of its pages, and the log tells whose it is.",
          )}
        </Note>
        <input
          ref={input}
          type="file"
          accept="application/pdf,.pdf,image/png,image/jpeg,image/webp"
          className="hidden"
          data-trace-input
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void trace(file);
          }}
        />
        {traced && (
          <div className="mt-3 rounded-[10px] border border-line px-3.5 py-3 text-[13px]" data-trace-result data-trace-score={traced.state === "done" ? traced.score.toFixed(1) : undefined} role="status">
            {traced.state === "reading" && <p className="text-neutral-600">{t(`Lecture de ${fileName}…`, `Reading ${fileName}…`)}</p>}
            {traced.state === "unreadable" && <p className="text-ink">{t("Ce fichier ne s’ouvre pas comme un PDF ou une image.", "This file does not open as a PDF or a picture.")}</p>}
            {traced.state === "done" && traced.found && (
              <>
                <p className="font-medium text-ink" data-trace-person={traced.found.personId}>
                  {t(`C’est la copie de ${traced.found.name}`, `This is ${traced.found.name}’s copy`)}
                </p>
                <p className="mt-1 text-neutral-600">{[traced.found.company, traced.found.email].filter(Boolean).join(" · ")}</p>
                <p className="mt-1 text-neutral-600">
                  {traced.found.document} · {t(`téléchargé le ${formatInstant(traced.found.at)}`, `downloaded ${formatInstant(traced.found.at)}`)} · {t(`Copie no ${traced.found.code}`, `Copy no. ${traced.found.code}`)}
                </p>
              </>
            )}
            {traced.state === "done" && !traced.found && (
              <>
                <p className="font-medium text-ink">{t("Aucune copie ne correspond", "No copy matches")}</p>
                <p className="mt-1 text-neutral-600">
                  {t(
                    `${count(traced.pages, "page lue", "pages lues")}, comparée${traced.pages > 1 ? "s" : ""} à ${count(traced.checked, "copie téléchargée", "copies téléchargées")}. Le fichier vient d’ailleurs, ou a été photographié, recadré, ou n’avait pas de marque cachée.`,
                    `${count(traced.pages, "page read", "pages read")}, compared with ${count(traced.checked, "downloaded copy", "downloaded copies")}. The file comes from elsewhere, or was photographed, cropped, or had no hidden mark.`,
                  )}
                </p>
              </>
            )}
          </div>
        )}
        {act.error && (
          <div className="mt-3">
            <ErrorNote error={act.error} />
          </div>
        )}
      </div>
    </ModalShell>
  );
}

/**
 * What the vault holds that is not in the room. The owner ticks some, and
 * the vault's own publish dialog takes over: it is the one that asks who
 * can open them and how they are protected.
 */
export function PublishPicker({ files, hasUploads, onClose, onContinue }: { files: VaultFile[]; hasUploads: boolean; onClose: () => void; onContinue: (fileIds: string[]) => void }) {
  const { folders, openDialog } = useVault();
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const needle = fold(query.trim());
    return needle ? files.filter((f) => fold(fullName(f)).includes(needle)) : files;
  }, [files, query]);
  // Only what is still on the list counts: a file may have left the vault while the dialog was open.
  const chosen = files.filter((f) => ticked.has(f.id)).map((f) => f.id);
  const allShown = shown.length > 0 && shown.every((f) => ticked.has(f.id));

  const toggle = (id: string) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleShown = () =>
    setTicked((prev) => {
      const next = new Set(prev);
      for (const f of shown) {
        if (allShown) next.delete(f.id);
        else next.add(f.id);
      }
      return next;
    });

  return (
    <ModalShell
      title={t("Publier des documents", "Publish documents")}
      description={t("Cochez ce qui doit aller dans la salle. L’étape suivante demande qui peut l’ouvrir et comment c’est protégé.", "Tick what should go to the room. The next step asks who can open it and how it is protected.")}
      width={520}
      onClose={onClose}
      onSubmit={() => {
        if (chosen.length) onContinue(chosen);
      }}
      footer={
        <>
          <Button onClick={onClose}>{t("Annuler", "Cancel")}</Button>
          <Button type="submit" variant="primary" disabled={chosen.length === 0}>
            {chosen.length ? t(`Continuer avec ${count(chosen.length, "document")}`, `Continue with ${count(chosen.length, "document")}`) : t("Continuer", "Continue")}
          </Button>
        </>
      }
    >
      <div data-publish-picker>
        {files.length === 0 ? (
          <div data-picker-empty className="flex flex-col items-center rounded-[10px] border border-line px-6 py-8 text-center">
            <p className="text-[13.5px] font-medium text-ink">
              {hasUploads ? t("Tout ce que vous avez téléversé est déjà dans la salle", "Everything you uploaded is already in the room") : t("Votre Coffre n’a encore aucun document à vous", "Your Vault has no document of your own yet")}
            </p>
            <p className="mt-1 max-w-sm text-[13px] text-neutral-500">
              {hasUploads
                ? t("Téléversez un nouveau document dans le Coffre pour pouvoir le publier.", "Upload a new document to the Vault to be able to publish it.")
                : t("Les fichiers d’exemple n’ont pas de document derrière eux : il n’y a rien à publier. Téléversez d’abord un document dans le Coffre.", "The sample files have no document behind them: there is nothing to publish. Upload a document to the Vault first.")}
            </p>
            <Button
              icon={FileUp}
              data-picker-upload
              className="mt-4"
              onClick={() => {
                onClose();
                openDialog({ type: "upload", folderId: null });
              }}
            >
              {t("Téléverser dans le Coffre", "Upload to the Vault")}
            </Button>
          </div>
        ) : (
          <>
            {files.length > 8 && (
              <div className="mb-3 flex">
                <SearchField value={query} onChange={setQuery} placeholder={t("Rechercher un document", "Search for a document")} />
              </div>
            )}
            {shown.length > 1 && (
              <label className="mb-2 flex w-fit items-center gap-2 text-[12.5px] font-medium text-neutral-700">
                <input type="checkbox" id="pick-all" checked={allShown} onChange={toggleShown} className="size-4 accent-ink" />
                {t(`Tout cocher (${shown.length})`, `Tick all (${shown.length})`)}
              </label>
            )}
            {shown.length === 0 ? (
              <p className="rounded-[10px] border border-line px-3 py-6 text-center text-[13px] text-neutral-500">{t("Aucun document ne correspond.", "No document matches.")}</p>
            ) : (
              <ul className="scroll-quiet max-h-[min(46vh,360px)] overflow-y-auto rounded-[10px] border border-line">
                {shown.map((f) => (
                  <li key={f.id} className="border-t border-hair first:border-t-0">
                    <label data-pick={f.id} className="flex min-h-[52px] cursor-pointer items-center gap-3 px-3 py-2 hover:bg-subtle">
                      <input type="checkbox" id={`pick-${f.id}`} checked={ticked.has(f.id)} onChange={() => toggle(f.id)} className="size-4 shrink-0 accent-ink" />
                      <FileIcon kind={f.kind} size={32} />
                      <span className="min-w-0 flex-1 leading-tight">
                        <span className="block truncate text-[13px] font-medium text-ink">{fullName(f)}</span>
                        <span className="block truncate text-[12px] text-neutral-500">{[folderTrail(folders, f.folderId), formatSize(f.size)].filter(Boolean).join(" · ")}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </ModalShell>
  );
}
