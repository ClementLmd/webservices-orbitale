// Routes des commandes et billets (TP en autonomie).
import { Router } from 'express';
import { validateBody } from '../middleware/validate.js';
import { OrderCreate, OrderPatch } from '../schemas.js';
import { toOrder, toTicket } from '../services/orders.js';

export function ordersRouter(orders) {
  const r = Router();

  r.post('/orders', validateBody(OrderCreate), async (req, res) => {
    const key = req.get('Idempotency-Key');
    if (key) {
      const replay = await orders.findReplay(key, req.body);
      if (replay) {
        res.status(replay.status).set(replay.headers).set('Idempotent-Replayed', 'true');
        res.json(replay.body);
        return;
      }
    }

    const order = await orders.create(req.body);
    const body = toOrder(order);
    const headers = { Location: `/v1/orders/${order.id}` };
    if (key) await orders.remember(key, req.body, { status: 201, headers, body });
    res.status(201).set(headers).json(body);
  });

  r.get('/orders/:id/tickets', async (req, res) => {
    const tickets = await orders.ticketsOf(req.params.id);
    res.json({ data: tickets.map(toTicket) });
  });

  r.get('/orders/:id', async (req, res) => {
    res.json(toOrder(await orders.get(req.params.id)));
  });

  r.patch('/orders/:id', validateBody(OrderPatch), async (req, res) => {
    res.json(toOrder(await orders.cancel(req.params.id)));
  });

  r.get('/tickets/:id', async (req, res) => {
    res.json(toTicket(await orders.getTicket(req.params.id)));
  });

  return r;
}
