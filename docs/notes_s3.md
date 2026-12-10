# Notes séance 3 — CRUD en couches et validation

Stack : Node.js (Express, Zod, `node:sqlite`). Projet dans `depart-node/`, script dans `verif/`.

## Étape 1 — Démarrer et mesurer

`GET /health` répond `{"status":"ok"}`.

Au départ, `node verif/verif_s03.mjs` : **9 réussis, 8 échecs**.

Les réussites viennent du projet de départ : la liste des événements, le 404 `problem+json`, et toute la validation de `POST /v1/events` (`EventCreate` est déjà écrit). Les échecs sont les routes encore en 501 (`POST`, `PATCH`, `DELETE`) et les vérifications qui en dépendent (« non testable »).

## Étape 2 — Créer un événement

`POST /v1/events` valide :

- statut **201**, en-tête `Location: /v1/events/{id}` ;
- l'identifiant est un UUID généré côté serveur ;
- `startsAt: "2027-03-19T22:00:00+02:00"` est stocké et renvoyé en UTC : `2027-03-19T20:00:00.000Z`.

Sans `title` : **422**, `Content-Type: application/problem+json`, et `errors` pointe le champ `title`. La route n'est pas appelée : le middleware Zod refuse le corps avant.

Après cette étape : **12 réussis, 5 échecs**. `POST /v1/events` et `GET /v1/events/{id}` passent.

## Étape 3 — Modifier partiellement

`EventPatch` reprend les champs de la création, tous optionnels, et ajoute le statut `cancelled`. `.strict()` refuse tout champ hors contrat. Un corps `{}` est refusé.

`PATCH` avec seulement `{"venue":"Olympia, Paris"}` : **200**, le lieu change, `title` et le reste restent identiques. `updatedAt` est rafraîchi.

`{"sold":0}` : **422**. `sold` n'est pas un champ du contrat. Le message signale la clé inconnue.

Capacité : avec 40 billets déjà vendus, `{"capacity":10}` répond **409** (`application/problem+json`). `{"capacity":40}` passe, `remaining` tombe à 0. La colonne SQL vient d'une table de correspondance fixe (`venue` → `venue`, `price` → `price_cents`, …), pas du nom envoyé par le client.

Après cette étape : **13 réussis, 4 échecs**. La section « Événements » est verte. Il reste les commandes et le `DELETE`.

## Étape 4 — Supprimer

`DELETE /v1/events/{id}` sans vente : **204** sans corps, puis un `GET` sur le même id répond **404**. Un id inconnu répond aussi **404**.

Si des billets ont été vendus, le choix est **409 Conflict**, pas 422. La requête est lisible et l'événement existe : c'est son état (des ventes) qui interdit la suppression. 422 voudrait dire que le corps ne respecte pas le contrat. C'est aussi le code déjà écrit dans le contrat de la séance 2.

Le contrôle est fait avant le `DELETE`. Sinon SQLite lève `FOREIGN KEY constraint failed` dès qu'une commande ou un billet pointe encore vers l'événement, et le client recevrait un 500. Le cas a été vérifié avec `sold = 5`, puis avec une commande alors que `sold` vaut encore 0 : les deux répondent 409, et l'événement reste lisible.

Après cette étape : **14 réussis, 3 échecs**. Les sections « Événements » et « Suppression » sont vertes.

## Étape 5 — Créer une commande

`OrderCreate` : `eventId` (UUID), `quantity` de 1 à 10, `buyerEmail`. Une quantité à 0 répond **422** avant le service.

`POST /v1/orders` pour 2 places à 2500 centimes : **201**, `Location: /v1/orders/{id}`, `total` = 5000, deux billets `ORB-` + 12 hexadécimales, statut `valid`. `remaining` de l'événement passe de 100 à 98.

La création tient dans une transaction :

1. l'événement doit exister et être `published`, sinon **422** (brouillon testé, identifiant inconnu aussi) ;
2. `UPDATE events SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity` réserve les places et vérifie le stock dans la même instruction. Zéro ligne modifiée : **409**, et `remaining` ne bouge pas ;
3. puis la commande (`total` = prix × quantité, statut `paid`) et un billet par place.

Après cette étape : **15 réussis, 2 échecs**. Il reste `GET /v1/orders/{id}/tickets` et `GET /v1/tickets/{id}`.

## Étape 6 — Lire une commande et ses billets

`GET /v1/orders/{id}` répond **200** avec la commande et ses billets. `GET /v1/orders/{id}/tickets` répond `{ data: [...] }`, ici deux billets. `GET /v1/tickets/{id}` renvoie le billet, son code `ORB-…` et `status: valid`.

Une commande ou un billet inconnu répond **404** en `application/problem+json`. La liste des billets d'une commande inconnue aussi : on vérifie d'abord que la commande existe.

Après cette étape : **17 réussis, 0 échec**.

## Bonus

`PATCH /v1/orders/{id}` avec `{"status":"cancelled"}` annule la commande dans une transaction : les billets passent à `cancelled` et les places reviennent (`remaining` de 1 à 3 après l'annulation de 2 billets). Une deuxième annulation répond **409**, sinon le stock serait libéré deux fois. Si un billet est déjà `used`, **409** aussi et `remaining` ne bouge pas.

Réservation simultanée : événement de 3 places, 10 commandes d'une place envoyées avec `Promise.all`. Résultat : **3 réponses 201 et 7 réponses 409**, `remaining` à 0. Le `UPDATE ... WHERE sold + ? <= capacity` refuse la survente même quand les requêtes partent ensemble.

Le bonus FastAPI (`/docs`) ne s'applique pas : l'API est en Node.js.

Le script `verif/verif_s03.mjs` reste à **17/17** après ces ajouts.
