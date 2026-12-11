// Couche service : les règles métier des événements, sans rien savoir d'Express ni de HTTP.
import { randomUUID } from 'node:crypto';
import { conflict, invalid, notFound, preconditionFailed, preconditionRequired } from '../errors.js';

const now = () => new Date().toISOString();

// Représentation exposée par l'API (contrat) ≠ ligne en base (snake_case, colonnes internes)
// ETag fort. Les guillemets font partie de la valeur (RFC 9110) :
// "ev-6f1c2b8e-v3" identifie la version 3 de l'événement dont l'id commence par 6f1c2b8e.
export function etagOf(ev) {
  return `"ev-${ev.id.slice(0, 8)}-v${ev.version}"`;
}

export function toEvent(ev) {
  return {
    id: ev.id,
    title: ev.title,
    description: ev.description ?? null,
    venue: ev.venue,
    startsAt: ev.starts_at,
    capacity: ev.capacity,
    remaining: ev.capacity - ev.sold,
    price: ev.price_cents,
    currency: ev.currency,
    status: ev.status,
    createdAt: ev.created_at,
    updatedAt: ev.updated_at,
  };
}

// La v2 est une autre vue de la même ligne. title devient name, le prix un objet.
export function toV2(ev) {
  const { title, price, currency, ...rest } = toEvent(ev);
  return { ...rest, name: title, price: { amount: price, currency } };
}

export function projectEvent(event, fields) {
  if (!fields) return event;
  return Object.fromEntries(fields.map((key) => [key, event[key]]));
}

// L'entrée v2 redevient le format du service : title, et un prix en centimes.
export function fromV2(input) {
  const { name, price, ...rest } = input;
  const out = { ...rest };
  if (name !== undefined) out.title = name;
  if (price !== undefined) {
    out.price = price.amount;
    out.currency = price.currency;
  }
  return out;
}

const xmlText = (value) => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&apos;');

// Les noms d'éléments viennent des clés de la représentation, pas d'une saisie.
// Un objet (le prix v2) devient des éléments imbriqués.
function xmlElements(value) {
  return Object.entries(value).map(([key, item]) => {
    if (item !== null && typeof item === 'object') return `<${key}>${xmlElements(item)}</${key}>`;
    if (item === null || item === undefined) return `<${key}/>`;
    return `<${key}>${xmlText(item)}</${key}>`;
  }).join('');
}

export function toEventXml(event) {
  return `<?xml version="1.0" encoding="UTF-8"?><event>${xmlElements(event)}</event>`;
}

// Curseur opaque : base64url du JSON [starts_at, id] du dernier élément renvoyé.
// Le tri (starts_at, id) est total : à date égale, l'identifiant départage.
function encodeCursor(ev) {
  return Buffer.from(JSON.stringify([ev.starts_at, ev.id])).toString('base64url');
}

function decodeCursor(cursor) {
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw invalid('Curseur illisible');
  }
  const startsAt = Array.isArray(parsed) ? parsed[0] : undefined;
  const id = Array.isArray(parsed) ? parsed[1] : undefined;
  if (
    !Array.isArray(parsed)
    || parsed.length !== 2
    || typeof startsAt !== 'string'
    || Number.isNaN(Date.parse(startsAt))
    || typeof id !== 'string'
    || id.length === 0
  ) {
    throw invalid('Curseur illisible');
  }
  return { startsAt, id };
}

// % et _ sont des jokers LIKE. On les échappe, et le \ aussi, avant d'entourer de %.
function escapeLike(value) {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export function eventsService(db) {
  return {
    // limit + 1 : la ligne en trop dit s'il reste une page, sans COUNT.
    // Elle n'est pas renvoyée. Le curseur est celui du dernier élément rendu.
    // En tri décroissant, « après » le curseur veut dire plus tôt, ou même date et id plus petit.
    async list({ limit, cursor, status, from, to, q, sort } = {}) {
      const descending = sort === '-startsAt';
      const clauses = [];
      const params = [];
      if (status) {
        clauses.push('status = ?');
        params.push(status);
      }
      if (from) {
        clauses.push('starts_at >= ?');
        params.push(new Date(from).toISOString());
      }
      if (to) {
        clauses.push('starts_at <= ?');
        params.push(new Date(to).toISOString());
      }
      if (q) {
        clauses.push(`LOWER(title) LIKE ? ESCAPE '\\'`);
        params.push(`%${escapeLike(q.toLowerCase())}%`);
      }
      if (cursor) {
        const after = decodeCursor(cursor);
        // Le couple (starts_at, id) permet à l'index de sauter à la page.
        // La forme avec OR oblige SQLite à parcourir l'index depuis le début.
        const op = descending ? '<' : '>';
        clauses.push(`(starts_at, id) ${op} (?, ?)`);
        params.push(after.startsAt, after.id);
      }
      const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
      const direction = descending ? 'DESC' : 'ASC';
      params.push(limit + 1);
      const rows = await db.all(
        `SELECT * FROM events ${where} ORDER BY starts_at ${direction}, id ${direction} LIMIT ?`,
        params,
      );
      const hasMore = rows.length > limit;
      const page = hasMore ? rows.slice(0, limit) : rows;
      return {
        rows: page,
        limit,
        nextCursor: hasMore ? encodeCursor(page[page.length - 1]) : null,
      };
    },

    async get(id) {
      const ev = await db.get('SELECT * FROM events WHERE id = ?', [id]);
      if (!ev) throw notFound('Événement');
      return ev;
    },

    async create(input) {
      const id = randomUUID();
      const ts = now();
      const startsAt = new Date(input.startsAt).toISOString();
      await db.run(
        `INSERT INTO events (id, title, description, venue, starts_at, capacity, price_cents, currency, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          input.title,
          input.description ?? null,
          input.venue,
          startsAt,
          input.capacity,
          input.price,
          input.currency ?? 'EUR',
          input.status ?? 'draft',
          ts,
          ts,
        ],
      );
      return this.get(id);
    },

    // Ne met à jour que les champs reçus. Les noms de colonnes viennent de cette
    // table, jamais des clés envoyées par le client.
    // ifMatch est l'ETag lu par le client. La comparaison et l'écriture portent
    // sur la même version : 0 ligne modifiée veut dire qu'une autre requête est passée.
    async update(id, patch, ifMatch) {
      const ev = await this.get(id);
      if (!ifMatch) {
        throw preconditionRequired('If-Match est obligatoire pour modifier un événement');
      }
      const current = etagOf(ev);
      if (ifMatch !== current) {
        throw preconditionFailed('L\'événement a été modifié depuis la lecture').withHeader('ETag', current);
      }
      if (patch.capacity !== undefined && patch.capacity < ev.sold) {
        throw conflict('La capacité ne peut pas être inférieure au nombre de billets déjà vendus');
      }

      const columns = {
        title: 'title',
        description: 'description',
        venue: 'venue',
        startsAt: 'starts_at',
        capacity: 'capacity',
        price: 'price_cents',
        currency: 'currency',
        status: 'status',
      };
      const sets = [];
      const params = [];
      for (const [field, column] of Object.entries(columns)) {
        if (patch[field] === undefined) continue;
        sets.push(`${column} = ?`);
        params.push(field === 'startsAt' ? new Date(patch[field]).toISOString() : patch[field]);
      }
      sets.push('version = version + 1');
      sets.push('updated_at = ?');
      params.push(now(), id, ev.version);
      const result = await db.run(`UPDATE events SET ${sets.join(', ')} WHERE id = ? AND version = ?`, params);
      if (result.changes === 0) {
        const latest = await this.get(id);
        throw preconditionFailed('L\'événement a été modifié depuis la lecture').withHeader('ETag', etagOf(latest));
      }
      return this.get(id);
    },

    // 409 si des billets ont été vendus : l'événement existe, mais son état
    // interdit la suppression. On le vérifie avant le DELETE, sinon SQLite
    // renvoie une erreur de clé étrangère (commande ou billet encore liés).
    async remove(id) {
      const ev = await this.get(id);
      const sales = await db.get(
        `SELECT
           (SELECT COUNT(*) FROM orders WHERE event_id = ?) AS orders,
           (SELECT COUNT(*) FROM tickets WHERE event_id = ?) AS tickets`,
        [id, id],
      );
      if (ev.sold > 0 || sales.orders > 0 || sales.tickets > 0) {
        throw conflict('Impossible de supprimer un événement pour lequel des billets ont été vendus');
      }
      await db.run('DELETE FROM events WHERE id = ?', [id]);
    },
  };
}
