import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import {
  CATALOG_LISTS,
  catalogCodeSchema,
  isFixedList,
  PARENT_LISTS,
  type CatalogItem,
  type CatalogList,
} from "@damascus/shared";
import { Chip, DataTable, Legend, SidePanel, type Column } from "@damascus/ui";
import { RequireAccess } from "./AdminLayout";
import { catalogUpdate } from "./catalog-form";
import { sampleUsers } from "./data/store";
import { useFormat } from "./format";
import { errorCode, useCan, useLoad, useSession } from "./session";
import { Button, Field, FormMessage, inputClass } from "./ui";

/** /admin/categories (V4-7): the code lists the team curates; supervisors and admins edit. */
export default function CategoriesPage() {
  return (
    <RequireAccess page="categories">
      <CategoryManager />
    </RequireAccess>
  );
}

type Message = { tone: "error" | "ok"; text: string };
/** The open panel: an entry to edit, or a new one. */
type Open = { item: CatalogItem } | { item: null };

function CategoryManager() {
  const { t, i18n } = useTranslation();
  const { data, changed } = useSession();
  const canEdit = useCan("supervisor");
  const [list, setList] = useState<CatalogList>("listing_category");
  const [open, setOpen] = useState<Open | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  const page = useLoad((back) => back.catalogList(list), [list]).data;
  const items = page?.list === list ? page.items : [];
  const fixed = isFixedList(list);
  const locale = i18n.language === "en" ? "en" : "ar";

  /** Swaps an entry with its neighbour; positions become the new order's indexes. */
  async function move(index: number, by: -1 | 1) {
    const other = items[index + by];
    const item = items[index];
    if (!item || !other) return;
    // Equal positions (the code breaks the tie) take the indexes instead.
    const [mine, theirs] =
      item.position === other.position ? [index + by, index] : [other.position, item.position];
    setBusy(true);
    setMessage(null);
    try {
      await data.updateCatalogItem(list, item.code, catalogUpdate(item, { position: mine }));
      await data.updateCatalogItem(list, other.code, catalogUpdate(other, { position: theirs }));
    } catch (error) {
      setMessage({ tone: "error", text: t(`admin.errors.${errorCode(error)}`) });
    } finally {
      setBusy(false);
      changed();
    }
  }

  const columns: Column<CatalogItem>[] = [
    ...(canEdit
      ? [
          {
            key: "order",
            header: t("admin.categories.columns.order"),
            cell: (item: CatalogItem) => {
              const index = items.indexOf(item);
              const name = item.label[locale];
              return (
                <span className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                  <OrderButton
                    label={t("admin.categories.moveUp", { label: name })}
                    disabled={busy || index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp className="size-3.5" aria-hidden="true" />
                  </OrderButton>
                  <OrderButton
                    label={t("admin.categories.moveDown", { label: name })}
                    disabled={busy || index === items.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown className="size-3.5" aria-hidden="true" />
                  </OrderButton>
                </span>
              );
            },
          },
        ]
      : []),
    {
      key: "label",
      header: t("admin.categories.columns.label"),
      cell: (item) => (
        <span className="flex items-center gap-2">
          {item.color && (
            <span
              className="size-3 shrink-0 rounded-full"
              style={{ background: item.color }}
              aria-hidden="true"
            />
          )}
          <span>
            <span className="block font-medium">{item.label.ar}</span>
            <span className="block text-xs text-ink-muted" dir="ltr">
              {item.label.en}
            </span>
          </span>
        </span>
      ),
    },
    {
      key: "code",
      header: t("admin.categories.columns.code"),
      cell: (item) => (
        <code className="text-xs" dir="ltr">
          {item.code}
        </code>
      ),
    },
    ...(PARENT_LISTS[list]
      ? [
          {
            key: "parent",
            header: t("admin.categories.columns.parent"),
            cell: (item: CatalogItem) => <ParentLabel list={list} code={item.parent} />,
          },
        ]
      : []),
    {
      key: "inFilters",
      header: t("admin.categories.columns.inFilters"),
      cell: (item) => t(item.inFilters ? "admin.categories.yes" : "admin.categories.no"),
    },
    {
      key: "usage",
      header: t("admin.categories.columns.usage"),
      cell: (item) => <span className="ltr-nums">{item.usage}</span>,
    },
    {
      key: "state",
      header: t("admin.categories.columns.state"),
      cell: (item) => (
        <span className={item.hidden ? "text-danger" : "text-ok"}>
          {t(item.hidden ? "admin.categories.hidden" : "admin.categories.shown")}
        </span>
      ),
    },
  ];

  return (
    <section className="mx-auto max-w-6xl p-4 md:p-6">
      <h1 className="mb-4 text-lg font-bold text-ink">{t("admin.categories.title")}</h1>
      <div className="flex flex-col gap-4 md:flex-row">
        <nav aria-label={t("admin.categories.list")} className="md:w-56 md:shrink-0">
          <label className="block md:hidden">
            <span className="sr-only">{t("admin.categories.list")}</span>
            <select
              className={inputClass}
              value={list}
              onChange={(e) => {
                setList(e.target.value as CatalogList);
                setOpen(null);
                setMessage(null);
              }}
            >
              {CATALOG_LISTS.map((code) => (
                <option key={code} value={code}>
                  {t(`admin.categories.lists.${code}`)}
                </option>
              ))}
            </select>
          </label>
          <ul className="hidden space-y-0.5 md:block">
            {CATALOG_LISTS.map((code) => (
              <li key={code}>
                <button
                  type="button"
                  aria-current={code === list ? "true" : undefined}
                  onClick={() => {
                    setList(code);
                    setOpen(null);
                    setMessage(null);
                  }}
                  className={`w-full rounded-lg px-3 py-1.5 text-start text-sm ${
                    code === list
                      ? "bg-primary-subtle font-medium text-primary"
                      : "text-ink-muted hover:bg-surface hover:text-ink"
                  }`}
                >
                  {t(`admin.categories.lists.${code}`)}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-ink">
              {t(`admin.categories.lists.${list}`)}
            </h2>
            {canEdit && !fixed && (
              <Button
                tone="primary"
                onClick={() => {
                  setMessage(null);
                  setOpen({ item: null });
                }}
              >
                <Plus className="size-4" aria-hidden="true" />
                {t("admin.categories.add")}
              </Button>
            )}
          </div>
          {fixed && (
            <p
              data-testid="fixed-note"
              className="rounded-lg bg-gold-subtle px-3 py-2 text-sm text-gold-ink"
            >
              {t("admin.categories.fixedNote")}
            </p>
          )}
          {!canEdit && <p className="text-sm text-ink-muted">{t("admin.categories.readOnly")}</p>}
          {message && <FormMessage tone={message.tone}>{message.text}</FormMessage>}
          {page && items.length === 0 ? (
            <p className="text-sm text-ink-muted">{t("admin.categories.empty")}</p>
          ) : (
            <DataTable
              caption={t(`admin.categories.lists.${list}`)}
              columns={columns}
              rows={items}
              rowKey={(item) => item.code}
              selected={open?.item?.code ?? null}
              onRowClick={(item) => {
                setMessage(null);
                setOpen({ item });
              }}
            />
          )}
        </div>
      </div>
      {open && (
        <EntryPanel
          key={`${list}:${open.item?.code ?? "new"}`}
          list={list}
          item={open.item}
          position={items.length}
          canEdit={canEdit}
          onClose={() => setOpen(null)}
          onSaved={(text) => {
            setOpen(null);
            setMessage({ tone: "ok", text });
          }}
        />
      )}
    </section>
  );
}

function OrderButton(props: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={props.label}
      aria-label={props.label}
      disabled={props.disabled}
      onClick={props.onClick}
      className="flex size-7 items-center justify-center rounded-md border border-line text-ink-muted hover:bg-surface hover:text-ink disabled:opacity-40"
    >
      {props.children}
    </button>
  );
}

function ParentLabel({ list, code }: { list: CatalogList; code: string | null }) {
  const format = useFormat();
  const parentList = PARENT_LISTS[list];
  if (!parentList || !code) return null;
  return <span>{format.label(parentList, code)}</span>;
}

type Draft = {
  code: string;
  ar: string;
  en: string;
  parent: string;
  color: string | null;
  icon: string;
  ladm: string;
  lbcs: string;
  reso: string;
  inFilters: boolean;
  hidden: boolean;
};

function draftOf(item: CatalogItem | null, parent: string): Draft {
  return {
    code: item?.code ?? "",
    ar: item?.label.ar ?? "",
    en: item?.label.en ?? "",
    parent: item?.parent ?? parent,
    color: item?.color ?? null,
    icon: item?.icon ?? "",
    ladm: item?.standards.ladm ?? "",
    lbcs: item?.standards.lbcs ?? "",
    reso: item?.standards.reso ?? "",
    inFilters: item?.inFilters ?? true,
    hidden: item?.hidden ?? false,
  };
}

/** The side panel: edit an entry (or add one), preview its chip and legend, and its history. */
function EntryPanel(props: {
  list: CatalogList;
  item: CatalogItem | null;
  position: number;
  canEdit: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { list, item, canEdit } = props;
  const { t, i18n } = useTranslation();
  const { data, changed } = useSession();
  const format = useFormat();
  const parentList = PARENT_LISTS[list];
  const parents = useLoad(
    (back) => (parentList ? back.catalogList(parentList) : Promise.resolve(null)),
    [parentList],
  ).data?.items;
  const [draft, setDraft] = useState<Draft>(() => draftOf(item, ""));
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fixed = isFixedList(list);
  const set = (change: Partial<Draft>) => setDraft((d) => ({ ...d, ...change }));
  const parent = draft.parent || parents?.find((p) => !p.hidden)?.code || "";
  const hidingUsed = Boolean(item && draft.hidden && !item.hidden && item.usage > 0);
  const name = draft[i18n.language === "en" ? "en" : "ar"] || draft.code;
  const color = draft.color ?? "#1C6B4C";
  const readOnly = !canEdit;

  async function save() {
    setError(null);
    if (!item && !catalogCodeSchema.safeParse(draft.code).success) {
      setError(t("admin.errors.invalid_input"));
      return;
    }
    const standards = Object.fromEntries(
      (["ladm", "lbcs", "reso"] as const)
        .map((key) => [key, draft[key].trim()] as const)
        .filter(([, value]) => value),
    );
    const fields = {
      label: { ar: draft.ar.trim(), en: draft.en.trim() },
      parent: parentList ? parent : null,
      standards,
      color: draft.color,
      icon: draft.icon.trim() || null,
      inFilters: draft.inFilters,
    };
    setBusy(true);
    try {
      if (item)
        await data.updateCatalogItem(
          list,
          item.code,
          catalogUpdate(item, { ...fields, hidden: draft.hidden, confirmHidden: confirmed }),
        );
      else
        await data.createCatalogItem(list, {
          code: draft.code,
          ...fields,
          position: props.position,
        });
      changed();
      props.onSaved(t(item ? "admin.categories.saved" : "admin.categories.added"));
    } catch (e) {
      setError(t(`admin.errors.${errorCode(e)}`));
      setBusy(false);
    }
  }

  return (
    <SidePanel
      title={item ? name : t("admin.categories.newEntry")}
      closeLabel={t("admin.close")}
      onClose={props.onClose}
      footer={
        canEdit && (
          <div className="flex gap-2">
            <Button
              tone="primary"
              disabled={busy || !draft.ar.trim() || !draft.en.trim() || (hidingUsed && !confirmed)}
              onClick={save}
            >
              {t("admin.save")}
            </Button>
            <Button onClick={props.onClose}>{t("admin.cancel")}</Button>
          </div>
        )
      }
    >
      <div className="space-y-3" data-testid="entry-panel">
        {!item && (
          <Field label={t("admin.categories.fields.code")}>
            <input
              className={inputClass}
              dir="ltr"
              value={draft.code}
              maxLength={48}
              onChange={(e) => set({ code: e.target.value.toLowerCase() })}
            />
            <span className="mt-1 block font-normal text-ink-faint">
              {t("admin.categories.fields.codeHint")}
            </span>
          </Field>
        )}
        <Field label={t("admin.categories.fields.labelAr")}>
          <input
            className={inputClass}
            dir="rtl"
            value={draft.ar}
            maxLength={120}
            disabled={readOnly}
            onChange={(e) => set({ ar: e.target.value })}
          />
        </Field>
        <Field label={t("admin.categories.fields.labelEn")}>
          <input
            className={inputClass}
            dir="ltr"
            value={draft.en}
            maxLength={120}
            disabled={readOnly}
            onChange={(e) => set({ en: e.target.value })}
          />
        </Field>
        {parentList && (
          <Field label={t("admin.categories.fields.parent")}>
            <select
              className={inputClass}
              value={parent}
              disabled={readOnly}
              onChange={(e) => set({ parent: e.target.value })}
            >
              {(parents ?? [])
                .filter((p) => !p.hidden || p.code === parent)
                .map((p) => (
                  <option key={p.code} value={p.code}>
                    {format.label(parentList, p.code)}
                  </option>
                ))}
            </select>
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("admin.categories.fields.color")}>
            <span className="flex items-center gap-2">
              <input
                type="color"
                className={`h-9 w-12 cursor-pointer rounded border border-line bg-surface ${
                  draft.color ? "" : "opacity-30"
                }`}
                value={color}
                disabled={readOnly}
                onChange={(e) => set({ color: e.target.value.toUpperCase() })}
              />
              {draft.color ? (
                <button
                  type="button"
                  className="text-xs text-primary underline disabled:opacity-50"
                  disabled={readOnly}
                  onClick={() => set({ color: null })}
                >
                  {t("admin.categories.fields.noColor")}
                </button>
              ) : (
                <span className="text-xs text-ink-faint">
                  {t("admin.categories.fields.noColor")}
                </span>
              )}
            </span>
          </Field>
          <Field label={t("admin.categories.fields.icon")}>
            <input
              className={inputClass}
              dir="ltr"
              value={draft.icon}
              maxLength={48}
              disabled={readOnly}
              onChange={(e) => set({ icon: e.target.value.toLowerCase() })}
            />
          </Field>
        </div>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-xs font-medium text-ink-muted">
            {t("admin.categories.fields.standards")}
          </legend>
          <div className="grid grid-cols-3 gap-2">
            {(["ladm", "lbcs", "reso"] as const).map((key) => (
              <Field key={key} label={t(`admin.categories.fields.${key}`)}>
                <input
                  className={inputClass}
                  dir="ltr"
                  value={draft[key]}
                  maxLength={80}
                  disabled={readOnly}
                  onChange={(e) => set({ [key]: e.target.value })}
                />
              </Field>
            ))}
          </div>
        </fieldset>
        <label className="flex items-center gap-2 text-sm text-ink">
          <input
            type="checkbox"
            checked={draft.inFilters}
            disabled={readOnly}
            onChange={(e) => set({ inFilters: e.target.checked })}
          />
          {t("admin.categories.fields.inFilters")}
        </label>
        {item && !fixed && (
          <label className="flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={draft.hidden}
              disabled={readOnly}
              onChange={(e) => {
                set({ hidden: e.target.checked });
                setConfirmed(false);
              }}
            />
            {t("admin.categories.fields.hidden")}
          </label>
        )}
        {hidingUsed && (
          <div
            data-testid="hide-warning"
            className="space-y-2 rounded-lg bg-warn-subtle px-3 py-2 text-sm text-warn"
          >
            <p>{t("admin.categories.hideUsed", { count: item!.usage })}</p>
            <label className="flex items-center gap-2 font-medium">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              {t("admin.categories.hideConfirm")}
            </label>
          </div>
        )}
        <div className="space-y-2 rounded-lg border border-line p-3" data-testid="preview">
          <p className="text-xs font-medium text-ink-muted">{t("admin.categories.preview")}</p>
          <Chip pressed onToggle={() => undefined} color={draft.color ?? undefined}>
            {name}
          </Chip>
          {draft.color && (
            <Legend
              title={t("admin.categories.previewLegend")}
              items={[{ label: name, color: draft.color }]}
            />
          )}
        </div>
        {error && <FormMessage tone="error">{error}</FormMessage>}
        {item && <EntryHistory id={item.id} />}
      </div>
    </SidePanel>
  );
}

function EntryHistory({ id }: { id: string }) {
  const { t } = useTranslation();
  const format = useFormat();
  const log = useLoad((back) => back.history("catalog_item", id), [id]).data;
  if (!log || log.history.length === 0) return null;
  return (
    <div>
      <h3 className="mb-1 text-xs font-bold text-ink-muted">{t("admin.categories.history")}</h3>
      <ol className="space-y-1 border-s-2 border-line ps-3 text-xs" data-testid="entry-history">
        {[...log.history].reverse().map((entry) => (
          <li key={entry.version}>
            <span className="text-ink">
              {t("admin.categories.version", { version: entry.version })}
            </span>{" "}
            <span className="text-ink-faint">
              · {format.dateTime(entry.createdAt)} · {actorName(entry.actorId, t)}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function actorName(id: string, t: (key: string) => string): string {
  if (id === "system") return t("admin.categories.seeded");
  return `⁨${sampleUsers.find((user) => user.id === id)?.displayName ?? id}⁩`;
}
