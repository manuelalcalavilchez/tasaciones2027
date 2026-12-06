export function safeDownloadName(value, fallback = 'informe.pdf') {
  const source = String(value ?? '').trim() || fallback;
  const safe = source
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 120);
  const name = safe || fallback;
  return name.toLowerCase().endsWith('.pdf') ? name : `${name}.pdf`;
}
