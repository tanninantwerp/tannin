import { describe, expect, it } from 'vitest';
import { brusselsDay, clientIp, isCountable, visitorId } from './visitors';

const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1';

describe('visitor counter', () => {
  it('counts a person opening a page', () => {
    expect(isCountable('GET', new Headers({ 'user-agent': ua }))).toBe(true);
  });

  it('leaves out bots, link previews, prefetches and non-GET requests', () => {
    expect(isCountable('GET', new Headers({ 'user-agent': 'Googlebot/2.1' }))).toBe(false);
    expect(isCountable('GET', new Headers({ 'user-agent': 'WhatsApp/2.23' }))).toBe(false);
    expect(isCountable('GET', new Headers({}))).toBe(false);
    expect(isCountable('GET', new Headers({ 'user-agent': ua, 'next-router-prefetch': '1' }))).toBe(false);
    expect(isCountable('GET', new Headers({ 'user-agent': ua, rsc: '1' }))).toBe(false);
    expect(isCountable('GET', new Headers({ 'user-agent': ua, 'sec-purpose': 'prefetch' }))).toBe(false);
    expect(isCountable('POST', new Headers({ 'user-agent': ua }))).toBe(false);
  });

  it("takes the IP address Cloudflare passes on", () => {
    expect(clientIp(new Headers({ 'cf-connecting-ip': '1.2.3.4', 'x-forwarded-for': '9.9.9.9' }))).toBe('1.2.3.4');
    expect(clientIp(new Headers({ 'x-forwarded-for': '5.6.7.8, 10.0.0.1' }))).toBe('5.6.7.8');
  });

  it('gives the same one-way code for the same visitor, another for someone else', async () => {
    const a = await visitorId('secret', '1.2.3.4', ua);
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(await visitorId('secret', '1.2.3.4', ua)).toBe(a);
    expect(await visitorId('secret', '1.2.3.5', ua)).not.toBe(a);
    expect(a).not.toContain('1.2.3.4');
  });

  it('uses the Antwerp date', () => {
    expect(brusselsDay(new Date('2026-12-08T23:30:00Z'))).toBe('2026-12-09');
  });
});
