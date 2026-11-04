const DAY_MS = 86_400_000;

/**
 * Whole days left until an auction or tender closes, counting a part day as a day; null once
 * it has closed.
 */
export function daysLeft(deadline: string, now = new Date()): number | null {
  const left = new Date(deadline).getTime() - now.getTime();
  return left > 0 ? Math.ceil(left / DAY_MS) : null;
}

/** `https://wa.me/` takes the number's digits only. */
export function whatsappUrl(phone: string): string {
  return `https://wa.me/${phone.replace(/\D/g, "")}`;
}
