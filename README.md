<img src="desktop/build/icon-256.png" alt="Logo FlowDrop" width="96">

# FlowDrop

Partage de fichiers entre PC et téléphones proches, sans Internet et sans compte. On se met sur le même Wi-Fi
(ou le partage de connexion d'un camarade, même sans données mobiles), on choisit des fichiers et une personne,
elle accepte, c'est transféré.

## Télécharger (Windows)

**[Télécharger la dernière version](https://github.com/dieumerci47/flowdrop/releases/latest)**

Sur la page, dans « Assets », prends un des deux fichiers :

| Fichier | Pour qui |
|---|---|
| `FlowDrop-Setup-x.y.z.exe` | Installe FlowDrop sur le PC |
| `FlowDrop-Portable-x.y.z.exe` | Se lance directement, sans installation (clé USB, PC de l'école) |

Au premier lancement :

1. L'application n'est pas signée : Windows peut afficher « Windows a protégé votre ordinateur ». Si tu l'as bien
   téléchargée depuis ce dépôt, clique sur « Informations complémentaires », puis « Exécuter quand même ».
2. Quand le pare-feu le demande, autorise FlowDrop sur les réseaux privés et publics. Sinon les autres ne te verront pas.

Il n'y a pas encore de version macOS ou Linux à télécharger ; elles se construisent depuis le code et n'ont pas été testées.

## Ce que fait FlowDrop

- **Envoyer** : je choisis des fichiers et une personne, elle accepte ou refuse.
- **Partager** : je mets des fichiers à disposition, chacun télécharge ce qu'il veut.
- **Téléphones** : un iPhone scanne le QR code affiché par le PC et échange des fichiers dans Safari, sans rien installer.
- **Réseau FlowDrop** : sans Wi-Fi, un PC Windows peut créer le sien.

Les fichiers reçus vont dans `Téléchargements/FlowDrop` (modifiable). Il n'y a ni historique ni serveur en ligne.

Les transferts ne sont pas chiffrés : utilise FlowDrop sur un réseau de confiance.

## Lancer depuis le code

Il faut Node.js 20 ou plus.

```
git clone https://github.com/dieumerci47/flowdrop.git
cd flowdrop/desktop
npm install
npm run dev
```

Pour construire les fichiers Windows : `npm run dist:win`. Le reste est dans [`desktop/README.md`](desktop/README.md)
et [`docs/protocole.md`](docs/protocole.md).
