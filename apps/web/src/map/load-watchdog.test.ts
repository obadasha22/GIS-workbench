import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runWhenVisible, type VisibilitySource } from "./load-watchdog";

function visibility(initial: DocumentVisibilityState = "visible"): VisibilitySource & {
  change(next: DocumentVisibilityState): void;
  listeners: Set<() => void>;
} {
  const listeners = new Set<() => void>();
  return {
    visibilityState: initial,
    addEventListener: (_type: "visibilitychange", listener: () => void) => {
      listeners.add(listener);
    },
    removeEventListener: (_type: "visibilitychange", listener: () => void) => {
      listeners.delete(listener);
    },
    change(next: DocumentVisibilityState) {
      this.visibilityState = next;
      listeners.forEach((listener) => listener());
    },
    listeners,
  };
}

describe("runWhenVisible", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("fires after the timeout in a visible tab", () => {
    const callback = vi.fn();
    runWhenVisible(callback, 25_000, visibility());
    vi.advanceTimersByTime(24_999);
    expect(callback).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("does not fire while the tab is hidden", () => {
    const callback = vi.fn();
    const source = visibility("hidden");
    runWhenVisible(callback, 25_000, source);
    vi.advanceTimersByTime(120_000);
    expect(callback).not.toHaveBeenCalled();
    source.change("visible");
    vi.advanceTimersByTime(24_999);
    expect(callback).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("restarts the timeout after a hidden period", () => {
    const callback = vi.fn();
    const source = visibility();
    runWhenVisible(callback, 25_000, source);
    vi.advanceTimersByTime(10_000);
    source.change("hidden");
    vi.advanceTimersByTime(600_000);
    expect(callback).not.toHaveBeenCalled();
    source.change("visible");
    vi.advanceTimersByTime(25_000);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("stops cleanly on unmount", () => {
    const callback = vi.fn();
    const source = visibility();
    const stop = runWhenVisible(callback, 25_000, source);
    stop();
    vi.advanceTimersByTime(25_000);
    source.change("visible");
    vi.advanceTimersByTime(25_000);
    expect(callback).not.toHaveBeenCalled();
    expect(source.listeners.size).toBe(0);
  });
});
