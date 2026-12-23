# Registru de printuri / Print register

Versiunea în Rust: un singur fișier, fără Node.js și fără Docker. — The Rust version: a single file, no Node.js and no Docker.

## Română

**Instalare:** creați un folder (de exemplu `C:\Registru`) și puneți în el `Registru.exe`. Nu mai e nimic de instalat și nu e nevoie de internet. Programul nu este semnat digital: dacă Windows afișează „Windows protected your PC”, apăsați **More info → Run anyway**. Dacă îl blochează **Smart App Control**, nu există un astfel de buton.

**Treceți de la versiunea cu Node.js:** închideți aplicația veche cu **Închide aplicația**, copiați folderul `data` undeva de siguranță, apoi puneți `Registru.exe` în același folder ca vechea aplicație, lângă `data`. Registrul, copiile și folderele fotografiilor rămân valabile. Nu mutați `data` în alt loc: folderele fotografiilor sunt ținute cu adresa completă. Nu folosiți ambele versiuni în același timp.

**Actualizare:** apăsați **Închide aplicația**, apoi înlocuiți `Registru.exe`. Nu ștergeți și nu înlocuiți niciodată `data`.

**Pornire:** dublu clic pe `Registru.exe`; registrul se deschide în browser. Când ați terminat, apăsați **Închide aplicația** (sus): se face o copie de siguranță. Închiderea filei din browser nu oprește aplicația; un nou dublu clic o redeschide.

**Atenție:** un număr de print creat nu se poate șterge. Dacă l-ați creat din greșeală, marcați-l „Creat din greșeală” și scrieți motivul; numărul rămâne folosit și contează la plafon.

**Istoric:** modificările la fotografii și la detaliile comenzilor sunt păstrate. Fiecărei fotografii îi puteți adăuga o miniatură.

**Mai multe fotografii deodată:** trageți imaginile în chenarul punctat (sau apăsați pe el și alegeți-le), completați datele și creați-le. Sunt acceptate și fișiere RAW, TIFF, PSD sau HEIC; dacă nu au o previzualizare în interior, fotografia rămâne fără imagine. Se păstrează doar miniatura, nu fișierul. Cu **Selectează mai multe** le editați sau le arhivați împreună.

**Data și folderul:** fiecărei fotografii îi puteți pune data completă a fotografierii (anul se ia din ea). La creare, fotografia primește un folder cu `RAW`, `MASTER`, `PRINT` și `WEB`, implicit în `data\photos`; alt loc se alege în **Setări → General**. Fișierele le puneți dumneavoastră (butonul **Deschide folderul**); aplicația nu le modifică și nu le șterge. Pentru fotografiile mai vechi apăsați **Creează folderul**.

**Informații din fișier:** când adăugați fotografii, data fotografierii, titlul, seria și locul se completează din ce au scris în fișier aparatul sau programul de editare. Le puteți modifica înainte de salvare. Seria se completează din cuvintele cheie doar când e clar care: `Serie|Nume`, o serie existentă sau un singur cuvânt cheie. Locul este cel scris în fișier sau, în lipsă, coordonatele GPS. La fișierele RAW, Lightroom ține de obicei titlul și cuvintele cheie într-un fișier `.xmp` separat, care nu este citit.

**Inițiale:** în **Setări → General** alegeți literele din codul tipăriturii (implicit `PA`). Codurile deja create nu se schimbă.

**Ediții:** la fiecare fotografie treceți tirajul ediției limitate, numărul de probe de artist și bifați dacă are și ediție deschisă. Numerotarea este una singură pe fotografie, indiferent de format. Formatul, hârtia, prețul, țara și holograma țin de fiecare print. Tirajul nu se mai schimbă după primul print numerotat.

**Google Sheet (opțional):** registrul din aplicație este cel principal; foaia de calcul este o copie pe care aplicația o completează.

1. În foaie: **Extensii > Apps Script**. Adăugați un fișier nou (**Files → + → Script**), lipiți scriptul din **Setări → Google Sheet** (butonul **Copiază scriptul**) și salvați. Nu ștergeți ce e deja acolo; dacă există deja o funcție `doPost`, opriți-vă.
2. **Deploy > New deployment**, tip **Web app**, *Execute as: Me*, *Who has access: Anyone*. Aprobați accesul.
3. Copiați adresa aplicației web în **Setări → Google Sheet** și salvați.
4. Ștergeți din foaie rândurile `[Exemplu]`, apoi **Trimite acum**. Dacă totul arată bine, bifați trimiterea automată.

Se scriu doar taburile **Registru Ediții** și **Catalog Fotografii**; rândurile adăugate de mână (cu alt cod) rămân. Ce modificați de mână într-un rând al aplicației se pierde la următoarea trimitere. Scriptul conține o cheie secretă: nu îl dați mai departe. După o restaurare, trimiterea automată se oprește, iar în foaie pot rămâne rânduri mai noi decât copia: verificați-le.

**Ajutor:** la prima pornire apare o scurtă prezentare; butonul de ajutor o reia. Butonul cu lună/soare schimbă modul de noapte.

**Datele** sunt în `data\registry.db`, lângă `Registru.exe`. Se face o copie la fiecare pornire și la **Închide aplicația** (nu și dacă opriți direct laptopul). În **Setări → Copii de siguranță** alegeți un stick USB sau un folder din cloud pentru copii. Se păstrează ultimele 30. Aplicația vă avertizează cât timp copiile sunt doar pe laptop; avertismentul poate fi amânat o zi (**Amintește mai târziu**) sau oprit (**Nu mai aminti**), iar din **Copii de siguranță** îl puteți porni din nou.

**Restaurare:** în **Setări → Restaurare din copie**, alegeți copia. Registrul actual este copiat mai întâi. Printurile create după data copiei dispar, iar numerele lor pot fi date din nou.

Dacă aplicația nu mai pornește (apare un mesaj; detaliile sunt în `data\server.log`): reporniți laptopul, redenumiți `data\registry.db` (nu îl ștergeți), copiați copia dorită în `data` și numiți-o `registry.db`.

Copiile conțin doar registrul, **nu și fotografiile sau folderele lor** (nici `data\photos`). Faceți separat copii ale fișierelor RAW și editate.

## English

**Install:** make a folder (for example `C:\Registru`) and put `Registru.exe` in it. There is nothing else to install and no internet is needed. The program is not code-signed: if Windows shows "Windows protected your PC", press **More info → Run anyway**. If **Smart App Control** blocks it, there is no such button.

**Moving from the Node.js version:** close the old app with **Close app**, copy the `data` folder somewhere safe, then put `Registru.exe` in the same folder as the old app, next to `data`. The register, the backups and the photo folders keep working. Do not move `data` elsewhere: photo folders are stored with their full address. Do not run both versions at once.

**Update:** press **Close app**, then replace `Registru.exe`. Never delete or replace `data`.

**Start:** double-click `Registru.exe`; the register opens in the browser. When you are done, press **Close app** (top): a backup is made. Closing the browser tab does not stop the app; double-clicking again reopens it.

**Note:** a print number, once created, cannot be deleted. If you created it by mistake, mark it "Created by mistake" and write why; the number stays used and counts towards the cap.

**History:** edits to photos and order details are kept. Each photo can have a thumbnail.

**Several photos at once:** drop pictures on the dashed box (or click it and choose them), fill in the details and create them. RAW, TIFF, PSD and HEIC files are accepted too; if one holds no preview, the photo gets no picture. Only the thumbnail is kept, not the file. **Select several** edits or archives them together.

**Date and folder:** each photo can have its full date of capture (the year comes from it). A new photo gets a folder with `RAW`, `MASTER`, `PRINT` and `WEB`, by default in `data\photos`; choose another place in **Settings → General**. You put the files there (**Open folder** button); the app never changes or deletes them. For older photos press **Create folder**.

**Information from the file:** when you add photos, the date of capture, title, series and location are filled from what the camera or editing program wrote in the file. You can change them before saving. The series comes from the keywords only when it is clear which: `Series|Name`, a series you already have, or a single keyword. The location is the place written in the file, otherwise the GPS coordinates. For RAW files, Lightroom usually keeps the title and keywords in a separate `.xmp` file, which is not read.

**Initials:** in **Settings → General** choose the letters in the print code (`PA` by default). Codes already made do not change.

**Editions:** for each photo enter the limited edition size, the number of artist's proofs, and tick whether it also has an open edition. There is one numbering per photo, whatever the size. Size, paper, price, country and hologram belong to each print. The edition size is fixed after the first numbered print.

**Google Sheet (optional):** the register in the app is the master; the spreadsheet is a copy the app fills in.

1. In the sheet: **Extensions > Apps Script**. Add a new file (**Files → + → Script**), paste the script from **Settings → Google Sheet** (**Copy script** button) and save. Do not delete what is already there; if there is already a `doPost` function, stop.
2. **Deploy > New deployment**, type **Web app**, *Execute as: Me*, *Who has access: Anyone*. Approve the access.
3. Paste the web app address into **Settings → Google Sheet** and save.
4. Delete the `[Exemplu]` rows from the sheet, then **Send now**. If it looks right, tick automatic sending.

Only the **Registru Ediții** and **Catalog Fotografii** tabs are written; rows you add by hand (with another code) stay. Hand edits to a row the app owns are lost at the next send. The script holds a secret key: do not pass it on. After a restore, automatic sending is turned off, and the sheet may still hold rows newer than the copy: check them.

**Help:** a short tour appears on first use; the help button replays it. The moon/sun button switches night mode.

**Data** is in `data\registry.db`, next to `Registru.exe`. A backup is made at every start and on **Close app** (not if the laptop is simply shut down). In **Settings → Backups**, choose a USB stick or cloud folder for backups. The latest 30 are kept. The app warns you while the copies exist only on the laptop; the warning can be put off for a day (**Show again later**) or turned off (**Don't remind**), and turned on again under **Backups**.

**Restore:** in **Settings → Restore a backup**, choose the copy. The current registry is copied first. Prints created after that copy disappear, and their numbers can be issued again.

If the app no longer starts (a message appears; details are in `data\server.log`): restart the laptop, rename `data\registry.db` (do not delete it), copy the backup you want into `data` and name it `registry.db`.

Backups hold only the register, **not the photos or their folders** (not even `data\photos`). Back up the RAW and edited files separately.

## Serial numbers

| Type | Example | Numbering |
|---|---|---|
| Limited Edition | `PA-26-014-LE-03/25` | one run per photo across all sizes, up to the edition size |
| Artist's proof | `PA-26-014-AP-01/03` | outside the edition, count set per photo |
| Open Edition | `PA-26-014-OE-0082` | per photo, no limit |

`26` is the year of capture and `014` the photo's permanent code. Serials issued by earlier versions (with the size in them) are kept as they are.

## Development

The server is Rust (`src/`); the screens are the same React screens as the Node.js version (`client/`), built by Vite and embedded in the program. Building needs Rust, Node.js 24 and the Visual Studio C++ build tools; running needs none of them.

```powershell
npm ci
```

```powershell
npm run build
```

```powershell
cargo build --release
```

The program is `target\release\Registru.exe`. `cargo test` runs the rule tests and `npm test` the screen tests.

The server listens only on this computer (port 4321) and has no login. `DATA_DIR`, `PORT`, `HOST` and `NO_OPEN` override the defaults.

There is no Docker image for this version.

## Compared with the Node.js version

`node tools/compare.mjs <folder of the Node app>` runs both programs side by side, sends them the same requests (fixed cases and random ones, including bad input) and compares the replies, the database tables, the CSV files, the rows sent to a stand-in Google Sheet, restores, and each program opening the other's data.

Measured on one Windows 11 computer with 300 photos and 900 prints:

| | Node.js | Rust |
|---|---|---|
| What the laptop needs | Node.js (86 MB) plus about 4 MB of app and libraries | 6 MB, one file |
| Start until it answers | 0.21 s | 0.04 s |
| Private memory, idle / in use | 37 / 76 MB | 5 / 9 MB |
| Loading the register | 8 ms | 8 ms |
| CSV export | 6 ms | 8 ms |

The Rust version starts faster and takes much less memory and space. Once running, the two feel the same.
