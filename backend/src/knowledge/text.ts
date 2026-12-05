// Pure text helpers — no database dependency. Safe to unit test.

export function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')     // strip accents (French, Arabic diacritics)
    .toLowerCase()
    .replace(/ة/g, 'ه')          // Arabic ta marbuta → ha
    .replace(/ى/g, 'ي')          // alef maqsura → ya
    .replace(/['']/g, "'");
}

export function tokenize(s: string): string[] {
  return normalize(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/** Returns true when a and b differ by at most one insert, delete or replace. */
export function oneEditApart(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const skipA = a.length >= b.length ? 1 : 0;
  const skipB = b.length >= a.length ? 1 : 0;
  return a.slice(i + skipA) === b.slice(i + skipB);
}

export function chunk(text: string, size = 900): string[] {
  const out: string[] = [];
  let cur = '';
  for (const para of text.split(/\r?\n\s*\r?\n/)) {
    let p = para.trim();
    if (!p) continue;
    if (cur && cur.length + p.length > size) { out.push(cur); cur = ''; }
    while (p.length > size) {
      let cut = p.lastIndexOf(' ', size);
      if (cut <= 0) cut = size;
      out.push(p.slice(0, cut));
      p = p.slice(cut).trim();
    }
    cur = cur ? `${cur}\n\n${p}` : p;
  }
  if (cur) out.push(cur);
  return out;
}
