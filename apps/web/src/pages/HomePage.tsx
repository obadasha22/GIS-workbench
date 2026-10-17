import { useTranslation } from "react-i18next";
import { Navigate } from "react-router";
import { authClient } from "../lib/auth-client";

export default function HomePage() {
  const { t } = useTranslation();
  const session = authClient.useSession();

  if (session.isPending) {
    return null;
  }

  if (!session.data?.user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <div className="rounded-lg border border-line bg-white p-8">
      <h1 className="text-2xl font-bold">{t("home.placeholder")}</h1>
      <p className="mt-2 text-muted">{t("home.phase")}</p>
    </div>
  );
}
