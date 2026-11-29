// Fausse commande de secours (tests de SECOURS_CMD) : node faux-secours.mjs <mode> [texte]
//   ok : rend un JSON dans un bloc de code ; entree : lit l'entrée standard et rend du markdown ;
//   echec : code 3 ; lent : ne répond pas ; vide : ne rend rien.
const [mode, inline = ''] = process.argv.slice(2);
// gemini : la ligne de la CLI Gemini officielle (… -m <modèle> -o text -p {prompt}) ; vérifie que tout est dans -p et
// que l'entrée standard est fermée vide tout de suite (la CLI Gemini l'ajouterait sinon à la question, ou l'attendrait).
if (mode === 'gemini') {
  const args = process.argv.slice(3);
  const prompt = args[args.indexOf('-p') + 1] || '';
  let s = '';
  const timer = setTimeout(() => { console.log('entrée standard jamais fermée'); process.exit(0); }, 2000);
  process.stdin.on('data', (d) => { s += d; });
  process.stdin.on('end', () => { clearTimeout(timer); console.log(JSON.stringify({modele: args[args.indexOf('-m') + 1], sortie: args[args.indexOf('-o') + 1], consigne: prompt.includes('<consigne>\nConsigne\n</consigne>'), question: prompt.includes('la phrase'), entree: s})); });
}
if (mode === 'ok') console.log('```json\n' + JSON.stringify({via: 'argument', consigne: inline.includes('<consigne>'), donnee: /<donnee>\nla phrase\n<\/donnee>/.test(inline)}) + '\n```');
else if (mode === 'entree') { let s = ''; process.stdin.on('data', (d) => { s += d; }); process.stdin.on('end', () => console.log(`**entrée** ${s.includes('<consigne>\nConsigne') && s.includes('la phrase') ? 'complète' : 'incomplète'}`)); }
else if (mode === 'echec') process.exit(3);
else if (mode === 'lent') setTimeout(() => console.log('trop tard'), 30_000);
else if (mode === 'vide') process.exit(0);
