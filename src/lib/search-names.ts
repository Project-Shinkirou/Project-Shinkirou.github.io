// Search keys are never used for identity or displayed as the official title.
export function normalizeName(value: string) {
  return value.normalize('NFKC').toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/gu, '')
    .replace(/[\s·・＊*：:！!_.\-‐‑–—−~〜「」『』“”‘’'、，,。]/gu, '');
}

export function containsName(haystack: string, query: string) {
  const key=normalizeName(query);
  if(!key) return false;
  return haystack.split('\n').some(part=>normalizeName(part).includes(key));
}

export function exactName(names: string[], query: string) {
  const key=normalizeName(query);
  return !!key && names.some(name=>normalizeName(name)===key);
}

export function searchNames<T extends { names: string[]; search: string }>(works: T[], query: string) {
  const exact=works.filter(w=>exactName(w.names, query));
  if(exact.length) return exact;
  const key=normalizeName(query);
  if(!key) return [];
  const hits=works.filter(w=>w.names.some(name=>normalizeName(name).includes(key)));
  const other=works.filter(w=>!hits.includes(w) && w.search.includes(query.toLowerCase()));
  return [...hits, ...other].slice(0,6);
}
