"use client";

import clsx from "clsx";
import { Plus, Sparkles, X } from "lucide-react";
import { memo, useContext, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from "react";
import type { AccessSettings, Band, InvitationCode, LicenseType } from "@/access/contract";
import { Badge, Banner, bandTone, FieldError, PriorityMeter } from "@/components/access/kit";
import { INPUT } from "@/components/dialog-kit";
import { Button } from "@/components/ui";
import type { Loaded } from "@/lib/access/provider";
import { BAND, errorText, fieldProblem, say, SCORE_FLAG, SCORE_RULE } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import { aged, bandOf, scoreApplication } from "@/server/priority";
import { MAX, newId } from "./model";
import { Aside, Box, Field, fieldId, Group, InkBadge, Jump, Line, NumberField, Panel, ProblemsContext, RowActions, Select, signed, Stack, Switch, Unit, useFocusOnceDrawn, useProblem, useRemovable } from "./parts";

type Rules = AccessSettings["priority"];

const points = () => t("points", "points");

/** How the queue is ordered: the rules that give each request its points, shown as the sum they are. */
export const ImportanceSection = memo(function ImportanceSection({ value, onChange, settings, types, jumpTo }: { value: Rules; onChange: (next: Rules) => void; settings: AccessSettings; types: Loaded<LicenseType[]>; jumpTo: (id: string) => void }) {
  const set = <K extends keyof Rules>(key: K, next: Rules[K]) => onChange({ ...value, [key]: next });
  const { fields, categories } = settings.form;
  const categoryPoints = categories.map((c) => c.points);
  const codePoints = value.invitations.filter((i) => i.active).map((i) => i.points);
  const span = (list: number[]) => (Math.min(...list) === Math.max(...list) ? signed(list[0]) : t(`de ${signed(Math.min(...list))} à ${signed(Math.max(...list))}`, `${signed(Math.min(...list))} to ${signed(Math.max(...list))}`));
  // The server gives one remark, "out of bounds", both for a threshold outside 0 to 99 and for "low" set above "high". Here the screen can tell which.
  const crossed = value.lowBelow > value.highFrom && value.lowBelow >= 0 && value.lowBelow <= 99;

  /** One term of the sum that is set here: its name, what earns it, and its points. */
  const term = (key: "base" | "vipPoints" | "businessEmailPoints" | "freeEmailPoints" | "disposableEmailPoints" | "referralPoints" | "completePoints", label: string, hint: ReactNode, min = -100) => {
    const path = `priority.${key}`;
    return (
      <Line path={path} range={[min, 100]} htmlFor={fieldId(path)} label={label} hint={hint}>
        <NumberField id={fieldId(path)} label={label} value={value[key]} onChange={(n) => set(key, n)} min={min} max={100} step={5} />
        <Unit>{points()}</Unit>
      </Line>
    );
  };
  /** One term that is set somewhere else, or not at all: shown so that the sum is whole. */
  const fixed = (label: string, hint: ReactNode, amount: string) => (
    <Line label={label} hint={hint}>
      <span className="text-[13px] font-medium tabular-nums text-neutral-700">{amount}</span>
    </Line>
  );

  return (
    <Group
      id="importance"
      title={t("Importance", "Importance")}
      lead={t(
        "Ce qui ordonne la file d’attente : chaque demande reçoit des points, et celle qui en a le plus passe en premier. Les règles ci-dessous sont toute l’addition.",
        "What orders the queue: each request gets points, and the one with the most comes first. The rules below are the whole sum.",
      )}
    >
      <Panel
        title={t("L’addition", "The sum")}
        description={t(
          "Toute demande part du même nombre de points, puis en gagne ou en perd selon ce qu’elle dit. Le total, de 0 à 100, est son importance.",
          "Every request starts with the same points, then gains or loses some for what it says. The total, from 0 to 100, is its importance.",
        )}
      >
        <Box>
          {term("base", SCORE_RULE.base, t("Là où toute demande commence.", "Where every request starts."), 0)}
          {fixed(
            SCORE_RULE.category,
            <>
              {!categories.length
                ? t("Aucune catégorie n’existe pour le moment. ", "No category exists at the moment. ")
                : fields.category === "hidden"
                  ? t("Le formulaire ne demande pas la catégorie en ce moment : aucune demande ne reçoit ces points. ", "The form does not ask for the category right now: no request gets these points. ")
                  : t("Les points de la catégorie choisie par le demandeur. ", "The points of the category the applicant picked. ")}
              <Jump onClick={() => jumpTo("settings-form-categories")}>{t("Régler les catégories", "Set the categories")}</Jump>
            </>,
            categoryPoints.length ? span(categoryPoints) : "0",
          )}
          {term(
            "vipPoints",
            SCORE_RULE.vipDomain,
            <>
              {t("Pour une adresse d’un des domaines que vous listez plus bas. Ces points remplacent ceux de l’adresse d’entreprise. ", "For an address at one of the domains you list further down. These points take the place of the company-address ones. ")}
              <Jump onClick={() => jumpTo("settings-importance-domains")}>{t("Régler les domaines", "Set the domains")}</Jump>
            </>,
          )}
          {term("businessEmailPoints", SCORE_RULE.businessEmail, t("Pour toute autre adresse qui n’est ni d’un service gratuit ni jetable.", "For any other address that is neither at a free service nor a throwaway."))}
          {term("freeEmailPoints", SCORE_RULE.freeEmail, t("Comme gmail.com ou outlook.com : l’adresse ne dit rien de la personne qui écrit.", "Such as gmail.com or outlook.com: the address says nothing about who is writing."))}
          {term("disposableEmailPoints", SCORE_RULE.disposableEmail, t("Pour une adresse faite pour être jetée après usage. La demande est aussi signalée.", "For an address made to be thrown away after use. The request is flagged as well."))}
          {term(
            "referralPoints",
            SCORE_RULE.referral,
            fields.referral === "hidden" ? t("Le formulaire ne demande pas de recommandation en ce moment : aucune demande ne reçoit ces points.", "The form does not ask for a referral right now: no request gets these points.") : t("Quand le demandeur indique qui l’envoie.", "When the applicant says who sent them."),
          )}
          {term(
            "completePoints",
            SCORE_RULE.complete,
            fields.company === "hidden" || fields.title === "hidden" || fields.message === "hidden"
              ? t("Une demande est complète avec une société, un titre et un message d’au moins 80 caractères. Le formulaire ne les demande pas tous en ce moment : aucune demande ne reçoit ces points.", "A request is complete with a company, a title and a message of at least 80 characters. The form does not ask for all three right now: no request gets these points.")
              : t("Quand la demande donne une société, un titre et un message d’au moins 80 caractères.", "When the request gives a company, a title and a message of at least 80 characters."),
          )}
          {fixed(
            SCORE_RULE.invitation,
            <>
              {t("Les points du code que le demandeur a tapé, s’il est actif. ", "The points of the code the applicant typed, if it is active. ")}
              <Jump onClick={() => jumpTo("settings-importance-codes")}>{t("Régler les codes", "Set the codes")}</Jump>
            </>,
            codePoints.length ? span(codePoints) : "0",
          )}
          {fixed(SCORE_RULE.declinedBefore, t("Quand une demande précédente de la même adresse a été refusée. Ce nombre est fixe.", "When an earlier request from the same address was declined. This number is fixed."), signed(-15))}
          <Line
            path="priority.agingPerDay"
            range={[0, 20]}
            htmlFor={fieldId("priority.agingPerDay")}
            label={SCORE_RULE.waiting}
            hint={t("Ce qu’une demande gagne à chaque jour d’attente, pour qu’aucune ne soit oubliée. À 0, attendre ne change rien.", "What a request gains for each day it waits, so that none is forgotten. At 0, waiting changes nothing.")}
          >
            <Unit>{t("chaque jour", "each day")}</Unit>
            <NumberField id={fieldId("priority.agingPerDay")} label={SCORE_RULE.waiting} value={value.agingPerDay} onChange={(n) => set("agingPerDay", n)} min={0} max={20} />
            <Unit>{points()}</Unit>
          </Line>
          <Line
            path="priority.agingMax"
            range={[0, 100]}
            htmlFor={fieldId("priority.agingMax")}
            label={t("Jours d’attente, au plus", "Days waiting, at most")}
            hint={t("Le plus qu’une demande puisse gagner en attendant.", "The most a request can gain by waiting.")}
          >
            <NumberField id={fieldId("priority.agingMax")} label={t("Jours d’attente, au plus", "Days waiting, at most")} value={value.agingMax} onChange={(n) => set("agingMax", n)} min={0} max={100} step={5} />
            <Unit>{points()}</Unit>
          </Line>
          {fixed(
            SCORE_RULE.ai,
            <>
              {t("Quand l’IA a lu une demande, sa lecture déplace le total, dans la mesure que vous permettez. ", "When the AI has read a request, its reading moves the total, as far as you allow. ")}
              <Jump onClick={() => jumpTo("settings-ai")}>{t("Régler l’IA", "Set the AI")}</Jump>
            </>,
            settings.ai.weight > 0 ? t(`poids de ${settings.ai.weight} %`, `weight of ${settings.ai.weight}%`) : t("aucun effet", "no effect"),
          )}
          <Aside>
            {t(
              "Le total est ramené entre 0 et 100. Une demande venue d’un domaine exclu reste à 0, quoi qu’elle dise par ailleurs.",
              "The total is kept between 0 and 100. A request from a shut-out domain stays at 0, whatever else it says.",
            )}
          </Aside>
          <Aside>
            {t(
              "Les nouvelles règles valent pour les demandes qui arrivent après l’enregistrement. Les demandes déjà en attente gardent leurs points ; seuls leurs jours d’attente et les deux seuils ci-dessous suivent les réglages du moment.",
              "New rules apply to the requests that arrive after you save. Requests already waiting keep their points; only their days of waiting and the two thresholds below follow the settings of the moment.",
            )}
          </Aside>
        </Box>
      </Panel>

      <Panel
        id="settings-importance-domains"
        title={t("Domaines", "Domains")}
        description={t("Un domaine est ce qui suit le @ dans une adresse courriel. Un domaine listé vaut aussi pour ses sous-domaines.", "A domain is what follows the @ in an email address. A listed domain also covers its subdomains.")}
      >
        <Box>
          <Domains
            path="priority.vipDomains"
            label={t("Domaines prioritaires", "Priority domains")}
            hint={t("Les sociétés dont les demandes doivent passer devant.", "The companies whose requests should come first.")}
            value={value.vipDomains}
            onChange={(next) => set("vipDomains", next)}
          />
          <Domains
            path="priority.blockedDomains"
            label={t("Domaines exclus", "Shut-out domains")}
            hint={t("Leurs demandes sont signalées et gardées à 0. Elles vous parviennent quand même : rien n’est refusé automatiquement.", "Their requests are flagged and held at 0. They still reach you: nothing is declined automatically.")}
            value={value.blockedDomains}
            onChange={(next) => set("blockedDomains", next)}
          />
        </Box>
      </Panel>

      <Panel
        title={t("Prioritaire, normale, basse", "High, normal, low")}
        description={t(
          "Selon son total, une demande porte une de ces trois marques dans la file. Vous pouvez aussi n’être prévenu par courriel que des demandes prioritaires.",
          "Depending on its total, a request wears one of these three marks in the queue. You can also choose to be emailed about the high ones only.",
        )}
      >
        <Box>
          <Line
            path="priority.highFrom"
            range={[1, 100]}
            htmlFor={fieldId("priority.highFrom")}
            label={t(`« ${BAND.high} » à partir de`, `“${BAND.high}” starts at`)}
            hint={t("Avec au moins ce total, une demande est prioritaire.", "With at least this total, a request is high.")}
          >
            <NumberField id={fieldId("priority.highFrom")} label={t(`« ${BAND.high} » à partir de`, `“${BAND.high}” starts at`)} value={value.highFrom} onChange={(n) => set("highFrom", n)} min={1} max={100} step={5} />
            <Unit>{points()}</Unit>
          </Line>
          <Line
            path="priority.lowBelow"
            range={[0, 99]}
            words={crossed ? t(`« ${BAND.low} » ne peut pas monter plus haut que le début de « ${BAND.high} ».`, `“${BAND.low}” cannot reach above where “${BAND.high}” starts.`) : undefined}
            htmlFor={fieldId("priority.lowBelow")}
            label={t(`« ${BAND.low} » en dessous de`, `“${BAND.low}” is below`)}
            hint={t("Avec un total inférieur, une demande est basse.", "With a smaller total, a request is low.")}
          >
            <NumberField id={fieldId("priority.lowBelow")} label={t(`« ${BAND.low} » en dessous de`, `“${BAND.low}” is below`)} value={value.lowBelow} onChange={(n) => set("lowBelow", n)} min={0} max={99} step={5} />
            <Unit>{points()}</Unit>
          </Line>
          <Bands low={value.lowBelow} high={value.highFrom} />
        </Box>
      </Panel>

      <Panel
        title={t("Essayez", "Try it")}
        description={t("Décrivez une demande et voyez ce que vos règles en font, telles qu’elles sont sur cette page, enregistrées ou non.", "Describe a request and see what your rules make of it, as they stand on this page, saved or not.")}
      >
        <Example settings={settings} />
      </Panel>

      <Invitations value={value.invitations} onChange={(next) => set("invitations", next)} types={types} />
    </Group>
  );
});

/* ------------------------------------------------------------------ Domains */

/** What was typed, brought to a bare domain: an address gives its domain, a web address its host. Whether it is one is for the server to say. */
const bareDomain = (raw: string) =>
  raw
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
    .replace(/^.*@/, "")
    .replace(/[/?#].*$/, "")
    .replace(/^www\./, "")
    .replace(/\.$/, "");

function Domains({ path, label, hint, value, onChange }: { path: string; label: string; hint: string; value: string[]; onChange: (next: string[]) => void }) {
  const problems = useContext(ProblemsContext);
  const whole = useProblem(path);
  const [typing, setTyping] = useState("");
  const add = (raw: string) => {
    const next = [...value];
    for (const domain of raw.split(/[\s,;]+/).map(bareDomain)) if (domain && !next.includes(domain)) next.push(domain);
    setTyping("");
    if (next.length !== value.length) onChange(next);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === "," || e.key === ";" || (e.key === " " && typing.trim())) {
      e.preventDefault();
      add(typing);
    } else if (e.key === "Backspace" && !typing && value.length) onChange(value.slice(0, -1));
  };
  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text");
    // Several at once, one per line or separated by commas: each becomes its own entry.
    if (!/[\s,;]/.test(text.trim())) return;
    e.preventDefault();
    add(`${typing} ${text}`);
  };
  const refused = value.map((domain, i) => ({ domain, problem: problems.at(`${path}.${i}`) })).filter((x) => x.problem);
  return (
    <Stack label={label} htmlFor={fieldId(path)} hint={hint}>
      <div data-field={path} data-invalid={whole ? "true" : undefined}>
        {value.length > 0 && (
          <ul className="mb-2 flex flex-wrap gap-1.5" aria-label={label}>
            {value.map((domain, i) => {
              const bad = Boolean(problems.at(`${path}.${i}`));
              return (
                <li key={domain} data-field={`${path}.${i}`} data-invalid={bad ? "true" : undefined} className={clsx("inline-flex h-8 max-w-full items-center rounded-lg border pl-2.5 pr-0.5 text-[12.5px] font-medium", bad ? "border-red-300 bg-red-50 text-red-700" : "border-line bg-white text-neutral-700")}>
                  <span className="truncate">{domain}</span>
                  <button
                    type="button"
                    aria-label={t(`Retirer ${domain}`, `Remove ${domain}`)}
                    onClick={() => onChange(value.filter((_, j) => j !== i))}
                    className="relative flex size-7 shrink-0 items-center justify-center rounded-md text-neutral-400 transition-colors duration-150 before:absolute before:-inset-1 before:content-[''] hover:text-ink"
                  >
                    <X className="size-3.5" strokeWidth={2} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex gap-2">
          <input
            id={fieldId(path)}
            value={typing}
            onChange={(e) => setTyping(e.target.value)}
            onKeyDown={onKey}
            onPaste={onPaste}
            // What was typed is not left behind when the owner goes on to something else, the Save button included.
            onBlur={() => typing.trim() && add(typing)}
            placeholder={t("exemple : studio.com", "example: studio.com")}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            inputMode="url"
            disabled={value.length >= MAX.domains}
            className={clsx(INPUT, "min-w-0 flex-1")}
          />
          <Button onClick={() => add(typing)} disabled={!typing.trim()}>
            {t("Ajouter", "Add")}
          </Button>
        </div>
        {refused.map(({ domain, problem }) => (
          <FieldError key={domain}>{`${domain} — ${fieldProblem(problem)}`}</FieldError>
        ))}
        <FieldError>{fieldProblem(whole)}</FieldError>
      </div>
    </Stack>
  );
}

/* -------------------------------------------------------------------- Bands */

/** The mark a request wears for its band, as in the queue. */
function BandMark({ band }: { band: Band }) {
  return band === "high" ? <InkBadge>{BAND.high}</InkBadge> : <Badge tone={bandTone(band)}>{BAND[band]}</Badge>;
}

/** The three bands drawn on the line from 0 to 100, as the two thresholds cut it. */
function Bands({ low, high }: { low: number; high: number }) {
  const within = (n: number) => Math.min(101, Math.max(0, n));
  const crossed = low > high;
  const spans: { band: Band; from: number; to: number; bar: string }[] = [
    { band: "low", from: 0, to: within(low) - 1, bar: "bg-neutral-300" },
    { band: "normal", from: within(low), to: within(high) - 1, bar: "bg-neutral-500" },
    { band: "high", from: within(high), to: 100, bar: "bg-ink" },
  ];
  const reach = (from: number, to: number) => (to < from ? t("aucune demande", "no request") : from === to ? String(from) : t(`de ${from} à ${to}`, `${from} to ${to}`));
  return (
    <div data-bands className="border-t border-hair py-3">
      {crossed ? (
        <Banner tone="warn">
          {t(
            `« ${BAND.low} » monte plus haut que le début de « ${BAND.high} » : une demande ne peut pas être les deux. Baissez l’un ou relevez l’autre.`,
            `“${BAND.low}” reaches above where “${BAND.high}” starts: a request cannot be both. Lower one or raise the other.`,
          )}
        </Banner>
      ) : (
        <>
          <div aria-hidden className="flex h-2 gap-0.5 overflow-hidden rounded-full">
            {spans.map(({ band, from, to, bar }) => to >= from && <span key={band} className={clsx("min-w-1", bar)} style={{ flexGrow: to - from + 1, flexBasis: 0 }} />)}
          </div>
          <ul className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1.5">
            {spans.map(({ band, from, to }) => (
              <li key={band} data-band={band} className="flex items-center gap-2 text-[12.5px] text-neutral-600">
                <BandMark band={band} />
                <span className="tabular-nums">{reach(from, to)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Example */

type Address = "business" | "vip" | "free" | "disposable" | "blocked";

// A service of each kind the server knows, to stand for all of them in the example.
const FREE_SERVICE = "gmail.com";
const THROWAWAY_SERVICE = "mailinator.com";
// The example needs two instants a number of days apart, not today's date.
const SOME_DAY = Date.UTC(2026, 0, 1);

/** A request described in a few choices, scored by the very code the server runs, with the rules as they stand on the page. */
function Example({ settings }: { settings: AccessSettings }) {
  const rules = settings.priority;
  const categories = settings.form.categories;
  const codes = rules.invitations.filter((i) => i.active && i.code.trim());
  const [categoryId, setCategoryId] = useState("");
  const [from, setFrom] = useState<Address>("business");
  const [referral, setReferral] = useState(true);
  const [complete, setComplete] = useState(false);
  const [codeId, setCodeId] = useState("");
  const [days, setDays] = useState(0);

  const category = categories.find((c) => c.id === categoryId) ?? categories[0];
  const invitation = codes.find((i) => i.id === codeId);
  // A kind of address that no longer exists in the rules falls back on the plain one.
  const address: Address = (from === "vip" && !rules.vipDomains.length) || (from === "blocked" && !rules.blockedDomains.length) ? "business" : from;
  const domain = { business: "company.test", vip: rules.vipDomains[0], free: FREE_SERVICE, disposable: THROWAWAY_SERVICE, blocked: rules.blockedDomains[0] }[address];
  const score = scoreApplication(
    { email: `applicant@${domain}`, category: category?.id ?? "", company: complete ? "x" : "", title: complete ? "x" : "", message: complete ? "x".repeat(80) : "", referral: referral ? "xxx" : "", invitationCode: invitation?.code ?? "", previous: 0, declinedBefore: 0 },
    settings,
  );
  const total = aged(score.priority, "rules", new Date(SOME_DAY - days * 86_400_000).toISOString(), SOME_DAY, rules);
  const band = bandOf(total, rules);
  const summed = score.parts.reduce((sum, part) => sum + part.points, 0);

  const lines: { key: string; label: string; note: string; points: number }[] = score.parts.map((part, i) => ({
    key: `${part.rule}-${i}`,
    label: SCORE_RULE[part.rule] ?? part.rule,
    // The made-up company of the example has no name worth showing; every other note says something.
    note: part.rule === "category" ? say(category?.label) : part.rule === "base" || part.rule === "businessEmail" ? "" : part.note,
    points: part.points,
  }));
  // The total never leaves 0 to 100: when the sum does, the difference is shown rather than left unexplained.
  if (summed !== score.priority) lines.push({ key: "kept", label: t("Ramené entre 0 et 100", "Kept between 0 and 100"), note: "", points: score.priority - summed });
  if (total !== score.priority) lines.push({ key: "waiting", label: SCORE_RULE.waiting, note: t(`${days} jour${days > 1 ? "s" : ""}`, `${days} day${days === 1 ? "" : "s"}`), points: total - score.priority });

  const pick = "mb-1 block text-[12px] font-medium text-neutral-600";
  return (
    <Box className="!py-3">
      <div data-example className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
        <div>
          <label htmlFor="example-category" className={pick}>
            {t("Catégorie", "Category")}
          </label>
          <Select id="example-category" value={category?.id ?? ""} onChange={(e) => setCategoryId(e.target.value)} disabled={!categories.length} className="block w-full">
            {!categories.length && <option value="">{t("Aucune catégorie", "No category")}</option>}
            {categories.map((c, i) => (
              <option key={c.id} value={c.id}>
                {say(c.label) || t(`Catégorie ${i + 1}`, `Category ${i + 1}`)}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label htmlFor="example-address" className={pick}>
            {t("Envoyée depuis", "Sent from")}
          </label>
          <Select id="example-address" value={address} onChange={(e) => setFrom(e.target.value as Address)} className="block w-full">
            <option value="business">{t("une adresse d’entreprise", "a company address")}</option>
            {rules.vipDomains.length > 0 && <option value="vip">{t(`une adresse de ${rules.vipDomains[0]} (domaine prioritaire)`, `an address at ${rules.vipDomains[0]} (priority domain)`)}</option>}
            <option value="free">{t(`une adresse d’un service gratuit (${FREE_SERVICE})`, `an address at a free service (${FREE_SERVICE})`)}</option>
            <option value="disposable">{t(`une adresse jetable (${THROWAWAY_SERVICE})`, `a throwaway address (${THROWAWAY_SERVICE})`)}</option>
            {rules.blockedDomains.length > 0 && <option value="blocked">{t(`une adresse de ${rules.blockedDomains[0]} (domaine exclu)`, `an address at ${rules.blockedDomains[0]} (shut-out domain)`)}</option>}
          </Select>
        </div>
        {codes.length > 0 && (
          <div>
            <label htmlFor="example-code" className={pick}>
              {t("Code d’invitation", "Invitation code")}
            </label>
            <Select id="example-code" value={invitation?.id ?? ""} onChange={(e) => setCodeId(e.target.value)} className="block w-full">
              <option value="">{t("Aucun", "None")}</option>
              {codes.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.label || i.code}
                </option>
              ))}
            </Select>
          </div>
        )}
        <div>
          <label htmlFor="example-days" className={pick}>
            {t("En attente depuis", "Waiting for")}
          </label>
          <div className="flex items-center gap-2">
            <NumberField id="example-days" label={t("Jours d’attente dans l’exemple", "Days waiting in the example")} value={days} onChange={(n) => setDays(Math.min(365, Math.max(0, n)))} min={0} max={365} />
            <Unit>{t(days > 1 ? "jours" : "jour", days === 1 ? "day" : "days")}</Unit>
          </div>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-1 sm:col-span-2">
          <label className="flex min-h-9 cursor-pointer items-center gap-2.5 text-[13px] text-ink">
            <input id="example-referral" type="checkbox" checked={referral} onChange={(e) => setReferral(e.target.checked)} className="size-4 accent-ink" />
            {t("Avec une recommandation", "With a referral")}
          </label>
          <label className="flex min-h-9 cursor-pointer items-center gap-2.5 text-[13px] text-ink">
            <input id="example-complete" type="checkbox" checked={complete} onChange={(e) => setComplete(e.target.checked)} className="size-4 accent-ink" />
            {t("Demande complète", "Complete request")}
          </label>
        </div>
      </div>

      <dl data-example-sum className="mt-4 border-t border-hair pt-1" aria-label={t("Le calcul de l’exemple", "How the example adds up")}>
        {lines.map((line) => (
          <div key={line.key} data-rule={line.key.replace(/-\d+$/, "")} className="flex items-baseline justify-between gap-4 border-b border-hair py-1.5 text-[13px]">
            <dt className="min-w-0 text-neutral-600">
              {line.label}
              {line.note && <span className="text-neutral-400"> · {line.note}</span>}
            </dt>
            <dd className="shrink-0 font-medium tabular-nums text-ink">{line.key.startsWith("base") ? line.points : signed(line.points)}</dd>
          </div>
        ))}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-2.5">
          <dt className="text-[13px] font-semibold text-ink">{t("Importance", "Importance")}</dt>
          <dd data-example-score={total} data-example-band={band} className="flex items-center gap-2.5">
            <PriorityMeter value={total} band={band} />
            <BandMark band={band} />
          </dd>
        </div>
      </dl>
      <p data-example-sentence className="mt-2.5 text-[12.5px] leading-[18px] text-neutral-600">
        {t(`Avec ces règles, cette demande obtient ${total} sur 100 : importance ${BAND[band].toLowerCase()}.`, `With these rules, this request scores ${total} out of 100: ${BAND[band].toLowerCase()} importance.`)}
        {score.flags.length > 0 && ` ${t("Elle est signalée :", "It is flagged:")} ${score.flags.map((flag) => (SCORE_FLAG[flag] ?? flag).toLowerCase()).join(", ")}.`}
      </p>
    </Box>
  );
}

/* --------------------------------------------------------- Invitation codes */

// Letters and digits that are not mistaken for one another when read aloud or copied by hand.
const CLEAR = "23456789ABCDEFGHJKMNPQRSTVWXYZ";

function randomCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const text = Array.from(bytes, (b) => CLEAR[b % CLEAR.length]).join("");
  return `${text.slice(0, 4)}-${text.slice(4)}`;
}

function Invitations({ value, onChange, types }: { value: InvitationCode[]; onChange: (next: InvitationCode[]) => void; types: Loaded<LicenseType[]> }) {
  const focus = useFocusOnceDrawn();
  const { remove, undo } = useRemovable(value, onChange, (i) => i.label || i.code || t("un code sans nom", "a code with no name"));
  const patch = (index: number, next: Partial<InvitationCode>) => onChange(value.map((item, i) => (i === index ? { ...item, ...next } : item)));
  const add = () => {
    onChange([...value, { id: newId("inv"), code: "", label: "", points: 30, autoApproveTypeId: "", active: true }]);
    focus(fieldId(`priority.invitations.${value.length}.code`));
  };
  const open = (types.data ?? []).filter((type) => !type.archived);
  return (
    <Panel
      id="settings-importance-codes"
      title={t("Codes d’invitation", "Invitation codes")}
      description={t(
        "Un mot que vous remettez aux personnes dont vous attendez la demande. Tapé sur le formulaire, il ajoute des points, et peut même approuver la demande sur-le-champ.",
        "A word you hand to the people you want to hear from. Typed on the form, it adds points, and can even approve the request on the spot.",
      )}
    >
      <Field path="priority.invitations">
        {value.length === 0 && (
          <Box className="!py-3">
            <p className="text-[13px] text-neutral-500">{t("Aucun code pour le moment : le formulaire n’en demande pas.", "No code for now: the form does not ask for one.")}</p>
          </Box>
        )}
        <ul className="space-y-3" aria-label={t("Codes d’invitation", "Invitation codes")}>
          {value.map((item, i) => {
            const base = `priority.invitations.${i}`;
            const name = item.label || item.code || t(`code ${i + 1}`, `code ${i + 1}`);
            const active = t(`Code actif : ${name}`, `Code active: ${name}`);
            const known = (types.data ?? []).find((type) => type.id === item.autoApproveTypeId);
            return (
              <li key={item.id} data-invitation={item.id}>
                <Box className="!pb-3 !pt-2">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor={fieldId(`${base}.active`)} className="flex cursor-pointer items-center gap-2.5 text-[12.5px] font-semibold text-neutral-700">
                      <Switch id={fieldId(`${base}.active`)} on={item.active} onChange={(on) => patch(i, { active: on })} label={active} />
                      {item.active ? t("Actif", "Active") : t("Inactif : refusé sur le formulaire, gardé ici pour plus tard", "Inactive: refused on the form, kept here for later")}
                    </label>
                    <RowActions name={name} index={i} count={value.length} onRemove={() => remove(i)} />
                  </div>
                  <div className="mt-1 grid gap-x-4 gap-y-3 sm:grid-cols-2">
                    <Field path={`${base}.code`} words={!item.code.trim() ? t("Écrivez le code, ou retirez cette ligne.", "Write the code, or remove this line.") : item.code.trim().length < 4 ? t("Un code compte au moins 4 caractères.", "A code is at least 4 characters long.") : undefined}>
                      <label htmlFor={fieldId(`${base}.code`)} className="mb-1.5 block text-[12.5px] font-medium text-neutral-700">
                        {t("Code", "Code")}
                      </label>
                      <div className="flex gap-2">
                        <input id={fieldId(`${base}.code`)} value={item.code} onChange={(e) => patch(i, { code: e.target.value })} maxLength={MAX.invitationCode} autoCapitalize="characters" autoCorrect="off" spellCheck={false} className={clsx(INPUT, "min-w-0 flex-1 font-mono tracking-[0.02em]")} />
                        <Button icon={Sparkles} onClick={() => patch(i, { code: randomCode() })} title={t("Remplace le code par un code tiré au hasard, que personne ne peut deviner.", "Replaces the code with one picked at random, which nobody can guess.")}>
                          {t("Au hasard", "Random")}
                        </Button>
                      </div>
                      <p className="mt-1.5 text-[12px] leading-[17px] text-neutral-500">{t("Ce que le demandeur tape. Majuscules, espaces et tirets ne comptent pas.", "What the applicant types. Capitals, spaces and dashes make no difference.")}</p>
                    </Field>
                    <Field path={`${base}.label`}>
                      <label htmlFor={fieldId(`${base}.label`)} className="mb-1.5 block text-[12.5px] font-medium text-neutral-700">
                        {t("Ce que c’est, pour vous", "What it is, for you")}
                      </label>
                      <input id={fieldId(`${base}.label`)} value={item.label} onChange={(e) => patch(i, { label: e.target.value })} maxLength={MAX.invitationLabel} className={INPUT} />
                      <p className="mt-1.5 text-[12px] leading-[17px] text-neutral-500">{t("Affiché avec la demande et dans le journal. Les demandeurs ne le voient jamais.", "Shown with the request and in the log. Applicants never see it.")}</p>
                    </Field>
                    <Field path={`${base}.points`} range={[0, 100]}>
                      <label htmlFor={fieldId(`${base}.points`)} className="mb-1.5 block text-[12.5px] font-medium text-neutral-700">
                        {t("Points ajoutés", "Points it adds")}
                      </label>
                      <div className="flex items-center gap-2">
                        <NumberField id={fieldId(`${base}.points`)} label={t(`Points ajoutés par le code : ${name}`, `Points added by the code: ${name}`)} value={item.points} onChange={(n) => patch(i, { points: n })} min={0} max={100} step={5} />
                        <Unit>{points()}</Unit>
                      </div>
                    </Field>
                    <Field path={`${base}.autoApproveTypeId`} words={t("Ce type de licence n’est plus offert. Choisissez-en un autre, ou « Non ».", "This license type is no longer offered. Choose another one, or “No”.")}>
                      <label htmlFor={fieldId(`${base}.autoApproveTypeId`)} className="mb-1.5 block text-[12.5px] font-medium text-neutral-700">
                        {t("Approuver sur-le-champ", "Approve on the spot")}
                      </label>
                      <Select id={fieldId(`${base}.autoApproveTypeId`)} value={item.autoApproveTypeId} onChange={(e) => patch(i, { autoApproveTypeId: e.target.value })} className="block w-full">
                        <option value="">{t("Non : la demande attend votre décision", "No: the request waits for your decision")}</option>
                        {open.map((type) => (
                          <option key={type.id} value={type.id}>
                            {t(`Oui, avec la licence « ${say(type.name)} »`, `Yes, with the “${say(type.name)}” license`)}
                          </option>
                        ))}
                        {item.autoApproveTypeId && !open.some((type) => type.id === item.autoApproveTypeId) && (
                          <option value={item.autoApproveTypeId}>{known ? t(`« ${say(known.name)} » (type archivé)`, `“${say(known.name)}” (archived type)`) : types.data ? t("Un type qui n’existe plus", "A type that no longer exists") : t("Le type déjà choisi", "The type already chosen")}</option>
                        )}
                      </Select>
                      {types.error && !types.data && <p className="mt-1.5 text-[12px] leading-[17px] text-red-600">{t("Les types de licence n’ont pas pu être chargés. ", "The license types could not be loaded. ")}{errorText(types.error)}</p>}
                    </Field>
                  </div>
                  {item.autoApproveTypeId && (
                    <p className="mt-3 text-[12px] leading-[17px] text-neutral-500">
                      {t(
                        "Quiconque connaît ce code reçoit une licence sans attendre votre décision. Ne le remettez qu’aux personnes que vous laisseriez entrer, et préférez un code que personne ne peut deviner.",
                        "Anyone who knows this code gets a license without waiting for your decision. Hand it only to people you would let in, and prefer a code nobody can guess.",
                      )}
                    </p>
                  )}
                </Box>
              </li>
            );
          })}
        </ul>
      </Field>
      {undo}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" icon={Plus} onClick={add} disabled={value.length >= MAX.invitations} id="settings-add-code">
          {t("Ajouter un code", "Add a code")}
        </Button>
        {value.length >= MAX.invitations && <p className="text-[12px] text-neutral-500">{t(`${MAX.invitations} codes au plus.`, `${MAX.invitations} codes at most.`)}</p>}
      </div>
    </Panel>
  );
}
