import { describe, expect, it } from 'vitest';
import { voucherBuyerEmail, voucherFrom, voucherFromTo } from './voucherPeople';

describe('voucherFromTo', () => {
  it('shows both the buyer and the recipient', () => {
    expect(voucherFromTo({ from_name: 'Anna', buyer_email: 'a@x.be', recipient_name: 'Ben' })).toBe(
      'From Anna to Ben',
    );
  });

  it('falls back to the buyer email when no From name was typed', () => {
    expect(voucherFromTo({ from_name: ' ', buyer_email: 'a@x.be', recipient_name: 'Ben' })).toBe(
      'From a@x.be to Ben',
    );
  });

  it('can show the buyer email next to the name', () => {
    expect(voucherFromTo({ from_name: 'Anna', buyer_email: 'a@x.be', recipient_name: 'Ben' }, true)).toBe(
      'From Anna (a@x.be) to Ben',
    );
    expect(voucherFromTo({ from_name: null, buyer_email: 'a@x.be', recipient_name: 'Ben' }, true)).toBe(
      'From a@x.be to Ben',
    );
  });

  it('handles a missing side', () => {
    expect(voucherFromTo({ from_name: 'Anna', buyer_email: null, recipient_name: null })).toBe('From Anna');
    expect(voucherFromTo({ from_name: null, buyer_email: null, recipient_name: 'Ben' })).toBe('To Ben');
    expect(voucherFromTo({ from_name: null, buyer_email: null, recipient_name: null })).toBe('No names');
  });
});

describe('voucherFrom and voucherBuyerEmail', () => {
  it('only repeats the email when a name is shown instead', () => {
    expect(voucherFrom({ from_name: null, buyer_email: 'a@x.be', recipient_name: null })).toBe('a@x.be');
    expect(voucherBuyerEmail({ from_name: null, buyer_email: 'a@x.be', recipient_name: null })).toBe('');
    expect(voucherBuyerEmail({ from_name: 'Anna', buyer_email: 'a@x.be', recipient_name: null })).toBe('a@x.be');
  });
});
