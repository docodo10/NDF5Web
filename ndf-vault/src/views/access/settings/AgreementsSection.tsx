"use client";

import clsx from "clsx";
import { memo } from "react";
import type { AccessSettings } from "@/access/contract";
import { Banner, BiField } from "@/components/access/kit";
import { INPUT } from "@/components/dialog-kit";
import { Button } from "@/components/ui";
import { t } from "@/lib/i18n";
import { SAMPLE_VERSION } from "@/server/settings";
import { MAX, same } from "./model";
import { Box, fieldId, Group, Line, Panel, Stack } from "./parts";

type Agreements = AccessSettings["agreements"];
type Kind = keyof Agreements;

/** Today, as a version name: "2026-11-28", by this device's calendar. */
function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/**
 * The two texts a guest may have to accept. The owner writes them; nothing
 * here proposes any wording.
 */
export const AgreementsSection = memo(function AgreementsSection({ value, saved, onChange }: { value: Agreements; saved: Agreements; onChange: (next: Agreements) => void }) {
  return (
    <Group
      id="agreements"
      title={t("Ententes", "Agreements")}
      lead={t(
        "Les deux textes qu’un invité peut avoir à accepter avant de voir quoi que ce soit. Chaque type de licence dit lesquels il exige. Vous les rédigez ; rien n’est proposé à votre place.",
        "The two texts a guest may have to accept before seeing anything. Each license type says which ones it requires. You write them; nothing is proposed in your place.",
      )}
    >
      <One kind="terms" value={value.terms} saved={saved.terms} onChange={(terms) => onChange({ ...value, terms })} />
      <One kind="nda" value={value.nda} saved={saved.nda} onChange={(nda) => onChange({ ...value, nda })} />
    </Group>
  );
});

function One({ kind, value, saved, onChange }: { kind: Kind; value: Agreements[Kind]; saved: Agreements[Kind]; onChange: (next: Agreements[Kind]) => void }) {
  const base = `agreements.${kind}`;
  const sample = value.version.trim() === SAMPLE_VERSION;
  const versionChanged = value.version.trim() !== saved.version;
  const textChanged = !same(value.text, saved.text) || !same(value.title, saved.title);
  const version = t("Version", "Version");
  return (
    <Panel
      id={`settings-agreements-${kind}`}
      title={kind === "terms" ? t("Conditions d’accès", "Terms of access") : t("Entente de confidentialité", "Confidentiality agreement")}
      description={
        kind === "terms"
          ? t("Ce qu’un invité accepte en entrant, quand sa licence le demande.", "What a guest accepts on the way in, when their license asks for it.")
          : t("Acceptée en plus des conditions, quand la licence l’exige : d’ordinaire celles qui ouvrent les documents d’affaires.", "Accepted on top of the terms when the license requires it: usually the ones that open the business documents.")
      }
    >
      {sample && (
        <div data-sample={kind}>
          <Banner
            tone="warn"
            title={t("Ce texte est encore l’exemple", "This is still the sample text")}
            action={
              <Button size="sm" onClick={() => onChange({ ...value, version: today() })}>
                {t("Lui donner la date d’aujourd’hui comme version", "Use today’s date as its version")}
              </Button>
            }
          >
            {t(
              "Il doit être remplacé avant d’inviter qui que ce soit : en attendant, c’est lui que les invités lisent et acceptent. Écrivez votre texte, puis donnez-lui une version à lui ; tant qu’elle s’appelle « sample », la vue d’ensemble le compte comme non rédigé.",
              "It must be replaced before anyone is invited: until then it is what guests read and accept. Write your text, then give it a version of its own; as long as the version is called “sample”, the overview counts it as not written.",
            )}
          </Banner>
        </div>
      )}
      <Box>
        <Line
          path={`${base}.version`}
          htmlFor={fieldId(`${base}.version`)}
          label={version}
          hint={t(
            "Le nom de cette rédaction, par exemple sa date. Chaque invité accepte une version : changez ce nom, et tous ceux dont la licence exige ce texte devront l’accepter de nouveau avant de voir quoi que ce soit.",
            "A name for this wording, such as its date. Each guest accepts one version: change this name, and everyone whose license requires this text has to accept it again before seeing anything more.",
          )}
        >
          <input id={fieldId(`${base}.version`)} value={value.version} onChange={(e) => onChange({ ...value, version: e.target.value })} maxLength={MAX.version} autoCorrect="off" spellCheck={false} className={clsx(INPUT, "!w-40")} />
        </Line>
        <Stack path={`${base}.title`}>
          <BiField id={fieldId(`${base}.title`)} label={t("Titre", "Title")} value={value.title} onChange={(title) => onChange({ ...value, title })} maxLength={MAX.agreementTitle} />
        </Stack>
        <Stack path={`${base}.text`}>
          <BiField id={fieldId(`${base}.text`)} label={t("Texte", "Text")} hint={t("Affiché tel quel aux invités, sauts de ligne compris.", "Shown to guests as it is written, line breaks included.")} value={value.text} onChange={(text) => onChange({ ...value, text })} rows={9} maxLength={MAX.agreementText} />
        </Stack>
      </Box>
      {versionChanged && !sample && (
        <div data-version-note={kind}>
          <Banner tone="info">
            {t(
              `La version passe de « ${saved.version} » à « ${value.version.trim()} ». Une fois enregistrée, chaque invité dont la licence exige ce texte devra l’accepter de nouveau.`,
              `The version goes from “${saved.version}” to “${value.version.trim()}”. Once saved, every guest whose license requires this text will have to accept it again.`,
            )}
          </Banner>
        </div>
      )}
      {textChanged && !versionChanged && !sample && (
        <div data-version-note={kind}>
          <Banner tone="info">
            {t(
              "Vous avez changé le texte sans changer sa version : les personnes qui l’ont déjà accepté ne seront pas consultées de nouveau. Si le changement les concerne, changez aussi la version.",
              "You changed the text without changing its version: people who already accepted it will not be asked again. If the change matters to them, change the version too.",
            )}
          </Banner>
        </div>
      )}
    </Panel>
  );
}
