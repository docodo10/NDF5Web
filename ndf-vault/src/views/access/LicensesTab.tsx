"use client";

/**
 * Licenses and their types. A license is the one thing that lets a person
 * into the room: this tab lists them, opens one to change it, and issues new
 * ones, to an address or as keys. Types are the models they are issued from.
 */
import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { LoadState } from "@/components/access/kit";
import { Button, TextTabs } from "@/components/ui";
import { useLoad, useOwnerApi } from "@/lib/access/provider";
import { t } from "@/lib/i18n";
import { useVault } from "@/lib/store";
import type { TabProps } from "./AccessView";
import { IssueDialog, KeysDialog } from "./licenses/IssueDialog";
import { forgetSoon, heldKeys, holdKeys, keepWhileShown, releaseKeys, type IssuedKeys } from "./licenses/keys-once";
import { LicenseDetail } from "./licenses/LicenseDetail";
import { LicenseList } from "./licenses/LicenseList";
import { TAP, toldSuffix, useMailDelivery } from "./licenses/parts";
import { TypesView } from "./licenses/TypesView";

type View = "licenses" | "types";

export function LicensesTab({ go, focusId }: TabProps) {
  const api = useOwnerApi();
  const { notify } = useVault();
  const delivery = useMailDelivery();
  const licenses = useLoad(() => api.admin.licenses.list(), []);
  const types = useLoad(() => api.admin.types.list(), []);
  // Only for what it suggests (the type offered first, whether keys are accepted): the screens work without it.
  const settings = useLoad(() => api.admin.settings.get(), []);
  const [view, setView] = useState<View>("licenses");
  const [openId, setOpenId] = useState(focusId);
  const [issuing, setIssuing] = useState(false);
  const [creatingType, setCreatingType] = useState(false);
  // Keys created and not yet confirmed as kept survive a trip to another tab: see `keys-once`.
  const [keys, setKeys] = useState<IssuedKeys | null>(() => heldKeys(api));

  useEffect(() => {
    keepWhileShown();
    return forgetSoon;
  }, []);
  // Another screen may send the owner here for one license while this tab is already showing.
  useEffect(() => {
    if (focusId) setOpenId(focusId);
  }, [focusId]);

  const offered = types.data?.filter((type) => !type.archived);

  return (
    <div data-licenses-tab data-licenses-view={openId ? "license" : view} className={TAP}>
      {openId ? (
        <LicenseDetail key={openId} id={openId} delivery={delivery} go={go} onBack={() => setOpenId("")} onChanged={() => void licenses.reload()} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
            <TextTabs
              label={t("Licences ou types de licence", "Licenses or license types")}
              value={view}
              onChange={setView}
              items={[
                { id: "licenses", label: t("Licences", "Licenses"), count: licenses.data?.length },
                { id: "types", label: t("Types", "Types"), count: types.data?.length },
              ]}
            />
            {view === "licenses" ? (
              <Button variant="primary" icon={Plus} disabled={!offered} onClick={() => setIssuing(true)} data-action="issue">
                {t("Émettre une licence", "Issue a license")}
              </Button>
            ) : (
              <Button variant="primary" icon={Plus} disabled={!types.data} onClick={() => setCreatingType(true)} data-action="type-new">
                {t("Nouveau type", "New type")}
              </Button>
            )}
          </div>
          <p className="mt-3 max-w-[76ch] text-[13px] leading-[19px] text-neutral-500" data-licenses-intro>
            {view === "licenses"
              ? t("Une licence est ce qui laisse entrer une personne : elle dit jusqu’où elle voit, et jusqu’à quand.", "A license is what lets one person in: it says how far they can see, and until when.")
              : t(
                  "Un type est un modèle pour les prochaines licences. Le modifier ou le supprimer ne change rien aux licences déjà émises : chacune garde ce qu’elle avait.",
                  "A type is a model for the next licenses. Changing or deleting one does not change the licenses already issued: each keeps what it had.",
                )}
          </p>
          <div className="mt-5">
            {view === "licenses" ? (
              <LoadState state={licenses}>{(list) => <LicenseList licenses={list} onOpen={setOpenId} />}</LoadState>
            ) : (
              <LoadState state={types}>
                {(list) => (
                  <TypesView
                    types={list}
                    licenses={licenses.data}
                    settings={settings.data}
                    creating={creatingType}
                    onCreatingDone={() => setCreatingType(false)}
                    onChanged={() => {
                      void types.reload();
                      // Deleting a type can leave a setting pointing at nothing: what is shown about that must be current.
                      void settings.reload();
                    }}
                  />
                )}
              </LoadState>
            )}
          </div>
        </>
      )}

      {issuing && offered && (
        <IssueDialog
          types={offered}
          settings={settings.data}
          delivery={delivery}
          go={go}
          onClose={() => setIssuing(false)}
          onIssued={(license, told) => {
            setIssuing(false);
            notify(t(`Licence ${license.number} émise pour ${license.email}.`, `License ${license.number} issued to ${license.email}.`) + (told ? toldSuffix(delivery) : ""));
            void licenses.reload();
          }}
          onKeys={(issued) => {
            holdKeys(api, issued);
            setKeys(issued);
            setIssuing(false);
            void licenses.reload();
          }}
        />
      )}
      {keys && (
        <KeysDialog
          issued={keys}
          onDone={() => {
            releaseKeys();
            setKeys(null);
            notify(keys.items.length > 1 ? t(`${keys.items.length} licences créées sous forme de clés.`, `${keys.items.length} licenses created as keys.`) : t("Une licence créée sous forme de clé.", "One license created as a key."));
          }}
        />
      )}
    </div>
  );
}
