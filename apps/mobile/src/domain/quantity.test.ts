import { describe, expect, it } from 'vitest';
import { parseQuantity, formatQuantity } from './quantity';
describe('quantity input', () => {
  it.each([['1,2345',1235n],['1.2344',1234n],['2',2000n],['0.0005',1n],['1000000',1000000000n]] as const)('parses %s exactly', (text, milli) => {
    expect(parseQuantity(text, 'decimal')).toEqual({kind:'value',milli});
  });
  it('asks when a positive amount rounds to zero', () => {
    expect(parseQuantity('0.0004','decimal')).toEqual({kind:'rounds_to_zero'});
  });
  it.each(['','0','-1','1,2.3','1e3','hello','1000000.001'])('rejects %s', text => {
    expect(parseQuantity(text,'decimal').kind).toBe('invalid');
  });
  it('rejects fractional cartons before rounding', () => {
    expect(parseQuantity('1.0001','integer').kind).toBe('invalid');
    expect(parseQuantity('1.5','integer').kind).toBe('invalid');
    expect(parseQuantity('2','integer')).toEqual({kind:'value',milli:2000n});
  });
  it('formats exact values for display', () => {
    expect(formatQuantity(1235n)).toBe('1.235');
    expect(formatQuantity(2000n)).toBe('2');
    expect(formatQuantity(0n)).toBe('0');
  });
});
