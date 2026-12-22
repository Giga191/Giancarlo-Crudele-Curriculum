# Sito CV interattivo di Giancarlo Crudele

Questo file è lo stato del progetto e il passaggio di consegne tra una chat e l'altra. La lingua
del progetto e dell'utente è l'**italiano**.

**Dopo ogni modifica significativa**, come chiesto dall'utente:
1. aggiorna le parti di questo file che non sono più vere;
2. aggiorna § 0 con l'ultima domanda rimasta aperta;
3. aggiungi una riga datata al § 8 e il dettaglio in cima a `CHANGELOG.md`;
4. scrivi all'utente «CLAUDE.md aggiornato».

## 0. Ultima domanda aperta
**Nessuna domanda in sospeso** (2026-12-22). Restyling grafico e collisioni corrette sono online. Da provare su un
telefono reale: finora solo in emulazione.
Idea facoltativa per il futuro: dominio personalizzato, dal pannello di Render.

## 1. Che cos'è
Un curriculum interattivo, professionale ma simpatico: l'utente guida un cavaliere in una
**città medievale 3D** in stile bruno-simon.com. Ogni edificio ha una porta; entrando, la sezione
del CV si apre come uno stendardo. Bilingue IT/EN.

- Online: https://giancarlo-crudele-cv.onrender.com
- Repo pubblico: https://github.com/Giga191/Giancarlo-Crudele-Curriculum, branch `master`.
- **Ogni push su `master` ripubblica il sito** (static site Render `srv-d95vusfavr4c73cbhuk0`,
  build `npm ci && npm run build`, cartella `dist`). Fai push su `master` solo se l'utente lo chiede.

## 2. Decisioni prese (da non ridiscutere, salvo richiesta dell'utente)
- Vite + Three.js, stile low-poly cartoon. Edifici Kenney (CC0), avatar KayKit Knight (CC0):
  Mixamo è stato scartato perché richiede il login Adobe.
- La città 3D sostituisce il vecchio sito isometrico 2.5D, archiviato in `_archivio-iso/` e non
  cancellato.
- Camera isometrica (ortografica).
- IT/EN con scelta salvata in localStorage, italiano predefinito. Audio spento all'avvio.
- `cv.html` («Salta al CV») resta come versione testuale accessibile, per recruiter, SEO e mobile.

| Edificio | Sezione CV | id |
|---|---|---|
| 🏠 Casa del villaggio | Chi sono | `about` |
| 🏰 Gilda / Castello | Esperienza | `experience` |
| 📜 Torre del Sapere | Istruzione | `education` |
| 🔨 Fucina del fabbro | Competenze | `skills` |
| 🚩 Mercato dei Mercanti | Lingue | `languages` |
| 🍺 Taverna | Hobby | `hobbies` |
| 🕊️ Torre del Messaggero | Contatti | `contact` |

## 3. Dove mettere le mani
- `js/content.js`: **tutti i testi del CV**, chiavi `it` ed `en`. È l'unica fonte, usata dalla città
  3D e da `cv.html`: per cambiare un testo si tocca solo questo file, sempre in entrambe le lingue.
- `3d/game.js`: scena, luci, post-elaborazione, avatar, camera, collisioni, impatti, porte,
  stendardo, audio, giorno/notte, gatto, colombe e zucche. `3d/game.css`: HUD e stendardo.
- `3d/buildings.js`: i 7 edifici (tetti di tegole, arredi), piazza, alberi e foresta. Ogni edificio
  dichiara `solids` (ostacoli tondi), `boxes` (rettangolari, con altezza se ci si può salire), `smoke`,
  `fire` e `doorX`: se aggiungi un arredo, aggiungi il suo ostacolo.
- `3d/kit.js`: oggetti costruiti con primitive (botti, casse, insegne…), fusi in una sola mesh.
- `3d/nature.js`: prato, selciato, erba, fiori, cespugli, sassi, vento. `3d/effects.js`: particelle.
- `index.html` in radice è solo il redirect a `/3d/`.
- `public/assets/`: foto e PDF del CV serviti dal sito. In `assets/` c'è una seconda copia: quando
  cambiano, aggiornale entrambe.
- `public/models/`: modelli GLB (`town/`, `castle/`, `character/`).
- `README.md` descrive ancora il vecchio sito isometrico: non usarlo come riferimento.

Tarature in `3d/game.js`: velocità `SPEED`, zoom `VIEW_HALF` (rotella e pizzico, 10-32), angolo
`ISO_PITCH`. Con la camera ortografica `CAM_DIST` non cambia la scala: per avvicinare la vista si
agisce su `VIEW_HALF`. La posizione dei quartieri è in `DISTRICTS`.

## 4. Stato
Tutte le fasi sono completate e online: città, cavaliere animato con salto, collisioni,
giorno/notte, audio, contatore delle visite, comandi mobile, easter egg (gatto da accarezzare e
tuffo nella fontana), foresta sul confine. Restyling grafico e impatti del 2026-12-22
pubblicato. Nessun lavoro in corso.

## 5. Prossimi passi
Nessuno pianificato. Possibili ritocchi se l'utente li chiede: velocità, zoom, distanze.

## 6. Avviare e verificare
- `npm run dev`: server Vite con hot reload. Città su http://localhost:5500/3d/, CV testuale su
  http://localhost:5500/cv.html. Ascolta anche sulla rete locale, per provare dal telefono.
- `npm run build` e poi `npm run preview`: build di produzione in `dist/` e sua anteprima.
- `node scripts/shot.mjs <file.png> [evalJS] [url]`, con il server acceso: screenshot headless con
  Brave ed elenco degli errori di console. In sviluppo `window.__dbg` espone player, camera e scena
  per spostarsi e ispezionare.

Dopo una modifica: build pulita, screenshot della parte toccata, zero errori in console.

### Trappole note
- Fontana: misure in `POOL` e `WATER_Y` (`game.js`), prese dal GLB. Il bordo è solido da entrambi i
  lati e si scavalca saltando; `inWater` vale solo dentro la vasca e sotto il pelo dell'acqua.
- Qualità: su touch niente post-elaborazione e meno erba; su desktop, se gli fps scendono, si spegne
  da sola. `?q=low` la spegne subito, `?q=high` blocca il calo automatico (utile per gli screenshot).
- `GTAOPass` di three 0.160 non gestisce la camera ortografica: le due correzioni sono in `game.js`
  accanto alla sua creazione. Ricontrollale se aggiorni three.
- Righe scure su tutte le superfici = `sun.shadow.normalBias` troppo basso.
- I materiali Kenney sono condivisi per kit: per cambiarne uno, clonalo.
- Lo screenshot dal pannello di anteprima può andare in timeout, perché il canvas WebGL si ridisegna
  di continuo: usa `scripts/shot.mjs`, oppure esegui JavaScript nella pagina per leggere lo stato.
- Non scaricare file in `public/` con il dev server acceso: su Windows il watcher di Vite va in
  crash (EBUSY). Spegnilo prima.
- I percorsi generati da JavaScript non passano dal bundler: quei file devono stare in `public/`.
- Per impilare pezzi Kenney misura l'altezza con `Box3`: le altezze stimate a occhio sbagliano.
- `InstancedMesh` e mesh con scheletro hanno `frustumCulled = false` apposta, altrimenti spariscono.
- Se `npm` non è nel PATH della sessione, ricaricalo nella stessa chiamata PowerShell:
  `$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')`

## 7. L'utente
Giancarlo Crudele, programmatore e sistemista, laureando in Ingegneria Informatica (Mercatorum),
diplomato ITS Apulia Digital Maker. I dati del CV sono in `js/content.js`.

## 8. Changelog (una riga per voce, la più recente in cima; dettagli in `CHANGELOG.md`)
- 2026-12-22: collisioni di fontana, panchine e arredi rifatte sulle forme vere, pubblicato.
- 2026-12-22: restyling grafico (luci, tetti, selciato, arredi, natura) e impatti, pubblicato.
- 2026-12-22: CLAUDE.md riorganizzato per i nuovi modelli; dettagli spostati in `CHANGELOG.md`.
- 2026-11-06: CV di novembre 2026 (nuovo PDF, Euronet, Sistemi & Reti), pubblicato.
- 2026-07-07: nuovo CV e nuova foto profilo, Tecno Quality.
- 2026-07-06: foresta attorno al villaggio e confine del mondo.
- 2026-07-06: splash della fontana a tre strati.
- 2026-07-06: collisioni della fontana, gatto articolato, suoni dei passi.
- 2026-07-06: easter egg, gatto nero e tuffo in fontana.
- 2026-07-06: **deploy su Render**, sito iso archiviato.
- 2026-07-05: portale del castello, restyling del villaggio, bandiera, salto del cavaliere.
- 2026-07-05: correzioni al sito iso e revisione completa del codice (4 bug).
- 2026-07-05: strade, benvenuto, contatore visite, pinch-zoom, social/SEO.
- 2026-07-05: cavaliere KayKit, collisioni precise, audio, giorno/notte, `cv.html`.
- 2026-07-04: città Kenney, camera isometrica, migrazione a Vite.
- 2026-06-23: nasce CLAUDE.md; passaggio alla città medievale 3D.
