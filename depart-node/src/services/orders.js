// Couche service des commandes et billets (TP en autonomie).
import { randomUUID, randomBytes } from 'node:crypto';

// Code de billet lisible par une borne : ORB- suivi de 12 caractères hexadécimaux
export const ticketCode = () => 'ORB-' + randomBytes(6).toString('hex').toUpperCase();

export function ordersService(db) {
  return {
    // TODO (étape 5) : créer une commande et ses billets DANS UNE TRANSACTION (db.tx).
    //  1. l'événement doit exister et être publié, sinon 422
    //  2. il doit rester assez de places, sinon 409 (attention aux commandes simultanées !)
    //  3. insérer la commande (total = prix × quantité), puis un billet par place
    async create({ eventId, quantity, buyerEmail }) {
      void randomUUID;
      throw new Error('create : à implémenter');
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
