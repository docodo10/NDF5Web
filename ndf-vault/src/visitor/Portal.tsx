"use client";

import type { Me } from "@/access/contract";
import type { VisitorRoute } from "./frame";

/** To be written. */
export function Portal(_: { me: Me; route: Extract<VisitorRoute, { view: "portal" }>; go: (route: VisitorRoute) => void }) {
  return <div data-stub="Portal" className="p-6 text-[13px] text-neutral-500">Portal</div>;
}
