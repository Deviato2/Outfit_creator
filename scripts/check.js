/* Controlli pre-build: girano in CI prima di compilare l'APK.
   Se qualcosa non va, la build si ferma qui invece di pubblicare un'app rotta. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
let failures = 0;
function ok(cond, msg) {
  if (cond) { console.log('  ok  ' + msg); }
  else { failures++; console.error('FAIL  ' + msg); }
}

const html = fs.readFileSync(path.join(ROOT, 'www', 'index.html'), 'utf8');

/* 1. Sintassi JS dell'app */
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
ok(scripts.length === 1, 'un solo blocco <script> in www/index.html');
try { new vm.Script(scripts[0]); ok(true, 'sintassi JS valida'); }
catch (e) { ok(false, 'sintassi JS valida (' + e.message + ')'); }

/* 2. Dati outfit predefiniti */
const m = scripts[0].match(/var DEFAULTS=(\[[\s\S]*?\n\]);/);
ok(!!m, 'DEFAULTS trovato');
const DEFAULTS = m ? vm.runInNewContext(m[1]) : [];
const SEASONS = ['autunno', 'inverno', 'primavera', 'estate'];
const TAGS = ['Lavoro', 'Giorno', 'Sera', 'Tempo libero'];
const ids = new Set();
let bad = [];
for (const o of DEFAULTS) {
  if (!o.id || ids.has(o.id)) bad.push('id duplicato/mancante: ' + o.id);
  ids.add(o.id);
  for (const k of ['season', 'name', 'occasion', 'top', 'outer', 'pants', 'shoes', 'perfume'])
    if (typeof o[k] !== 'string' || !o[k]) bad.push(o.id + ': campo ' + k + ' mancante');
  if (!SEASONS.includes(o.season)) bad.push(o.id + ': stagione non valida ' + o.season);
  if (o.seasons && (!Array.isArray(o.seasons) || o.seasons.some(s => !SEASONS.includes(s)) || !o.seasons.includes(o.season)))
    bad.push(o.id + ': seasons non valido');
  if (!Array.isArray(o.tags) || !o.tags.length || o.tags.some(t => !TAGS.includes(t))) bad.push(o.id + ': tag occasione non validi');
  if (o.outer === '(Nessuno)') bad.push(o.id + ': sinonimo (Nessuno) non normalizzato');
  if (o.perfume === 'Dylan Blue') bad.push(o.id + ': sinonimo Dylan Blue non normalizzato');
}
ok(bad.length === 0, 'DEFAULTS: ' + DEFAULTS.length + ' outfit, campi/stagioni/tag validi' + (bad.length ? ' — ' + bad.slice(0, 5).join('; ') : ''));

/* nessun doppione esatto top+capospalla+pantaloni+scarpe */
function norm(v) {
  return String(v || '').toLowerCase()
    .replace(/\(senza capospalla\)|\(nessuno\)/g, '(senza)')
    .replace(/blue/g, 'blu').replace(/\s+/g, ' ').trim();
}
const combos = new Map();
for (const o of DEFAULTS) {
  const k = [o.top, o.outer, o.pants, o.shoes].map(norm).join('|');
  if (combos.has(k)) bad.push('doppione ' + combos.get(k) + ' = ' + o.id);
  combos.set(k, o.id);
}
ok(!bad.some(b => b.startsWith('doppione')), 'nessun outfit doppione esatto');

/* conteggi per stagione (gli outfit multi-stagione contano in entrambe) */
const perSeason = {};
for (const s of SEASONS) perSeason[s] = DEFAULTS.filter(o => (o.seasons || [o.season]).includes(s)).length;
console.log('  outfit per stagione: ' + SEASONS.map(s => s + ' ' + perSeason[s]).join(', ') + ' (totale ' + DEFAULTS.length + ')');
ok(SEASONS.every(s => perSeason[s] >= 20), 'ogni stagione ha almeno 20 outfit');

/* nuclei (top+pantaloni+scarpe): le card raggruppate in home */
const nuclei = new Set(DEFAULTS.map(o => [o.top, o.pants, o.shoes].map(norm).join('|')));
console.log('  nuclei distinti (card raggruppate): ' + nuclei.size);

/* 3. Versione dati e firme di migrazione */
const dv = scripts[0].match(/var DATAVER=(\d+);/);
ok(!!dv, 'DATAVER presente (' + (dv && dv[1]) + ')');
const ps = scripts[0].match(/var PREVSIG=(\{.*\});/);
let prevsig = null;
try { prevsig = ps && JSON.parse(ps[1]); } catch (e) { /* sotto */ }
ok(!!prevsig && !!prevsig[String(Number(dv[1]) - 1)] && !!prevsig[dv[1]],
  'PREVSIG contiene le firme della versione precedente e di quella corrente');

/* 4. Nessun file duplicato in www/ (finirebbe nell'APK) */
const wwwFiles = fs.readdirSync(path.join(ROOT, 'www')).filter(f => fs.statSync(path.join(ROOT, 'www', f)).isFile());
const hashes = new Map();
let dup = null;
for (const f of wwwFiles) {
  const h = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'www', f))).digest('hex');
  if (hashes.has(h)) dup = hashes.get(h) + ' = ' + f;
  hashes.set(h, f);
}
ok(!dup, 'nessun file duplicato in www/' + (dup ? ' (' + dup + ')' : '') + ' [' + wwwFiles.join(', ') + ']');

/* 5. Funzioni rimosse non devono ricomparire */
for (const name of ['openDiary', 'openSimilar', 'openForgotten', 'openCare', 'careBanner'])
  ok(!scripts[0].includes('function ' + name), 'funzione rimossa assente: ' + name);
ok(scripts[0].includes('function isWash(name){return data.cx.wash.indexOf(name)>-1;}'), 'Lavaggio attivo (isWash reale)');

/* 6. Varianti selezionabili anche fuori dai filtri correnti (bug build-31):
   le chip mostrano varianti di altre stagioni, quindi la variante toccata
   (state.varPick) deve diventare il rappresentante della card e dell'hero,
   anche se non e' nella lista filtrata passata a groupOutfits. */
{
  const grab = name => {
    const m = scripts[0].match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n\\}'));
    return m && m[0];
  };
  const nkM = scripts[0].match(/function nucleusKey\(o\)\{[^\n]*\}/);
  const nk = nkM && nkM[0], go = grab('groupOutfits');
  ok(!!nk && !!go, 'nucleusKey/groupOutfits estratti per il test varianti');
  if (nk && go) {
    const mk = (id, season, outer) => ({ id, season, top: 'Polo blu', pants: 'Jeans', shoes: 'Vans', outer });
    const inv = mk('inv', 'inverno', 'Cappotto'), aut = mk('aut', 'autunno', 'Bomber');
    const sandbox = {
      data: { outfits: [inv, aut] },
      state: { varPick: {} },
      missingList: () => [],
      variantScore: () => 0,
    };
    vm.createContext(sandbox);
    vm.runInContext(nk + '\n' + go, sandbox);
    const g0 = sandbox.groupOutfits([inv])[0];
    ok(g0.rep.id === 'inv' && g0.all.length === 2,
      'varianti: senza scelta rep = outfit filtrato, chip = tutte le varianti');
    sandbox.state.varPick[g0.key] = 'aut';
    const g1 = sandbox.groupOutfits([inv])[0];
    ok(g1.rep.id === 'aut',
      'varianti: scelta altra stagione diventa rep della card (lista filtrata)');
    const g2 = sandbox.groupOutfits([inv])[0];
    ok(g2.rep.id === 'aut' && g2.vars.length === 1,
      'varianti: scelta altra stagione diventa rep anche per l\'hero (lista di 1)');
    sandbox.state.varPick[g0.key] = 'inv';
    ok(sandbox.groupOutfits([inv])[0].rep.id === 'inv',
      'varianti: si puo\' tornare alla variante di stagione');
  }
  ok(/var heroShown=hg\.rep;/.test(scripts[0]) && scripts[0].includes('cardHtml(heroShown,'),
    'varianti: l\'hero renderizza hg.rep (la variante scelta), non l\'outfit di partenza');
}

/* 7. Aggiornamenti in-app e firma dai Secrets: se qualcuno rompe questi
   collegamenti, meglio saperlo qui che sul telefono. Schema atteso:
   release rolling apk-latest, titolo con "build 1xx" (offset +100),
   asset OutfitApp.apk, confronto con App.getInfo().build. */
{
  for (const id of ['update-banner', 'update-title', 'update-text', 'update-now',
                    'update-later', 'update-dismiss', 'update-progress',
                    'update-check', 'update-version',
                    'update-perm-modal', 'update-perm-open', 'update-perm-close'])
    ok(html.includes('id="' + id + '"'), 'index.html: #' + id + ' presente (aggiornamenti)');
  ok(html.includes('https://api.github.com/repos/Deviato2/Outfit_creator/releases/tags/apk-latest'),
    'index.html: URL API aggiornamenti (apk-latest) presente');
  ok(html.includes("a.name==='OutfitApp.apk'"), 'index.html: asset OutfitApp.apk cercato nella release');
  ok(/build\\s\*\(\\d\+\)/.test(html), 'index.html: build letta dal titolo release ("build 1xx")');
  ok(html.includes('meta.updateDismissedBuild'), 'index.html: banner rimandato per-build (dismissed persistente)');
  ok(html.includes("plug('Update')") && html.includes('downloadAndInstall') &&
     html.includes('canInstall') && html.includes('openInstallSettings'),
    'index.html: plugin Update usato (download/permesso/impostazioni)');
  ok(!html.includes('Ricettario'), 'index.html: nessun residuo del pattern Chef in Tasca');

  const patch = fs.readFileSync(path.join(ROOT, 'scripts', 'patch-android.js'), 'utf8');
  ok(patch.includes('class UpdatePlugin') && patch.includes('@CapacitorPlugin(name = "Update")'),
    'patch-android: plugin nativo Update presente');
  ok(patch.includes('package it.saverio.outfit;'), 'patch-android: UpdatePlugin nel package it.saverio.outfit');
  ok(patch.includes('registerPlugin(UpdatePlugin.class)') &&
     patch.includes('registerPlugin(WidgetBridgePlugin.class)'),
    'patch-android: MainActivity registra Update e WidgetBridge');
  ok(patch.includes('REQUEST_INSTALL_PACKAGES'), 'patch-android: permesso installazione dichiarato');
  ok(patch.includes('external-files-path') && patch.includes('file_paths.xml'),
    'patch-android: FileProvider copre la cartella esterna (APK scaricato)');
  ok(patch.includes('process.env.OUTFIT_KEYSTORE_PASSWORD'),
    'patch-android: password di firma letta dal Secret (ambiente), non dal repo');
  ok(!patch.includes('Ricettario'), 'patch-android: nessun residuo del pattern Chef in Tasca');

  const gi = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  ok(/^keystore\/$/m.test(gi) && /^\*\.p12$/m.test(gi),
    '.gitignore: keystore/ e *.p12 esclusi (chiave solo nei Secrets)');
}

/* 8. Funzioni notturne: piano domani, anti-ripetizione, valigia con
   occasioni/swap, costo per utilizzo, proposte, widget, impostazioni. */
{
  const need = [
    ['function confirmPlan(ds,oid)', 'piano: conferma outfit di domani'],
    ['function openPlan(ds,oid)', 'piano: proposta con Conferma/Cambia/Più tardi'],
    ["registerActionTypes", 'notifiche: azioni registrate'],
    ["actionTypeId:'outfit-tomorrow'", 'notifiche: azione serale collegata'],
    ["act==='confirm'", 'notifiche: azione Conferma gestita'],
    ["act==='change'", 'notifiche: azione Cambia gestita'],
    ['function pickWeight(o,rec)', 'Scegli per me: pesi anti-ripetizione'],
    ['function recentItems()', 'Scegli per me: capi recenti dallo storico'],
    ['function tripSwap(i)', 'valigia: swap per giorno'],
    ['function tripOccSel()', 'valigia: occasioni selezionabili'],
    ["data-act=\"tripswap\"", 'valigia: bottone Cambia per giorno'],
    ['Soldi ben spesi', 'costo: classifica soldi ben spesi'],
    ['Da ammortizzare', 'costo: classifica da ammortizzare'],
    ['function comboProposals(n)', 'proposte: combinazioni nuove generate'],
    ['function colorRule(o)', 'proposte: regole di cromia'],
    ["data-act=\"propok\"", 'proposte: Approva presente'],
    ["data-act=\"propno\"", 'proposte: Boccia presente'],
    ['noCombo', 'proposte: bocciate ricordate'],
    ["tag:tag", 'widget: tag dinamico nel payload'],
    ['Dati e backup', 'impostazioni: sezione Dati e backup'],
    ['id="s-rain"', 'impostazioni: toggle pioggia in sezione Meteo'],
  ];
  for (const [needle, msg] of need) ok(scripts[0].includes(needle), msg);
  const widget = fs.readFileSync(path.join(ROOT, 'android-overlay', 'java', 'OutfitWidgetProvider.java'), 'utf8');
  ok(widget.includes('optString("tag"'), 'widget nativo: tag letto dal payload');
}

if (failures) { console.error('\ncheck: ' + failures + ' controlli falliti'); process.exit(1); }
console.log('\ncheck: tutti i controlli superati');
