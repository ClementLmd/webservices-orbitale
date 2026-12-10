// Routes des commandes et billets (TP en autonomie).
import { Router } from 'express';
import { validateBody } from '../middleware/validate.js';
import { OrderCreate } from '../schemas.js';

export function ordersRouter(orders) {
  const r = Router();

  // TODO (étape 5) : POST /v1/orders → 201 + Location + commande avec ses billets
  r.post('/orders', validateBody(OrderCreate), async (req, res) => {
    res.status(501).json({ title: 'À implémenter' });
  });

  // TODO (étape 6) : GET /v1/orders/:id, GET /v1/orders/:id/tickets, GET /v1/tickets/:id

  return r;
}
