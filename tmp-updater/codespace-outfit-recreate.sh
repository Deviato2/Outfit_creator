#!/usr/bin/env bash
# Outfit Creator - ricreazione repo pulito pubblico (come Chef in Tasca).
# Da eseguire in un Codespace sul VECCHIO repo Deviato2/Outfit_creator,
# branch aggiornamenti-in-app, dopo `gh auth login` come Deviato2
# (scope workflow; per la fase finalize serve anche delete_repo:
#  gh auth refresh -h github.com -s workflow,delete_repo).
#
# Fasi (una alla volta, con cancello tra una e l'altra):
#   bash codespace-outfit-recreate.sh verify    # recupera+verifica chiave/password dalla storia, NON crea niente
#   bash codespace-outfit-recreate.sh stage     # repo temporaneo PRIVATO + Secrets + push storia pulita (1 commit)
#   # -> attendere build verde sul repo temporaneo e impronta = quella di verify
#   bash codespace-outfit-recreate.sh finalize  # cancella vecchio, rinomina temp -> Outfit_creator, pubblico, build finale
#
# Sicurezza: nessun valore segreto viene mai stampato. I valori recuperati
# stanno solo in /tmp/outfit-hold (chmod 700/600) dentro il Codespace e
# vengono cancellati a fine finalize. La chiave NON viene mai ruotata.
# Il repo temporaneo privato evita che la chiave resti senza casa se
# qualcosa fallisce a meta': il vecchio repo si cancella solo dopo che
# il nuovo ha gia' Secrets, storia pulita e una build verde firmata.
set -euo pipefail
umask 077
OLD="Deviato2/Outfit_creator"
TMPREPO="Deviato2/Outfit_creator-clean"
HOLD="/tmp/outfit-hold"
PHASE="${1:-}"

[ -d .git ] || { echo "ERRORE: eseguire nella root del repo (manca .git)."; exit 1; }
who="$(gh api user --jq .login)"
echo "Account gh: $who"
[ "$who" = "Deviato2" ] || { echo "ERRORE: gh non loggato come Deviato2. Fai: gh auth login -h github.com -p https -w"; exit 1; }

case "$PHASE" in
verify)
  git fetch --all --tags --prune --quiet || true
  echo "Branch: $(git branch --show-current)  HEAD: $(git rev-parse HEAD)"
  echo "Vecchi commit che toccano keystore/patch (da ricontrollare 404 a fine sequenza):"
  git log --all --format='%H %s' -- keystore/outfit.p12 scripts/patch-android.js | head -20
  mkdir -p "$HOLD"; chmod 700 "$HOLD"
  python3 - <<'PY'
import base64, os, re, subprocess, sys
HOLD = "/tmp/outfit-hold"
def run(cmd, inp=None, env=None, check=True):
    r = subprocess.run(cmd, input=inp, capture_output=True, env=env)
    if check and r.returncode != 0:
        sys.exit("ERRORE %s: %s" % (cmd[0], r.stderr.decode(errors="ignore").strip()[-400:]))
    return r
# Keystore binario dalla storia (nel tree attuale non c'e' piu')
shas = run(["git","log","--all","--format=%H","--","keystore/outfit.p12"]).stdout.decode().split()
p12 = None
for sha in shas:
    r = run(["git","show", sha + ":keystore/outfit.p12"], check=False)
    if r.returncode == 0 and len(r.stdout) > 500:
        p12 = r.stdout; print("Keystore recuperato dal commit", sha[:12], "(%d byte)" % len(p12)); break
if not p12: sys.exit("ERRORE: keystore/outfit.p12 non trovato in storia. STOP, non cancellare niente.")
# Password dal vecchio fallback in patch-android.js (mai stampata)
hist = run(["git","log","--all","-p","-U0","--","scripts/patch-android.js"]).stdout.decode(errors="ignore")
pw = set()
for m in re.finditer(r"KS_PASSWORD\s*=.*?\|\|\s*(['\"])(.+?)\1", hist): pw.add(m.group(2))
for m in re.finditer(r"KS_PASSWORD\s*=\s*(['\"])(.+?)\1", hist): pw.add(m.group(2))
if len(pw) != 1: sys.exit("ERRORE: %d password distinte in storia (attesa 1). STOP." % len(pw))
password = pw.pop(); print("Password trovata in storia (valore non mostrato).")
# Verifica: la password deve aprire quel keystore + impronta pubblica
tmp = os.path.join(HOLD, "outfit.p12")
open(tmp,"wb").write(p12); os.chmod(tmp,0o600)
env = dict(os.environ, KS_PW=password)
r = run(["openssl","pkcs12","-in",tmp,"-passin","env:KS_PW","-nokeys","-clcerts"], env=env, check=False)
if r.returncode != 0: sys.exit("ERRORE: la password NON apre il keystore. STOP, nessun Secret creato.")
fp = run(["openssl","x509","-fingerprint","-sha256","-noout"], inp=r.stdout, check=False)
print("Impronta pubblica certificato:", fp.stdout.decode().strip() if fp.returncode==0 else "(non letta)")
open(os.path.join(HOLD,"keystore.b64"),"w").write(base64.b64encode(p12).decode())
open(os.path.join(HOLD,"password.txt"),"w").write(password)
for f in ("keystore.b64","password.txt"): os.chmod(os.path.join(HOLD,f),0o600)
print("Verifica chiave/password: OK. Valori in", HOLD, "(solo Codespace, 600).")
print("Prossimo passo: fase stage (repo temporaneo privato + Secrets + storia pulita).")
PY
  ;;
stage)
  [ -s "$HOLD/keystore.b64" ] && [ -s "$HOLD/password.txt" ] || { echo "ERRORE: manca la fase verify."; exit 1; }
  # Il tree corrente deve gia' contenere updater + workflow nuovo, niente keystore/fallback
  grep -q 'releases/tags/apk-latest' www/index.html || { echo "ERRORE: updater non in www/index.html."; exit 1; }
  grep -q '100 +' .github/workflows/build-apk.yml || { echo "ERRORE: workflow senza offset +100 (incolla build-apk.yml nuovo)."; exit 1; }
  grep -q 'secrets.OUTFIT_KEYSTORE_BASE64' .github/workflows/build-apk.yml || { echo "ERRORE: workflow non legge dai Secrets."; exit 1; }
  [ ! -e keystore/outfit.p12 ] || { echo "ERRORE: keystore nel tree. Rimuovilo."; exit 1; }
  if grep -Eq "KS_PASSWORD\s*=.*\|\|\s*['\"]" scripts/patch-android.js; then echo "ERRORE: fallback password ancora in patch-android.js."; exit 1; fi
  echo "Tree pulito: updater OK, workflow offset+Secrets OK, niente keystore/fallback."
  if gh repo view "$TMPREPO" >/dev/null 2>&1; then
    echo "Repo temporaneo $TMPREPO gia' esistente: lo riuso."
  else
    gh repo create "$TMPREPO" --private --description "I miei outfit - app Android personale"
    echo "Repo temporaneo privato creato: $TMPREPO"
  fi
  gh secret set OUTFIT_KEYSTORE_BASE64 --repo "$TMPREPO" < "$HOLD/keystore.b64"
  gh secret set OUTFIT_KEYSTORE_PASSWORD --repo "$TMPREPO" < "$HOLD/password.txt"
  echo "Secrets creati sul repo temporaneo (nomi):"
  gh secret list --repo "$TMPREPO" --json name --jq '.[].name'
  # Storia pulita: un solo commit orfano dal tree corrente
  work="$(mktemp -d /tmp/outfit-clean.XXXXXX)"
  git archive HEAD | tar -x -C "$work"
  # workflow nuovo locale (non committato sul vecchio repo): copialo sopra
  mkdir -p "$work/.github/workflows"
  cp .github/workflows/build-apk.yml "$work/.github/workflows/build-apk.yml"
  cd "$work"
  if find . -name '*.p12' -o -name 'keystore' -type d | grep -q .; then echo "ERRORE: materiale keystore nel tree pulito."; exit 1; fi
  git init -q -b main
  git config user.name "Deviato2"; git config user.email "saverio.photography@gmail.com"
  git add -A
  git commit -qm "Outfit Creator v35: aggiornamenti in app, firma da GitHub Secrets"
  echo "Commit pulito: $(git rev-parse HEAD)  file: $(git ls-files | wc -l)"
  git remote add origin "https://github.com/${TMPREPO}.git"
  git config credential.helper '!gh auth git-credential'
  git push -u origin main
  echo "Push su $TMPREPO completato. La build parte da sola (push su main)."
  echo "CANCELLO: attendi build VERDE su $TMPREPO, step Secrets OK e impronta"
  echo "firma = quella stampata in verify. Solo dopo: fase finalize."
  ;;
finalize)
  [ "${CONFIRM_FINALIZE:-}" = "YES" ] || { echo "Serve CONFIRM_FINALIZE=YES (build verde sul temp gia' verificata?)."; exit 1; }
  names="$(gh secret list --repo "$TMPREPO" --json name --jq '.[].name')"
  grep -qx OUTFIT_KEYSTORE_BASE64 <<<"$names" && grep -qx OUTFIT_KEYSTORE_PASSWORD <<<"$names" \
    || { echo "ERRORE: Secrets mancanti sul repo temporaneo. STOP."; exit 1; }
  echo "Secrets sul temporaneo: OK"
  echo "Cancello il vecchio repo $OLD (storia con chiave/password)..."
  gh repo delete "$OLD" --yes
  echo "Vecchio repo cancellato. Rinomino $TMPREPO -> Outfit_creator..."
  gh api -X PATCH "repos/${TMPREPO}" -f name="Outfit_creator" --jq '.full_name + " private=" + (.private|tostring)'
  echo "Rendo pubblico..."
  gh repo edit "$OLD" --visibility public --accept-visibility-change-consequences
  gh api "repos/${OLD}" --jq '.full_name + " private=" + (.private|tostring) + " default=" + .default_branch'
  echo "Avvio build finale su main (release apk-latest)..."
  gh workflow run build-apk.yml --repo "$OLD" --ref main || gh workflow run "Build APK" --repo "$OLD" --ref main
  sleep 5
  gh run list --repo "$OLD" --limit 3
  rm -rf "$HOLD"
  echo "Valori temporanei in Codespace cancellati ($HOLD rimosso)."
  echo "Prossimi controlli (fuori Codespace, senza login): repo pubblico,"
  echo "release apk-latest scaricabile, vecchi SHA 404, poi elimina il Codespace."
  ;;
*)
  echo "Uso: bash codespace-outfit-recreate.sh verify|stage|finalize"; exit 1;;
esac
