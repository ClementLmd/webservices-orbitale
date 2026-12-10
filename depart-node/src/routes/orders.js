// Routes des commandes et billets (TP en autonomie).
import { Router } from 'express';
import { validateBody } from '../middleware/validate.js';
import { OrderCreate } from '../schemas.js';
import { toOrder } from '../services/orders.js';

export function ordersRouter(orders) {
  const r = Router();

  r.post('/orders', validateBody(OrderCreate), async (req, res) => {
    const order = await orders.create(req.body);
    res.status(201).location(`/v1/orders/${order.id}`).json(toOrder(order));
  });

  // TODO (étape 6) : GET /v1/orders/:id, GET /v1/orders/:id/tickets, GET /v1/tickets/:id

  return r;
}
