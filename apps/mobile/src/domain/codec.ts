// Stable serialization makes retry comparisons independent of object key order.
// Reserved bigint wrapper is only used in this internal typed storage format.
export function encode(value: unknown): string {
 function normalize(v: unknown): unknown {
  if (typeof v === 'bigint') return {$milli:v.toString()};
  if (Array.isArray(v)) return v.map(normalize);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,x])=>[k,normalize(x)]));
  return v;
 }
 return JSON.stringify(normalize(value));
}
export function decode<T>(text:string): T {
 return JSON.parse(text, (_key,value) => value && typeof value === 'object' && Object.keys(value).length === 1 && typeof value.$milli === 'string' ? BigInt(value.$milli) : value) as T;
}
