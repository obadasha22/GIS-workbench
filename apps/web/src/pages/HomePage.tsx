import { authClient } from "../lib/auth-client";
import MapWorkspace from "../map/MapWorkspace";
import PreviewPage from "./PreviewPage";

export default function HomePage() {
  const session = authClient.useSession();

  if (session.isPending || !session.data?.user) {
    return <PreviewPage />;
  }

  return <MapWorkspace userId={session.data.user.id} />;
}
