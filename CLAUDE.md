# FlowDrop

Partage de fichiers local, sans Internet, façon AirDrop. Pour une classe : on se met sur le même Wi-Fi
(ou le hotspot d'un camarade, même sans data), on choisit des fichiers, on clique sur une personne visible,
elle accepte, c'est transféré.

## Règles produit
- Aucune sauvegarde : pas de compte, pas d'historique, pas de base de données. On ferme l'appli, tout part.
- Deux modes : **Envoyer** (je choisis la personne, elle accepte) et **Partager** (je mets des fichiers
  à disposition, chacun choisit ce qu'il télécharge, sans confirmation). Glisser-déposer partout.
- Réception avec confirmation « Accepter / Refuser ». Fichiers reçus dans `Téléchargements/FlowDrop/` par défaut ; dossier modifiable dans Recevoir (« Changer… », mémorisé comme le nom ; repli sur le dossier par défaut s'il disparaît).
- Tous types de fichiers (photos, vidéos, documents), plusieurs à la fois, gros fichiers (plusieurs Go) en streaming.
- Interface : maquettes HTML validées dans `maquettes/index.html` (PC a01-a32 sans a03 ni a17, iPhone b01-b18 ; choix du réseau : a24-a32, b16-b18) ; esquisses d'origine dans `docs/esquisses.md`.
- Mode **Téléphones** : le PC sert une page web locale (port 8080, repli 8081/8082) que les iPhone ouvrent dans Safari
  via QR code ou adresse + code à 4 chiffres ; acceptation sur le PC ; envoi dans les deux sens ; relais entre téléphones
  (activé par défaut). Pas d'app iPhone (pas de compte Apple développeur). Code : `desktop/src/main/phones/`.

## Pile technique
- Desktop : Electron + TypeScript (Windows, macOS, Linux), dossier `desktop/`.
- Transport 1 (prioritaire) : réseau local — découverte UDP, transfert TCP/HTTP direct entre machines.
- Transport 2 (plus tard) : Bluetooth en secours, derrière la même interface de transport.
- Mobile : plus tard (Flutter), doit parler le même protocole → protocole décrit dans `docs/protocole.md`.

## Dossiers
- `desktop/` : application Electron
- `docs/esquisses.md` : écrans
- `docs/protocole.md` : protocole découverte + transfert (écrit par le développeur desktop)

## Lancer
`cd desktop` → `npm install` → `npm run dev`. Build : `npm run build`. Installeurs : `npm run dist:win|dist:mac|dist:linux`.
`dist:win` produit dans `desktop/dist/` : `FlowDrop-Setup-x.y.z.exe` (installeur) et `FlowDrop-Portable-x.y.z.exe` (sans installation).
Le .dmg (Mac) doit être construit sur un Mac ; l'AppImage plutôt sur Linux.
Test 2 instances sur 1 PC : `npm run build` puis `npx electron .` avec `FLOWDROP_NAME` / `FLOWDROP_PORT` / `FLOWDROP_USERDATA` différents (détails dans `desktop/README.md`).
Si Electron ne s'installe pas : `node node_modules/electron/install.js`.
