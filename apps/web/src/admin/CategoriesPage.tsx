import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CATALOG_LISTS,
  catalogItemCreateSchema,
  catalogItemUpdateSchema,
  PARENT_LISTS,
  type CatalogItem,
  type CatalogList,
} from "@damascus/shared";
import { DataTable, SidePanel } from "@damascus/ui";
import { RequireAccess } from "./AdminLayout";
import { catalogItemBody, refreshCatalog } from "./data/catalog";
import { useCatalog } from "../lib/catalog";
import { errorCode, useCan, useLoad, useSession } from "./session";
import { Button, Field, FormMessage, inputClass } from "./ui";
import { useFormat } from "./format";

export default function CategoriesPage() {
  const { t } = useTranslation();
  const [list, setList] = useState<CatalogList>("listing_category");
  return (
    <RequireAccess page="categories">
      <section className="p-4 md:p-6">
        <h1 className="mb-1 text-2xl font-bold text-ink">{t("admin.catalog.title")}</h1>
        <p className="mb-5 text-base text-ink-muted">{t("admin.catalog.intro")}</p>
        <div className="grid gap-5 xl:grid-cols-[12rem_minmax(0,1fr)]">
          <div>
            <label className="sr-only" htmlFor="catalog-list">
              {t("admin.catalog.list")}
            </label>
            <select
              id="catalog-list"
              className={`${inputClass} min-h-11 xl:hidden`}
              value={list}
              onChange={(event) =>
                setList(CATALOG_LISTS.find((x) => x === event.target.value) ?? "listing_category")
              }
            >
              {CATALOG_LISTS.map((key) => (
                <option key={key} value={key}>
                  {t(`admin.catalog.lists.${key}`)}
                </option>
              ))}
            </select>
            <nav className="hidden space-y-1 xl:block" aria-label={t("admin.catalog.list")}>
              {CATALOG_LISTS.map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-current={key === list ? "page" : undefined}
                  onClick={() => setList(key)}
                  className={`block min-h-11 w-full rounded-[4px] px-3 py-2 text-start text-sm font-bold transition-colors ${key === list ? "bg-primary-subtle text-primary-strong" : "text-ink-muted hover:bg-surface hover:text-ink"}`}
                >
                  {t(`admin.catalog.lists.${key}`)}
                </button>
              ))}
            </nav>
          </div>
          <CatalogListEditor key={list} list={list} />
        </div>
      </section>
    </RequireAccess>
  );
}

function CatalogListEditor({ list }: { list: CatalogList }) {
  const { t, i18n } = useTranslation();
  const { data, changed } = useSession();
  const canEdit = useCan("supervisor");
  const result = useLoad((back) => back.catalogItems(list), [list]);
  const [editing, setEditing] = useState<CatalogItem | "new" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshWarning, setRefreshWarning] = useState(false);
  const dragged = useRef<string | null>(null);
  const items = result.data?.items ?? [];
  const lang = i18n.language.startsWith("ar") ? "ar" : "en";

  async function reorder(code: string, target: string) {
    const from = items.findIndex((x) => x.code === code);
    const to = items.findIndex((x) => x.code === target);
    if (busy || !canEdit || from < 0 || to < 0 || from === to) return;
    const next = [...items];
    const moved = next.splice(from, 1)[0];
    if (!moved) return;
    next.splice(to, 0, moved);
    setBusy(true);
    setError(null);
    setRefreshWarning(false);
    try {
      await data.orderCatalog(list, {
        items: next.map(({ code, version }) => ({ code, version })),
      });
      setRefreshWarning(!(await refreshCatalog(() => data.catalog())));
    } catch (cause) {
      setError(errorCode(cause));
    } finally {
      setBusy(false);
      changed();
    }
  }

  return (
    <div className="min-w-0" aria-busy={busy}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-bold">{t(`admin.catalog.lists.${list}`)}</h2>
        {canEdit && result.data && !result.data.fixed && (
          <Button className="min-h-11" tone="primary" onClick={() => setEditing("new")}>
            {t("admin.catalog.add")}
          </Button>
        )}
      </div>
      {result.data?.fixed && (
        <p className="mb-3 rounded-[4px] bg-gold-subtle p-3 text-sm text-gold-ink">
          {t("admin.catalog.fixed")}
        </p>
      )}
      {!canEdit && <p className="mb-3 text-sm text-ink-muted">{t("admin.catalog.readOnly")}</p>}
      {(result.error || error) && (
        <FormMessage tone="error">{t(`admin.errors.${error ?? result.error}`)}</FormMessage>
      )}
      {refreshWarning && (
        <p role="status" className="mb-3 rounded-[4px] bg-warn-subtle p-3 text-sm text-warn">
          {t("admin.catalog.refreshWarning")}
        </p>
      )}
      {!result.data && !result.error && <p role="status">{t("admin.loading")}</p>}
      {result.data && (
        <DataTable
          caption={t(`admin.catalog.lists.${list}`)}
          rows={items}
          rowKey={(item) => item.code}
          columns={[
            {
              key: "label",
              header: t("admin.catalog.label"),
              cell: (item) => (
                <button
                  type="button"
                  className="min-h-11 text-start font-bold text-link underline-offset-4 hover:underline"
                  onClick={() => setEditing(item)}
                >
                  {item.label[lang]}
                </button>
              ),
            },
            {
              key: "code",
              header: t("admin.catalog.code"),
              cell: (item) => <code dir="ltr">{item.code}</code>,
            },
            {
              key: "parent",
              header: t("admin.catalog.parent"),
              cell: (item) => item.parent ?? "—",
            },
            {
              key: "color",
              header: t("admin.catalog.color"),
              cell: (item) =>
                item.color ? (
                  <span className="flex items-center gap-2">
                    <span
                      className="size-4 rounded-[2px] border border-line"
                      style={{ backgroundColor: item.color }}
                    />
                    <code dir="ltr">{item.color}</code>
                  </span>
                ) : (
                  "—"
                ),
            },
            {
              key: "mapping",
              header: t("admin.catalog.mapping"),
              cell: (item) => (
                <span dir="ltr">
                  {Object.entries(item.standards)
                    .map(([key, value]) => `${key.toUpperCase()}: ${value}`)
                    .join(" · ") || "—"}
                </span>
              ),
            },
            {
              key: "filters",
              header: t("admin.catalog.filters"),
              cell: (item) =>
                t(
                  item.hidden
                    ? "admin.catalog.hidden"
                    : item.inFilters
                      ? "admin.catalog.visible"
                      : "admin.catalog.formOnly",
                ),
            },
            { key: "usage", header: t("admin.catalog.usage"), cell: (item) => item.usage },
            ...(canEdit
              ? [
                  {
                    key: "order",
                    header: t("admin.catalog.order"),
                    cell: (item: CatalogItem) => {
                      const index = items.findIndex((x) => x.code === item.code);
                      return (
                        <div
                          className="flex gap-1"
                          draggable={!busy}
                          onDragStart={(event) => {
                            dragged.current = item.code;
                            event.dataTransfer.setData("text/plain", item.code);
                          }}
                          onDragOver={(event) => {
                            event.preventDefault();
                          }}
                          onDrop={(event) => {
                            event.preventDefault();
                            if (dragged.current) void reorder(dragged.current, item.code);
                            dragged.current = null;
                          }}
                          onDragEnd={() => {
                            dragged.current = null;
                          }}
                        >
                          <Button
                            className="min-h-11"
                            disabled={busy || index === 0}
                            aria-label={t("admin.catalog.moveUp", { name: item.label[lang] })}
                            onClick={() => {
                              const target = items[index - 1];
                              if (target) void reorder(item.code, target.code);
                            }}
                          >
                            ↑
                          </Button>
                          <Button
                            className="min-h-11"
                            disabled={busy || index === items.length - 1}
                            aria-label={t("admin.catalog.moveDown", { name: item.label[lang] })}
                            onClick={() => {
                              const target = items[index + 1];
                              if (target) void reorder(item.code, target.code);
                            }}
                          >
                            ↓
                          </Button>
                        </div>
                      );
                    },
                  },
                ]
              : []),
          ]}
        />
      )}
      {result.data?.items.length === 0 && (
        <p className="p-4 text-sm text-ink-muted">{t("admin.catalog.empty")}</p>
      )}
      {editing && (
        <EntryPanel
          key={editing === "new" ? "new" : editing.id}
          list={list}
          item={editing === "new" ? null : editing}
          nextPosition={Math.max(-1, ...items.map((x) => x.position)) + 1}
          fixed={result.data?.fixed ?? false}
          canEdit={canEdit}
          close={() => setEditing(null)}
          onSaved={(refreshed) => setRefreshWarning(!refreshed)}
        />
      )}
    </div>
  );
}

function EntryPanel({
  list,
  item,
  nextPosition,
  fixed,
  canEdit,
  close,
  onSaved,
}: {
  list: CatalogList;
  item: CatalogItem | null;
  nextPosition: number;
  fixed: boolean;
  canEdit: boolean;
  close(): void;
  onSaved(refreshed: boolean): void;
}) {
  const { t, i18n } = useTranslation();
  const { data, changed } = useSession();
  const catalog = useCatalog();
  const firstField = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [form, setForm] = useState(() =>
    item
      ? { code: item.code, ...catalogItemBody(item) }
      : {
          code: "",
          label: { ar: "", en: "" },
          parent: null as string | null,
          standards: {} as CatalogItem["standards"],
          color: null as string | null,
          icon: null as string | null,
          inFilters: true,
          position: nextPosition,
          hidden: false,
          version: 0,
          confirmHidden: false,
        },
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [usage, setUsage] = useState(item?.usage ?? 0);
  const lang = i18n.language.startsWith("ar") ? "ar" : "en";
  useEffect(() => {
    const previous = document.activeElement;
    const container = panel.current;
    const focusable = () =>
      Array.from(
        container?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), summary, [tabindex="0"]',
        ) ?? [],
      );
    (firstField.current?.disabled ? focusable()[0] : firstField.current)?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const elements = focusable();
      const first = elements[0],
        last = elements[elements.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    container?.addEventListener("keydown", trap);
    return () => {
      container?.removeEventListener("keydown", trap);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  const parentList = PARENT_LISTS[list];
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!canEdit || saving) return;
    setError(null);
    const { code, hidden, version, confirmHidden, ...fields } = form;
    const confirmed = hidden && !item?.hidden && usage > 0;
    if (confirmed && !window.confirm(t("admin.catalog.confirmHide", { count: usage }))) return;
    setSaving(true);
    try {
      if (item) {
        const body = catalogItemUpdateSchema.safeParse({
          ...fields,
          hidden,
          version,
          confirmHidden: confirmed || confirmHidden,
        });
        if (!body.success) {
          setError("invalid_input");
          return;
        }
        await data.updateCatalogItem(list, item.code, body.data);
      } else {
        const body = catalogItemCreateSchema.safeParse({ code, ...fields });
        if (!body.success) {
          setError("invalid_input");
          return;
        }
        await data.createCatalogItem(list, body.data);
      }
      const refreshed = await refreshCatalog(() => data.catalog());
      changed();
      onSaved(refreshed);
      close();
    } catch (cause) {
      const code = errorCode(cause);
      setError(code);
      if (code === "conflict") changed();
      if (code === "code_in_use" && item) {
        // Usage may have grown since the panel opened. Keep the user's fields, but ask
        // with the refreshed count on the next save; the server remains the guard.
        try {
          const latest = await data.catalogItems(list);
          setUsage(latest.items.find((entry) => entry.id === item.id)?.usage ?? usage);
        } catch {
          // Preserve the original refusal and the unsaved form if the refresh fails.
        }
      }
    } finally {
      setSaving(false);
    }
  }
  return (
    <div
      ref={panel}
      className="fixed inset-0 z-50 flex justify-end bg-black/20 [&_.gis-side-panel__header_button]:min-h-11 [&_.gis-side-panel__header_button]:min-w-11"
      onClick={(event) => {
        if (event.target === event.currentTarget && !saving) close();
      }}
    >
      <SidePanel
        title={item ? t("admin.catalog.edit") : t("admin.catalog.add")}
        closeLabel={t("admin.close")}
        onClose={() => {
          if (!saving) close();
        }}
      >
        <form className="space-y-4" onSubmit={(event) => void save(event)}>
          {error && (
            <FormMessage tone="error">
              {t(`admin.errors.${error}`)}
              {error === "conflict" && (
                <Button className="min-h-11" onClick={close}>
                  {t("admin.close")}
                </Button>
              )}
            </FormMessage>
          )}
          <fieldset disabled={!canEdit || saving} className="space-y-3">
            <Field label={t("admin.catalog.labelAr")}>
              <input
                ref={firstField}
                className={`${inputClass} min-h-11`}
                dir="rtl"
                required
                maxLength={120}
                value={form.label.ar}
                onChange={(e) => setForm({ ...form, label: { ...form.label, ar: e.target.value } })}
              />
            </Field>
            <Field label={t("admin.catalog.labelEn")}>
              <input
                className={`${inputClass} min-h-11`}
                dir="ltr"
                required
                maxLength={120}
                value={form.label.en}
                onChange={(e) => setForm({ ...form, label: { ...form.label, en: e.target.value } })}
              />
            </Field>
            <Field label={t("admin.catalog.code")}>
              <input
                className={`${inputClass} min-h-11`}
                dir="ltr"
                required
                pattern="[a-z][a-z0-9_]{0,47}"
                maxLength={48}
                disabled={Boolean(item)}
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
              />
            </Field>
            {parentList && (
              <Field label={t("admin.catalog.parent")}>
                <select
                  className={`${inputClass} min-h-11`}
                  required
                  value={form.parent ?? ""}
                  onChange={(e) => setForm({ ...form, parent: e.target.value || null })}
                >
                  <option value="">{t("admin.choose")}</option>
                  {catalog.lists[parentList].map((entry) => (
                    <option key={entry.code} value={entry.code}>
                      {entry.label[lang]}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label={t("admin.catalog.color")}>
              <input
                className={`${inputClass} min-h-11`}
                dir="ltr"
                placeholder="#037E87"
                value={form.color ?? ""}
                pattern="#[0-9A-Fa-f]{6}"
                maxLength={7}
                onChange={(e) =>
                  setForm({ ...form, color: e.target.value ? e.target.value.toUpperCase() : null })
                }
              />
            </Field>
            <Field label={t("admin.catalog.icon")}>
              <input
                className={`${inputClass} min-h-11`}
                dir="ltr"
                value={form.icon ?? ""}
                pattern="[a-z][a-z0-9_]{0,47}"
                maxLength={48}
                onChange={(e) => setForm({ ...form, icon: e.target.value || null })}
              />
            </Field>
            {(["ladm", "lbcs", "reso"] as const).map((standard) => (
              <Field key={standard} label={t(`admin.catalog.${standard}`)}>
                <input
                  className={`${inputClass} min-h-11`}
                  dir="ltr"
                  maxLength={80}
                  value={form.standards[standard] ?? ""}
                  onChange={(e) => {
                    const standards = { ...form.standards };
                    if (e.target.value) standards[standard] = e.target.value;
                    else delete standards[standard];
                    setForm({ ...form, standards });
                  }}
                />
              </Field>
            ))}
            <label className="flex min-h-11 items-center gap-2 text-sm text-ink">
              <input
                type="checkbox"
                className="accent-primary"
                checked={form.inFilters}
                onChange={(e) => setForm({ ...form, inFilters: e.target.checked })}
              />
              {t("admin.catalog.filters")}
            </label>
            {item && !fixed && (
              <label className="flex min-h-11 items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  className="accent-primary"
                  checked={form.hidden}
                  onChange={(e) => setForm({ ...form, hidden: e.target.checked })}
                />
                {t("admin.catalog.hide")}
              </label>
            )}
          </fieldset>
          <div
            className="rounded-[4px] border border-line p-3"
            aria-label={t("admin.catalog.preview")}
          >
            <p className="mb-2 text-sm text-ink-muted">{t("admin.catalog.preview")}</p>
            <span className="inline-flex max-w-full items-center gap-2 rounded-[2px] border border-line px-3 py-1 text-sm">
              <span
                className={`size-3 rounded-[2px] border border-line ${form.color ? "" : "bg-surface"}`}
                style={
                  form.color && /^#[0-9A-F]{6}$/.test(form.color)
                    ? { backgroundColor: form.color }
                    : undefined
                }
              />
              {form.label[lang] || t("admin.catalog.label")}
            </span>
          </div>
          {canEdit && (
            <Button className="min-h-11" type="submit" tone="primary" disabled={saving}>
              {t(saving ? "admin.saving" : "admin.save")}
            </Button>
          )}
        </form>
        {item && <ItemHistory id={item.id} />}
      </SidePanel>
    </div>
  );
}

function ItemHistory({ id }: { id: string }) {
  const { t } = useTranslation();
  const format = useFormat();
  const log = useLoad((back) => back.history("catalog_item", id), [id]);
  return (
    <section className="mt-6 border-t border-line pt-4">
      <h3 className="mb-2 text-sm font-bold text-ink">{t("admin.review.history")}</h3>
      {log.error && <FormMessage tone="error">{t(`admin.errors.${log.error}`)}</FormMessage>}
      {log.data?.history.length === 0 && (
        <p className="text-sm text-ink-muted">{t("admin.review.noHistory")}</p>
      )}
      <ol className="space-y-2">
        {log.data?.history.map((entry) => (
          <li key={entry.version} className="rounded-[4px] bg-surface p-2.5 text-sm">
            <p className="font-medium text-ink">
              {t("admin.review.version", { version: entry.version })} ·{" "}
              {format.dateTime(entry.createdAt)}
            </p>
            <details>
              <summary className="min-h-11 cursor-pointer py-3 text-ink-muted">
                {t("admin.catalog.snapshot")}
              </summary>
              <pre dir="ltr" className="max-w-full overflow-auto text-start text-sm">
                {JSON.stringify(entry.snapshot, null, 2)}
              </pre>
            </details>
          </li>
        ))}
      </ol>
    </section>
  );
}
