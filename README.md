# Registru de printuri / Print register

Versiunea în Rust: un singur fișier, fără Node.js și fără Docker. — The Rust version: a single file, no Node.js and no Docker.

## Română

**Instalare:** creați un folder (de exemplu `C:\Registru`) și puneți în el `Registru.exe`. Nu mai e nimic de instalat și nu e nevoie de internet. Programul nu este semnat digital: dacă Windows afișează „Windows protected your PC”, apăsați **More info → Run anyway**. Dacă îl blochează **Smart App Control**, nu există un astfel de buton.

**Treceți de la versiunea cu Node.js:** închideți aplicația veche cu **Închide aplicația**, copiați folderul `data` undeva de siguranță, apoi puneți `Registru.exe` în același folder ca vechea aplicație, lângă `data`. Registrul, copiile și folderele fotografiilor rămân valabile. Nu mutați `data` în alt loc: folderele fotografiilor sunt ținute cu adresa completă. Nu folosiți ambele versiuni în același timp.

**Actualizare:** în **Setări → General**, apăsați **Caută actualizări**, apoi **Actualizează**. Se face o copie de siguranță, aplicația repornește singură, iar versiunea veche rămâne ca `Registru-previous.exe`. De la versiunea 1.3.0, după prima deschidere versiunile mai vechi nu mai pot deschide registrul; o copie dinaintea schimbării rămâne în `data\backups`. Manual: apăsați **Închide aplicația**, apoi înlocuiți `Registru.exe`. Nu ștergeți și nu înlocuiți niciodată `data`.

**Text nesalvat:** ce ați scris într-un formular de fotografie se păstrează dacă pagina se închide sau se blochează; la redeschiderea formularului puteți recupera textul.

**Pornire:** dublu clic pe `Registru.exe`; registrul se deschide în browser. Când ați terminat, apăsați **Închide aplicația** (sus): cu setarea implicită se face o copie de siguranță. Închiderea filei din browser nu oprește aplicația; un nou dublu clic o redeschide.

**Atenție:** un număr de print creat nu se poate șterge. Dacă l-ați creat din greșeală, marcați-l „Creat din greșeală” și scrieți motivul; numărul rămâne folosit și contează la plafon.

**Istoric:** modificările la fotografii și la detaliile comenzilor sunt păstrate. Fiecărei fotografii îi puteți adăuga o miniatură.

**Mai multe fotografii deodată:** trageți imaginile în chenarul punctat (sau apăsați pe el și alegeți-le), completați datele și creați-le. Sunt acceptate și fișiere RAW, TIFF, PSD sau HEIC; dacă nu au o previzualizare în interior, fotografia rămâne fără imagine. Se păstrează doar miniatura, nu fișierul. Cu **Selectează mai multe** le editați sau le arhivați împreună.

**Data și folderul:** fiecărei fotografii îi puteți pune data completă a fotografierii (anul se ia din ea). La creare, fotografia primește un folder cu `RAW`, `MASTER`, `PRINT` și `WEB`, implicit în `data\photos`; alt loc se alege în **Setări → General**. Fișierele le puneți dumneavoastră (butonul **Deschide folderul**); aplicația nu le modifică și nu le șterge. Pentru fotografiile mai vechi apăsați **Creează folderul**.

**Informații din fișier:** când adăugați fotografii, data fotografierii, titlul, seria și locul se completează din ce au scris în fișier aparatul sau programul de editare. Le puteți modifica înainte de salvare. Seria se completează din cuvintele cheie doar când e clar care: `Serie|Nume`, o serie existentă sau un singur cuvânt cheie. Locul este cel scris în fișier sau, în lipsă, coordonatele GPS. La fișierele RAW, Lightroom ține de obicei titlul și cuvintele cheie într-un fișier `.xmp` separat, care nu este citit.

**Inițiale:** în **Setări → General** alegeți literele din codul tipăriturii (implicit `PA`). Codurile deja create nu se schimbă.

**Ediții:** la fiecare fotografie alegeți tipul ediției: limitată (LE), deschisă (OE) sau ambele. La ediția limitată treceți tirajul și numărul de probe de artist. Numerotarea este una singură pe fotografie, indiferent de format. Formatul, hârtia, prețul, țara și holograma țin de fiecare print. Tirajul nu se mai schimbă după primul print numerotat.

**Statistici:** fila **Statistici** arată câte printuri s-au vândut, încasările, prețul mediu și câte sunt disponibile acum, cu grafice pe ani și pe luni, fotografiile cele mai vândute și vânzările pe formate. Se numără doar printurile cu statusul „Vândut”.

**Cumpărător și loc (opțional):** în **Setări → General → Câmpuri opționale** puteți porni notarea cumpărătorului și a locului unde se află fiecare print. Sunt oprite la început, nu sunt obligatorii, iar la oprire se ascund fără să se șteargă. Când sunt pornite apar și în căutare și în CSV.

**Ajutor:** la prima pornire apare o scurtă prezentare; butonul de ajutor o reia. Butonul cu lună/soare schimbă modul de noapte.

**Datele** sunt în `data\registry.db`, lângă `Registru.exe`. În **Setări → Copii de siguranță** alegeți un stick USB sau un folder din cloud, când se face copia automată (la pornire și închidere, și din oră în oră, o dată pe zi, o dată pe săptămână sau niciodată) și câte copii se păstrează (implicit 30). O copie fără modificări o înlocuiește pe cea dinainte. Oprirea directă a laptopului nu face copie la închidere. Aplicația vă avertizează cât timp copiile sunt doar pe laptop; avertismentul poate fi amânat o zi (**Amintește mai târziu**) sau oprit (**Nu mai aminti**), iar din **Copii de siguranță** îl puteți porni din nou.

**Restaurare:** în **Setări → Restaurare din copie**, alegeți copia. Registrul actual este copiat mai întâi. Printurile create după data copiei dispar, iar numerele lor pot fi date din nou.

Dacă aplicația nu mai pornește (apare un mesaj; detaliile sunt în `data\server.log`): reporniți laptopul, redenumiți `data\registry.db` (nu îl ștergeți), copiați copia dorită în `data` și numiți-o `registry.db`.

Copiile conțin doar registrul, **nu și fotografiile sau folderele lor** (nici `data\photos`). Faceți separat copii ale fișierelor RAW și editate.

## English

**Install:** make a folder (for example `C:\Registru`) and put `Registru.exe` in it. There is nothing else to install and no internet is needed. The program is not code-signed: if Windows shows "Windows protected your PC", press **More info → Run anyway**. If **Smart App Control** blocks it, there is no such button.

**Moving from the Node.js version:** close the old app with **Close app**, copy the `data` folder somewhere safe, then put `Registru.exe` in the same folder as the old app, next to `data`. The register, the backups and the photo folders keep working. Do not move `data` elsewhere: photo folders are stored with their full address. Do not run both versions at once.

**Update:** in **Settings → General**, press **Check for updates**, then **Update now**. A backup is made, the app restarts by itself, and the old version is kept as `Registru-previous.exe`. From version 1.3.0 on, older versions can no longer open the register once it has been opened; a copy made before the change stays in `data\backups`. By hand: press **Close app**, then replace `Registru.exe`. Never delete or replace `data`.

**Unsaved text:** what you typed in a photo form is kept if the page is closed or crashes; open the form again to bring it back.

**Publishing a new version (developer):** raise `version` in `Cargo.toml`, build, then on GitHub open **Releases → Draft a new release**, create the tag `v` plus that number (for example `v1.3.0`), attach `target/release/Registru.exe` and publish. The button only works while the repository is public.

**Start:** double-click `Registru.exe`; the register opens in the browser. When you are done, press **Close app** (top): with the default setting a backup is made. Closing the browser tab does not stop the app; double-clicking again reopens it.

**Note:** a print number, once created, cannot be deleted. If you created it by mistake, mark it "Created by mistake" and write why; the number stays used and counts towards the cap.

**History:** edits to photos and order details are kept. Each photo can have a thumbnail.

**Several photos at once:** drop pictures on the dashed box (or click it and choose them), fill in the details and create them. RAW, TIFF, PSD and HEIC files are accepted too; if one holds no preview, the photo gets no picture. Only the thumbnail is kept, not the file. **Select several** edits or archives them together.

**Date and folder:** each photo can have its full date of capture (the year comes from it). A new photo gets a folder with `RAW`, `MASTER`, `PRINT` and `WEB`, by default in `data\photos`; choose another place in **Settings → General**. You put the files there (**Open folder** button); the app never changes or deletes them. For older photos press **Create folder**.

**Information from the file:** when you add photos, the date of capture, title, series and location are filled from what the camera or editing program wrote in the file. You can change them before saving. The series comes from the keywords only when it is clear which: `Series|Name`, a series you already have, or a single keyword. The location is the place written in the file, otherwise the GPS coordinates. For RAW files, Lightroom usually keeps the title and keywords in a separate `.xmp` file, which is not read.

**Initials:** in **Settings → General** choose the letters in the print code (`PA` by default). Codes already made do not change.

**Editions:** for each photo choose the edition type: limited (LE), open (OE) or both. For a limited edition enter its size and the number of artist's proofs. There is one numbering per photo, whatever the size. Size, paper, price, country and hologram belong to each print. The edition size is fixed after the first numbered print.

**Statistics:** the **Statistics** tab shows prints sold, money earned, average price and how many are available now, with charts per year and per month, the best selling photos and sales by size. Only prints marked "Sold" are counted.

**Buyer and place (optional):** in **Settings → General → Optional fields** you can switch on recording who bought a print and where each print is. Both are off at first and never required; switching one off hides it without erasing. When on, they are also searched and exported to CSV.

**Help:** a short tour appears on first use; the help button replays it. The moon/sun button switches night mode.

**Data** is in `data\registry.db`, next to `Registru.exe`. In **Settings → Backups**, choose a USB stick or cloud folder, when the automatic backup is made (on opening and closing, also every hour, once a day, once a week, or never) and how many copies are kept (30 unless changed). A copy with no changes replaces the one before it. Simply shutting down the laptop makes no closing copy. The app warns you while the copies exist only on the laptop; the warning can be put off for a day (**Show again later**) or turned off (**Don't remind**), and turned on again under **Backups**.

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

`node tools/compare.mjs <folder of the Node app>` runs both programs side by side, sends them the same requests (fixed cases and random ones, including bad input) and compares the replies, the database tables, the CSV files, restores, and each program opening the other's data. It applies to version 1.2.0; later versions add features the Node.js version does not have.

Measured on one Windows 11 computer with 300 photos and 900 prints:

| | Node.js | Rust |
|---|---|---|
| What the laptop needs | Node.js (86 MB) plus about 4 MB of app and libraries | 6 MB, one file |
| Start until it answers | 0.21 s | 0.04 s |
| Private memory, idle / in use | 37 / 76 MB | 5 / 9 MB |
| Loading the register | 8 ms | 8 ms |
| CSV export | 6 ms | 8 ms |

The Rust version starts faster and takes much less memory and space. Once running, the two feel the same.
