"use client";

import { Plus, X } from "lucide-react";
import { memo } from "react";
import type { AccessSettings, Bi, BuiltinField, Category, FieldRule, Question } from "@/access/contract";
import { BiField } from "@/components/access/kit";
import { Button, IconButton } from "@/components/ui";
import { say } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import { MAX, newId } from "./model";
import { Aside, BiInline, Box, Field, fieldId, Group, Jump, Line, moved, NumberField, Panel, RowActions, Segmented, Switch, Unit, useFocusOnceDrawn, useRemovable } from "./parts";

type Form = AccessSettings["form"];

const BUILTIN: BuiltinField[] = ["company", "title", "category", "message", "referral"];
const EMPTY: Bi = { en: "", fr: "" };

/** What each field of the form is, and what asking for it brings. */
function fieldText(field: BuiltinField): { label: string; hint: string } {
  switch (field) {
    case "company":
      return { label: t("Société", "Company"), hint: t("La société ou l’organisme auquel la personne appartient.", "The company or organization the person belongs to.") };
    case "title":
      return { label: t("Titre ou fonction", "Title or role"), hint: t("Le poste qu’elle y occupe.", "The position they hold there.") };
    case "category":
      return { label: t("Catégorie", "Category"), hint: t("Une des catégories ci-dessous : c’est ce qui pèse le plus dans l’importance d’une demande.", "One of the categories below: it is what weighs most in a request’s importance.") };
    case "message":
      return { label: t("Message", "Message"), hint: t("Ce qu’elle aimerait consulter, et pourquoi. Quand il est requis, il doit compter au moins 20 caractères.", "What they would like to see, and why. When required, it must be at least 20 characters long.") };
    case "referral":
      return { label: t("Recommandation", "Referral"), hint: t("Qui l’envoie, s’il y a lieu.", "Who sent them, if anyone.") };
  }
}

const rules = (): { id: FieldRule; label: string }[] => [
  { id: "required", label: t("Requis", "Required") },
  { id: "optional", label: t("Facultatif", "Optional") },
  { id: "hidden", label: t("Non demandé", "Not asked") },
];

const kinds = (): { id: Question["kind"]; label: string }[] => [
  { id: "text", label: t("Une ligne", "One line") },
  { id: "long", label: t("Plusieurs lignes", "Several lines") },
  { id: "choice", label: t("Un choix dans une liste", "A choice from a list") },
];

/** The request form: which fields it asks for, the categories applicants pick from, and the owner's own questions. */
export const FormSection = memo(function FormSection({ value, onChange, codeAsked, jumpTo }: { value: Form; onChange: (next: Form) => void; codeAsked: boolean; jumpTo: (id: string) => void }) {
  return (
    <Group
      id="form"
      title={t("Formulaire de demande", "Request form")}
      lead={t("Ce que l’on demande à qui veut un accès. Le nom et l’adresse courriel sont toujours demandés ; le reste se choisit ici.", "What is asked of whoever wants access. The name and the email address are always asked; the rest is chosen here.")}
    >
      <Panel title={t("Champs", "Fields")} description={t("Pour chaque champ : il faut le remplir, on peut le laisser vide, ou il n’est pas sur le formulaire.", "For each field: it must be filled in, it may be left empty, or it is not on the form.")}>
        <Box>
          {BUILTIN.map((field) => {
            const { label, hint } = fieldText(field);
            const path = `form.fields.${field}`;
            return (
              <Line key={field} path={path} label={label} hint={hint}>
                <Segmented name={fieldId(path)} label={label} value={value.fields[field]} options={rules()} onChange={(rule) => onChange({ ...value, fields: { ...value.fields, [field]: rule } })} />
              </Line>
            );
          })}
          <Aside>
            {codeAsked
              ? t("Le formulaire offre aussi une case pour un code d’invitation, parce qu’au moins un code est actif. ", "The form also offers a place for an invitation code, because at least one code is active. ")
              : t("Le formulaire ne demande pas de code d’invitation : aucun code n’est actif. ", "The form does not ask for an invitation code: no code is active. ")}
            <Jump onClick={() => jumpTo("settings-importance-codes")}>{t("Voir les codes d’invitation", "See the invitation codes")}</Jump>
          </Aside>
        </Box>
      </Panel>

      <Categories value={value.categories} asked={value.fields.category !== "hidden"} onChange={(categories) => onChange({ ...value, categories })} />
      <Questions value={value.questions} onChange={(questions) => onChange({ ...value, questions })} />
    </Group>
  );
});

/* -------------------------------------------------------------- Categories */

function Categories({ value, asked, onChange }: { value: Category[]; asked: boolean; onChange: (next: Category[]) => void }) {
  const focus = useFocusOnceDrawn();
  const nameOf = (c: Category) => say(c.label) || t("une catégorie sans nom", "a category with no name");
  const { remove, undo } = useRemovable(value, onChange, nameOf);
  const patch = (index: number, next: Partial<Category>) => onChange(value.map((c, i) => (i === index ? { ...c, ...next } : c)));
  const add = () => {
    onChange([...value, { id: newId("cat"), label: EMPTY, points: 0 }]);
    focus(`${fieldId(`form.categories.${value.length}.label`)}-en`);
  };
  return (
    <Panel
      id="settings-form-categories"
      title={t("Catégories", "Categories")}
      description={t(
        "Ce que les demandeurs choisissent pour dire qui ils sont. Chacune ajoute ou retire des points d’importance ; les demandeurs ne voient jamais ces points.",
        "What applicants pick to say who they are. Each one adds or takes away points of importance; applicants never see those points.",
      )}
    >
      <Box className="!py-3">
        <Field
          path="form.categories"
          words={value.length === 0 ? t("Le formulaire demande une catégorie : il en faut au moins une. Ajoutez-en une, ou cessez de demander la catégorie.", "The form asks for a category, so at least one is needed. Add one, or stop asking for the category.") : undefined}
        >
          {value.length === 0 ? (
            <p className="py-1 text-[13px] text-neutral-500">{t("Aucune catégorie.", "No category.")}</p>
          ) : (
            // Laid out by the room the list has: one line per category where it fits, with headings above; the name over its points where it does not.
            <div className="@container">
              <div aria-hidden className="mb-1.5 hidden gap-2 text-[12px] font-medium text-neutral-500 @xl:flex">
                <span className="min-w-0 flex-1">{t("Nom", "Name")}</span>
                {/* As wide as the points and the three buttons of a line, so that it sits above the points. */}
                <span className="w-[238px] shrink-0">{t("Points", "Points")}</span>
              </div>
              <ul className="space-y-3 @xl:space-y-2" aria-label={t("Catégories", "Categories")}>
                {value.map((category, i) => {
                  const name = say(category.label) || t(`catégorie ${i + 1}`, `category ${i + 1}`);
                  const points = t(`Points de la catégorie : ${name}`, `Points of the category: ${name}`);
                  return (
                    <li key={category.id} data-category={category.id} className="flex flex-wrap items-start gap-2 border-t border-hair pt-3 first:border-t-0 first:pt-0 @xl:flex-nowrap @xl:border-t-0 @xl:pt-0">
                      <Field path={`form.categories.${i}.label`} className="min-w-0 basis-full @xl:flex-1 @xl:basis-0">
                        <BiInline id={fieldId(`form.categories.${i}.label`)} label={t(`Nom de la catégorie ${i + 1}`, `Name of category ${i + 1}`)} value={category.label} onChange={(label) => patch(i, { label })} maxLength={MAX.categoryLabel} />
                      </Field>
                      <Field path={`form.categories.${i}.points`} range={[-100, 100]} className="shrink-0">
                        <div className="flex items-center gap-2">
                          <NumberField id={fieldId(`form.categories.${i}.points`)} label={points} value={category.points} onChange={(n) => patch(i, { points: n })} min={-100} max={100} step={5} />
                          <Unit className="@xl:hidden">{t("points", "points")}</Unit>
                        </div>
                      </Field>
                      <div className="ml-auto @xl:ml-0">
                        <RowActions name={name} index={i} count={value.length} onMove={(to) => onChange(moved(value, i, to))} onRemove={() => remove(i)} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </Field>
        {undo && <div className="mt-3">{undo}</div>}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <Button size="sm" icon={Plus} onClick={add} disabled={value.length >= MAX.categories} id="settings-add-category">
            {t("Ajouter une catégorie", "Add a category")}
          </Button>
          <p className="text-[12px] text-neutral-500">
            {!asked
              ? t("La catégorie n’est pas demandée en ce moment : cette liste attend que vous la demandiez de nouveau.", "The category is not asked right now: this list waits for the day you ask for it again.")
              : value.length >= MAX.categories
                ? t(`${MAX.categories} catégories au plus.`, `${MAX.categories} categories at most.`)
                : t("Retirer une catégorie ne change rien aux demandes déjà reçues.", "Removing a category changes nothing in the requests already received.")}
          </p>
        </div>
      </Box>
    </Panel>
  );
}

/* --------------------------------------------------------------- Questions */

function Questions({ value, onChange }: { value: Question[]; onChange: (next: Question[]) => void }) {
  const focus = useFocusOnceDrawn();
  const { remove, undo } = useRemovable(value, onChange, (q) => say(q.label) || t("une question sans texte", "a question with no text"));
  const patch = (index: number, next: Partial<Question>) => onChange(value.map((q, i) => (i === index ? { ...q, ...next } : q)));
  const add = () => {
    onChange([...value, { id: newId("q"), label: EMPTY, kind: "text", options: [], required: false }]);
    focus(`${fieldId(`form.questions.${value.length}.label`)}-en`);
  };
  return (
    <Panel
      title={t("Vos propres questions", "Your own questions")}
      description={t("Posées à la suite des champs habituels. Les réponses apparaissent avec la demande. Jusqu’à 12 questions.", "Asked after the usual fields. The answers appear with the request. Up to 12 questions.")}
    >
      <Field path="form.questions">
        {value.length === 0 && (
          <Box className="!py-3">
            <p className="text-[13px] text-neutral-500">{t("Aucune question pour le moment : le formulaire s’en tient aux champs ci-dessus.", "No question for now: the form keeps to the fields above.")}</p>
          </Box>
        )}
        <ul className="space-y-3" aria-label={t("Vos propres questions", "Your own questions")}>
          {value.map((question, i) => {
            const name = say(question.label) || t(`question ${i + 1}`, `question ${i + 1}`);
            const required = t(`Réponse obligatoire à la question ${i + 1}`, `An answer to question ${i + 1} is required`);
            return (
              <li key={question.id} data-question={question.id}>
                <Box className="!pb-3 !pt-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[12.5px] font-semibold text-neutral-700">{t(`Question ${i + 1}`, `Question ${i + 1}`)}</p>
                    <RowActions name={name} index={i} count={value.length} onMove={(to) => onChange(moved(value, i, to))} onRemove={() => remove(i)} />
                  </div>
                  <Field path={`form.questions.${i}.label`}>
                    <BiField id={fieldId(`form.questions.${i}.label`)} label={t("La question, telle que les demandeurs la lisent", "The question, as applicants read it")} value={question.label} onChange={(label) => patch(i, { label })} maxLength={MAX.questionLabel} />
                  </Field>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                    <Field path={`form.questions.${i}.kind`} className="min-w-0">
                      <p className="mb-1.5 text-[12.5px] font-medium text-neutral-700">{t("Réponse attendue", "Answer expected")}</p>
                      <Segmented
                        name={fieldId(`form.questions.${i}.kind`)}
                        label={t(`Réponse attendue à la question ${i + 1}`, `Answer expected to question ${i + 1}`)}
                        value={question.kind}
                        options={kinds()}
                        // A list needs at least two choices: two empty lines are set out, ready to fill in.
                        onChange={(kind) => patch(i, { kind, options: kind === "choice" && question.options.length < 2 ? [...question.options, EMPTY, EMPTY].slice(0, 2) : question.options })}
                      />
                    </Field>
                    <label htmlFor={fieldId(`form.questions.${i}.required`)} className="flex cursor-pointer items-center gap-3 text-[13px] font-medium text-ink">
                      {t("Réponse obligatoire", "Answer required")}
                      <Switch id={fieldId(`form.questions.${i}.required`)} on={question.required} onChange={(on) => patch(i, { required: on })} label={required} />
                    </label>
                  </div>
                  {question.kind === "choice" && <Choices index={i} value={question.options} onChange={(options) => patch(i, { options })} />}
                </Box>
              </li>
            );
          })}
        </ul>
      </Field>
      {undo}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" icon={Plus} onClick={add} disabled={value.length >= MAX.questions} id="settings-add-question">
          {t("Ajouter une question", "Add a question")}
        </Button>
        {value.length > 0 && (
          <p className="text-[12px] text-neutral-500">
            {value.length >= MAX.questions ? t(`${MAX.questions} questions au plus.`, `${MAX.questions} questions at most.`) : t("Les demandes déjà reçues gardent les réponses qu’elles ont données.", "Requests already received keep the answers they gave.")}
          </p>
        )}
      </div>
    </Panel>
  );
}

/** The choices of a question answered by picking from a list. */
function Choices({ index, value, onChange }: { index: number; value: Bi[]; onChange: (next: Bi[]) => void }) {
  const focus = useFocusOnceDrawn();
  const path = `form.questions.${index}.options`;
  const add = () => {
    onChange([...value, EMPTY]);
    focus(`${fieldId(`${path}.${value.length}`)}-en`);
  };
  return (
    <Field path={path} words={value.length < 2 ? t("Il faut au moins deux choix.", "At least two choices are needed.") : undefined} className="mt-3 border-t border-hair pt-3">
      <p className="mb-1.5 text-[12.5px] font-medium text-neutral-700">{t("Choix proposés", "Choices offered")}</p>
      <ul className="space-y-2">
        {value.map((option, j) => (
          // Choices have no name of their own to tell them apart by: their place in the list is what they are.
          <li key={j} className="flex items-start gap-1">
            <Field path={`${path}.${j}`} words={t("Écrivez ce choix, ou retirez-le.", "Write this choice, or remove it.")} className="min-w-0 flex-1">
              <BiInline id={fieldId(`${path}.${j}`)} label={t(`Choix ${j + 1} de la question ${index + 1}`, `Choice ${j + 1} of question ${index + 1}`)} value={option} onChange={(next) => onChange(value.map((o, k) => (k === j ? next : o)))} maxLength={MAX.optionLabel} />
            </Field>
            <IconButton icon={X} variant="ghost" label={t(`Retirer le choix ${j + 1} de la question ${index + 1}`, `Remove choice ${j + 1} of question ${index + 1}`)} onClick={() => onChange(value.filter((_, k) => k !== j))} />
          </li>
        ))}
      </ul>
      <Button size="sm" icon={Plus} onClick={add} disabled={value.length >= MAX.options} className="mt-2">
        {t("Ajouter un choix", "Add a choice")}
      </Button>
    </Field>
  );
}
