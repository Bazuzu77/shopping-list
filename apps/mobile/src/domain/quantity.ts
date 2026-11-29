export type Milli = bigint;
export type UnitMode = 'integer' | 'decimal';
export type QuantityResult = {kind:'value';milli:Milli} | {kind:'rounds_to_zero'} | {kind:'invalid';reason:string};
export const MAX_INDIVIDUAL_MILLI = 1_000_000_000n;

export function parseQuantity(text: string, mode: UnitMode): QuantityResult {
  const invalid = (reason: string): QuantityResult => ({kind:'invalid',reason});
  const value = text.trim();
  if (value.length > 100 || !/^\d+(?:[.,]\d+)?$/.test(value)) return invalid('Enter a positive number.');
  const [whole = '', fraction = ''] = value.replace(',', '.').split('.');
  if (mode === 'integer' && /[1-9]/.test(fraction)) return invalid('Use a whole number for this unit.');
  if (!/[1-9]/.test(whole + fraction)) return invalid('Amount must be greater than zero.');
  const milli = BigInt(whole) * 1000n + BigInt((fraction + '000').slice(0,3)) + (Number(fraction[3] ?? '0') >= 5 ? 1n : 0n);
  if (milli > MAX_INDIVIDUAL_MILLI || BigInt(whole) > 1_000_000n || (BigInt(whole) === 1_000_000n && /[1-9]/.test(fraction))) return invalid('Amount is too large.');
  return milli === 0n ? {kind:'rounds_to_zero'} : {kind:'value',milli};
}
export function formatQuantity(milli: Milli): string {
  const fraction = (milli % 1000n).toString().padStart(3,'0').replace(/0+$/, '');
  return (milli / 1000n).toString() + (fraction ? '.' + fraction : '');
}
