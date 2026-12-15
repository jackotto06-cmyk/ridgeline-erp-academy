// Ten-digit document numbers, the way an ERP shows them. The engine keeps short
// ids (PO-4501); the Workbench shows 4500004501 and accepts either form.

const RANGES: Record<string, string> = { PR: '10', PO: '45', SHP: '18', GR: '50', INV: '51', SO: '12', DLV: '80', BIL: '90', CLM: '60', MVT: '49', PLO: '28', PRD: '70' };
const BY_RANGE = Object.fromEntries(Object.entries(RANGES).map(([k, v]) => [v, k]));

export function docNo(id: string): string {
  const m = /^([A-Z]+)-(\d+)$/.exec(id);
  if (!m || !RANGES[m[1]]) return id;
  return RANGES[m[1]] + m[2].padStart(8, '0');
}

/** Turn what a user typed into an engine id, or null if it is not a document number. */
export function parseDocNo(input: string): string | null {
  const v = input.trim().toUpperCase().replace(/\s+/g, '');
  if (/^[A-Z]+-\d+$/.test(v)) return v;
  const m = /^(\d{2})(\d{8})$/.exec(v);
  if (!m || !BY_RANGE[m[1]]) return null;
  return `${BY_RANGE[m[1]]}-${Number(m[2])}`;
}
