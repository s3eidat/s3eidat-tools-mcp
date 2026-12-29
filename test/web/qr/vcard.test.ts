import { describe, expect, it } from 'vitest';
import qrRead from '../../../src/tools/web/qr/qr-scanner.js';
import tool, { vcardPayload } from '../../../src/tools/web/qr/vcard.js';
import { call, tempCtx } from '../../helpers.js';

const ctx = tempCtx();
type Made = { path: string; payload: string; version: number };
type Read = { text: string; type: string; fields: { label: string; value: string }[] };

describe('qr_vcard', () => {
  it('builds a vCard 3.0 with every field', () => {
    expect(vcardPayload({
      firstName: 'Sara', lastName: 'Haddad', phone: '+962 7 9000 0000', email: 'sara@example.com',
      organization: 'S3eidat', jobTitle: 'Designer', website: 'example.com',
    })).toBe([
      'BEGIN:VCARD', 'VERSION:3.0', 'N:Haddad;Sara;;;', 'FN:Sara Haddad', 'ORG:S3eidat', 'TITLE:Designer',
      'TEL;TYPE=CELL:+962 7 9000 0000', 'EMAIL:sara@example.com', 'URL:https://example.com', 'END:VCARD',
    ].join('\r\n'));
  });

  it('escapes commas, semicolons and backslashes in the values', () => {
    const p = vcardPayload({ firstName: 'A;B', lastName: 'C,D', organization: 'Back\\slash, Inc.; Ltd' });
    expect(p).toContain('N:C\\,D;A\\;B;;;');
    expect(p).toContain('FN:A\\;B C\\,D');
    expect(p).toContain('ORG:Back\\\\slash\\, Inc.\\; Ltd');
  });

  it('round-trips through qr_read: starts with BEGIN:VCARD, ends with END:VCARD, keeps the fields', async () => {
    const g = await call<Made>(tool, { firstName: 'Sara', lastName: 'Haddad', phone: '+962 7 9000 0000', email: 'sara@example.com', organization: 'S3eidat', size: 600 }, ctx);
    const r = await call<Read>(qrRead, { image: g.path }, ctx);
    expect(r.text).toBe(g.payload);
    expect(r.text.startsWith('BEGIN:VCARD')).toBe(true);
    expect(r.text.endsWith('END:VCARD')).toBe(true);
    expect(r.type).toBe('Contact');
    expect(r.text).toContain('N:Haddad;Sara;;;');
    expect(r.text).toContain('TEL;TYPE=CELL:+962 7 9000 0000');
    expect(r.text).toContain('EMAIL:sara@example.com');
    expect(r.text).toContain('ORG:S3eidat');
  });

  it('keeps an Arabic name through the round trip', async () => {
    const g = await call<Made>(tool, { firstName: 'سارة', lastName: 'حداد', phone: '+20 100 000 0000', size: 600, format: 'svg' }, ctx);
    const r = await call<Read>(qrRead, { image: g.path }, ctx);
    expect(r.text).toBe(g.payload);
    expect(r.text).toContain('N:حداد;سارة;;;');
    expect(r.text).toContain('FN:سارة حداد');
  });

  it('refuses an empty contact', async () => {
    await expect(call(tool, { jobTitle: 'Designer', website: 'example.com' }, ctx)).rejects.toThrow(/Nothing to save/);
    expect(vcardPayload({ firstName: '   ' })).toBe('');
  });
});
