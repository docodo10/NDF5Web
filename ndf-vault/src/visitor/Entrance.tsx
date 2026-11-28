"use client";

import type { PublicInfo } from "@/access/contract";
import type { VisitorRoute } from "./frame";

/** To be written. */
export function Entrance(_: { info: PublicInfo; go: (route: VisitorRoute) => void }) {
  return <div data-stub="Entrance" className="p-6 text-[13px] text-neutral-500">Entrance</div>;
}
