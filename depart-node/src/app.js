// Assemblage : middlewares, routes, gestion d'erreurs centralisée.
import express from 'express';
import { problemHandler, notFound, methodNotAllowed } from './errors.js';
import { requireJson } from './middleware/validate.js';
import { eventsService } from './services/events.js';
import { ordersService } from './services/orders.js';
import { eventsRouter } from './routes/events.js';
import { ordersRouter } from './routes/orders.js';
import { scansRouter } from './routes/scans.js';

export function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  // Express calcule un ETag faible sur chaque réponse. On le désactive pour
  // n'envoyer que ceux construits à partir de la colonne version.
  app.set('etag', false);

  app.use(requireJson); // 415 si le corps n'est pas annoncé en JSON
  app.use(express.json({ limit: '100kb' })); // 400 si le JSON est mal formé (voir errors.js)

  app.get('/health', (req, res) => res.json({ status: 'ok' }));
  app.all('/health', methodNotAllowed('GET'));
  const events = eventsService(db);
  app.use('/v1/events', eventsRouter(events, 1));
  app.use('/v2/events', eventsRouter(events, 2));
  app.use('/v1', ordersRouter(ordersService(db)));
  app.use('/v1/scans', scansRouter());

  // Toute route inconnue → 404 au format Problem Details
  app.use((req, res) => {
    throw notFound(`Route ${req.method} ${req.path}`);
  });
  app.use(problemHandler); // toujours en dernier
  return app;
}
