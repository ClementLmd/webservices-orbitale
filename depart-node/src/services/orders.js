// Couche service des commandes et billets (TP en autonomie).
import { randomUUID, randomBytes } from 'node:crypto';
import { conflict, invalid } from '../errors.js';

// Code de billet lisible par une borne : ORB- suivi de 12 caractères hexadécimaux
export const ticketCode = () => 'ORB-' + randomBytes(6).toString('hex').toUpperCase();

const now = () => new Date().toISOString();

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

    // TODO (étape 6)
    async get(id) {
      throw new Error('get : à implémenter');
    },

    // TODO (étape 6)
    async getTicket(id) {
      throw new Error('getTicket : à implémenter');
    },
  };
}
