"use client";

/**
 * Everything the owner can change about access, on one page.
 *
 * The settings are one object, saved whole. The page keeps one working copy
 * of it, edits that, and says so for as long as it differs from what the
 * server holds: nothing is sent while the owner is still typing. The server
 * checks everything on saving and names the fields it refuses; each remark
 * is shown at its field.
 *
 * Leaving the page with changes not yet saved loses nothing: they are kept
 * and are there on coming back, and a message says so on the way out.
 */
import clsx from "clsx";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AccessSettings } from "@/access/contract";
import { Banner, Confirm, Loading, LoadState } from "@/components/access/kit";
import { Button } from "@/components/ui";
import { AccessError } from "@/lib/access/client";
import { useAccess, useLoad, useOwnerApi } from "@/lib/access/provider";
import { errorText, fieldProblem } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import { useVault } from "@/lib/store";
import type { TabProps } from "./AccessView";
import { AgreementsSection } from "./settings/AgreementsSection";
import { AiSection, type Connected } from "./settings/AiSection";
import { EntranceSection } from "./settings/EntranceSection";
import { FormSection } from "./settings/FormSection";
import { ImportanceSection } from "./settings/ImportanceSection";
import { LicensesSection } from "./settings/LicensesSection";
import { MailSection, type Sending } from "./settings/MailSection";
import { clone, keptDraft, same, sectionOf, SECTIONS, standingProblem, toPayload, type Refusal, type SectionId } from "./settings/model";
import { OwnerSignIn } from "./settings/OwnerSignIn";
import { NO_PROBLEMS, ProblemsContext, type Problems } from "./settings/parts";
import { SecuritySection } from "./settings/SecuritySection";

const sectionNames = (): Record<SectionId, string> => ({
  entrance: t("Entrée", "Entrance"),
  form: t("Formulaire", "Request form"),
  importance: t("Importance", "Importance"),
  licenses: t("Licences", "Licenses"),
  agreements: t("Ententes", "Agreements"),
  mail: t("Courriels", "Emails"),
  security: t("Sécurité", "Security"),
  ai: t("IA", "AI"),
  signin: t("Votre connexion", "Your sign-in"),
});

/** Brings a part of the page to the top of the view, under the list of sections. */
const jumpTo = (id: string) => document.getElementById(id)?.scrollIntoView({ block: "start" });

/** What is said on the way out when changes are left unsaved. */
const leftUnsaved = () => t("Vos modifications des réglages d’accès ne sont pas enregistrées. Elles vous attendent sous Accès, Réglages.", "Your changes to the access settings are not saved. They are waiting for you under Access, Settings.");

export function SettingsTab({ go, focusId }: TabProps) {
  const api = useOwnerApi();
  const { mode } = useAccess();
  const { notify, toast, dismissToast } = useVault();
  const loaded = useLoad(() => api.admin.settings.get(), []);
  const types = useLoad(() => api.admin.types.list(), []);
  const overview = useLoad(() => api.admin.overview(), []);
  const me = useLoad(() => api.auth.me(), []);
  const saved = loaded.data;

  const [draft, setDraft] = useState<AccessSettings | null>(null);
  /** The settings the working copy was started from. */
  const base = useRef<AccessSettings | null>(null);
  /** Set when the page opened on changes left unsaved earlier: "changed" when the saved settings moved in between. */
  const [returned, setReturned] = useState<"" | "kept" | "changed">("");
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [orphans, setOrphans] = useState<string[]>([]);
  const [failure, setFailure] = useState<AccessError | null>(null);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [active, setActive] = useState<SectionId>("entrance");
  const root = useRef<HTMLDivElement>(null);

  // The working copy starts from what the server holds, or from changes left unsaved on an earlier visit.
  const shownToast = useRef(toast);
  shownToast.current = toast;
  useEffect(() => {
    if (!saved || draft) return;
    const waiting = keptDraft.read(api);
    if (waiting && !same(toPayload(waiting.draft), saved)) {
      base.current = waiting.base;
      setDraft(waiting.draft);
      setReturned(same(waiting.base, saved) ? "kept" : "changed");
      // Back within seconds: the message from the way out is still up, and the page now says the same thing itself.
      if (shownToast.current?.message === leftUnsaved()) dismissToast();
    } else {
      base.current = saved;
      setDraft(clone(saved));
    }
  }, [api, saved, draft, dismissToast]);

  // The bar that offers to save sits at the bottom, where the vault also shows its messages: it moves up out of their way while one is there.
  const [lift, setLift] = useState(0);
  useLayoutEffect(() => {
    const shown = toast ? document.querySelector<HTMLElement>("[data-toast]") : null;
    setLift(shown ? Math.ceil(shown.getBoundingClientRect().height) + 12 : 0);
  }, [toast]);

  const payload = useMemo(() => (draft ? toPayload(draft) : null), [draft]);
  const dirty = Boolean(payload && saved && !same(payload, saved));

  /** The remarks of the last refused save that still apply. */
  const standing = useMemo(() => (refusal && payload ? Object.keys(refusal.fields).filter((path) => standingProblem(refusal, payload, path)) : []), [refusal, payload]);
  const problems = useMemo<Problems>(
    () =>
      !refusal || !payload || !standing.length
        ? NO_PROBLEMS
        : { at: (path) => (path ? standingProblem(refusal, payload, path) : ""), under: (prefix) => standing.some((path) => path === prefix || path.startsWith(`${prefix}.`)) },
    [refusal, payload, standing],
  );

  // Unsaved changes outlive the page: kept while they exist, forgotten once saved or discarded.
  useEffect(() => {
    if (!draft || !base.current) return;
    if (dirty) keptDraft.write(api, { draft, base: base.current });
    else keptDraft.clear(api);
  }, [api, draft, dirty]);

  // Closing or reloading the browser tab is the one way to lose them: the browser asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // Going elsewhere in the vault with changes not saved: said once, on the way out.
  const unsaved = useRef(false);
  unsaved.current = dirty;
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      // Looked at a moment later: a page taken down and put straight back, as happens in development, has not been left.
      setTimeout(() => {
        if (!here.current && unsaved.current) notify(leftUnsaved());
      }, 0);
    };
  }, [notify]);

  const change = useMemo(() => {
    const on =
      <K extends keyof AccessSettings>(key: K) =>
      (next: AccessSettings[K]) =>
        setDraft((current) => (current ? { ...current, [key]: next } : current));
    return { entrance: on("entrance"), form: on("form"), priority: on("priority"), licenses: on("licenses"), agreements: on("agreements"), mail: on("mail"), security: on("security"), ai: on("ai") };
  }, []);

  const showFirst = useCallback(() => {
    const first = root.current?.querySelector<HTMLElement>('[data-invalid="true"]');
    if (!first) return;
    first.scrollIntoView({ block: "center" });
    first.querySelector<HTMLElement>("input, textarea, select, button[role=switch]")?.focus({ preventScroll: true });
  }, []);

  // After a refusal: go to the first field in question, and find the remarks no field on the page answers for.
  useEffect(() => {
    if (!refusal) return setOrphans([]);
    const frame = requestAnimationFrame(() => {
      const page = root.current;
      if (!page) return;
      setOrphans(Object.keys(refusal.fields).filter((path) => !page.querySelector(`[data-field="${CSS.escape(path)}"]`)));
      showFirst();
    });
    return () => cancelAnimationFrame(frame);
  }, [refusal, showFirst]);

  const save = async () => {
    if (!payload || saving) return;
    const sent = payload;
    setSaving(true);
    setFailure(null);
    try {
      const result = await api.admin.settings.put(sent);
      base.current = result;
      loaded.set(result);
      setDraft(clone(result));
      setRefusal(null);
      setReturned("");
      notify(t("Réglages enregistrés", "Settings saved"));
    } catch (e) {
      const error = e instanceof AccessError ? e : new AccessError(0, "network");
      if (error.code === "invalid" && Object.keys(error.fields).length) setRefusal({ fields: error.fields, sent });
      else setFailure(error);
    } finally {
      setSaving(false);
    }
  };

  const discard = () => {
    if (!saved) return;
    base.current = saved;
    setDraft(clone(saved));
    setRefusal(null);
    setFailure(null);
    setReturned("");
    setAsking(false);
    notify(t("Modifications abandonnées", "Changes discarded"));
  };

  // Which section is in view, for the list at the top.
  const ready = draft !== null;
  useEffect(() => {
    const main = document.getElementById("vault-main");
    if (!main || !ready) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      const line = main.getBoundingClientRect().top + 110;
      let current: SectionId = SECTIONS[0];
      for (const id of SECTIONS) {
        const section = document.getElementById(`settings-${id}`);
        if (section && section.getBoundingClientRect().top <= line) current = id;
      }
      // At the very end of the page the last section may be too short to reach the top.
      if (main.scrollTop + main.clientHeight >= main.scrollHeight - 2) current = SECTIONS[SECTIONS.length - 1];
      setActive(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    main.addEventListener("scroll", onScroll, { passive: true });
    read();
    return () => {
      main.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [ready]);

  // Another tab may send the owner to one section: "agreements", "signin"…
  const arrived = useRef(false);
  useEffect(() => {
    if (!ready || arrived.current) return;
    arrived.current = true;
    if ((SECTIONS as readonly string[]).includes(focusId)) jumpTo(`settings-${focusId}`);
  }, [ready, focusId]);

  const names = sectionNames();
  const changed = useMemo(() => {
    if (!payload || !saved) return [];
    return (Object.keys(payload) as (keyof AccessSettings)[]).filter((key) => !same(payload[key], saved[key])).map((key): SectionId => (key === "priority" ? "importance" : key));
  }, [payload, saved]);
  const marked = useMemo(() => new Set(standing.map(sectionOf)), [standing]);

  const sending: Sending = mode === "demo" ? "demo" : overview.data ? (overview.data.readiness.mail ? "on" : "off") : "unknown";
  const reloadOverview = overview.reload;
  const connected = useMemo<Connected>(() => ({ name: overview.data ? overview.data.readiness.ai : null, failed: !overview.data && Boolean(overview.error), retry: () => void reloadOverview() }), [overview.data, overview.error, reloadOverview]);
  const ownerEmail = me.data?.person.email ?? "";
  const refused = standing.length + orphans.length;

  return (
    <div ref={root} data-settings data-settings-state={!ready ? "loading" : saving ? "saving" : dirty ? "dirty" : "clean"} className="max-w-[1040px]">
      <LoadState state={loaded}>
        {(server) =>
          !draft || !payload ? (
            <Loading />
          ) : (
            <ProblemsContext.Provider value={problems}>
              <p className="max-w-[720px] text-[13.5px] leading-5 text-neutral-500">
                {t(
                  "Ce que vous changez ici prend effet quand vous enregistrez. Là où un texte est demandé en anglais et en français, celui que vous laissez vide est remplacé par l’autre.",
                  "What you change here takes effect when you save. Where a text is asked for in English and in French, the one you leave empty is replaced by the other.",
                )}
              </p>

              <nav data-settings-nav aria-label={t("Sections des réglages", "Sections of the settings")} className="sticky top-0 z-20 -mx-1 mt-4 border-b border-hair bg-white/95 px-1 py-2 backdrop-blur-sm">
                <ul className="scroll-quiet flex items-center gap-1 overflow-x-auto p-0.5">
                  {SECTIONS.map((id) => (
                    <li key={id} className="shrink-0">
                      <button
                        type="button"
                        data-jump={id}
                        aria-current={active === id ? "true" : undefined}
                        onClick={() => {
                          jumpTo(`settings-${id}`);
                          setActive(id);
                        }}
                        className={clsx(
                          "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-[13px] font-medium transition-colors duration-150",
                          active === id ? "border-line bg-white text-ink shadow-xs" : "border-transparent text-neutral-500 hover:text-neutral-800",
                        )}
                      >
                        {names[id]}
                        {marked.has(id) && <span data-marked className="size-1.5 rounded-full bg-red-500" role="img" aria-label={t("à corriger", "needs correcting")} />}
                      </button>
                    </li>
                  ))}
                </ul>
              </nav>

              {returned && dirty && (
                <div className="mt-6" data-settings-returned={returned}>
                  {returned === "changed" ? (
                    <Banner tone="warn" title={t("Les réglages enregistrés ont changé entre-temps", "The saved settings changed in the meantime")}>
                      {t(
                        "Vous aviez laissé ici des modifications non enregistrées, et les réglages ont été modifiés ailleurs depuis. Enregistrer remplacera tout par ce qui est sur cette page ; abandonner montre les réglages tels qu’ils sont maintenant.",
                        "You had left unsaved changes here, and the settings have been changed elsewhere since. Saving will replace everything with what is on this page; discarding shows the settings as they are now.",
                      )}
                    </Banner>
                  ) : (
                    <Banner tone="info" title={t("Vos modifications vous attendaient", "Your changes were waiting for you")}>
                      {t("Vous avez quitté cette page sans enregistrer. Rien n’a été perdu, et rien n’a encore été appliqué : enregistrez, ou abandonnez.", "You left this page without saving. Nothing was lost, and nothing has been applied yet: save, or discard.")}
                    </Banner>
                  )}
                </div>
              )}

              <div className="mt-8">
                <EntranceSection value={draft.entrance} onChange={change.entrance} />
                <FormSection value={draft.form} onChange={change.form} codeAsked={draft.priority.invitations.some((code) => code.active)} jumpTo={jumpTo} />
                <ImportanceSection value={draft.priority} onChange={change.priority} settings={draft} types={types} jumpTo={jumpTo} />
                <LicensesSection value={draft.licenses} onChange={change.licenses} types={types} go={go} />
                <AgreementsSection value={draft.agreements} saved={server.agreements} onChange={change.agreements} />
                <MailSection value={draft.mail} onChange={change.mail} settings={draft} sending={sending} ownerEmail={ownerEmail} go={go} />
                <SecuritySection value={draft.security} onChange={change.security} alertsMailed={draft.mail.notifyAlerts} jumpTo={jumpTo} />
                <AiSection value={draft.ai} onChange={change.ai} connected={connected} demo={mode === "demo"} />
                <OwnerSignIn demo={mode === "demo"} ownerEmail={ownerEmail} />
              </div>

              {dirty && (
                <div data-settings-bar role="region" aria-label={t("Modifications non enregistrées", "Unsaved changes")} className="sticky z-20 mt-6 transition-[bottom] duration-200" style={{ bottom: 16 + lift }}>
                  <div className={clsx("mx-auto max-w-[720px] rounded-xl border bg-white py-2.5 pl-4 pr-2.5 shadow-menu", refused || failure ? "border-red-300" : "border-line")}>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <span aria-hidden className={clsx("size-2 shrink-0 rounded-full", refused || failure ? "bg-red-500" : "bg-amber-500")} />
                      <div className="min-w-0 flex-1 basis-[180px]">
                        <p role="status" className={clsx("text-[13px] font-semibold", refused || failure ? "text-red-700" : "text-ink")}>
                          {refused
                            ? t(`${refused} réglage${refused > 1 ? "s" : ""} à corriger : rien n’a été enregistré`, `${refused} ${refused === 1 ? "setting needs" : "settings need"} correcting: nothing was saved`)
                            : failure
                              ? t("L’enregistrement n’a pas abouti", "Saving did not go through")
                              : t("Modifications non enregistrées", "Unsaved changes")}
                        </p>
                        <p className="text-[12px] leading-[17px] text-neutral-500">
                          {refused
                            ? t("Chacun est signalé en rouge à sa place.", "Each one is marked in red where it is.")
                            : failure
                              ? errorText(failure)
                              : t(`Dans : ${changed.map((id) => names[id]).join(", ")}`, `In: ${changed.map((id) => names[id]).join(", ")}`)}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {standing.length > 0 && (
                          <Button variant="ghost" id="settings-show-first" onClick={showFirst}>
                            {t("Voir", "Show me")}
                          </Button>
                        )}
                        <Button id="settings-discard" disabled={saving} onClick={() => setAsking(true)}>
                          {t("Abandonner", "Discard")}
                        </Button>
                        <Button variant="primary" id="settings-save" disabled={saving} onClick={() => void save()}>
                          {saving ? t("Enregistrement…", "Saving…") : t("Enregistrer", "Save")}
                        </Button>
                      </div>
                    </div>
                    {orphans.length > 0 && (
                      <ul data-settings-orphans className="mt-2 border-t border-hair pt-2 text-[12px] leading-[17px] text-red-700">
                        {orphans.map((path) => (
                          <li key={path}>
                            <code className="font-mono text-[11.5px]">{path}</code> — {fieldProblem(refusal?.fields[path])}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </ProblemsContext.Provider>
          )
        }
      </LoadState>

      {asking && (
        <Confirm title={t("Abandonner vos modifications ?", "Discard your changes?")} confirmLabel={t("Abandonner les modifications", "Discard changes")} onConfirm={discard} onClose={() => setAsking(false)}>
          <p>{t("Les réglages reviennent à ce qui est enregistré. Ce que vous avez changé sur cette page depuis est perdu.", "The settings go back to what is saved. What you changed on this page since then is lost.")}</p>
        </Confirm>
      )}
    </div>
  );
}
