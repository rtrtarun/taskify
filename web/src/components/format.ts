/** How long ago a time was, in one short mono token: "now", "5m", "3h", "2d", "6w". */
export function shortAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "-";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return iso;
  const min = Math.max(0, Math.round((now - t) / 60_000));
  if (min < 1) return "now";
  if (min < 60) return `${min}m`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h}h`;
  const d = Math.round(h / 24);
  if (d < 14) return `${d}d`;
  return `${Math.round(d / 7)}w`;
}

/** A date as "Mon 4 Jan", in UTC, the zone the due field is edited in. */
export function shortDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

/** The last four characters of an ID, a short handle that fits a mono column. */
export function shortId(id: string): string {
  return id.slice(-4);
}

/** A value made safe to put between the double quotes of a CSS attribute selector. */
export function quoteAttr(v: string): string {
  return v.replace(/["\\]/g, "\\$&");
}
