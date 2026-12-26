# Protocole FlowDrop — version 1

Ce document décrit ce que doit faire une application (desktop, future app mobile Flutter) pour être vue
par les autres et échanger des fichiers. Il est volontairement simple : UDP pour se trouver, HTTP/1.1 pour
transférer. Aucun chiffrement, aucune authentification de l'appareil : le protocole est prévu pour un réseau
local de confiance (classe, hotspot). Le seul garde-fou est la confirmation de l'utilisateur (mode Envoyer)
ou le choix explicite de partager (mode Partager).

Implémentation de référence : `desktop/src/main/transport/` (`discovery.ts`, `LanTransport.ts`).

## 1. Constantes

| Nom | Valeur | Remarque |
|---|---|---|
| Version du protocole `v` | `1` | entier ; un paquet / une requête avec un autre `v` est ignoré / rejeté |
| Port UDP de découverte | `47820` | identique pour tous les appareils |
| Groupe multicast | `239.255.77.88` | IPv4 |
| Port TCP (HTTP) par défaut | `47821` | l'appareil choisit un autre port s'il est occupé et l'annonce dans le paquet |
| Intervalle d'annonce | 2 s | |
| Disparition d'un appareil | 6 s sans annonce | ou paquet `bye` |
| Délai de réponse à une demande | 60 s | au-delà : refus automatique |
| Inactivité maximale d'un transfert | 30 s | sans octet échangé : échec |

Les deux modes (Envoyer / Partager) utilisent le même serveur HTTP, sous le préfixe `/flowdrop/v1`.

## 2. Découverte (UDP)

Chaque appareil :

1. écoute en UDP sur `0.0.0.0:47820` (avec `SO_REUSEADDR`) et rejoint le groupe multicast sur chaque interface IPv4 ;
2. toutes les ~2 s, et immédiatement quand il voit un nouvel appareil, quand son nom change ou quand son
   partage change, envoie le même paquet **sur chaque interface IPv4 active** vers :
   - l'adresse de broadcast dirigé de l'interface (ex. `192.168.43.255`),
   - `255.255.255.255`,
   - le groupe multicast `239.255.77.88`.

   (Envoyer depuis un socket lié à l'adresse de l'interface, sinon Windows n'utilise que l'interface par défaut.
   Cela fonctionne sur un hotspot de téléphone ou de PC, sans Internet.)
3. ignore ses propres paquets (même `id`), les paquets trop gros (> 1024 octets) ou invalides.

L'adresse IP de l'appareil est celle de l'**expéditeur du paquet UDP** (pas de champ IP dans le JSON).

### Paquet d'annonce (JSON UTF-8)

```json
{
  "app": "flowdrop",
  "v": 1,
  "type": "announce",
  "id": "9f3a1c5e7b2d4a60c8e1f402",
  "name": "Marie",
  "device": "pc",
  "port": 47821,
  "share": { "rev": 4, "count": 3 }
}
```

| Champ | Type | Règle |
|---|---|---|
| `app` | string | toujours `"flowdrop"` |
| `v` | int | `1` |
| `type` | string | `"announce"` ou `"bye"` |
| `id` | string | identifiant de session aléatoire, `[A-Za-z0-9_-]{8,64}`, régénéré à chaque lancement |
| `name` | string | 1 à 64 caractères, sans caractères de contrôle (affiché tel quel : toujours le traiter comme du texte) |
| `device` | string | `"pc"` ou `"phone"` (autre valeur : traité comme `pc`) |
| `port` | int | port TCP du serveur HTTP de cet appareil, 1–65535 |
| `share` | objet, optionnel | **présent seulement si l'appareil partage au moins un fichier** |
| `share.rev` | int | révision du partage, change à chaque ajout/retrait de fichier |
| `share.count` | int | nombre de fichiers partagés (> 0) |

Paquet d'au revoir, envoyé à la fermeture : `{"app":"flowdrop","v":1,"type":"bye","id":"..."}`.

Un récepteur compare `share.rev` à la valeur précédente : si elle change, il recharge `GET /shares`
(écran « fichiers partagés » ouvert).

## 3. Serveur HTTP

Tous les corps JSON sont en UTF-8. Les erreurs ont la forme `{"error":"code"}`.
Le serveur ne doit imposer **aucune durée maximale** à une requête (gros fichiers) ; il surveille
seulement l'inactivité (30 s).

### 3.1 `GET /flowdrop/v1/info`

```json
{ "app": "flowdrop", "v": 1, "id": "...", "name": "Marie", "device": "pc" }
```

### 3.2 Mode Envoyer (l'expéditeur pousse, le destinataire accepte)

#### `POST /flowdrop/v1/request` — demander l'envoi

La réponse est **retenue** jusqu'à la décision de l'utilisateur (long-polling, 60 s maximum).
Si l'expéditeur ferme la connexion pendant l'attente, la demande est annulée côté destinataire.

Corps :

```json
{
  "v": 1,
  "transferId": "a1b2c3d4e5f60718293a4b5c",
  "sender": { "id": "9f3a...", "name": "Jean-Baptiste", "device": "pc" },
  "files": [
    { "id": "0", "name": "photo.jpg", "size": 2202009, "relPath": "photo.jpg" },
    { "id": "1", "name": "a.txt", "size": 5, "relPath": "TP_reseaux/a.txt" }
  ]
}
```

- `transferId` : `[A-Za-z0-9_-]{8,64}`, choisi par l'expéditeur.
- `files[].id` : `[A-Za-z0-9_-]{1,64}`, unique dans la demande.
- `files[].size` : entier ≥ 0, en octets (exact : il est contrôlé à la réception).
- `files[].relPath` : chemin relatif avec `/`, **nom du fichier inclus**. Un dossier envoyé garde son
  arborescence : `Dossier/sous/fichier.txt`. Le premier segment est le fichier ou dossier choisi.
- Limites : 1 à 100 000 fichiers, corps ≤ 16 Mo, `relPath` ≤ 2048 caractères, `name` ≤ 255.

Réponses (toujours `200`) :

```json
{ "accepted": true, "token": "32 caractères hexadécimaux" }
{ "accepted": false, "reason": "declined" }
```

`reason` : `declined` (refus), `timeout` (pas de réponse en 60 s), `cancelled`, `no-space` (disque plein),
`busy` (trop de demandes en attente), `error`.
Une requête mal formée donne `400`.

#### `PUT /flowdrop/v1/files/{transferId}/{fileId}` — envoyer un fichier

En-têtes : `X-FlowDrop-Token: <token>`, `Content-Length: <size exact>`, corps = octets bruts du fichier
(streaming, jamais en mémoire entière). Les fichiers sont envoyés **l'un après l'autre**, dans n'importe
quel ordre, un seul PUT actif à la fois.

| Code | Sens |
|---|---|
| `200` `{"ok":true,"done":bool}` | fichier reçu ; `done:true` pour le dernier |
| `400` | `Content-Length` ≠ taille annoncée |
| `403` | mauvais jeton |
| `404` | transfert ou fichier inconnu |
| `409` | fichier déjà reçu / autre envoi en cours / transfert inactif |
| `410` `{"cancelled":true}` | le destinataire a annulé : arrêter l'envoi |
| `507` `{"error":"no-space"}` | le disque du destinataire s'est rempli pendant l'écriture : arrêter et afficher « disque du destinataire plein » |

#### `POST /flowdrop/v1/cancel/{transferId}` — annuler (côté expéditeur)

En-tête `X-FlowDrop-Token`. Répond `200 {"ok":true}`. Le destinataire supprime le fichier partiel.
Le **destinataire** annule en répondant `410` au PUT en cours puis en coupant la connexion.

#### `GET /flowdrop/v1/status/{transferId}` — savoir ce qui s'est passé

En-tête `X-FlowDrop-Token`. `200 {"state":"active|done|cancelled|failed","reason"?:"no-space","receivedFiles":n}`.
`reason:"no-space"` : échec parce que le disque du destinataire est plein (la connexion a pu être coupée avant le `507`).
Utile à l'expéditeur si la connexion tombe en plein envoi, pour distinguer « annulé par l'autre » d'une panne.
L'état est conservé 60 s après la fin du transfert.

### 3.3 Mode Partager (le receveur choisit et télécharge)

L'appareil qui partage garde la liste en mémoire ; rien n'est écrit sur disque. Il n'y a **aucune
confirmation** à chaque téléchargement. Chaque fichier partagé reçoit un **identifiant opaque** aléatoire
(`[A-Za-z0-9_-]{1,64}`, stable tant que le fichier reste dans le partage). Le serveur ne sert **que** les
fichiers de cette liste, retrouvés par cet id ; il ne lit jamais un chemin fourni par le client, et un id
inconnu (y compris `..`, `/`, etc.) donne `404`.

#### `GET /flowdrop/v1/shares` — liste

```json
{
  "v": 1,
  "rev": 4,
  "files": [
    { "id": "d44f8b4236a8e904f5", "name": "expose.mp4", "size": 125829120, "relPath": "expose.mp4" },
    { "id": "68e6ad477330ddf921", "name": "a.txt", "size": 5, "relPath": "TP_reseaux/a.txt" }
  ]
}
```

`rev` = même valeur que `share.rev` de l'annonce. `404 {"error":"not-sharing"}` si le partage est arrêté.
Les dossiers sont reconstruits par le client à partir des `relPath`.

#### `GET /flowdrop/v1/shares/{fileId}` — télécharger

En-têtes optionnels (pour le compteur « Marie a pris expose.mp4 ») :
`X-FlowDrop-Id: <id de session du client>`, `X-FlowDrop-Name: <nom, encodé avec encodeURIComponent>`.

Réponse `200`, `Content-Length` exact, `Content-Type: application/octet-stream`, corps = octets du fichier.
Autres codes : `404` id inconnu, `410` fichier supprimé ou modifié depuis la mise en partage.
Le compteur n'est incrémenté que si le fichier a été transmis en entier. Le client annule en fermant la connexion.

## 4. Règles côté réception (obligatoires, desktop et mobile)

Le nom et le chemin viennent d'un autre appareil : **jamais de confiance**.

- Séparer `relPath` sur `/` **et** `\`, supprimer les segments vides, `.` et `..`, ignorer toute racine ou
  lettre de lecteur (`C:`), limiter la profondeur (32).
- Chaque segment : remplacer `< > : " / \ | ? *` et les caractères de contrôle par `_`, retirer espaces/points
  en fin, préfixer `_` aux noms réservés Windows (`CON`, `NUL`, `COM1`…), limiter la longueur (150).
- Vérifier que le chemin final résolu est **dans** le dossier de réception avant d'écrire.
- Dossier de réception : `Téléchargements/FlowDrop/` par défaut (l'utilisateur peut en choisir un autre). Conflit : `nom (1).ext`, `nom (2).ext`… ; pour un
  dossier, c'est le dossier racine qui est renommé (`Dossier (1)/`).
- Écrire dans un fichier temporaire (`.flowdrop-part`), renommer à la fin ; supprimer le partiel si le
  transfert est annulé ou échoue. Refuser ou échouer si la taille reçue ≠ taille annoncée.
- Vérifier l'espace disque libre avant d'accepter, en gardant une marge de 64 Mo. Si l'espace manque après avoir
  accepté : refuser (`accepted:false, reason:"no-space"`) et l'afficher **aussi** chez le destinataire.
- Si l'écriture échoue en route (`ENOSPC`, disque plein) : supprimer le partiel, répondre `507`, et afficher un message
  clair des deux côtés (jamais un fichier de 0 octet ni un simple « annulé »).

## 5. Compatibilité et évolutions

- Les champs inconnus sont ignorés (annonces, JSON). On peut ajouter des champs sans changer `v`.
- Un changement incompatible incrémente `v` et le préfixe d'URL (`/flowdrop/v2`) ; un appareil v1 ignore les
  annonces v2.
- IPv6 n'est pas utilisé en v1.
- Bluetooth : prévu comme un second transport derrière la même interface applicative ; non défini ici.
- Le mode Téléphones (section 6) est un protocole à part : il ne change rien à la version `v` des sections 1 à 5.

## 6. Mode Téléphones (web)

Un PC FlowDrop peut aussi servir une **page web locale** que les téléphones (surtout les iPhone, dans Safari) ouvrent
sans rien installer. Ce mode est **indépendant** du protocole PC ↔ PC des sections 1 à 5 : autre serveur HTTP, autre
port, aucune annonce UDP. Il est désactivé au lancement ; l'utilisateur l'active dans l'onglet « Téléphones ».
Implémentation de référence : `desktop/src/main/phones/` (`PhoneService.ts`, `page.ts`, `web/page.js`, `web/page.css`).

### 6.1 Principes

- **Port** : 8080 si libre, sinon 8081, 8082, sinon un port libre (variable `FLOWDROP_WEB_PORT` pour imposer le point
  de départ). L'adresse affichée est `http://IP:port`, une par interface réseau utile (interfaces virtuelles écartées).
- **Jeton secret + code** : à chaque (re)lancement du mode, le PC tire un **jeton** (18 octets aléatoires, base64url)
  et un **code à 4 chiffres**. Le QR code contient `http://IP:port/?t=<jeton>`. Sans QR code, on tape l'adresse puis le code.
  Relancer le mode change le jeton **et** le code (les anciens QR codes ne marchent plus, les sessions sont toutes fermées).
  Le bouton « Nouveau code » ne change que le code. Après 5 essais faux depuis une même IP : blocage 60 s ; après 30 essais
  faux au total : le code est changé.
- **Acceptation** : toute connexion doit être acceptée par l'utilisateur du PC (« X veut se connecter », 60 s, sinon refus).
  Une fois acceptée, la session dure jusqu'à ce que le PC retire le téléphone ou que l'appli se ferme. Plus aucune
  confirmation n'est demandée pour les envois suivants.
- **Authentification** : la session est un jeton aléatoire (24 octets) envoyé par l'en-tête `X-FlowDrop-Session` et par le
  cookie `fd_session` (`HttpOnly; SameSite=Strict`). Les requêtes `GET` acceptent l'un ou l'autre (la navigation vers un
  téléchargement n'envoie que le cookie) ; les requêtes qui **modifient** quelque chose (`POST`, `PUT`) n'acceptent que
  l'en-tête (pas de CSRF) et refusent un en-tête `Origin` étranger.
- **Rien n'est sauvegardé** : sessions, offres, liste des fichiers reçus : tout est en mémoire et disparaît à l'arrêt
  du mode ou à la fermeture de l'appli. Seuls les fichiers reçus restent dans `Téléchargements/FlowDrop/`.
- Toutes les réponses JSON : UTF-8, `Cache-Control: no-store`. Erreurs : `{"error":"code"}`.
- La page est **autonome** (HTML + CSS + JS + icônes SVG en ligne, aucune ressource externe) ; sa CSP n'autorise que
  son propre script (empreinte SHA-256) et les requêtes vers sa propre origine.

### 6.2 Routes

Seules `GET /` et `POST /api/join` sont ouvertes. **Toutes les autres routes répondent `401 {"error":"unauthorized"}`**
sans session valide (et `503` si le mode est désactivé).

| Méthode et chemin | Rôle |
|---|---|
| `GET /` | la page web (même document pour tous ; le nom du PC est dans une balise `<meta name="fd-pc">`) |
| `POST /api/join` | demande de connexion (réponse retenue jusqu'à la décision du PC) |
| `GET /api/me` | `{ "id", "name", "pc" }` : sert à retrouver sa session après un rechargement |
| `GET /api/events` | flux en direct (SSE) |
| `GET /api/dl/{id}` | télécharger un fichier proposé (identifiant opaque) |
| `PUT /api/upload?name=…` | envoyer un fichier vers le PC |
| `POST /api/leave` | quitter proprement |

#### `POST /api/join`

Corps JSON (≤ 4 Ko) : `{ "name": "Yanis", "token": "<jeton du QR>" }` **ou** `{ "name": "Yanis", "code": "4827" }`.
`name` : 1 à 32 caractères, sans caractères de contrôle (toujours affiché comme du texte).
La requête reste **ouverte** (long-polling, 60 s max) jusqu'à la décision ; si le téléphone la ferme, la demande disparaît du PC.

| Réponse | Sens |
|---|---|
| `200 {"accepted":true,"session":"…","id":"…","name":"Yanis","pc":"Dieu"}` + `Set-Cookie: fd_session=…` | accepté |
| `200 {"accepted":false,"reason":"declined"\|"timeout"\|"closed"}` | refusé, délai dépassé ou mode arrêté |
| `400` | corps ou nom invalide |
| `403 {"error":"invalid"}` | jeton ou code faux |
| `429 {"error":"too-many"\|"busy"}` | trop d'essais ou trop de téléphones |

#### `GET /api/events` (Server-Sent Events)

Flux `text/event-stream` à ouvrir juste après l'acceptation (`EventSource('/api/events')`, cookie). Le navigateur se
reconnecte tout seul ; un `: ping` est envoyé toutes les 15 s. Événements :

- `state` : instantané complet, envoyé à l'ouverture puis à chaque changement :

```json
{
  "pc": "Dieu",
  "me": { "id": "a1b2c3d4e5f6", "name": "Yanis" },
  "relay": true,
  "pcFiles": [
    { "id": "PuZIGdK8-efP", "name": "cours.pdf", "size": 1992294, "folder": "TP", "state": "none|downloading|done", "pct": 0 }
  ],
  "others": [
    { "id": "YacPbUQmTbQG", "name": "IMG_4821.HEIC", "size": 3250000, "from": "Chloé", "fromId": "…", "state": "none", "pct": 0 }
  ]
}
```

  `pcFiles` : fichiers que le PC propose à **ce** téléphone (les plus récents d'abord). `others` : fichiers envoyés par
  **d'autres** téléphones et relayés (vide si le relais est coupé ; jamais les fichiers du téléphone lui-même).
  `state`/`pct` : avancement du téléchargement par ce téléphone (suivi côté PC) : `none`, `downloading`, `done`, ou
  `failed` quand la connexion a été coupée avant le dernier octet (souvent : plus de place sur l'iPhone, que la page ne
  peut pas mesurer). La page propose alors « Réessayer » et rappelle la place nécessaire.
- `cancel` `{ "batch": "…" }` : le PC a annulé l'envoi en cours de ce lot.
- `fail` `{ "batch": "…", "reason": "no-space" }` : le disque du PC s'est rempli pendant l'envoi de ce lot.
- `removed` : le PC a retiré ce téléphone (la session est invalide).
- `bye` : le PC arrête le mode Téléphones.

#### `GET /api/dl/{id}` : PC ou relais → téléphone

`{id}` est l'identifiant **opaque** (`[A-Za-z0-9_-]{1,64}`, aléatoire) vu dans `state`. Le serveur retrouve le fichier par
cet id dans ses listes ; il ne lit jamais un chemin fourni par le client ; un id inconnu (y compris `..`, `/`) ou non
destiné à ce téléphone donne `404`. Réponse `200` (ou `206` avec `Range: bytes=a-b`) :
`Content-Type: application/octet-stream`, `Content-Length` exact, `Accept-Ranges: bytes`,
`Content-Disposition: attachment; filename="nom_ascii"; filename*=UTF-8''nom%20encod%C3%A9` (compatible Safari iOS).
`410` si le fichier a changé ou disparu. Le PC passe le fichier à « téléchargé » quand tous les octets sont partis.

#### `PUT /api/upload?name=<nom encodé>` : téléphone → PC

En-têtes : `X-FlowDrop-Session`, `Content-Length` (obligatoire, taille exacte), et pour regrouper plusieurs fichiers dans
un même transfert affiché sur le PC : `X-FD-Batch: <id [A-Za-z0-9_-]{6,64}>`, `X-FD-Batch-Count: <nombre de fichiers>`,
`X-FD-Batch-Bytes: <total des octets>`. Corps : octets bruts, **écrits directement sur disque** (jamais en mémoire
entière) ; un seul fichier par requête ; la page les envoie l'un après l'autre avec `XMLHttpRequest` (`upload.onprogress`).

Règles de réception (identiques à la section 4) : seul le **nom** compte (tout ce qui précède un `/` ou `\` est ignoré,
ainsi que `.` et `..`), caractères interdits remplacés par `_`, noms réservés Windows préfixés `_`, conflit renommé
`nom (1).ext`, écriture dans un `.flowdrop-part` renommé à la fin, partiel supprimé en cas d'annulation ou de coupure.

| Réponse | Sens |
|---|---|
| `200 {"ok":true,"id":"…","name":"nom final"}` | fichier reçu |
| `411` | `Content-Length` absent |
| `410 {"cancelled":true}` | le lot a été annulé (par le PC ou le téléphone) |
| `507 {"error":"no-space","need":n,"free":n}` | pas assez de place sur le PC (vérifié avant d'écrire ; `free` = place utilisable, marge de 64 Mo retirée) |
| `507 {"error":"no-space"}` | le disque s'est rempli en route ; aussi signalé par l'événement SSE `fail` si la connexion est coupée avant |

Annulation : le téléphone annule en abandonnant la requête (`xhr.abort()`) ; le PC annule en envoyant l'événement SSE
`cancel` puis en coupant la connexion.

### 6.3 Relais entre téléphones

Quand un téléphone envoie un fichier, le PC l'ajoute à une liste en mémoire et le **propose aux autres téléphones**
connectés (champ `others` de `state`, écran B12). Le relais est **activé par défaut**, avec un interrupteur global sur le
PC et un interrupteur par fichier (« privé : seulement sur ce PC »). Le fichier relayé est servi depuis son emplacement
final dans `Téléchargements/FlowDrop/` par le même `GET /api/dl/{id}`.

### 6.4 Limites

- Pas de chiffrement (HTTP) : réseau de confiance. L'acceptation par le PC et le jeton secret sont les garde-fous.
- Safari ne peut pas recevoir « de force » : le PC propose, le téléphone télécharge (les fichiers vont dans l'app Fichiers ;
  la page explique comment enregistrer une photo ou une vidéo dans Photos).
- iOS interrompt un envoi si l'on quitte Safari ou verrouille l'écran (la page demande de la garder ouverte et
  demande un verrou d'écran quand le navigateur le permet).

## 7. Réseau FlowDrop (Wi-Fi créé par le PC)

Quand les appareils n'ont pas de Wi-Fi commun (ou que l'un ne peut pas rejoindre celui du PC), un PC FlowDrop peut **créer
son propre Wi-Fi**, sans Internet. Les téléphones et les autres PC le rejoignent comme un Wi-Fi normal ; ensuite tout
fonctionne comme aux sections 1 à 6, sur la nouvelle interface. Implémentation : `desktop/src/main/network/`.

- **Nom et mot de passe** : tirés au hasard à chaque création (`FlowDrop-NNNN`, mot de passe `xxxx-xxxx`, 8 caractères sans
  `0 o 1 l i`, environ 40 bits), affichés en clair sur le PC, jamais enregistrés. Le réseau disparaît à l'arrêt ou à la fermeture de l'appli.
- **QR code Wi-Fi** (étape 1) : `WIFI:T:WPA;S:<ssid>;P:<mot de passe>;;` avec `\`, `;`, `,`, `:` et `"` précédés d'une barre oblique inverse.
  Étape 2 : le QR code de la page (section 6), avec l'adresse du PC sur ce réseau.
- **Windows** : Wi-Fi Direct « mode compatible » (`WiFiDirectAdvertisementPublisher`, groupe autonome, `LegacySettings` avec SSID et
  phrase secrète WPA2), piloté par un processus PowerShell compagnon (JSON, une ligne par message : `start`, `stop`, `quit` /
  `ready`, `started`, `aborted`, `unsupported`, `stopped`). Le PC prend `192.168.137.1`. `Aborted` : échec de création (réessayer).
  Le PC garde sa propre connexion Wi-Fi pendant ce temps (vérifié). Le mot de passe passe par stdin, jamais par la ligne de commande.
- **Linux** : `nmcli device wifi hotspot` (adresse `10.42.0.1`), non testé. **macOS** : non pris en charge.
- **Page des téléphones** : la balise `<meta name="fd-net">` (nom du réseau, public) n'est renseignée que si la page est servie par
  l'adresse du réseau FlowDrop. Le mot de passe n'est donné (`net: {ssid, pass}` dans `POST /api/join`, `GET /api/me` et l'événement
  `state`) qu'aux téléphones acceptés dont l'IP est sur ce réseau. Écran B17 une seule fois avant le prénom ; B18 si la connexion est perdue.
- **Arrêt** : « Arrêter le réseau » demande toujours confirmation (tout le monde est déconnecté) ; les sessions des téléphones de ce réseau sont fermées.
- Limite : environ 8 appareils (cartes Wi-Fi). Pare-feu Windows : autoriser FlowDrop sur les réseaux privés **et publics**.
