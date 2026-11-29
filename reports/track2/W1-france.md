# W1 · Playlists françaises : où on perd, et pourquoi aucune méthode « France » ne paie

Mesures du 28 nov. 2026 (nuit), lecture seule, moitié impaire de V, 2 780 playlists françaises. Décision débloquée : quelle méthode propre à la France coder cette nuit.

**Réponse courte : aucune.** La seule qui passe le seuil de +3 points, le voisinage français prolongé aux rangs 301 à 1 000, fait +3,28 points hors union. Mais le même moteur lancé sur toutes les playlists fait +3,25 : le gain vient donc de la profondeur, et la France n'y ajoute presque rien. Une fois cette profondeur ajoutée, la restriction française n'apporte que +0,62. Les trois autres méthodes donnent de +0,31 à +0,73 point, et le tri de nos 50 par les votes français 0,0000 au mieux. **À coder cette nuit : brancher `voisins` en rangs 301 à 1 000 (+3,49 sur V impair, mesure `trou_c`) comme source du reclasseur. Rien de spécifique à la France.**

Vocabulaire. *Vue* : ce que les générateurs ont le droit de lire, sans fuite. *Union* : les 14 sources de `candidats\V\`, 300 premiers chacune (`deuxtours_b2` écarté). *Points hors union* : part moyenne des morceaux cachés qu'une méthode trouve et qu'aucune des 14 sources ne propose. *Voisinage* : les playlists qui partagent le plus de morceaux avec le début votent pour leurs autres morceaux.

## 1. Diagnostic (arbitre-d12, V entier, 5 587 playlists françaises sur 14 000)
| Scénario | titre seul | titre + 1 | 5 morceaux | 10 morceaux | titre + 10 | 25 au hasard | tout |
|---|---|---|---|---|---|---|---|
| France | 0,079 | 0,144 | 0,182 | 0,168 | 0,181 | 0,290 | **0,176** (impair 0,171) |
| Hors France | 0,130 | 0,192 | 0,223 | 0,230 | 0,220 | 0,341 | 0,222 |

- **Où sont les cachés** (moyenne par playlist) : France 14,6 % dans nos 50, 28,8 % dans l'union mais hors de nos 50, **56,6 % hors union** ; hors France 19,0 / 33,5 / 47,5 %. Les mal classés ne sont pas mieux placés qu'ailleurs : leur meilleur rang dans une source est entre 1 et 10 pour 6,6 % d'entre eux, entre 11 et 50 pour 27,7 %, entre 51 et 300 pour 65,7 % (6,5 / 28,5 / 64,9 % hors France).
- **Les cachés hors union d'une playlist française** sont rares : 39 playlists de la vue en médiane, contre 597 pour ceux qu'on trouve, et 12,7 % n'apparaissent dans aucune playlist de la vue (inatteignables).
- Leur artiste n'est presque jamais visible (4,8 % ; album 1,4 %). Il figure parmi nos 50 dans 11,8 % des cas, autres titres d'un artiste déjà proposé.
- **Ils sortent de l'époque du début.** 28,7 % seulement tombent à ±3 ans de l'époque médiane des visibles, contre 61,8 % pour les trouvés. 19,6 % ont plus de 10 ans de plus, 9,2 % plus de 10 ans de moins, et 17,1 % des playlists n'ont aucun visible. C'est pareil hors France (19,9 / 9,0 %).
- **Ils sortent de la langue.** 34,2 % sont des morceaux étrangers (part française du morceau < 0,3, marché propagé dans la vue), contre 11,7 % chez les trouvés. Ce trait est propre à la France.
- **Genre du titre** (règles sur les mots, part de cachés hors union) : enfants 36,8 %, rétro 47,9 %, zouk/afro 51,6 %, rap 52,4 %, fête 53,2 %, électro 57,5 %, rock 58,2 %, sport 58,8 %, calme 62,5 %. 56 % des playlists françaises ont un titre sans genre lisible (« musique », prénoms, sigles), avec 58,9 % hors union.
- Genre de l'artiste du caché, hors union contre trouvés : rock 6,2 contre 3,1 %, électro 9,7 contre 7,8 %, fête 5,4 contre 11,6 %. Les tubes de soirée, on les trouve ; le reste nous échappe.

**10 exemples réels (V impair)**
1. « chansons francaises » : Renaud, Aznavour, Cabrel → Gainsbourg ×17 hors union, alors que l'union a déjà 6 de ses titres : catalogue profond.
2. « französischer rap » : MHD ×7 → Black M ×8, Djadja & Dinaz ×8, GIMS ×6 hors union : même génération, titres moins connus (médiane 44 playlists).
3. « oldschool » : Shaggy, Sean Paul → nos 50 restent anglophones ; Booba ×3 et Soprano ×3 hors union : on mélange le rap FR de la même décennie.
4. « on the road » : SCH, Rihanna, Angèle → Beyoncé ×7, Julien Doré ×6, Lewis Capaldi ×4 hors union : populaires (médiane 551) mais battus par Jul et Ninho.
5. « course » : Ed Sheeran, Avicii, Kendji → 0 trouvé ; Calvin Harris et Goldman hors union : saut de langue et de décennie.
6. « dance » : début vers 2006 (Beck, Black Eyed Peas) → Stevie Wonder, Depeche Mode, Étienne Daho vers 1989 : saut de génération.
7. « punk » : The Stooges → The Clash ×15 hors union, alors que The Clash occupe déjà 8 de nos 50 places.
8. « boom enfant » : Enfoirés, Aldebert → Stray Kids ×46, ATEEZ ×10 : l'enfant d'aujourd'hui écoute de la K-pop, absente du début.
9. « boite de night » (titre seul) : nos 50 = rap FR ; cachés Koosen ×11, DMNDS ×11 : remix de club peu vus.
10. « noel » (Québec) : Annie Villeneuve, Adamo → Florence K, Johnny ; médiane 0 playlist : inatteignable. Le « marché fr » couvre aussi le Québec, du jazz, du vietnamien.

## 2. Comme un auditeur français
Le rap FR se range par générations : IAM et NTM, puis Booba, Rohff et Sexion, PNL, Jul et Ninho, enfin Gazo et Tiakola. La variété a un canon stable (Goldman, Cabrel, Balavoine, Sardou) : 0,18 sur les titres « variété », 0,21 sur les titres rétro. Une playlist de soirée mêle tubes de bal, rap, zouk et dance internationale. L'afro, le zouk et le kompa forment un monde à part (0,20). Les chansons d'enfance sont faciles (0,34). Reste la playlist perso, « musique » ou « ma playlist », qui empile les époques et les langues : rap FR, puis pop anglaise, puis les années 80 des parents. Conséquence : ce qui manque, ce sont des sauts vers une autre décennie ou une autre langue, qu'une méthode « plus française » ne voit pas. Seule une foule de voisines les voit, et le moteur général lit déjà cette foule.

## 3. Méthodes mesurées (France, V impair ; références : union des 14, puis union + même moteur sur toute la vue jusqu'à 1 000)
| Méthode | Rappel seule à 300 | Hors union | Hors union + profondeur |
|---|---|---|---|
| M1 voisinage restreint aux 398 440 playlists françaises de la vue, rangs 1-300 | 0,257 | +0,19 | +0,02 |
| M1, rangs 301-1 000 | 0,109 (sur 700) | **+3,28** (moitié paire +3,26) | — |
| Témoin : même moteur, toute la vue, rangs 301-1 000 | — | **+3,25** | — |
| M1, rangs 1-1 000 | — | — | +0,62 |
| M2 « saut de génération » : votes français, morceaux à plus de 8 ans de l'époque du début | 0,053 | +0,73 | +0,30 |
| M1b « les étrangers des Français » : votes français, part française < 0,3 | 0,048 | +0,73 | +0,39 |
| M3 « disquaire des compilations » (non évidente) : visible → toutes ses éditions → compilations à 3 artistes ou plus → leurs autres titres | 0,053 | +0,31 | +0,24 |

- **Tri de nos 50** par les votes français (score = −log(rang) + λ × vote, réglé sur la moitié paire) : 0,0000 pour λ ≤ 0,3 ; −0,0006 pour λ = 3. En reprenant les 100 premiers de l'arbitre : −0,0027 pour λ = 3. Seuil de +0,005 jamais approché.
- Rappel à 1 000 sur la France, union + profondeur : 0,455 ; avec M1 en plus : 0,461.

## Limites
- Le marché des playlists de la vue est propagé depuis les titres-graines de `titres/marche.py` (deux tours) : 398 440 playlists françaises, accord de 93,9 % avec le marché de V sur 12 031 playlists. L'époque vient de `epoque_validation` ; les genres sont des règles sur les mots du titre, grossières.
- Mémoire : trois scripts ont dépassé 800 Mo (passe sur la vue 1,26 Go, M1 1,04 Go, M3 1,0 Go), tous sous 2 minutes. Le témoin a été lancé avec 1,0 Go libre, sans attendre.
- Seule une découpe (V) a été mesurée, avec un seul réglage par méthode (500 voisines, rareté 0,38 comme `voisins`). La traduction des +3,25 points en score dépend du reclasseur et n'est pas mesurée ici.

## Rejouer
`E:\Hack Deezer\data\_scratch\w1\`, depuis `E:\Hack Deezer\track2` avec `.venv\Scripts\python.exe -X utf8`, dans cet ordre : `passe_vue.py` (comptes, marchés, genres), `diag.py`, `exemples.py`, `m1_voisins_fr.py`, `m1g_voisins_tout.py`, `m3_compilations.py`, `evaluer.py`, `evaluer2.py`, `evaluer3.py`, `scores_scen.py`.
