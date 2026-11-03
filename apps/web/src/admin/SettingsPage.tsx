import { useState } from "react";
import { useTranslation } from "react-i18next";
import { phoneSchema, SETTING_KEYS, type Setting, type SettingKey } from "@damascus/shared";
import { RequireAccess } from "./AdminLayout";
import { sampleUsers } from "./data/store";
import { useFormat } from "./format";
import { errorCode, useLoad, useSession } from "./session";
import { Button, Field, FormMessage, inputClass } from "./ui";

/** /admin/settings (V4-7, admin): the team's phone and WhatsApp numbers. */
export default function SettingsPage() {
  return (
    <RequireAccess page="settings">
      <TeamSettings />
    </RequireAccess>
  );
}

function TeamSettings() {
  const { t } = useTranslation();
  const settings = useLoad((back) => back.settings(), []).data;
  return (
    <section className="mx-auto max-w-2xl space-y-4 p-4 md:p-6">
      <h1 className="text-lg font-bold text-ink">{t("admin.settings.title")}</h1>
      <p className="text-sm text-ink-muted">{t("admin.settings.hint")}</p>
      {settings &&
        SETTING_KEYS.map((key) => (
          <SettingField key={key} settingKey={key} setting={settings.find((s) => s.key === key)} />
        ))}
    </section>
  );
}

/** Spaces, dashes and brackets are dropped; the number must then be E.164. */
const compact = (value: string) => value.replace(/[\s\-()]/g, "");

function SettingField({ settingKey, setting }: { settingKey: SettingKey; setting?: Setting }) {
  const { t } = useTranslation();
  const { data, changed } = useSession();
  const format = useFormat();
  const [value, setValue] = useState(setting?.value ?? "");
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const id = `setting-${settingKey}`;

  async function save(next: string | null) {
    setMessage(null);
    if (next !== null && !phoneSchema.safeParse(next).success) {
      setMessage({ tone: "error", text: t("admin.settings.format") });
      return;
    }
    setBusy(true);
    try {
      await data.putSetting(settingKey, { value: next, version: setting?.version ?? 0 });
      setValue(next ?? "");
      setMessage({ tone: "ok", text: t("admin.settings.saved") });
      changed();
    } catch (e) {
      setMessage({ tone: "error", text: t(`admin.errors.${errorCode(e)}`) });
    } finally {
      setBusy(false);
    }
  }

  const name = sampleUsers.find((user) => user.id === setting?.updatedBy)?.displayName;
  return (
    <div className="space-y-2 rounded-xl border border-line bg-surface-elevated p-3">
      <Field label={t(`admin.settings.${settingKey}`)}>
        <input
          id={id}
          type="tel"
          dir="ltr"
          className={inputClass}
          placeholder={t("admin.settings.placeholder")}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <span className="mt-1 block font-normal text-ink-faint">{t("admin.settings.format")}</span>
      </Field>
      <p className="text-xs text-ink-faint">
        {setting
          ? t("admin.settings.updated", {
              when: format.dateTime(setting.updatedAt),
              name: `⁨${name ?? setting.updatedBy}⁩`,
            })
          : t("admin.settings.notSet")}
      </p>
      {message && <FormMessage tone={message.tone}>{message.text}</FormMessage>}
      <div className="flex gap-2">
        <Button
          tone="primary"
          disabled={busy || !value.trim()}
          onClick={() => save(compact(value))}
        >
          {t("admin.settings.save")}
        </Button>
        {setting?.value && (
          <Button
            disabled={busy}
            onClick={() => {
              setValue("");
              void save(null);
            }}
          >
            {t("admin.settings.clear")}
          </Button>
        )}
      </div>
    </div>
  );
}
