"use client";

/**
 * What every screen of the guest's room shares: who is in, what the room
 * holds, how to move, how to open a document, and what to do when the
 * server no longer knows the visitor.
 */
import { createContext, useContext, useEffect } from "react";
import type { Me, PortalRoom, RoomQuestion } from "@/access/contract";
import type { AccessError } from "@/lib/access/client";
import type { VisitorRoute } from "../frame";
import type { RoomTree } from "./room";

export const HOME: VisitorRoute = { view: "portal", section: "home" };
export const folderRoute = (id: string): VisitorRoute => ({ view: "portal", section: "folder", id });

export interface DocumentActions {
  /** Asks the server for a document and shows it. `listIds` are the documents the viewer's arrows walk through. */
  open: (documentId: string, listIds: string[]) => void;
  /** Saves a document. Only offered where its protection allows it. */
  download: (documentId: string) => void;
  /** The document being fetched to be shown, if one is. */
  opening: string | null;
  /** The document being fetched to be saved, if one is. */
  downloading: string | null;
  /** How far the copy being saved has been prepared, page by page. */
  preparing: { done: number; total: number } | null;
}

export interface PortalValue {
  me: Me;
  room: PortalRoom;
  tree: RoomTree;
  go: (route: VisitorRoute) => void;
  /** Asks the server for the room again, keeping what is on screen meanwhile. */
  reload: () => Promise<void>;
  /** Puts in place the list of questions the server answered with, without asking for the whole room again. */
  setQuestions: (questions: RoomQuestion[]) => void;
  /** The server no longer knows this session: the license ended, or the session ran out. */
  lost: () => void;
  docs: DocumentActions;
}

export const PortalCtx = createContext<PortalValue | null>(null);

export function usePortal(): PortalValue {
  const value = useContext(PortalCtx);
  if (!value) throw new Error("usePortal must be used inside the guest's room");
  return value;
}

/** Watches what a call was refused with. A session the server no longer knows ends the visit, whichever screen noticed. */
export function useRefusal(error: AccessError | null | undefined): void {
  const { lost } = usePortal();
  useEffect(() => {
    if (error?.code === "unauthorized") lost();
  }, [error, lost]);
}
