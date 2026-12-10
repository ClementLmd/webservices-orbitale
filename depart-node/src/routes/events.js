// Couche routes : traduit HTTP <-> appels de service. Aucune règle métier ici.
import { Router } from 'express';
import { validateBody } from '../middleware/validate.js';
import { EventCreate, EventPatch } from '../schemas.js';
import { etagOf, toEvent } from '../services/events.js';

export function eventsRouter(events) {
  const r = Router();

  r.get('/', async (req, res) => {
    const rows = await events.list();
    res.json({ data: rows.map(toEvent) });
  });

  r.get('/:id', async (req, res) => {
    const ev = await events.get(req.params.id);
    const etag = etagOf(ev);
    // Même valeur, guillemets compris : la copie du client est à jour.
    if (req.get('If-None-Match') === etag) {
      res.status(304).set('ETag', etag).end();
      return;
    }
    res.set('ETag', etag).json(toEvent(ev));
  });

  r.post('/', validateBody(EventCreate), async (req, res) => {
    const ev = await events.create(req.body);
    res.status(201).location(`/v1/events/${ev.id}`).set('ETag', etagOf(ev)).json(toEvent(ev));
  });

  r.patch('/:id', validateBody(EventPatch), async (req, res) => {
    const ev = await events.update(req.params.id, req.body, req.get('If-Match'));
    res.set('ETag', etagOf(ev)).json(toEvent(ev));
  });

  r.delete('/:id', async (req, res) => {
    await events.remove(req.params.id);
    res.status(204).end();
  });

  return r;
}
