# Artistes dont les titres les plus écoutés entrent dans le gros catalogue hum2song (h2s.py grande-liste) :
# ce que l'on fredonne en France. Variété et pop francophones d'abord, puis les gros tubes internationaux.
FRANCAIS = """Fréro Delavega|Kendji Girac|Louane|Vianney|Bigflo & Oli|Christophe Maé|M. Pokora|Amir|Slimane|Vitaa|
Julien Doré|Zazie|Calogero|Florent Pagny|Pascal Obispo|Jean-Jacques Goldman|Francis Cabrel|Alain Souchon|Renaud|
Charles Aznavour|Jacques Brel|Daniel Balavoine|France Gall|Michel Sardou|Johnny Hallyday|Claude François|Dalida|
Indochine|Mylène Farmer|Patrick Bruel|Clara Luciani|Juliette Armanet|Angèle|Stromae|Pomme|Hoshi|3 Cafés Gourmands|
Boulevard des Airs|Soprano|Black M|GIMS|Keen'V|Tryo|Grand Corps Malade|Zaho de Sagazan|Santa|Pierre de Maere|
Gaël Faye|Jenifer|Nolwenn Leroy|Christophe Willem|-M-|Superbus|Kyo|Corneille|Aya Nakamura|Zaz|Joe Dassin|
Édith Piaf|Michel Berger|Véronique Sanson|Julien Clerc|Laurent Voulzy|Téléphone|Noir Désir|Louise Attaque|
Les Rita Mitsouko|Yannick Noah|Garou|Céline Dion|Lara Fabian|Hélène Ségara|Natasha St-Pier|Diam's|Sexion d'Assaut|
MC Solaar|IAM|Orelsan|Nekfeu|Jul|Ninho|PNL|Damso|Booba|SCH|Tiakola|Gazo|Werenoi|SDM|Niska|Koba LaD|Naps|Soolking|
Dadju|Tayc|Joseph Kamel|Mentissa|Barbara Pravi|Eddy de Pretto|Lomepal|Roméo Elvis|Therapie TAXI|Cœur de pirate|
Indila|Kids United|Marina Kaye|Fauve|Raphaël|Cali|Bénabar|Sinsemilia|Manau|Ophélie Winter|Larusso|Lorie|Alizée"""

INTERNATIONAUX = """Queen|Michael Jackson|The Beatles|ABBA|Ed Sheeran|Adele|Coldplay|The Weeknd|Bruno Mars|Taylor Swift|
Rihanna|Maroon 5|Imagine Dragons|OneRepublic|Shakira|Lady Gaga|Katy Perry|Billie Eilish|Dua Lipa|Harry Styles|Sia|
Beyoncé|Eminem|Linkin Park|Nirvana|Oasis|U2|The Police|Elton John|Madonna|Whitney Houston|Bob Marley & The Wailers|
Pharrell Williams|Daft Punk|David Guetta|Avicii|Calvin Harris|Black Eyed Peas|Justin Bieber|Ariana Grande|
Olivia Rodrigo|Sam Smith|Lewis Capaldi|James Arthur|John Legend|Amy Winehouse|Bee Gees|a-ha|Journey|TOTO|AC/DC|
Guns N' Roses|Bon Jovi|Scorpions|The Rolling Stones|Pink Floyd|Radiohead|Red Hot Chili Peppers|Green Day|
Arctic Monkeys|The Cranberries|Gorillaz|Stevie Wonder|Ray Charles|Frank Sinatra|Elvis Presley|Aretha Franklin|
Britney Spears|Miley Cyrus|Selena Gomez|Shawn Mendes|Charlie Puth|Hozier|The Killers|Muse|Metallica|David Bowie|
Prince|George Michael|Phil Collins|Eurythmics|Depeche Mode|Tears For Fears|Wham!|Cyndi Lauper|Luis Fonsi|
Enrique Iglesias|J Balvin|Bad Bunny|Gipsy Kings|Tom Odell|Passenger|Mika|Robbie Williams|Backstreet Boys|
One Direction|Alicia Keys|Usher|Ne-Yo|Akon|Sean Paul|Major Lazer|Clean Bandit|Twenty One Pilots|Benson Boone|
Teddy Swims|Sabrina Carpenter|Chappell Roan|Mark Ronson|Gotye|Of Monsters and Men|The Lumineers|Vance Joy"""


def names(block: str) -> list[str]:
    return [n.strip() for n in block.replace("\n", "").split("|") if n.strip()]
