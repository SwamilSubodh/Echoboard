const format = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", ...options });
  return (date: Date) => formatter.format(date);
};

export const formatDate = format({ dateStyle: "medium" });
export const formatDateTime = format({ dateStyle: "medium", timeStyle: "short" });
// Usage months are in UTC, so show them in UTC too.
export const formatMonth = format({ month: "long", year: "numeric", timeZone: "UTC" });
