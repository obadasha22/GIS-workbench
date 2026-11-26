import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SETTING_KEYS, settingInputSchema, type Setting, type SettingKey } from "@damascus/shared";
import { RequireAccess } from "./AdminLayout";
import { errorCode, useLoad, useSession } from "./session";
import { Button, Field, FormMessage, inputClass } from "./ui";

export default function SettingsPage() {
  return (
    <RequireAccess page="settings">
      <TeamSettings />
    </RequireAccess>
  );
}

function TeamSettings() {
  const { t } = useTranslation();
  const { data } = useSession();
  const settings = useLoad((back) => back.settings(), []);
  return (
    <section className="max-w-2xl space-y-5 p-4 md:p-6">
      <div>
        <h1 className="text-2xl font-bold text-ink">{t("admin.settings.title")}</h1>
        <p className="mt-2 text-base text-ink-muted">{t("admin.settings.intro")}</p>
      </div>
      {settings.error && (
        <FormMessage tone="error">{t(`admin.errors.${settings.error}`)}</FormMessage>
      )}
      {!settings.data && !settings.error && <p role="status">{t("admin.loading")}</p>}
      {settings.data &&
        SETTING_KEYS.map((key) => (
          <SettingForm
            key={key}
            settingKey={key}
            initial={settings.data?.find((x) => x.key === key)}
            save={(value, version) => data.putSetting(key, { value, version })}
          />
        ))}
    </section>
  );
}

function SettingForm({
  settingKey,
  initial,
  save,
}: {
  settingKey: SettingKey;
  initial?: Setting;
  save(value: string | null, version: number): Promise<Setting>;
}) {
  const { t } = useTranslation();
  const [value, setValue] = useState(initial?.value ?? "");
  const [version, setVersion] = useState(initial?.version ?? 0);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ error: string } | "saved" | null>(null);
  return (
    <form
      className="space-y-3 rounded-[4px] border border-line-strong bg-surface-elevated p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (saving) return;
        const parsed = settingInputSchema.safeParse({ value: value.trim() || null, version });
        if (!parsed.success) {
          setMessage({ error: "invalid_input" });
          return;
        }
        setSaving(true);
        setMessage(null);
        void save(parsed.data.value, parsed.data.version)
          .then(
            (setting) => {
              setVersion(setting.version);
              setValue(setting.value ?? "");
              setMessage("saved");
            },
            (cause: unknown) => setMessage({ error: errorCode(cause) }),
          )
          .finally(() => setSaving(false));
      }}
    >
      <Field label={t(`admin.settings.${settingKey}`)}>
        <input
          type="tel"
          autoComplete="tel"
          dir="ltr"
          className={`${inputClass} min-h-11`}
          value={value}
          disabled={saving}
          maxLength={16}
          aria-describedby={`${settingKey}-hint`}
          onChange={(e) => {
            setValue(e.target.value);
            setMessage(null);
          }}
        />
      </Field>
      <p id={`${settingKey}-hint`} className="text-sm text-ink-muted">
        {t("admin.settings.numberHint")}
      </p>
      {message && (
        <FormMessage tone={message === "saved" ? "ok" : "error"}>
          {message === "saved" ? t("admin.settings.saved") : t(`admin.errors.${message.error}`)}
        </FormMessage>
      )}
      <Button className="min-h-11" type="submit" tone="primary" disabled={saving}>
        {t(saving ? "admin.saving" : "admin.save")}
      </Button>
    </form>
  );
}
