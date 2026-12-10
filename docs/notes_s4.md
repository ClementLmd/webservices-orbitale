# Notes séance 4 — Robustesse HTTP

Stack : Node.js (Express, Zod, `node:sqlite`). Projet dans `depart-node/`.

## Partie 1 — TP guidé

### Étape 1 — Renvoyer un ETag

Express calcule un ETag faible sur chaque réponse JSON. `app.set('etag', false)` le coupe, pour n'envoyer que les nôtres.

`etagOf(ev)` construit un ETag fort à partir de l'identifiant et de la colonne `version`. Les guillemets font partie de la valeur : `"ev-da92c2b0-v1"` pour l'événement `da92c2b0-…` en version 1. Les huit premiers caractères de l'UUID suffisent : l'ETag désigne une version de cet événement, pas une clé primaire.

L'en-tête part sur `GET /v1/events/{id}`, sur `POST` (201) et sur `PATCH` (200). La création laisse `version` à 1, la valeur par défaut de la colonne. Le `UPDATE` ajoute `version = version + 1` en même temps que les champs modifiés.

Vérifié sur un événement créé pour l'occasion :

- `POST` : `201`, `ETag: "ev-da92c2b0-v1"` ;
- `GET` : le même ETag ;
- `PATCH {"venue":"Bercy, Paris"}` : `200`, `ETag: "ev-da92c2b0-v2"` ;
- en base, `version` vaut 2 et `venue` est `Bercy, Paris`.

`verif_s03.mjs` reste à **17/17**. Le script de la séance 3 envoie déjà `If-Match` quand un ETag est présent, mais la route ne le lit pas encore : la modification passe quand même.

### Étape 2 — Le cache conditionnel

Sur `GET /v1/events/{id}`, si `If-None-Match` est exactement l'ETag courant (guillemets compris), la route répond **304** et n'écrit pas de corps. L'en-tête `ETag` est quand même renvoyé : le client sait quelle version il détient. Une autre valeur, ou l'absence d'en-tête, laisse le **200** avec le JSON.

Vérifié sur l'événement de l'étape 1, ETag `"ev-da92c2b0-v2"` :

- `If-None-Match: "ev-da92c2b0-v2"` → `304 Not Modified`, pas de `Content-Type`, pas de corps ;
- `If-None-Match: "ev-da92c2b0-v1"` → `200`, corps de 307 octets, ETag courant inchangé.

`verif_s03.mjs` reste à **17/17**. `verif_s04.mjs` est à **6 réussis, 5 échecs** : le contrôle `If-None-Match` est vert, le `PATCH` sans `If-Match` répond encore 200. La concurrence optimiste n'est pas finie.

### Étape 3 — La concurrence optimiste

`PATCH /v1/events/{id}` exige `If-Match`. La comparaison est exacte, guillemets compris.

- sans l'en-tête : **428**, `application/problem+json` ;
- valeur différente de l'ETag courant : **412**, et la réponse renvoie l'ETag courant pour que le client relise ;
- valeur courante : **200** et un nouvel ETag.

L'écriture est `UPDATE events SET …, version = version + 1 WHERE id = ? AND version = ?`. Zéro ligne modifiée veut dire qu'une autre requête est passée entre la lecture et l'écriture : **412** aussi, avec l'ETag relu. La capacité trop basse reste un **409** : la version est bonne, c'est l'état de l'événement qui interdit la modification.

Scénario rejoué sur `f484f748-…` :

1. `POST` → `201`, `ETag: "ev-f484f748-v1"` ;
2. `GET` → le même ETag ;
3. `PATCH` avec cet `If-Match` et `{"venue":"Bercy, Paris"}` → `200`, `ETag: "ev-f484f748-v2"` ;
4. le même `If-Match` avec `{"venue":"Olympia, Paris"}` → **412**, ETag courant `"ev-f484f748-v2"`, le lieu ne change pas.

`verif_s03.mjs` reste à **17/17** : son `PATCH` envoie l'ETag qu'il vient de lire. La section « Concurrence optimiste » de `verif_s04.mjs` est verte. Le script complet est à **8 réussis, 3 échecs** : il reste l'idempotence des commandes. L'échec sur l'annulation (`remaining` = 2 au lieu de 3) vient du doublon : deux commandes ont été créées, une seule est annulée.

## Partie 2 — TP autonome

### Mémoriser les réponses

Table `idempotency_keys` : clé, périmètre (l'e-mail de l'acheteur), empreinte SHA-256 du corps, statut HTTP, en-têtes, corps, date. La clé primaire est `(idem_key, scope)` : deux acheteurs peuvent envoyer la même clé.

### Rejouer

Sur `POST /v1/orders`, la recherche a lieu avant `create`. Sinon le rejeu réserverait des places et recréerait des billets.

- clé inconnue : la commande est créée, la réponse **201** est mémorisée (`Location` et corps, y compris les codes de billets) ;
- même clé, même corps : la réponse mémorisée repart telle quelle, avec `Idempotent-Replayed: true`. Le statut reste **201**, pas 200 ;
- même clé, autre corps : **422**, aucune nouvelle commande.

Vérifié sur l'événement `173e4ad6-…`, 3 places, clé `scenario-s4-cle-0001`, Alice, quantité 1 :

- premier `POST` : `201`, `Location: /v1/orders/395885d3-…` ;
- rejeu : même statut, même `Location`, mêmes billets, `Idempotent-Replayed: true`, `remaining` reste à 2 ;
- même clé avec quantité 2 : **422** ;
- la même clé pour Bob crée une autre commande : le périmètre est l'e-mail.

`verif_s03.mjs` reste à **17/17**. `verif_s04.mjs` passe à **11/11**. L'annulation libère bien les places, parce qu'il n'y a plus de doublon.

### Valider la clé

Une clé présente est refusée en **400** (`application/problem+json`) si elle a moins de 8 caractères, plus de 64, ou autre chose que des lettres, des chiffres, `-` et `_`. Le tiret reste permis : `verif_s04.mjs` envoie un UUID, et `scenario-s4-cle-0001` en contient. Sans en-tête, le `POST` crée la commande comme avant.

Vérifié sur un événement de 3 places :

- `courte` → **400** ;
- 65 `a` → **400** ;
- `cle inval!` → **400** ;
- `abcd1234` → **201**.

### Annuler

L'annulation existait déjà (séance 3). `PATCH /v1/orders/{id}` avec `{"status":"cancelled"}` répond **200**, les billets passent à `cancelled` et `remaining` revient à 3. Une seconde annulation répond **409** : le stock ne bouge pas, sinon les places seraient libérées deux fois.

`verif_s03.mjs` reste à **17/17**, `verif_s04.mjs` à **11/11**.

### Prouver

`docs/scenarios.http` rejoue chaque comportement, dans l'ordre : ETag, **304**, **200** avec un autre `If-None-Match`, **PATCH** accepté, **412**, **428**, création, rejeu, `remaining` à 2, **422**, trois clés invalides en **400**, annulation, `remaining` à 3, seconde annulation en **409**, commande au-delà de la capacité en **409**, suppression d'un événement qui a des ventes en **409**.
