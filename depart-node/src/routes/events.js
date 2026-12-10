// Couche routes : traduit HTTP <-> appels de service. Aucune règle métier ici.
import { Router } from 'express';
import { validateBody } from '../middleware/validate.js';
import { EventCreate, EventPatch } from '../schemas.js';
import { toEvent } from '../services/events.js';

export function eventsRouter(events) {
  const r = Router();

  r.get('/', async (req, res) => {
    const rows = await events.list();
    res.json({ data: rows.map(toEvent) });
  });

  r.get('/:id', async (req, res) => {
    res.json(toEvent(await events.get(req.params.id)));
  });

  // TODO (étape 2) : POST /v1/events → 201 + en-tête Location + corps de l'événement créé
  r.post('/', validateBody(EventCreate), async (req, res) => {
    res.status(501).json({ title: 'À implémenter' });
  });

  // TODO (étape 3) : PATCH /v1/events/:id → 200 + événement modifié
  r.patch('/:id', validateBody(EventPatch), async (req, res) => {
    res.status(501).json({ title: 'À implémenter' });
  });

  // TODO (étape 4) : DELETE /v1/events/:id → 204 sans corps
  r.delete('/:id', async (req, res) => {
    res.status(501).json({ title: 'À implémenter' });
  });

  return r;
}
