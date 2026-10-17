import { useTranslation } from "react-i18next";

export default function HomePage() {
  const { t } = useTranslation();

  return (
    <div className="rounded-lg border border-line bg-white p-8">
      <h1 className="text-2xl font-bold">{t("home.placeholder")}</h1>
      <p className="mt-2 text-muted">{t("home.phase")}</p>
    </div>
  );
}
