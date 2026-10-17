import { useTranslation } from "react-i18next";

export default function LoginPage() {
  const { t } = useTranslation();

  return (
    <div className="mx-auto mt-16 max-w-sm">
      <form className="rounded-lg border border-line bg-white p-6">
        <h1 className="text-xl font-bold">{t("login.title")}</h1>
        <label className="mt-4 block text-sm">
          {t("login.email")}
          <input
            type="email"
            autoComplete="email"
            className="mt-1 w-full rounded border border-line bg-white px-3 py-2"
          />
        </label>
        <label className="mt-4 block text-sm">
          {t("login.password")}
          <input
            type="password"
            autoComplete="current-password"
            className="mt-1 w-full rounded border border-line bg-white px-3 py-2"
          />
        </label>
        <button
          type="submit"
          disabled
          className="mt-6 w-full rounded bg-primary py-2 text-white opacity-60"
        >
          {t("login.submit")}
        </button>
        <p className="mt-3 text-center text-sm text-muted">{t("login.pending")}</p>
      </form>
    </div>
  );
}
