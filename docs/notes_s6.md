# Notes séance 6 — Tests et intégration continue

Stack : Node.js (Express, Zod, `node:sqlite` ou `pg`). Projet dans `depart-node/`. PostgreSQL 16 via Docker, à la racine du dépôt.

Un mois sépare cette séance de la suivante. Le but est de savoir, en quelques minutes, si l’API tient encore : la même API sur PostgreSQL, des tests d’intégration, une recette Newman, des tests générés depuis le contrat, et une CI qui rejoue le tout.

## Parcours

1. **PostgreSQL.** `docker compose up -d`, pilote `pg`, démarrage avec `DATABASE_URL`. Les vérifications s03, s04 et s05 doivent rester vertes. Les tables se voient dans Adminer (`http://localhost:8081`).
2. **Tests d’intégration.** `test/api.test.js` avec `node:test`, script `npm test`. Chaque exécution part d’une base neuve, sans serveur déjà lancé. Au moins six tests : création puis lecture, champ inconnu en 422, `If-Match` périmé en 412, pas de survente (six commandes simultanées pour trois places), rejeu `Idempotency-Key`, et la création d’une commande renvoie bien ses billets.
3. **Recette.** Collection Postman lancée par Newman, plus deux requêtes : lecture de la v2, et dépréciation de la v1.
4. **Contrat.** `openapi.yaml` à jour (v2, paramètres de liste, codes 400, 405, 406, 412, 428). Schemathesis. Chaque échec restant est consigné dans `docs/schemathesis.md`.
5. **CI.** `.github/workflows/ci.yml`. Les commits sont faits au fil de l’eau. Le push, et donc le pipeline sur GitHub, vient à la fin.

## Partie 1 — TP guidé

### Étape 1 — PostgreSQL

`docker-compose.yml` à la racine lance PostgreSQL 16 et Adminer. Un PostgreSQL local écoutait déjà `127.0.0.1:5432`, donc le conteneur est publié sur **5433**. Dedans, Postgres reste sur 5432. Adminer parle au service Docker nommé `postgres` : dans le formulaire, serveur `postgres`, utilisateur et mot de passe `orbitale`, base `orbitale`. L’adresse est `http://localhost:8081`.

`pg` est dans les dépendances. L’adaptateur de `src/db/index.js` était déjà là : les `?` deviennent `$1`, `$2`, et `tx` emprunte une connexion au pool. `pg` refuse plusieurs commandes dans un seul `query`, donc `exec` découpe `schema.sql` sur les points-virgules avant de les envoyer. Le même fichier crée `events`, `orders`, `tickets`, `idempotency_keys` et l’index `idx_events_starts`.

L’API déjà lancée sur le port 3000 reste sur SQLite. Une seconde instance démarre avec `DATABASE_URL=postgres://orbitale:orbitale@localhost:5433/orbitale` et `PORT=3001`. Le journal dit `base : postgres`.

`npm run dev` seul reste sur SQLite. `npm run dev:pg` pose la même `DATABASE_URL` (port 5433) et relance avec `--watch`. Sans `PORT`, l’API écoute sur 3000.

`API_URL=http://localhost:3001 node verif/run-all.mjs s03 s04 s05` : **3/3** scripts, **40/40** vérifications (17 + 11 + 12).

Adminer, une fois connecté, liste les quatre tables. `psql` aussi : `events`, `orders`, `tickets`, `idempotency_keys`, plus `idx_events_starts`.

### Étape 2 — Tests d’intégration

`npm test` lance `node --test "test/**/*.test.js"`. `createApp` était déjà séparé de `server.js` : le test peut démarrer l’application tout seul. `test/api.test.js` ouvre `sqlite::memory:`, écoute sur `127.0.0.1` et un port libre, puis ferme le serveur à la fin. Aucun serveur n’a besoin de tourner à côté. Chaque test crée l’événement dont il a besoin. La base est neuve à chaque exécution du script.

`npm test` : **6/6**, environ 0,2 s.

| Test | Ce qui est vérifié |
| --- | --- |
| création puis lecture | **201**, puis `GET` du même `id`, titre, capacité et prix |
| champ inconnu | `soldOut` → **422**, `application/problem+json`. Zod nomme la clé dans le message (« Clé non reconnue : soldOut ») ; `field` vaut `(corps)` |
| `If-Match` périmé | le premier `PATCH` avec l’ETag de la création → **200** et un nouvel ETag. Le même ETag ensuite → **412** |
| survente | capacité 3, six commandes simultanées d’une place : trois **201**, trois **409**, `remaining` à 0 |
| `Idempotency-Key` | le second `POST`, même clé et même corps, répond **201** avec `Idempotent-Replayed: true` et le même `id`. `remaining` passe de 10 à 9 |
| billets dans la commande | quantité 2 à 1800 centimes : `tickets` en contient 2, codes `ORB-` suivi de 12 hexadécimaux, `total` à 3600 |

## Partie 2 — TP autonome

### Recette Newman

La collection du sujet est dans `postman/orbitale.postman_collection.json`. Elle enchaîne sept requêtes : créer un événement de 3 places, lire son ETag, refuser un `If-Match` périmé, commander 2 billets, rejouer la même clé, dépasser la capacité, refuser un corps invalide.

Deux requêtes s'ajoutent à la fin. La 8 lit `GET /v2/events/{id}` : **200**, `name` à la place de `title`, `price` vaut `{ amount: 2000, currency: "EUR" }`. La 9 relit la v1 : `Deprecation: @1796947200`, `Sunset: Wed, 30 Jun 2027 00:00:00 GMT`, et `Link` contient `</v2/events>; rel="successor-version"`.

Lancée contre l'API sur PostgreSQL (`npm run dev:pg`, port 3000) :

`npx newman run postman/orbitale.postman_collection.json --env-var baseUrl=http://localhost:3000`

**9** requêtes, **11** assertions, **0** échec.

### Contrat

`openapi.yaml` documente maintenant, là où l'API les renvoie : **405** (avec `Allow`), **406**, **412**, **428**, et `If-Match` obligatoire sur les `PATCH` d'événement. Le **400** y était déjà. `GET` d'un événement annonce aussi `application/xml`.

Une méthode imprévue sur une route qui existe répond **405**. `TRACE /v1/events` : **405**, `Allow: GET, POST`. Une route inconnue reste un **404**.

Un texte qui contient un caractère NUL faisait **500** sur PostgreSQL (code `22021`). La réponse est **422**.

`TRACE /v1/scans` répondait 404. Le chemin est dans le contrat, donc une méthode non prévue doit répondre **405**. La route est déclarée : `Allow: GET, POST`. `GET` et `POST` restent en **404**, les contrôles d'entrée ne sont pas implémentés.

`st run openapi.yaml --url http://localhost:3000 --max-examples 50 --exclude-checks positive_data_acceptance,missing_required_header` : 17 opérations, **0** échec, **0** erreur 500. Les deux vérifications désactivées sont des faux positifs, expliqués dans `docs/schemathesis.md`.

### Intégration continue

`.github/workflows/ci.yml` enchaîne Spectral, `npm test`, Newman et Schemathesis. `npm` tourne dans `depart-node/`. Le PostgreSQL du runner est sur le port 5432. Le pipeline devient vert au push.

## Bonus

### Couverture

`npm run test:coverage` lance les six tests avec `--experimental-test-coverage`, limité à `src/services/`.

| Fichier | Lignes | Branches | Fonctions |
| --- | --- | --- | --- |
| `events.js` | 55 % | 68 % | 42 % |
| `orders.js` | 77 % | 85 % | 71 % |

Les tests passent par la création, la lecture, un `PATCH` avec un ETag périmé, la survente et le rejeu d'une commande. Ils n'entrent pas dans ces branches :

- **Événements.** Toute la v2 (`toV2`, `fromV2`, la projection `fields`, le XML). Toute la liste : filtres, tri décroissant, curseur, page suivante. Sur le `PATCH` : `If-Match` absent, capacité inférieure aux billets déjà vendus, et la course où la version a changé entre la lecture et l'écriture. Toute la suppression, y compris le refus quand des billets ont été vendus.
- **Commandes.** Événement absent ou non publié. Même clé d'idempotence pour un autre corps. Lecture d'une commande, de ses billets ou d'un billet qui n'existe pas. Toute l'annulation : déjà annulée, billet déjà scanné, places impossibles à rendre.

### Lien OpenAPI

Le **201** de `POST /v1/events` déclare le lien `LireEvenement` vers `getEvent`. Le paramètre `eventId` vaut `$response.body#/id`.

La CI a échoué une fois sur **ST302** : l'inférence supprimait l'événement en v2, puis le relisait en v1. `schemathesis.toml` ne garde que le lien déclaré et ceux déduits de `Location`.

### Branche protégée

`main` exige que **Contrat OpenAPI** et **Tests et recette** soient verts avant une fusion. Un push direct du propriétaire reste possible.
