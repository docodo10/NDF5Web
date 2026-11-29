"use client";

/**
 * The bar across the top of the visitor's side, in the demonstration only.
 * It says what the page beneath it cannot: that this is a demonstration,
 * that nothing leaves this browser, and where the emails a real server would
 * send are read instead. It also leads back to the owner's console.
 */
import * as Popover from "@radix-ui/react-popover";
import clsx from "clsx";
import { ArrowLeft, Mail } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { POPOVER_CONTENT } from "@/components/files/menu-styles";
import { Button } from "@/components/ui";
import { useLoad, useOwnerApi } from "@/lib/access/provider";
import { t } from "@/lib/i18n";
import { MailboxPanel } from "./entrance/Mailbox";
import { listenMailbox, seenMail } from "./entrance/mail";

export function DemoBar() {
  // The outbox is the owner's to read on a real server. Here the person at the screen is the owner, playing the visitor too.
  const api = useOwnerApi();
  const mail = useLoad(() => api.admin.mail.list(), []);
  const { reload } = mail;
  const list = mail.data;
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(seenMail.read);
  /** What arrived since the mailbox was last looked at: marked as new for as long as it stays open. */
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  /** What had the cursor when a screen asked for the mailbox: it gets it back when the mailbox closes. */
  const invoker = useRef<HTMLElement | null>(null);

  // What may have put a message in the mailbox: a call a screen just made, a move to another page, coming back to the tab.
  useEffect(() => {
    const again = () => void reload();
    const visible = () => document.visibilityState === "visible" && again();
    const stop = listenMailbox({
      open: () => {
        invoker.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setOpen(true);
        again();
      },
      changed: again,
    });
    window.addEventListener("hashchange", again);
    document.addEventListener("visibilitychange", visible);
    return () => {
      stop();
      window.removeEventListener("hashchange", again);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [reload]);

  // While it is open, the owner may be deciding something in another tab: a message can arrive at any moment.
  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => void reload(), 4000);
    return () => clearInterval(timer);
  }, [open, reload]);

  // Looking at the mailbox is what makes its messages looked at.
  useEffect(() => {
    if (!open || !list) return;
    const news = list.filter((m) => !seen.has(m.id)).map((m) => m.id);
    if (!news.length) return;
    setFresh((before) => new Set([...before, ...news]));
    // Only what is still in the mailbox is remembered, so that the record of what was seen does not grow for ever.
    const next = new Set(list.map((m) => m.id));
    setSeen(next);
    seenMail.write(next);
  }, [open, list, seen]);

  const unread = open || !list ? 0 : list.filter((m) => !seen.has(m.id)).length;

  const change = (next: boolean) => {
    setOpen(next);
    if (!next) setFresh(new Set());
  };

  /** A link of a message leads into this page: the address after the # is all that is taken from it. */
  const follow = (hash: string) => {
    change(false);
    window.location.hash = hash || "#enter";
  };

  return (
    <aside data-demo-bar aria-label={t("Démonstration", "Demonstration")} className="relative z-10 flex shrink-0 items-center gap-2 border-b border-amber-200 bg-amber-50 px-3 py-1.5 text-amber-900 sm:gap-3 sm:px-4">
      <p className="min-w-0 flex-1 text-[12px] leading-4 sm:text-[12.5px] sm:leading-[18px]">
        <span className="font-semibold">{t("Démonstration", "Demonstration")}</span>
        <span className="max-sm:hidden"> · </span>
        <span className="max-sm:block">{t("Rien ne quitte ce navigateur.", "Nothing leaves this browser.")}</span>
        <span className="max-lg:hidden"> {t("Les courriels s’affichent dans la boîte de courriels au lieu d’être envoyés.", "Emails are shown in the mailbox instead of being sent.")}</span>
      </p>
      <Popover.Root open={open} onOpenChange={change}>
        {/* The mailbox opens under the right end of the bar, clear of the card in the middle of the page: a code is read on one side and typed on the other. */}
        <Popover.Anchor asChild>
          <div className="flex shrink-0 items-center gap-2">
            <Popover.Trigger asChild>
              <Button
                size="sm"
                icon={Mail}
                id="demo-mailbox"
                aria-label={
                  unread > 0
                    ? t(`Boîte de courriels, ${unread} ${unread > 1 ? "nouveaux messages" : "nouveau message"}`, `Mailbox, ${unread} new ${unread === 1 ? "message" : "messages"}`)
                    : t("Boîte de courriels", "Mailbox")
                }
                className="data-[state=open]:bg-fill max-sm:h-9 max-sm:px-2.5"
              >
                <span className="max-sm:sr-only">{t("Boîte de courriels", "Mailbox")}</span>
                {unread > 0 && (
                  <span data-mail-unread className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-ink px-1 text-[10.5px] font-semibold tabular-nums text-white">
                    {unread}
                  </span>
                )}
              </Button>
            </Popover.Trigger>
            <Button size="sm" icon={ArrowLeft} id="demo-to-console" aria-label={t("Retour à la console", "Back to the console")} onClick={() => void (window.location.hash = "#access")} className="max-sm:h-9 max-sm:px-2.5">
              <span className="max-sm:sr-only">{t("Retour à la console", "Back to the console")}</span>
            </Button>
          </div>
        </Popover.Anchor>
        <Popover.Portal>
          <Popover.Content
            data-mailbox
            align="end"
            sideOffset={8}
            collisionPadding={8}
            aria-label={t("Boîte de courriels de la démonstration", "The demonstration’s mailbox")}
            // It stays open while the code it shows is typed into the page beside it: only its own button, its cross or Escape close it.
            onInteractOutside={(e) => e.preventDefault()}
            onCloseAutoFocus={(e) => {
              const back = invoker.current;
              invoker.current = null;
              if (!back?.isConnected) return;
              e.preventDefault();
              back.focus();
            }}
            className={clsx(POPOVER_CONTENT, "flex max-h-[min(680px,var(--radix-popover-content-available-height))] w-[min(420px,calc(100vw-16px))] flex-col overflow-hidden")}
          >
            <MailboxPanel mail={mail} fresh={fresh} onClose={() => change(false)} onFollow={follow} />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </aside>
  );
}
