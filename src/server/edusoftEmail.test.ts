import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import test, { after } from 'node:test';
import { createEduSoftEmailRouter } from './edusoftEmail.js';

const providerRequests: Array<{ url: string; init?: RequestInit }> = [];
let providerStatus = 200;
let testClientIp = 1;
process.env.RESEND_API_KEY = 're_test_key';
process.env.EDUSOFT_EMAIL_FROM = 'EduSoft <contact@example.com>';
const app = express();
app.set('trust proxy', 1);
app.use('/api/edusoft/contact', createEduSoftEmailRouter(async (input, init) => {
  providerRequests.push({ url: String(input), init });
  return new Response(null, { status: providerStatus });
}));
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
if (!address || typeof address === 'string') throw new Error('Test server did not bind to a TCP port.');
const endpoint = `http://127.0.0.1:${address.port}/api/edusoft/contact`;
const validRequest = {
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  school: 'Example School',
  role: 'Director',
  message: 'I would like to learn more about EduSoft.',
  phone: '+242 06 123 4567',
  country: 'Congo',
  city: 'Brazzaville',
  studentCountBand: '200-500',
  consent: true,
};

async function post(body: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `192.0.2.${testClientIp++}`, ...headers },
    body: JSON.stringify(body),
  });
  return {
    response,
    data: await response.json() as Record<string, unknown>,
  };
}

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  });
});

test('sends validated requests to the fixed recipient with the submitter as reply-to', async () => {
  const { response, data } = await post(validRequest, { Origin: 'https://lotshangamulumba-creator.github.io' });
  assert.equal(response.status, 200);
  assert.equal(data.success, true);
  assert.equal(response.headers.get('access-control-allow-origin'), 'https://lotshangamulumba-creator.github.io');
  assert.equal(providerRequests.length, 1);
  assert.equal(providerRequests[0]?.url, 'https://api.resend.com/emails');
  assert.equal(providerRequests[0]?.init?.headers && new Headers(providerRequests[0].init.headers).get('authorization'), 'Bearer re_test_key');
  assert.deepEqual(JSON.parse(String(providerRequests[0]?.init?.body)), {
    from: 'EduSoft <contact@example.com>',
    to: ['lotshanga.mulumba@gmail.com'],
    reply_to: 'ada@example.com',
    subject: 'Nouvelle demande EduSoft Worldwide',
    text: [
      'Nouvelle demande EduSoft Worldwide',
      '',
      'Nom : Ada Lovelace',
      'E-mail : ada@example.com',
      'Téléphone / WhatsApp : +242 06 123 4567',
      'Établissement : Example School',
      'Fonction : Director',
      'Pays : Congo',
      'Ville : Brazzaville',
      'Effectif approximatif : 200-500',
      'Consentement : Oui',
      '',
      'Message :',
      'I would like to learn more about EduSoft.',
    ].join('\n'),
  });
});

test('accepts an omitted optional phone number and includes all contact details in the email', async () => {
  const before = providerRequests.length;
  const { response } = await post({ ...validRequest, phone: undefined });
  assert.equal(response.status, 200);
  const email = JSON.parse(String(providerRequests[before]?.init?.body)) as { text: string };
  assert.match(email.text, /Téléphone \/ WhatsApp : Non renseigné/);
  assert.match(email.text, /Pays : Congo/);
  assert.match(email.text, /Ville : Brazzaville/);
  assert.match(email.text, /Effectif approximatif : 200-500/);
  assert.match(email.text, /Consentement : Oui/);
});

test('rejects legacy requests without explicit consent and requests with false consent', async () => {
  const before = providerRequests.length;
  const legacyRequest = {
    name: validRequest.name,
    email: validRequest.email,
    school: validRequest.school,
    role: validRequest.role,
    message: validRequest.message,
  };
  const legacy = await post(legacyRequest);
  assert.equal(legacy.response.status, 400);
  const missingConsent = await post({ ...validRequest, consent: undefined });
  assert.equal(missingConsent.response.status, 400);
  const withoutConsent = await post({ ...validRequest, consent: false });
  assert.equal(withoutConsent.response.status, 400);
  assert.equal(providerRequests.length, before);
});

test('rejects invalid new field sizes and student-count bands without sending email', async () => {
  const before = providerRequests.length;
  for (const invalid of [
    { ...validRequest, phone: '1'.repeat(41) },
    { ...validRequest, phone: '123\r\nBcc: other@example.com' },
    { ...validRequest, country: 'C'.repeat(101) },
    { ...validRequest, country: 'Congo\nCity: Other' },
    { ...validRequest, city: 'B'.repeat(101) },
    { ...validRequest, studentCountBand: '100-200' },
  ]) {
    const result = await post(invalid);
    assert.equal(result.response.status, 400);
  }
  assert.equal(providerRequests.length, before);
});

test('rejects spoofed recipient fields, malformed email addresses, and unapproved origins', async () => {
  const before = providerRequests.length;
  const spoofed = await post({ ...validRequest, to: 'attacker@example.com' });
  assert.equal(spoofed.response.status, 400);
  const invalidEmail = await post({ ...validRequest, email: 'attacker@example.com\r\nBcc: other@example.com' });
  assert.equal(invalidEmail.response.status, 400);
  const invalidOrigin = await post(validRequest, { Origin: 'https://untrusted.example' });
  assert.equal(invalidOrigin.response.status, 403);
  assert.equal(providerRequests.length, before);
});

test('returns JSON for oversized and malformed JSON requests', async () => {
  const tooLarge = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...validRequest, message: 'x'.repeat(20_000) }),
  });
  assert.equal(tooLarge.status, 413);
  assert.equal((await tooLarge.json() as Record<string, unknown>).error, 'La demande dépasse la taille maximale autorisée.');

  const malformed = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"name":',
  });
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json() as Record<string, unknown>).error, 'Le corps de la demande JSON est invalide.');
});

test('requires JSON, handles CORS preflight, and rate-limits requests', async () => {
  const form = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: JSON.stringify(validRequest),
  });
  assert.equal(form.status, 415);

  const preflight = await fetch(endpoint, {
    method: 'OPTIONS',
    headers: {
      Origin: 'http://localhost:5173',
      'Access-Control-Request-Method': 'POST',
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-methods'), 'POST, OPTIONS');

  const rateLimitedApp = express();
  rateLimitedApp.set('trust proxy', 1);
  rateLimitedApp.use('/api/edusoft/contact', createEduSoftEmailRouter(async () => new Response(null, { status: 200 })));
  const rateLimitedServer = rateLimitedApp.listen(0, '127.0.0.1');
  await once(rateLimitedServer, 'listening');
  const rateLimitedAddress = rateLimitedServer.address();
  if (!rateLimitedAddress || typeof rateLimitedAddress === 'string') throw new Error('Rate-limit server did not bind to a TCP port.');
  try {
    const rateLimitedEndpoint = `http://127.0.0.1:${rateLimitedAddress.port}/api/edusoft/contact`;
    for (let attempt = 0; attempt < 5; attempt++) {
      const accepted = await fetch(rateLimitedEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': `192.0.2.${attempt + 1}, 198.51.100.10`,
        },
        body: JSON.stringify(validRequest),
      });
      assert.equal(accepted.status, 200);
    }
    const limited = await fetch(rateLimitedEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '203.0.113.200, 198.51.100.10',
      },
      body: JSON.stringify(validRequest),
    });
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get('retry-after')) > 0);
  } finally {
    await new Promise<void>((resolve, reject) => {
      rateLimitedServer.close(error => error ? reject(error) : resolve());
    });
  }
});

test('reports provider and configuration failures as JSON without exposing provider details', async () => {
  providerStatus = 503;
  const providerFailure = await post(validRequest);
  assert.equal(providerFailure.response.status, 502);
  assert.deepEqual(providerFailure.data, { error: 'Impossible d’envoyer la demande pour le moment.' });
  providerStatus = 200;

  const apiKey = process.env.RESEND_API_KEY;
  delete process.env.RESEND_API_KEY;
  try {
    const unconfigured = await post(validRequest);
    assert.equal(unconfigured.response.status, 503);
    assert.deepEqual(unconfigured.data, { error: 'Le service e-mail n’est pas configuré.' });
  } finally {
    if (apiKey !== undefined) process.env.RESEND_API_KEY = apiKey;
  }
});

test('returns JSON 405 for unsupported methods', async () => {
  const response = await fetch(endpoint, { method: 'GET' });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'POST, OPTIONS');
  assert.deepEqual(await response.json(), { error: 'Cette méthode n’est pas autorisée.' });
});
