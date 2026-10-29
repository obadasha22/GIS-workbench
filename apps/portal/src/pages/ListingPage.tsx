import { useTranslation } from "react-i18next";
import { Link } from "react-router";

export default function ListingPage() {
  const { t } = useTranslation();
  return (
    <Link to="/" className="p-4 text-primary">
      {t("listing.back")}
    </Link>
  );
}
