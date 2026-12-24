import pathlib, json
root = pathlib.Path(__file__).resolve().parent
interprete = (root/"dante.js").read_text()
esempi = {}
for f in sorted((root/"esempi").glob("*.dante")):
    # processo.dante e' un esempio CLI (argomenti dopo --): nel
    # playground importa non e' disponibile, quindi resta fuori
    if f.stem == "processo":
        continue
    esempi[f.stem] = f.read_text()
html = """<!DOCTYPE html>
<html lang="it"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Dante — il codice che parla italiano</title>
<style>
:root{color-scheme:dark}*{box-sizing:border-box}
body{margin:0;font-family:system-ui,sans-serif;background:#14100c;color:#f3e9d7}
header{padding:20px 24px 8px}h1{margin:0;font-size:34px}h1 span{color:#e0a458}
header p{color:#c9b896;margin:6px 0 0}
main{display:grid;grid-template-columns:1fr 1fr;gap:16px;padding:16px 24px 24px}
@media(max-width:800px){main{grid-template-columns:1fr}}
.barra{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px}
button,select{background:#2a2118;color:#f3e9d7;border:1px solid #57452c;border-radius:10px;padding:9px 14px;font-size:15px;cursor:pointer}
button#esegui{background:#e0a458;color:#221806;font-weight:700;border:none}
.editor{position:relative;height:430px;background:#1d1710;border:1px solid #57452c;border-radius:14px;overflow:hidden}
.editor pre,.editor textarea{position:absolute;inset:0;margin:0;padding:16px;font:15px/1.55 ui-monospace,Menlo,Consolas,monospace;white-space:pre;overflow:auto}
.editor textarea{background:transparent;color:transparent;caret-color:#f3e9d7;border:none;resize:none;outline:none;z-index:2}
.editor pre{z-index:1;pointer-events:none}
.kw{color:#e0a458;font-weight:700}.str{color:#a8d08d}.num{color:#8ecae6}.com{color:#8a7a5f;font-style:italic}
#console{background:#0d0a07;border:1px solid #57452c;border-radius:14px;padding:16px;height:430px;overflow:auto;font:15px/1.6 ui-monospace,monospace;white-space:pre-wrap}
#console .err{color:#ff8a7a}#console .domanda{color:#8ecae6}
h2{font-size:16px;color:#c9b896;margin:0 0 10px}
footer{padding:0 24px 24px;color:#8a7a5f;font-size:14px}
code{color:#e0a458}
</style></head><body>
<header><h1>Dante <span>· il codice che parla italiano</span></h1>
<p>Scrivi codice in italiano, premi Esegui. Parole chiave corte, errori in italiano umano.</p></header>
<main>
<section><h2>Il tuo programma (.dante)</h2>
<div class="barra">
<select id="esempi"></select>
<button id="esegui">▶ Esegui</button>
<button id="pulisci">Pulisci console</button>
</div>
<div class="editor"><pre id="evidenziato"></pre><textarea id="codice" spellcheck="false"></textarea></div>
</section>
<section><h2>Console</h2><div id="console"></div></section>
</main>
<footer>Blocchi con graffe come Rust e Go: <code>se voto &gt; 18 { scrivi "promosso" }</code> · <code>ripeti 3 volte { ... }</code> · <code>per cosa in spesa { ... }</code> · <code>funzione doppio(n) { ... }</code> · <code>struttura Persona { ... }</code> · <code>scegli x { caso ... }</code> · <code>prova dividi(10, 2)</code> — commenti con <code>#</code>.</footer>
<script>
__INTERPRETE__
</script>
<script>
const ESEMPI = __ESEMPI__;
const codice = document.getElementById('codice');
const evidenziato = document.getElementById('evidenziato');
const consoleEl = document.getElementById('console');
const selettore = document.getElementById('esempi');
for (const nome of Object.keys(ESEMPI)) {
  const o = document.createElement('option'); o.value = nome;
  o.textContent = nome.replaceAll('-', ' '); selettore.appendChild(o);
}
function evidenzia(testo) {
  const kw = /\\b(se|altrimenti|mentre|ripeti|volte|per|in|funzione|restituisci|scrivi|chiedi|vero|falso|niente|forse|e|o|non|salta|fermati|importa|pubblica|struttura|enumerazione|scegli|caso|prova)\\b/g;
  return testo.replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/(#[^\\n]*)/g, '\\u0001$1\\u0002')
    .replace(/("[^"]*")/g, '<span class="str">$1</span>')
    .replace(kw, '<span class="kw">$1</span>')
    .replace(/\\b(\\d+(?:\\.\\d+)?)\\b/g, '<span class="num">$1</span>')
    .replace(/\\u0001([^\\u0002]*)\\u0002/g, '<span class="com">$1</span>') + '\\n';
}
function aggiorna() {
  evidenziato.innerHTML = evidenzia(codice.value);
  evidenziato.scrollTop = codice.scrollTop; evidenziato.scrollLeft = codice.scrollLeft;
}
codice.addEventListener('input', aggiorna);
codice.addEventListener('scroll', aggiorna);
codice.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') { e.preventDefault();
    const s = codice.selectionStart;
    codice.setRangeText('    ', s, codice.selectionEnd, 'end'); aggiorna(); }
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') esegui();
});
selettore.addEventListener('change', () => { codice.value = ESEMPI[selettore.value]; aggiorna(); });
document.getElementById('pulisci').onclick = () => consoleEl.textContent = '';
function stampa(testo, classe) {
  const d = document.createElement('div'); if (classe) d.className = classe;
  d.textContent = testo; consoleEl.appendChild(d); consoleEl.scrollTop = consoleEl.scrollHeight;
}
function esegui() {
  consoleEl.textContent = '';
  try {
    Dante.eseguiDante(codice.value, {
      scrivi: (t) => stampa(t),
      scriviErrore: (t) => stampa(t, 'err'),
      chiedi: (domanda) => {
        const risposta = prompt(domanda) ?? '';
        stampa(domanda + ' ' + risposta, 'domanda');
        return risposta;
      },
    });
  } catch (e) {
    if (e instanceof Dante.UscitaDante)
      stampa('[uscita con codice ' + e.codiceUscita + ']', 'domanda');
    else stampa('Errore: ' + e.message, 'err');
  }
}
document.getElementById('esegui').onclick = esegui;
codice.value = ESEMPI['ciao-mondo']; selettore.value = 'ciao-mondo'; aggiorna();
</script></body></html>
"""
html = html.replace("__INTERPRETE__", interprete).replace("__ESEMPI__", json.dumps(esempi, ensure_ascii=False))
(root/"playground.html").write_text(html)
print("playground.html", len(html), "byte, esempi:", list(esempi))
