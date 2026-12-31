/** Full amount in its own currency: ₹1,70,765 or $2,500. */
export function formatMoney(
  amount: number | string | null | undefined,
  currency?: string | null,
): string {
  const code = currency?.trim().toUpperCase() || "INR";
  const value = Number(amount) || 0;
  const locale = code === "INR" ? "en-IN" : "en-US";
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    // Not a currency code the browser knows
    return `${code} ${Math.round(value).toLocaleString(locale)}`;
  }
}
