import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { apiRouter } from './src/server/routes.js';
import { db } from './src/server/db.js';
import { createEduSoftEmailRouter } from './src/server/edusoftEmail.js';

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // Railway terminates the public connection before forwarding one trusted proxy hop.
  app.set('trust proxy', 1);

  // Keep the public EduSoft endpoint's body limit independent from ERP API payloads.
  app.use('/api/edusoft/contact', createEduSoftEmailRouter());

  // Middlewares de base
  app.use(express.json({ limit: '20mb' }));
  app.use(express.urlencoded({ extended: true, limit: '20mb' }));

  // En-têtes CORS et sécurité de base
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Ne pas restreindre X-Frame-Options pour permettre le rendu dans l'iframe AI Studio
    next();
  });

  // Health check
  app.get('/api/health', (_req, res) => {
    const data = db.getData();
    const databaseReady = Boolean(
      data &&
      typeof data.schoolId === 'string' &&
      Array.isArray(data.users) &&
      Array.isArray(data.students) &&
      Array.isArray(data.grades)
    );

    res.status(databaseReady ? 200 : 503).json({
      status: databaseReady ? 'ok' : 'error',
      platform: 'MonPilot School ERP',
      version: '2.0.0',
      checks: { database: databaseReady ? 'ok' : 'error' },
      timestamp: new Date().toISOString()
    });
  });

  // Servir les fichiers statiques de public/
  app.use(express.static(path.join(process.cwd(), 'public')));

  // Monter les routes API REST
  app.use('/api', apiRouter);

  // Vite middleware pour développement ou fichiers statiques en production
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.join(process.cwd(), 'dist');
    const indexPath = path.join(distPath, 'index.html');
    if (!fs.existsSync(indexPath)) {
      throw new Error('Build de production absent : exécutez "npm run build" avant "npm start".');
    }

    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(indexPath);
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[MonPilot Server] Mode ${process.env.NODE_ENV === 'production' ? 'production (dist)' : 'développement (Vite)'} sur http://0.0.0.0:${PORT}`);
  });
}

startServer().catch(err => {
  console.error('[MonPilot Server] Erreur fatale au démarrage du serveur:', err);
  process.exitCode = 1;
});
