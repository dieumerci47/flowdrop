# FlowDrop — esquisses des écrans

Ce sont des esquisses fonctionnelles, pas des maquettes au pixel. Le développeur reste libre sur le style,
avec une consigne : sobre, clair, lisible, une seule couleur d'accent, pas d'effets gadgets.
Fenêtre d'environ 420 × 640 px, redimensionnable. Thème clair et sombre selon le système.

---

## 1. Écran principal (unique écran de l'appli)

```
┌──────────────────────────────────────────┐
│ FlowDrop                    [ Dieu ✎ ]   │  ← mon nom visible par les autres (modifiable,
│ ● Visible sur « Wi-Fi Classe »           │     par défaut = nom de l'ordi). État réseau.
├──────────────────────────────────────────┤
│                                          │
│   ┌ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┐    │
│     Glisse tes fichiers ici            │  ← zone de dépôt + clic = sélecteur de fichiers
│   │ ou  [ Choisir des fichiers ]     │    │    (fichiers ET dossiers)
│     └ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┘  │
│                                          │
│  3 fichiers · 124 Mo        [Tout retirer]│ ← apparaît quand il y a une sélection
│  🖼 photo_tableau.jpg     2,1 Mo     ✕    │
│  🎬 expose.mp4          120,0 Mo     ✕    │
│  📄 cours_ch4.pdf         1,9 Mo     ✕    │
│                                          │
├──────────────────────────────────────────┤
│  Autour de toi                           │
│                                          │
│   ( MK )     ( JB )     ( SA )           │ ← une pastille par appareil trouvé :
│   Marie      Jean-B.    Sarah            │    initiales + nom + icône PC/téléphone.
│                                          │    Clic = envoyer la sélection à cette personne.
│                                          │    Désactivé (grisé) tant qu'aucun fichier choisi.
└──────────────────────────────────────────┘
```

Pas d'appareil trouvé → à la place des pastilles :

```
│  Personne autour de toi pour l'instant   │
│  · Mettez-vous sur le même Wi-Fi         │
│  · ou créez un point d'accès sur un      │
│    téléphone/PC (pas besoin de data)     │
│  · Les autres doivent ouvrir FlowDrop    │
```

Pas de réseau du tout → bandeau rouge discret en haut : « Pas de réseau — connecte-toi à un Wi-Fi ou un point d'accès ».

---

## 2. Envoi en cours (sous la pastille / dans la liste)

```
│   ( MK )  ◔  En attente de Marie…        │ ← la personne doit accepter
│   ( MK )  ◑  45 % · 18 Mo/s · 5 s        │ ← anneau de progression autour de la pastille
│   ( MK )  ✓  Envoyé                      │
│   ( MK )  ✕  Refusé par Marie            │
│                              [Annuler]   │
```

On peut envoyer à plusieurs personnes en même temps (un clic par pastille).

---

## 3. Demande reçue (fenêtre modale + notification système)

```
┌──────────────────────────────────────┐
│  ( JB )  Jean-Baptiste veut          │
│          t'envoyer 3 fichiers        │
│          124 Mo au total             │
│                                      │
│  🖼 photo_tableau.jpg      2,1 Mo    │
│  🎬 expose.mp4           120,0 Mo    │
│  📄 cours_ch4.pdf          1,9 Mo    │
│                                      │
│     [ Refuser ]     [ Accepter ]     │
└──────────────────────────────────────┘
```

Sans réponse au bout de 60 s → refus automatique.

---

## 4. Réception en cours / terminée (petit panneau en bas de l'écran principal)

```
├──────────────────────────────────────────┤
│ Réception de Jean-Baptiste               │
│ ▓▓▓▓▓▓▓▓▓░░░░░░  62 % · 21 Mo/s [Annuler]│
├──────────────────────────────────────────┤
│ ✓ 3 fichiers reçus de Jean-Baptiste      │
│   [ Ouvrir le dossier ]     [ Fermer ]   │
└──────────────────────────────────────────┘
```

Dossier : `Téléchargements/FlowDrop/`. Si un fichier du même nom existe : `expose (1).mp4`.

---

# Deuxième façon de faire : PARTAGER (c'est le receveur qui choisit)

Cas typique : le prof ou un élève veut donner les mêmes fichiers à toute la classe. Au lieu de cliquer
sur chaque élève, il met ses fichiers « en partage ». Chacun va voir ce qui est partagé et télécharge
seulement ce qu'il veut.

Les deux façons coexistent dans l'appli :
- **Envoyer** (écrans 1 à 4) : je choisis les fichiers ET la personne, elle accepte ou refuse.
- **Partager** (écrans 5 à 7) : je mets des fichiers à disposition, les autres choisissent ce qu'ils prennent.

Sur l'écran principal, sous la liste des fichiers sélectionnés, deux actions :

```
│  3 fichiers · 124 Mo        [Tout retirer]│
│  ...                                     │
│  → Clique sur une personne pour envoyer  │
│     ou  [ 📡 Partager avec tout le monde ]│
```

## 5. Mon partage actif (bandeau en haut de l'écran principal)

```
├──────────────────────────────────────────┤
│ 📡 Tu partages 3 fichiers (124 Mo)       │
│    Téléchargés : 7 fois                  │ ← compteur, + détail au clic :
│    [ Modifier ]   [ Arrêter le partage ] │    « Marie a pris expose.mp4 »
├──────────────────────────────────────────┤
```

- On peut ajouter/retirer des fichiers au partage (glisser-déposer marche aussi ici).
- Le partage s'arrête quand on clique « Arrêter » ou qu'on ferme l'appli. Rien n'est gardé.
- Pas de confirmation à chaque téléchargement : en partageant, j'ai déjà dit oui.

## 6. Voir les partages des autres (pastilles)

Une personne qui partage a un petit badge sur sa pastille :

```
│   ( MK )📡   ( JB )     ( SA )           │
│   Marie      Jean-B.    Sarah            │
│   4 fichiers                             │
```

Clic sur une pastille :
- si j'ai sélectionné des fichiers → ça **envoie** (comme avant) ;
- si je n'ai rien sélectionné et que la personne partage → ça **ouvre ses fichiers partagés** (écran 7) ;
- si les deux sont possibles → petit menu « Envoyer mes 3 fichiers » / « Voir ses 4 fichiers partagés ».

## 7. Choisir ce que je reçois (fichiers partagés par quelqu'un)

```
┌──────────────────────────────────────────┐
│ ←  Fichiers partagés par Marie           │
├──────────────────────────────────────────┤
│ [✓] Tout sélectionner                    │
│ [✓] 🖼 photo_tableau.jpg      2,1 Mo     │
│ [ ] 🎬 expose.mp4           120,0 Mo     │
│ [✓] 📄 cours_ch4.pdf          1,9 Mo     │
│ [ ] 📁 TP_reseaux/  (5 fichiers) 8 Mo    │
├──────────────────────────────────────────┤
│ 2 fichiers · 4 Mo     [ Recevoir (2) ]   │
└──────────────────────────────────────────┘
```

Après « Recevoir » → même panneau de progression que l'écran 4, fichiers dans `Téléchargements/FlowDrop/`.
La liste se met à jour si Marie ajoute ou retire des fichiers ; si elle arrête de partager : « Marie a arrêté de partager ».
