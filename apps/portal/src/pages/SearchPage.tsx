import { useTranslation } from "react-i18next";

export default function SearchPage() {
  const { t } = useTranslation();
  return <h1 className="p-4 text-lg font-semibold">{t("search.title")}</h1>;
}
