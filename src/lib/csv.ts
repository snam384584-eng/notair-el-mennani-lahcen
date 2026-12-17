/**
 * Neutralizes spreadsheet formula injection (CSV/Excel cells beginning with =, +, -, @, \t, \r)
 * while preserving plain finite numbers as standard numeric cells.
 */
export function sanitizeCsvCell(value: unknown): string {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '""';
  }
  const raw = String(value ?? '');
  const formulaNeutralized = /^[\s\u0000]*[=+\-@\t\r]/.test(raw)
    ? `'${raw}`
    : raw;
  return `"${formulaNeutralized.replace(/"/g, '""')}"`;
}
