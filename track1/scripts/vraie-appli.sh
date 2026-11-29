#!/bin/sh
# La vraie appli, sans rien de figé, sur http://localhost:3001, à côté de la démo du pitch (localhost:3000).
# À lancer depuis le dépôt du poste du pitch : sh track1/scripts/vraie-appli.sh
#
# Ce que fait le script :
# - une seconde copie de travail de main (git worktree) dans ../deezer-vraie-appli, mise à jour à chaque lancement ;
# - son dossier data/ pointe (liens symboliques) vers les données du dépôt, SAUF les contenus figés du pitch :
#   data/trajet-demo.json, data/plans-figes.json et data/room/mix-figes.json. Les lots qui lisent leurs données à côté
#   de track1/ (voyage, soirée, fiche, fredonnement, humeur, carte) calculent donc tout en vrai ;
# - track1/node_modules et track1/.env pointent vers ceux du dépôt (rien n'est copié ni lu) ;
# - le serveur part sur le port 3001, sans DEMO_PITCH. CLAUDE_BIN, s'il est défini, est transmis tel quel.
# Limite : la connexion Deezer (OAuth) n'est déclarée que pour localhost:3000, donc ici les titres restent en extraits.
set -eu
REPO=$(git rev-parse --show-toplevel)
W="$REPO/../deezer-vraie-appli"
PORT_VRAIE=${PORT_VRAIE:-3001}

git -C "$REPO" fetch -q origin main
if [ -d "$W/.git" ] || [ -f "$W/.git" ]; then
  git -C "$W" checkout -q --detach origin/main
else
  git -C "$REPO" worktree add -q --detach "$W" origin/main
fi

# Liens vers ce qui ne vit pas dans git (jamais copié ni lu).
for f in track1/node_modules track1/.env track1/public/sdk-player.js; do
  if [ -e "$REPO/$f" ] && [ ! -e "$W/$f" ]; then ln -s "$REPO/$f" "$W/$f"; fi
done

# data/ : tout le contenu du dépôt, sauf les contenus figés du pitch.
rm -rf "$W/data"; mkdir -p "$W/data/room"
for e in "$REPO"/data/* "$REPO"/data/.[!.]*; do
  [ -e "$e" ] || continue
  n=$(basename "$e")
  case "$n" in trajet-demo.json|plans-figes.json|room) continue ;; esac
  ln -s "$e" "$W/data/$n"
done
if [ -d "$REPO/data/room" ]; then
  for e in "$REPO"/data/room/*; do
    [ -e "$e" ] || continue
    n=$(basename "$e")
    [ "$n" = "mix-figes.json" ] && continue
    ln -s "$e" "$W/data/room/$n"
  done
fi

echo "Vraie appli : main $(git -C "$W" rev-parse --short HEAD), sans trajet-demo.json, plans-figes.json ni room/mix-figes.json."
echo "Ouvrir http://localhost:$PORT_VRAIE/socle/ (micro à autoriser aussi pour cette adresse)."
cd "$W/track1"
exec env -u DEMO_PITCH PORT="$PORT_VRAIE" node --env-file-if-exists=.env src/server.ts
