// Les contrôles d'entrée ne sont pas encore implémentés. Le chemin est dans le
// contrat : une méthode non prévue répond 405, GET et POST répondent 404.
import { Router } from 'express';
import { methodNotAllowed, notFound } from '../errors.js';

export function scansRouter() {
  const r = Router();

  r.get('/', () => {
    throw notFound('Contrôle d\'entrée');
  });
  r.post('/', () => {
    throw notFound('Contrôle d\'entrée');
  });
  r.all('/', methodNotAllowed('GET, POST'));

  return r;
}
