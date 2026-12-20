"use client";

/**
 * People: everyone the room knows, whether they asked for access or hold a
 * license, with what they did there. Opening one shows the owner's private
 * note and the two serious things that can be done to a person: blocking
 * and erasing (see `records/PersonDialog`).
 */
import { ChevronRight, Users } from "lucide-react";
import { useMemo, useState } from "react";
import type { Person } from "@/access/contract";
import { Badge, licenseTone, When } from "@/components/access/kit";
import { SearchField } from "@/components/files/Explorer";
import { EmptyState } from "@/components/ui";
import { useLoad, useOwnerApi } from "@/lib/access/provider";
import { formatDay, levelLabel, LICENSE_STATUS, LICENSE_STATUS_HINT } from "@/lib/access/texts";
import { count } from "@/lib/format";
import { t } from "@/lib/i18n";
import { fold } from "@/lib/search";
import type { TabProps } from "./AccessView";
import { PersonDialog, personName } from "./records/PersonDialog";
import { LoadBlock, OwnerMark, Panel, PersonMark, TabIntro, TableFrame, TD, TH, Tick, TR, useFocusOnce } from "./records/parts";

export function PeopleTab({ go, focusId }: TabProps) {
  const api = useOwnerApi();
  const people = useLoad(() => api.admin.people.list(), []);
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  // Another tab sent the owner here for one person: their card opens on arrival.
  useFocusOnce(focusId, people.data, (list, id) => list.some((p) => p.id === id) && setOpenId(id));

  const open = people.data?.find((p) => p.id === openId) ?? null;
  const replace = (updated: Person) => people.set((people.data ?? []).map((p) => (p.id === updated.id ? updated : p)));

  return (
    <div data-people>
      <TabIntro
        title={t("Personnes", "People")}
        actions={<SearchField value={query} onChange={setQuery} placeholder={t("Nom, courriel ou société", "Name, email or company")} />}
      >
        {t(
          "Toutes les personnes que la salle connaît : celles qui ont demandé un accès et celles qui détiennent une licence. Ouvrez une fiche pour y laisser une note, bloquer la personne ou l’effacer.",
          "Everyone the room knows: the people who asked for access and the people who hold a license. Open someone to leave a note, block them or erase them.",
        )}
      </TabIntro>

      <LoadBlock state={people}>{(list) => <PeopleTable people={list} query={query} go={go} onOpen={setOpenId} />}</LoadBlock>

      {open && (
        <PersonDialog
          key={open.id}
          person={open}
          go={go}
          onClose={() => setOpenId(null)}
          onChanged={replace}
          onGone={() => {
            setOpenId(null);
            void people.reload();
          }}
        />
      )}
    </div>
  );
}

function PeopleTable({ people, query, go, onOpen }: { people: Person[]; query: string; go: TabProps["go"]; onOpen: (id: string) => void }) {
  const shown = useMemo(() => {
    const needle = fold(query.trim());
    if (!needle) return people;
    return people.filter((p) => fold(`${p.name} ${p.email} ${p.company} ${p.license?.number ?? ""}`).includes(needle));
  }, [people, query]);

  if (people.length === 0) {
    return (
      <Panel>
        <EmptyState icon={Users} title={t("Personne pour l’instant", "Nobody yet")} hint={t("Dès qu’une personne demande un accès ou reçoit une licence, elle apparaît ici.", "As soon as someone asks for access or is given a license, they appear here.")} />
      </Panel>
    );
  }
  if (shown.length === 0) {
    return (
      <Panel>
        <EmptyState icon={Users} title={t("Aucune personne ne correspond", "Nobody matches")} hint={t("Essayez un autre nom, une autre adresse ou une autre société.", "Try another name, address or company.")} />
      </Panel>
    );
  }

  return (
    <>
      <TableFrame label={t("Personnes", "People")}>
        <thead>
          <tr className="bg-subtle">
            <th scope="col" className={`${TH} pl-4`}>
              {t("Personne", "Person")}
            </th>
            <th scope="col" className={`${TH} hidden w-[148px] @min-[860px]:table-cell`}>
              {t("Société", "Company")}
            </th>
            <th scope="col" className={`${TH} hidden w-[220px] @min-[600px]:table-cell`}>
              {t("Licence", "License")}
            </th>
            <th scope="col" className={`${TH} hidden w-[112px] @min-[720px]:table-cell`}>
              {t("Dernière visite", "Last seen")}
            </th>
            <th scope="col" title={t("Documents ouverts", "Documents opened")} className={`${TH} hidden w-[72px] text-right @min-[960px]:table-cell`}>
              {t("Ouverts", "Opened")}
            </th>
            <th scope="col" title={t("Demandes d’accès faites", "Requests for access made")} className={`${TH} hidden w-[88px] text-right @min-[960px]:table-cell`}>
              {t("Demandes", "Requests")}
            </th>
            <th scope="col" title={t("Conditions d’accès et entente de confidentialité acceptées", "Terms of access and confidentiality agreement accepted")} className={`${TH} hidden w-[132px] pl-6 @min-[1080px]:table-cell`}>
              {t("A accepté", "Accepted")}
            </th>
            <th scope="col" className="w-10">
              <span className="sr-only">{t("Ouvrir", "Open")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {shown.map((p) => {
            const owner = p.role === "owner";
            const license = p.license;
            return (
              <tr key={p.id} data-person={p.id} data-email={p.email} data-blocked={p.blocked} data-role={p.role} onClick={() => onOpen(p.id)} className={`${TR} cursor-pointer hover:bg-subtle/70`}>
                <td className={`${TD} pl-4`}>
                  <div className="flex items-center gap-3">
                    <PersonMark id={p.id} name={p.name} email={p.email} />
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpen(p.id);
                          }}
                          className="min-w-0 truncate text-left text-[13.5px] font-medium text-ink underline-offset-2 hover:underline"
                        >
                          {personName(p)}
                        </button>
                        {owner && <OwnerMark />}
                        {p.blocked && <Badge tone="red">{t("Accès bloqué", "Blocked")}</Badge>}
                      </div>
                      {p.name && (
                        <p title={p.email} className="truncate text-[12.5px] text-neutral-500">
                          {p.email}
                        </p>
                      )}
                      {/* On a narrow screen the columns are gone: what matters most of them is said here. */}
                      {!owner && (
                        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-neutral-500 @min-[600px]:hidden">
                          {license ? (
                            <>
                              <Badge tone={licenseTone(license.status)}>{LICENSE_STATUS[license.status]}</Badge>
                              <span>{levelLabel(license.level)}</span>
                            </>
                          ) : (
                            <span>{t("Sans licence", "No license")}</span>
                          )}
                        </p>
                      )}
                    </div>
                  </div>
                </td>
                <td className={`${TD} hidden truncate @min-[860px]:table-cell`}>{p.company || <span className="text-neutral-400">—</span>}</td>
                <td className={`${TD} hidden @min-[600px]:table-cell`}>
                  {owner ? (
                    <span className="text-neutral-400">—</span>
                  ) : license ? (
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <button
                          type="button"
                          data-person-license={license.id}
                          title={t("Ouvrir cette licence", "Open this license")}
                          onClick={(e) => {
                            e.stopPropagation();
                            go("licenses", license.id);
                          }}
                          className="whitespace-nowrap font-medium tabular-nums text-ink underline decoration-neutral-300 underline-offset-2 hover:decoration-ink"
                        >
                          {license.number}
                        </button>
                        <Badge tone={licenseTone(license.status)} title={LICENSE_STATUS_HINT[license.status]}>
                          {LICENSE_STATUS[license.status]}
                        </Badge>
                      </div>
                      <p className="mt-0.5 truncate text-[12px] text-neutral-500">{levelLabel(license.level)}</p>
                    </div>
                  ) : (
                    <span className="text-neutral-400">{t("Aucune", "None")}</span>
                  )}
                </td>
                <td className={`${TD} hidden @min-[720px]:table-cell`}>{p.lastSeenAt ? <When iso={p.lastSeenAt} /> : <span className="text-neutral-400">{t("Jamais", "Never")}</span>}</td>
                <td className={`${TD} hidden text-right tabular-nums @min-[960px]:table-cell`}>{owner ? <span className="text-neutral-400">—</span> : p.opens}</td>
                <td className={`${TD} hidden text-right tabular-nums @min-[960px]:table-cell`}>{owner ? <span className="text-neutral-400">—</span> : p.applications}</td>
                <td className={`${TD} hidden pl-6 @min-[1080px]:table-cell`}>
                  {owner ? (
                    <span className="text-neutral-400">—</span>
                  ) : (
                    <span className="flex flex-col gap-0.5">
                      <Tick
                        on={Boolean(p.termsAcceptedAt)}
                        label={t("Conditions", "Terms")}
                        title={p.termsAcceptedAt ? t(`Conditions d’accès acceptées le ${formatDay(p.termsAcceptedAt)}`, `Terms of access accepted ${formatDay(p.termsAcceptedAt)}`) : t("Conditions d’accès pas acceptées", "Terms of access not accepted")}
                      />
                      <Tick
                        on={Boolean(p.ndaAcceptedAt)}
                        label={t("Entente", "Agreement")}
                        title={p.ndaAcceptedAt ? t(`Entente de confidentialité acceptée le ${formatDay(p.ndaAcceptedAt)}`, `Confidentiality agreement accepted ${formatDay(p.ndaAcceptedAt)}`) : t("Entente de confidentialité pas acceptée", "Confidentiality agreement not accepted")}
                      />
                    </span>
                  )}
                </td>
                <td className="w-10 pr-3 text-right align-middle">
                  <ChevronRight aria-hidden className="ml-auto size-4 text-neutral-300" strokeWidth={1.75} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </TableFrame>
      <p className="mt-3 text-[12.5px] text-neutral-500" data-people-count>
        {shown.length === people.length ? t(count(people.length, "personne"), count(people.length, "person", "people")) : t(`${shown.length} sur ${count(people.length, "personne")}`, `${shown.length} of ${count(people.length, "person", "people")}`)}
      </p>
    </>
  );
}
