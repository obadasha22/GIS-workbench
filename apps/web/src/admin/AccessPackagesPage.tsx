import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import { FULL_ACCESS, type AccessPackage, type AccessPackageInput } from "@damascus/shared";
import { RequireAccess } from "./AdminLayout";
import { AccessRulesEditor, AccessSummary } from "./AccessEditor";
import { errorCode, useLoad, useSession } from "./session";
import { Button, Field, FormMessage, inputClass } from "./ui";

// Client access packages (migration 011): what each group of clients finds on the map. One is
// the default, for new clients and clients without a package.

export default function AccessPackagesPage() {
  return (
    <RequireAccess page="access">
      <PackagesList />
    </RequireAccess>
  );
}

function PackagesList() {
  const { t, i18n } = useTranslation();
  const [editing, setEditing] = useState<AccessPackage | "new" | null>(null);
  const [version, setVersion] = useState(0);
  const loaded = useLoad((back) => back.accessPackages(), [version]);
  const packages = loaded.data ?? [];
  const en = !i18n.language.startsWith("ar");

  return (
    <div className="p-4 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-ink">{t("admin.nav.access")}</h1>
          <p className="max-w-prose text-xs text-ink-muted">{t("admin.access.subtitle")}</p>
        </div>
        <Button tone="primary" onClick={() => setEditing("new")}>
          <Plus className="size-4" aria-hidden="true" />
          {t("admin.access.newPackage")}
        </Button>
      </div>

      {loaded.error && (
        <div className="mt-4">
          <FormMessage tone="error">{t(`admin.errors.${loaded.error}`)}</FormMessage>
        </div>
      )}

      <ul className="mt-4 grid gap-3 md:grid-cols-2">
        {packages.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              onClick={() => setEditing(p)}
              className="flex h-full w-full flex-col gap-2 rounded-xl border border-line bg-surface-elevated p-4 text-start transition-colors hover:border-primary"
            >
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-base font-bold text-ink">
                  {en && p.name.en ? p.name.en : p.name.ar}
                </span>
                {p.isDefault && (
                  <span className="rounded-full bg-primary-subtle px-2 py-0.5 text-[11px] font-medium text-primary">
                    {t("admin.access.default")}
                  </span>
                )}
              </span>
              <span className="text-xs text-ink-muted">
                <AccessSummary rules={p.rules} />
              </span>
              <span className="text-[11px] text-ink-faint">
                {p.isDefault
                  ? t("admin.access.defaultUsers")
                  : t("admin.access.users", { count: p.users })}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {loaded.data && packages.length === 0 && (
        <p className="mt-6 text-sm text-ink-muted">{t("admin.access.empty")}</p>
      )}

      {editing && (
        <PackageDialog
          current={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setVersion((v) => v + 1);
          }}
        />
      )}
    </div>
  );
}

function PackageDialog({
  current,
  onClose,
  onSaved,
}: {
  current: AccessPackage | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const { data } = useSession();
  const [form, setForm] = useState<AccessPackageInput>(() => ({
    name: { ar: current?.name.ar ?? "", en: current?.name.en ?? "" },
    rules: current?.rules ?? FULL_ACCESS,
    isDefault: current?.isDefault ?? false,
    version: current?.version ?? 0,
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const name = {
        ar: form.name.ar.trim(),
        ...(form.name.en?.trim() ? { en: form.name.en.trim() } : {}),
      };
      await data.saveAccessPackage(current?.id ?? null, { ...form, name });
      onSaved();
    } catch (err) {
      setError(t(`admin.errors.${errorCode(err)}`));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!current || !window.confirm(t("admin.access.deleteConfirm"))) return;
    setBusy(true);
    setError(null);
    try {
      await data.deleteAccessPackage(current.id, current.version);
      onSaved();
    } catch (err) {
      setError(t(`admin.errors.${errorCode(err)}`));
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4">
      <form
        onSubmit={save}
        className="flex max-h-[92dvh] w-full max-w-2xl flex-col rounded-t-2xl border border-line bg-surface-elevated shadow-xl sm:rounded-2xl"
      >
        <h2 className="border-b border-line px-4 py-3 text-base font-bold text-ink sm:px-6">
          {current ? t("admin.access.editPackage") : t("admin.access.newPackage")}
        </h2>
        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-6">
          {error && <FormMessage tone="error">{error}</FormMessage>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("admin.access.nameAr")}>
              <input
                className={inputClass}
                dir="rtl"
                required
                maxLength={120}
                value={form.name.ar}
                onChange={(e) => setForm({ ...form, name: { ...form.name, ar: e.target.value } })}
              />
            </Field>
            <Field label={t("admin.access.nameEn")}>
              <input
                className={inputClass}
                dir="ltr"
                maxLength={120}
                value={form.name.en ?? ""}
                onChange={(e) => setForm({ ...form, name: { ...form.name, en: e.target.value } })}
              />
            </Field>
          </div>
          <label className="flex min-h-11 items-start gap-2 rounded-xl border border-line bg-surface p-3 text-sm text-ink">
            <input
              type="checkbox"
              className="mt-0.5 size-5 accent-[var(--color-primary)]"
              checked={form.isDefault}
              // The default moves to another package; it is never just unticked.
              disabled={current?.isDefault}
              onChange={(e) => setForm({ ...form, isDefault: e.target.checked })}
            />
            <span>
              <span className="block font-medium">{t("admin.access.default")}</span>
              <span className="block text-xs text-ink-muted">{t("admin.access.defaultHint")}</span>
            </span>
          </label>
          <AccessRulesEditor rules={form.rules} onChange={(rules) => setForm({ ...form, rules })} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 sm:px-6">
          <div>
            {current && !current.isDefault && (
              <Button tone="danger" onClick={remove} disabled={busy}>
                {t("admin.access.delete")}
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button onClick={onClose} disabled={busy}>
              {t("admin.cancel")}
            </Button>
            <Button type="submit" tone="primary" disabled={busy}>
              {busy ? t("admin.saving") : t("admin.save")}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
