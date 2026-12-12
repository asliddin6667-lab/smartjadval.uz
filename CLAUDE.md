# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Loyiha haqida

Smartjadval.uz — O'zbekiston maktablari uchun avtomatik dars jadvali platformasi.
React 19 + Vite 8 SPA, backend sifatida Supabase (Auth + Postgres + Edge Function),
GitHub Pages'ga `smartjadval.uz` domeni bilan deploy qilinadi.

**UI matnlari va kod izohlari — o'zbek tilida.** Yangi kod ham shu tilda yozilsin.

## Buyruqlar

```bash
npm run dev       # Vite dev server — port 5175, strictPort, brauzer avtomatik ochiladi
npm run build     # dist/ ga production build
npm run lint      # eslint . (flat config, dist/ e'tiborsiz)
npm run preview   # build natijasini ko'rish

npm run build:engine   # jadval dvigatelini qurib Edge Function ichiga joylash
npm run check:bundle   # dvigatel dist/ ga sizib chiqmadimi? (build'dan keyin)
npm run check:hooks    # hook tartibi (rules-of-hooks) — CI da build'dan OLDIN majburiy

node scripts/blobRoundtrip.mjs      # bulut formati yo'qotishsizmi? (pastga qarang)
node scripts/buildDemoSchedule.mjs  # demo jadvalni qayta yaratish
```

Windows PowerShell'da `npm.ps1` execution-policy xatosi chiqsa — `npm.cmd run dev`.

Test to'plami yo'q (test runner ham o'rnatilmagan). Tekshirish = `npm run lint` +
`npm run build` + brauzerda qo'lda sinash.

**Bitta istisno bor:** [scripts/blobRoundtrip.mjs](scripts/blobRoundtrip.mjs) —
bulutga yoziladigan blob formatining YO'QOTISHSIZLIGINI tekshiradi
(siqilgan/siqilmagan, idempotentlik, buzilgan yozuv, CAS maydonlari).
Format xatosi ekranda ko'rinmaydi — ma'lumot jimgina buziladi, shuning
uchun [schoolBlob.js](src/services/schoolBlob.js) ga tegilsa shu skript
MAJBURIY qayta ishga tushiriladi.

## Arxitektura

### Navigatsiya — router kutubxonasi ISHLATILMAYDI

`react-router-dom` package.json'da bor, lekin hech qayerda import qilinmagan
(`framer-motion` va `react-icons` ham shunday — ishlatilmaydigan bog'liqliklar).

Navigatsiya [App.jsx](src/App.jsx) ichida: `activePage` state + `PAGE_IDS` ro'yxati +
`renderPage()` switch. Faol bo'lim URL hash'ida (`#/schedule`) saqlanadi — GitHub
Pages'da server tomonda rewrite yo'q, shuning uchun path emas, hash ishlatiladi.
`popstate` orqali brauzerning "Orqaga" tugmasi bo'limlar bo'ylab yuradi.

**Yangi sahifa qo'shish = 4 joyga tegish:** import, `PAGE_IDS`, `renderPage()` switch,
[Sidebar.jsx](src/components/Sidebar.jsx) menyusi.

### Rollar — uchta alohida ilova daraxti

`App.jsx` foydalanuvchi roliga qarab butunlay boshqa daraxt render qiladi:

| Rol | Nima ko'radi |
|---|---|
| `district_admin` | [DistrictApp.jsx](src/pages/DistrictApp.jsx) — maktab ma'lumotlari yuklanmaydi, cloudSync ishlamaydi |
| `superadmin` | oddiy ilova + [Users.jsx](src/pages/Users.jsx) sahifasi |
| `user` | oddiy ilova |

`mustChangePassword` bayrog'i hamma narsadan ustun — `ForcePasswordChange` ekrani
(App.jsx oxirida) ochiladi. Parol tiklash havolasi (`isPasswordRecoveryUrl()`) undan
ham ustun.

### Ma'lumot holati — props drilling, store yo'q

Maktab ma'lumotlari 12 ta state slice sifatida `App.jsx` da yashaydi:
`settings, classes, subjects, teachers, classSubjects, rooms, timeslots, lunchGroups,
shifts, schedule, savedSchedules, substitutions`. Context/Redux/Zustand yo'q — hammasi `pageProps` orqali pastga
uzatiladi, sahifalar `setXxx` setterlarini oladi.

Bu ro'yxat **uch joyda sinxron turishi shart**: `App.jsx` state'lari va `saveUserData`
effektlari, `readLocalData()`, hamda [cloudSync.js](src/services/cloudSync.js) dagi
`SYNC_KEYS` + `EMPTY`. Bittasi unutilsa — ma'lumot bulutga bormaydi yoki qaytishda
yo'qoladi.

### Saqlash: bulut yagona haqiqat manbai (cloudSync v5)

**BULUT — YAGONA HAQIQAT MANBAI.** localStorage endi "asosiy nusxa" emas: u tezkor
kesh va internet uzilganda ko'rsatiladigan nusxa. Qaysi qurilmadan kirilmasin,
ekranda bulutdagi oxirgi holat turadi.

Fayllar:
[schoolBlob.js](src/services/schoolBlob.js) — ma'lumot shakli (SYNC_KEYS, EMPTY,
encode/decode, hash), [cloudSync.js](src/services/cloudSync.js) — sinxronizatsiya
dvigateli, [versionService.js](src/services/versionService.js) — bulutdagi versiya
tarixi, [Backups.jsx](src/pages/Backups.jsx) — "Zaxira nusxalar" sahifasi,
[SyncBadge.jsx](src/components/SyncBadge.jsx) — o'ng pastdagi holat nishoni.

- Kalit formati: `smartjadval_user_<userId>_<key>` ([storageService.js](src/services/storageService.js)).
  Prefiks rejimga bog'liq — lokal rejimda `smartjadval_dev_` (pastga qarang).
- Bulutda hammasi **bitta JSONB blob**: `schools` jadvalida `owner_id` bo'yicha bitta
  qator, ichida barcha SYNC_KEYS + `_rev`/`_ts`/`_dev`.
- **Yozish — CAS (compare-and-swap).** `pushToCloud()`
  `UPDATE ... WHERE owner_id = ? AND data->>'_rev' = <baseRev>` yuboradi. Bulut
  oldinga ketgan bo'lsa 0 qator o'zgaradi va push `stale` qaytaradi — ya'ni eski
  qurilma yangi ma'lumot ustidan **yoza olmaydi**. CAS so'rovining o'zi rad etilsa
  (PostgREST JSON filtrni qo'llamasa) `guardedUpsert()` ga o'tiladi — u ham avval
  `readCloudHead()` bilan bulut holatini tekshiradi.
- **Konflikt — kalitma-kalit uchtomonlama birlashtirish** (`threeWayMerge`,
  `reconcile`). `sync_meta_<userId>.keyHashes` — biz oxirgi ko'rgan bulut holatining
  HAR BIR kaliti hash'i. Har kalit uchun: faqat mahalliy o'zgargan → mahalliy qoladi;
  faqat bulut o'zgargan → bulutniki; ikkalasi ham → **bulut ustun**, mahalliy nusxa
  esa versiya tarixiga va `conflict_<userId>` ga zaxiraga tushadi.
  **Qurilma soati ishlatilmaydi** — noto'g'ri sana ma'lumotni yo'qota olmaydi
  (v4 da aynan shu ma'lumot yo'qolishiga sabab bo'lgan).
- Avtosaqlash: `schedulePush()` debounce (0.7s kutish, 2.5s maksimal) →
  `pushWithRetry()` (4 urinish) → `startAutoSync()` "qorovul"i har 10 soniyada
  yuborilmagan o'zgarishni jo'natadi yoki bulutni tekshiradi (oyna faol bo'lganda).
  **Tekshirish oralig'i moslashuvchan** (`remoteCheckGap()`): oxirgi tahrirdan
  2 daqiqa ichida 8 s, jimjitlikda esa har "o'zgarish yo'q" javobidan keyin
  bir pog'ona kengayib 60 s gacha boradi. Oynaga qaytilganda (`onWake`)
  hisoblagich nolga tushadi va tekshiruv DARHOL bajariladi, shuning uchun
  kechikish foydalanuvchiga sezilmaydi. Ilgari qat'iy 8 s edi va egress
  kvotasining katta qismi bekorga ketardi
  → `flushPush()` sahifa yopilishida/chiqishda → `beforeunload` ogohlantirishi.
- `pushToCloud()` `updated_at` ni **qo'lda yozadi**. `schools` jadvalida UPDATE uchun
  trigger yo'q — busiz u INSERT vaqtida qotib qolardi va boshqa qurilma "bulut
  o'zgarmagan" deb ma'lumotni umuman tortmasdi.
- `checkRemote()` boshqa qurilmadagi o'zgarishni ekranga tushiradi
  (`onRemoteUpdate` → App.jsx). Mahalliyda yuborilmagan o'zgarish bo'lsa — tegmaydi
  (avval o'sha ketadi).
- **Internet yo'q → FAQAT O'QISH.** Sinxronizatsiya holati `offline`/`error` bo'lsa
  App.jsx `<main>` ustidagi `guardClick`/`guardFocus` barcha tahrirlashni bloklaydi
  va qizil banner chiqaradi (mehmon rejimi bilan bir xil naqsh; qulfdan chiqarish —
  `ref={allowRef}`, pastga qarang). Bir martalik uzilishda qulflanmaydi — ketma-ket
  ikki muvaffaqiyatsiz tekshiruv kerak (`headFailures`).
- App.jsx `syncDone` bayrog'i: kirishdagi sinxronizatsiya tugamaguncha `schedulePush`
  chaqirilmaydi va tahrirlash ham kutdiriladi (`syncPending`).
- `SYNC_KEYS` ga yangi kalit qo'shsangiz — hozirgi ro'yxatni `LEGACY_KEY_SETS` ga
  ko'chiring (ikkalasi ham schoolBlob.js da). Aks holda `lastHash` barcha
  qurilmalarda mos kelmay qoladi.
- **GZIP KONTEYNER (`_v = 4`)** — `packBlob()`/`unpackBlob()`
  ([schoolBlob.js](src/services/schoolBlob.js)). Blobning og'ir qismi
  `base64(gzip(JSON))` bo'lib `_z` ga tushadi, `_rev`/`_ts`/`_dev` esa
  **tashqarida** qoladi — CAS so'rovi (`data->>'_rev'`) va `readCloudHead()`
  shularni o'qiydi, ularni ichkariga yashirsangiz sinxronizatsiya buziladi.
  **Yozish `WRITE_COMPRESSED` bayrog'i bilan boshqariladi va ATAYLAB
  `false` — yoqmang.** Ishlab turgan bazada o'lchandi (30.08.2026):
  Postgres `jsonb` ni pglz bilan allaqachon **7.1×** siqadi (xom 294 KB
  → diskda 41 KB), gzip esa xom JSON ga nisbatan 12.5×. Ya'ni diskdagi
  qo'shimcha yutuq atigi **~1.7×**. Buning evaziga eski ilova siqilganni
  o'qiy olmay qoladi (ikki bosqichli deploy, ochiq tab xavfi) — arzimaydi.
  Joy muammosi zaxiralarning pog'onali tozalanishi bilan hal qilindi
  (137 MB → ~50 MB). O'qish tomoni yoqilgan holda qoladi: kelajakda
  `school_backups` 250 MB dan oshsa, avval o'lchovni takrorlab, keyin
  bayroqni yoqish mumkin.
- `unpackBlob()` xatoda **`null` qaytaradi, bo'sh obyekt emas**. Bu ataylab:
  ilgari tanilmagan format "bo'sh maktab" deb qabul qilinar va mahalliy
  nusxani bosib yuborardi. Endi `fetchCloudBlob` `unreadable` qaytaradi,
  ilova esa **faqat o'qish** rejimiga o'tadi — hech narsa ustidan yozilmaydi.
  **Yangi o'qish yo'li qo'shsangiz shu qoidani takrorlang.**
- `restoreBlob()` **bo'sh blobni tiklashni RAD ETADI** (`empty-blob`).
  Tiklash `overwrite: true` bilan ketadi, ya'ni CAS himoyasi ishlamaydi —
  bo'sh nusxa butun maktabni o'chirib yuborardi.
- `classSubjects` "sim uchun" siqiladi (`encodeBlob`/`decodeBlob`, `WIRE_VERSION = 3`):
  `CS_DEFAULTS` dagi default qiymatlar tashlanadi, qaytarishda tiklanadi.
  **`classSubjects` yozuviga yangi maydon qo'shsangiz — `CS_DEFAULTS` ni ham yangilang**,
  aks holda qiymat bulutdan noto'g'ri tiklanadi. Bo'sh massivlar —
  `CS_EMPTY_ARRAYS` (`levelGroups`, `pairExtra`).
- `demo@smartjadval.uz` hisobi hech qachon bulutga yozilmaydi; ma'lumoti bo'sh bo'lsa
  [demoData.js](src/utils/demoData.js) dan avtomatik to'ldiriladi.

### Zaxira nusxalar (versiya tarixi)

`schools` da faqat OXIRGI holat turadi. Har bir muvaffaqiyatli yuborishdan keyin
holatning to'liq nusxasi `school_backups` jadvaliga tushadi
([versionService.js](src/services/versionService.js)):

- avtomatik zaxira — har **10 daqiqada** bir martadan ko'p emas (`AUTO_GAP`)
  va faqat ma'lumot **haqiqatan o'zgargan** bo'lsa (`version_sig_<userId>`
  kontent imzosi); bo'sh blob umuman arxivlanmaydi;
- **majburiy** zaxira — konfliktda yutqazgan nusxa, tiklashdan oldingi holat,
  "💾 Hozirgi holatni zaxiraga olish" tugmasi (bularga imzo tekshiruvi
  qo'llanmaydi — doim yoziladi);
- server trigger **POG'ONALI** tozalaydi (`prune_school_backups_for`):
  so'nggi 5 ta + oxirgi 12 soatda har soatdan 1 ta + oxirgi 14 kunda har
  kundan 1 ta + majburiy nusxalar (60 kun, 15 ta). Ilgari oddiy "oxirgi 40
  ta" edi — u tarixni atigi ~7 soatga yetkazar, joyning esa 97% ini yeb
  qo'yardi. Endi ~23 yozuv **~29 kunni** qamraydi;
- "Zaxira nusxalar" sahifasi ro'yxatni ko'rsatadi va `restoreBlob()` orqali
  tiklaydi (tiklashdan oldingi holat ham avtomatik arxivlanadi — orqaga qaytish
  mumkin). Shu qurilmada qolgan `conflict_<userId>` zaxirasi ham shu sahifada
  ko'rinadi.

⚠️ `prune_school_backups_for(uuid)` — `security definer`, ya'ni RLS ni chetlab
o'tadi. SQL faylda undan `execute` huquqi `public`/`anon`/`authenticated` dan
**olib tashlangan**. Funksiyani qayta yaratsangiz `revoke` qatorlarini ham
takrorlang, aks holda har kim boshqa maktabning zaxirasini o'chira oladi.

SQL: [school_backups_setup.sql](school_backups_setup.sql) — Supabase SQL Editor'da
ishga tushiriladi (idempotent, qayta ishga tushirsa bo'ladi; ichida mavjud
ma'lumotni tozalaydigan bir martalik `prune` + `vacuum full` ham bor). Jadval bo'lmasa versiya tarixi jimgina o'chadi
(sinxronizatsiya baribir ishlayveradi), sahifada esa ogohlantirish chiqadi.

**LOKAL REJIM** ([devMode.js](src/services/devMode.js)): `npm run dev` da
(`import.meta.env.DEV`) cloudSync butunlay o'chadi — na push, na pull. Bundan tashqari
localStorage kalitlari `smartjadval_dev_` prefiksiga o'tadi, ya'ni sinov ma'lumoti
alohida "quti"da yotadi va bulutga yuboradigan kod uni umuman ko'rmaydi.
Production build'da `isLocalOnly()` doim `false` — Vite uni compile paytida yo'q qiladi
(`function k(){return!1}`), shuning uchun saytda bu mexanizmning izi ham qolmaydi.
Lokal ma'lumotni tozalash: dev konsolida `smartjadvalWipeLocal()`. Bulutni ataylab yoqish:
`localStorage.setItem("smartjadval_cloud_sync","on")` yoki `.env.local` da
`VITE_CLOUD_SYNC=on`. Rejim ekranning chap pastida "🔌 Lokal rejim" nishoni bilan
ko'rinadi. **Diqqat:** bu qulf faqat maktab ma'lumoti sinxronizatsiyasiga tegishli —
auth (login), superadmin RPC lari va tuman moduli yozuvlari lokalda ham haqiqiy
Supabase bilan ishlaydi.

### Jadval ma'lumot tuzilmasi

```js
schedule[day][timeslotId] = [ lesson, ... ]   // day — DAYS dagi o'zbekcha nom
lesson = { subjectId, classId, classIds[], teacherId, roomId, groupPart?,
           blockSize?, blockIndex?, groupKey?, alternating?, altTeacherId?,
           locked?, manual? }
```

`DAYS` ("Dushanba"…"Shanba", [constants.js](src/utils/constants.js)) obyekt KALITI
sifatida ishlatiladi — nomini o'zgartirish saqlangan barcha jadvallarni buzadi.

Bir katakda bir nechta dars bo'lishi normal: guruhli fanlar (`splitEnabled`), daraja
guruhlari (`levelGroupEnabled`), parallel sinflar (`classIds` bir nechta), juft/toq
hafta almashinuvi (`weekAltEnabled`), fan almashinuvi (`swapEnabled`),
**bir vaqtda bir nechta fan** (`pairEnabled`).

**FAN ALMASHINUVI (`splitEnabled` + `swapEnabled`)** — sinf 2 guruhga bo'linadi,
guruhlar har xil fan o'qiydi va KEYINGI SOATDA o'rin almashadi. Dars har doim
2 soatlik blok (`type: "swap"`, `blockSize: 2`):

| Soat | 1-guruh | 2-guruh |
|---|---|---|
| 1-soat | asosiy fan — `teacherId`/`roomId` | 2-fan — `swapTeacherId`/`swapRoomId` |
| 2-soat | 2-fan | asosiy fan |

**2-soatda USTOZ (va xona) BOSHQA bo'lishi mumkin** — `swapAltTeachers`
yoqilganda: asosiy fanni 2-soatda `swapNextTeacherId`/`swapNextRoomId`,
2-fanni `swapNextTeacher2Id`/`swapNextRoom2Id` beradi. Bayroq o'chiq (yoki
maydon bo'sh) bo'lsa — 1-soatdagi ustoz davom etadi, ya'ni eski xatti-harakat
saqlanadi. Model butunlay [swapGroups.js](src/utils/swapGroups.js) da
(`swapSides()`, `swapSlotGroups()`, `swapTeacherIds()`, `swapTeachersOfSubject()`) —
**yangi kod `swapTeacherId` ni qo'lda o'qimasin, shu yordamchilardan foydalansin**,
aks holda 2-soat ustozi bir joyda hisobga olinib, boshqasida unutiladi.

⚠️ Bandlik shu sababli SOATMA-SOAT hisoblanadi: so'rovda `swapSlots[soat]`
turadi, undan `tIdxsAt`/`roomArrsAt`/`ridsAt` yasaladi va `fitsAt`, `rawFree`,
`place`, `unplace`, `markBits`, `buildDomain`, `applyCounters`, `loadAllows`,
`auditRepair` shularni `tIdxsAtOff()`/`roomArrsAtOff()`/`ridsAtOff()` orqali
o'qiydi (boshqa so'rovlarda ular `null` — avvalgidek butun blok bo'ylab bir xil
ro'yxat ishlaydi). Busiz 1-soat ustozi 2-soatda ham bekorga band bo'lib qolardi.
Xona takrorlanishi BIR SOAT ichida tekshiriladi (`dedupeRooms` ning `swap`
shoxi) — fan o'z xonasida qolib, faqat guruhlar almashishi odatiy hol.

**USTOZ SOATI — BLOKDAGI SOATLARI BO'YICHA.** Qator `weeklyHours` ta 2 soatlik
blokdan iborat (sinf setkasida `weeklyHours × 2` katak), ustoz esa blokning
NECHTA soatida tursa — shuncha soat oladi:

| Holat | Ustoz soati |
|---|---|
| 2-soatga alohida ustoz tanlanmagan — o'zi 1-soatda bir guruhga, 2-soatda ikkinchisiga kiradi | `weeklyHours × 2` |
| 2-soatga boshqa ustoz tanlangan (`swapAltTeachers`) — har biri blokda 1 soat | `weeklyHours` |

Ekrandagi odatiy holat aralash bo'ladi: masalan Informatika ustozi ikkala soatda
ham o'zi qoladi (`× 2`), Rus tiliga esa 2-soatda boshqa ustoz kiradi (har biriga
`weeklyHours`). ⚠️ Ilgari hamma joyda `weeklyHours` yozilardi — ikkala soatda ham
turgan ustozning yarim yuklamasi ko'rinmasdi (setkada 2 soat band, rejada 1 soat).

Hisob [swapGroups.js](src/utils/swapGroups.js) dagi `swapTeacherParts()` /
`swapTeacherHours()` da — **soat sanaydigan yangi kod `swapTeacherIds()` ni
ishlatmasin** (u faqat «kim qatnashadi» ro'yxati). Chaqiruvchilar: ClassSubjects
`computeTeacherHours`, homeroom `rowTeacherParts` / `buildTeacherStreams`,
TeacherAvailability. Xona ham shu qoidada — Schedule `computeRoomLoadRows`
`swapRoomHours()` ni o'qiydi. analysisExport soatni tayyor setkadan sanaydi,
shuning uchun unga tegilmaydi. Reja ↔ setka tekshiruvi (Schedule
`teacherHourRows`) endi almashinuv ustozlarini ham qamraydi — soat mos tushadi.
UI — [ClassSubjects.jsx](src/pages/ClassSubjects.jsx) dagi «🔄 almashinuv
jadvali»: ikki fan, «🔀 Almashgandan keyin ustoz boshqa bo'lsin» belgisi va
1-soat / 2-soat kartalari (uslublar — `global.css` dagi `.cs-swap*`).

**Bir vaqtda bir nechta fan (`pairEnabled`)** — sinf 2, 3, 4… guruhga bo'linadi va
guruhlar AYNI BIR SOATDA turli fan o'qiydi (masalan 1-guruh Ona tili, 2-guruh Rus
tili, 3-guruh SAT). `swapEnabled` dan farqi: guruhlar almashmaydi va 2 soatlik blok
talab qilinmaydi.

Guruhlar modeli — [pairGroups.js](src/utils/pairGroups.js) (`pairSideGroups()`,
`pairSideSlots()`, `normalizePairExtra()`). **Yangi kod pair maydonlarini qo'lda
o'qimasin — shu yordamchilardan foydalansin**, aks holda 3-guruhdan boshlab
ma'lumot ko'rinmay qoladi.

| Guruh | Qayerda yashaydi |
|---|---|
| 1-guruh | qatorning o'z fani: `subjectId`, `teacherId`, `roomId`, `groupName1` |
| 2-guruh | `pairSubjectId`, `pairTeacherId`, `pairRoomId`, `groupName2`, `pairShare2` |
| 3-guruh+ | `pairExtra[]` = `{ gid, name, shared, subjectId, teacherId, roomId }` |

Kartada ko'pi bilan `PAIR_MAX_GROUPS = 6` guruh bo'ladi. Generatorda `type: "pair"`
so'rovi; dars yozuvlari `pairKey` bilan bog'lanadi — shu kalit ularni
[Schedule.jsx](src/pages/Schedule.jsx) `groupLessons()` da BITTA karta qiladi,
[moveResolver.js](src/utils/moveResolver.js) `sameCard()` da birga ko'chiradi va
`compactSchedule()` ning `baseKeyOf()` sida BITTA birlik qiladi.
**Uchala joyda ham `pairKey` hisobga olinishi SHART** — bittasida unutilsa, karta
bo'linib, guruhlar har xil soatga (hatto har xil kunga) tarqalib ketadi.
Guruh fanlarini "Sinf fanlari" ro'yxatida ALOHIDA belgilash shart emas
(belgilansa — soat ikki marta hisoblanadi, UI ogohlantiradi).

**Parallel sinflar (`pairGroupKey`).** Bir nechta sinf bitta kartani baham ko'radi —
hammasi AYNI SOATDA o'qiydi. Model **oynali**: guruhga kirgan HAR BIR sinfda o'z
`classSubjects` yozuvi turadi, ularni `pairGroupKey` bog'laydi. Guruhga ko'pi bilan
6 sinf kiradi (`PAIR_MAX_EXTRA = 5`) — chegara faqat UI da, generator soniga
qaramaydi.

⚠️ **«🔁 Parallel dars» tugmasi IKKI mexanizmga ulanadi.** `pairEnabled`
o'chiq bo'lsa — odatdagi `groupKey` (bitta fan, bir nechta sinf). YOQILGAN
bo'lsa esa u `pairGroupKey` ni boshqaradi: butun karta (barcha guruhlari
bilan) boshqa sinflarga bog'lanadi. Shuning uchun tugma endi
`pairEnabled` da **o'chirilmaydi** — ilgari o'chirilar va foydalanuvchi
parallel sinflarni umuman yoqa olmasdi.

⚠️ **IKKI KIRISH YO'LI — IKKI XIL NATIJA (ataylab).** Bog'lash bitta
funksiyada (`linkPairClasses`), farq faqat «umumiy» bayroqlarida:

| Qayerdan | Natija |
|---|---|
| «🔁 Parallel dars» tugmasi (`togglePairParallel`) | tugma sinf tanlamaydi — **sinflar ro'yxatini ochadi** (`togglePairClass`, tugmalar ostidagi yashil quti). Tanlangan sinfda **HAMMA guruh umumiy** (`shareAllPatch`): kartadagi barcha fan har sinfda bir xil dars, bitta ustozdan |
| «➕ Parallel sinf qo'shish» ro'yxati (`addPairClass`) va «⚡ Barcha parallellarini bog'lash» | faqat 1-guruh umumiy; 2-guruh va keyingilari **har sinfda alohida** tanlanadi |

Ro'yxatdan sinf olib tashlansa `pairGroupKey` SAQLANADI (`togglePairClass`) —
aks holda oxirgi sinf o'chirilganda quti yopilib qolardi.

Keyin foydalanuvchi har guruhning «🔗 Parallel sinflarda umumiy» belgisi
bilan istaganini o'zgartiradi. `unlinkPairGroup()` bog'lanishni uzganda
`pairShare2` va `pairExtra[].shared` NOLGA qaytadi — aks holda tugmadan
qolgan «hammasi umumiy» holati yopishib qolar va keyin qo'lda qo'shilgan
sinf 2-guruhini tanlay olmasdi.

Mantiq ClassSubjects dagi `togglePairParallel()` /
`autoPairParallelSameGrade()` / `unlinkPairGroup()` da; sinf bog'lash esa
BITTA joyda — `linkPairClasses(subjectId, classIds, ownerPatch)`.
**Sikl ichida `setClassSubjects` chaqirmang** — har qadam eski
holatdan boshlanib, oldingi bog'lanish yo'qoladi; shu sababli bir nechta
sinf bitta o'tishda yoziladi va `togglePairMode` rejimni yoqishda oddiy
parallel guruhni (`groupKey`) `ownerPatch` bilan AYNI o'tishda `pairGroupKey`
ga ko'chiradi (aks holda foydalanuvchining parallel guruhi jimgina yo'qolardi).

⚠️ Generator pair so'rovini faqat `a.pairSubjectId && a.pairTeacherId`
bo'lganda tuzadi. 2-guruhi (umumiy bo'lmasa) sozlanmagan a'zo sinf kartadan
TUSHIB QOLADI va darsi alohida joylashadi — «🔗 Parallel sinflar» bo'limi
buni `cs-pair-warn` qutisida ochiq aytadi.

Har bir guruh alohida **UMUMIY** (`shared`) bo'lishi mumkin:

- **1-guruh** — HAR DOIM umumiy: bitta dars, bitta ustoz, hamma sinf uchun.
  Umumiy maydonlar `PAIR_SHARED_FIELDS` (`weeklyHours, teacherId, roomId,
  groupName1/2, allowDouble, isCore, spacedDays, pairShare2`) barcha a'zoda
  BIR XIL yoziladi.
- **2-guruh** — `pairShare2` yoqilsa umumiy (fani/ustozi/xonasi hamma sinfda bir
  xil), aks holda har sinfda O'Z fani.
- **3-guruh+** — har `pairExtra` yozuvining o'z `shared` bayrog'i bor. Massivning
  TUZILISHI (`gid`, `name`, `shared`) barcha a'zoda bir xil turadi; qiymatlar esa
  umumiy guruhda bir xil, aks holda sinfga xos. Sinxronlash —
  ClassSubjects `eachPairRow()` / `mergePairExtra()`.

Misol: 11-A va 11-B — Matematika (1-guruh, umumiy) + Rus tili (2-guruh, umumiy) +
3-guruh sinfga xos (11-A: SAT, 11-B: Biologiya).

UI — [ClassSubjects.jsx](src/pages/ClassSubjects.jsx) dagi guruh kartalari
(«🔗 Parallel sinflarda umumiy» belgisi + «➕ Yana fan qo'shish») va
"🔗 Parallel sinflar" bo'limi, faqat `pairEnabled` yoqilganda ko'rinadi.
A'zo sinf kartasida FAQAT umumiy bo'lmagan guruhlar sozlanadi.

Generatorda a'zolar `pairMap` orqali BITTA so'rovga birlashadi: `classIds` — hamma
sinf, `pairGroups[]` — 1-guruhdan keyingi har bir "slot"; umumiy guruh bitta yozuv
(`classIds` ichida hamma sinf), umumiy bo'lmagani esa har sinf uchun alohida yozuv.
Kunlik fan limiti sinfma-sinf hisoblanadi (`req.perClassSIdx` — endi har sinf uchun
fan indekslari RO'YXATI), guruhsiz holatda esa avvalgidek `swapSubjectId` ishlaydi.
Ustoz soatlarida umumiy guruh BIR MARTA sanaladi (ClassSubjects
`computeTeacherHours`, TeacherAvailability, Schedule `computeTeacherLoadRows`,
VacancyAnalysis).

⚠️ Kartadagi hamma guruh bir vaqtda o'qiydi, shuning uchun **ustoz ham, xona ham
butun karta bo'ylab takrorlanmasligi shart** — UI tanlash ro'yxatlarini filtrlaydi
va ogohlantiradi, generator esa takroriy xonani olib tashlaydi (`dedupeRooms`),
takroriy ustozli so'rovni esa qabul qilmaydi.

**USTOZ SOATI — KARTADA BIR MARTA.** Kartadagi guruhlar ayni soatda o'qiydi va
parallel sinflar bitta kartani baham ko'radi, shuning uchun ustoz nechta guruhda
va nechta sinfda tursa ham ko'pi bilan `weeklyHours` soat band bo'ladi. Sanoq
`shared` bayrog'iga EMAS, `pairCardKey(a, classId)` + ustoz id'siga tayanadi —
bayroq sinflar orasida nomutanosib qolsa ham soat ikkilanmaydi. Shu qoida
ClassSubjects `computeTeacherHours`, Schedule `computeTeacherLoadRows`,
TeacherAvailability, VacancyAnalysis (`seenCardTeach`) va districtExcel da
takrorlangan. Generatorda ham xuddi shunday: guruh bo'laklari
`T__<gid>__<teacherId>` bo'yicha birlashadi — aks holda ayni ustoz ikki bo'lakka
tushib, `isValidRequest` butun kartani jimgina tashlab yuborardi. UI tomonda esa
a'zo sinf guruhlari `pairAlignSlots(owner, member)` orqali ASOSIY sinf tuzilishi
bo'yicha ko'rsatiladi.

Xuddi shu qoida **birga o'qiydigan boshqa rejimlarga** ham tegishli — ular ham
bir nechta sinfni BITTA darsga birlashtiradi, demak ustoz soati bir marta
sanaladi:

| Rejim | Dedup kaliti | Generatordagi manba |
|---|---|---|
| 🔁 Parallel dars | `groupKey` + fan + ustoz + xona | `groupMap` ([scheduleGenerator.js](src/utils/scheduleGenerator.js)) |
| Daraja guruhlari | `levelGroupKey` + fan + **ustoz** (guruh indeksi EMAS — tartib sinflarda har xil bo'lishi mumkin) | `levelGroupMap` |
| Parallel sinflar | `pairCardKey(a, classId)` + ustoz | `pairMap` |

Kalit bo'sh bo'lsa sinflar birga o'qimaydi — u holda kalit sinfga xos bo'lishi
kerak, aks holda aloqasiz sinflar noto'g'ri birlashib ketadi.

**Buni unutish qimmatga tushadi:** Schedule `computeTeacherLoadRows` da
`groupKey` hisobga olinmagani uchun 2 soatlik parallel dars 5 sinfda 10 soat
bo'lib ko'rinardi. Natijada «ustozning smenasiga sig'maydi» degan yolg'on
ogohlantirish chiqar, `hardBlocked` esa generatsiya vaqtini 30 s dan 10 s ga
qisqartirib qo'yardi.

**FAN esa TAKRORLANISHI MUMKIN** — masalan 1-guruh Fizika (Asilbek), 3-guruh ham
Fizika (Bekzod). Shu sababli soat sanashda ehtiyot bo'ling: guruhlar AYNI SOATDA
o'qiganidan, sinf setkasida har bir **TURLI** fan `weeklyHours` ta soat egallaydi
(takroriy fan bir marta). Bu qoida `requiredHours`/`requiredTotal`
([Schedule.jsx](src/pages/Schedule.jsx)), `totalWeeklyHours`
([scheduleGenerator.js](src/utils/scheduleGenerator.js)), `analysisExport`,
`hourGridExport` va `districtExcel` da takrorlangan — bittasi unutilsa, jadval
100% chiqsa ham "soat tushmadi" deb ko'rsatadi. Generatorda `req.perClassSIdx`
ham shu sababli takroriy fan indeksini (va `req.sIdx` ni) tashlaydi.
Ustoz yuklamasi esa aksincha — har guruh ustozi ALOHIDA sanaladi.

### DVIGATEL BRAUZERDA EMAS — SERVERDAN YUKLANADI

Jadval tuzish dvigateli (`attemptSchedule` va uning atrofidagi hamma narsa)
**bundle'ga kirmaydi**. Sabab: ma'lumot RLS bilan qulflangan (obunasiz hech
narsa saqlanmaydi), lekin jadval TUZISH brauzerda bajarilar edi — ya'ni
bundle'ni patch qilgan odam obunasiz ham jadval tuzib, Excel'ga chiqarib
olardi. Endi kodning o'zi obuna tekshiruvidan keyin beriladi.

Bitta edi — uchtaga bo'lindi:

| Fayl | Nima | Qayerda ishlaydi |
|---|---|---|
| [scheduleCore.js](src/utils/scheduleCore.js) | umumiy yordamchilar (`isTeachingSlot`, `slotsOverlap`, `classHasLunchAt`, `budgetFor`, blok bo'lish, vaqt bandlari…) | bundle'da (UI ga ham kerak) |
| [scheduleGenerator.js](src/utils/scheduleGenerator.js) | **zichlagich** `compactSchedule()` + core'ni qayta eksport | bundle'da |
| [scheduleEngine.js](src/engine/scheduleEngine.js) | **dvigatel**: `attemptSchedule`, `generateScheduleAttempt`, `generateSchedule`, `buildValidationReport` | faqat serverdan yuklanadi |

Oqim: [engineLoader.js](src/services/engineLoader.js) `schedule-engine` Edge
Function'idan kodni `fetch` qiladi (Authorization header bilan) → `Blob` →
`import(blobUrl)` → modul sessiya davomida keshda. Funksiya avval
`has_active_sub()` ni foydalanuvchi tokeni bilan chaqiradi va obuna yo'q bo'lsa
**402** qaytaradi. `eval` ishlatilmaydi.

**Zichlagich ATAYLAB brauzerda qoldi** — u generatsiya siklida har raundda va
«🧲 Oynani yopish» tugmasida chaqiriladi; serverga chiqarilsa har bosishda
~200 KB jadval u yoqqa-bu yoqqa yurardi.

⚠️ **Qoidalar:**

1. `src/` ichidagi hech bir fayl `src/engine/...` dan **statik import
   qilmasin** — Vite uni jimgina bundle'ga qo'shadi va himoya yo'qoladi.
   Yagona to'g'ri yo'l — `loadEngine()`. Tekshiruv:
   `npm run build && npm run check:bundle`
   ([checkBundle.mjs](scripts/checkBundle.mjs) minifikatsiyadan keyin ham
   qoladigan belgilarni qidiradi: `teacherHints`, `perClassSIdx` va h.k.).
2. Dvigatelga tegilsa — **`npm run build:engine`** va keyin
   `supabase functions deploy schedule-engine`. Aks holda serverda eski kod
   qoladi va o'zgarishingiz hech qayerda ko'rinmaydi.
3. Dev serverda (`npm run dev`) dvigatel to'g'ridan-to'g'ri manbadan olinadi
   (`import.meta.env.DEV` shoxi) — Edge Function deploy qilinmagan bo'lsa ham
   ishlaydi. Production build'da bu shox butunlay olib tashlanadi.
4. **Demo hisobining obunasi yo'q**, ya'ni u dvigatelni ola olmaydi. Shuning
   uchun demo jadval oldindan tuzilgan:
   [demoSchedule.js](src/utils/demoSchedule.js) (avtomatik yaratilgan, qo'lda
   tahrirlanmaydi). demoData.js dagi sinf/ustoz ro'yxati o'zgarsa —
   `node scripts/buildDemoSchedule.mjs`.

Bu **kriptografik himoya emas**: obunasi bor odam kodni tarmoq panelidan
saqlab qolishi mumkin. Maqsad — obunasi YO'Q odamda dvigatel umuman
bo'lmasligi (server tomondagi RLS bilan birga: saqlash ham, tuzish ham yo'q).

### Jadval dvigatellari

- [scheduleEngine.js](src/engine/scheduleEngine.js) (~3700 qator) — avtomatik
  generatsiya. `generateSchedule()` bir necha `generateScheduleAttempt()` chaqiradi
  (har birida boshqa `seed` va `strategy`), natijalarni `betterResult()` bilan
  leksikografik taqqoslaydi: tushmagan soat → joylangan soat → kun o'rtasidagi oyna →
  kunlik yuk notekisligi → yumshoq jarima. Vaqt byudjeti `budgetFor(totalHours)` da
  hisoblanadi va deadline'ga qarab erta to'xtaydi, shuning uchun UI qotib qolmaydi.
  `lockedSchedule` — 🔒 qulflangan darslar qayta generatsiyada joyida qoladi.
  **Qulf dars TURIGA bog‘liq emas:** guruhli darslar (🔁 parallel dars, daraja
  guruhlari, parallel sinflar) ham urug‘ sifatida qabul qilinadi. Soat ikki marta
  joylanmasligini `lockedCount` ta’minlaydi — u qulflangan yozuvning `classIds`
  dagi HAR BIR sinfidan `weeklyHours` ni ayiradi, shuning uchun guruh so‘rovi
  faqat qolgan soatga tuziladi. Qulflangan darsni seedan chiqarib tashlash
  (avval guruhli darslar shunday edi) — dars boshqa soatga ko‘chib ketishi
  demakdir.

**USTOZ HECH QACHON AVTOMATIK ALMASHTIRILMAYDI.** Dars joylashmasa u
«tushmadi» bo'lib qoladi — soat «Sinf fanlari»da kim biriktirilgan bo'lsa,
o'shanda qoladi. ⚠️ Ilgari generatorda `tryTeacherSwap()` «oxirgi chora» bor
edi: joylashmagan darsni SHU FANNING boshqa bo'sh ustoziga jimgina berib
yuborardi. Natijada foiz «chiroyli» ko'rinar, lekin o'z ustozi soatsiz qolar,
begona ustozda esa ortiqcha soat paydo bo'lardi — ekrandagi «rejada 25,
setkada 24» / «rejada 25, setkada 26» juftligi aynan shundan chiqardi.
Endi uning o'rnida `noteTeacherAlternatives()` faqat TAVSIYA yozadi
(`report.teacherHints`) va HAR DOIM `false` qaytaradi. Xuddi shu sababdan
[Schedule.jsx](src/pages/Schedule.jsx) `pickFreeTeacher()` ham begona ustozni
avtomatik tanlamaydi — «＋ Qo'lda dars qo'shish» oynasida zaxira ro'yxati
ko'rinadi, lekin tanlovni foydalanuvchi ONGLI qiladi.
**Yangi «zaxira yo'l» qo'shsangiz ustozni o'zgartirmang** — tushmagan soat
rostgo'y qolib, ekranda ko'rinishi kerak.

- [moveResolver.js](src/utils/moveResolver.js) — **qo'lda ko'chirish/almashtirishning
  yagona dvigateli**. Sinf setkasi ([Schedule.jsx](src/pages/Schedule.jsx)) va ustoz
  setkasi ([TeacherGrid.jsx](src/components/TeacherGrid.jsx)) ikkalasi ham shundan
  foydalanadi — ko'chirish qoidasi o'zgarsa, faqat shu faylga tegiladi.
- `fillRemaining()` ([Schedule.jsx](src/pages/Schedule.jsx)) — **zaxira to'ldirgich**.
  Generator tushira olmagan soatlarni joylashtiradi: avtomatik (generatsiya oxirida,
  `markManual = false`) va «🔧 Hammasini bir bosishda hal qilish» tugmasi orqali
  (`resolveAll`, `markManual = true`).

**ZAXIRA TO'LDIRGICH SOZLAMANI TAKRORLASHI SHART.**
⚠️ Ilgari u darsni «shundoq» qo'yardi — `{ subjectId, teacherId, roomId: "" }`.
Natijada 2 guruhga bo'lingan fan yolg'iz, XONASIZ va BLOKSIZ tushib qolardi:
ekranda «Ingliz tili — 1-guruh ustozi • Xonasiz», 2-guruh ustozi esa umuman
yo'qolardi (`assignedTeacher()` faqat `a.teacherId` ni qaytaradi). «2 soat blok»
ham buzilib, ikki soat ikki xil kunga tarqalib ketardi.

Endi `fillTemplate(cls, sid)` sinf fanidagi sozlamadan **shablon** yasaydi va
`placeTemplate()` uni aynan generatordagi `buildEntries()` kabi yozadi:

| Sozlama | Shablon |
|---|---|
| Daraja guruhlari | har guruh — alohida yozuv, `levelGroupEnabled` + `groupKey = levelGroupKey`, sinflar `levelGroupInfo()` dan |
| 2 guruhga bo'lish (`splitEnabled`) | ikki yozuv BITTA katakda: `teacherId`/`roomId` va `teacherId2`/`roomId2`, `groupPart`, `splitEnabled` |
| Hafta almashinuvi | bitta yozuv + `alternating`/`altSubjectId`/`altTeacherId`/`altRoomId`, blok qilinmaydi |
| Parallel dars (`groupKey`) | bitta yozuv, `classIds` — guruhdagi HAMMA sinf, `groupKey` yoziladi |
| Oddiy dars | bitta yozuv, endi **xonasi bilan** |

`allowQuad`/`allowDouble` bo'lsa blok uzunligi 4 → 2 → 1 tartibida sinaladi
(`blockSize`/`blockIndex` yoziladi, aks holda zichlash blokni ikkiga bo'lardi).
Bo'laklar `blockLinkOk()` bilan bog'lanadi — obed ustidan o'tishga ruxsat, lekin
60 daqiqadan uzun uzilish (smena almashinuvi) orqali emas.

`spotFor()` joy qidirishda HAR BIR guruh ustozi va HAR BIR xonani tekshiradi
(ilgari xona umuman tekshirilmasdi, chunki hech qachon yozilmasdi).

**`pairEnabled` va `swapEnabled` — TEGILMAYDI.** Sinf guruhlarga bo'lingan yoki
soat hisobi boshqacha; yolg'iz dars qo'yish jadvalni buzadi, shuning uchun ular
«tushmadi» ro'yxatida rostgo'y qolib ketadi. **Yangi guruh turini qo'shsangiz —
`fillTemplate` ga ham shox qo'shing, aks holda u yerda jimgina buzilib chiqadi.**

Hard cheklovlar (ikkala dvigatelda ham): ustoz/sinf dam kuni, obed guruhlari, smena
(`timeslot.classIds`), ustoz/sinf/xona bandligi.

**BIR KUNGA TUSHMAYDIGAN FANLAR** ([subjectConflicts.js](src/utils/subjectConflicts.js)).
`SAME_DAY_CONFLICT_GROUPS` — bitta sinfda BIR KUNDA birga o'qitilmaydigan
fanlar guruhi (hozircha `["algebra", "geometriya"]`). Fan NOMI bo'yicha
solishtiriladi (so'z bo'yicha, apostrof shakllari normallashtiriladi);
guruhning ikki tokeniga ham mos kelgan qo'shma fan («Algebra va geometriya»)
qoidadan chetda qoladi. Yangi juftlik kerak bo'lsa — faqat shu ro'yxatga
qo'shiladi.

Qoida QATTIQ, yon berish YO'Q: joy topilmasa soat «tushmadi» bo'lib rostgo'y
qoladi (`capEmergency`/`solveSlack` kabi yumshatgichlar bunga tegmaydi).
Uchala joyda ham takrorlangan — bittasi unutilsa dars ziddiyatli kunga
ko'chib ketadi:

| Joy | Funksiya |
|---|---|
| Generator | `conflictDayOk()` → `fitsAt()` ([scheduleGenerator.js](src/utils/scheduleGenerator.js)) |
| Zichlash | `compactSchedule` dagi `fits()` — O'Z kunida qolish har doim mumkin, aks holda allaqachon mavjud ziddiyat birlikni qimirlata olmas va soat yo'qolardi |
| Zaxira to'ldirgich | `dayHasConflict()` ([Schedule.jsx](src/pages/Schedule.jsx)) — `spotFor`, `fillRemaining` va `planResolutions` ning HAR BIR kun tanlash siklida |

Qo'lda ko'chirish TAQIQLANMAYDI — `softWarnings()`
([moveResolver.js](src/utils/moveResolver.js)) va «＋ Qo'lda dars qo'shish»
oynasi faqat ogohlantiradi. Tayyor jadvaldagi buzilishlar Schedule.jsx dagi
`conflictViolations` memosida sanaladi va 📚 to'q sariq quti bilan ko'rsatiladi.
Kun yetmasligi (Algebra 4 kun + Geometriya 3 kun > 6 kun) esa
`capacityWarnings()` da oldindan aytiladi.

**PARALLEL SINFLARDA BIR KUNDA BIR XIL FAN**
([parallelDays.js](src/utils/parallelDays.js)). 10-A da dushanba Fizika bo'lsa,
10-B da ham dushanba Fizika bo'lsin — direktorga shunday qulay. Daraja
`gradeOf(cls.name)` bilan aniqlanadi («10-A», «10-B» → 10), darajada kamida
2 sinf bo'lishi kerak; `classes[].parallelOff === true` sinfni chetlashtiradi.
Sozlama — `settings.parallelDays` (Sozlamalar → «Jadval tuzish», sukut bo'yicha
YOQILGAN); `generateSchedule`/`compactSchedule` ga `options.parallelDays`
bo'lib boradi.

⚠️ **«Bir kun» — «bir soat» EMAS.** Ikkala sinfga ayni ustoz kirsa, ular bir
soatda o'qiy olmaydi. Maqsad — fanlar to'plamini bir kunga yig'ish.

Qoida **YUMSHOQ**: hech qayerda taqiq yo'q, faqat MUKOFOT (manfiy jarima).
Shuning uchun u tushmagan soatni ko'paytira olmaydi. Uchta joyda:

| Joy | Funksiya | Og'irlik |
|---|---|---|
| Joylashtirish | `parallelBonus()` → `scoreCandidate` | `PARALLEL_W = 260` |
| Generator ichidagi zichlash | `parallelCostAt()` → `baseCost`/`c`, `trySwap`, `tryEvict` | `PARALLEL_W` |
| `compactSchedule` | `parallelAt()` → move pass | `PARALLEL_C_W = 200` |

⚠️ **MOSLIK HECH QACHON OYNA EVAZIGA OLINMAYDI.** Birinchi versiyada mukofot
oddiy og'irlik edi va foydalanuvchining jadvalida **oyna paydo bo'ldi**.
Sabab: mukofot darsni kunlik kvotadan oshgan kunga tortadi, natijada narigi
kun kam to'ladi va o'sha yerda oyna ochiladi — oynasizlik kafolati aynan
kvotaga tayanadi (`balanceOk` + `quotaRankOk`). Endi uchta QATTIQ to'siq bor,
ular og'irlik masalasi EMAS:

1. `parallelDayOk()` — mukofot **kunlik kvotadan oshgan kunga berilmaydi**
   (`classDayCount + blockSize > balHi` → 0). Zichlashdagi `parallelCostAt`
   va `parallelAt` da ham xuddi shu tekshiruv, faqat u yerda blok qo'shilmaydi
   (`markBits`/`setBits` `classDayCount` ni allaqachon yangilagan).
2. `scoreCandidate` da mukofot **oyna ochadigan nomzodga umuman berilmaydi**
   (`compactPenalty > 0` → 0).
3. So'rovlar TARTIBIGA aralashilmaydi. Ilgari `betterPick` ga «parallel
   hamrohi joylashgan so'rov oldinroq» degan oxirgi mezon qo'shilgandi —
   sinovda moslikka **hech qanday** foyda bermadi, lekin joylashtirish
   tartibini o'zgartirib oyna tug'dirardi. Olib tashlandi.

Bundan tashqari **oyna qolsa moslikdan voz kechiladi**
([Schedule.jsx](src/pages/Schedule.jsx)): generatsiya oxirida oyna > 0 bo'lsa
`compactUntilClean(..., { parallel: false })` bilan moslik BUTUNLAY o'chirib
qayta zichlanadi (natija yaxshilansagina qabul qilinadi), «🧲 Oynani yopish»
tugmasi esa 3-urinishdan boshlab moslikni o'chiradi.

Hisoblagich `gradeDaySubj[(g * D + d) * S + si]` — darajada shu kuni shu fanni
oladigan **sinflar** soni (soat emas). U `classDailySubj` ning 0↔1 o'tishlariga
ulangan, shuning uchun **`classDailySubj` ni faqat `bumpDaySubj()` orqali
o'zgartiring** — to'g'ridan-to'g'ri yozsangiz hisoblagich buzilib, mukofot
yolg'on joyga beriladi. `compactSchedule` da xuddi shu rol `bumpSubj` da.

Tanlov tartibi: `betterResult()` va Schedule.jsx `betterThan()` da moslik
(`align` = `parallelMismatch`) **tushmagan soat → joylangan → oyna → kunlik
notekislik** dan KEYIN turadi — moslik uchun oyna ham, notekis yuk ham qabul
qilinmaydi.

Zaxira to'ldirgichda kun tanlash: `daysByLoad(work, classId, subjectId)`
([Schedule.jsx](src/pages/Schedule.jsx)) — moslik faqat **teng yukli** kunlar
orasida hal qiladi. Ilgari mos kun 1.5 dars «yengilroq» sanalardi va yangi
dars to'laroq kunga tushib oyna ochilardi.

Ekranda 🔗 ko'k quti: `parallelReport()` — «kunlar N% mos» va mos kelmagan
fanlar. Foiz `matched / slots` (kun-yozuvlari), «to'liq mos fan» soni emas:
5 soatlik fanda bitta kun mos kelmasa ham qolgan kunlar foydali.

O'lchov (demo maktab, 6 seed, yoqilgan/o'chirilgan juftlab):

| Ma'lumot | Moslik | To'liq mos fan | Tushmadi | Oyna |
|---|---|---|---|---|
| 35 sinf, o'chirilgan | 49.2% | 5 / 145 | 76 | 7.2 |
| 35 sinf, **yoqilgan** | **60.0%** | **26 / 145** | 76 | **7.2** |
| 11 sinf (100% yechiladi), o'chirilgan | 42.9% | 1 / 54 | 0 | 0 |
| 11 sinf, **yoqilgan** | **52.6%** | **5 / 54** | 0 | **0** |

Ya'ni oyna, tushmagan soat va kunlik notekislik **o'zgarmaydi**.
**Og'irlikni oshirishning ma'nosi yo'q** — 30 dan 3000 gacha natija bir xil
qoldi, cheklovchi omil ustoz/xona bandligi.

**ZICHLASH — «🧲 Oynani yopish» (`compactSchedule`, 9-parametr `options`).**
Funksiya ikki rejimda ishlaydi:

- **oddiy** (`options` berilmasa) — generatsiya sikli ichida har nomzod uchun
  chaqiriladi, tez (~30–100 ms), avvalgi xatti-harakat;
- **majburiy** (`{ hard: true, spin, budgetMs }`) — «🧲 Oynani yopish» tugmasi,
  `resolveAll()` va generatsiyaning YAKUNIY bosqichi. Oyna nolga tushmaguncha
  yoki `budgetMs` tugamaguncha to'xtamaydi.

Majburiy rejim bosqichlari (har raundda tartib bilan, `totalGaps()` kamaymasa
keyingisiga o'tiladi):

| # | Bosqich | Nima qiladi |
|---|---|---|
| 1 | `dayFullSolve(d)` | BUTUN kunni qayta yechadi: har sinf uchun maqsad — kunning dastlabki `n` ta ochiq katagi (`n` = o'sha kundagi dars soni). Yechim topilsa o'sha kunda hech bir sinfda oyna qolmaydi |
| 2 | `prefixRebuild` + `gapChainFix` | bitta sinf ichida prefiks yig'ish, zanjirli almashtirish (eski bosqichlar) |
| 3 | `transplantPass` | boshqa kundagi darsni oynaga tortib olish |
| 4 | `pushOut` | oynadan keyingi darsni boshqa kunga chiqarish (oyna DARHOL kamaysa) |
| 5 | `shrinkAndSolve` | kunni bir soatga qisqartirib IKKALA kunni qayta yechish; natija yomon bo'lsa `restoreSnap` bilan hammasi joyiga qaytariladi |
| — | `kick(n)` | mahalliy «cho'qqi»da qotib qolganda bir necha darsni ataylab tasodifiy joyga surish (iterated local search). Eng yaxshi holat `bestSnap` da saqlanadi va sikl oxirida tiklanadi |

`dayFullSolve` — **dinamik MRV + oldindan tekshirishli** backtracking. Kunda ~80
ta «o'zgaruvchi» bo'ladi; qat'iy tartibli oddiy backtracking bu o'lchamda deyarli
har doim tugun chegarasiga urilardi (sinovda 33 000 marta chegara, 3 marta yechim).
Har qadamda eng kam variantli birlik tanlanadi, biror birlikning varianti umuman
qolmasa shox darhol kesiladi. **Bu qidiruvni sekinlashtiradigan har qanday
o'zgartirish (masalan yana bir qat'iy tartib) natijani keskin yomonlashtiradi.**

`spin` — takroriy chaqiruvda domen va tartib aylantiriladi. Busiz «yana bosing»
aynan o'sha natijani qaytarardi. Shuning uchun UI sikli (`compactNow`) har
urinishda `spin` ni oshiradi va byudjetni kattalashtiradi.

⚠️ **Zichlash ilgari ustozning DAM KUNINI tekshirmasdi** — generator uni hurmat
qilar, lekin keyingi zichlash darsni dam kuniga ko'chirib yuborardi (sinovda 24
sinfli maktabda 18 ta buzilish). Endi `offDays` `tBlockedMap` ga to'liq yopiq kun
sifatida yoziladi. Zichlashga yangi cheklov qo'shsangiz — shu joyga qo'shing,
`fits()` va domen hisobi ikkalasi ham o'sha jadvalni o'qiydi.

**KUNLIK KVOTA — oynasizlik va teng taqsimotning kafolati.**
Generator ishga tushishidan oldin har sinf uchun `dayQuota[sinf][kun]` hisoblanadi
(`setDayQuotas()`): sinfning HAQIQIY talabi (barcha so'rov bloklari yig'indisi +
qulflangan darslar) ish kunlariga butun son bo'lib beriladi ("suv to'ldirish" —
sig'imi yetmagan qisqa kun to'ladi, ortgani qolgan kunlarga qayta bo'linadi).
Shundan keyin `fitsAt()` da IKKITA qattiq cheklov ishlaydi:

1. `balanceOk()` — kundagi dars soni kvotadan oshmaydi;
2. `quotaRankOk()` — dars faqat kunning DASTLABKI kvota ta soatiga tushadi
   (`slotRank < dayQuota`).

Ikkalasi birga turgani uchun: **barcha soat joylashsa, har kunda aynan kvota ta
dars bo'ladi va ular kun boshidan ketma-ket turadi** — ya'ni kun o'rtasida "oyna"
matematik jihatdan paydo bo'la olmaydi, yuk esa kunlarga teng tushadi. Bu cheklovni
tuzatuvchi bosqichlar emas, joylashtirishning O'ZI ta'minlaydi.

Yon berish **bosqichma-bosqich** bo'ladi. Qidiruv qat'iy kvota bilan boshlanadi;
soat joylashmay qolsa `solveSlack` BUTUN taxta bo'yicha kengayadi (to'lqin 3 →
+1, 6 → +2, 9 → cheklovsiz). Faqat joylashmagan darsni yumshatish yetmaydi:
yo'lni to'sgan dars ham o'z prefiksidan chiqa olmasa, zanjirli ko'chirish
ishlamaydi. Zichlash boshlanishida `solveSlack` va `balRelax` NOLGA qaytariladi,
kvota esa haqiqatda joylashgan soat bo'yicha qayta hisoblanadi;
`quotaFixPass()` kvotadan oshgan kunni majburan bo'shatadi (oyna ochadigan
ko'chirishni qabul qilmaydi; chetlanish ≥3 bo'lgan sinfda zanjirga ruxsat).

Ustuvorlik tartibi qat'iy: **joylangan soat → oyna → kunlik yuk tengligi**.
Shuning uchun oxirgi bosqichda (oyna baribir qolsa) kunlik yuk chegarasi 1 taga
yon beradi — kun o'rtasida nazoratsiz qolgan sinf notekis yukdan yomonroq.

**«2 SOAT BLOK» — BUZILMAYDIGAN QOIDA.** Blok hech qachon ikkita alohida
darsga bo'linmaydi: agar sozlamada 2 soat blok belgilangan bo'lsa, u ALBATTA
ketma-ket ikki soatda turadi. Blokka sinf, ustoz va xona bir vaqtda bo'sh
KETMA-KET ikki soat kerak; tor jadvalda bunday juftlik o'z-o'zidan qolmasligi
mumkin. Shuning uchun `forceBlockPlace()` **yo'lni tozalaydi**: to'sib turgan
darslar oddiy urinishdagidan ancha chuqur zanjir bilan (`EJECT_MAX`) boshqa
kataklarga suriladi va shu paytda `solveSlack` vaqtincha to'liq ochiladi.
Chuqur qidiruv qimmat, shuning uchun butun urinishga `forceBudgetMs = 2500`
umumiy vaqt chegarasi qo'yilgan.

**UZUN ZANJIRLI TA'MIRLASH — `walkRepair()` (08.12.2026).** Tushmay qolgan
dars uchun oxirgi chora: ustozning/sinfning ALLAQACHON JOYLASHGAN darslari
ham ko'chirib ko'riladi. `tryEject` — chuqurligi cheklangan daraxt qidiruvi
(surilgan dars DARHOL joy topishi shart), tor jadvalda esa yechim 10–20
qadamlik zanjir oxirida turadi. `walkRepair` da dars to'siqlarni chiqarib
o'z katagiga o'tiradi, chiqarilganlar NAVBATGA tushadi; navbat bo'shasa —
qabul, aks holda jurnal (`rollbackTo(0)`) bilan hammasi AYNAN qaytariladi va
boshqa tasodifiy yo'ldan qayta boshlanadi. Tabu: dars shu yurishda o'zi
turgan/chiqarilgan katakka qaytmaydi. Qattiq qoidalar `fitsAt` orqali
saqlanadi, qulflangan darsga tegilmaydi, **ustoz almashtirilmaydi**.

- Ikki joyda chaqiriladi: yakuniy bosqichda (`ejectAndPlace` va
  `forceBlockPlace` dan keyin; vaqt tugagan bo'lsa ham — o'z byudjeti bor)
  va **zichlashdan keyin** («ZICHLASHDAN KEYIN QAYTA URINISH» — zichlash
  yangi bo'sh katak ochgan bo'lishi mumkin; joylashsa kvota qayta
  hisoblanib `prefixPass`/`pullUpPass`/`gapChainPass` takrorlanadi).
- Byudjet: `repairBudgetMs` = qidiruv vaqtining 60% i (400…2200 ms),
  zichlashdan keyingi qayta urinishga jami 800 ms. Sig'imi yetmaydigan
  ma'lumotda urinish ~1 s ga uzayadi, xolos.
- ⚠️ Zichlashdan keyingi qayta urinishda oddiy dars uchun «kerakli soat −
  joylashgan soat ≥ blok» tekshiruvi bor (`keyHours` / `placedKeyCount`):
  o'sha soatni «to'ldirish sikli» allaqachon qo'ygan bo'lishi mumkin —
  tekshiruvsiz sinfda ORTIQCHA dars paydo bo'ladi.
- `options.repair === false` bosqichni o'chiradi (faqat taqqoslash sinovi).
- O'lchov (yechimi ANIQ mavjud «ekilgan» maktab: 20 sinf, 26 ustoz, har
  ustozning bo'sh soatlari qulflangan; 5 maktab × 4 seed): eski — 24 soat
  tushmadi, 20 urinishdan 12 tasi 100%, 48 oyna; yangi — **0 soat, 20/20,
  0 oyna**, ziddiyat va ortiqcha soat 0, umumiy vaqt 17.9 s → 11.1 s.
  Demo maktabda (tushmaganlari tuzilmaviy — ustoz yuklamasi sig'maydi)
  natija o'zgarmaydi.
- Sinov usuli (Node yo'q): `src/` ni kengaytmasiz importni `.js` ga
  yechadigan kichik Python http server bilan berib, sahifada
  `generateScheduleAttempt` ni chaqirish va natijani serverga POST qilish.
  ⚠️ Headless Chrome'ning `--virtual-time-budget` rejimi YARAMAYDI — unda
  `Date.now()` sinxron ish paytida to'xtab turadi va dvigatelning vaqt
  chegaralari hech qachon tugamaydi (sahifa osilib qoladi).

**BLOK OBED/TANAFFUSDAN OSHIB O'TADI.** Maktabda obed alohida vaqt bandi
bo'lsa (masalan 5-o'rin, `type: "lunch"`), blok «4-dars → obed → 6-dars»
ko'rinishida ham joylanadi. Sabab: obed sloti `teachingTs` ro'yxatiga
kirmaydi, ya'ni sinf uchun bu katak ham, oyna ham emas — chop etilgan
jadvalda dars qatorma-qator turadi va ustoz ham obeddan keyin o'sha sinfda
davom etadi. Qoida `blockLink[]` da (scheduleGenerator.js, `generateScheduleAttempt`
va `compactSchedule` da AYNI bir xil hisoblanadi): `1` — bevosita ketma-ket,
`2` — orada obed/tanaffus bor, `0` — bog'lab bo'lmaydi. Uzilish
`BRIDGE_MAX_GAP = 60` daqiqadan uzun bo'lsa bog'lanmaydi — smena
almashinuvidagi katta tanaffus blokni ikkiga cho'zib yubormaydi.
Obedli variant `BRIDGE_W = 1200` jarima oladi, ya'ni generator avval
HAQIQIY ketma-ket juftlikni qidiradi, obeddan oshirishni faqat boshqa
iloji qolmaganda tanlaydi. **Blok butunligini tekshiradigan har qanday
yangi kod `nextConsecutive` emas, `linkOk()` dan foydalansin** — aks holda
zichlash (`compactSchedule`) bunday blokni ikkiga bo'lib yuboradi.
**Obed alohida vaqt bandi bo'lmasa ham qoida ishlaydi.** Sinf oddiy DARS
soatida ovqatlansa (`lunchGroups`), o'sha katak sinf setkasida BAND turadi —
demak «4-dars → obed → 6-dars» ham oyna emas. Blok bunday katakni O'TKAZIB
YUBORADI: `blockOffs(req, d, i)` blok bo'laklarining `i` ga nisbatan
ofsetlarini qaytaradi (`null` — oddiy ketma-ket, `undefined` — bu joyga blok
tushmaydi), `slotAt(offs, i, o)` esa bo'lakning slot indeksini beradi.
Sakrash faqat blokdagi HAMMA sinf o'sha soatda ovqatlanganda mumkin: bir
sinfda obed, boshqasida yo'q bo'lsa — ikkinchisida haqiqiy oyna paydo
bo'lardi. Smena chegarasi (`slotClassBlock`) va dam kuni ustidan sakralmaydi.
**Blok kataklarini bo'ylab yuradigan har qanday yangi kod `i + o` emas,
`slotAt(blockOffs(...), i, o)` dan foydalansin** — joylashtirish yozuvida
ofsetlar `p.offs` da saqlanadi (`place`/`unplace` shuni o'qiydi).
`compactSchedule` da xuddi shu qoida `u.offs` / `uSlotAt(u, o)` orqali
takrorlangan; obed ustidan o'tgan blok u yerda joyidan qo'zg'almaydi
(`locked`), aks holda uni ko'chirish uchun narigi tomonda ham xuddi shunday
obed kerak bo'lardi.

**«4 SOAT BLOK» — FAQAT SUPERADMIN.** Aynan shu mexanizm, faqat blok
uzunligi `QUAD_SIZE = 4`: fan bir kunda KETMA-KET 4 soat tushadi. Sozlama —
`classSubjects[].allowQuad`; `splitHoursToBlocks(hours, allowDouble, allowQuad)`
avval 4 lik bloklarni ajratadi, qolganini `allowDouble` ga qarab 2 lik yoki
bittalab bo'ladi (6 soat → `[4, 2]`, faqat quad bo'lsa → `[4, 1, 1]`).

- Almashtirgich [ClassSubjects.jsx](src/pages/ClassSubjects.jsx) sozlamalar
  panelida FAQAT `currentUser.role === "superadmin"` bo'lganda ko'rinadi
  (`isSuperadmin`). Ma'lumot har foydalanuvchining o'z blobida yotgani uchun
  boshqa rolda `allowQuad` hech qachon yoqilgan bo'lmaydi.
- **Blok uzunligi hech qayerda 2 deb qotib qolmasligi kerak.** Generatordagi
  joylashtirish `req.blockSize` bo'yicha umumiy, lekin `compactSchedule()`
  ilgari faqat `blockIndex` 0 va 1 ni birlashtirardi — endi u qismlarni
  `blockIndex` 0, 1, 2… tartibida ketma-ket yig'adi, aks holda 4 lik blok
  zichlashda ikkiga bo'linib ketardi.
- Kunlik fan limiti 4 ga ko'tariladi: generatorda `dayCapFor()`
  (`blockSize` orqali) va `compactSchedule` dagi `quadSet`, UI tomonda esa
  [Schedule.jsx](src/pages/Schedule.jsx) `subjectDayCap()`.
- Soat SANOG'I o'zgarmaydi: blok — `weeklyHours` ni guruhlash usuli, shuning
  uchun ustoz va sinf yuklamasi avvalgidek 4 soat deb hisoblanadi.
- Sinf kunida 4 ta dars bo'lmasa yoki haftalik soat 4 dan kam bo'lsa blok
  yig'ilmaydi — `capacityWarnings()` buni ro'yxatga chiqaradi.

**Bekor qilishda soat yo'qolmasligi uchun:**

- **BAND katakka qo'yish taqiqlangan.** `balancePass` ko'chirishni
  bekor qilganda darsni eski katagiga qaytaradi. U katak oraliqda band bo'lib
  qolgan bo'lishi mumkin (kun qayta yig'ilgan) — ilgari dars baribir o'sha
  yerga qo'yilar va **ustoz/xona bir vaqtda ikki joyda** bo'lib qolardi.
  Endi `restorePlace()` avval `rawFree()` bilan katakni tekshiradi, band bo'lsa
  boshqa bo'sh katak qidiradi. Har qanday yangi "bekor qilish" yo'li shu
  funksiyadan foydalanishi SHART.

### Boshlang'ich sinf rahbari — «bola nazoratsiz qolmasin»

1–4 sinfda darslarning katta qismini BITTA ustoz beradi. U boshqa sinfga
kirib ketgan soatda shu sinfda BOSHQA ustozning darsi turishi kerak —
aks holda bolalar ustozsiz qoladi.

Butun mantiq [homeroom.js](src/utils/homeroom.js) da:

- **Sinf rahbari** — `classes[].headTeacherId`. Belgilanmagan bo'lsa
  boshlang'ich sinf uchun AVTOMATIK aniqlanadi (`detectHomeroomId`): «Sinf
  fanlari»da eng ko'p FAN bergan ustoz, teng bo'lsa eng ko'p soat bergani.
  Eski `headTeacher` MATN maydoni saqlanib qoldi (eksport va qidiruv unga
  tayanadi) — [Classes.jsx](src/pages/Classes.jsx) uni tanlangan ustoz ismi
  bilan sinxron yuritadi. `classes[].superviseOff === true` — qoida shu
  sinfga qo'llanmaydi.
- **`buildTeacherStreams()`** — ustozning haftalik yuklamasi «dars oqimlari»
  bo'yicha: parallel dars, daraja guruhi va parallel sinflar BIR MARTA
  sanaladi. Schedule.jsx `computeTeacherLoadRows` ham SHU funksiyaga
  tayanadi — hisob ikki joyda ajralib ketmasin.
- **`supervisionRows()`** — sinfdagi «begona ustoz» soati (`coverHours`),
  rahbarning tashqi soati (`outHours`) va `riskHours = outHours − coverHours`.
  Boshqa smenadagi sinflar hisobga olinmaydi (vaqt kesishmaydi).
- **`findSupervisionGaps()`** — TAYYOR jadvaldagi buzilishlar: sinf katagi
  bo'sh, kun hali tugamagan va aynan o'sha vaqtda rahbar boshqa sinfda.
  Kun oxiridagi bo'sh kataklar va obed hisobga olinmaydi.

**Nega qattiq cheklov emas.** Kunlik kvota (`quotaRankOk` + `balanceOk`)
sinf kunini ketma-ket prefiks qilib to'ldiradi, shuning uchun jadval 100%
chiqqanda katak bo'sh QOLMAYDI — rahbar chiqib ketgan soatda u yerda
albatta boshqa ustozning darsi turadi. Ya'ni qoida ko'p hollarda O'ZIDAN
bajariladi. Buzilish faqat soat tushmay qolganda yoki QO'LDA tahrirdan
keyin paydo bo'ladi. Shuning uchun generatorda faqat ikkita yumshoq
turtki bor ([scheduleGenerator.js](src/utils/scheduleGenerator.js)):

| Joy | Nima qiladi |
|---|---|
| `setSuperviseFlags(req)` | so'rovga `coverCIdxs` / `outCIdxs` belgilarini qo'yadi |
| `req.tier` | «o'rin bosar» darslar 1-pog'onaga ko'tariladi — oddiy darslardan oldin joylanadi |
| `supervisePenalty()` | rahbarning tashqi darsi sinf katagi TO'LA bo'lgan soatga tortiladi (`SUPERVISE_W = 2600`, oynadan yengil, kunlik yuk tengligidan og'ir) |

Mexanizm faqat rahbarning tashqi soati bor sinflarda yoqiladi
(`row.outHours > 0`) — aks holda tartib bekorga buzilmasin.

**Foydalanuvchi nimani ko'radi** ([Schedule.jsx](src/pages/Schedule.jsx)):

- `supervisionCapacityWarnings()` — `riskHours > 0` bo'lsa OGOHLANTIRISH
  (xato emas): ortiqcha soatlar sinf kunini erta tugatish bilan qoplanadi;
- 🧒 qizil quti — `findSupervisionGaps()` topgan HAQIQIY nazoratsiz soatlar.
  `schedule` o'zgarganda qayta hisoblanadi, ya'ni qo'lda tahrirdan keyin ham
  darhol yangilanadi;
- ko'chirish oynasida `superviseMoveWarnings()` ([moveResolver.js](src/utils/moveResolver.js))
  — reja NUSXADA qo'llanib, YANGI nazoratsiz soat paydo bo'lsa ogohlantiradi
  (taqiqlamaydi: direktor bilib turib ko'chirishi mumkin).

⚠️ `homeroom.js` `scheduleGenerator.js` dan HECH NARSA import qilmaydi
(teskari import bor) — `isTeachingSlot`, `slotAllowsClass`, `classHasLunchAt`
va vaqt bandlari mantig'i u yerda ataylab takrorlangan.

### «BOLA QAROVSIZ QOLMASIN» — BUTUN QOIDA FAQAT SUPER ADMIN UCHUN

Qoida (1–4 sinf) faqat super admin jadval tuzganda ishlaydi. Oddiy
foydalanuvchida u butunlay o'chiq: generator turtkisi, sig'im
ogohlantirishi, 🧒 qizil quti, ko'chirishdagi eslatma — hech biri yo'q.
Kalit BITTA joyda — [Schedule.jsx](src/pages/Schedule.jsx) boshida prop
`rawClasses` bo'lib keladi va super admin bo'lmasa har sinfga
`superviseOff: true` qo'yilgan NUSXA `classes` nomi bilan ishlatiladi
(saqlangan ma'lumotga tegmaydi). Shuning uchun **Schedule.jsx ichida
`rawClasses` ni to'g'ridan-to'g'ri ishlatmang**. [Classes.jsx](src/pages/Classes.jsx)
dagi «🧒 Bola nazoratsiz qolmasin» belgisi ham faqat super adminga ko'rinadi.

### «🔍 Analiz» — sinf rahbari tekshiruvi (FAQAT super admin)

«Dars jadvali» asboblar panelidagi **🔍 Analiz** tugmasi
(`currentUser.role === "superadmin"`, tugmadagi son — qarovsiz soatlar)
[HomeroomAnalysisModal.jsx](src/components/HomeroomAnalysisModal.jsx) ni ochadi.
Hisob — [homeroomAnalysis.js](src/utils/homeroomAnalysis.js):

- `analyzeHomeroom(ctx)` — har bir **boshlang'ich sinf (1–4)**, har kun, har
  katak: `HR.HOME` / `COVERED` (rahbar boshqa sinfda, o'rnini boshqa ustoz
  bosgan) / `GAP` (qarovsiz) / `WINDOW` (katak bo'sh, rahbar ham bo'sh) /
  `DONE` / `LUNCH` / `OFF`. Yuqori sinflar umuman ko'rilmaydi.
  `superviseOff` sinflar ko'rsatiladi, lekin jamiga kirmaydi.
- `suggestFix(ctx, gap)` — shu sinfning boshqa ustoz beradigan darsini bo'sh
  katakka ko'chirish. Tekshiruv `checkPlace()` bilan (qo'lda ko'chirish bilan
  AYNI qoida), boshqa kundan olinsa `softWarnings()` ham bo'sh bo'lishi shart.
  Qulflangan va blok (`blockSize > 1`) darslarga TEGILMAYDI; ko'chirish
  maktab bo'yicha YANGI qarovsiz soat yaratsa — rad etiladi.
  **Ustoz almashtirilmaydi** — faqat mavjud dars joyi o'zgaradi.
- `fixAllGaps(ctx)` — «⚡ Hammasini tuzatish»: har qadamdan keyin qayta tahlil.

Uslublar — [homeroomAnalysis.css](src/styles/homeroomAnalysis.css) (`hra-`
prefiksi; asboblar panelidagi `.sch-btn-analiz` ham shu yerda).

Asboblar paneli ikki qator: tepada asosiy amallar (⚡ Avtomatik jadval,
🔍 Analiz, 💾 Saqlash), pastda `.sch-subbar` — `.sch-group` guruhlari
(«Tartib», «Chiqarish», o'ngda Tozalash).

### YARIM KARTA — SOAT EMAS (guruh-hisobli sanoq)

⚠️ **Eng qimmatga tushgan xato shu bo'lgan.** Guruhli dars bitta katakda BIR
NECHTA yozuv bo'lib turadi (2 guruhga bo'lish — ikki ustoz, daraja guruhlari —
har daraja, «bir vaqtda bir nechta fan» — har guruh). Sanoq esa faqat «bu
katakda shu fan bormi?» deb qarardi. Natijada 2-guruh yozuvi tushmay qolsa ham
ekranda **«✅ 100%»** turar, ustozning soati esa jimgina yo'qolardi
(3-V · Ingliz tili: 6 katak bor edi, ikkitasida faqat 1-guruh — Baxorov
Ulug'bekning 2 soati yo'q bo'lgan, hech qanday ogohlantirish chiqmagan).

Endi qoida bitta: **guruh yozuvi yetishmayotgan katak joylashgan soat
hisoblanmaydi.** Mexanizm [Schedule.jsx](src/pages/Schedule.jsx) da:

| Qism | Vazifasi |
|---|---|
| `cardPlanIdx` (useMemo) | sinf+fan → sozlamaga ko'ra katakda NECHTA yozuv bo'lishi kerak (`need`, `groups`) |
| `partCardKey` | karta kaliti — `moveResolver.sameCard` bilan **ayni qoida** |
| `cardsOfClass` / `cardGaps` | katakdagi kartalar va yetishmayotgan guruhlar |
| `countPlacedUnits`, `placedHours`, `fillRemaining.countCS` | yarim kartani SANAMAYDI |
| `findPartialCards` | ekrandagi «🧩 N ta dars YARIM tushgan» ro'yxati |
| `teacherHourRows` | ustoz bo'yicha ikkinchi tekshiruv: **rejada** (`buildTeacherStreams`) ↔ **setkada** (ustoz band bo'lgan kataklar) |

Reja generatordagi TIKLANISH qoidalarini takrorlaydi (takroriy ustozli daraja
tashlanadi, ikkala guruhga bir xil ustoz qo'yilgan «bo'linish» oddiy dars deb
qaraladi) — aks holda generatorning O'Z natijasi «yarim» ko'rinardi.
**Guruhni USTOZ ajratadi:** bir kartada bir ustoz ikki guruhda tura olmaydi.

**Yarim kartani KIM tug'ardi** (hammasi tuzatilgan):

| Manba | Ilgari | Endi |
|---|---|---|
| «＋ Qo'lda dars qo'shish» | HAR DOIM bitta yozuv | `manualGroupInfo()` — karta hamma guruhi bilan (bo'linish, daraja, juftlik) |
| «🔧 Hal qilish» (`planResolutions`) | bitta yozuv, xonasiz | guruhlar bilan; joy HAR BIR guruh ustozi bo'sh bo'lgandagina tanlanadi |
| Kartadagi ✕ (`removeLessonCard`) | kalitda `teacherId` bo'lgani uchun faqat BITTA guruhni o'chirardi | `collectCardEntries` — butun karta |
| Generator: `levelGroupEnabled`, lekin `levelGroupKey` bo'sh | daraja guruhi butunlay e'tiborsiz, dars bitta ustoz bilan joylanardi | kalitsiz guruh ham ishlaydi (kalit faqat sinflarni birga o'qitish uchun) |

**`fillRemaining` ning 0-BOSQICHI — yarim kartani to'g'rilash.** Uch qadam:
1. **joyida to'ldirish** — yetishmagan guruh ustozi (va xonasi) shu soatda bo'sh bo'lsa;
2. **butun kartani ko'chirish** — blok bo'laklari bilan birga; yangi joy
   TOPILGANDAN keyingina eskisi bo'shatiladi (soat yo'qolmaydi);
3. iloji bo'lmasa — **tegilmaydi**: dars o'chirilmaydi, soat «tushmadi» bo'lib
   sanaladi va ekranga chiqadi. Bunday fan `stuckKeys` ga tushadi va quyidagi
   to'ldirgich uni chetlab o'tadi — aks holda o'sha soat IKKINCHI marta, boshqa
   katakka qo'yilib, sinfda ortiqcha dars paydo bo'lardi.

⚠️ Yangi yozuv qo'shganda blok belgilari (`blockSize`/`blockIndex`) AYNAN
ko'chiriladi: generator oddiy darsga ham `blockSize: 1, blockIndex: 0` yozadi,
karta kaliti esa blok indeksini hisobga oladi — qiymat farq qilsa yozuv ayrim
karta bo'lib qolar va katak baribir «yarim» ko'rinardi.

### Ma'lumot xatolaridan tiklanish

Guruhlar AYNI VAQTDA o'qiydi, shuning uchun bitta ustoz yoki bitta xona ikki
guruhga yeta olmaydi. Ilgari bunday yozuv butun darsni yaroqsiz qilardi va
soatlar **jimgina yo'qolardi**. Endi generator tiklanadi:

| Xato | Nima bo'ladi |
|---|---|
| Daraja guruhlarida bir xil ustoz | takroriy daraja tashlanadi (`cleanLevelGroups`) |
| Daraja/guruh/juftlikda bir xil xona | takroriy xona olib tashlanadi, dars xonasiz joylanadi (`dedupeRooms`) |
| `splitEnabled`, lekin 1- va 2-guruhga bir xil ustoz | oddiy (bo'linmagan) dars sifatida joylanadi |
| `levelGroupEnabled`, lekin kalit bo'sh | guruh SAQLANADI, faqat shu sinfga tegishli bo'ladi |

Ma'lumotni baribir to'g'rilash kerak, shuning uchun
[Schedule.jsx](src/pages/Schedule.jsx) `capacityWarnings()` bu holatlarni
ro'yxatga chiqaradi. U yerda «Kelajak soati faqat dushanba, lekin ustoz
dushanbada dam oladi» kabi **mumkin bo'lmagan** talablar ham ko'rsatiladi —
aks holda foydalanuvchi 100% chiqmaganda sababini bilmay qoladi.

**Ustoz va xona bandligi VAQT bo'yicha, slot id bo'yicha emas.** Ikki smena bir xil
soatda o'tishi mumkin (id boshqa, `startTime` bir xil) — shuning uchun bandlik
`slotsOverlap()` bilan aniqlanadigan «vaqt bandi»ga bog'langan (`buildTimeBuckets()`,
[scheduleGenerator.js](src/utils/scheduleGenerator.js)). Generatorda `teacherGrid` va
`roomGrid` indeksi `d * TB + tsBucket[i]`, `buildValidationReport` esa `tSeen`/`rSeen`
ni band bo'yicha yuritadi; [moveResolver.js](src/utils/moveResolver.js) dagi `cellsAt()`
vaqti kesishadigan barcha kataklarni birga o'qiydi. **Sinf** bandligi va ustoz
setkasidagi qulflar (`blockedSlots`) avvalgidek slot bo'yicha qoladi.

### Saqlangan jadvallar

Dars jadvali sahifasidagi «💾 Saqlash» tugmasi joriy jadvalning TO'LIQ nusxasini nom
bilan `savedSchedules` massiviga qo'shadi ([savedSchedules.js](src/utils/savedSchedules.js)
dagi `upsertSaved`). Nusxalar [SavedSchedules.jsx](src/pages/SavedSchedules.jsx)
sahifasida ko'rinadi — u yerdan qayta yuklash (joriy jadval ustiga), nomini
o'zgartirish, Excel'ga chiqarish yoki o'chirish mumkin.

Har bir nusxa butun jadvalni saqlaydi, shuning uchun `MAX_SAVED = 20` cheklovi bor —
aks holda localStorage kvotasi va bulutga ketadigan JSONB blob shishib ketadi.
Saqlash oynasi ([SaveScheduleModal.jsx](src/components/SaveScheduleModal.jsx)) ikkala
sahifada ham bir xil ishlatiladi.

### Ustoz almashtirish (vaqtinchalik / doimiy)

[TeacherReplace.jsx](src/pages/TeacherReplace.jsx) ketgan ustozning darslarini
boshqa ustozga o'tkazadi — jadvalda ([replaceTeacher.js](src/utils/replaceTeacher.js),
bo'sh katak qoldirmaydigan swap usuli) ham, sinf fanlarida
([replaceTeacherSubjects.js](src/utils/replaceTeacherSubjects.js)) ham.

- **Qamrov — (sinf, fan) juftlari**, sinf emas. Sinf fanlaridagi har bir ustoz
  havolasi o'z faniga bog'lanadi (`findTeacherRefs`: `swapTeacherId` →
  `swapSubjectId`, `weekAltTeacherId` → `weekAltSubjectId`, `pairTeacherId` →
  `pairSubjectId`, `pairExtra[i]` → o'z `subjectId`si). Shu tufayli 7-A da
  faqat matematikani ko'chirib, informatikani qoldirish mumkin.
- **Har almashtirish `substitutions` kalitida YOZUV** bo'lib qoladi
  ([teacherSubstitutions.js](src/utils/teacherSubstitutions.js)):
  `scheduled` (sanasi kelmagan) → `active` (vaqtinchalik, amalda) /
  `done` (doimiy) → `reverted`. Yozuvda qaytarish uchun iz saqlanadi:
  `changes` (har dars qayerdan qayerga, swap sherigi bilan) va `csRows`
  (sinf fanlarida qaysi joylar).
- **Qaytarish — teskari amal, nusxani tiklash EMAS.** Oraliqda jadval qo'lda
  tahrirlangan yoki qayta tuzilgan bo'lishi mumkin: swap'lar TESKARI tartibda
  va bir necha o'tishda orqaga almashtiriladi (keyingi swap oldingisining
  katagini band qilgan bo'lishi mumkin), joyida qolganlar yozilgan katagidan,
  topilmaganlar butun jadvaldan (yangi ustoz, fan, sinf) bo'yicha qidirilib
  nomi qaytariladi; sinf fanlarida hali yangi ustoz turgan joylargina eskiga
  qaytadi. Natija `reverted: { movedBack, renamed, missing, conflicts, cs }`.
- **Avtomatik ish — App.jsx dagi `runDueSubstitutions` effekti**: ma'lumot
  yuklanganda, oyna faollashganda va har daqiqada. Sanasi kelganlar
  qo'llanadi, muddati o'tganlar (tugash sanasi KIRADI, ya'ni `endDate < today`)
  qaytariladi. Faqat o'qish holatlarida (`syncPending`, `cloudBlocked`,
  `subBlocked`, `contentLocked`) ISHLAMAYDI — aks holda o'zgarish bulutga
  bormay, keyin bulut nusxasi ostida qolib ketardi. Boshlanishi ham, tugashi
  ham o'tib ketgan rejalashtirilgan yozuv qo'llanmaydi (`skipped`).
- Sanalar lokal `YYYY-MM-DD` satr (`todayISO`), taqqoslash leksikografik.

### Supabase

Klient [supabaseClient.js](src/services/supabaseClient.js) da — URL va **publishable**
anon kalit kodda hardcoded (env fayl yo'q, GitHub Pages statik hosting).
`flowType: 'pkce'` va `detectSessionInUrl: true` — parol tiklash havolasi shularsiz
ishlamaydi.

Jadvallar: `profiles`, `schools`, `school_backups`, `districts`, `schedule_submissions`, `notifications`,
`audit_log`, `district_excel_data`, `standard_hours`.
RPC: `admin_set_subscription`, `admin_set_role`, `admin_set_status`, `admin_create_user`,
`admin_delete_user`, `admin_set_district`, `admin_set_location`, `admin_set_phone`,
`admin_update_profile`, `admin_revoke_subscription`, `clear_password_change_flag`.
Edge Function'lar:
- **`quick-handler`** — admin tomonidan parol tiklash (`RESET_PASSWORD_FN`
  konstantasi authService va districtService'da takrorlangan). Manbasi repoda YO'Q.
- **`schedule-engine`** — jadval tuzish dvigatelining kodini qaytaradi, faqat
  `has_active_sub()` rost bo'lganda (aks holda 402). Manbasi repoda:
  [supabase/functions/schedule-engine/index.ts](supabase/functions/schedule-engine/index.ts);
  dvigatelning o'zi `engine.gen.ts` ga `npm run build:engine` bilan joylanadi
  (base64). Deploy: `supabase functions deploy schedule-engine`.

Xavfsizlik butunlay RLS va `security definer` funksiyalarda — frontend faqat so'rov
yuboradi, ruxsatni server tekshiradi.

### Standart soatlar (superadmin)

Superadmin "Standart soatlar" sahifasida ([StandardHours.jsx](src/pages/StandardHours.jsx))
qaysi sinfda qaysi fan necha soat bo'lishini belgilaydi. Ma'lumot `standard_hours`
jadvalida bitta JSONB qatorda (`id = global`) yotadi va HAMMA foydalanuvchiga o'qish
uchun ochiq (yozish — faqat superadmin, RLS `is_admin()`).
[standardHoursService.js](src/services/standardHoursService.js) uni localStorage'ga
keshlaydi; bulut ochilmasa kesh, u ham bo'lmasa [curriculum.js](src/utils/curriculum.js)
dagi `DEFAULT_CURRICULUM` ishlatiladi. "Sinf fanlari" sahifasidagi "⚡ Standart soatlar"
tugmasi shu rejani qo'llaydi (fan nomi `aliases` orqali solishtiriladi).
Jadval SQL i: [standard_hours_setup.sql](standard_hours_setup.sql) — Supabase SQL
Editor'da bir marta ishga tushiriladi.

⚠️ **RUS VA O'ZBEK SINFLARIDA SOAT AYNAN BIR XIL — TUZILISHI BILAN.**
Ilgari `CURRICULUM_RU` ning `h` qiymatlari `CURRICULUM_UZ` dan QO'LDA
ko'chirilar va «o'zgartirsangiz ikkinchisini ham o'zgartiring» degan
izohga tayanardi. Jonli maktabda ular ajralib ketdi: 3-B (rus) 14 soat,
3-V (o'zbek) 25 soat. Endi rus qatori o'zbek qatoridan AYNI `h`
obyektini oladi (`CURRICULUM_RU = RU_ROWS.map((r, i) => …UZ_ROWS[i].h)`),
ya'ni ajralishi mumkin emas. RU_ROWS dagi `h` faqat zaxira.
**Rus ro'yxatining QATOR TARTIBI o'zbeknikiga mos turishi shart** —
soat shu tartib (va `key`) bo'yicha bog'lanadi.

⚠️ **NOM IKKALA TILDA QIDIRILADI.** Maktabning fanlar ro'yxati aralash
bo'ladi: eMaktabdan import qilinganlari ruscha («Букварь», «Изо»,
«Естественные науки»), qo'lda kiritilganlari o'zbekcha. `buildCurriculumIndex(rows, other)`
endi ikkinchi tildagi nomlarni ham SHU tildagi qatorga bog'laydi, ya'ni
fan qaysi tilda nomlangan bo'lsa ham rejadagi o'z soatini oladi.
O'z tilidagi nom ustun. `key` (o'zbekcha nom) ikki qatorni bog'laydi va
`normalizeCurriculum` / StandardHours `cloneCurriculum` uni SAQLAYDI —
tushirib qoldirilsa juftlik faqat tartibga qolib, tahrirda siljib ketadi.

**Qo'llanganda ustoz ham qo'yiladi — sinf rahbari.** «⚡ Standart soatlar» va
«⚡ Mos fanlar» reja bo'yicha fan+soat yozadi va USTOZNI o'zi tanlaydi
([homeroomSubjects.js](src/utils/homeroomSubjects.js)):

| Qoida | Qaysi sinfda |
|---|---|
| Rejadagi hamma fan sinf rahbariga | 1–4 |
| Chet tili, jismoniy tarbiya, informatika — TEGILMAYDI (mutaxassis ustozniki) | 1–4 |
| «Kelajak soati» sinf rahbariga | 1–11 |

Rahbar `homeroomIdOf()` bilan topiladi (qo'lda belgilangan `headTeacherId` →
boshlang'ich sinf uchun avtomatik aniqlash → eski `headTeacher` MATN maydonini
ustoz ismi bilan solishtirish). **Rahbar topilmasa ustoz bo'sh qoladi** va
ekranda ogohlantirish chiqadi — sinflar ro'yxati rahbarsiz kelsa (yangi maktab)
avval «Sinflar» bo'limida rahbar tanlanadi.

⚠️ Biriktirilgan fan USTOZ KARTOCHKASIGA HAM yoziladi (`teachers[].subjectIds`,
`enableTeacherSubjects()`). Fan qatoridagi ustoz ro'yxati `teachersForSubject()`
bilan filtrlanadi — ustozda o'sha fan yoqilmagan bo'lsa, u ro'yxatda umuman
chiqmaydi va avtomatik qo'yilgan ustoz ekranda BO'SH ko'rinardi. Shu sababli
`ClassSubjects` ga `setTeachers` propi berilgan.

⚠️ «Kelajak soati» tayanch o'quv rejada YO'Q, lekin reja qo'llanganda
`withHomeroomHour()` uni qatorga o'zi qo'shadi (Fanlar bo'limida shunday fan
bo'lsa). Aks holda reja har safar uni o'chirib yuborardi — fan nomi
`isFixedMondaySubject()` bilan tanib olinadi.

⚠️ [supabase_setup.sql](supabase_setup.sql) faqat `profiles` + admin RPC larini qamraydi.
Repoda yana ikkita SQL bor: [standard_hours_setup.sql](standard_hours_setup.sql) va
[school_backups_setup.sql](school_backups_setup.sql) (versiya tarixi).
`schools`, `districts`, `district_excel_data` va tuman modulining migratsiyalari repoda
YO'Q — ular faqat Supabase loyihasida yashaydi. Shu jadvallarga ustun qo'shish kerak
bo'lsa, SQL Dashboard'da qo'lda bajariladi.

**2–4 SINFDA «ALIFBE» EMAS — «O'QISH» / «ЧТЕНИЕ»** (10.11.2026).
[readingMigration.js](src/utils/readingMigration.js) `migrateAlifbeToReading()`
— bir martalik ko'chirish: 2–4 sinflardagi Alifbe (Азбука/Букварь) yozuvi
fan id'si bilan almashadi (o'zbek sinfi → «O'qish», rus → «Чтение»; fan
bo'lmasa yaratiladi), joriy jadval darslari ham, ustoz kartochkasi ham.
App.jsx effekti `settings.migrations.alifbeReading` bayrog'i bilan BIR
MARTA ishlaydi (bayroq bulutga ketadi). «⚡ Standart soatlar» `planForClass`
2–4 sinfda aynan shu nomli fanni ustun qo'yadi (`isReadingName`).
eMaktab: «O'qish» ↔ «Чтение» alohida sinonim; topilmasa qarindosh
`SUBJECT_KIN` («O'qish savodxonligi»/«Грамотность чтения») — ko'prikdagi
`KIN` bilan bir xil.

### Auth va obuna

[authService.js](src/services/authService.js): profil localStorage'da keshlanadi
(`smartjadval_auth_current_user`), shu sababli `getCurrentUser()` va
`checkSubscription()` **sinxron** — sahifalar ularni to'g'ridan-to'g'ri chaqiraveradi.

Kesh eskirishi mumkin: Supabase access token ~1 soatda tugaydi. Shuning uchun har bir
himoyalangan chaqiruvdan oldin `getFreshSession()` ishlatiladi va token `Authorization`
header'ida ANIQ yuboriladi. Yangi admin amali qo'shsangiz — shu naqshni takrorlang.

**Mehmon rejimi (paywall) — UCH QATLAM.** Qulf endi "ustidan qo'yilgan" emas:

1. **Sahifa umuman render qilinmaydi.** `contentLocked` rost bo'lsa `renderPage()`
   CHAQIRILMAYDI — o'rniga 🔒 "Obuna faol emas" paneli chiqadi. Bosiladigan
   narsaning o'zi yo'q, ya'ni qorovulni chetlab o'tishning ma'nosi qolmaydi.
2. **Qulf holati SERVERDAN keladi.** `checkSubscription()` localStorage keshini
   o'qiydi va faqat KO'RSATKICH uchun ishlatiladi (qolgan kunlar, banner matni);
   qulf esa `verifySubscription()` ([authService.js](src/services/authService.js))
   javobiga bog'langan — u `profiles` qatorini har safar Supabase'dan so'raydi
   (mount + oynaga qaytilganda). `sub_status`/`role`/`status` ustunlariga
   foydalanuvchida `grant update` yo'q, demak javobni soxtalashtirib bo'lmaydi.
   **Demo hisobi ham shu javobdan aniqlanadi** (`demo`) — aks holda keshdagi
   email'ni `demo@smartjadval.uz` ga almashtirib qulf ochilardi (demo ozod).
   Server javob bermasa (`null`) keshga qaytiladi, lekin bunda bulut ham
   ishlamayapti — `cloudBlocked` tahrirlashni baribir to'sadi.
3. **Bulutning "yozishga ruxsat yo'q" javobi ham qulflaydi.** `syncState === "denied"`
   (RLS 42501) `contentLocked` ga kiradi: profil so'rovini brauzerda to'sib qo'yish
   mumkin, serverning yozishni rad etishini esa — yo'q.

Bulardan tashqari `<main>` ustida `onClickCapture`/`onFocusCapture` qorovuli
saqlanib qoldi (bulut qulfi va oraliq holatlar uchun) va `PaywallModal` ochadi.

⚠️ **Qulfdan ozod element ATRIBUT bilan belgilanmaydi.** Ilgari `data-pw-allow` /
`data-sync-allow` atributlari ishlatilar va `el.closest()` bilan qidirilardi —
brauzer konsolida bitta qator butun qulfni ochib yuborardi:
`document.body.setAttribute('data-pw-allow','true')` (BODY har bir elementning
ajdodi). Endi ruxsat DOM da ko'rinmaydi: element `ref={allowRef}` (ikkala qulf)
yoki `ref={pwAllowRef}` oladi, havola App.jsx dagi `allowNodes` WeakSet lariga
tushadi, `allowedWithin()` esa ajdodlar zanjirini shu to'plamlar bo'yicha
tekshiradi. To'plam komponent yopilmasida — konsoldan unga yozib bo'lmaydi.

**Baribir bu FAQAT UI to'sig'i.** Haqiqiy himoya server tomonda:
[subscription_rls_setup.sql](subscription_rls_setup.sql) dagi `has_active_sub()`
obunasiz foydalanuvchiga `schools` va `school_backups` ga yozishga ruxsat
bermaydi (o'qish ochiq — mehmon o'z jadvalini ko'radi), `profiles` da esa
`sub_status`/`role`/`status` ustunlariga `grant update` YO'Q. cloudSync 42501
xatosini `denied` holatiga aylantiradi va "Obuna faol emas" banneri chiqadi.
Ya'ni konsolda qulfni ochgan odam ham ma'lumotini bulutga saqlay olmaydi.

### Excel import/export

`xlsx` (oddiy) va `xlsx-js-style` (rangli) — [excelUtils.js](src/utils/excelUtils.js)
dagi `loadXLSX()` / `loadStyledXLSX()` orqali olinadi (uslubli kutubxona dinamik import,
o'rnatilmagan bo'lsa faqat rangli eksport ishlamaydi).
Eksport modullari: `coloredScheduleExport` (rangli dars jadvali), `hourGridExport`
(soat setkasi), `analysisExport` (tahlil), `teacherGridExport` (ustozlar setkasi,
pastga qarang), `districtExcelService` (tuman moduli).

**USTOZLAR SETKASI** ([teacherGridExport.js](src/utils/teacherGridExport.js)) —
`exportTeacherGrids()`. Ikki joydan chaqiriladi: «Dars jadvali → Ustoz setkasi»
sarlavhasidagi «📥 Bu ustoz» / «📚 Barcha ustozlar» tugmalari
([TeacherGrid.jsx](src/components/TeacherGrid.jsx)) va Excel bo'limidagi
«Ustozlar setkasi» kartasi ([ImportExport.jsx](src/pages/ImportExport.jsx)).

`teacherId` berilsa — bitta varaq; berilmasa uchta qatlam:

| Varaq | Nima uchun |
|---|---|
| `📋 Ustozlar` | ro'yxat: fanlari, kun bo'yicha soat, jami. Ism — o'z varag'iga **ichki havola** |
| `🔎 Barcha darslar` | yassi ro'yxat + **avtofiltr**: ustoz «Ustoz» ustunidan o'zini belgilaydi |
| har ustozga bitta varaq | haftalik setka (kunlar ustun, fan rangida) + «JAMI» qatori + reja/joylashgan jadvali |

⚠️ **Ochiluvchi ro'yxat (data validation) ISHLATILMAYDI** — `xlsx-js-style`
yozuvchisida bunday kod umuman yo'q, sozlama jimgina yo'qolib ketardi. Ustozni
tanlash uchun varaq yorliqlari, ichki havolalar va avtofiltr ishlatiladi
(uchalasi ham yoziladi — Node'da tekshirilgan).

⚠️ Ustozning REJASI ([teacherAssignments.js](src/utils/teacherAssignments.js) dagi
`teacherAssignments()`) — **yagona manba**: ekrandagi yon panel ham, Excel ham
shundan oladi. Ilgari bu mantiq TeacherGrid.jsx ichida edi; nusxa ko'chirilsa
soat hisobi ikki joyda ajralib ketardi. Ustozning tayyor setkadagi darsi esa
`teacherIdsOf` + `sameCard` ([moveResolver.js](src/utils/moveResolver.js)) bilan
aniqlanadi — ekrandagi setka bilan AYNI qoida.

### eMaktab (kundalik.com) ga ko'chirish

Tayyor jadvalni eMaktab «Darslar jadvali sxemasi» setkasiga o'tkazish.

**NEGA BIR TUGMA EMAS:** eMaktab sessiyasi cookie bilan qulflangan va
`schools.emaktab.uz` — BOSHQA DOMEN. `smartjadval.uz` dan u yerga so'rov
yuborib bo'lmaydi (CORS). Shuning uchun ko'chirish IKKI BO'LAKKA ajratilgan:

| Qayerda ishlaydi | Fayl | Vazifasi |
|---|---|---|
| smartjadval.uz | [emaktabExport.js](src/utils/emaktabExport.js) | jadvaldan JSON paket yasaydi |
| smartjadval.uz | [EmaktabExport.jsx](src/pages/EmaktabExport.jsx) | sinf tanlash, nusxa olish, ko'rsatma. Ikki usul: «Tampermonkey» (skript `.user.js` havolasi orqali o'rnatiladi, jadval JSON fayl bo'lib yuklanadi) va «Console» («⚡ Hammasi birga»). Tanlov `localStorage` `sj_emk_usul` da |
| schools.emaktab.uz | [emaktab-bridge.user.js](public/emaktab-bridge.user.js) | setkani to'ldiradi |
| ikkalasida | [emaktabNames.js](src/utils/emaktabNames.js) | nom moslashtirish |

⚠️ **Nom moslashtirish mantiqi IKKI JOYDA yashaydi** — `emaktabNames.js` va
ko'prik skriptining ichidagi nusxasi. Skript boshqa domenda mustaqil ishlaydi,
shuning uchun import qila olmaydi. Bittasi o'zgarsa — ikkinchisi ham.

Nomlar hech qachon XOM MATN bo'yicha taqqoslanmaydi:
- sinf — `classKey()`: "3-B" = "3-Б" = "3 б" = `3b` (kirill→lotin, apostrof tashlanadi).
  ⚠️ **Harf qismi BIR NECHTA so'z bo'lishi mumkin:** eMaktabda «2 A O» va «2A» —
  ikkita BOSHQA sinf. Ilgari faqat birinchi harf olinar, ikkalasi ham `2a`
  berar va sinflar to'qnashib biri yo'qolardi (43 sinfdan 41 tasi qolgan).
  Endi qisqa (≤3 harfli) so'zlar ketma-ket yig'iladi, «sinf»/«(rus)» kabi
  qo'shimchada to'xtaladi. Sinf topilmasa jurnalga shu darajadagi eMaktab
  nomlari chiqadi — mos keladigani darhol ko'rinsin;
- ustoz — `sameTeacher()`: "Munavvarov A.M." = "Munavvarov Akmal Murodovich"
  (familiya + bosh harflar kaliti). Faqat familiya bo'yicha moslik esa
  BITTA nomzod qolgandagina qabul qilinadi — aks holda ustoz almashib ketadi;
- fan — `SUBJECT_SYNONYMS`: "Rus tili" ↔ "Русский язык". Ro'yxat QO'LDA tuzilgan:
  `STANDARD_SUBJECTS` (51 ta) va `STANDARD_SUBJECTS_RU` (50 ta) indeks bo'yicha
  mos EMAS, avtomatik juftlash noto'g'ri natija beradi.

⚠️ **`normKey()` KIRILLNI LOTINGA O'GIRADI, ya'ni «Математика» va «Matematika»
BIR XIL kalit beradi.** eMaktab ro'yxatida ikkalasi ham turadi (rus va o'zbek
sinflari uchun), shuning uchun faqat kalit bo'yicha tanlash birinchi
uchraganini oladi — rus sinfiga lotincha fan tushadi. Undan keyin ustoz
ro'yxati ham NOTO'G'RI fan bo'yicha (`tlfe`) so'raladi va «ustoz topilmadi»
deb chiqadi: bitta xato ikkitasini tug'adi. Shu sababli `bestMatch()` bir xil
kalitli nomzodlar orasidan `scriptOf()` bo'yicha nishon bilan AYNI yozuvdagisini
tanlaydi (jonli maktabda aniqlangan, 18.09.2026).

**JSON shakli — ko'prik bilan SHARTNOMA.** `EMAKTAB_FORMAT_VERSION` (hozir 1)
ikkala tomonda tekshiriladi. Maydon nomini o'zgartirsangiz versiyani oshiring,
aks holda eski skript yangi faylni jimgina noto'g'ri o'qiydi.

**Ko'prik skripti bitta manbadan yuradi:** sahifa uni `public/` dan `fetch`
qilib oladi (`import.meta.env.BASE_URL`), ya'ni skript matni React kodiga
ko'chirilmaydi. «⚡ Hammasi birga» tugmasi `window.__SJ_JADVAL__ = {...}` +
skriptni bitta matnga qo'shadi — Console'ga bir marta qo'yiladi.

**NASHR ETISH — FAQAT ALOHIDA TUGMA VA TASDIQ BILAN** (v1.18.0, 10.11.2026,
foydalanuvchi so'rovi bilan). Joylashtirish hech qachon o'zi nashr qilmaydi.
«📢 Nashr etish» (4-qadam yoki toolbar) → tasdiq oynasi (chorak, sxema,
haftalar, sinflar; «🧪 Avval 1 sinfda») → `sinfNashr()` (5G-QISM). Drayver
YASHIRIN IFRAME'da qo'lda ketma-ketlikni takrorlaydi: sxema `view=edit` →
«Nashr etish» havolasi → tasdiq oynasidagi «Nashr etish» → nashr sahifasi
(chorak yorlig'i, «hammasi» + hafta belgilari, `haftaRaqami()` tik «h a f t a N»
yozuvidan) → pastdagi «Nashr etish». Nashr endpointi hali «🔍 O'rganish» bilan
yozib olinmagan — shuning uchun fetch emas, iframe. 3 ta parallel; dastlabki
sinflarda birortasi o'tmasa to'xtaydi. Jonli maktabda HALI SINALMAGAN.

**eMAKTAB API'SI — «🔍 O'rganish» yozuvidan aniqlangan (18.09.2026, jonli
maktabda).** Ko'prik endi DOM bo'ylab tugma bosib yurmaydi, sahifaning O'Z
so'rovlarini yuboradi (`API` obyekti, skriptning 5-QISMI):

| So'rov | Beradi |
|---|---|
| `GET /v2/AjaxPages/scheduleitemnew?schedule=&day=&lesson=&subject=` | «Yangi dars» formasi HTML: `__RequestVerificationToken`, `#subject` (fan id'lari), `#subgroup` (guruhlar) |
| `POST /v2/ajax?xss=&a=tlfe&sid=` · tana `subid=<fanId>` | shu fanni o'qitadigan ustozlar `[{pid, pn}]` |
| `POST /v2/ajax?xss=&a=plfe&sid=` · tana `subject=<fanId>` | xonalar (sinov maktabida bo'sh qaytdi) |
| `POST /v2/ajax?xss=&a=createScheduleItem&schedule=&__RequestVerificationToken=&day=&lesson=&subject=&subgroup=&teacher=&place=` | **darsni yaratadi** → `{"id","sn","idt"}` |

- Parametrlar QUERY STRING da (tlfe/plfe bundan mustasno — ular tanada).
  Sessiya cookie bilan, ya'ni `credentials: "same-origin"` SHART.
- `xss` — sessiya tokeni, sahifa HTML'idan regex bilan olinadi;
  `schedule`/`group`/`school` — URL parametrlaridan.
- **Muvaffaqiyat mezoni — javobda `id` borligi.** Xato HTML yoki oddiy matn
  bilan qaytadi, u teglardan tozalanib jurnalga chiqadi.
- Fan bo'yicha ro'yxatlar KESHLANADI (`fanKesh`) — busiz har dars uchun
  3 ta ortiqcha so'rov ketardi.
- ⚠️ **`scheduleitemnew` FAQAT BO'SH KATAK uchun to'liq forma qaytaradi.**
  Band katakda u «Jadvalning ushbu katagida boshqa darsni yaratib bo'lmadi»
  degan xato formasini beradi — ichida `__RequestVerificationToken` BOR,
  lekin bironta `<select>` yo'q. Ya'ni tokenning borligi forma to'liq
  degani EMAS. Shuning uchun `boshKatak()` setkadan bo'sh katak topadi va
  ro'yxatlarni o'shanda so'raydi (setka bo'lmasa kun/soat juftliklarini
  ketma-ket sinaydi). Ilgari forma doim `day=1&lesson=1` uchun so'ralar
  va o'sha katak band bo'lsa API umuman ulanmasdi.
- `#teacher` va `#place` xom HTML da BO'SH — ularni sahifaning o'z JS'i
  fan tanlanganda `tlfe`/`plfe` bilan to'ldiradi. Shuning uchun ko'prik
  ham ustozlarni formadan emas, to'g'ridan-to'g'ri `tlfe` dan oladi.
- **Katak manzili:** setkadagi har bir katakda `id="d<kun>_<soat>"` —
  kun `1` = Dushanba … `6` = Shanba, `0` = Yakshanba (JS `getDay()` bilan
  bir xil), soat = qator raqami. Bizning `kun` ham 1 = Dushanba, mos tushadi.
  `cellAt()` shu id ni ishlatadi; sarlavha bo'yicha ustun indeksi — zaxira
  (katakka dars tushganda `colspan` indeksni surib yuborardi).

⚠️ **API rejimida setka DOM'i yangilanmaydi** — sahifa o'zi so'rov
yubormagani uchun kataklar bo'sh ko'rinaveradi. Shuning uchun joylangan
katak vaqtincha yashil bo'yaladi va oxirida «F5 bosing» deb yoziladi.
Shu sababli «band katakni o'tkazib yuborish» tekshiruvi faqat OLDINDAN
turgan darsni ushlaydi — ayni yurishda qo'yilganlari halaqit bermaydi,
ya'ni guruhli darslar (bitta katakda bir nechta yozuv) ishlayveradi.

**Zaxira DOM drayveri saqlanib qoldi** (6-QISM): API ulanmasa
(`API.init()` xato bersa) `run()` avtomatik o'sha yo'lga o'tadi.
«🔍 O'rganish» rejimi ham qoldi — eMaktab so'rov shaklini o'zgartirsa,
bitta darsni qo'lda qo'shib yangi yozuvni olish mumkin.

#### TESKARI YO'NALISH: eMaktab → Smartjadval (id bilan bog'lash)

Nom bo'yicha taqqoslash printsipial ravishda ishonchsiz. To'liq yechim —
ma'lumotni eMaktab'dan OLIB KELISH va har yozuvga `emaktabId` yozish:

| Bosqich | Qayerda |
|---|---|
| Yig'ish (sinf, fan, ustoz, xona) | ko'prikdagi `collectSchoolData()` (5B-QISM) → JSON fayl |
| Birlashtirish | [emaktabImport.js](src/utils/emaktabImport.js) `mergeEmaktabData()` |
| UI | «eMaktab» sahifasidagi «📥 Ma'lumot faylini yuklash» |
| Ishlatish | eksport paketining `emaktab` xaritasi → ko'prikdagi `byId()` |

- **Ustozlar FAN BO'YICHA yig'iladi** (`tlfe` har bir fan uchun) — natijada
  `teachers[].emaktabSubjectIds` da eMaktab RUXSAT bergan fanlar turadi.
  eMaktab boshqa fanga ustozni qabul qilmaydi, shuning uchun bu cheklov
  jadval TUZAYOTGANDA ko'rinishi kerak, yuklashda emas.
- `subjectIds` **birlashtiriladi, almashtirilmaydi** — maktab qo'lda
  kiritgan fan jimgina yo'qolmasin. Ortiqchasi hisobotda ogohlantirish
  bo'lib chiqadi.
- Id barqaror: `emk_<tur>_<emaktabId>` — qayta import yangi yozuv
  yaratmaydi, mavjudini topadi.
- **Hech narsa o'chirilmaydi.** Import faqat qo'shadi va to'ldiradi.
- **Fan nomi AYNAN mos kelmasa ham bog'lanadi** — lekin faqat sinonim yoki
  qisqartma (`abbrevMatch`) bo'lsa VA ikki tomonlama (Smartjadval fani ham
  eMaktab ro'yxatidan qaytib shu yozuvni tanlasa). Oddiy ichma-ich moslik
  («Informatika» ⊂ «Informatika va axborot texnologiyalari») bog'lamaydi —
  ular boshqa fan bo'lishi mumkin. Eksport ham (`buildEmaktabPayload`) shu
  qoida bilan id'siz fanga eMaktab'dan kelgan nusxasining id'sini beradi
  (import allaqachon ikkita alohida fan yaratib qo'ygan bo'lsa). Sabab:
  28.09.2026 jonli maktabda «Informatika va axborot texnologiyalari» 5
  sinfda «mos nom topilmadi» bo'lib tushmadi, jurnal esa eMaktab uni
  QANDAY ataganini aytmasdi — endi ko'prik xatoda o'xshash nomlarni sanaydi
  (`topilmadiSabab`) va «Nom mosligi» uchun tayyor qatorni beradi.
- Paket versiyasi `2` ga ko'tarildi (`emaktab` xaritasi qo'shilgani uchun);
  ko'prik 1 va 2 ni ham qabul qiladi — eski faylda oddiygina nom bo'yicha
  moslashtirish ishlaydi.

⚠️ **Dars vaqtlari (qo'ng'iroqlar) hali yig'ilmaydi** — endpointi
aniqlanmagan. Maktab ularni Smartjadval'da o'zi kiritadi.

**JONLI MAKTABDA O'LCHANDI (18.09.2026, 43 sinf / 66 fan / 76 ustoz):**

⚠️ **`tlfe` ning fan biriktiruvi KO'PINCHA MA'LUMOT EMAS.** O'sha maktabda
HAR BIR fan uchun 76 ustozning HAMMASI qaytdi, bitta ustoz esa 66 fanning
hammasiga «biriktirilgan» edi. Ya'ni maktab biriktiruvni cheklamagan.
Shuning uchun `mergeEmaktabData()` ro'yxatni faqat **TANLOVCHAN** bo'lganda
(`< jamiFan × 0.5`) `subjectIds` ga yozadi; aks holda tegmaydi va hisobotda
aytadi. Busiz har bir ustoz 66 fan beradigan bo'lib ko'rinar va «Sinf
fanlari» dagi filtr butunlay buzilardi. **«eMaktab ruxsat bermagan» degan
xulosani cheklanmagan ro'yxatdan CHIQARMANG.**

⚠️ **eMaktab JSON'ida ismlar qayta-qayta HTML-kodlangan** —
`"Inomjonov Ortiqjon Iqboljon o&amp;amp;#39;g&amp;amp;#39;li"`. Bitta
o'tishda yechilmaydi, ko'prikdagi `unesc()` o'zgarish to'xtagunicha
takrorlaydi. Ba'zi ismlar eMaktabning o'zida KESILIB ham qolgan
(`…o&amp;amp;amp;am`) — buni tuzatib bo'lmaydi.

⚠️ **Fan nomlari eMaktab'da ~20 belgiga kesiladi**: «Iqtisodiy bilim asos»,
«Dav-t va huquq asos.», «Ментальная арифметик». Smartjadval'dagi to'liq nom
bilan aniq moslik bermaydi — bu ham id bo'yicha bog'lashning foydasini
ko'rsatadi. Ro'yxatda takroriy/xato yozuvlar ham uchraydi
(«Классный час» va «классый час»).

### O'quvchilar sinxroni: Turon → eMaktab (alohida skript)

[emaktab-oquvchilar.user.js](public/emaktab-oquvchilar.user.js) — dars jadvali
ko'prigidan **ALOHIDA** skript, unga ulanmagan. Foydalanuvchi qo'llanmasi:
[OQUVCHILAR_QOLLANMA.md](OQUVCHILAR_QOLLANMA.md).

Vazifasi: Turon bazasi (maktabning o'z CRM'i, `*.xususiy-maktab.uz`, 4 filial)
ro'yxatini eMaktab o'quvchilari bilan solishtirib qo'shish / ko'chirish / chiqarish.

**IKKI SAYTDA ishlaydi, `EMAKTAB_REJIM` bilan ajratiladi:**
- Turon `…/head-office/students` — `turonPanel()` (9A-QISM): jadvalni
  `turonJadval()` bilan o'qiydi (ustunlar sarlavhadan `ustunTani()`,
  katak MATN TUGUNLARIGA bo'linadi — «O'QUVCHI» katagida avatar, F.I.O,
  kod, filial nishoni aralash), `page=N` bilan hamma sahifani fetch qiladi,
  har ochilgan sahifani MutationObserver bilan o'zi yig'adi (localStorage
  `sj_oq_turon_yigim_v1`).
  ⚠️ **Turon kodi (STD-2026-NNN) FILIAL ICHIDA yagona, maktab bo'yicha
  EMAS** (21.09.2026): har filial o'z sanog'ini 1 dan yuritadi. Kalit faqat
  kod bo'lganida 2771 dan 1169 qolgan (= kodlar soni), kichik filiallar
  deyarli yo'qolgan. `qatorKaliti()` = filial + kod. Yig'im kaliti
  `sj_oq_turon_yigim_v2` ga ko'tarildi — v1 ustma-ust yozilgan edi.
  Tartib esa barqaror chiqdi; shunga qaramay `turonHammaSahifa()`
  ehtiyot uchun usullarni ketma-ket sinaydi:
  barqarorlik tekshiruvi (1-sahifa ikki marta) → tartib parametri
  (`TARTIB_PARAMLARI`) → sahifa hajmi (`HAJM_NOMLARI`) → sahifadagi sinf
  `<select>` bo'yicha filtr → qayta o'tish (8 martagacha). Qaysi usul
  ishlagani jurnalga yoziladi; hech biri ishlamasa «🧾 Tashxis»
  (`turonTashxis()`) sahifa tuzilishini faylga beradi. Uzatmada
  `faol` soni ham ketadi — eMaktab paneli ro'yxat kam bo'lsa
  CHIQARISHni rad etadi (aks holda yig'ilmagan bola «Turonda yo'q» deb
  chiqarilardi).
- eMaktab `…/v2/admin/persons/*` — solishtirish paneli (9-QISM).
- ⚠️ **Domenlararo uzatish — `GM_setValue`/`GM_getValue`** (`@grant`).
  localStorage domenga bog'liq, shuning uchun ishlamaydi. Console rejimida
  GM yo'q — JSON fayl orqali. `@grant` borligi uchun skript Tampermonkey
  qumlog'ida yuradi: sahifaning fetch/XHR'ini ushlash va `__SJ_OQUVCHI__`
  bayrog'i uchun `W = unsafeWindow` ishlatiladi, `window` EMAS.

- **Sinf kaliti = daraja + harf + filial harfi.** Furqat — qo'shimchasiz
  («4 A» → `4a`), Oltiariq `O`, Qo'qon `Q`, Yaypan `Y` («4 A O» → `4ao`).
  eMaktab tomonida `classKey()` qisqa so'zlarni ketma-ket yig'gani uchun bu
  o'z-o'zidan chiqadi. Filial harflari va qo'lda sinf mosligi panelda,
  localStorage'da (`sj_oq_filial_v1`, `sj_oq_sinf_v1`).
- **Yo'nalish nomi sinf EMAS.** Turonda yuqori sinflar «8-Ijtimoiy»,
  «Ijtimoiy1», «Aniq 1» (yonida «8-sinf») — eMaktabda esa «8 A», «8 B».
  `turonSinf()` bunday nomdan faqat RAQAMNI oladi va `naqsh` qaytaradi:
  shu filialdagi shu raqamli hamma sinf nomzod. Bola ulardan birida tursa
  «mos» (tegilmaydi), yangi bo'lsa eng kam o'quvchili sinfga (`engKam`).
  Furqat naqshi boshqa filial qo'shimchasi bilan tugagan kalitlarni
  (`istisno`) chiqarib tashlaydi — «8 A O» Furqatning 8-sinfi emas.
- **Ism mosligi** `ismKalit()`: to'liq → so'zlar tartibsiz → familiya+ism
  (faqat sinf ham teng bo'lsa). «o'g'li/qizi» tashlanadi. Qo'shish va
  chiqarish ro'yxatida familiya+ism bir xil bo'lsa — «shubhali», avtomatik
  BAJARILMAYDI (yozilish farqi tufayli bola o'chirilib nusxasi yaratilmasin).
- **eMaktab ro'yxati** `/v2/admin/persons/default?…&group=students&page=N`
  sahifalarini o'qiydi. Asosiy jadval SARLAVHA bo'yicha topiladi (FISH ·
  Lavozim · Sinf); **sinfsiz o'quvchilar ham olinadi** (21.09.2026 da 74
  tasi tashlab ketilib, 1302 dan 1228 chiqqan — ular Turondagi ismi
  bilan NUSXA bo'lib qo'shilardi). «Odamlar topildi: N» bilan
  solishtiriladi — kam chiqsa chiqarish xavfli.
- **Sinflar «Sinflar» sahifasidan** (`emaktabSinflari()`,
  `/v2/schedules/?school=`, `group=` havolalari — ko'prikdagi
  `sinfGuruhlari()` bilan bir xil manba). O'quvchilar ro'yxatidan yig'ilsa
  BO'SH sinf ko'rinmaydi va yangi ochilgan «8 A O» «ochilmagan» deb
  chiqadi (21.09.2026). Sahifa ochilmasa o'quvchilardagi sinflar qoladi.
- **Ism mosligi 4-qoida:** familiya+ism ikkala ro'yxatda ham YAGONA bo'lsa
  — sinf va sharifdan qat'i nazar bitta odam (eMaktabda sharifsiz yozilgan
  25 «shubhali» shu edi). `ismKalit()` da x→h va -ovich/-ovna tashlanadi.
- Jurnalga «eMaktabda bor, Turonda mos sinfi yo'q» ro'yxati chiqadi
  («1 I», «1 G», «1 J» — ehtimol boshqa filial sinfi harfsiz ochilgan;
  eMaktabda nomini «1 I Q» qilish kerak, skript o'zi taxmin qilmaydi).
- **«Shaxsni yaratish» — BIR NECHA BOSQICHLI USTA** (`/v2/admin/persons/new`,
  21.09.2026): 1-bosqichda faqat yashirin `tab`/`studyYear`/`who`, `source`
  radio va `save1` — ism yo'q. `yaratOdam()` 4 bosqichgacha yuradi: oraliq
  bosqichda «yangi» radio tanlanib yuboriladi (navigatsiya), asosiy
  (familiya/ism bor) bosqich to'ldiriladi, keyin sinf bosqichi bo'lsa
  o'tiladi. SINOVda oraliq bosqich BIR marta yuboriladi (2-bosqich
  maydonlarini ko'rish uchun), asosiy forma hech qachon yuborilmaydi.
- eMaktab ro'yxatida ismi HAVOLASIZ 72 o'quvchi bor edi (hisobi
  faollashmagan) — endi matndan o'qiladi (`qatorlarniOqi`), aks holda
  Turondagi ismi bilan nusxa qo'shilardi. Ularning `tahrir` havolasi
  bo'lmasa ko'chirish/chiqarish qilinmaydi.
- **Yaratish 2-bosqich maydonlari (jonli, 21.09.2026):** `who` radio×3
  (xodim / o'quvchi / ota-ona — «quvchi» yorlig'i tanlanadi), `studyYear`
  select (joriy o'quv yili), `group` select — **BO'SH keladi** (sahifada
  JS to'ldiradi), shuning uchun sinf ID'si «Sinflar» sahifasidan
  (`t._sinfId`, `r.sinfIdlari`) to'g'ridan-to'g'ri yuboriladi;
  `membershipdatestartclass0` / `membershipdatestartschool` → qabul sanasi
  (nomida «class» bor, lekin SANA — `maydonTuri` da qabul sinfdan oldin
  tekshiriladi); `eduorderdatebox` → sana (dd/mm/yyyy), `eduOrderType` →
  faqat «Boshqa buyruq» (399); **`eduOrderNumber` MAJBURIY** — server
  «Buyruqning raqamini ko‘rsating» bilan rad etdi (22.09.2026, 🚀 real
  yurishda 2 bola). Ilgari maydon tanilmay tashlab ketilardi; v0.7.5 dan
  `maydonTuri` → "raqam" (sana qoidasidan oldin, chunki yorlig'ida
  «sanadan» bor) va «1» yoziladi (ko'chirish ustasidagi kabi);
  `nlast/nfirst/nmiddle/birthday/sex(male|female)`; `pinfl`,
  `personalNumber` bo'sh qoldiriladi; **3-bosqich — TASDIQLASH** (22.09.2026
  da ko'rildi): save2 qabul qilinsa server hamma maydonni YASHIRIN holda
  (nlast:hidden, group:hidden, eduOrderNumber:hidden, doublePersonId,
  DodGroup*, …) va `back3`/`save3`/`save4` tugmalari bilan qaytaradi —
  bu rad etish emas; v0.7.6 dan `yaratishTasdiqi()` uni taniydi va `save3`
  bilan yuboradi. **Tasdiqlangan (22.09.2026, v0.7.9 bilan 3 ta 2-talik
  sinov: 4 qo'shish + 2 ko'chirish, 0 xato — uchala drayver ishlaydi):**
  back3=«Orqaga», save3=«Yaratish», save4=«yana yaratish va qo‘shish»;
  natija `…/persons/person?person=<id>&school=…&retgroup=<sinfId>&message=created`,
  h1 «Yangi shaxs yaratildi». «Forma qayta chiqdi» faqat nlast
  KO'RINADIGAN bo'lsa (`korinadiganNlast`). v0.7.7: `bajar()` sessiya
  xatosida (so'rov ketmadi / Failed to fetch) darhol to'xtab F5 so'raydi —
  aks holda qolgan ~1900 bola birma-bir xato bilan o'tardi. `parent*` — ota-ona
  bo'limi, TEGILMAYDI. Submit tugmalari: `setSkipCreatingByPinfl` (birinchi!)
  va `save2` — `formaYig()` save/saqla nomlisini tanlaydi. Javobda `nlast`
  qayta chiqsa — saqlanmagan (xato yoki `showDoublePersonPopup`).
- **Shaxs sahifasi bo'limlari** (21.09.2026): `/v2/admin/persons/person?
  person=<id>&school=<id>&view=<bo'lim>` — review · personal (tahrir:
  nlast/nfirst/nmiddle/sex/birthday/…/save, **sinf YO'Q**) · achievements ·
  migration · orders · attendance · parents. `shaxsUrl(e, view)` qatordagi
  havoladan `view` ni almashtirib beradi. **Amal havolalari `view=review`
  sahifasining o'ng menyusida** (22.09.2026 skrinshot): «Tahrirlash»,
  «Boshqa sinfga ko‘chirish» (→ move ustasi), «maktabdan chiqarish»,
  «Shaxsni o‘chirib tashlash» (→ `/v2/admin/persons/delete?person=…` —
  «Ha, o‘chirib tashlang!» / «Yo‘q»; baholari bilan BUTUNLAY o'chiradi,
  skript ISHLATMAYDI). v0.7.8 `chiqarOdam` review sahifasidan «maktabdan
  chiqarish» havolasini oladi (delete'ga olib borsa bajarmaydi), formani
  umumiy qoida bilan to'ldiradi (sana bugun, «Boshqa buyruq», № 1, radio
  Haqiqiy), tasdiq bosqichi bo'lsa yuboradi. **Chiqarish formasi
  (22.09.2026 da haqiqiy yurishda o'qildi, 2 bola chiqarildi):**
  `/v2/admin/persons/dismiss?person=…&school=…&searchParams=…&retgroup=0` —
  `what` radio Valid/Error, `membershipdate` (dd/mm/yyyy), `dismReason`,
  `comment`, `eduOrderNumber`, `eduorderdatebox` (dd/mm/yyyy),
  `eduOrderType` (305 «Ta'lim muassasasini bitirish…», … «Boshqa buyruq»),
  `docType` (201 «O‘rta umumiy ta'lim attestati»), `docSeries`, `docNumber`,
  `documentdatebox`, `docRegNumber`, `docLedgerEntryNumber`; 2-bosqich —
  hamma maydon yashirin + `back`/`confirmed`; natija
  `…/persons/default?school=…&message=dismissed`, «Shaxs maktabdan
  muvaffaqiyatli chiqarildi». ⚠️ v0.7.8 birinchi yurishda umumiy qoida
  bilan `eduOrderType`=305 va hujjat maydonlariga «1»/sana yozib yuborgan
  (Dilmurodov Azizbek, Sharofiddinov Dadajon — Buyruqlar bo'limida qo'lda
  tuzatish kerak). v0.7.9 dan nom bo'yicha qat'iy: `eduOrderType` faqat
  «Boshqa buyruq» (bo'lmasa yuborilmaydi), `HUJJAT_RE` maydonlari BO'SH,
  `dismReason`/`comment` sahifa bergani. Migratsiya sahifasida amal havolasi YO'Q;
  ⚠️ **migratsiya sahifasida FORMA YO'Q** (22.09.2026 SINOV): faqat logout
  formalari, havolalar `/v2/AjaxPages/MembershipDateEdit?school=…&group=…
  &memberSchool=…&memberGroup=…&datetype=1` (sana tahriri, JS oyna) va
  `/v2/class?class=<id>`. Demak o'tkazish/chiqarish ham `AjaxPages/…` JS
  oynasi orqali — `sahifaTashxisi()` endi `onclick` elementlarini va HTML
  ichidagi barcha `AjaxPages/…` manzillarini chiqaradi, sayt menyusi
  havolalari filtrlangan (ilgari 40 ta havola limiti menyu bilan to'lardi).
  `kochirOdam` nomzod manzillarni (havola + onclick + AjaxPages) ochib
  sinf ro'yxatli forma qidiradi, SINOVda har birining ichini ham yozadi.
  **22.09.2026 tasdiqlandi: shaxs sahifasining 7 bo'limida ham o'tkazish
  yo'q** (personal — faqat FIO/jins/sana; orders — buyruqlar jadvali
  `editdate<id>`/`addNumber`/`adddate`/`addType`/`addBelonging`;
  migration — faqat `MembershipDateEdit` (datetype=1 boshlanish, 2 tugash,
  forma `membershipdatefrom`) va sinf havolasi `/v2/class?class=<id>`).
  Sinf sahifasida ham yo'q: `/v2/class?class=<id>` → «Odamlar»
  `&view=members` → `&group=students|active|archive|staff|parents`, qatorda
  faqat «Tahrirlash»; «O'quvchi qo'shish» → `/v2/admin/persons/new?school=…
  &who=student&studyYear=2026&group=<sinfId>` (yaratish ustasi sinf
  oldindan tanlangan holda).
- **O'TKAZISH USTASI TOPILDI** (22.09.2026, «⏺ O'rganish» yozuvi):
  `/v2/admin/persons/move?person=<id>&school=<id>&retgroup=0` —
  «O'quvchini ko'chirish masteri». 1-bosqich «Sinfni tanlash»: O'quv yili
  select (2026/2027), Yangi sinf select (nomlar bilan to'ldirilgan),
  «Ko'chirish turi» radio: Haqiqiy (A'zolikning boshlanish sanasi
  `dd.mm.yyyy`, №-buyruq raqami, sanadan `dd/mm/yyyy`, Buyruq turi select
  «Boshqa buyruq») / Xato tufayli; tugma «Keyingi qadam». 2-bosqich
  «Tasdiqlash». Sahifa `/v2/ajax?xss=…&a=ft&sy=2026` bilan o'quv yili
  chegarasini oladi (01/08/2026–31/07/2027). **Maydonlar** (22.09.2026):
  `__RequestVerificationToken`, `step`(hidden), `studyYear`(«2026»),
  `group`(sinf ID), `what`(radio Valid/Error), `membershipdate`
  (dd.mm.yyyy), `eduOrderNumber`, `eduorderdatebox` (dd/mm/yyyy),
  `eduOrderType` (303 = «O'quv yili oxirida … o'tkazish» — BU EMAS, «Boshqa
  buyruq» tanlanadi — «Boshqa ta'lim shakliga o'tkazish» (310) ham
  «boshqa» bilan boshlanadi, aynan `boshqabuyruq` kaliti bilan tanlanadi),
  `save1`; 2-bosqich: hidden `group, fromGroup, step, studyYear,
  searchParams, membershipDate, what, eduOrderNumber, EduOrderDateBox,
  eduOrderType` + `back2`/`save2`; natija `…person?…&view=review&
  message=moved`, matn «Shaxs boshqa sinfga muvaffaqiyatli o'tkazildi».
  **Sana qoidasi (server xatolaridan, 22.09.2026)**: yangi sinf a'zoligi
  ≥ maktabga a'zolik boshi VA > eski sinf a'zoligi boshi (eski sinf bir kun
  oldin yopiladi). `joriyAzolik()` migratsiya sahifasidan ikkalasini o'qiydi
  (`MembershipDateEdit` havolasi `group=`siz — maktab, `group=`li — sinf;
  matni «chorshanba, 2-sentabr, 2026» → `uzSana`), `kochirOdam()` sana =
  max(oy boshi, maktab boshi, sinf boshi+1), zaxira — bugun. Birinchi
  muvaffaqiyatli o'tkazish: 02.09 da kirgan bola 03.09 bilan o'tdi.
  Chiqarish ustasi hali noma'lum.
- **Sinflar rejasi (6B-QISM, v0.7.0, 22.09.2026)**: `sinfRejasi(turon,
  filiallar, qolda, sinflar, sigim)` — harfli Turon sinfi eMaktabda yo'q
  bo'lsa aynan o'sha nom («4 A Q»); yo'nalishli guruhlar filial+daraja
  bo'yicha sanalib `ceil(soni/sig'im)` sinf, mavjud+rejadagi ayirilib
  qolgani `HARF_TARTIBI` (A B V G D E J Z I K…) bo'yicha bo'sh harf bilan.
  Faqat harfli bolalar bo'lsa qo'shimcha ochilmaydi. Panel «3. Sinflar»
  (`sinfTaqqos`, `sinfYarat`, `sigim`). eMaktab «Boshqaruv → Sinflar»
  sahifasi `/v2/admin/class/default?school=…` (tablar: Sinflar ro'yxati /
  O'tkazish / Chiqarish / Arxivlash; «+» — yaratish). `@match` endi
  `/v2/admin/*`. **Sinf yaratish formasi** `/v2/admin/class/new?school=…`
  (22.09.2026 da SINOVda o'qildi): `name` (Sinf kodi — «1 A O»), `nameFull`
  (ixtiyoriy, bo'sh), `studyform` (Smena → «Birinchi smena»), `maxStudentCount`
  (bo'sh), `gkind` (→ «Umumiy ta'lim»), `educationLanguage` (O'zbek, tegilmaydi),
  `parallel` (0…12), `isfinal` (belgilanmaydi), `year` («2026»), `period`
  (**majburiy** → «2026-2027 hisobot», bo'lmasa «Standart choraklar»),
  `table` (→ «Qo'ng'iroqlarning asosiy jadvali»), `firstLessonNumber`
  (radio → 1 «jadvaldan chiqarish»), `espSubjects` (multi → «o'rganmaydi»),
  `description/teacher/teachermembershipdatestart/psychologist` bo'sh, `save`.
  `sinfYarat()` nom bo'yicha to'ldiradi (zaxira — yorliq), muvaffaqiyatni
  `emaktabSinflari()` da nom paydo bo'lishi bilan tekshiradi.
  Tekshirilgan (22.09.2026): «1 F» shu qiymatlar bilan to'g'ri yaratildi.
  Tuzoqlar: (1) forma sahifasida «Hisobot davri belgilanmagan.» qizil
  matni doim turadi — server xatosi emas; (2) `espSubjects` variant matnida
  «o‘rganmaydi» apostrofi bor — `normKey` orqali /organmaydi/ bilan
  taniladi, bo'sh yuborilsa «Sinf uchun Tanlovga ko‘ra fanlarni
  ko‘rsating» xatosi; (3) `save` yuborilgach «Failed to fetch» chiqishi
  mumkin (sessiya tugagan yoki yo'naltirish) — v0.7.4 dan yuborish xatosi
  yutilib, hukm faqat ro'yxatdan; «➕» real rejimda avval ro'yxatni qayta
  o'qib, allaqachon bor sinflarni tashlab yuboradi (reja eskirsa «1 F»
  qayta urinilmaydi), sessiya xatosida darhol to'xtab F5 ni so'raydi.
- **v0.8.0 — tanaffus va chegara yo'q, 🚀 chiqarishni ham qiladi** (maktab
  talabi, 22.09.2026: «600 ms nima, tanaffus kerak emas, bir bosishda
  o'chirib qo'shib ko'chirsin»): panelda `tanaffus`/`limit` maydonlari
  olib tashlandi, `bajar()` da `tanaffus: 0, limit: Infinity`;
  `hammasiAvto()` `aChiq` ni ham yoqadi (Turon ro'yxati to'liq bo'lsa) va
  bitta confirm'da uchala sonni ko'rsatadi. Himoya: `natija.begonaKalitlar`
  (Turonda mos sinfi yo'q eMaktab sinflari, masalan harfsiz «1 I») —
  ulardagi bolalar chiqarilmaydi, jurnalga soni yoziladi.
- **v0.8.1 — parallel yurish** («juda ko'p vaqt ketadi», 22.09.2026: 2710
  amal birma-bir ≈ 1.5 soat): `bajar()` da `PARALLEL = 5` ishchi (SINOVda 1)
  umumiy navbatdan oladi; har usta mustaqil (holat formaning yashirin
  maydonlarida, server sessiyasida emas). Sessiya xatosi yoki boshidagi
  ketma-ket xato `umumiyToxta` bilan hamma ishchini to'xtatadi. Server
  yuklamadan xato bersa (429/500) PARALLEL ni kamaytirish kerak.
- **v0.8.2 — sessiya o'zi tiklanadi** (22.09.2026: 1265 boladan keyin
  «Failed to fetch», F5 → 🔎 → 🚀 qo'lda kerak edi): `sessiyaniTikla()`
  yashirin iframe bilan «Odamlarni izlash» ni yuklaydi (SSO bilan login
  o'zi o'tadi), fetch sinovi; `bajar()` uzilgan bolani `qaytaNavbat` ga
  qaytarib, tiklangach ishchilarni qayta ishga tushiradi (5 urinish).
  Tiklanmasa — qo'lda kirish. 15 xato sabablari hali o'rganilmagan.
- **v0.8.3 — natija saqlanadi, F5 dan keyin davom** («sessiyani
  yangilasam qilgan amallar o'chib ketib boshidan solishtirishga to'g'ri
  kelyapti», 22.09.2026): `LS_NATIJA` da qolgan qo'shish/ko'chirish/
  chiqarish ro'yxatlari + begona/emkSinflar/sinfIdlari (`natijaSaqla`,
  1.5 s throttle; har muvaffaqiyatli amal darhol ro'yxatdan chiqariladi);
  sahifa ochilganda `natijaTikla()` — Turon ro'yxati vaqti (`_vaqt`) mos
  bo'lsa tiklanadi, «♻ Oldingi solishtirish tiklandi» va 🚀 davom etadi.
  `mos` ro'yxati saqlanmaydi, faqat `mosSoni` (statKo shuni ko'rsatadi).
- **v0.8.4 — ro'yxat parallel o'qiladi** («30-sahifa (290/2451) bo'lguncha
  sessiya tugab qolyapti», 22.09.2026): `emaktabRoyxati()` 6 sahifani bir
  vaqtda, kutishsiz o'qiydi (246 sahifa ≈ 30–40 s), `oxirgi` har sahifadan
  yangilanadi; `sahifaTiklab(url)` — sessiya uzilsa `sessiyaniTikla()` bilan
  bir marta qayta urinadi (1-sahifa, sinflar sahifasi ham shu orqali).
- **SINOV tejamkor**: yaratish ustasi va migratsiya sahifasi sinovda faqat
  dastlabki 3 bola uchun ochiladi (`sinovUsta`, `sinovKoch`), qolganlarga
  bir qatorli xulosa. Sabab: ustaning 1-bosqichi har bola uchun serverga
  yuborilardi (870 × 2 so'rov) va foydalanuvchi buni «to'xtatgandan keyin
  ham o'zi ishlab ketyapti» deb ko'rgan.
- **Qattiq to'xtatish**: `HOLAT.toxtat` (fayl boshida, Turon rejimida ham
  mavjud) — `sahifa()` va `formaYubor()` har so'rovdan oldin tekshirib
  `TOXTATILDI` xatosi bilan chiqadi; `bajar()` bu xatoni xato deb sanamaydi.
  `hammasiAvto()` solishtirish paytida ham «■» ni ko'rsatadi va
  `bajar(true)` bayroqni tozalamaydi.
  Maydonlar nomi/yorlig'i bo'yicha `maydonTuri()` bilan taniladi.
  `maydonYorligi()` normKey'dan o'tadi — kirill lotinga aylanadi, regexlar
  shuni hisobga oladi. SINOV rejimi «maydon → qiymat» ro'yxatini beradi;
  «🧾 Yaratish formasi» va «🔍 O'rganish» (submit hodisasi + tarmoq)
  haqiqiy formani yozib beradi — o'shandan keyin drayver aniqlashtiriladi.
- **Boshqa filial sinfiga TUSHIRILMAYDI.** Harfli sinf («4-A» + Qo'qon)
  faqat `4aq` ga; eMaktabda yo'q bo'lsa `sinfsiz` («sinf ochilgach
  qo'shiladi»), «4 A» (Furqat) ga qo'shilmaydi. Keyingi sinxronda o'zi
  qo'shiladi — nom bo'yicha moslik idempotent qiladi.
- **Qabul sanasi = shu oyning 1-sanasi** (`oyBoshi()`): `maydonTuri()` da
  `qabul` (admission/enrol/zachisl/…) va bo'sh `sana` maydonlari shu
  qiymatni oladi; `<input type="date">` ga yyyy-mm-dd (`sanaMaydonga()`).
  Chiqarish sanasi esa bugun qoladi.
- Chiqarish alohida belgi + `confirm()`; hamma amal `limit` bilan
  cheklanadi (odatiy 20) — birinchi yurish kichik bo'lsin. «🚀» tugmasi
  qo'shish+ko'chirishni cheksiz, sinf tartibida (`tartibKaliti`) bajaradi.

### Turon ↔ ERP (erp.maktab.uz) o'quvchilar: ERP tugmachasini yoqish (alohida skript)

[turon-erp-moslash.user.js](public/turon-erp-moslash.user.js) v8.0 (25.11.2026) — Turon
jadvalidagi «ERP» tugmachasini (`input.erp-toggle[data-student-id]`) ERP
ro'yxati bilan solishtirib yoqadi/o'chiradi. v4.2 (faqat sukutdagi Faol ro'yxat,
«To'xtatish» GM holatini o'chirsa ham uchayotgan `async` davom etib yana
saqlardi) o'rniga to'liq qayta yozilgan. `@noframes` — yashirin iframe ichida
ishga tushmaydi.

- **Bo'lim tanlash**: panelda `select` — «Barcha bo'limlar» + sahifadagi
  `select[name=status]` variantlari (Faol/Nofaol/Bitirgan/Chetlatilgan/Ta'tilda/
  Chiqib ketgan; GM `tem_statuslar` da keshlanadi, boshqa sahifada
  `fetch(base)` dan o'qiladi). So'rov `?status=<v>&page=N`. Sahifalar
  `SOZ.PARALLEL` (6) tadan guruhlab `Promise.all` bilan bir vaqtda o'qiladi
  (`bolimOqi`), guruhlar orasida `SAHIFA_KUT` 100 ms; hajm parametri
  (`HAJM_NOMLARI`) topilmasa serverning odatiy 12 ta/sahifasi bilan.
- **Global moslik**: tanlangan bo'lim qaysi bo'lishidan qat'i nazar HAMMA
  bo'limlar o'qiladi (takror yozuvlar — masalan Nofaol'dagi «… xxx» nusxa —
  Faol'dagi aslini ERP'dan tortib olmasligi uchun), birga-bir bog'lanadi,
  tugmacha esa faqat tanlangan bo'lim(lar)da o'zgartiriladi. Ustuvorlik:
  ball → bo'lim tartibi (Faol avval) → allaqachon yoniq.
- **3 daraja** (`moslashtir`): sana bir xil + ism ≥70 → ism aynan bir xil
  (ikkala tomonda yagona; sana farq bo'lsa izoh) → ism ≥85 (ikkala tomonda sana
  bor-u farq qilsa rad). `simNorm`: qisqa ism uzunining ichida to'liq bo'lsa
  («Aliyev Ali» ⊂ «Aliyev Ali Valiyevich») 97%. Shubhali (ikki ERP nomzod
  yaqin, Turonda bir xil ismli ikki qator, ikki Turon qatori bitta ERP
  nomzodga teng yaqin) — tegilmaydi, Excel «Shubhalilar». `birthKey` ikkala
  sana formatini (dd.mm.yyyy / yyyy-mm-dd) `yyyymmdd` ga keltiradi.
- **Takror ismlar (v6.4, 2-daraja ichida)**: ism aynan bir xil bo'lib ikki
  tomonda bir nechta bo'lsa avval shubhali deb tashlanmaydi, bosqichma-bosqich
  ajratiladi: 2a) tug'ilgan sana aynan teng yagona juft → 2b) sinf kaliti
  (`sinfKey`: «4-X»/«4 "X"»/«4-х» → `4x`) teng yagona juft (sana aniq farq
  qilsa yo'q) → 2c) birga-bir qolsa bog'lanadi → 2d) ERPda yagona, Turonda
  bir nechta → bo'lim ustuvorligi (Faol avval, `prio`), qolgan Turon qatori
  «takror» izohi bilan bog'lanmagan qoladi (shubhali EMAS — o'chiriladi) →
  2e) baribir ajralmasa shubhali, `nomzodlar[]` (ERP ism · sinf · sana) va
  batafsil `sabab`. 1-/3-darajadagi «ikki nomzod yaqin» ham `nomzodlar`
  beradi (`eng` endi `i2` qaytaradi). ERP yig'ish tugaganda bir xil ismli
  guruhlar jurnalga chiqadi (`takrorlarHaqida`).
- **Reja tasdig'i**: o'zgarishlar jadvali panel ichida, «Qo'llash/Bekor»;
  «Tasdiqsiz avtomatik» belgisi bilan o'tkazib yuboriladi. ERP bazasi
  `erp_meta.jami` dan kam yig'ilgan bo'lsa qizil ogoh; `erp_meta.ts` dan
  `SOZ.ERP_ESKI_KUN` (7) kun o'tgan bo'lsa «eskirgan» ogohi (v6.4). Rejada
  yig'iladigan `<details>` ro'yxatlar: shubhalilar (sabab bilan), qulflangan,
  tugmacha/ID yo'q; `tashqariOzgarish` — tanlanmagan bo'limlarda ham
  o'zgarishi kerak bo'lganlar soni + «🌐 Barcha bo'limlar bilan» tugmasi
  (`tasdiqKut` → `'hammasi'`, `boshla` tanlovni kengaytirib `rejaTuz` ni
  qayta chaqiradi).
- **Qulf / ID yo'q (v6.4)**: `rejaTuz(rows, tanlangan, qulfUrin)` — qulf va
  ID-yo'q qatorlar `sabab` oladi; panel belgisi «Qulflangan tugmachalarni ham
  urinib ko'rish» (`#tem-qulf`) bilan `iframeSahifa` `disabled` ni olib
  tashlab bosadi, natija baribir `tekshir` orqali serverdan o'qiladi. ID
  zaxira manbalari `sidOf` (data-id, tr[data-id], `/students/<id>` havola,
  raqamli value) va `toggleTop` ularga mos qidiradi.
- **🔍 Diagnostika (v6.4)**: panelda qidiruv (`#tem-qidir`, `diagnoz`) —
  oxirgi `tem_natija` dan ism/kod bo'yicha qator(lar)ni topib xulosa beradi
  (shubhali / ERPda yo'q / bo'lim tanlanmagan / qulf / ID yo'q / saqlanmadi /
  joyida), tugmacha holati, ERP nomzod, sabab, `nomzodlar`; pastida ERP
  bazasidan ham qidiradi, topilmasa «baza eskirgan bo'lishi mumkin» deydi.
  Jurnalga ham shubhali/qulf/ID-yo'q ro'yxatlari ismlar bilan chiqadi.
- **Yoqish** yashirin same-origin iframe'larda (`iframe.tem-iframe`,
  `#tem-iframe-N`): sahifama-sahifa haqiqiy tugmacha bosiladi, `confirm/alert`
  3 usulda o'chiriladi (wrapper, `unsafeWindow`, inline `<script>`),
  SweetAlert/Bootstrap modal tasdig'i bosiladi; sahifada chiqmagani `q=<kod>`
  qidiruv bilan. Tezlik (v6.2): iframe ichiga XHR/fetch sanagich kiritiladi
  (`NET_JS` → `window.__temNet`), bosishdan keyin `sorovKut` so'rov tugashini
  kutadi (ko'r-ko'rona `BOSISH_KUT` o'rniga); modal kutish moslashuvchan
  (`MODAL`: birinchi marta 1.5 s, chiqmasa keyin 250 ms); 1-guruh yolg'iz
  (zaxira rejim tekshiruvi), qolganlari `IFRAME_PARALLEL` (3) ishchi bilan
  parallel (`qollash` → `guruhQollash`/`guruhQayta`/`guruhYakun`). Keyin
  serverdan QAYTA O'QILIB tekshiriladi (`tekshir`): so'rovlar kuzatilgan bo'lsa
  `SAQLASH_QISQA` (400 ms), bo'lmasa `SAQLASH_KUT` (2 s); saqlanmagandek
  ko'ringanlar 2 s kutib yana o'qiladi, so'ng bir marta qayta bosiladi.
- **Ikki Excel tugmasi**: «📊 Excel hisobot» — eski, SheetJS (`xlsx`, bezaksiz);
  «🎨 To'liq hisobot» (`exportChiroyli`, v6.3) — ExcelJS 4.4.0 (`@require`
  cdnjs) bilan bezatilgan: `Umumiy` (KPI kartalar, bo'lim/filial/ERP
  jadvallari), `Faol · ERP yoniq` / `Faol · ERP o'chiq`, `Nofaol · ERP bor` /
  `Nofaol · ERP yo'q`, boshqa bo'limlar alohida, `Shubhalilar`/`Yoqilmadi`
  (bo'lsa), `ERP hisobot` (ERP tomonidan: Turonda bor/yo'q) va `ERP · Turonda
  yo'q`, `Barcha filiallar` + `Filial · <nom>` har biriga. Umumiy yordamchi
  `jadvalVaraq` (1-qator sarlavha, 2-izoh, 4-ustun boshlari, `ySplit:4`,
  autoFilter, kenglik matn uzunligidan, juft qatorlar bo'yalgan, `teg`
  funksiyasi bilan rangli kataklar — yashil/qizil/sariq/to'q/kul). Buning
  uchun `natijaSaqla` qatorlariga `erpFish/erpSinf/erpBirth` qo'shilgan.
  Yuklash `wb.xlsx.writeBuffer()` → Blob → `<a download>`.
  Birinchi sahifada bosilgan-u birortasi saqlanmasa — **zaxira rejim**
  (`tem_nav`): haqiqiy sahifa `q=<kod>` bilan birma-bir ochiladi, panel
  yuklanganda `zaxiraDavom()` o'zi davom ettiradi.
- **«Sana farq» ro'yxati (v6.7)**: moslashtirish v6.4 tartibida — ism aynan
  bir xil bo'lsa sana farq qilsa ham bog'lanadi va yoqiladi («ism aniq (sana
  farq)», 2c; 2d ham sanaga qaramaydi; 1-/3-daraja sana farqini
  o'tkazmaydi). Hisobot uchun `sanaFarqmi(r)` = bog'langan + ERP tugmachasi
  YONIQ (`holat(r)`) + ikkala sana bor-u `birthKey` farqli. To'liq hisobotda
  doimiy `Sana farq` varag'i (bo'sh bo'lsa ham), Umumiy'da KPI «Sana farq
  (yoniq)» (KPI qatorlari soni `kpi.length` dan), bo'lim/filial jadvallarida
  «Sana farq» ustuni (11 ustun), Turon varaqlarida «ERP sana» katagi sariq;
  oddiy Excelda `Sana farq` varag'i, Umumiy'da ustun, `qator` da «ERP sana».
  `boshla` jurnalga 15 tagacha ismni Turon/ERP sanasi bilan chiqaradi.
  Tarix (31.10.2026): v6.6 da sana to'siq qilingan (sana farq → bog'lanmas,
  yoniqlari o'chirilar) edi; foydalanuvchi shu kuni v6.4 tartibiga
  qaytarishni so'radi — faqat ro'yxat qoldi, `sanaFarq` belgisi olib tashlandi.
- **To'xtatish haqiqiy**: `HOLAT.toxtat` + `ToxtashXato` (`chk()`/`kut()` har
  qadamda), fetch `AbortController`, reja tasdig'i `HOLAT.radEt`, iframe
  `about:blank`, `tem_nav` o'chiriladi. Headless Chrome'da sinalgan: to'xtatgach
  birorta so'rov ketmaydi.
- **Panel**: `makePanel` — sudrab surish (pointer events, sensor ham), pastki
  o'ng burchakdan o'lcham, A−/A+ masshtab, yig'ish, sarlavhani 2 marta bosish
  — asl holat; geometriya GM `tem_ui`. Jurnal (`log`) + progress + bo'limlar
  jadvali + 8 ta ko'rsatkich.
- Natija GM `tem_natija` (bo'lim, kod, filial, daraja, sabab, natija). Excel:
  Umumiy (bo'lim/filial kesimi), O'zgarishlar, «O'chiq - <bo'lim>», ERPda
  topilmaganlar, Shubhalilar, Yoqilmadi, TURONda topilmagan ERP.
- Sinov usuli: skript nusxasida `location.hostname` shartlari `true`,
  `base` soxta URL, `GM_*`/`fetch` mock (sahifa HTML generatori), iframe
  uchun `fr.src = url` → `fr.srcdoc = MOCK(url)`; headless Chrome
  `--dump-dom` bilan panel matnini o'qish (qarang xotira). Sof mantiq
  (`moslashtir`/`rejaTuz`) uchun tezroq yo'l: fayldan izoh-markerlar
  (`// ================= SOZLAMALAR`, `// ================= ISM SOLISHTIRISH`,
  `// ---- ERP indeksi ----` … `// ---- YASHIRIN IFRAME'LAR`) orasidagi
  bo'laklarni Python bilan kesib bitta test HTML ga qo'yish va headless
  Chrome'da `--dump-dom` qilish — v6.4 da 38 ta holat shu usulda o'tgan.
- **3-bosqich — ERPda sinflarga taqsimlash (v7.0)**: `@match` endi butun
  `erp.maktab.uz`; `ERP YO'NALTIRGICH` SPA yo'liga qarab panel almashtiradi
  (`StudentList` → `erpYigPanel`, `StudentGradeMovement`/`OrgSchoolGrade` →
  `erpKochirPanel`, ish ketayotganda almashmaydi). Manba: `tem_natija`
  (Turon sinfi/filiali) + `erp_students` (hozirgi ERP sinf) + `tem_koch_sinflar`
  («Maktab sinflari» dan o'qiladi).
  - **Reja** (`kochirReja`, sof mantiq, `// ---- KOCHIRISH: REJA` markerlari
    orasida): Faol + ERP mos o'quvchilar; daraja Turon «N-sinf» (qora yozuv,
    `turonDaraja`) dan, yashil guruh nomi hisobga olinmaydi; daraja farqi,
    bog'cha, shubhali — tegilmaydi. Hovuz = ERP filiali + daraja; bitta sinf
    bitta Turon filialiga; ≤30. Usul `kam` (o'z sinfida turgan qoladi, filiallarga
    bo'lish to'liq ko'rib chiqiladi) yoki `toliq` (alifbo, 30 tadan). To'plam
    tanlangach harf bo'yicha saralanadi — qayta reja 0 ko'chirish berishi SHART
    (barqarorlik testi). ERPda faqat bosh tashkilot va Qo'qon filiali sinflari
    bor edi (23.11.2026); Oltiariq/Yaypan filiali `filTaxmin` bilan (nom →
    ko'pchilik) taklif qilinadi, panelda o'zgartiriladi.
  - **Alohida harfli filiallar (v7.1)**: `soz.alohida` (Oltiariq, Yaypan) — ERPda
    o'z filiali yo'q, bosh tashkilotda FAQAT o'z sinflarida: avval ≥60% o'zlariniki
    bo'lgan sinf (Yaypanning X/U/Y/Z lari) yoki `soz.ega[k]`, so'ng bo'sh sinf,
    so'ng shu darajada hamma ERP filialida ishlatilmagan harf. `ega` sinf
    yaratilganda yoziladi. Boshqa filiallarda `kam` usuli o'quvchisi ko'p sinfdan
    boshlab oladi.
  - **Tezlik (v7.1)**: XHR/fetch sanagich (`__temNet2`, `tarmoqTinch`; bloklansa
    eski kutish), ish paytida CSS animatsiya o'chiq, `ROYXAT` keshi (sinf ro'yxati
    bir marta, o'quvchi sahifasi ma'lum), Worker taymer (`tez`), tasdiqlash
    `GURUH` = 10 tadan (1-hujjat darhol). Saqlashdan oldin jadval qatorlari soni,
    ismlari va ariza sanasi tekshiriladi. Soxta ERPda 422 s → 160 s.
  - ⚠️ **Sinf filiali NOMDAN ANIQLANMAYDI (v7.2)**: ERPdagi «1-J» (ID 410303)
    Qo'qon filialida, lekin nomida filial yozuvi yo'q. `filialAniqla` nomida
    filiali yo'q sinflarni tahrirlash formasidan o'qiydi (4 yashirin iframe
    `/edit/id=N`, bo'lmasa qalam tugmasi; oldin filiali nomida yozilgan sinfda
    o'zini tekshiradi), kesh GM `tem_koch_fil` (ID bo'yicha). O'quvchi sinfi
    yorliq bilan keladi → `sinfTopuvchi`; nomi bir xil sinflar `|?` kaliti
    (undan ko'chiriladi, unga yo'q). Hujjatda sinflar yorliq bo'yicha AYNAN.
  - ⚠️ **Sinf yaratildi deyish uchun** muvaffaqiyat xabari/ro'yxat ochilishi VA
    ro'yxatda o'sha tartib raqamli qator (`sinfQator`) shart: saqlash paytida
    «Saqlash» vaqtincha disabled bo'ladi, v7.1 shuni muvaffaqiyat deb olgan.
    Rad etilgan sinf hujjatlari `xato`, qolgani davom etadi.
  - ⚠️ **O'quvchi oynasi ustun indeksi bilan o'qilmaydi (v7.4)**: jonli saytda
    qator ko'rinib tursa ham sarlavha indeksi bilan topilmagan. `oynadanTop` ism
    yozilgan eng kichik elementni topadi, qator = sanani ham o'z ichiga olgan ota
    (`qatorOta`); ism ustiga `ikkiBos` (4 urinish: ism, katak, qator, ism).
    Panel sarlavhasida versiya ko'rinadi (`VERSIYA`) — foydalanuvchi eski kod
    bilan sinab yurmasligi uchun.
  - **Xotira (v7.5)**: GM `tem_koch_xotira` {ega: sinf kaliti → Turon filiali,
    joy: o'quvchi → sinf, nom}. `ishYarat` (reja doirasi, `kam` usul) va
    tasdiqlangan hujjat (`xotHujjat`) yozadi. Rejada ega o'zgarmaydi (`majbur`),
    sinf to'lsa oldin joylangan o'quvchi qoladi, yangisi ko'chadi — yangi
    o'quvchilar qo'shilganda ESKILAR 0 ta ko'chishi shart (60 tasodifiy + 86 test).
  - **Ixcham alifbo (v7.6, odatiy usul `sich`)**: bir darajada har harf faqat bitta
    sinfda (hamma ERP filiali bo'yicha — ERP hisoboti harf bo'yicha qo'shadi:
    bosh 1-D 30 + Qo'qon 1-D 30 = 60), harflar A dan uzluksiz. `sichReja`:
    xotiradagi harflar qulflanadi, qolgani DP bilan (eng kam ko'chirish). Xotirasi
    alohida: `tem_koch_xotira_sich`. Panel/Excel: «ERPda qoladi, rejaga kirmagan».
  - **Qat'iy zichlash (v7.7, `qatiy`)**: ixcham usulda filial+darajada hamma sinf
    to'liq (30), faqat bittasi qoldiq (eng kam o'quvchili). O'quvchi ketsa bo'sh
    o'rin qoldiq sinfdan to'ldiriladi; yangi kelganda eskilar surilmaydi.
  - **Bo'sh sinflar → Пассив (v7.7)**: fazalar `passivrej → passivtek → passiv`
    (tugma yoki `passivAvto`). Bo'shlik IKKI yo'l bilan: yig'ilgan ERP ro'yxati
    (`boshSinflar`, to'liq bo'lmasa rad) va ERP o'quvchi oynasi (`boshTekshir`,
    oldin/oxirida o'quvchili sinfda nazorat; bir xil nomlilar hammasi). `sinfHolat`
    faqat «Holati» ni o'zgartiradi, ro'yxatdan tasdiqlaydi. Reja passiv sinfni
    yangi ochmay qayta faollashtiradi (`faollash`).
  - **Turon sinfi bo'yicha (v7.8, odatiy usul `guruh`)**: Turondagi har sinf (yashil
    yozuv, `turonGuruh`) filial+daraja kesimida ERPda alohida sinf; >30 bo'lsa
    ortig'i yana bir sinfga, <30 bo'lsa boshqadan QO'SHILMAYDI. `guruhReja`:
    harflar `engKatta` (Vengriya usuli) bilan, A dan boshlab yagona; 7–10-sinflarda
    25 harf yetmaydi (27–31 guruh) — Qo'qon filiali harfni takrorlaydi. Xotira
    `tem_koch_xotira_guruh`, ega = «filial · guruhkalit» (`egasi`).
  - ⚠️ **Hujjat raqami (v7.9)**: ERP raqamni matn bo'yicha hisoblaydi — 999 dan keyin
    doim «1000» taklif qiladi va xato 1025 («Документ с таким … уже существует»)
    beradi. `raqamQoy`/`RAQAM_BAND`: shu formaning o'zi keyingi raqam bilan qayta
    saqlanadi (bo'linmaydi), oxirgi raqam GM `tem_koch_raqam` da (o'quv yili bilan).
  - **Sinflar hisoboti (v8.0)**: `sinfHisob` (sof) + `sinfHisobotKitob` (ExcelJS) —
    Umumiy, Turon → ERP, ERP → Turon, filial kartalari, O‘quvchilar, E‘tibor.
    ⚠️ Varaq nomida oddiy apostrof BO'LMASIN (`varaqNom`): ExcelJS Print_Titles ni
    buzadi, Excel faylni ochmaydi (openpyxl sezmaydi — Excel COM bilan tekshirilsin).
  - ⚠️ ERP ba'zi sinflarni o'zgartirishga ruxsat bermaydi («Бу мактаб синфини
    ўзгартириш мумкин эмас!»): `TAQIQ` — o'tkazib yuboriladi, GM `tem_koch_taqiq`.
  - **Bajarish**: hujjat = (Sinfdan, Sinfga) juftligi, holati GM `tem_kochir`
    (`kutmoqda → saqlanmoqda → saqlandi → tayyor`), sahifa yangilansa shu tabda
    (`sessionStorage tem_tab`) o'zi davom etadi. `saqlanmoqda` da uzilsa hujjat
    ro'yxatdan qidiriladi (raqam + sinflar + sana) — takror yaratilmaydi.
    Rad etilgan ko'p o'quvchili hujjat bittalab bo'linadi; 3 ketma-ket xato —
    to'xtaydi. Tasdiqlangach `erp_students`/`tem_natija` dagi sinf yangilanadi.
  - **Sana**: `hujjatSanasi` — kunDan…kunGacha (10…1) kun oldin, lekin hamma
    o'quvchining «Boshlanish sanasi» dan keyingi kundan erta emas; ariza sanasi
    shu, ariza raqami tasodifiy 4 xonali.
  - ⚠️ ERP vidjetlari (jonli saytda boshqa skript bilan aniqlangan): o'quvchi
    oynasida qator faqat TEZ IKKI MARTA bosilganda tanlanadi; formaga tushgan
    ism aynan mos kelmasa qo'shilmaydi. Sinflar `sinfAjrat` kaliti bilan AYNAN
    tanlanadi («1-D» va «1-D (… Qo'qon …)» adashmasin). «Orqaga» ro'yxat
    sahifasida HECH QACHON bosilmaydi, faqat forma ochiq bo'lsa.
  - Sinov: soxta ERP (vue-select, kalendar, modal, ⋮ menyu) + CDP bilan
    boshqariladigan headless Chrome; jonli saytda hali sinalmagan.

### Qalam va chelak ikonkalari

Tahrirlash/o'chirish uchun emoji emas,
[ActionIcons.jsx](src/components/ActionIcons.jsx) dagi `IconEdit`/`IconTrash`
ishlatiladi: emoji'ni operatsion tizim chizadi va u har foydalanuvchida har xil
chiqadi. Faqat ikonkali tugma: `btn btn-icon btn-icon--edit` yoki `--delete`.

### Emoji va belgilar — saytning o'z shrifti

Emoji'ni operatsion tizim chizadi: Windows, Mac va telefonda har xil chiqadi,
Windows'da esa bayroq o'rniga «UZ» harflari ko'rinadi. Shuning uchun sayt o'z
shriftlarini beradi: `public/fonts/sj-emoji.woff2` (rangli, Twemoji) va
`sj-symbols.woff2` (→ ✓ ✕ kabi oddiy belgilar). Ular `--font` ro'yxatining
boshida turadi va `unicode-range` tufayli faqat shu belgilarga ishlaydi.

Shrift faqat `src` da ishlatilgan belgilardan iborat. **Saytga YANGI emoji
qo'shsangiz** `python scripts/build_ui_fonts.py <Twemoji.ttf> <DejaVuSans.ttf>`
ni qayta ishga tushiring, aks holda u tizim shrifti bilan chiqadi.
⚠️ `font-family` ni yangi joyda yozsangiz, `"SJ Emoji", "SJ Symbols"` ni
boshiga qo'shing. Excel fayllar, `window.confirm()` va `title` izohlariga bu
shrift ta'sir qilmaydi.

### Deploy

`main` ga push → [deploy.yml](.github/workflows/deploy.yml) → `npm run build` → GitHub
Pages. `CNAME` = `smartjadval.uz`, Vite `base: '/'`. `dist/` git'da kuzatilmaydi.

### Brauzer xotirasi (localStorage kvotasi)

localStorage ~5 MB. Bitta maktabning jadvali + 20 tagacha saqlangan nusxa allaqachon
bir necha MB — shu brauzerda IKKINCHI profil ochilsa kvota to'ladi.

- `saveData()` ([storageService.js](src/services/storageService.js)) **hech qachon xato
  chiqarmaydi** — `true`/`false` qaytaradi. Sabab: u App.jsx dagi `useEffect` ichidan
  chaqiriladi, xato chiqarsa React BUTUN DARAXTNI yechib tashlaydi va ekran **oppoq**
  bo'lib qoladi. Yangi saqlash yo'li qo'shsangiz — shu funksiyadan foydalaning,
  `localStorage.setItem` ni to'g'ridan-to'g'ri chaqirmang.
- Kvota to'lganda joy bosqichma-bosqich bo'shatiladi: eski `edujadval_` kalitlari →
  boshqa profillarning konflikt zaxiralari → boshqa profillarning butun keshi →
  (oxirgi chora) majburiy tozalash. Har bosqichdan keyin yozish qayta sinaladi.
- **Kirishda boshqa profillarning keshi tozalanadi** (`purgeOtherUsers`, App.jsx).
  Bulut yagona haqiqat manbai, shuning uchun xavfsiz. Bulutga yuborilmagan
  o'zgarishi bor profil (`sync_meta_<id>.dirty`) yoki meta'si umuman yo'q profil
  tozalanmaydi.
- Yozib bo'lmasa `onStorageError` ishga tushadi — App.jsx ogohlantirish ko'rsatadi.
- [ErrorBoundary.jsx](src/components/ErrorBoundary.jsx) butun ilovani o'raydi
  ([main.jsx](src/main.jsx)) — endi har qanday xato oq ekran emas, tushunarli
  xabar va "keshni tozalab qayta yuklash" tugmasi beradi.

## Bilib qo'yish kerak bo'lgan tuzoqlar

- **HOOK ERTA `return` DAN KEYIN TURMASIN (React #300/#310).** App.jsx da
  `recoveryMode` / `!currentUser` / `mustChangePassword` / `isDistrictAdmin` /
  `firstLoad && !dataReady` erta `return` lari bor; ustoz almashtirish
  `useState`/`useEffect` lari ilgari ulardan PASTDA turardi. Birinchi kirishda
  (qurilmada kesh yo'q) daraxt avval to'liq chizilib, keyin yuklanish ekraniga
  tushar va hook soni kamayar edi — foydalanuvchi «Ilovada kutilmagan xato»
  ekranini ko'rardi (28.10.2026). Endi App.jsx dagi barcha hook'lar
  «⚠️ HOOK'LAR — ERTA return LARDAN OLDIN» izohli chiziqdan YUQORIDA; yangi hook
  ham o'sha yerga yoziladi. [eslint.hooks.config.js](eslint.hooks.config.js) +
  `npm run check:hooks` deploy'dan oldin CI da ishlaydi va buni rad etadi.
  (`npm run lint` to'liq to'plam bilan ishlamay qolgani uchun ALOHIDA config.)
- **Uslublar aralash:** `src/styles/*.css` global fayllar bor, lekin JSX ichida ham ko'p
  inline style. Mavjud faylning uslubiga ergashing, birini ikkinchisiga ko'chirmang.
- **O'lik kod:** [deviceLock.js](src/services/deviceLock.js) va
  [DeviceLockNotice.jsx](src/components/DeviceLockNotice.jsx) hech qayerdan import
  qilinmaydi — qurilma cheklovi olib tashlangan. Ularga qarab xulosa chiqarmang.
  `scheduleGenerator.js` dagi `validateScheduleData()` ham shunday: eksport
  qilingan, lekin hech qayerdan chaqirilmaydi — u yozadigan «xato» xabarlari
  ekranga CHIQMAYDI. Sozlamadagi ziddiyatni foydalanuvchiga ko'rsatish kerak
  bo'lsa — [Schedule.jsx](src/pages/Schedule.jsx) `capacityWarnings()` ga yozing.
- **Ildizdagi `README_*.md` fayllari** — eski versiya eslatmalari (port 5173, demo
  parollari va h.k. eskirgan). Haqiqat manbai — kod va shu fayl.
- Fayllar katta (`src/engine/scheduleEngine.js` 3.7k qator, `Schedule.jsx` ~2k).
  Tahrirlashdan oldin kerakli bo'limni grep bilan toping, butun faylni qayta yozmang.
- **Quyidagi izohlarda `scheduleGenerator.js` deb yozilgan ko'p joy endi
  [scheduleEngine.js](src/engine/scheduleEngine.js) da** (bo'linish tarixi yuqorida).
  Faylda qolganlari: `compactSchedule` va core'ning qayta eksporti. Funksiyani
  qidirsangiz ikkala faylga ham qarang.

#### Jonli sinovda topilgan ikki nosozlik (4-A, 18.09.2026)

⚠️ **`API.bosh` KATAK ISH DAVOMIDA BAND BO'LIB QOLADI.** Ro'yxatlar bo'sh
katak orqali so'raladi (`scheduleitemnew` faqat bo'shda to'liq forma beradi),
lekin o'sha katakka dars tushishi mumkin — birinchi dars aynan shunga tushdi.
Undan keyin forma xato sahifasini qaytardi, `guruhlar` bo'sh chiqdi va
**qolgan 9 ta dars «guruh ro'yxati bo'sh» deb rad etildi**. Endi `API.band`
to'plami shu yurishda to'ldirilgan kataklarni yuritadi (API rejimida sahifa
DOM'i yangilanmaydi — ularni faqat o'zimiz bilamiz), `formaBoshda()` esa
forma bo'sh kelsa yangi bo'sh katak topib qayta so'raydi.

⚠️ **Ko'prikdagi `SYN` ro'yxati `SUBJECT_SYNONYMS` ning QISQARTIRILGAN
nusxasi edi** — «Tabiiy fan (Science)» unda yo'q edi va o'sha dars
«mos nom topilmadi» bo'lib tushmadi. Endi ikkalasi bir xil (48 qator).
**Bittasiga qator qo'shsangiz ikkinchisiga ham qo'shing.**

eMaktabda uchragan qo'shimcha yozilishlar sinonimlarga kiritildi:
«Естественные науки», «Букварь», «Изо», «Чтение», «Физическое воспитание».

#### Dashboard oynasi va yuqori menyu bandi (02.11.2026, v1.14–1.15)

Ko'prik endi **markazda ochiladigan katta oyna** (Shadow DOM, `#ov` overlay):
chapda jadval fayli / chorak / sozlamalar, o'ngda **sinflar jadvali**
(`qatorlar[]`: fayldagi sinf ↔ eMaktab guruhi ↔ tanlangan chorakdagi sxema
↔ holat) va har sinf uchun «▶». Yon panel va dumaloq «SJ» tugma yo'q —
tugma faqat menyu topilmasa zaxira sifatida chiqadi.

- **Kirish nuqtasi — eMaktab yuqori menyusidagi «SJ DARS JADVALI» bandi**
  (`menyuBandiQosh`, 2B-QISM): TA'LIM bandining kloni, shuning uchun sayt
  uslubini meros oladi. TA'LIM «ta'lim» matni + yonida MULOQOT/O'QITUVCHIGA
  borligi bilan topiladi.
- **Host qoidasi** (`KOPRIK_HOST`): API va cookie `schools.emaktab.uz` da.
  Boshqa subdomenda (emaktab.uz/teachers) faqat menyu bandi qo'yiladi, u
  `https://schools.<ildiz>/v2/schedules/?school=…` ga o'tkazadi (nisbiy
  `/v2/schedules/` 404 bergan edi). `schools.` ichida oyna ISTALGAN
  sahifada ishlaydi.
- **`API.initUmumiy()`** — sxema sahifasisiz ishlaydi: `school` URL'dan
  yoki havolalardan, `xss` joriy sahifadan → ro'yxat sahifasidan →
  `xssOvla()` (v1.15.2: sinf, chorak, tahrirlash sahifalari, dars formasi,
  oxirida yashirin iframe; foydalanuvchi hech qayerga o'tmaydi).
  `init()` endi `schedule` yo'q bo'lsa xato
  bermaydi; sxema `sinfniJoylashtir()` ichida sinfma-sinf beriladi
  (`API.scheduleId/groupId/band/bosh` qayta sozlanadi, `fanlar` birinchi
  formadan olinadi).
- **Choraklar** `choraklarOqi(group)` — ko'p manbali (v1.15): joriy
  sahifa → sinfning `generator` sahifasi → `/v2/schedules/view?school&group`
  sahifasi (jonli maktabda yorliqlar aynan shu yerda, generator'da emas —
  02.11.2026 da «topilmadi» shu sababdan). `choraklarDomdan()` id'ni
  havoladan, bo'lmasa atributlardan, bo'lmasa xom HTML'dan oladi; faol
  (havolasiz) yorliq id'si boshqa yorliq sahifasidan. Topilgan ro'yxat
  `LS_CHORAK` da eslab qolinadi; topilmasa jurnalga `tashxis` chiqadi.
  Sxema nomi chorak nomiga ergashadi (`chorakNomSinxron`), qo'lda
  o'zgartirilsa ergashmaydi.
- **Sxema tanlovi sinf qatorida.** `sxemalarYukla()` fon rejimida har
  fayl sinfi uchun tanlangan chorakdagi sxemalarni o'qiydi (`q.sxemalar`),
  qatorda `<select>` chiqadi: mavjud sxemalar + «＋ «N chorak» (yo'q bo'lsa
  yaratiladi)». Odatiy tanlov — nomi mos sxema. `q.sxemaId` joylashda
  ustun; `""` yoki noma'lum bo'lsa nom bo'yicha, bo'lmasa yaratiladi.
  Amal boshlanganda fon yuklash to'xtaydi (`sxSeq`, `ishKetyapti`).
- **Sinov** (`sinovApi`) birinchi tanlangan sinfda nomlarni tekshiradi,
  hech narsa yozmaydi; sxemasi yo'q sinfda sinov sxema yaratmaydi.
- Node yo'q mashinada butun skript headless Chrome'da `fetch` mock bilan
  uchdan-uchiga sinaldi (soxta ro'yxat/generator/forma/ajax javoblari) —
  sxema yaratish, band katakni o'tkazish, 2 dars joylash tekshirildi.

#### Sxema yaratish va «Hamma sinfga» (18.09.2026)

⚠️ **SXEMA YARATISH XHR EMAS, ODDIY FORMA YUBORISHI.** «🔍 O'rganish»
yozuvi uni ushlay olmadi — brauzer navigatsiyasi `fetch`/`XMLHttpRequest`
hook'lariga tushmaydi, yozuvda faqat Yandex metrikasi qoldi. Lekin
URL'lar hammasini oshkor qildi:

```
…/generator?school=&group=&view=new&period=      ← forma sahifasi
…/generator?school=&group=&view=edit&schedule=<YANGI>&message=schedulecreated
```

Shuning uchun `sxemaYarat()` formani o'zi o'qiydi (barcha maydon, jumladan
yashirin token, qaytariladi; birinchi matn maydoniga nom yoziladi) va
natijaviy URL'dan yangi `schedule` id'sini oladi.

**Bundan chiqadigan qoida:** yozuvchi faqat AJAX'ni ko'radi. Sahifa
almashtiradigan amalni o'rganish kerak bo'lsa — URL'lar zanjiriga qarang,
yozuv tanasi bo'sh chiqadi.

⚠️ **EKSPORT SMENAGA SIG'MAGAN DARSNI JIMGINA TASHLAB KETARDI.**
`buildEmaktabPayload()` sinfning vaqt bandlarini faqat `ts.classIds`
(smena) bo'yicha olardi. Jadval smena o'zgartirilishidan OLDIN tuzilgan
bo'lsa, dars endi «ruxsat etilmagan» bandda turadi va eksport uni
ko'rmasdi: sahifada sinf tanlangan ko'rinar, paketda esa `0 dars` bo'lib
chiqardi — «🏫 Hamma sinfga» jonli maktabda `1/1` bo'lib tugadi.
Endi `slotsWithLessons()` sinfda HAQIQATAN darsi bor bandlarni ham
qo'shadi (faqat qo'shadi, hech narsa yo'qotmaydi). **Ekrandagi
«N dars» hisobi (`darsSoni`) jadvaldan to'g'ridan-to'g'ri sanaydi,
eksport esa bandlar bo'ylab yuradi — ikkisi ajralib ketsa dars
yo'qoladi; yangi eksport yo'li qo'shsangiz shu juftlikni tekshiring.**

⚠️ **`view=new` SAHIFASIDA BIR NECHTA FORMA BOR.** `doc.querySelector("form")`
birinchisini — sarlavhadagi qidiruv formasini — olardi, unda matn maydoni
yo'q va HAMMA sinf «formada nom maydoni topilmadi» deb rad etilardi
(jonli maktabda butun «Hamma sinfga» shu sababdan ishlamadi). Endi forma
`nomMaydoni()` bo'yicha tanlanadi: nomlangan matn maydoni bori, ular bir
nechta bo'lsa `__RequestVerificationToken` lisi. Forma topilmasa xato
xabarining o'ziga sahifadagi formalar va maydonlar ro'yxati qo'shiladi —
keyingi safar konsolda qidirib o'tirmaslik uchun.

⚠️ **«🏫 Hamma sinfga» MAVJUD SXEMADA FAQAT BO'SH KATAKLARGA YOZADI.**
`sxemaBandKataklar()` sxemaning `view=edit` sahifasini o'qib band
`d<kun>_<soat>` kataklar TO'PLAMINI qaytaradi; o'sha kataklardagi darslar
o'tkazib yuboriladi (`oldindan bor edi`), qolgani joylanadi — ya'ni qayta
yurish xavfsiz va faqat tushmay qolganlarni to'ldiradi. **Noaniqlik
(`null`) — sxemaga tegilmaydi.** Ilgari ichida bitta dars bo'lsa ham
butun sxema o'tkazib yuborilar, 34/35 tushgan sinfning qolgan darsini
keyin qo'yib bo'lmasdi. «Tizimli xatoda to'xtash» qoidasi qayta yurishda
ishlamasin deb `oldindan === 0` sharti qo'shilgan. Darsi bor katakka
yozish alohida belgi bilan, ONGLI ravishda yoqiladi.

⚠️ **eMAKTAB FAN NOMINI ~20 BELGIGA KESADI VA SO'ZLARNI QISQARTIRADI:**
«Dav-t va huquq asos.», «Chaqiruvga qadar bosh». Ichma-ich qidiruv buni
topmaydi (jonli maktabda 21 dars tushmadi, 21.09.2026). `abbrevMatch()`
so'zma-so'z solishtiradi: qisqa so'z (`-t`, nuqta tashlanadi) to'liq
so'zning boshi bo'lishi shart, ≥ yarmi va ≥8 belgi mos kelsin. Ikkala
nusxada (`emaktabNames.js` + ko'prik) bir xil. Bir nechta nomzod qolsa
tavakkal qilinmaydi.

⚠️ **Sinf almashganda `API.fanKesh` TOZALANISHI SHART** — keshdagi
`guruhlar` (subgroup) ro'yxati sinfga xos, begona sinfniki ishlatilsa
dars noto'g'ri guruhga tushadi. `band` va `bosh` ham shu bilan tozalanadi.

**Tizimli xatoda to'xtaydi:** bir sinfda birorta dars joylashmasa qolgan
42 sinfda ham joylashmaydi, shuning uchun sikl uziladi.

⚠️ **O'QUVCHILAR SKRIPTI v0.8.5 — SESSIYA KEEP-ALIVE VA 🔎 YIQILGANDA ESKI NATIJA.**
Panel ochiq turganda ham eMaktab sessiyasi tugab, «🔎» boshidayoq «Failed
to fetch» bergan (22.09.2026). Endi `schoolId` bor sahifada har daqiqa
tekshiriladi: oxirgi `sahifa()` so'rovidan 3 daqiqa o'tgan bo'lsa
`royxatUrl(1)` fonda bir marta so'raladi (sessiya muddati uzayadi); login
sahifasiga yo'naltirilsa jurnalga bir marta «F5 / qayta kiring» ogohi.
`sessiyaniTikla()` faqat SSO cookie tirik bo'lsa ishlaydi — u ham tugagan
bo'lsa foydalanuvchi login/parol bilan qayta kirishi shart. «🔎» `natija =
null` qilib boshlaydi; xato bo'lsa endi `natijaTikla()` bilan saqlangan
natija xotiraga qaytariladi, «🚀» qayta kirishdan keyin davom etadi.

⚠️ **O'QUVCHILAR SKRIPTI v0.8.6 — SERVER RAD ETGAN BOLA QAYTA URINILMAYDI.**
22.09.2026 dagi «0 bajarildi, 6 xato»: oltalasi ham tug'ilgan sana —
Turonda 2026-yil (xato kiritilgan) yoki 2020-yil kuzi (eMaktab: «31 dekabr
2026 da 7 yoshga to'lmagan — 1-sinfga qabul qilinmaydi, O'RQ 9-modda»).
Har yurishda qayta yuborilib, `ok===0 && xato>=2` qoidasi bilan butun
yurishni to'xtatardi. Endi: (1) `tugilganMuammosi(t)` — 2 yildan yosh /
kelajak sana / 1-sinf uchun 7 yoshga to'lmagan bola serverga
yuborilmasdan `x.sabab` bilan belgilanadi; (2) server «formani qayta
ko'rsatdi / qabul qilinmadi» desa ham `x.sabab` yoziladi va `natijaSaqla`
— `bajar()` va `hammasiAvto()` `x.sabab` li bolalarni sanamaydi, jurnalga
«o'tkazib yuboriladi» ro'yxati, CSV da sabab ustuni (chiqarishda ham);
(3) «ketma-ket xato» to'xtatishi faqat TIZIMLI xatoda (`topilmadi |
tanilmagan | forma yo'q | tugamadi | kutilmagan xato`). Turon ro'yxati
yangilansa (`_vaqt` o'zgaradi) natija qaytadan tuziladi va yana urinadi.

⚠️ **O'QUVCHILAR SKRIPTI v0.8.7 — CHIQARISH FORMASIDA «BOSHQA BUYRUQ» YO'Q.**
22.09.2026 dagi katta yurish: 793 bajarildi, 500 xato — hammasi chiqarish,
sabab «eduOrderType: «Boshqa buyruq» turi ro'yxatda yo'q». Dismiss
formasining `eduOrderType` ro'yxati faqat 3 variant: «Ta'lim muassasasini
bitirish to‘g‘risidagi buyruq» (305, attestat), «Ta'lim muassasasidan
chiqarish to‘g‘risidagi buyruq», «Ko‘chirish tartibiga muvofiq maktabdan
chiqarish to‘g‘risidagi buyruq». Yaratish/ko'chirish ustalarida 399 «Boshqa
buyruq» bor, chiqarishda yo'q. `chiqarOdam`: avval `boshqaBuyruq()`, topilmasa
`normKey` bo'yicha `/muassasasidanchiqarish/` va `!/bitir|kochir/` — ya'ni
aynan «muassasasidan chiqarish». Bitirish/ko'chirish hech qachon
tanlanmaydi. Qo'shish/ko'chirishda qoida o'zgarmagan: faqat «Boshqa buyruq».

⚠️ **O'QUVCHILAR SKRIPTI v0.8.8 — CHIQARISHDA `dismReason` MAJBURIY.**
306 «Ta'lim muassasasidan chiqarish» buyrug'i bilan server «A'zolikdan
chiqish sababini ko‘rsating!» deb rad etadi (22.09.2026, 22 bola).
`dismReason` ro'yxati: «Boshqa kunduzgi umumiy ta`lim muassasalariga» /
«…nogiron bolalar uchun sinflarga» / «kechki (smenali)…» / «o`rta maxsus
kasb-hunar…» / … `chiqarOdam`: avval `normKey` bo'yicha «boshqa sabab»
varianti, bo'lmasa «Boshqa kunduzgi umumiy ta'lim muassasalariga», bo'lmasa
birinchi bo'sh bo'lmagan. SINOVda to'liq ro'yxat jurnalga chiqadi.
`natijaTikla` «chiqish sababini» sababli eski «rad» belgilarini tozalaydi —
ular qayta uriniladi. `comment` tegilmaydi.
