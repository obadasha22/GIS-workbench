import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";
import {
  catalogCodes,
  catalogLabel,
  DEAL_TYPES,
  FULL_ACCESS,
  mergeAccess,
  subtypesOf,
  type AccessPackage,
  type AccessRules,
  type Layer,
  type UserAccessInput,
} from "@damascus/shared";
import { useCatalog } from "../lib/catalog";
import { API_BASE, API_MODE, authToken } from "../lib/auth";
import { localMap } from "../lib/local-map";
import { createSharedMap } from "../lib/map-store";
import {
  dealRulesFromTicks,
  dealTicks,
  overridesFrom,
  ticksFromRules,
  typeCount,
  typeKey,
  typeRulesFromTicks,
} from "./access-rules";
import { Field, inputClass } from "./ui";

// What a client may see (migration 011): the editor for a package's rules, and the fields that
// give one client a package, a personal tweak and an end date. The API enforces the rules.

const lang = (language: string) => (language.startsWith("ar") ? "ar" : "en");

/** A large tick: the whole row is the target, so it is easy on a phone. */
function Tick({
  checked,
  mixed = false,
  changed = false,
  onChange,
  children,
}: {
  checked: boolean;
  mixed?: boolean;
  changed?: boolean;
  onChange: (checked: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={mixed ? "mixed" : checked}
      onClick={() => onChange(!checked)}
      className={`inline-flex min-h-10 items-center gap-2 rounded-[4px] border px-3 py-1.5 text-start text-sm transition-colors ${
        checked
          ? "border-primary bg-primary-subtle font-bold text-primary-strong"
          : "border-line-strong bg-surface text-ink-muted hover:text-ink"
      } ${changed ? "ring-2 ring-gold ring-offset-1 ring-offset-surface-elevated" : ""}`}
    >
      <span
        aria-hidden="true"
        className={`flex size-5 shrink-0 items-center justify-center rounded-[2px] border ${
          checked || mixed ? "border-primary bg-primary text-on-primary" : "border-line-strong bg-surface"
        }`}
      >
        {checked && !mixed && <Check className="size-3.5" strokeWidth={3} />}
        {mixed && <span className="h-0.5 w-2.5 bg-current" />}
      </span>
      {children}
    </button>
  );
}

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-[4px] border border-line bg-surface p-3 sm:p-4">
      <h3 className="text-sm font-bold text-ink">{title}</h3>
      {hint && <p className="mt-0.5 text-sm text-ink-muted">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** Team-map layers to choose from: the shared map in API mode, this browser's otherwise. */
function useTeamLayers(): Layer[] | null {
  const store = useMemo(() => (API_MODE ? createSharedMap(API_BASE, authToken) : localMap), []);
  const [layers, setLayers] = useState<Layer[] | null>(null);
  useEffect(() => {
    let live = true;
    store
      .load()
      .then((data) => live && setLayers(data.layers))
      .catch(() => live && setLayers([]));
    return () => {
      live = false;
    };
  }, [store]);
  return layers;
}

export function AccessRulesEditor({
  rules,
  onChange,
  base = null,
}: {
  rules: AccessRules;
  onChange: (rules: AccessRules) => void;
  /** The package's rules, when editing one person's tweak: changed ticks are ringed. */
  base?: AccessRules | null;
}) {
  const { t, i18n } = useTranslation();
  const catalog = useCatalog();
  const layers = useTeamLayers();
  const locale = lang(i18n.language);
  const ticks = useMemo(() => ticksFromRules(rules, catalog), [rules, catalog]);
  const baseTicks = useMemo(() => (base ? ticksFromRules(base, catalog) : null), [base, catalog]);
  const deals = dealTicks(rules);
  const baseDeals = base ? dealTicks(base) : null;
  const changed = (key: string) => baseTicks !== null && baseTicks.has(key) !== ticks.has(key);

  const setTicks = (next: Set<string>) =>
    onChange({ ...rules, ...typeRulesFromTicks(next, catalog) });
  const toggle = (keys: string[], on: boolean) => {
    const next = new Set(ticks);
    for (const key of keys) {
      if (on) next.add(key);
      else next.delete(key);
    }
    setTicks(next);
  };
  const categories = catalogCodes(catalog, "listing_category");
  const allKeys = categories.flatMap((category) => {
    const subtypes = subtypesOf(catalog, category);
    return subtypes.length ? subtypes.map((s) => typeKey(category, s)) : [typeKey(category, null)];
  });
  const count = typeCount(rules, catalog);

  return (
    <div className="space-y-3">
      <Section title={t("admin.access.types")} hint={t("admin.access.typesHint")}>
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="font-bold text-ink">
            {t("admin.access.someOf", { on: count.on, total: count.total })}
          </span>
          <button
            type="button"
            className="min-h-9 rounded-[4px] px-2 font-bold text-link hover:bg-primary-subtle"
            onClick={() => toggle(allKeys, true)}
          >
            {t("admin.access.selectAll")}
          </button>
          <button
            type="button"
            className="min-h-9 rounded-[4px] px-2 font-bold text-ink-muted hover:bg-surface-elevated"
            onClick={() => toggle(allKeys, false)}
          >
            {t("admin.access.clear")}
          </button>
        </div>
        <div className="space-y-3">
          {categories.map((category) => {
            const subtypes = subtypesOf(catalog, category);
            const keys = subtypes.length
              ? subtypes.map((s) => typeKey(category, s))
              : [typeKey(category, null)];
            const on = keys.filter((key) => ticks.has(key)).length;
            const label = catalogLabel(catalog, "listing_category", category, locale) ?? category;
            return (
              <div
                key={category}
                className="rounded-[4px] border border-line bg-surface-elevated p-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Tick
                    checked={on === keys.length}
                    mixed={on > 0 && on < keys.length}
                    changed={subtypes.length === 0 && changed(keys[0]!)}
                    onChange={(checked) => toggle(keys, checked)}
                  >
                    <span className="font-bold">{label}</span>
                  </Tick>
                  {subtypes.length > 0 && (
                    <span className="text-sm text-ink-muted">
                      {t("admin.access.someOf", { on, total: keys.length })}
                    </span>
                  )}
                </div>
                {subtypes.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5 ps-1">
                    {subtypes.map((subtype) => {
                      const key = typeKey(category, subtype);
                      return (
                        <Tick
                          key={key}
                          checked={ticks.has(key)}
                          changed={changed(key)}
                          onChange={(checked) => toggle([key], checked)}
                        >
                          {catalogLabel(catalog, "listing_subtype", subtype, locale) ?? subtype}
                        </Tick>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Section>

      <Section title={t("admin.access.deals")}>
        <div className="flex flex-wrap gap-1.5">
          {DEAL_TYPES.map((deal) => (
            <Tick
              key={deal}
              checked={deals.has(deal)}
              changed={baseDeals !== null && baseDeals.has(deal) !== deals.has(deal)}
              onChange={(checked) => {
                const next = new Set(deals);
                if (checked) next.add(deal);
                else next.delete(deal);
                onChange({ ...rules, dealTypes: dealRulesFromTicks(next) });
              }}
            >
              {catalogLabel(catalog, "deal_type", deal, locale) ?? deal}
            </Tick>
          ))}
        </div>
      </Section>

      <Section title={t("admin.access.layers")} hint={t("admin.access.layersHint")}>
        <div className="flex flex-wrap gap-1.5">
          <Tick
            checked={rules.teamLayers === "all"}
            changed={base !== null && (base.teamLayers === "all") !== (rules.teamLayers === "all")}
            onChange={(checked) => onChange({ ...rules, teamLayers: checked ? "all" : [] })}
          >
            {t("admin.access.allLayers")}
          </Tick>
          {rules.teamLayers !== "all" &&
            (layers ?? []).map((layer) => {
              const list = rules.teamLayers as string[];
              return (
                <Tick
                  key={layer.id}
                  checked={list.includes(layer.id)}
                  onChange={(checked) =>
                    onChange({
                      ...rules,
                      teamLayers: checked
                        ? [...list, layer.id]
                        : list.filter((id) => id !== layer.id),
                    })
                  }
                >
                  <span
                    aria-hidden="true"
                    className="size-2.5 rounded-[2px]"
                    style={{ backgroundColor: layer.color }}
                  />
                  {layer.name}
                </Tick>
              );
            })}
        </div>
        {rules.teamLayers !== "all" && layers?.length === 0 && (
          <p className="mt-2 text-sm text-ink-muted">{t("admin.access.noLayers")}</p>
        )}
      </Section>

      <Section title={t("admin.access.listingPage")}>
        <div className="flex flex-wrap gap-1.5">
          <Tick
            checked={rules.prices}
            changed={base !== null && base.prices !== rules.prices}
            onChange={(prices) => onChange({ ...rules, prices })}
          >
            {t("admin.access.prices")}
          </Tick>
          <Tick
            checked={rules.contact}
            changed={base !== null && base.contact !== rules.contact}
            onChange={(contact) => onChange({ ...rules, contact })}
          >
            {t("admin.access.contact")}
          </Tick>
        </div>
        <p className="mt-2 text-sm text-ink-muted">{t("admin.access.pricesHint")}</p>
      </Section>
    </div>
  );
}

/** One line on what the rules allow, for package cards and the client's dialog. */
export function AccessSummary({ rules }: { rules: AccessRules }) {
  const { t, i18n } = useTranslation();
  const catalog = useCatalog();
  const locale = lang(i18n.language);
  const count = typeCount(rules, catalog);
  const parts = [
    count.on === count.total
      ? t("admin.access.allTypes")
      : t("admin.access.typesCount", { on: count.on, total: count.total }),
    rules.dealTypes === "all"
      ? t("admin.access.allDeals")
      : rules.dealTypes.length === 0
        ? t("admin.access.noDeals")
        : new Intl.ListFormat(locale, { type: "conjunction" }).format(
            rules.dealTypes.map((deal) => catalogLabel(catalog, "deal_type", deal, locale) ?? deal),
          ),
    ...(rules.prices ? [] : [t("admin.access.pricesHidden")]),
    ...(rules.contact ? [] : [t("admin.access.contactHidden")]),
  ];
  return <span>{parts.join(" · ")}</span>;
}

export type ClientAccessValue = Omit<UserAccessInput, "version">;

/** A client's package, personal tweak and end date: on approval and on the users page. */
export function ClientAccessFields({
  value,
  onChange,
  packages,
}: {
  value: ClientAccessValue;
  onChange: (value: ClientAccessValue) => void;
  packages: AccessPackage[];
}) {
  const { t, i18n } = useTranslation();
  const locale = lang(i18n.language);
  const fallback = packages.find((p) => p.isDefault);
  const chosen = packages.find((p) => p.id === value.packageId) ?? fallback;
  const base = chosen?.rules ?? FULL_ACCESS;
  const [customizing, setCustomizing] = useState(value.overrides !== null);
  const rules = mergeAccess(base, value.overrides);
  const changes = Object.keys(value.overrides ?? {}).length;
  const name = (p: AccessPackage) => (locale === "en" && p.name.en ? p.name.en : p.name.ar);

  return (
    <div className="space-y-3">
      <Field label={t("admin.access.package")}>
        <select
          className={inputClass}
          value={value.packageId ?? ""}
          onChange={(e) => onChange({ ...value, packageId: e.target.value || null })}
        >
          <option value="">
            {t("admin.access.followDefault", { name: fallback ? name(fallback) : "" })}
          </option>
          {packages
            .filter((p) => !p.isDefault)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {name(p)}
              </option>
            ))}
        </select>
      </Field>
      <p className="text-sm text-ink-muted">
        <AccessSummary rules={rules} />
      </p>

      <Field label={t("admin.access.until")}>
        <input
          type="date"
          className={inputClass}
          value={value.until ?? ""}
          onChange={(e) => onChange({ ...value, until: e.target.value || null })}
        />
      </Field>
      <p className="-mt-2 text-sm text-ink-muted">{t("admin.access.untilHint")}</p>

      <div className="rounded-[4px] border border-line">
        <button
          type="button"
          aria-expanded={customizing}
          onClick={() => {
            if (customizing) onChange({ ...value, overrides: null });
            setCustomizing(!customizing);
          }}
          className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-start text-sm font-bold text-ink"
        >
          <span>{t("admin.access.customize")}</span>
          <span className="text-sm text-ink-muted">
            {customizing
              ? changes
                ? t("admin.access.changes", { count: changes })
                : t("admin.access.noChanges")
              : t("admin.access.customizeHint")}
          </span>
        </button>
        {customizing && (
          <div className="border-t border-line p-2 sm:p-3">
            <AccessRulesEditor
              rules={rules}
              base={base}
              onChange={(next) => onChange({ ...value, overrides: overridesFrom(base, next) })}
            />
          </div>
        )}
      </div>
    </div>
  );
}
