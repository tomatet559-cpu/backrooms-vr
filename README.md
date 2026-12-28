# Backrooms VR Lobby (prototype)

Lobby multijoueur : un hôte crée un salon, partage le code à 5 caractères, les amis le rejoignent.
Fonctionne sur casque VR (WebXR : Meta Quest, PC VR, Pico…) et sur ordinateur pour tester.

## Lancer en local
```
npm install
npm start
```
Ouvrir https://backrooms-vr.onrender.com (deux onglets pour tester le multijoueur).

## Jouer sur casque
WebXR exige une connexion HTTPS. Pour Quest, héberge le dossier sur un service qui supporte Node.js
(Render, Railway, Fly.io ou Glitch), puis ouvre l'URL dans le navigateur du casque.

## Commandes
- Bureau : ZQSD / WASD, souris pour regarder, Échap pour libérer la souris.
- VR : stick gauche pour marcher, stick droit (gauche/droite) pour tourner.

## Structure
- `server.js` : salons, codes d'invitation, synchronisation des positions.
- `public/index.html` : menu du lobby.
- `public/game.js` : décor backrooms procédural, avatars, mouvement, collisions, VR.

## À faire ensuite
- Remplacer les avatars simples par ton propre personnage (VRoid → VRM, ou GLB via GLTFLoader).
- Ajouter le son d'ambiance (bourdonnement des néons, pas sur la moquette).
- Ajouter le but du jeu (trouver la sortie, objets à collecter, etc.).
- Ajouter le chat vocal (WebRTC) pour parler entre amis.
