// Shared by the server and the screens, so the confirmation shows the exact serial.
// Same form as in the studio's Google Sheet, with the initials from Settings: PA-26-014-LE-01/25, -AP-01/03, -OE-0001.
const pad = (n, width) => String(n).padStart(width, '0');
const outOf = (number, total) => {
  const width = Math.max(2, String(total).length);
  return `${pad(number, width)}/${pad(total, width)}`;
};

export function formatSerial({ initials, year, code, kind, number, le_cap, ap_count }) {
  const head = `${initials}-${pad(year % 100, 2)}-${pad(code, 3)}-${kind}`;
  if (kind === 'LE') return `${head}-${outOf(number, le_cap)}`;
  if (kind === 'AP') return `${head}-${outOf(number, ap_count)}`;
  return `${head}-${pad(number, 4)}`;
}
