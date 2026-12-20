"use client";

/**
 * The whole room at a glance: the figures, what needs the owner's
 * attention, how the room was used, who reads the most, what is left to put
 * in place before anyone is invited, and the AI's reading when asked for.
 */
import { useEffect, useRef } from "react";
import { LoadState } from "@/components/access/kit";
import { useAccess, useLoad, useOwnerApi } from "@/lib/access/provider";
import type { TabProps } from "./AccessView";
import { ActivityChart } from "./overview/ActivityChart";
import { Attention } from "./overview/Attention";
import { Engaged } from "./overview/Engaged";
import { Figures } from "./overview/Figures";
import { Readiness } from "./overview/Readiness";
import { RoomDigest } from "./overview/RoomDigest";

export function OverviewTab({ go }: TabProps) {
  const api = useOwnerApi();
  const { waiting } = useAccess();
  const overview = useLoad(() => api.admin.overview(), []);

  // The menu's count of waiting requests is refreshed now and then: when it moves, these figures are no longer the room's.
  const reload = overview.reload;
  const counted = useRef(waiting);
  useEffect(() => {
    if (counted.current === waiting) return;
    counted.current = waiting;
    void reload();
  }, [waiting, reload]);

  return (
    <LoadState state={overview}>
      {(room) => (
        <div data-overview className="@container space-y-4">
          <Figures counts={room.counts} go={go} />
          <div className="grid gap-4 @min-[920px]:grid-cols-[minmax(0,1fr)_minmax(340px,420px)] @min-[920px]:items-start">
            <div className="flex min-w-0 flex-col gap-4">
              <Attention insights={room.insights} go={go} />
              <ActivityChart activity={room.activity} />
              <Engaged engagement={room.engagement} go={go} />
            </div>
            <div className="flex min-w-0 flex-col gap-4">
              <Readiness readiness={room.readiness} go={go} />
              <RoomDigest digest={room.digest} onChanged={reload} />
            </div>
          </div>
        </div>
      )}
    </LoadState>
  );
}
