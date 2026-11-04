import { useEffect, useState } from "react";
import { FULL_ACCESS, type MyAccess } from "@damascus/shared";
import { portalData } from "../data";
import { usePortalSession } from "../data/session";

// What the signed-in client may see (migration 011). The API already leaves out what is hidden;
// the portal only hides the controls that would lead nowhere: chips, price filters and sorts,
// and the contact button.

const FULL: MyAccess = { restricted: false, rules: FULL_ACCESS, until: null };
const cache = new Map<string, Promise<MyAccess>>();

/** The caller's access; everything until it loads, or when it cannot be read. */
export function useClientAccess(): MyAccess {
  const { user, status } = usePortalSession();
  const key = status === "authenticated" && user ? user.id : null;
  const [access, setAccess] = useState<MyAccess>(FULL);
  useEffect(() => {
    if (!key) {
      setAccess(FULL);
      return;
    }
    let live = true;
    let read = cache.get(key);
    if (!read) {
      read = portalData.myAccess().catch(() => FULL);
      cache.set(key, read);
    }
    void read.then((value) => live && setAccess(value));
    return () => {
      live = false;
    };
  }, [key]);
  return access;
}
