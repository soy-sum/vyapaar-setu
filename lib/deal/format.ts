/** Indian digit grouping: 856680 -> "8,56,680". Written out so it never depends on locale data. */
export function formatNumber(value: number): string {
  const fixed = Number.isInteger(value) ? String(Math.abs(value)) : Math.abs(value).toFixed(2);
  const [whole, fraction] = fixed.split(".");
  const last = whole.slice(-3);
  const rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+$)/g, ",");
  const grouped = rest ? `${rest},${last}` : last;
  return `${value < 0 ? "-" : ""}${grouped}${fraction ? `.${fraction}` : ""}`;
}

export const formatINR = (value: number): string => (value < 0 ? `-₹${formatNumber(-value)}` : `₹${formatNumber(value)}`);
