export interface VisibilitySource {
  visibilityState: DocumentVisibilityState;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
}

/**
 * Run `callback` after `timeoutMs` of visible time. Browsers heavily throttle timers in
 * hidden tabs, so a plain setTimeout can fire the moment the user returns and report a
 * healthy map as failed. Pausing on `visibilitychange` keeps the watchdog honest.
 */
export function runWhenVisible(
  callback: () => void,
  timeoutMs: number,
  visibility: VisibilitySource = document,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const clear = () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };
  const fire = () => {
    timer = undefined;
    if (!stopped) callback();
  };
  const arm = () => {
    clear();
    if (!stopped && visibility.visibilityState === "visible") timer = setTimeout(fire, timeoutMs);
  };
  const onChange = () => arm();
  visibility.addEventListener("visibilitychange", onChange);
  arm();
  return () => {
    stopped = true;
    clear();
    visibility.removeEventListener("visibilitychange", onChange);
  };
}
