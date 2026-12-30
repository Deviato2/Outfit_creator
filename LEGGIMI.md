# I miei outfit – app Android (versione 35)

App personale Android (Capacitor 8): outfit per stagione e meteo, «Scegli per me»,
«Cosa metto?» per occasione, ricerca e filtri per capo, Guardaroba con foto e prezzi,
Accessori, Valigia, Lavaggio, Statistiche, notifiche mattina/sera, widget home,
backup con foto e backup automatico settimanale.

Tutta l'app sta in **un solo file**, `www/index.html`. Il repository è
**pubblico** e pulito (nessuna chiave, nessun dato personale: outfit e foto
vivono solo sul telefono). GitHub compila l'APK da solo a ogni push: su
`main` lo pubblica nella release **rolling** `apk-latest`, sugli altri branch
lo lascia solo come artefatto della build (utile per provarlo prima di
unirlo a main).
Prima di compilare gira `scripts/check.js`: se sintassi, dati outfit o duplicati
in `www/` non vanno, la build si ferma e non pubblica niente.

## Aggiornare l'app sul telefono

L'app si aggiorna da sola, senza passare da GitHub:

1. All'avvio controlla in silenzio se nella release `apk-latest` c'è una
   build più nuova di quella installata. Se c'è, in home compare il banner
   **«Aggiornamento disponibile»**: tocca **Aggiorna ora**, guarda il
   progresso del download e conferma nell'installer di Android.
   **Più tardi** (o la ×) nasconde il banner per quella build: non
   ricompare a ogni apertura, ma una build ancora più nuova lo rimostra.
2. In **Impostazioni → Aggiornamenti** vedi la build installata e puoi
   toccare **Controlla aggiornamenti** quando vuoi: rimostra anche un
   banner rimandato con «Più tardi». Senza connessione non succede niente:
   l'app resta usabile e il controllo manuale avvisa con un messaggio.
3. La prima volta Android chiede il permesso di installare app da
   «I miei outfit» («Consenti da questa sorgente»): l'app ti guida con una
   schermata dedicata, ed è una cosa da fare una volta sola.
4. L'aggiornamento si installa **sopra** la versione precedente: outfit,
   guardaroba, foto e storico restano. Al primo avvio, se i dati
   predefiniti sono cambiati, l'app propone «Nuova versione degli outfit»:
   toccando **Aggiorna** restano i tuoi outfit creati o modificati, i
   preferiti e lo storico.

In alternativa resta la via manuale: in **Releases** (`apk-latest`) scarica
`OutfitApp.apk`, aprilo dal telefono e installalo sopra la versione
precedente.

> **Non disinstallare l'app** per aggiornarla: perderesti i dati sul telefono.
> Se Android dice «App non installata», di solito è firmata in modo diverso:
> fai prima un backup da Impostazioni, poi disinstalla e reinstalla.

## Backup

- **Impostazioni → Condividi backup**: file JSON con outfit, storico, guardaroba e foto.
  Conservalo fuori dal telefono (Drive, e-mail, WhatsApp…).
- **Backup automatico settimanale** in `Documenti/OutfitBackup/outfit-backup.json`.
- **Ripristina da backup**: il file viene controllato prima di sostituire i dati;
  se non è valido, non viene toccato niente. Prima dell'import l'app salva una
  copia di sicurezza dei dati attuali, ripristinabile da Impostazioni
  («Ripristina la copia di sicurezza pre-import»).
- I backup vecchi si possono ancora importare: le foto del vecchio Diario vengono
  ignorate e, dopo l'import, l'app propone l'aggiornamento dei dati alla versione
  corrente. Un backup di una versione **più nuova** dell'app viene rifiutato.

## Chiave di firma e GitHub Secrets

L'APK è firmato sempre con la stessa chiave: è quello che permette di installare
ogni aggiornamento sopra il precedente. **La chiave non va mai cambiata né persa.**

Chiave e password stanno nei **GitHub Secrets** del repository
(`OUTFIT_KEYSTORE_BASE64` e `OUTFIT_KEYSTORE_PASSWORD`, in
Settings → Secrets and variables → Actions) e non più nei file del repository:
la build ricostruisce la chiave dal secret (nel log: «Chiave di firma
ricostruita dal secret») e si ferma con un errore chiaro se un secret manca.

Il repository è stato ricreato **pubblico e pulito**: la chiave non sta nei
file né nella storia git, e `.gitignore` esclude `keystore/` e `*.p12` per
non farla rientrare per sbaglio. Non va mai committata, incollata in chat o
copiata altrove: vive solo nei Secrets (e nel tuo backup personale fuori da
GitHub).

## Cosa c'è nel repository

- `www/index.html` – tutta l'app (interfaccia, logica e 228 outfit predefiniti).
- `scripts/check.js` – controlli pre-build (sintassi, dati, duplicati,
  collegamenti dell'updater in app).
- `scripts/patch-android.js` – personalizza il progetto Android generato da
  Capacitor (icona, permessi, firma, widget, plugin nativo «Update» per gli
  aggiornamenti in app); si ferma con un errore chiaro se Capacitor cambia
  qualcosa.
- `android-overlay/` – icona, colori, splash e classi Java del widget.
- `package.json`, `package-lock.json`, `capacitor.config.json` – Capacitor 8.
- `.github/workflows/build-apk.yml` – build automatica e pubblicazione in Releases.
- `.github/dependabot.yml` – proposte settimanali di aggiornamento dipendenze.

La cartella `android/` non sta nel repository: la genera la build a ogni push.

## Versioni

La versione dell'app è **35** ovunque: `APPV` in `www/index.html`, `version` in
`package.json` e `versionName` dell'APK. Ogni build da `main` ha un numero
con **offset +100** rispetto al run di GitHub Actions: `versionCode =
100 + run_number`, `versionName = 35.(100 + run_number)`, titolo della
release `apk-latest` con «build 1xx» e asset `OutfitApp.apk`. È quel numero
che l'updater in app confronta con la build installata, ed è sempre più alto
delle vecchie build senza offset, così il primo aggiornamento in app viene
proposto subito. La versione dei **dati** predefiniti è separata (`DATAVER`,
ora 25) e serve solo alla migrazione sul telefono.

## Novità versione 35

- **Aggiornamenti in app**: banner in home quando esce una build nuova
  (rimandabile per-build), pulsante «Controlla aggiornamenti» con build
  installata in Impostazioni, download con progresso e installer Android,
  guida al permesso «installa app sconosciute» la prima volta. Repository
  ricreato pubblico e pulito, release rolling `apk-latest`, build con
  offset +100, chiave di firma solo nei GitHub Secrets.

- Correzione varianti: toccando una variante di un'altra stagione (o fuori
  dai filtri attivi: ricerca, preferiti, capo, lavaggio) la card e l'hero ora
  mostrano davvero l'outfit scelto, con nome e capospalla aggiornati. Prima
  quelle chip si vedevano ma non si selezionavano. Test di regressione in
  `scripts/check.js`.
- Restyling visivo (dati invariati, DATAVER 25): identità calda costante
  (ottone/neutri) con accento che cambia per stagione, hero con campioni
  colore grandi dei capi (o collage foto 2×2 se tutti i capi hanno una foto),
  una sola azione primaria «Lo indosso oggi», meteo come pillola in alto,
  card lista con spina colore e anteprima su due righe, pallini colore nel
  filtro «Per capo», miniature foto più grandi nel Guardaroba, barre delle
  Statistiche solo da 2 utilizzi in su, stati vuoti con icona e testi di
  aiuto accorciati. FAB più piccolo e nascosto allo scroll.

- Lavaggio riattivato (Guardaroba → Lavaggio, più banner in home): gli outfit con
  capi in lavaggio spariscono da consigli, meteo, «Scegli per me» e Valigia.
- Outfit: 230 → 223. I 7 doppioni primavera/estate sono uniti in outfit
  multi-stagione; le varianti che differiscono solo per capospalla si raggruppano
  in una card con varianti espandibili; «Scegli per me» pesca il nucleo e poi la
  variante adatta. Occasioni semplificate in Lavoro / Giorno / Sera / Tempo libero
  (il dettaglio resta), sinonimi unificati.
- Rimossi Diario, Capi simili/dimenticati e Cura dei capi. Tenuti Accessori,
  Statistiche e Valigia. Lo storico degli outfit indossati resta (serve alle
  Statistiche); le foto del Diario vengono eliminate.
- Salvataggi: se un salvataggio fallisce, l'app lo segnala. Import backup con
  validazione e copia di sicurezza pre-import.
- Home più leggera: card caricate a blocchi da 20, foto dei capi caricate solo
  quando visibili. Schede modali accessibili (dialogo, Esc, focus).
- Capacitor 6 → 8, Node 22, Java 21, controlli pre-build in CI, release solo da
  `main`, niente più permesso CAMERA (le foto passano dal selettore file).
- Correzioni cromia (dati v25): sistemati gli abbinamenti con colori in
  conflitto (nero sotto navy, cinture/scarpe orfane, marrone sul twill nero),
  cintura marrone intrecciata al posto della blu dove il blu non era ripreso,
  e 5 nuovi outfit (polo rosa, t-shirt azzurrina, camicia blu, flanella):
  223 → 228 outfit.
- Pulizia: via il duplicato `www/index (1).html` e `da-incollare-su-github/`,
  firme di migrazione vecchie e seed monouso potati (migrazione dai dati attuali
  testata), `.gitignore` aggiunto.
