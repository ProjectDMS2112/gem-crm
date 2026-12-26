import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('@/lib/flows/admin-client', () => ({ supabaseAdmin: () => ({ rpc }) }));

import { __resetRateLimitForTests } from '@/lib/rate-limit';
import { OPTIONS, POST } from './route';

const SHOP = 'https://shop.test';
const send = (body: unknown, origin: string | null = SHOP) =>
  POST(
    new Request('https://crm.test/api/leads', {
      method: 'POST',
      headers: { ...(origin ? { origin } : {}), 'x-real-ip': '1.1.1.1' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
const good = { phone: '98123 45210', name: 'Rahul', consent: true };

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ error: null });
  __resetRateLimitForTests();
  vi.stubEnv('LEADS_ALLOWED_ORIGINS', `${SHOP}, https://other.test`);
  vi.stubEnv('LEADS_ACCOUNT_ID', 'acc');
});

describe('POST /api/leads', () => {
  it('saves a lead and lets the shop read the answer', async () => {
    const res = await send(good);
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe(SHOP);
    expect(rpc).toHaveBeenCalledWith('create_web_lead', {
      p_account: 'acc',
      p: expect.objectContaining({ phone: '919812345210', name: 'Rahul' }),
    });
  });

  it('refuses other websites, and requests with no website', async () => {
    expect((await send(good, 'https://evil.test')).status).toBe(403);
    expect((await send(good, null)).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('thanks bots without saving', async () => {
    expect((await send({ ...good, website: 'spam' })).status).toBe(200);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('names the field that needs fixing', async () => {
    const res = await send({ ...good, phone: '12' });
    expect(res.status).toBe(400);
    expect((await res.json()).field).toBe('phone');
  });

  it('handles junk, oversize and database trouble', async () => {
    expect((await send('not json')).status).toBe(400);
    expect((await send('x'.repeat(10_001))).status).toBe(413);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    rpc.mockResolvedValue({ error: { code: 'X', message: 'secret detail' } });
    const res = await send(good);
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('secret');
  });

  it('slows down a visitor after 10 tries', async () => {
    for (let i = 0; i < 10; i++) await send(good);
    expect((await send(good)).status).toBe(429);
  });

  it('answers the browser pre-check only for the shop', async () => {
    const pre = (origin: string) =>
      OPTIONS(new Request('https://crm.test/api/leads', { method: 'OPTIONS', headers: { origin } }));
    expect((await pre(SHOP)).status).toBe(204);
    expect((await pre('https://evil.test')).status).toBe(403);
  });
});
