// Couche routes : traduit HTTP <-> appels de service. Aucune règle métier ici.
import { Router } from 'express';
import { notAcceptable } from '../errors.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import { EventCreate, EventListQuery, EventPatch } from '../schemas.js';
import { etagOf, toEvent, toEventXml } from '../services/events.js';

export function eventsRouter(events) {
  const r = Router();

  r.get('/', validateQuery(EventListQuery), async (req, res) => {
    // req.validQuery : Express 5 interdit de réécrire req.query.
    const query = req.validQuery;
    const { rows, nextCursor } = await events.list(query);
    if (nextCursor) {
      const params = new URLSearchParams();
      params.set('limit', String(query.limit));
      for (const key of ['status', 'from', 'to', 'q', 'sort']) {
        if (query[key]) params.set(key, query[key]);
      }
      params.set('cursor', nextCursor);
      res.set('Link', `<${req.baseUrl}?${params}>; rel="next"`);
    }
    res.json({ data: rows.map(toEvent), page: { limit: query.limit, nextCursor } });
  });

  r.get('/:id', async (req, res) => {
    const ev = await events.get(req.params.id);
    const etag = etagOf(ev);
    // Même valeur, guillemets compris : la copie du client est à jour.
    if (req.get('If-None-Match') === etag) {
      res.status(304).set('ETag', etag).end();
      return;
    }
    const body = toEvent(ev);
    res.set('ETag', etag);
    // Accept absent : le premier format, JSON. Tout autre type : 406.
    res.format({
      'application/json': () => res.json(body),
      'application/xml': () => res.type('application/xml').send(toEventXml(body)),
      default() {
        throw notAcceptable('Les formats acceptés sont application/json et application/xml');
      },
    });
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
