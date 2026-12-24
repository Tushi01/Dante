'use strict';
// Progetti e pacchetti (0.8): manifesto `dante.toml` (sottoinsieme TOML
// documentato in SPECIFICA.md: sezioni [progetto]/[dipendenze], valori
// testo e tabelle inline) e lockfile `dante.blocco` (JSON) che blocca le
// dipendenze: per percorso locale con impronta SHA-256 dei sorgenti .dante,
// per git con il commit esatto. Zero dipendenze; git si usa solo per
// clonare/aggiornare dipendenze git in `dante installa`.
const { ErroreDante } = require('./errori.js');

function fsNode() { try { return require('fs'); } catch { return null; } }
function pathNode() { try { return require('path'); } catch { return null; } }

function erroreManifesto(messaggio, riga, nomeFile) {
  return new ErroreDante(`dante.toml: ${messaggio}`,
    riga ? { riga, colonna: 1 } : null, nomeFile || 'dante.toml', 'dante.manifesto');
}

// valore TOML del sottoinsieme: "testo" oppure { chiave = "testo", ... }
function leggiValore(testo, riga, nomeFile) {
  testo = testo.trim();
  if (testo.startsWith('"')) {
    try {
      const valore = JSON.parse(testo);
      if (typeof valore !== 'string') throw new Error('non testo');
      return valore;
    } catch {
      throw erroreManifesto(`testo non valido: ${testo} (usa le virgolette doppie; per percorsi Windows usa / oppure raddoppia le \\: "C:\\\\progetti\\\\mio")`, riga, nomeFile);
    }
  }
  if (testo.startsWith('{') && testo.endsWith('}')) {
    const tabella = {};
    const dentro = testo.slice(1, -1).trim();
    if (!dentro) return tabella;
    // divide sulle virgole fuori dalle virgolette
    const parti = [];
    let corrente = '', inTesto = false;
    for (const c of dentro) {
      if (c === '"') inTesto = !inTesto;
      if (c === ',' && !inTesto) { parti.push(corrente); corrente = ''; }
      else corrente += c;
    }
    parti.push(corrente);
    for (const parte of parti) {
      const uguale = parte.indexOf('=');
      if (uguale < 0)
        throw erroreManifesto(`nella tabella inline serve chiave = "valore", non: ${parte.trim()}`, riga, nomeFile);
      const chiave = parte.slice(0, uguale).trim();
      tabella[chiave] = leggiValore(parte.slice(uguale + 1), riga, nomeFile);
      if (typeof tabella[chiave] !== 'string')
        throw erroreManifesto(`"${chiave}" deve essere un testo tra virgolette`, riga, nomeFile);
    }
    return tabella;
  }
  throw erroreManifesto(
    `valore non supportato: ${testo} (Dante accetta testi tra virgolette e tabelle inline { ... })`,
    riga, nomeFile);
}

function leggiManifesto(testo, nomeFile) {
  const manifesto = { nome: null, versione: null, ingresso: 'principale.dante', dipendenze: [] };
  let sezione = null;
  const righe = testo.split('\n');
  righe.forEach((rigaGrezza, indice) => {
    const riga = indice + 1;
    // commento # fuori dalle virgolette
    let pulita = '', inTesto = false;
    for (const c of rigaGrezza) {
      if (c === '"') inTesto = !inTesto;
      if (c === '#' && !inTesto) break;
      pulita += c;
    }
    pulita = pulita.trim();
    if (!pulita) return;
    if (pulita.startsWith('[')) {
      const m = /^\[([A-Za-z0-9_-]+)\]$/.exec(pulita);
      if (!m) throw erroreManifesto(`sezione non valida: ${pulita}`, riga, nomeFile);
      sezione = m[1];
      if (!['progetto', 'dipendenze'].includes(sezione))
        throw erroreManifesto(
          `sezione sconosciuta "[${sezione}]": le sezioni sono [progetto] e [dipendenze]`, riga, nomeFile);
      return;
    }
    const uguale = pulita.indexOf('=');
    if (uguale < 0)
      throw erroreManifesto(`riga non valida: ${pulita} (serve chiave = valore)`, riga, nomeFile);
    const chiave = pulita.slice(0, uguale).trim();
    if (!/^[A-Za-z0-9_-]+$/.test(chiave))
      throw erroreManifesto(`chiave non valida: "${chiave}"`, riga, nomeFile);
    const valore = leggiValore(pulita.slice(uguale + 1), riga, nomeFile);
    if (sezione === 'progetto' || sezione === null) {
      if (!['nome', 'versione', 'ingresso'].includes(chiave))
        throw erroreManifesto(
          `chiave sconosciuta "${chiave}" in [progetto]: le chiavi sono nome, versione, ingresso`,
          riga, nomeFile);
      if (typeof valore !== 'string')
        throw erroreManifesto(`"${chiave}" deve essere un testo tra virgolette`, riga, nomeFile);
      manifesto[chiave] = valore;
    } else {
      // dipendenza: { percorso = "..." } oppure { git = "...", revisione = "..." }
      if (typeof valore === 'string')
        throw erroreManifesto(
          `dipendenza "${chiave}": scrivi ${chiave} = { percorso = "../${chiave}" } oppure ${chiave} = { git = "URL", revisione = "commit" }`,
          riga, nomeFile);
      const chiavi = Object.keys(valore);
      const sconosciute = chiavi.filter((k) => !['percorso', 'git', 'revisione'].includes(k));
      if (sconosciute.length)
        throw erroreManifesto(
          `dipendenza "${chiave}": chiavi sconosciute ${sconosciute.join(', ')} (usa percorso, oppure git e revisione)`,
          riga, nomeFile);
      if (!!valore.percorso === !!valore.git)
        throw erroreManifesto(
          `dipendenza "${chiave}": serve esattamente uno tra percorso e git`, riga, nomeFile);
      if (valore.percorso && valore.revisione)
        throw erroreManifesto(
          `dipendenza "${chiave}": revisione si usa solo con git (per percorso l'impronta va nel blocco)`,
          riga, nomeFile);
      if (manifesto.dipendenze.some((d) => d.nome === chiave))
        throw erroreManifesto(`dipendenza "${chiave}" ripetuta`, riga, nomeFile);
      manifesto.dipendenze.push({
        nome: chiave, percorso: valore.percorso || null,
        git: valore.git || null, revisione: valore.revisione || null,
      });
    }
  });
  if (!manifesto.nome)
    throw erroreManifesto('manca nome in [progetto]: esempio nome = "mio-progetto"', null, nomeFile);
  // D-04: nome diventa il nome dell'eseguibile in "costruisci" senza file:
  // stessa regola di "dante nuovo", niente percorsi ("../fuga" rifiutato)
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(manifesto.nome))
    throw erroreManifesto(
      `nome di progetto non valido: "${manifesto.nome}" (lettere, numeri, - e _; niente percorsi)`,
      null, nomeFile);
  // D-04: ingresso deve restare dentro il progetto (niente assoluti o ..)
  manifesto.ingresso = manifesto.ingresso.replace(/\\/g, '/');
  if (!manifesto.ingresso || manifesto.ingresso === '.' ||
      manifesto.ingresso.startsWith('/') ||
      /^[A-Za-z]:/.test(manifesto.ingresso) ||
      manifesto.ingresso.split('/').includes('..'))
    throw erroreManifesto(
      `ingresso non valido: "${manifesto.ingresso}" (deve essere un percorso relativo dentro il progetto, senza "..")`,
      null, nomeFile);
  // D-12: git/revisione finiscono come argomenti di git: niente opzioni
  for (const dep of manifesto.dipendenze) {
    if (dep.git && (dep.git.startsWith('-') || /[\s\u0000-\u001f]/.test(dep.git)))
      throw erroreManifesto(
        `dipendenza "${dep.nome}": git non valido: "${dep.git}" (un URL o percorso non inizia con "-" e non contiene spazi)`,
        null, nomeFile);
    if (dep.revisione &&
        (dep.revisione.startsWith('-') || /[\s\u0000-\u001f]/.test(dep.revisione)))
      throw erroreManifesto(
        `dipendenza "${dep.nome}": revisione non valida: "${dep.revisione}" (un commit, tag o branch non inizia con "-" e non contiene spazi)`,
        null, nomeFile);
  }
  return manifesto;
}

// cerca dante.toml salendo da dirInizio; restituisce { dir, manifesto } o null
function trovaManifesto(dirInizio) {
  const fs = fsNode(), path = pathNode();
  if (!fs || !path || !dirInizio) return null;
  let dir = path.resolve(dirInizio);
  for (;;) {
    const file = path.join(dir, 'dante.toml');
    if (fs.existsSync(file))
      return { dir, manifesto: leggiManifesto(fs.readFileSync(file, 'utf8'), file) };
    const genitore = path.dirname(dir);
    if (genitore === dir) return null;
    dir = genitore;
  }
}

// impronta SHA-256 dei sorgenti .dante di una dipendenza locale (ricorsiva,
// percorsi relativi ordinati): blocca il contenuto nel lockfile
function improntaDipendenza(dir) {
  const fs = fsNode(), path = pathNode();
  const crypto = require('crypto');
  const hash = crypto.createHash('sha256');
  const visita = (corrente, prefisso) => {
    const voci = fs.readdirSync(corrente, { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const voce of voci) {
      if (voce.name === '.git' || voce.name === '.dante') continue;
      const relativo = prefisso ? `${prefisso}/${voce.name}` : voce.name;
      if (voce.isDirectory()) visita(path.join(corrente, voce.name), relativo);
      else if (voce.name.endsWith('.dante')) {
        hash.update(relativo + '\n');
        // D-05: fine-riga normalizzati (CRLF/CR -> LF, latin1 preserva i
        // byte): stesso contenuto logico, stessa impronta su ogni OS
        hash.update(fs.readFileSync(path.join(corrente, voce.name))
          .toString('latin1').replace(/\r\n?/g, '\n'), 'latin1');
        hash.update('\n');
      }
    }
  };
  visita(dir, '');
  return hash.digest('hex');
}

function git(dir, argomenti) {
  const { spawnSync } = require('child_process');
  const r = spawnSync('git', argomenti, { cwd: dir, encoding: 'utf8' });
  if (r.error)
    throw new ErroreDante(
      'git non trovato: serve per le dipendenze git (installa git o usa dipendenze con percorso)',
      null, null, 'dante.dipendenze');
  return r;
}

// D-02: confronto URL git. I percorsi locali git li salva assoluti in
// origin, quindi si confrontano risolti; gli URL remoti alla lettera
// (a meno dello slash finale).
function percorsoLocaleGit(valore) {
  return !/^[a-z][a-z0-9+.-]*:\/\//i.test(valore) &&
    !/^[^/@]+@[^/:]+:/.test(valore);
}
function stessaOrigineGit(path, dirProgetto, a, b) {
  if (!a || !b) return false;
  if (percorsoLocaleGit(a) && percorsoLocaleGit(b))
    return path.resolve(dirProgetto, a) === path.resolve(dirProgetto, b);
  return a.replace(/\/+$/, '') === b.replace(/\/+$/, '');
}

// un commit è "in" un repository se è raggiungibile dai riferimenti
// scaricati da origin (rami remoti o tag), non solo presente in locale
function raggiungibileDaOrigin(dir, commit) {
  if (!commit) return false;
  const riferimenti = git(dir, ['for-each-ref',
    '--format=%(objectname)', 'refs/remotes/origin', 'refs/tags'])
    .stdout.split('\n').map((r) => r.trim()).filter(Boolean);
  return riferimenti.some((riferimento) =>
    git(dir, ['merge-base', '--is-ancestor', commit, riferimento]).status === 0);
}

// Risolve le dipendenze del progetto in dirProgetto.
// opzioni.installa: clona/aggiorna le dipendenze git in .dante/dipendenze/.
// Senza installa non tocca la rete: percorso locale sempre, git solo se già
// presente. Restituisce { manifesto, dipendenze: [{nome, tipo, dir, ...}],
// blocco } dove blocco è il contenuto da scrivere in dante.blocco.
function risolviDipendenze(dirProgetto, opzioni = {}) {
  const fs = fsNode(), path = pathNode();
  const fileManifesto = path.join(dirProgetto, 'dante.toml');
  if (!fs.existsSync(fileManifesto))
    throw new ErroreDante(
      `nessun dante.toml in ${dirProgetto}: crea il progetto con "dante nuovo <nome>" o aggiungi il manifesto`,
      null, null, 'dante.manifesto');
  const manifesto = leggiManifesto(fs.readFileSync(fileManifesto, 'utf8'), fileManifesto);
  const dipendenze = [];
  for (const dep of manifesto.dipendenze) {
    if (dep.percorso) {
      const dir = path.resolve(dirProgetto, dep.percorso);
      if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory())
        throw new ErroreDante(
          `dipendenza "${dep.nome}": cartella non trovata: ${dir} (percorso "${dep.percorso}" in dante.toml)`,
          null, null, 'dante.dipendenze');
      dipendenze.push({
        nome: dep.nome, tipo: 'percorso', dir, percorso: dep.percorso,
        impronta: improntaDipendenza(dir),
      });
    } else {
      const dir = path.join(dirProgetto, '.dante', 'dipendenze', dep.nome);
      let urlCambiata = false;
      if (!fs.existsSync(path.join(dir, '.git'))) {
        if (!opzioni.installa)
          throw new ErroreDante(
            `dipendenza git "${dep.nome}" non installata: esegui "dante installa" (la scarica in .dante/dipendenze/${dep.nome})`,
            null, null, 'dante.dipendenze');
        fs.mkdirSync(path.dirname(dir), { recursive: true });
        // D-12: "--" separa le opzioni da URL e destinazione
        const clone = git(dirProgetto, ['clone', '--quiet', '--', dep.git, dir]);
        if (clone.status !== 0)
          throw new ErroreDante(
            `dipendenza "${dep.nome}": git clone fallito da ${dep.git}: ${(clone.stderr || '').trim()}`,
            null, null, 'dante.dipendenze');
      } else {
        // D-02: l'URL in dante.toml deve coincidere con origin del clone,
        // altrimenti il blocco certificherebbe URL nuovo + commit vecchio
        const origine = git(dir, ['remote', 'get-url', 'origin']);
        const urlOrigine = origine.status === 0 ? origine.stdout.trim() : null;
        if (!stessaOrigineGit(path, dirProgetto, urlOrigine, dep.git)) {
          if (!opzioni.installa)
            throw new ErroreDante(
              `dipendenza "${dep.nome}": l'URL git in dante.toml (${dep.git}) è diversa da quella installata (${urlOrigine || 'nessuna origin'}): esegui "dante installa" per aggiornarla`,
              null, null, 'dante.dipendenze');
          urlCambiata = true;
          // percorso locale: origin va assoluta, fetch gira nel clone
          const urlNuova = percorsoLocaleGit(dep.git)
            ? path.resolve(dirProgetto, dep.git) : dep.git;
          const imposta = urlOrigine
            ? git(dir, ['remote', 'set-url', 'origin', urlNuova])
            : git(dir, ['remote', 'add', 'origin', urlNuova]);
          const fetch = imposta.status === 0
            ? git(dir, ['fetch', '--quiet', '--prune', '--prune-tags', 'origin']) : imposta;
          if (fetch.status !== 0)
            throw new ErroreDante(
              `dipendenza "${dep.nome}": non riesco ad aggiornare il clone da ${dep.git}: ${(fetch.stderr || '').trim()}`,
              null, null, 'dante.dipendenze');
        }
      }
      if (urlCambiata && dep.revisione) {
        // il commit deve esistere nel NUOVO repository: gli oggetti del
        // vecchio clone restano in locale, quindi si verifica che la
        // revisione sia raggiungibile dai riferimenti appena scaricati
        const risolta = git(dir, ['rev-parse', '--verify', '--quiet',
          `origin/${dep.revisione}^{commit}`]);
        const commit = risolta.status === 0 ? risolta.stdout.trim()
          : (git(dir, ['rev-parse', '--verify', '--quiet',
              `${dep.revisione}^{commit}`]).stdout || '').trim();
        const raggiungibile = raggiungibileDaOrigin(dir, commit);
        if (!raggiungibile)
          throw new ErroreDante(
            `dipendenza "${dep.nome}": revisione ${dep.revisione} non trovata in ${dep.git} (URL cambiata in dante.toml): aggiorna anche la revisione o ripristina l'URL`,
            null, null, 'dante.dipendenze');
      }
      if (!dep.revisione && opzioni.installa && (urlCambiata ||
          !raggiungibileDaOrigin(dir,
            git(dir, ['rev-parse', 'HEAD']).stdout.trim()))) {
        // senza revisione: HEAD deve diventare quello del nuovo origin,
        // non restare il commit del vecchio repository (anche dopo un
        // cambio URL fallito a metà, con origin già aggiornata)
        const testa = git(dir, ['remote', 'set-head', 'origin', '--auto']);
        const checkout = testa.status === 0
          ? git(dir, ['checkout', '--quiet', 'origin/HEAD', '--']) : testa;
        if (checkout.status !== 0)
          throw new ErroreDante(
            `dipendenza "${dep.nome}": non riesco a passare al ramo principale di ${dep.git}: ${(checkout.stderr || '').trim()}`,
            null, null, 'dante.dipendenze');
      }
      if (dep.revisione) {
        const attuale = git(dir, ['rev-parse', 'HEAD']).stdout.trim();
        if (urlCambiata || (attuale !== dep.revisione && !attuale.startsWith(dep.revisione))) {
          if (!opzioni.installa)
            throw new ErroreDante(
              `dipendenza "${dep.nome}": è al commit ${attuale.slice(0, 12)} ma dante.toml chiede ${dep.revisione}: esegui "dante installa"`,
              null, null, 'dante.dipendenze');
          const remota = urlCambiata && git(dir, ['rev-parse', '--verify',
            '--quiet', `origin/${dep.revisione}^{commit}`]).status === 0;
          const bersaglio = remota ? `origin/${dep.revisione}` : dep.revisione;
          let checkout = git(dir, ['checkout', '--quiet', bersaglio, '--']);
          if (checkout.status !== 0) {
            git(dir, ['fetch', '--quiet', 'origin']);
            checkout = git(dir, ['checkout', '--quiet', bersaglio, '--']);
          }
          if (checkout.status !== 0)
            throw new ErroreDante(
              `dipendenza "${dep.nome}": revisione ${dep.revisione} non trovata in ${dep.git}`,
              null, null, 'dante.dipendenze');
        }
      }
      const revisione = git(dir, ['rev-parse', 'HEAD']).stdout.trim();
      // D-02: mai bloccare URL + commit che in quel repository non esiste
      // (es. clone rimasto al commit del vecchio URL dopo un cambio)
      if (!raggiungibileDaOrigin(dir, revisione))
        throw new ErroreDante(
          `dipendenza "${dep.nome}": il clone è al commit ${revisione.slice(0, 12)}, che non risulta in ${dep.git}: aggiorna revisione/URL in dante.toml ed esegui "dante installa" (o rimuovi .dante/dipendenze/${dep.nome} e reinstalla)`,
          null, null, 'dante.dipendenze');
      dipendenze.push({
        nome: dep.nome, tipo: 'git', dir, git: dep.git, revisione,
      });
    }
  }
  const blocco = {
    versione: 1,
    progetto: manifesto.nome,
    dipendenze: dipendenze.map((d) => d.tipo === 'percorso'
      ? { nome: d.nome, tipo: 'percorso', percorso: d.percorso, impronta: d.impronta }
      : { nome: d.nome, tipo: 'git', git: d.git, revisione: d.revisione }),
  };
  return { manifesto, dipendenze, blocco };
}

function scriviBlocco(dirProgetto, blocco) {
  const fs = fsNode(), path = pathNode();
  const file = path.join(dirProgetto, 'dante.blocco');
  fs.writeFileSync(file, JSON.stringify(blocco, null, 2) + '\n');
  return file;
}

// se dante.blocco esiste, le dipendenze risolte devono coincidere
function verificaBlocco(dirProgetto, risoluzione) {
  const fs = fsNode(), path = pathNode();
  const file = path.join(dirProgetto, 'dante.blocco');
  if (!fs.existsSync(file)) return false;
  let blocco;
  try { blocco = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch {
    throw new ErroreDante(
      'dante.blocco non è JSON valido: rigeneralo con "dante installa"',
      null, null, 'dante.dipendenze');
  }
  if (!blocco || typeof blocco !== 'object' || Array.isArray(blocco) ||
      !Array.isArray(blocco.dipendenze) ||
      blocco.dipendenze.some((d) => !d || typeof d !== 'object' ||
        typeof d.nome !== 'string'))
    throw new ErroreDante(
      'dante.blocco non è valido: serve un oggetto JSON con "dipendenze" come lista; rigeneralo con "dante installa"',
      null, null, 'dante.dipendenze');
  const attese = new Map(blocco.dipendenze.map((d) => [d.nome, d]));
  for (const dep of risoluzione.dipendenze) {
    const attesa = attese.get(dep.nome);
    if (!attesa)
      throw new ErroreDante(
        `dipendenza "${dep.nome}" non è in dante.blocco: esegui "dante installa" per bloccarla`,
        null, null, 'dante.dipendenze');
    if (dep.tipo === 'percorso' && attesa.impronta !== dep.impronta)
      throw new ErroreDante(
        `dipendenza "${dep.nome}" cambiata rispetto a dante.blocco (impronta diversa): se il cambiamento è voluto, esegui "dante installa"`,
        null, null, 'dante.dipendenze');
    if (dep.tipo === 'git' && attesa.git !== dep.git)
      throw new ErroreDante(
        `dipendenza "${dep.nome}": l'URL git in dante.toml (${dep.git}) è diversa da quella in dante.blocco (${attesa.git}): esegui "dante installa"`,
        null, null, 'dante.dipendenze');
    if (dep.tipo === 'git' && attesa.revisione !== dep.revisione)
      throw new ErroreDante(
        `dipendenza "${dep.nome}" al commit ${dep.revisione.slice(0, 12)} ma dante.blocco blocca ${String(attesa.revisione).slice(0, 12)}: esegui "dante installa"`,
        null, null, 'dante.dipendenze');
  }
  return true;
}

module.exports = {
  leggiManifesto, trovaManifesto, risolviDipendenze,
  scriviBlocco, verificaBlocco, improntaDipendenza,
};
