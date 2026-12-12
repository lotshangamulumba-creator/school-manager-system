import express, { Request, Response, Router } from 'express';

const RECIPIENT = 'lotshanga.mulumba@gmail.com';
const RESEND_EMAILS_URL = 'https://api.resend.com/emails';
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 5;
const MAX_TRACKED_CLIENTS = 10_000;
const STUDENT_COUNT_BANDS = ['<200', '200-500', '500-1000', '>1000'] as const;
type StudentCountBand = typeof STUDENT_COUNT_BANDS[number];
const ALLOWED_ORIGINS = new Set([
  'https://lotshangamulumba-creator.github.io',
  'http://localhost:3000',
  'http://localhost:4173',
  'http://localhost:5173',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:4173',
  'http://127.0.0.1:5173',
]);

interface ContactRequest {
  name: string;
  email: string;
  school: string;
  role: string;
  message: string;
  phone: string;
  country: string;
  city: string;
  studentCountBand: typeof STUDENT_COUNT_BANDS[number];
  consent: true;
}

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function textField(value: unknown, minLength: number, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  if (
    normalized.length < minLength ||
    normalized.length > maxLength ||
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(normalized)
  ) {
    return null;
  }
  return normalized;
}

function isStudentCountBand(value: unknown): value is StudentCountBand {
  return typeof value === 'string' && STUDENT_COUNT_BANDS.some(band => band === value);
}

function validateRequest(value: unknown): ContactRequest | null {
  if (!isRecord(value)) return null;
  const requiredFields = ['name', 'email', 'school', 'role', 'message', 'country', 'city', 'studentCountBand', 'consent'];
  const allowedFields = [...requiredFields, 'phone'];
  if (
    requiredFields.some(key => !Object.prototype.hasOwnProperty.call(value, key)) ||
    Object.keys(value).some(key => !allowedFields.includes(key))
  ) {
    return null;
  }

  const name = textField(value.name, 2, 100);
  const email = textField(value.email, 3, 254);
  const school = textField(value.school, 2, 150);
  const role = textField(value.role, 2, 100);
  const message = textField(value.message, 10, 5000);
  const phone = value.phone === undefined ? '' : textField(value.phone, 0, 40);
  const country = textField(value.country, 2, 100);
  const city = textField(value.city, 2, 100);
  const studentCountBand = value.studentCountBand;
  if (
    !name ||
    !email ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !school ||
    !role ||
    !message ||
    phone === null ||
    !country ||
    !city ||
    !isStudentCountBand(studentCountBand) ||
    value.consent !== true ||
    /[\r\n]/.test(phone) ||
    /[\r\n]/.test(country) ||
    /[\r\n]/.test(city) ||
    /[\r\n]/.test(name) ||
    /[\r\n]/.test(school) ||
    /[\r\n]/.test(role)
  ) {
    return null;
  }

  return { name, email, school, role, message, phone, country, city, studentCountBand, consent: true };
}

function applyCors(router: Router) {
  router.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const origin = req.get('Origin');
    if (origin) {
      if (!ALLOWED_ORIGINS.has(origin)) {
        return res.status(403).json({ error: 'Cette origine n’est pas autorisée.' });
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.vary('Origin');
    }

    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Access-Control-Max-Age', '600');
      return res.status(204).end();
    }
    return next();
  });
}

export function createEduSoftEmailRouter(fetchImpl: typeof fetch = fetch): Router {
  const router = Router();
  const rateLimits = new Map<string, RateLimitEntry>();
  let requestsSinceCleanup = 0;
  const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [ip, entry] of rateLimits) {
      if (entry.resetAt <= now) rateLimits.delete(ip);
    }
  }, RATE_LIMIT_WINDOW_MS);
  cleanupInterval.unref();
  applyCors(router);

  router.post(
    '/',
    (req, res, next) => {
      if (!req.is('application/json')) {
        return res.status(415).json({ error: 'Le contenu doit être envoyé en JSON.' });
      }
      return next();
    },
    express.json({ limit: '16kb', strict: true }),
    (req: Request, res: Response, next) => {
      const now = Date.now();
      const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
      let entry = rateLimits.get(clientIp);

      if (++requestsSinceCleanup >= 100) {
        requestsSinceCleanup = 0;
        for (const [ip, candidate] of rateLimits) {
          if (candidate.resetAt <= now) rateLimits.delete(ip);
        }
      }

      if (!entry || entry.resetAt <= now) {
        if (rateLimits.size >= MAX_TRACKED_CLIENTS && !rateLimits.has(clientIp)) {
          for (const [ip, candidate] of rateLimits) {
            if (candidate.resetAt <= now) rateLimits.delete(ip);
          }
          if (rateLimits.size >= MAX_TRACKED_CLIENTS) {
            return res.status(503).json({ error: 'Le service est temporairement indisponible.' });
          }
        }
        entry = { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
        rateLimits.set(clientIp, entry);
      }

      if (entry.count >= RATE_LIMIT_MAX_REQUESTS) {
        res.setHeader('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
        return res.status(429).json({ error: 'Trop de demandes. Réessayez un peu plus tard.' });
      }

      entry.count += 1;
      return next();
    },
    async (req, res) => {
      const contact = validateRequest(req.body);
      if (!contact) {
        return res.status(400).json({
          error: 'Vérifiez les champs du formulaire et confirmez le consentement.',
        });
      }

      const apiKey = process.env.RESEND_API_KEY?.trim();
      const from = process.env.EDUSOFT_EMAIL_FROM?.trim();
      if (
        !apiKey ||
        /[\u0000-\u0020\u007F]/.test(apiKey) ||
        apiKey.length > 512 ||
        !from ||
        /[\u0000-\u001F\u007F]/.test(from) ||
        from.length > 320
      ) {
        return res.status(503).json({ error: 'Le service e-mail n’est pas configuré.' });
      }

      const text = [
        'Nouvelle demande EduSoft Worldwide',
        '',
        `Nom : ${contact.name}`,
        `E-mail : ${contact.email}`,
        `Téléphone / WhatsApp : ${contact.phone || 'Non renseigné'}`,
        `Établissement : ${contact.school}`,
        `Fonction : ${contact.role}`,
        `Pays : ${contact.country}`,
        `Ville : ${contact.city}`,
        `Effectif approximatif : ${contact.studentCountBand}`,
        `Consentement : ${contact.consent ? 'Oui' : 'Non'}`,
        '',
        'Message :',
        contact.message,
      ].join('\n');

      try {
        const providerResponse = await fetchImpl(RESEND_EMAILS_URL, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from,
            to: [RECIPIENT],
            reply_to: contact.email,
            subject: 'Nouvelle demande EduSoft Worldwide',
            text,
          }),
          signal: AbortSignal.timeout(10_000),
        });

        if (!providerResponse.ok) {
          console.error(`[EduSoft email] Resend returned HTTP ${providerResponse.status}.`);
          return res.status(502).json({ error: 'Impossible d’envoyer la demande pour le moment.' });
        }
      } catch {
        console.error('[EduSoft email] Resend request failed.');
        return res.status(502).json({ error: 'Impossible d’envoyer la demande pour le moment.' });
      }

      return res.status(200).json({
        success: true,
        message: 'Votre demande a bien été envoyée.',
      });
    },
  );

  router.all('/', (_req, res) => {
    res.setHeader('Allow', 'POST, OPTIONS');
    return res.status(405).json({ error: 'Cette méthode n’est pas autorisée.' });
  });

  router.use((error: unknown, _req: Request, res: Response, next: (error?: unknown) => void) => {
    if (!isRecord(error)) return next(error);
    if (error.type === 'entity.too.large') {
      return res.status(413).json({ error: 'La demande dépasse la taille maximale autorisée.' });
    }
    if (error.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Le corps de la demande JSON est invalide.' });
    }
    return next(error);
  });

  return router;
}
