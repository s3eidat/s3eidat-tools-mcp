import { z } from 'zod';
import { defineTool, ToolError } from '../../../registry.js';
import { fileOutputShape, outputPath, returnBase64, writeOutput } from '../../../util/files.js';
import { qrOrThrow, qrSvg, svgToPng, vEsc, withScheme } from './_qr.js';

/**
 * vCard 3.0 (RFC 2426) text for one contact. Commas, semicolons, backslashes and line breaks in the values are
 * escaped, so a name like "Haddad, Sara" stays one value. Returns "" when there is nothing to save.
 */
export function vcardPayload(v: {
  firstName?: string; lastName?: string; phone?: string; email?: string; organization?: string; jobTitle?: string; website?: string;
}): string {
  const t = (s?: string) => (s ?? '').trim();
  const [first, last, phone, email, org, title, web] = [v.firstName, v.lastName, v.phone, v.email, v.organization, v.jobTitle, v.website].map(t);
  if (!first && !last && !phone && !email && !org) return '';
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `N:${vEsc(last)};${vEsc(first)};;;`,
    `FN:${vEsc(`${first} ${last}`.trim() || org || phone || email)}`,
  ];
  if (org) lines.push(`ORG:${vEsc(org)}`);
  if (title) lines.push(`TITLE:${vEsc(title)}`);
  if (phone) lines.push(`TEL;TYPE=CELL:${vEsc(phone)}`);
  if (email) lines.push(`EMAIL:${vEsc(email)}`);
  if (web) lines.push(`URL:${withScheme(web)}`);
  lines.push('END:VCARD');
  return lines.join('\r\n');
}

export default defineTool({
  name: 'qr_vcard',
  title: 'Contact QR code (vCard)',
  description:
    'Make a QR code that saves a contact when scanned with a phone camera: name, phone, email, organisation, job title and ' +
    'website, as a vCard 3.0. Give at least a name, phone, email or organisation. Commas, semicolons and backslashes in ' +
    'the values are escaped, and any language works (the code is UTF-8). Returns a PNG or SVG and the exact text in the code.',
  inputSchema: z.object({
    firstName: z.string().max(200).optional().describe('First name.'),
    lastName: z.string().max(200).optional().describe('Last name.'),
    phone: z.string().max(100).optional().describe('Phone number, e.g. "+962 7 9000 0000".'),
    email: z.string().max(200).optional().describe('Email address.'),
    organization: z.string().max(200).optional().describe('Company or organisation.'),
    jobTitle: z.string().max(200).optional().describe('Job title.'),
    website: z.string().max(500).optional().describe('Website; "https://" is added when no scheme is given.'),
    format: z.enum(['png', 'svg']).optional().default('png').describe('Output format (default png).'),
    size: z.number().int().min(64).max(4096).optional().default(1024).describe('Image width/height in px (default 1024).'),
    margin: z.number().int().min(0).max(16).optional().default(4).describe('Quiet zone in modules (default 4; under 2 may not scan).'),
    ecc: z.enum(['L', 'M', 'Q', 'H']).optional().default('M').describe('Error correction: L 7%, M 15% (default), Q 25%, H 30%.'),
    output: outputPath(),
    returnBase64: returnBase64(),
  }),
  outputSchema: z.object({
    ...fileOutputShape,
    payload: z.string().describe('The exact vCard text in the QR code.'),
    version: z.number(),
    modules: z.number().describe('Modules per side (version × 4 + 17).'),
  }),
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  examples: [
    {
      input: { firstName: 'Sara', lastName: 'Haddad', phone: '+962 7 9000 0000', email: 'sara@example.com', organization: 'S3eidat' },
      note: 'BEGIN:VCARD … N:Haddad;Sara;;; … ORG:S3eidat … END:VCARD',
    },
  ],
  async run(input, ctx) {
    const p = vcardPayload(input);
    if (!p) throw new ToolError('Nothing to save: give at least one of "firstName", "lastName", "phone", "email" or "organization".');
    const qr = qrOrThrow(p, input.ecc);
    const svg = qrSvg(qr, input.size, { fg: '#000000', bg: '#ffffff', shape: 'square', margin: input.margin });
    const data = input.format === 'svg' ? svg : await svgToPng(svg);
    const out = await writeOutput(data, {
      output: input.output, defaultName: `contact-qr.${input.format}`, mimeType: input.format === 'svg' ? 'image/svg+xml' : 'image/png', base64: input.returnBase64,
    }, ctx);
    return { ...out, payload: p, version: qr.version, modules: qr.moduleCount };
  },
});
