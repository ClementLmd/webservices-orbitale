// Routes des commandes et billets (TP en autonomie).
import { Router } from 'express';
import { validateBody } from '../middleware/validate.js';
import { OrderCreate, OrderPatch } from '../schemas.js';
import { toOrder, toTicket } from '../services/orders.js';

export function ordersRouter(orders) {
  const r = Router();

  r.post('/orders', validateBody(OrderCreate), async (req, res) => {
    const order = await orders.create(req.body);
    res.status(201).location(`/v1/orders/${order.id}`).json(toOrder(order));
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
