"use client";

/**
 * Small pieces the request screens share with the overview: how advice from
 * the AI is marked, what is said when it gives none, and the note that tells
 * the truth about emails in the demonstration.
 */
import clsx from "clsx";
import { LoaderCircle, Sparkles, TriangleAlert } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { Band } from "@/access/contract";
import { Badge, bandTone, Banner, ErrorNote } from "@/components/access/kit";
import { Note } from "@/components/dialog-kit";
import type { AccessError } from "@/lib/access/client";
import { useAccess, useOwnerApi } from "@/lib/access/provider";
import { BAND, SCORE_FLAG } from "@/lib/access/texts";
import { t } from "@/lib/i18n";

/** A turning circle, in the shape a button's `icon` takes. */
export function Spinner({ className, strokeWidth }: { className?: string; strokeWidth?: number }) {
  return <LoaderCircle aria-hidden className={clsx(className, "animate-spin")} strokeWidth={strokeWidth} />;
}

/** Marks what the AI wrote as what it is. Sits next to the title of anything it wrote. */
export function AdviceBadge() {
  return (
    <Badge title={t("L’IA conseille ; vous décidez.", "The AI advises; you decide.")}>
      <Sparkles aria-hidden className="size-3" strokeWidth={2} />
      {t("Conseil", "Advice")}
    </Badge>
  );
}

/**
 * Where a request's importance falls: high, normal or low. The shared badge
 * draws its dark tone white on white (its own white background wins over the
 * dark one), so the high band is drawn here.
 */
export function BandBadge({ band }: { band: Band }) {
  if (band !== "high") return <Badge tone={bandTone(band)}>{BAND[band]}</Badge>;
  return (
    <span data-band="high" className="inline-flex h-[22px] items-center whitespace-nowrap rounded-md border border-ink bg-ink px-2 text-[11.5px] font-medium text-white">
      {BAND.high}
    </span>
  );
}

/** What the rules flagged on a request, as the facts they are. */
export function Flags({ flags }: { flags: string[] }) {
  return (
    <>
      {flags.map((flag) => (
        <Badge key={flag} tone="amber">
          <TriangleAlert aria-hidden className="size-3" strokeWidth={2} />
          {SCORE_FLAG[flag] ?? flag}
        </Badge>
      ))}
    </>
  );
}

/** In the demonstration no email goes anywhere: wherever a screen says someone is told by email, this says where the message can be read. */
export function DemoMailNote() {
  const { mode } = useAccess();
  if (mode !== "demo") return null;
  return <Note>{t("Démonstration : aucun courriel ne quitte ce navigateur. Le message s’affiche sous « Courriels ».", "Demonstration: no email leaves this browser. The message is shown under “Mail”.")}</Note>;
}

/** In the demonstration the AI is the viewer's own assistant, and says so before its first answer. */
export function DemoAiNote() {
  const { mode } = useAccess();
  if (mode !== "demo") return null;
  return <>{t(" Dans cette démonstration, l’IA est votre propre assistant : à la première utilisation, il vous demande la permission.", " In this demonstration the AI is your own assistant: the first time, it asks your permission.")}</>;
}

/**
 * Which AI the server has, asked once the AI has given nothing. The server
 * answers "unavailable" both when no AI is connected and when the one
 * connected did not answer; its name afterwards tells the two apart.
 * "" none is connected, null still asking, undefined could not be found out.
 */
export function useConnectedAi(error: AccessError | null): string | null | undefined {
  const api = useOwnerApi();
  const [name, setName] = useState<string | null | undefined>(null);
  useEffect(() => {
    if (error?.code !== "unavailable") return;
    let alive = true;
    setName(null);
    api.admin.overview().then(
      (overview) => alive && setName(overview.readiness.ai),
      () => alive && setName(undefined),
    );
    return () => {
      alive = false;
    };
  }, [error, api]);
  return name;
}

/** Why the AI gave nothing, in plain words. `none` is what to say when no AI is connected at all. */
export function AiRefusal({ error, connected, none }: { error: AccessError | null; connected: string | null | undefined; none: ReactNode }) {
  const { mode } = useAccess();
  if (!error) return null;
  if (error.code !== "unavailable") return <ErrorNote error={error} />;
  if (connected === null) return null;
  if (connected === "") {
    return (
      <div data-ai-unavailable="none">
        <Banner tone="info" role="status" title={t("Aucune IA n’est connectée", "No AI is connected")}>
          {none}
        </Banner>
      </div>
    );
  }
  return (
    <div data-ai-unavailable="silent">
      <Banner tone="warn" role="status" title={connected ? t(`${connected} n’a pas répondu`, `${connected} did not answer`) : t("L’IA n’est pas disponible pour le moment", "The AI is not available right now")}>
        {t("Aucune lecture utilisable n’est revenue. Réessayez dans un instant.", "No usable reading came back. Try again in a moment.")}
        {mode === "demo" && t(" Si votre assistant vous a demandé la permission et que vous avez refusé, rien ne lui a été envoyé.", " If your assistant asked your permission and you said no, nothing was sent to it.")}
      </Banner>
    </div>
  );
}

/** A titled block of the page that shows one request. */
export function Section({ name, title, aside, children, className }: { name: string; title: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section data-section={name} className={clsx("rounded-xl border border-line bg-white shadow-xs", className)}>
      <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-hair px-4 py-2.5">
        <h3 className="flex min-w-0 flex-wrap items-center gap-2 text-[13.5px] font-semibold text-ink">{title}</h3>
        {aside && <div className="flex shrink-0 items-center gap-2">{aside}</div>}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}
