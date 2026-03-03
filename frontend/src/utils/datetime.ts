export function parseServerDate(input?: string): Date {
  if (!input) return new Date(0);

  const value = input.trim();

  // SQLite datetime('now') style: "YYYY-MM-DD HH:mm:ss" (UTC without timezone marker)
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) {
    return new Date(value.replace(' ', 'T') + 'Z');
  }

  // ISO without timezone marker: "YYYY-MM-DDTHH:mm:ss" -> treat as UTC
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(value)) {
    return new Date(value + 'Z');
  }

  return new Date(value);
}
