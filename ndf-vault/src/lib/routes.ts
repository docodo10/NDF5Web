import type { AccessTab } from "@/access/contract";
import type { Route } from "./types";

const SIMPLE_VIEWS = ["home", "files", "projects", "private", "shared", "favorites", "recent", "archived", "activity", "preferences"] as const;

/** One plain #name per view: the only form a hosted page can keep in its address. */
export const ACCESS_TABS: AccessTab[] = ["overview", "requests", "licenses", "people", "documents", "questions", "log", "mail", "settings"];

export function routeToHash(r: Route): string {
  if (r.view === "project") return `#project-${r.id}`;
  if (r.view === "folder") return `#folder-${r.id}`;
  if (r.view === "access") return r.tab === "overview" ? "#access" : `#access-${r.tab}`;
  return `#${r.view}`;
}

export function hashToRoute(hash: string): Route {
  const h = hash.replace(/^#/, "");
  if (h.startsWith("project-")) return { view: "project", id: h.slice(8) };
  if (h.startsWith("folder-")) return { view: "folder", id: h.slice(7) };
  if (h === "access") return { view: "access", tab: "overview" };
  if (h.startsWith("access-")) return { view: "access", tab: ACCESS_TABS.find((tab) => tab === h.slice(7)) ?? "overview" };
  const simple = SIMPLE_VIEWS.find((v) => v === h);
  return simple ? ({ view: simple } as Route) : { view: "home" };
}
