import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, ChevronDown, Plus, X } from "lucide-react";
import type { FieldSchemaItem } from "@damascus/shared";
import {
  coerceFieldValue,
  validateDraftAgainstSchema,
  type ScalarPropertyValue,
} from "../lib/field-schema";

export interface SchemaFieldsFormProps {
  fieldSchema: readonly FieldSchemaItem[];
  strictSchema?: boolean;
  properties: Record<string, ScalarPropertyValue>;
  /** Keys managed elsewhere (e.g. name, notes, floors, use) so they are not duplicated here. */
  reservedKeys?: readonly string[];
  readOnly?: boolean;
  disabled?: boolean;
  onChange: (next: Record<string, ScalarPropertyValue>) => void;
}

const DEFAULT_RESERVED = ["name", "notes"];

export default function SchemaFieldsForm({
  fieldSchema,
  strictSchema = false,
  properties,
  reservedKeys = DEFAULT_RESERVED,
  readOnly = false,
  disabled = false,
  onChange,
}: SchemaFieldsFormProps) {
  const { t, i18n } = useTranslation();
  const isArabic = i18n.language.startsWith("ar");
  const [newKey, setNewKey] = useState("");
  const [newVal, setNewVal] = useState("");
  const [rawEdits, setRawEdits] = useState<Record<string, string>>({});

  const reserved = new Set(reservedKeys);
  const schemaKeys = new Set(fieldSchema.map((f) => f.key));
  const validation = validateDraftAgainstSchema(properties, fieldSchema, strictSchema);
  const issueByKey = new Map(validation.issues.map((i) => [i.key, i]));

  const unmappedEntries = Object.entries(properties).filter(
    ([key]) => !reserved.has(key) && !schemaKeys.has(key),
  );

  function updateField(field: FieldSchemaItem, raw: unknown) {
    const rawStr = typeof raw === "string" ? raw : raw == null ? "" : String(raw);
    const result = coerceFieldValue(field, raw);
    const next = { ...properties };
    if (result.value === null) {
      delete next[field.key];
    } else {
      next[field.key] = result.value;
    }
    if (field.type === "number" || field.type === "integer") {
      setRawEdits((prev) => {
        if (result.valid) {
          const copy = { ...prev };
          delete copy[field.key];
          return copy;
        }
        return { ...prev, [field.key]: rawStr };
      });
    }
    onChange(next);
  }

  function updateUnmapped(key: string, value: string) {
    onChange({ ...properties, [key]: value });
  }

  function removeUnmapped(key: string) {
    const next = { ...properties };
    delete next[key];
    onChange(next);
  }

  function addUnmapped() {
    const trimmed = newKey.trim();
    if (!trimmed || reserved.has(trimmed) || schemaKeys.has(trimmed)) return;
    onChange({ ...properties, [trimmed]: newVal });
    setNewKey("");
    setNewVal("");
  }

  const inputCls =
    "w-full rounded-[4px] border border-line-strong bg-surface-sunken px-2.5 py-1.5 text-base font-medium text-ink focus:border-primary focus:outline-none disabled:opacity-60 md:text-sm";

  return (
    <div className="space-y-3" data-testid="schema-fields-form">
      {fieldSchema.length > 0 && (
        <div className="space-y-2.5">
          {fieldSchema.map((field) => {
            if (reserved.has(field.key)) return null;
            const label = isArabic ? field.labelAr : field.labelEn;
            const currentVal = properties[field.key];
            const displayVal =
              rawEdits[field.key] ??
              (currentVal === null || currentVal === undefined ? "" : String(currentVal));
            const issue = issueByKey.get(field.key);

            return (
              <div key={field.key} className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={`sf-${field.key}`}
                    className="text-sm font-bold text-ink-muted"
                  >
                    {label}
                    {field.required && <span className="ms-0.5 text-danger">*</span>}
                  </label>
                  <span className="font-mono text-sm text-ink-faint">{field.key}</span>
                </div>

                {readOnly ? (
                  <div className="rounded-[4px] border border-line bg-surface px-2.5 py-1.5 text-sm text-ink">
                    {field.type === "boolean"
                      ? currentVal === true
                        ? t("layers.fields.yes")
                        : currentVal === false
                          ? t("layers.fields.no")
                          : "—"
                      : displayVal || "—"}
                  </div>
                ) : field.type === "boolean" ? (
                  <label className="inline-flex items-center gap-2 text-sm text-ink">
                    <input
                      id={`sf-${field.key}`}
                      type="checkbox"
                      checked={currentVal === true}
                      disabled={disabled}
                      onChange={(e) => updateField(field, e.target.checked)}
                      className="accent-primary"
                    />
                    <span>
                      {currentVal === true ? t("layers.fields.yes") : t("layers.fields.no")}
                    </span>
                  </label>
                ) : field.type === "select" ? (
                  <select
                    id={`sf-${field.key}`}
                    value={displayVal}
                    disabled={disabled}
                    onChange={(e) => updateField(field, e.target.value)}
                    className={inputCls}
                  >
                    <option value="">{t("layers.fields.selectUnset")}</option>
                    {(field.options ?? []).map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                ) : field.type === "date" ? (
                  <input
                    id={`sf-${field.key}`}
                    type="date"
                    dir="ltr"
                    value={displayVal.slice(0, 10)}
                    disabled={disabled}
                    onChange={(e) => updateField(field, e.target.value)}
                    className={inputCls}
                  />
                ) : field.type === "integer" || field.type === "number" ? (
                  <input
                    id={`sf-${field.key}`}
                    type="number"
                    dir="ltr"
                    inputMode={field.type === "integer" ? "numeric" : "decimal"}
                    step={field.type === "integer" ? "1" : "any"}
                    value={displayVal}
                    disabled={disabled}
                    onChange={(e) => updateField(field, e.target.value)}
                    className={inputCls}
                  />
                ) : (
                  <input
                    id={`sf-${field.key}`}
                    type="text"
                    value={displayVal}
                    disabled={disabled}
                    onChange={(e) => updateField(field, e.target.value)}
                    className={inputCls}
                  />
                )}

                {issue && (
                  <p
                    className={`flex items-center gap-1 text-sm ${
                      issue.blocking ? "text-danger" : "text-warn"
                    }`}
                  >
                    <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{t(`layers.validation.${issue.reason}`)}</span>
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Advanced / Unmapped Fields section */}
      {(unmappedEntries.length > 0 || !readOnly) && (
        <details
          className="rounded-[4px] border border-line-strong bg-surface p-2.5 text-sm"
          data-testid="unmapped-fields-details"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between font-bold text-ink-muted">
            <span>
              {t("layers.fields.advancedUnmapped")} ({unmappedEntries.length})
            </span>
            <ChevronDown className="size-4" aria-hidden="true" />
          </summary>

          <div className="mt-2.5 space-y-2">
            {unmappedEntries.length === 0 ? (
              <p className="text-sm text-ink-faint">{t("layers.fields.noUnmapped")}</p>
            ) : (
              <div className="space-y-1.5">
                {unmappedEntries.map(([key, value]) => (
                  <div key={key} className="flex items-center gap-1.5">
                    <span
                      className="w-24 shrink-0 truncate font-mono text-sm text-ink-muted"
                      title={key}
                    >
                      {key}
                    </span>
                    {readOnly ? (
                      <span className="min-w-0 flex-1 break-all rounded-[2px] bg-surface-elevated px-2 py-1 text-sm text-ink">
                        {String(value ?? "")}
                      </span>
                    ) : (
                      <>
                        <input
                          type="text"
                          value={value === null || value === undefined ? "" : String(value)}
                          disabled={disabled}
                          onChange={(e) => updateUnmapped(key, e.target.value)}
                          className="min-w-0 flex-1 rounded-[4px] border border-line-strong bg-surface-sunken px-2.5 py-1 text-base text-ink focus:border-primary focus:outline-none md:text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => removeUnmapped(key)}
                          disabled={disabled}
                          title={t("tools.removeProperty")}
                          aria-label={t("tools.removeProperty")}
                          className="rounded-[2px] p-1 text-ink-faint hover:bg-danger-subtle hover:text-danger"
                        >
                          <X className="size-3.5" aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}

            {!readOnly && (
              <div className="flex flex-col sm:flex-row gap-1.5 pt-2 border-t border-line/60">
                <input
                  type="text"
                  value={newKey}
                  disabled={disabled}
                  onChange={(e) => setNewKey(e.target.value)}
                  placeholder={t("tools.propertyKey")}
                  className="min-w-0 flex-1 rounded-[4px] border border-line-strong bg-surface-sunken px-2.5 py-1 text-base text-ink focus:border-primary focus:outline-none md:text-sm"
                />
                <input
                  type="text"
                  value={newVal}
                  disabled={disabled}
                  onChange={(e) => setNewVal(e.target.value)}
                  placeholder={t("tools.propertyValue")}
                  className="min-w-0 flex-1 rounded-[4px] border border-line-strong bg-surface-sunken px-2.5 py-1 text-base text-ink focus:border-primary focus:outline-none md:text-sm"
                />
                <button
                  type="button"
                  disabled={disabled || !newKey.trim()}
                  onClick={addUnmapped}
                  className="inline-flex items-center justify-center gap-1 rounded-[4px] border border-line-strong bg-surface-elevated px-2.5 py-1 text-sm font-bold text-link hover:bg-surface disabled:opacity-40"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  {t("layers.fields.addCustom")}
                </button>
              </div>
            )}
          </div>
        </details>
      )}
    </div>
  );
}
