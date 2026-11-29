// Réglages du rythme de la partie (délais en millisecondes). `demo` remplace les délais en mode démo (?demo=1).
export const TOKENS = {
  points: { rightGuess: 1 },
  botChooseMs: 1800, // le pote simulé « cherche » son son
  botGuessMs: [900, 1700, 2500], // délais des devinettes des potes simulés, dans l'ordre
  noteMaxMs: 8000, // durée maximale d'une note vocale (lecture des souvenirs déjà enregistrés)
  noteMaxChars: 60, // longueur maximale de la phrase du présentateur (elle devient une tuile)
  wordMs: 380, // durée estimée d'un mot dit, pour la transcription mot à mot et le temps de parole des potes simulés
  speakTimeoutMs: 15000, // au-delà, on considère la phrase dite même si la voix ne répond pas
  duckVolume: 0.25, // volume de la musique pendant que quelqu'un parle
  demo: { botChooseMs: 900, botGuessMs: [500, 900, 1300] },
};
