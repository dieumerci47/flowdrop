# FlowDrop — application desktop

Partage de fichiers local, sans Internet, façon AirDrop. Electron + TypeScript (electron-vite), interface en
TypeScript pur (pas de framework), fidèle aux maquettes validées (`../maquettes/`, écrans A01 à A23 et B01 à B15),
clair ou sombre selon le système, bleu canard. Windows, macOS, Linux. Fonctionne **hors ligne** : les icônes
(Phosphor) sont des SVG embarqués dans le code au moment du build, rien n'est chargé depuis Internet.

Barre latérale : **Envoyer**, **Recevoir**, **Téléphones**. Fenêtre de 1040 × 680 (minimum 820 × 580).

Trois usages :
- **Envoyer** : je choisis les fichiers et la personne, elle accepte ou refuse.
- **Partager** : je mets des fichiers à disposition (« Partager avec tout le monde »), chacun parcourt la liste
  et télécharge ce qu'il veut, sans confirmation. Le partage dure tant que l'appli est ouverte ou jusqu'à
  « Arrêter le partage ». Rien n'est enregistré sur disque (seul le nom choisi est gardé).

- **Téléphones** : le PC sert une page web locale ; les iPhone la scannent (QR code) ou tapent l'adresse et le code,
  l'utilisateur du PC accepte chaque téléphone, puis le téléphone envoie des fichiers au PC (flux continu, écrits
  directement sur disque), télécharge ceux que le PC propose (apparition en direct) et ceux que les autres téléphones
  ont envoyés (relais, activé par défaut, avec interrupteur). Rien n'est installé sur le téléphone, rien n'est gardé.

Protocole réseau (PC ↔ PC et mode Téléphones) : [`../docs/protocole.md`](../docs/protocole.md).

## Installer

Prérequis : Node.js 20 ou plus (testé avec Node 24).

```
cd desktop
npm install
```

Si le binaire d'Electron n'a pas été téléchargé (dossier `node_modules/electron/dist` absent) :
`node node_modules/electron/install.js`.

## Lancer en développement

```
npm run dev
```

Pour voir la page téléphone sans iPhone : activer le mode Téléphones, puis ouvrir l'adresse affichée dans un navigateur
(réduit à 390 px de large) et saisir le code. Accepter la demande sur le PC.

Autres commandes : `npm run typecheck` (vérification des types), `npm run build` (typecheck + compilation dans
`out/`), `npm run start` (lance la version compilée).

## Construire les installeurs

```
npm run dist:win     # Windows : installeur NSIS (.exe)      -> dist/
npm run dist:mac     # macOS : image disque (.dmg)            (à lancer sur un Mac)
npm run dist:linux   # Linux : AppImage                       (à lancer sous Linux)
npm run dist         # la cible de la machine courante
```

Configuration dans `electron-builder.yml`. Les installeurs ne sont pas signés (signature du code à prévoir
avant diffusion ; sans elle Windows SmartScreen et macOS Gatekeeper affichent un avertissement).
Les icônes de l'application sont dans `build/` (`icon.ico` pour Windows, `icon.png` pour macOS et Linux).

## Réception des fichiers

Dossier : `Téléchargements/FlowDrop/` par défaut. L’utilisateur le change dans Recevoir (« Changer… » / « Par défaut ») ; le choix est gardé dans `settings.json` avec le nom ; si le dossier disparaît ou devient en lecture seule, FlowDrop reçoit dans le dossier par défaut et l’affiche. Pour les tests, `FLOWDROP_DOWNLOAD_DIR` passe avant tout.
Doublon : `nom (1).ext` ; dossier existant : `Dossier (1)/`.

## Tester avec deux instances sur la même machine

Chaque instance a besoin de son propre dossier de données (`FLOWDROP_USERDATA`), de son propre port TCP et
de son propre dossier de réception. Le port UDP de découverte est partagé (c'est voulu).

PowerShell, deux fenêtres :

```powershell
$env:FLOWDROP_NAME="Alice"; $env:FLOWDROP_PORT="48001"; $env:FLOWDROP_USERDATA="$env:TEMP\fd-alice"; $env:FLOWDROP_DOWNLOAD_DIR="$env:TEMP\fd-alice\recu"; npm run dev
```
```powershell
$env:FLOWDROP_NAME="Bob"; $env:FLOWDROP_PORT="48002"; $env:FLOWDROP_USERDATA="$env:TEMP\fd-bob"; $env:FLOWDROP_DOWNLOAD_DIR="$env:TEMP\fd-bob\recu"; npm run dev
```

(bash : `FLOWDROP_NAME=Alice FLOWDROP_PORT=48001 ... npm run dev`.) Pour deux instances en dev, lancer la
seconde après le build : `npm run build` puis `npx electron .` avec les variables (deux `npm run dev`
simultanés se disputent le port du serveur Vite).

| Variable | Rôle | Défaut |
|---|---|---|
| `FLOWDROP_NAME` | nom affiché (si aucun nom enregistré) | nom de l'ordinateur |
| `FLOWDROP_PORT` | port TCP du serveur de transfert | 47821 (puis port libre automatique) |
| `FLOWDROP_UDP_PORT` | port UDP de découverte (identique pour tous les appareils) | 47820 |
| `FLOWDROP_USERDATA` | dossier de données Electron | dossier par défaut d'Electron |
| `FLOWDROP_DOWNLOAD_DIR` | dossier de réception | `Téléchargements/FlowDrop` |
| `FLOWDROP_WEB_PORT` | port du mode Téléphones (puis +1, +2, puis port libre) | 8080 |
| `FLOWDROP_DEBUG=1` | journal console (appareils vus, transferts). Affiche aussi le jeton et le code du mode Téléphones : **tests seulement** | désactivé |

## Pare-feu Windows

Au premier lancement, Windows demande d'autoriser FlowDrop : **cocher « Réseaux privés »** (et publics si
tu es sur un hotspot classé « public »). Sans cela on ne voit pas les autres, ou on est vu mais personne ne
peut recevoir. Si la fenêtre n'est pas apparue : Paramètres Windows > Pare-feu > « Autoriser une
application », ajouter FlowDrop, cocher « Privé ». Ports utilisés : UDP 47820 (découverte), TCP 47821
(transfert), TCP 8080 (mode Téléphones : page web, à autoriser aussi en « Réseaux privés »). Sur un hotspot, certains routeurs ou points d'accès Wi-Fi « isolent » les clients entre eux
(isolation AP / client isolation) : désactiver cette option. Le hotspot d'un téléphone ou d'un PC fonctionne
normalement.

## Architecture

```
src/
  shared/      types, constantes du protocole, contrat IPC (aucun import Node/Electron)
  main/        process principal : fenêtre, IPC, notifications, sélection de fichiers
    storage.ts       nettoyage des noms/chemins reçus, dossier de réception, fichiers .part
    selection.ts     fichiers/dossiers choisis (en mémoire)
    phones/
      PhoneService.ts  mode Téléphones : serveur HTTP (8080), sessions, SSE, envois/téléchargements, relais, QR code
      page.ts          assemble la page web (HTML + CSS + JS + icônes en ligne, CSP par empreinte)
      icons.ts         icônes Phosphor embarquées (SVG)
      web/page.js      code de la page iPhone (JavaScript simple, sans dépendance)
      web/page.css     styles de la page iPhone (clair/sombre)
    transport/
      Transport.ts     interface Transport (découverte + envoi + réception + partage)
      LanTransport.ts  implémentation réseau local (HTTP + UDP)
      discovery.ts     annonces UDP broadcast + multicast
  preload/     pont contextBridge minimal (contextIsolation, sandbox, pas de nodeIntegration)
  renderer/    interface (HTML/CSS/TS) : main.ts (coque, barre latérale, plateau de réception, glisser-déposer),
               send.ts (Envoyer), recv.ts (Recevoir), phones.ts (Téléphones), overlays.ts (fenêtres de demande,
               menus, nom), lib.ts (composants), icons.ts (icônes embarquées), styles.css (jetons des maquettes)
```

Le réseau et le disque ne vivent que dans le process principal. Un futur `BluetoothTransport` devra
implémenter l'interface `Transport` ; le reste de l'appli ne change pas.

## Mode Téléphones : sécurité en bref

Désactivé au lancement. Jeton secret (dans le QR code) et code à 4 chiffres renouvelés à chaque lancement du mode ;
chaque téléphone est accepté à la main ; sessions par jeton aléatoire (en-tête + cookie `HttpOnly`) exigées partout
sauf pour la page d'accueil et la demande de connexion ; téléchargements par identifiant opaque (jamais de chemin) ;
noms de fichiers reçus nettoyés comme pour les PC (aucun chemin accepté, `nom (1).ext` en cas de doublon) ; CSP stricte
sur la page. HTTP en clair : à utiliser sur un réseau de confiance (voir `../docs/protocole.md`, section 6).

La dépendance `qrcode` (génération du QR code, en local) est une dépendance de production : elle est embarquée par
`electron-builder` dans l'installeur.

## Réseau FlowDrop (Wi-Fi créé par le PC)

Écrans A24 à A32 et B16 à B18 des maquettes. Au lancement, FlowDrop utilise le Wi-Fi du PC et l'affiche ; le bouton « Créer un réseau
FlowDrop » reste visible. Sans réseau, il est proposé en grand. Windows : Wi-Fi Direct via PowerShell (rien à compiler), le PC garde
son Wi-Fi pendant ce temps. Linux : `nmcli hotspot` (non testé). macOS : non pris en charge (écran A31). Protocole : section 7 de
`../docs/protocole.md`. Variables de test : `FLOWDROP_TEST_OFFLINE=1` (PC sans réseau), `FLOWDROP_TEST_NET=unsupported|fail|hold`
(écrans A31, A32, A27). Pare-feu : autoriser FlowDrop sur les réseaux privés et publics.

## Limites connues

- Pas de chiffrement : à utiliser sur un réseau de confiance.
- IPv4 uniquement. Pas de reprise d'un transfert interrompu.
- Les chemins Windows très longs (> 260 caractères) peuvent échouer à l'écriture.
- Le contenu d'un dossier est lu au moment où on l'ajoute (envoi ou partage) : les fichiers ajoutés ensuite
  n'apparaissent pas.
- Installeurs non signés.
- Mode Téléphones : Safari ne peut pas annuler un téléchargement lancé depuis la page ; une photo ou une vidéo se range
  dans Photos par le menu Partager d'iOS (la page l'explique). Le mode est coupé à chaque fermeture de l'appli.
