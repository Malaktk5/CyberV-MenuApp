# WebSockets --- Architecture et fonctionnement

Ce document décrit le mécanisme de communication temps réel ajouté à
Yummy : authentification des connexions WebSocket, diffusion des
événements avec Redis Pub/Sub et mise à jour des interfaces concernées.

## 1. Objectif

Les écrans concernés ne dépendent plus uniquement d'un rafraîchissement
périodique pour connaître les changements de commandes. Le backend
publie des événements lorsqu'une action importante est validée ; les
clients connectés les reçoivent via WebSocket.

Les WebSockets complètent les routes HTTP existantes : elles ne
remplacent ni l'API REST, ni la base PostgreSQL. Un mécanisme
d'interrogation HTTP périodique reste actif comme solution de secours.

## 2. Architecture générale

``` text
Navigateur (cuisine / caisse / suivi client)
                 │
                 │ WebSocket : /ws
                 ▼
          FastAPI — app/routers/ws.py
                 │
                 │ Abonnement / publication
                 ▼
             Redis Pub/Sub
                 ▲
                 │ Publication d'événements
                 │
      Routes métier FastAPI
                 │
                 ▼
             PostgreSQL
```

-   **PostgreSQL** reste la source de vérité : les commandes et leurs
    statuts sont enregistrés dans la base.
-   **FastAPI** vérifie l'identité et les droits avant d'accepter une
    connexion, puis relaie les événements autorisés.
-   **Redis Pub/Sub** distribue les événements entre le code métier et
    les connexions WebSocket actives.
-   **Le navigateur** reçoit les événements et recharge les données via
    les routes HTTP existantes afin d'afficher l'état à jour.

Redis ne remplace donc pas PostgreSQL et ne sert pas de stockage
permanent des commandes.

## 3. Connexion et authentification

Le point d'entrée WebSocket est `/ws`.

Deux types de connexion sont pris en charge :

### Personnel

Le personnel se connecte avec le cookie de session employé. Le serveur
lit et vérifie le jeton de session, puis contrôle que l'employé
correspondant existe et est actif en base.

Une connexion sans session valide est refusée avant l'acceptation du
WebSocket.

### Client

Le suivi client transmet le jeton de suivi de sa commande dans le
paramètre `token` de l'URL WebSocket. Le serveur valide le format du
jeton puis recherche la commande associée dans PostgreSQL.

Le client n'obtient ainsi accès qu'aux événements de sa propre commande.
Le serveur filtre les événements reçus par rapport à l'identifiant de
cette commande ; il ne transmet pas les événements des autres clients.

### Refus d'accès

Les connexions non authentifiées ou dont le jeton est invalide sont
refusées. Les messages client non autorisés sont également rejetés. Le
canal WebSocket ne doit pas être considéré comme une API publique sans
contrôle d'accès.

## 4. Événements diffusés

Les événements sont publiés sous forme de messages JSON dans le canal
Redis `ws:broadcast`.

  ------------------------------------------------------------------------
  Événement                Déclencheur             Utilisation
  ------------------------ ----------------------- -----------------------
  `order_created`          Création d'une commande Signaler une nouvelle
                                                   commande aux écrans du
                                                   personnel concernés

  `order_status_changed`   Changement de statut    Actualiser les écrans
                           validé                  concernés et le suivi
                                                   du client propriétaire

  `order_paid`             Paiement validé         Actualiser les
                                                   informations de
                                                   paiement et le suivi
                                                   client
  ------------------------------------------------------------------------

Les événements contiennent les informations nécessaires à leur
identification et au rafraîchissement des interfaces, notamment
l'identifiant de commande (`id`). Les changements de statut transmettent
également les informations de statut utiles, dont `ancien_statut`,
`statut` et `paiement_statut`.

Le navigateur utilise l'événement comme signal de mise à jour ; les
données complètes continuent d'être récupérées par les routes HTTP de
l'application.

## 5. Publication après validation en base

Un point important de l'implémentation est l'ordre des opérations :

1.  La route métier effectue la modification dans PostgreSQL.
2.  La transaction est validée et le contexte de base de données est
    quitté.
3.  Le backend publie ensuite l'événement correspondant dans Redis.

Cette organisation évite d'annoncer aux navigateurs un changement qui
n'aurait pas été validé en base. PostgreSQL reste la référence en cas de
divergence.

La publication Redis est conçue pour ne pas transformer une
indisponibilité temporaire du temps réel en échec de l'opération métier
: la commande doit rester gérée par le flux HTTP et la base de données.

## 6. Mise à jour des interfaces

L'intégration frontend utilise le module partagé
`frontend/assets/js/shared/ws.js`.

  -----------------------------------------------------------------------------------------
  Interface               Fichier                                   Événements écoutés /
                                                                    comportement
  ----------------------- ----------------------------------------- -----------------------
  Cuisine                 `frontend/assets/js/staff/cuisine.js`     Écoute les nouvelles
                                                                    commandes et les
                                                                    changements de statut,
                                                                    puis recharge la liste

  Caisse                  `frontend/assets/js/staff/caisse.js`      Écoute les événements
                                                                    de création, de
                                                                    changement de statut et
                                                                    de paiement, puis
                                                                    recharge les données

  Suivi client            `frontend/assets/js/public/tracking.js`   Se connecte avec le
                                                                    jeton de suivi et
                                                                    actualise la commande
                                                                    lorsque son statut ou
                                                                    son paiement change
  -----------------------------------------------------------------------------------------

Les interfaces continuent d'utiliser les endpoints HTTP existants pour
charger les données. Le WebSocket signale qu'un rafraîchissement est
nécessaire ; il ne remplace pas les opérations métier HTTP.

L'écran de salle n'est pas décrit comme un client WebSocket dans cette
intégration frontend.

## 7. Reconnexion et solution de secours

Le module partagé gère la reconnexion automatique lorsqu'une connexion
WebSocket est interrompue. Le délai augmente progressivement entre les
tentatives, jusqu'à une limite maximale, afin d'éviter de multiplier les
tentatives trop rapidement.

Une interrogation HTTP périodique de secours reste également active
(intervalle de 5 secondes dans les interfaces intégrées). Elle permet de
récupérer l'état courant même si la connexion WebSocket ou Redis est
momentanément indisponible.

Les deux mécanismes ont des rôles différents :

-   **WebSocket :** reçoit rapidement les notifications d'événements.
-   **HTTP périodique :** vérifie régulièrement l'état réel côté serveur
    et limite le risque de manquer une notification.

À la fermeture de l'interface, l'abonnement WebSocket et ses ressources
associées sont nettoyés.

## 8. Gestion des connexions côté serveur

Le serveur ouvre un abonnement Redis pour relayer les événements vers le
WebSocket. Il gère séparément la réception des messages du client et le
relais des messages Redis.

Le client peut envoyer un message `ping`, auquel le serveur répond
`pong`. Les autres messages inattendus sont refusés.

Lorsqu'une connexion se termine, le serveur annule la tâche de relais et
ferme les ressources Redis associées. Ce nettoyage évite de conserver
inutilement des abonnements après la déconnexion d'un navigateur.

## 9. Fichiers principaux

  -----------------------------------------------------------------------------
  Fichier                                   Responsabilité
  ----------------------------------------- -----------------------------------
  `app/routers/ws.py`                       Route `/ws`, authentification,
                                            filtrage des événements client et
                                            relais Redis

  `app/order_status.py`                     Logique de changement de statut et
                                            publication de l'événement après
                                            validation

  `app/routers/commandes.py`                Publication de l'événement de
                                            création de commande

  `app/routers/cuisine.py`                  Publication des événements liés aux
                                            actions de cuisine

  `app/routers/caisse.py`                   Publication des événements liés à
                                            la caisse et au paiement

  `app/routers/suivi.py`                    Publication des événements liés au
                                            suivi et aux actions de commande

  `app/routers/salle.py`                    Publication liée aux changements de
                                            statut effectués par les routes
                                            concernées

  `frontend/assets/js/shared/ws.js`         Connexion partagée, reconnexion et
                                            désabonnement

  `frontend/assets/js/staff/cuisine.js`     Intégration WebSocket de l'écran
                                            cuisine

  `frontend/assets/js/staff/caisse.js`      Intégration WebSocket de l'écran
                                            caisse

  `frontend/assets/js/public/tracking.js`   Intégration WebSocket du suivi
                                            client

  `tests/test_websocket.py`                 Tests de la route WebSocket et de
                                            ses règles d'accès

  `tests/test_redis_websocket.py`           Tests de publication et de relais
                                            via Redis
  -----------------------------------------------------------------------------

## 10. Tests

Les tests WebSocket couvrent notamment :

-   l'authentification du personnel et du client ;
-   le refus des connexions non autorisées ;
-   l'isolation des événements entre commandes clientes ;
-   la publication et le relais des événements via Redis ;
-   les changements de statut et l'ordre de publication ;
-   la gestion et le nettoyage des connexions.

Les tests concernés se trouvent dans `tests/test_websocket.py` et
`tests/test_redis_websocket.py`.

Pour lancer les tests, suivre la procédure de la section **Exécuter les
tests Pytest** du [README principal](../README.md). La suite nécessite
PostgreSQL et Redis disponibles, ainsi que les variables d'environnement
de test.

## 11. Limites et comportement attendu

-   Redis Pub/Sub ne conserve pas les messages pour les clients
    déconnectés. La reconnexion et l'interrogation HTTP périodique
    permettent de récupérer l'état courant depuis l'API.
-   Les WebSockets servent à notifier les interfaces ; les actions de
    création, de paiement et de changement de statut restent contrôlées
    par les routes HTTP et les règles métier du backend.
-   Le suivi client est limité à la commande associée au jeton de suivi.
-   Si le temps réel est indisponible, les interfaces intégrées peuvent
    continuer à récupérer les données via leur mécanisme HTTP de
    secours.