import { useEffect, useRef } from "react";

// Cloudflare Turnstile on the sign-up form (UX-13). The site key is public; the matching secret
// lives in the Worker, which checks every sign-up before Neon Auth sees it. Without the key the
// widget does not load at all, so sample mode, tests and review builds keep working.
export const TURNSTILE_SITE_KEY: string = import.meta.env.VITE_TURNSTILE_SITE_KEY ?? "";
export const TURNSTILE_ENABLED = TURNSTILE_SITE_KEY !== "";

type TurnstileApi = {
  render: (
    target: HTMLElement,
    options: {
      sitekey: string;
      theme?: "light" | "dark" | "auto";
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
    },
  ) => string;
  remove: (widget: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading: Promise<TurnstileApi> | null = null;

/** Loads Cloudflare's script once and answers with the API it defines. */
function loadTurnstile(): Promise<TurnstileApi> {
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.async = true;
    script.defer = true;
    script.addEventListener("load", () => {
      if (window.turnstile) resolve(window.turnstile);
      else reject(new Error("turnstile missing"));
    });
    script.addEventListener("error", () => reject(new Error("turnstile failed")));
    document.head.append(script);
  });
  return loading;
}

/**
 * Renders the challenge and reports its token, or null when it expires or fails. The parent sends
 * the token with the sign-up and must drop it afterwards: a token works once.
 */
export default function Turnstile({ onToken }: { onToken: (token: string | null) => void }) {
  const holder = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!TURNSTILE_ENABLED) return;
    let widget: string | null = null;
    let cancelled = false;
    loadTurnstile()
      .then((turnstile) => {
        if (cancelled || !holder.current) return;
        widget = turnstile.render(holder.current, {
          sitekey: TURNSTILE_SITE_KEY,
          callback: onToken,
          "expired-callback": () => onToken(null),
          "error-callback": () => onToken(null),
        });
      })
      .catch(() => onToken(null));
    return () => {
      cancelled = true;
      if (widget && window.turnstile) window.turnstile.remove(widget);
    };
  }, [onToken]);

  if (!TURNSTILE_ENABLED) return null;
  return <div ref={holder} className="flex justify-center py-1" />;
}
