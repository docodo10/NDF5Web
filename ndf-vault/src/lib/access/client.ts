/**
 * Talking to the access server. Every call the interface makes is here, with
 * its types: a screen never builds an address or reads a status code itself.
 *
 * The client does not know where the server is. It is given a `send`
 * function: over the network to the real server, or straight into the copy
 * of the server that runs inside the page as a demonstration.
 */
import type {
  AccessSettings, AdminDocument, Application, ApplicationStatusView, ApplyInput, Challenge, Device, Digest, DownloadedCopy, ErrorBody, ErrorCode, Lang, License, LicenseTerms, LicenseTiming, LicenseType, LogEntry, MailItem, Me, Overview, OwnerSecurity,
  Person, PersonActivity, PortalRoom, PublicInfo, PublishInput, RoomDocument, RoomFolder, RoomQuestion, VerifyResult,
} from "@/access/contract";
import { CSRF_HEADER, LIMITS, SIZE_HEADER } from "@/access/contract";

/** A refusal from the server. `code` says which; the interface has words for each (see `errorText`). */
export class AccessError extends Error {
  constructor(
    public status: number,
    /** "unmarked": a copy the page could not put the guest's name on, and so did not save. */
    public code: ErrorCode | "network" | "unmarked",
    public fields: Record<string, string> = {},
    public retryAfter = 0,
    public attemptsLeft: number | null = null,
  ) {
    super(code);
  }
}

/** `keepalive`: the request goes out even if the page is being closed (it then has to be small). */
export type Send = (method: string, path: string, options?: { json?: unknown; blob?: Blob; keepalive?: boolean }) => Promise<Response>;

/** What can be changed on a type or adjusted for one license. */
export type TermsInput = Partial<LicenseTerms & LicenseTiming>;
export type TypeInput = Omit<LicenseType, "id">;

export interface IssueInput {
  mode: "email" | "key";
  typeId: string;
  terms?: TermsInput;
  email?: string;
  name?: string;
  company?: string;
  note?: string;
  /** A few words to the holder, quoted in the email. */
  message?: string;
  notify?: boolean;
  /** For keys: how many, 1 to `LIMITS.keys`. */
  count?: number;
  lang?: Lang;
}

export interface EndInput {
  reason?: string;
  /** Tell the holder by email. */
  notify?: boolean;
  /** Quote the reason in that email. */
  tellReason?: boolean;
}

async function read<T>(response: Response): Promise<T> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    /* not JSON: handled below */
  }
  if (!response.ok) {
    const e = (body ?? {}) as Partial<ErrorBody>;
    throw new AccessError(response.status, e.error ?? "server", e.fields ?? {}, e.retryAfter ?? 0, e.attemptsLeft ?? null);
  }
  return body as T;
}

export function createClient(send: Send) {
  const call = async <T>(method: string, path: string, json?: unknown): Promise<T> => {
    let response: Response;
    try {
      response = await send(method, path, method === "GET" ? undefined : { json: json ?? {} });
    } catch {
      throw new AccessError(0, "network");
    }
    return read<T>(response);
  };
  const get = <T>(path: string) => call<T>("GET", path);
  const post = <T>(path: string, json?: unknown) => call<T>("POST", path, json);
  const put = <T>(path: string, json?: unknown) => call<T>("PUT", path, json);
  const del = <T>(path: string) => call<T>("DELETE", path);
  const id = encodeURIComponent;

  return {
    /** What anyone can do without being signed in. */
    pub: {
      info: () => get<PublicInfo>("/api/public"),
      /** Sends a request for access. A code then goes to the address given; `auth.verify` confirms it. */
      apply: (input: ApplyInput) => post<Challenge>("/api/apply", input),
      /** The state of a request, for whoever holds its token. */
      status: (token: string) => post<ApplicationStatusView>("/api/apply/status", { token }),
      reply: (token: string, text: string) => post<ApplicationStatusView>("/api/apply/reply", { token, text }),
      withdraw: (token: string) => post<ApplicationStatusView>("/api/apply/withdraw", { token }),
    },

    auth: {
      /** Who is signed in; null when nobody is. */
      me: async () => (await get<{ me: Me | null }>("/api/me")).me,
      /** Asks for a sign-in code. Always answers the same, whether or not the address has access. */
      start: (email: string, lang: Lang) => post<Challenge>("/api/auth/start", { email, lang }),
      /** Starts using a license key. A code then goes to the address given. */
      redeem: (input: { key: string; email: string; name: string; company: string; lang: Lang }) => post<Challenge>("/api/auth/redeem", input),
      /** Gives the code. Leads to a session, or to a request entering the queue, depending on what the code was for. */
      verify: (challengeId: string, code: string) => post<VerifyResult>("/api/auth/verify", { challengeId, code }),
      /** The owner's second step: a code from the authenticator app, or a recovery code. */
      totp: async (code: string) => (await post<{ me: Me }>("/api/auth/totp", { code })).me,
      /** Starts adding an authenticator app. Replacing one already in force takes a code from it: `current`. */
      totpSetup: (current?: string) => post<{ secret: string; uri: string }>("/api/auth/totp/setup", current ? { current } : {}),
      totpEnable: (code: string) => post<{ recoveryCodes: string[]; me: Me }>("/api/auth/totp/enable", { code }),
      signOut: () => post<{ ok: true }>("/api/auth/signout"),
    },

    /** What a signed-in guest can do. */
    portal: {
      accept: async (versions: { terms?: string; nda?: string }) => (await post<{ me: Me }>("/api/portal/agreements", { versions })).me,
      room: () => get<PortalRoom>("/api/portal/room"),
      /** A document's bytes, with the code of this opening, to print in the watermark. */
      /** A document's bytes, with the code of this opening; `searchable` when the owner wants downloaded copies to keep their text. */
      content: async (documentId: string, download = false): Promise<{ blob: Blob; code: string; searchable: boolean }> => {
        let response: Response;
        try {
          response = await send("GET", `/api/portal/documents/${id(documentId)}/content${download ? "?download=1" : ""}`);
        } catch {
          throw new AccessError(0, "network");
        }
        if (!response.ok) return read(response);
        return { blob: await response.blob(), code: response.headers.get("x-opening-code") ?? "", searchable: response.headers.get("x-copy-searchable") === "1" };
      },
      signal: (documentId: string, kind: "capture" | "print", code: string) => post<{ ok: true }>(`/api/portal/documents/${id(documentId)}/signal`, { kind, code }),
      /** How long one opening of a document stayed in front of the reader, in seconds. Sent as the page closes too. */
      readTime: async (documentId: string, code: string, seconds: number): Promise<void> => {
        try {
          await read<{ ok: true }>(await send("POST", `/api/portal/documents/${id(documentId)}/time`, { json: { code, seconds }, keepalive: true }));
        } catch {
          // A reading that could not be reported is simply not counted.
        }
      },
      ask: (input: { kind: "question" | "extension"; subject: string; body: string; documentId?: string }) => post<RoomQuestion[]>("/api/portal/questions", input),
      devices: () => get<Device[]>("/api/portal/devices"),
      endDevice: (deviceId: string) => post<{ ended: boolean }>("/api/portal/devices/end", { deviceId }),
      profile: async (input: { name: string; company: string; lang: Lang }) => (await post<{ me: Me }>("/api/portal/profile", input)).me,
    },

    /** What the owner can do. */
    admin: {
      overview: () => get<Overview & { digest: Digest | null }>("/api/admin/overview"),
      /** Asks the AI to read the whole situation. Refused with "unavailable" when no AI is connected. */
      digest: () => post<Digest>("/api/admin/digest"),

      applications: {
        list: () => get<{ queue: Application[]; decided: Application[]; unverified: number }>("/api/admin/applications"),
        get: (applicationId: string) => get<Application>(`/api/admin/applications/${id(applicationId)}`),
        approve: (applicationId: string, input: { typeId: string; terms?: TermsInput; message?: string }) => post<Application>(`/api/admin/applications/${id(applicationId)}/approve`, input),
        decline: (applicationId: string, input: { message?: string; tell: boolean }) => post<Application>(`/api/admin/applications/${id(applicationId)}/decline`, input),
        /** Asks the applicant a question before deciding. */
        ask: (applicationId: string, message: string) => post<Application>(`/api/admin/applications/${id(applicationId)}/ask`, { message }),
        /** Sets the importance by hand, 0 to 100; null gives it back to the rules. */
        priority: (applicationId: string, priority: number | null) => post<Application>(`/api/admin/applications/${id(applicationId)}/priority`, { priority }),
        note: (applicationId: string, note: string) => post<Application>(`/api/admin/applications/${id(applicationId)}/note`, { note }),
        /** Asks the AI to read this request. */
        assess: (applicationId: string) => post<Application>(`/api/admin/applications/${id(applicationId)}/assess`),
        remove: (applicationId: string) => del<{ ok: true }>(`/api/admin/applications/${id(applicationId)}`),
      },

      types: {
        list: () => get<LicenseType[]>("/api/admin/license-types"),
        create: (input: TypeInput) => post<LicenseType>("/api/admin/license-types", input),
        update: (typeId: string, input: TypeInput) => put<LicenseType>(`/api/admin/license-types/${id(typeId)}`, input),
        /** Deletes the type, or archives it when licenses of it exist. */
        remove: (typeId: string) => del<{ archived: boolean }>(`/api/admin/license-types/${id(typeId)}`),
      },

      licenses: {
        list: () => get<License[]>("/api/admin/licenses"),
        get: (licenseId: string) => get<{ license: License; devices: Device[]; history: LogEntry[] }>(`/api/admin/licenses/${id(licenseId)}`),
        /** Issues to an address, or as keys. The keys come back once, here, and are never shown again. */
        issue: async (input: IssueInput) => {
          // The server issues a few keys per request, so that no request costs more than it is allowed: more are asked for in turns.
          const each = LIMITS.keysPerRequest;
          if (input.mode !== "key" || (input.count ?? 1) <= each) return post<{ licenses: License[]; keys: string[] }>("/api/admin/licenses", input);
          const out: { licenses: License[]; keys: string[] } = { licenses: [], keys: [] };
          for (let left = Math.min(input.count ?? 1, LIMITS.keys); left > 0; left -= each) {
            try {
              const part = await post<{ licenses: License[]; keys: string[] }>("/api/admin/licenses", { ...input, count: Math.min(left, each) });
              out.licenses.push(...part.licenses);
              out.keys.push(...part.keys);
            } catch (e) {
              // Keys are shown once. Those already issued must reach the owner even if a later turn fails: fewer come back than were asked for.
              if (!out.keys.length) throw e;
              break;
            }
          }
          return out;
        },
        edit: (licenseId: string, input: { terms?: Partial<LicenseTerms>; note?: string; holderName?: string; holderCompany?: string }) => put<License>(`/api/admin/licenses/${id(licenseId)}`, input),
        /** More days, a new end date (ISO), or `until: null` for no end. */
        extend: (licenseId: string, input: { days?: number; until?: string | null; notify?: boolean }) => post<License>(`/api/admin/licenses/${id(licenseId)}/extend`, input),
        suspend: (licenseId: string, input: EndInput = {}) => post<License>(`/api/admin/licenses/${id(licenseId)}/suspend`, input),
        resume: (licenseId: string) => post<License>(`/api/admin/licenses/${id(licenseId)}/resume`),
        revoke: (licenseId: string, input: EndInput = {}) => post<License>(`/api/admin/licenses/${id(licenseId)}/revoke`, input),
        remind: (licenseId: string) => post<{ sent: boolean }>(`/api/admin/licenses/${id(licenseId)}/remind`),
        /** Signs one device out, or all of them when no device is named. */
        endDevices: (licenseId: string, deviceId?: string) => post<{ ended: number }>(`/api/admin/licenses/${id(licenseId)}/devices/end`, { deviceId }),
      },

      people: {
        list: () => get<Person[]>("/api/admin/people"),
        update: (personId: string, input: { note?: string; blocked?: boolean }) => put<Person>(`/api/admin/people/${id(personId)}`, input),
        erase: (personId: string) => del<{ ok: true }>(`/api/admin/people/${id(personId)}`),
        /** Their visits and how long they spent reading each document. */
        activity: (personId: string) => get<PersonActivity>(`/api/admin/people/${id(personId)}/activity`),
      },

      documents: {
        list: () => get<{ documents: AdminDocument[]; folders: RoomFolder[] }>("/api/admin/documents"),
        /** Every copy guests downloaded, with its number, newest first. */
        downloads: () => get<{ downloads: DownloadedCopy[] }>("/api/admin/downloads"),
        syncFolders: (folders: RoomFolder[]) => put<{ folders: RoomFolder[] }>("/api/admin/folders", { folders }),
        /** Publishes a document or changes how it is filed. When `needsContent` comes back true, `store` must follow. */
        publish: (documentId: string, input: PublishInput) => put<{ document: RoomDocument; needsContent: boolean }>(`/api/admin/documents/${id(documentId)}`, input),
        store: async (documentId: string, blob: Blob) => {
          let response: Response;
          try {
            response = await send("PUT", `/api/admin/documents/${id(documentId)}/content`, { blob });
          } catch {
            throw new AccessError(0, "network");
          }
          return read<{ stored: true }>(response);
        },
        unpublish: (documentId: string) => del<{ ok: true }>(`/api/admin/documents/${id(documentId)}`),
        /** Gives the PDF saved from a Word document: guests who download it receive this one, with their name on every page. */
        attachPdf: async (documentId: string, blob: Blob, sha256: string) => {
          let response: Response;
          try {
            response = await send("PUT", `/api/admin/documents/${id(documentId)}/pdf?sha256=${encodeURIComponent(sha256)}`, { blob });
          } catch {
            throw new AccessError(0, "network");
          }
          return read<{ pdfVersion: { size: number; at: string } }>(response);
        },
        removePdf: (documentId: string) => del<{ ok: true }>(`/api/admin/documents/${id(documentId)}/pdf`),
        /** Guests' copies keep searchable text (true), or are burned into the page with a hidden mark (false). */
        setCopies: (documentId: string, searchable: boolean) => put<{ searchableCopies: boolean }>(`/api/admin/documents/${id(documentId)}/copies`, { searchable }),
      },

      questions: {
        list: () => get<RoomQuestion[]>("/api/admin/questions"),
        answer: (questionId: string, answer: string) => post<RoomQuestion[]>(`/api/admin/questions/${id(questionId)}/answer`, { answer }),
        close: (questionId: string) => post<RoomQuestion[]>(`/api/admin/questions/${id(questionId)}/close`),
      },

      log: {
        /** One page, newest first. `next` is what to pass as `before` for the page after. */
        list: (filter: { before?: number; group?: string; actor?: string; target?: string; limit?: number } = {}) => {
          const q = new URLSearchParams();
          for (const [k, v] of Object.entries(filter)) if (v !== undefined && v !== "" && v !== 0) q.set(k, String(v));
          return get<{ entries: LogEntry[]; next: number | null }>(`/api/admin/log${q.size ? `?${q}` : ""}`);
        },
        /** Checks one stretch of the chain. While `next` is not null, call again with `after: next`. */
        verify: (after = 0) => post<{ ok: boolean; checked: number; next: number | null; brokenAt: number | null }>("/api/admin/log/verify", { after }),
      },

      mail: { list: () => get<MailItem[]>("/api/admin/mail") },
      settings: { get: () => get<AccessSettings>("/api/admin/settings"), put: (settings: AccessSettings) => put<AccessSettings>("/api/admin/settings", settings) },

      security: {
        get: () => get<OwnerSecurity>("/api/admin/security"),
        totpDisable: (code: string) => post<OwnerSecurity>("/api/admin/security/totp/disable", { code }),
        /** Signs out one of the owner's other devices, or all of them. */
        endDevices: (deviceId?: string) => post<OwnerSecurity>("/api/admin/security/devices/end", { deviceId }),
      },
    },
  };
}

export type AccessApi = ReturnType<typeof createClient>;

/** Sends over the network, to a server at the same address as the page. */
export function remoteSend(base = ""): Send {
  return (method, path, options) => {
    // On every request, reads included: a document is only handed to a request that carries it.
    const headers: Record<string, string> = { [CSRF_HEADER]: "1" };
    let body: BodyInit | undefined;
    if (options?.blob) {
      body = options.blob;
      headers[SIZE_HEADER] = String(options.blob.size);
    } else if (options?.json !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(options.json);
    }
    return fetch(`${base}${path}`, { method, headers, body, credentials: "same-origin", cache: "no-store", ...(options?.keepalive && { keepalive: true }) });
  };
}
