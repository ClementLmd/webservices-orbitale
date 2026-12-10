// Couche service des commandes et billets (TP en autonomie).
import { createHash, randomUUID, randomBytes } from 'node:crypto';
import { conflict, invalid, notFound } from '../errors.js';

// Code de billet lisible par une borne : ORB- suivi de 12 caractères hexadécimaux
export const ticketCode = () => 'ORB-' + randomBytes(6).toString('hex').toUpperCase();

const now = () => new Date().toISOString();

// Empreinte stable : l'ordre des clés envoyées par le client ne compte pas.
export function hashOrderBody(body) {
  return createHash('sha256')
    .update(JSON.stringify({ eventId: body.eventId, quantity: body.quantity, buyerEmail: body.buyerEmail }))
    .digest('hex');
}

export function toTicket(ticket) {
  return {
    id: ticket.id,
    orderId: ticket.order_id,
    eventId: ticket.event_id,
    code: ticket.code,
    status: ticket.status,
    usedAt: ticket.used_at ?? null,
  };
}

export function toOrder(order) {
  return {
    id: order.id,
    eventId: order.event_id,
    quantity: order.quantity,
    buyerEmail: order.buyer_email,
    status: order.status,
    total: order.total_cents,
    tickets: (order.tickets ?? []).map(toTicket),
    createdAt: order.created_at,
  };
}

export function ordersService(db) {
  return {
    // Tout ou rien : places réservées, commande et billets. Un échec au milieu
    // annule les trois (db.tx).
    async create({ eventId, quantity, buyerEmail }) {
      return db.tx(async (tx) => {
        const ev = await tx.get('SELECT * FROM events WHERE id = ?', [eventId]);
        if (!ev || ev.status !== 'published') {
          throw invalid("L'événement doit exister et être publié");
        }

        // Une seule instruction réserve les places et refuse la survente.
        const reserved = await tx.run(
          'UPDATE events SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity',
          [quantity, eventId, quantity],
        );
        if (reserved.changes !== 1) {
          throw conflict("Plus assez de places pour cette commande");
        }

        const id = randomUUID();
        const createdAt = now();
        const total = ev.price_cents * quantity;
        await tx.run(
          `INSERT INTO orders (id, event_id, buyer_email, quantity, total_cents, currency, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'paid', ?)`,
          [id, eventId, buyerEmail, quantity, total, ev.currency, createdAt],
        );

        const tickets = [];
        for (let i = 0; i < quantity; i += 1) {
          const ticket = {
            id: randomUUID(),
            order_id: id,
            event_id: eventId,
            code: ticketCode(),
            status: 'valid',
            used_at: null,
          };
          await tx.run(
            'INSERT INTO tickets (id, order_id, event_id, code, status) VALUES (?, ?, ?, ?, ?)',
            [ticket.id, ticket.order_id, ticket.event_id, ticket.code, ticket.status],
          );
          tickets.push(ticket);
        }

        return {
          id,
          event_id: eventId,
          quantity,
          buyer_email: buyerEmail,
          status: 'paid',
          total_cents: total,
          created_at: createdAt,
          tickets,
        };
      });
    },

    // null si la clé est inconnue. 422 si elle a déjà servi pour un autre corps.
    // L'appelant doit chercher avant create, sinon le rejeu recréerait des billets.
    async findReplay(key, body) {
      const row = await db.get(
        'SELECT * FROM idempotency_keys WHERE idem_key = ? AND scope = ?',
        [key, body.buyerEmail],
      );
      if (!row) return null;
      if (row.request_hash !== hashOrderBody(body)) {
        throw invalid('Cette clé d\'idempotence a déjà été utilisée pour une autre commande');
      }
      return { status: row.status, headers: JSON.parse(row.headers), body: JSON.parse(row.body) };
    },

    async remember(key, body, response) {
      await db.run(
        `INSERT INTO idempotency_keys (idem_key, scope, request_hash, status, headers, body, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          key,
          body.buyerEmail,
          hashOrderBody(body),
          response.status,
          JSON.stringify(response.headers),
          JSON.stringify(response.body),
          now(),
        ],
      );
    },

    async get(id) {
      const order = await db.get('SELECT * FROM orders WHERE id = ?', [id]);
      if (!order) throw notFound('Commande');
      const tickets = await db.all('SELECT * FROM tickets WHERE order_id = ? ORDER BY id', [id]);
      return { ...order, tickets };
    },

    async ticketsOf(orderId) {
      const order = await db.get('SELECT id FROM orders WHERE id = ?', [orderId]);
      if (!order) throw notFound('Commande');
      return db.all('SELECT * FROM tickets WHERE order_id = ? ORDER BY id', [orderId]);
    },

    async getTicket(id) {
      const ticket = await db.get('SELECT * FROM tickets WHERE id = ?', [id]);
      if (!ticket) throw notFound('Billet');
      return ticket;
    },

    // Annule la commande et rend les places. Tout ou rien : un billet déjà
    // scanné bloque l'opération, et le stock n'est libéré qu'une fois.
    async cancel(id) {
      return db.tx(async (tx) => {
        const order = await tx.get('SELECT * FROM orders WHERE id = ?', [id]);
        if (!order) throw notFound('Commande');
        if (order.status === 'cancelled') {
          throw conflict('Cette commande est déjà annulée');
        }

        const used = await tx.get(
          "SELECT COUNT(*) AS n FROM tickets WHERE order_id = ? AND status = 'used'",
          [id],
        );
        if (Number(used.n) > 0) {
          throw conflict('Un billet de cette commande a déjà été scanné');
        }

        const freed = await tx.run(
          'UPDATE events SET sold = sold - ? WHERE id = ? AND sold >= ?',
          [order.quantity, order.event_id, order.quantity],
        );
        if (freed.changes !== 1) {
          throw conflict('Impossible de libérer les places de cette commande');
        }

        await tx.run("UPDATE orders SET status = 'cancelled' WHERE id = ?", [id]);
        await tx.run("UPDATE tickets SET status = 'cancelled' WHERE order_id = ?", [id]);
        const tickets = await tx.all('SELECT * FROM tickets WHERE order_id = ? ORDER BY id', [id]);
        return { ...order, status: 'cancelled', tickets };
      });
    },
  };
}
