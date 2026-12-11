// Couche routes : traduit HTTP <-> appels de service. Aucune règle métier ici.
import { createHash } from 'node:crypto';
import { Router } from 'express';
import { notAcceptable, methodNotAllowed } from '../errors.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import { EventCreate, EventCreateV2, EventGetQueryV2, EventListQuery, EventListQueryV2, EventPatch, EventPatchV2 } from '../schemas.js';
import { etagOf, fromV2, projectEvent, toEvent, toEventXml, toV2 } from '../services/events.js';

// Identifiant du client, pour savoir qui appelle encore la v1.
// X-Client-Id s'il est envoyé, sinon une empreinte du jeton, jamais le jeton lui-même.
function clientIdOf(req) {
  const explicit = req.get('X-Client-Id');
  if (explicit) return explicit.replace(/[\r\n]/g, '').slice(0, 64);
  const authorization = req.get('Authorization') ?? '';
  if (authorization.startsWith('Bearer ') && authorization.length > 'Bearer '.length) {
    return createHash('sha256').update(authorization.slice(7)).digest('hex').slice(0, 12);
  }
  return req.ip || 'anonymous';
}

// version 1 ou 2 : mêmes services, autre validation et autre représentation.
export function eventsRouter(events, version = 1) {
  const r = Router();
  const v2 = version === 2;
  const represent = v2 ? toV2 : toEvent;
  const toInput = v2 ? fromV2 : (body) => body;

  // RFC 9745 et RFC 8594 : la v1 annonce sa fin. La v2 n'en porte aucun.
  if (!v2) {
    r.use((req, res, next) => {
      const line = req.originalUrl.replace(/[\r\n]/g, '');
      console.log(`[v1] ${req.method} ${line} client=${clientIdOf(req)}`);
      res.set('Deprecation', '@1796947200');
      res.set('Sunset', 'Wed, 30 Jun 2027 00:00:00 GMT');
      res.append('Link', '</v2/events>; rel="successor-version"');
      next();
    });
  }

  r.get('/', validateQuery(v2 ? EventListQueryV2 : EventListQuery), async (req, res) => {
    // req.validQuery : Express 5 interdit de réécrire req.query.
    const query = req.validQuery;
    const { rows, nextCursor } = await events.list(query);
    if (nextCursor) {
      const params = new URLSearchParams();
      params.set('limit', String(query.limit));
      for (const key of ['status', 'from', 'to', 'q', 'sort', 'fields']) {
        if (!query[key]) continue;
        params.set(key, Array.isArray(query[key]) ? query[key].join(',') : query[key]);
      }
      params.set('cursor', nextCursor);
      res.append('Link', `<${req.baseUrl}?${params}>; rel="next"`);
    }
    const data = rows.map((row) => projectEvent(represent(row), query.fields));
    res.json({ data, page: { limit: query.limit, nextCursor } });
  });

  r.get('/:id', ...(v2 ? [validateQuery(EventGetQueryV2)] : []), async (req, res) => {
    const ev = await events.get(req.params.id);
    const etag = etagOf(ev);
    // Même valeur, guillemets compris : la copie du client est à jour.
    if (req.get('If-None-Match') === etag) {
      res.status(304).set('ETag', etag).end();
      return;
    }
    const body = projectEvent(represent(ev), req.validQuery?.fields);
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

  r.post('/', validateBody(v2 ? EventCreateV2 : EventCreate), async (req, res) => {
    const ev = await events.create(toInput(req.body));
    res.status(201).location(`${req.baseUrl}/${ev.id}`).set('ETag', etagOf(ev)).json(represent(ev));
  });

  r.patch('/:id', validateBody(v2 ? EventPatchV2 : EventPatch), async (req, res) => {
    const ev = await events.update(req.params.id, toInput(req.body), req.get('If-Match'));
    res.set('ETag', etagOf(ev)).json(represent(ev));
  });

  r.delete('/:id', async (req, res) => {
    await events.remove(req.params.id);
    res.status(204).end();
  });

  r.all('/', methodNotAllowed('GET, POST'));
  r.all('/:id', methodNotAllowed('GET, PATCH, DELETE'));

  return r;
}
