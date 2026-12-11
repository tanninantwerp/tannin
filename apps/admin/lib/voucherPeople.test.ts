import { describe, expect, it } from 'vitest';
import { voucherBuyerEmail, voucherFrom, voucherFromTo, voucherSentLine, voucherTo } from './voucherPeople';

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

describe('recipient email and where the voucher was sent', () => {
  const online = {
    source: 'online' as const,
    from_name: 'Anna',
    buyer_email: 'a@x.be',
    recipient_name: 'Ben',
    emailed_at: '2026-12-11T13:09:30Z',
  };

  it('puts the recipient email after their name', () => {
    expect(voucherTo({ ...online, recipient_email: 'b@x.be' })).toBe('Ben (b@x.be)');
    expect(voucherTo({ ...online, recipient_name: null, recipient_email: 'b@x.be' })).toBe('b@x.be');
    expect(voucherTo(online)).toBe('Ben');
    expect(voucherFromTo({ ...online, recipient_email: 'b@x.be' }, true)).toBe('From Anna (a@x.be) to Ben (b@x.be)');
    expect(voucherFromTo({ ...online, recipient_email: 'b@x.be' })).toBe('From Anna to Ben');
  });

  it('says whether the recipient got it or only the buyer', () => {
    expect(voucherSentLine(online)).toBe('Only sent to buyer');
    expect(voucherSentLine(online, true)).toBe('Only sent to buyer on 11/12/2026');
    const toBen = { ...online, recipient_email: 'b@x.be', recipient_emailed_at: '2026-12-11T23:30:00Z' };
    expect(voucherSentLine(toBen)).toBe('Sent to recipient');
    // 23:30 UTC is already the 12th in Antwerp.
    expect(voucherSentLine(toBen, true)).toBe('Sent to recipient on 12/12/2026');
    expect(voucherSentLine({ ...online, recipient_email: 'b@x.be' })).toBe('Not sent to recipient yet');
    expect(voucherSentLine({ ...online, emailed_at: null })).toBe('Not emailed yet');
  });

  it('says nothing for a paper voucher from the bar', () => {
    expect(voucherSentLine({ ...online, source: 'bar', buyer_email: null, emailed_at: null })).toBeNull();
  });
});
