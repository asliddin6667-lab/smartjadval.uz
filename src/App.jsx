import { useState, useEffect, useRef, useCallback } from "react";
import "./styles/ui-fonts.css";
import "./styles/global.css";
import "./styles/responsive.css";

import Sidebar from "./components/Sidebar";
import PaywallModal from "./components/PaywallModal";
import AuthPage from "./pages/AuthPage";
import Landing from "./pages/Landing";
import SubscriptionPage from "./pages/Subscription";
import DashboardPage from "./pages/Dashboard";
import ClassesPage from "./pages/Classes";
import SubjectsPage from "./pages/Subjects";
import TeachersPage from "./pages/Teachers";
import ClassSubjectsPage from "./pages/ClassSubjects";
import RoomsPage from "./pages/Rooms";
import TimeslotsPage from "./pages/TimeSlots";
import LunchGroupsPage from "./pages/LunchGroups";
import StandardHoursPage from "./pages/StandardHours";
import SchedulePage from "./pages/Schedule";
import SavedSchedulesPage from "./pages/SavedSchedules";
import BackupsPage from "./pages/Backups";
import TeacherReplacePage from "./pages/TeacherReplace";
import TeacherAvailabilityPage from "./pages/TeacherAvailability";
import AnalyticsPage from "./pages/Analytics";
import ImportExportPage from "./pages/ImportExport";
import EmaktabExportPage from "./pages/EmaktabExport";
import UsersPage from "./pages/Users";
import SettingsPage from "./pages/Settings";
import DistrictApp from "./pages/DistrictApp";
import { useToast } from "./hooks/useToast";
import {
  loadData, saveData, loadUserData, saveUserData,
  setActiveUser, purgeOtherUsers, onStorageError,
} from "./services/storageService";
import {
  getCurrentUser, logout, checkSubscription, refreshCurrentUser,
  isPasswordRecoveryUrl, completeForcedPasswordChange, verifySubscription,
} from "./services/authService";
import {
  syncOnLogin, schedulePush, flushPush, cleanupLegacyKeys,
  checkRemote, onRemoteUpdate, onSyncState, startAutoSync, stopAutoSync,
  forceSyncNow, hasUnsyncedChanges,
} from "./services/cloudSync";
import SyncBadge from "./components/SyncBadge";
import { buildDemoSchoolData } from "./utils/demoData";
import { runDueSubstitutions, hasDueSubstitutions, fmtDate } from "./utils/teacherSubstitutions";
import { migrateAlifbeToReading } from "./utils/readingMigration";
import { isLocalOnly, announceMode } from "./services/devMode";

const emptySettings = { schoolName: "", academicYear: "2024-2025" };

// Lokal rejim (npm run dev) — bulut uzilgan, ma'lumot faqat shu brauzerda.
// Qarang: src/services/devMode.js
const LOCAL_ONLY = isLocalOnly();

// =====================================================================
//  NAVIGATSIYA (URL hash bilan)
//
//  Har bir bo'lim URL'da `#/schedule` ko'rinishida saqlanadi. Shu tufayli:
//    • brauzerning "⬅ Orqaga" tugmasi oldingi BO'LIMga qaytaradi
//      (saytdan chiqib ketmaydi yoki Dashboard'ga tashlamaydi),
//    • F5 (yangilash) bosilganda o'sha bo'lim qayta ochiladi,
//    • havolani nusxalab yuborish mumkin.
//
//  Hash ishlatiladi (path emas), chunki GitHub Pages'da server tomonda
//  qayta yo'naltirish yo'q — `/smartjadval.uz/schedule` 404 berardi.
// =====================================================================
const PAGE_IDS = [
  "dashboard", "classes", "subjects", "teachers", "teacherAvailability", "classSubjects",
  "rooms", "timeslots", "lunchGroups", "schedule", "savedSchedules", "teacherReplace",
  "analytics", "importExport", "emaktab", "backups", "users", "standardHours", "settings",
];

function pageFromHash() {
  if (typeof window === "undefined") return null;
  const raw = String(window.location.hash || "").replace(/^#\/?/, "").trim();
  return PAGE_IDS.includes(raw) ? raw : null;
}

function initialPage() {
  const fromHash = pageFromHash();
  if (fromHash) return fromHash;
  const saved = loadData("lastPage", "dashboard");
  return PAGE_IDS.includes(saved) ? saved : "dashboard";
}

// =====================================================================
//  MAHALLIY MA'LUMOTNI O'QISH
//  localStorage sinxron ishlaydi — bu bir necha millisekund oladi.
//  Shuning uchun ilova bulutni kutmasdan darhol ochilishi mumkin.
// =====================================================================
function readLocalData(user) {
  const uid = user.id;
  const data = {
    settings: loadUserData(uid, "settings", { ...emptySettings, schoolName: user.schoolName || "" }),
    classes: loadUserData(uid, "classes", []),
    subjects: loadUserData(uid, "subjects", []),
    teachers: loadUserData(uid, "teachers", []),
    classSubjects: loadUserData(uid, "classSubjects", {}),
    rooms: loadUserData(uid, "rooms", []),
    timeslots: loadUserData(uid, "timeslots", []),
    lunchGroups: loadUserData(uid, "lunchGroups", []),
    shifts: loadUserData(uid, "shifts", []),
    schedule: loadUserData(uid, "schedule", {}),
    savedSchedules: loadUserData(uid, "savedSchedules", []),
    substitutions: loadUserData(uid, "substitutions", []),
  };

  // Demo foydalanuvchida ma'lumot bo'lmasa, platforma to'ldirilgan holda ochiladi.
  if (user.email === "demo@smartjadval.uz" && !data.classes.length) {
    const demo = buildDemoSchoolData();
    return {
      settings: demo.settings,
      classes: demo.classes,
      subjects: demo.subjects,
      teachers: demo.teachers,
      classSubjects: demo.classSubjects,
      rooms: demo.rooms,
      timeslots: demo.timeslots,
      lunchGroups: demo.lunchGroups,
      shifts: demo.shifts || [],
      schedule: demo.schedule,
      savedSchedules: [],
      substitutions: [],
    };
  }

  return data;
}

function hasRealData(d) {
  return !!(d.classes?.length || d.teachers?.length || d.subjects?.length);
}

export default function App() {
  const [currentUser, setCurrentUser] = useState(() => getCurrentUser());
  const [activePage, setActivePage] = useState(() => initialPage());
  const [darkMode, setDarkMode] = useState(() => loadData("darkMode", false));
  const [settings, setSettings] = useState(emptySettings);

  // Birinchi marta hash yozilganda tarixga yangi yozuv qo'shilmasin
  const hashInitDone = useRef(false);

  // =====================================================================
  //  QULFDAN OZOD HUDUDLAR — DOM ATRIBUTI EMAS, ELEMENT HAVOLASI
  //
  //  Mehmon rejimi (obuna yo'q) va bulut qulfi (internet yo'q) butun
  //  <main> ni to'sadi; ayrim elementlargina ochiq qoladi — banner
  //  ichidagi "To'lov qilish" va "Qayta urinish" tugmalari.
  //
  //  ⚠️ Ilgari bu ruxsat DOM ATRIBUTI edi (`data-pw-allow`) va
  //  `el.closest(...)` bilan qidirilardi. Atributni brauzer konsolidan
  //  yozib bo'ladi, ya'ni qulf bitta qator bilan ochilardi:
  //      document.body.setAttribute('data-pw-allow', 'true')
  //  Qidiruvni <main> bilan cheklash yetarli emas — konsolda main
  //  ichidagi elementlarga ham atribut yozib chiqish mumkin:
  //      document.querySelectorAll('main *').forEach(e => e.setAttribute(...))
  //
  //  Endi ruxsat DOM da UMUMAN ko'rinmaydi: element havolasi (ref)
  //  quyidagi WeakSet larga tushadi, tekshiruv esa ajdodlar zanjiri
  //  bo'ylab `has(node)` bilan bajariladi. To'plamlar komponent
  //  yopilmasida (closure) yotadi — konsoldan ularga na yozib, na
  //  ularni o'qib bo'ladi. WeakSet tanlangani bejiz emas: element DOM
  //  dan chiqsa yozuv o'zi tozalanadi.
  //
  //  ⚠️ Yangi "qulfdan ozod" element qo'shsangiz ATRIBUT YOZMANG —
  //  `ref={allowRef}` (ikkala qulf) yoki `ref={pwAllowRef}` bering.
  //
  //  Bu — faqat UI to'sig'i. Haqiqiy himoya server tomonda:
  //  subscription_rls_setup.sql dagi has_active_sub() obunasiz
  //  foydalanuvchiga `schools` / `school_backups` ga YOZDIRMAYDI,
  //  cloudSync esa 42501 xatosini "denied" holatiga aylantiradi.
  // =====================================================================
  const allowNodes = useRef({ pw: new WeakSet(), sync: new WeakSet() });
  const pwAllowRef = useCallback((node) => {
    if (node) allowNodes.current.pw.add(node);
  }, []);
  const allowRef = useCallback((node) => {
    if (!node) return;
    allowNodes.current.pw.add(node);
    allowNodes.current.sync.add(node);
  }, []);

  // Parol tiklash havolasidan kelgan bo'lsa — hamma narsadan oldin
  // yangi parol o'rnatish ekrani ko'rsatiladi.
  const [recoveryMode, setRecoveryMode] = useState(() => isPasswordRecoveryUrl());

  // Landing → Auth o'tish holati: null = landing, "login"/"register" = AuthPage
  const [authView, setAuthView] = useState(null);

  const [classes, setClasses] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [classSubjects, setClassSubjects] = useState({});
  const [rooms, setRooms] = useState([]);
  const [timeslots, setTimeslots] = useState([]);
  const [lunchGroups, setLunchGroups] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [schedule, setSchedule] = useState({});
  // Nomlangan jadval nusxalari — "Saqlangan jadvallar" bo'limi
  const [savedSchedules, setSavedSchedules] = useState([]);
  // Ustoz almashtirish yozuvlari (vaqtinchalik/doimiy) — "Ustoz almashtirish" bo'limi
  const [substitutions, setSubstitutions] = useState([]);
  const [dataReady, setDataReady] = useState(false);

  // Kirishdagi sinxronizatsiya tugadimi? Tugamaguncha bulutga HECH NIMA
  // yuborilmaydi — aks holda ekrandagi eski nusxa bulutdagi yangi
  // ma'lumot ustidan yozilib ketishi mumkin (tortish push'dan sekinroq).
  const [syncDone, setSyncDone] = useState(false);

  // Birinchi marta ochilayotgan qurilma — bulutni kutish shart
  const [firstLoad, setFirstLoad] = useState(false);

  // ——— Bulut holati (o'ng pastdagi nishon va "faqat o'qish" qulfi) ———
  // cloudSync.onSyncState dan keladi: pending | saving | saved | offline | error
  const [syncState, setSyncState] = useState({ state: "idle", message: "", at: 0 });
  const [retrying, setRetrying] = useState(false);

  // ——— Mehmon rejimi holatlari ———
  const [paywallOpen, setPaywallOpen] = useState(false);
  const [showPayPage, setShowPayPage] = useState(false);

  // ——— OBUNANING SERVERDAN TASDIQLANGAN HOLATI ———
  //
  // `checkSubscription()` localStorage keshini o'qiydi, ya'ni uni
  // konsoldan tahrirlab qulfni ochib bo'ladi. Shuning uchun qulf
  // SERVER javobiga bog'lanadi: quyidagi qiymat faqat Supabase'dan
  // keladi va hech qachon keshdan to'ldirilmaydi.
  //
  //   null  — hali tekshirilmadi yoki server javob bermadi (keshga
  //           qaytamiz; bunda bulut ham ishlamayapti, demak
  //           `cloudBlocked` tahrirlashni baribir to'sib turadi)
  //   bool  — server aytgan haqiqiy holat
  const [subBlockedServer, setSubBlockedServer] = useState(null);

  // Demo hisobi qulfdan ozod (`contentLocked` uni chetlab o'tadi),
  // shuning uchun "menmi demo?" degan javob ham SERVERDAN olinadi.
  // Aks holda keshdagi email'ni konsolda "demo@smartjadval.uz" ga
  // almashtirish butun platformani ochib yuborardi.
  //   null — hali tekshirilmadi/server javob bermadi (keshga qaytamiz)
  const [demoServer, setDemoServer] = useState(null);
  const subUserId = currentUser?.id;

  useEffect(() => {
    if (!subUserId || LOCAL_ONLY) return;
    let alive = true;
    const run = () => {
      verifySubscription().then((r) => {
        if (!alive || !r.verified) return;
        setSubBlockedServer(r.blocked);
        setDemoServer(!!r.demo);
      });
    };
    run();
    // Oynaga qaytilganda qayta tekshiramiz — obuna to'langanda
    // foydalanuvchi sahifani yangilamasdan ham ochilishi kerak,
    // muddati tugaganda esa qulf o'z vaqtida tushishi kerak.
    window.addEventListener("focus", run);
    return () => {
      alive = false;
      window.removeEventListener("focus", run);
    };
  }, [subUserId]);

  // ——— Mobil menyu ———
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const { toasts, addToast } = useToast();
  const userId = currentUser?.id;
  // Tuman admini — maktab ma'lumotlari yuklanmaydi va sinxronlanmaydi
  const isDistrictAdmin = currentUser?.role === "district_admin";

  // Ma'lumotni ekranga qo'yish. Ikki joydan chaqiriladi: kirishdagi
  // sinxronizatsiya va bulutdan kelgan yangilanish (boshqa qurilma yozganda).
  // setXxx setterlari o'zgarmaydi — shuning uchun bog'liqliklar bo'sh.
  const applySchoolData = useCallback((d) => {
    setSettings(d.settings);
    setClasses(d.classes);
    setSubjects(d.subjects);
    setTeachers(d.teachers);
    setClassSubjects(d.classSubjects);
    setRooms(d.rooms);
    setTimeslots(d.timeslots);
    setLunchGroups(d.lunchGroups);
    setShifts(d.shifts);
    setSchedule(d.schedule);
    setSavedSchedules(d.savedSchedules || []);
    setSubstitutions(d.substitutions || []);
  }, []);

  // ——— Faol bo'limni URL hash va localStorage'ga yozish ———
  useEffect(() => {
    if (!currentUser || isDistrictAdmin || recoveryMode) return;
    saveData("lastPage", activePage);
    const target = `#/${activePage}`;
    if (typeof window === "undefined") return;
    if (window.location.hash === target) { hashInitDone.current = true; return; }
    if (!hashInitDone.current) {
      // Ilova endi ochildi — tarixga qo'shimcha yozuv qo'shmaymiz
      window.history.replaceState({ page: activePage }, "", target);
      hashInitDone.current = true;
    } else {
      window.history.pushState({ page: activePage }, "", target);
    }
  }, [activePage, currentUser, isDistrictAdmin, recoveryMode]);

  // ——— Brauzerning "Orqaga / Oldinga" tugmalari ———
  useEffect(() => {
    function onPop() {
      const page = pageFromHash();
      setActivePage(page || "dashboard");
      setMobileNavOpen(false);
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Mobil menyu ochiq bo'lganda orqa fon siljimasin
  useEffect(() => {
    if (mobileNavOpen) document.body.classList.add("nav-open");
    else document.body.classList.remove("nav-open");
    return () => document.body.classList.remove("nav-open");
  }, [mobileNavOpen]);

  // Ekran kattalashsa (telefon → kompyuter) menyu holati tozalanadi
  useEffect(() => {
    function onResize() {
      if (window.innerWidth > 900) setMobileNavOpen(false);
    }
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Esc tugmasi menyuni yopadi
  useEffect(() => {
    if (!mobileNavOpen) return;
    function onKey(e) {
      if (e.key === "Escape") setMobileNavOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileNavOpen]);

  // ——— Qaysi rejimda ishlayapmiz? (konsolga bir marta yoziladi) ———
  useEffect(() => { announceMode(); }, []);

  // ——— Doimiy saqlash (persistent storage) ———
  useEffect(() => {
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().then((granted) => {
        console.log(
          granted
            ? "✅ Doimiy saqlash yoqildi"
            : "⚠️ Doimiy saqlash hozircha berilmadi"
        );
      }).catch(() => {});
    }
  }, []);

  // ——— Sahifa yopilishidan oldin bulutga yuborish ———
  useEffect(() => {
    function onHide() {
      if (document.visibilityState === "hidden") flushPush().catch(() => {});
    }
    window.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
    };
  }, []);

  // ——— Bulut holatini kuzatish (nishon + "faqat o'qish" qulfi) ———
  useEffect(() => onSyncState(setSyncState), []);

  // ——— Brauzer xotirasiga yozib bo'lmadi ———
  // storageService endi xato CHIQARMAYDI (aks holda React butun
  // daraxtni yechib tashlar va ekran oq bo'lib qolardi), lekin
  // foydalanuvchi buni bilishi kerak: bulut ishlayveradi, mahalliy
  // kesh esa eskirgan bo'lib qoladi.
  useEffect(() => {
    let lastWarn = 0;
    return onStorageError((info) => {
      if (Date.now() - lastWarn < 30000) return;   // toast yomg'iri bo'lmasin
      lastWarn = Date.now();
      addToast(
        info?.reason === "quota"
          ? "Brauzer xotirasi to'ldi — ma'lumot faqat bulutga saqlanmoqda. Keraksiz saqlangan jadvallarni o'chiring"
          : "Brauzer xotirasiga yozib bo'lmadi — ma'lumot bulutga saqlanmoqda",
        "warning"
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ——— Yuborilmagan o'zgarish bilan sahifani yopishga urinish ———
  // Brauzer o'zining standart ogohlantirishini ko'rsatadi.
  useEffect(() => {
    if (!userId || isDistrictAdmin || LOCAL_ONLY) return;
    function onBeforeUnload(e) {
      if (!hasUnsyncedChanges(userId)) return;
      flushPush().catch(() => {});
      e.preventDefault();
      e.returnValue = "";
      return "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [userId, isDistrictAdmin]);

  // Yuklanganda profil serverdan yangilanadi
  useEffect(() => {
    if (!currentUser) return;
    refreshCurrentUser().then((fresh) => {
      if (!fresh) {
        setCurrentUser(null);
      } else if (
        fresh.subscription?.status !== currentUser.subscription?.status ||
        fresh.subscription?.expiresAt !== currentUser.subscription?.expiresAt ||
        fresh.email !== currentUser.email ||
        fresh.role !== currentUser.role ||
        fresh.districtId !== currentUser.districtId ||
        fresh.mustChangePassword !== currentUser.mustChangePassword
      ) {
        setCurrentUser(fresh);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  // =====================================================================
  //  MA'LUMOTLARNI YUKLASH — "LOCAL-FIRST"
  //
  //  Ilgari: bulut javob bermaguncha to'liq ekranli "yuklanmoqda"
  //  turardi. Mumbay serveridan 2 MB blob kelguncha 3-8 soniya —
  //  har safar kirganda.
  //
  //  Endi: localStorage'dan darhol o'qib, ilova OCHILADI. Bulut
  //  sinxronizatsiyasi fonda ketadi va faqat haqiqatan yangi
  //  ma'lumot kelgandagina ekran yangilanadi.
  //
  //  To'liq ekranli kutish faqat bitta holatda qoladi: bu qurilmada
  //  hali hech qanday ma'lumot yo'q (birinchi kirish).
  // =====================================================================
  useEffect(() => {
    if (!currentUser) return;

    // Tuman admini maktab ma'lumotlari bilan ishlamaydi —
    // sinxronizatsiya va localStorage yuklash unga kerak emas.
    if (currentUser.role === "district_admin") {
      setDataReady(false);
      setFirstLoad(false);
      return;
    }

    let cancelled = false;
    // Yangi seans — sinxronizatsiya tugamaguncha push qulflanadi
    setSyncDone(false);

    // ——— BOSHQA PROFILLARNING MAHALLIY KESHINI TOZALASH ———
    // Bitta brauzerda ikkinchi maktab hisobi ochilsa, birinchisining
    // jadvali localStorage'da qolib ketardi. Ikkitasi birgalikda
    // brauzer kvotasini (~5 MB) to'ldirar va keyingi har bir yozuv
    // xato berardi — ekran oq bo'lib qolar, "Saqlanmoqda..." nishoni
    // esa abadiy qotib turardi.
    //
    // Bulut yagona haqiqat manbai, shuning uchun boshqa profilning
    // keshini o'chirish xavfsiz: u qayta kirganda hammasi bulutdan
    // yuklanadi. Bulutga yuborilmagan o'zgarishi bor profilga
    // TEGILMAYDI (purgeOtherUsers ichida tekshiriladi).
    setActiveUser(currentUser.id);
    try {
      const cleaned = purgeOtherUsers(currentUser.id);
      if (cleaned.users) {
        console.log(
          `🧹 ${cleaned.users} ta boshqa profil keshi tozalandi (${cleaned.freedKb} KB bo'shadi)`
        );
      }
    } catch { /* tozalash ixtiyoriy — ilova baribir ochiladi */ }

    const applyData = applySchoolData;

    function finishBoot() {
      // Oxirgi ochilgan bo'lim tiklanadi (URL hash ustunroq).
      // "users" faqat superadmin uchun — boshqasiga dashboard beriladi.
      const restored = initialPage();
      const superOnlyPages = ["users", "standardHours"];
      setActivePage(
        superOnlyPages.includes(restored) && currentUser.role !== "superadmin" ? "dashboard" : restored
      );
      setPaywallOpen(false);
      setShowPayPage(false);
      setMobileNavOpen(false);
    }

    // ——— 1) MAHALLIY NUSXANI DARHOL KO'RSATAMIZ ———
    const local = readLocalData(currentUser);
    const localHasData = hasRealData(local);

    if (localHasData) {
      applyData(local);
      setDataReady(true);
      setFirstLoad(false);
      finishBoot();
    } else {
      // Bu qurilmada ma'lumot yo'q — bulutni kutishdan boshqa chora yo'q
      setDataReady(false);
      setFirstLoad(true);
    }

    // ——— 2) BULUT BILAN SINXRONIZATSIYA — FONDA ———
    (async () => {
      // Eski `edujadval_` prefiksli kalitlar joyni behuda egallaydi
      try {
        const c = cleanupLegacyKeys();
        if (c.removed) console.log(`🧹 ${c.removed} ta eski kalit tozalandi (${c.freedKb} KB)`);
      } catch { /* ignore */ }

      let syncResult = { action: "skip" };
      try {
        syncResult = await syncOnLogin(currentUser);
      } catch {
        syncResult = { action: "offline" };
      }
      if (cancelled) return;

      // Bulutdan yangi ma'lumot kelgan bo'lsa — ekranni yangilaymiz.
      // Boshqa hollarda mahalliy nusxa allaqachon to'g'ri, tegmaymiz.
      if (syncResult.action === "pulled" || syncResult.action === "merged" || !localHasData) {
        const fresh = readLocalData(currentUser);
        applyData(fresh);
        if (!localHasData) finishBoot();
      }

      setDataReady(true);
      setFirstLoad(false);
      setSyncDone(true);

      if (syncResult.action === "offline") {
        addToast(
          "Bulutga ulanib bo'lmadi — faqat o'qish rejimi (o'zgartirish bloklandi)",
          "warning"
        );
      } else if (syncResult.action === "recovered") {
        addToast("Saqlanmagan o'zgarishlar bulutga yuborildi ✓", "success");
      } else if (syncResult.action === "merged") {
        // Kalitma-kalit birlashtirildi. Konflikt bo'lsa — yutqazgan nusxa
        // "Zaxira nusxalar" sahifasida turadi, yo'qolmaydi.
        addToast(
          syncResult.conflicted?.length
            ? "Boshqa qurilmadagi o'zgarishlar qo'llandi. Shu qurilmadagi eski nusxa «Zaxira nusxalar» bo'limida saqlandi"
            : "Ma'lumotlar bulut bilan birlashtirildi ✓",
          syncResult.conflicted?.length ? "warning" : "success"
        );
      } else if (syncResult.action === "pulled" && localHasData) {
        addToast("Ma'lumotlar bulutdan yangilandi", "info");
      }
    })();

    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser]);

  // =====================================================================
  //  SEANS DAVOMIDA YANGILANISH
  //  Ilova oynasi yana faollashganda bulut tekshiriladi. Boshqa
  //  qurilmada o'zgarish bo'lgan bo'lsa — u darhol ekranga tushadi,
  //  qayta kirishni kutish shart emas.
  //
  //  Shu qurilmada yuborilmagan o'zgarish bo'lsa, checkRemote hech
  //  narsa qilmaydi — foydalanuvchi yozayotgan narsa ustidan yozilmaydi.
  // =====================================================================
  useEffect(() => {
    if (!userId || isDistrictAdmin || !dataReady || !syncDone) return;
    if (currentUser?.email === "demo@smartjadval.uz") return;

    const off = onRemoteUpdate((info) => {
      applySchoolData(readLocalData(currentUser));
      addToast(
        info?.merged
          ? "O'zgarishlar bulut bilan birlashtirildi"
          : "Ma'lumotlar boshqa qurilmadan yangilandi",
        "info"
      );
    });

    // "Qorovul": har 10 soniyada yuborilmagan o'zgarishni jo'natadi yoki
    // bulutni tekshiradi; oyna faollashganda va internet qaytganda darhol.
    startAutoSync(userId);
    checkRemote(userId, { force: true }).catch(() => {});

    return () => {
      off();
      stopAutoSync();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, isDistrictAdmin, dataReady, syncDone]);

  // ——— localStorage'ga saqlash (avvalgidek, sinxron) ———
  useEffect(() => { if (userId && dataReady) saveUserData(userId, "classes", classes); }, [userId, dataReady, classes]);
  useEffect(() => { if (userId && dataReady) saveUserData(userId, "subjects", subjects); }, [userId, dataReady, subjects]);
  useEffect(() => { if (userId && dataReady) saveUserData(userId, "teachers", teachers); }, [userId, dataReady, teachers]);
  useEffect(() => { if (userId && dataReady) saveUserData(userId, "classSubjects", classSubjects); }, [userId, dataReady, classSubjects]);
  useEffect(() => { if (userId && dataReady) saveUserData(userId, "rooms", rooms); }, [userId, dataReady, rooms]);
  useEffect(() => { if (userId && dataReady) saveUserData(userId, "timeslots", timeslots); }, [userId, dataReady, timeslots]);
  useEffect(() => { if (userId && dataReady) saveUserData(userId, "lunchGroups", lunchGroups); }, [userId, dataReady, lunchGroups]);
  useEffect(() => { if (userId && dataReady) saveUserData(userId, "shifts", shifts); }, [userId, dataReady, shifts]);
  useEffect(() => { if (userId && dataReady) saveUserData(userId, "schedule", schedule); }, [userId, dataReady, schedule]);
  useEffect(() => { if (userId && dataReady) saveUserData(userId, "savedSchedules", savedSchedules); }, [userId, dataReady, savedSchedules]);
  useEffect(() => { if (userId && dataReady) saveUserData(userId, "substitutions", substitutions); }, [userId, dataReady, substitutions]);
  useEffect(() => { if (userId && dataReady) saveUserData(userId, "settings", settings); }, [userId, dataReady, settings]);
  useEffect(() => { saveData("darkMode", darkMode); }, [darkMode]);

  // ——— BULUTGA YUBORISH (debounce bilan) ———
  useEffect(() => {
    if (!userId || !dataReady || !syncDone || isDistrictAdmin) return;
    if (currentUser?.email === "demo@smartjadval.uz") return; // demo bulutga yozilmaydi
    schedulePush(userId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    userId, dataReady, syncDone,
    classes, subjects, teachers, classSubjects, rooms,
    timeslots, lunchGroups, shifts, schedule, settings, savedSchedules, substitutions,
  ]);

  useEffect(() => {
    if (darkMode) document.body.classList.add("dark-mode");
    else document.body.classList.remove("dark-mode");
  }, [darkMode]);

  // ——— Zaxira nusxadan tiklangan ma'lumotni ekranga qo'yish ———
  // cloudSync.restoreBlob localStorage'ga yozib, bulutga ham yuborgan —
  // bu yerda faqat React holati yangilanadi.
  const handleRestoreVersion = useCallback((blob) => {
    if (!blob) return;
    applySchoolData({
      settings: blob.settings && Object.keys(blob.settings).length ? blob.settings : emptySettings,
      classes: blob.classes || [],
      subjects: blob.subjects || [],
      teachers: blob.teachers || [],
      classSubjects: blob.classSubjects || {},
      rooms: blob.rooms || [],
      timeslots: blob.timeslots || [],
      lunchGroups: blob.lunchGroups || [],
      shifts: blob.shifts || [],
      schedule: blob.schedule || {},
      savedSchedules: blob.savedSchedules || [],
      substitutions: blob.substitutions || [],
    });
  }, [applySchoolData]);

  // ——— Bulutga qayta ulanishga urinish (nishondagi tugma) ———
  async function handleRetrySync() {
    if (!userId || retrying) return;
    setRetrying(true);
    try {
      const res = await forceSyncNow(userId);
      if (res.ok) {
        applySchoolData(readLocalData(currentUser));
        addToast("Bulut bilan aloqa tiklandi ✓", "success");
      } else {
        addToast("Hali ham ulanib bo'lmadi — internetni tekshiring", "error");
      }
    } finally {
      setRetrying(false);
    }
  }

  async function handleLogout() {
    // Chiqishdan oldin yuborilmagan o'zgarishlarni bulutga jo'natamiz
    try { await flushPush(); } catch { /* internet yo'q — mahalliy qoladi */ }
    stopAutoSync();
    setActiveUser(null);
    logout();
    setCurrentUser(null);
    setDataReady(false);
    setSyncDone(false);
    setFirstLoad(false);
    setPaywallOpen(false);
    setShowPayPage(false);
    setMobileNavOpen(false);
    // Navigatsiya holati tozalanadi — keyingi kirishda Dashboard ochiladi
    setActivePage("dashboard");
    saveData("lastPage", "dashboard");
    hashInitDone.current = false;
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }

  function handleNavigate(pageId) {
    setActivePage(pageId);
    setMobileNavOpen(false);
  }

  // =====================================================================
  //  ⚠️ HOOK'LAR — ERTA `return`LARDAN OLDIN TURISHI SHART
  //
  //  Quyidagi hisob-kitoblar va ustoz almashtirish `useState`/`useEffect`
  //  lari ilgari "Ma'lumotlar yuklanmoqda..." ekranidan KEYIN turardi.
  //  Birinchi kirishda (bu qurilmada kesh yo'q) ilova avval to'liq
  //  daraxtni chizar, keyin `firstLoad` yonib erta `return` ga tushar
  //  va hook soni kamayib qolardi → React #300 ("Rendered fewer hooks
  //  than expected") — foydalanuvchi "Ilovada kutilmagan xato" ekranini
  //  ko'rardi. Chiqish/kirishda ham xuddi shu yo'l bilan buzilardi.
  //
  //  QOIDA: bu komponentda birorta hook `if (...) return` lardan pastda
  //  turmasin. Yangi hook qo'shsangiz — shu chiziqdan YUQORIGA yozing.
  //  `currentUser` bu yerda null bo'lishi mumkin — `?.` bilan o'qiladi.
  //  CI da `npm run check:hooks` (react-hooks/rules-of-hooks) shuni
  //  deploy'dan oldin tekshiradi.
  // =====================================================================
  // ——— Obuna nazorati ———
  // `subState` — faqat KO'RSATKICH uchun (qolgan kunlar, banner matni).
  // QULF esa serverdan keladi: `subBlockedServer` null bo'lganda
  // (server javob bermadi) keshga qaytamiz, aks holda server ustun.
  const subState = checkSubscription(currentUser);
  const locked = subBlockedServer === null ? subState.blocked : subBlockedServer;

  // =====================================================================
  //  BULUT QULFI — "FAQAT O'QISH" REJIMI
  //
  //  Bulutga yozib bo'lmayotgan bo'lsa (internet yo'q, server javob
  //  bermayapti) tahrirlash BLOKLANADI. Sabab: mahalliy nusxa bulutdan
  //  ajralib ketsa, keyin qaysidir qurilma ikkinchisining ishini bosib
  //  o'tadi — aynan shu ma'lumot yo'qotishga olib kelgan edi.
  //
  //  Ma'lumotni KO'RISH, Excel'ga chiqarish va chop etish ishlayveradi.
  // =====================================================================
  // Server javob bergan bo'lsa — uning so'zi; bermagan bo'lsa keshga
  // qaytamiz (bunda bulut ham ishlamayapti, ya'ni tahrirlash baribir
  // `cloudBlocked` bilan to'silgan).
  const isDemoUser = demoServer === null
    ? currentUser?.email === "demo@smartjadval.uz"
    : demoServer;

  // =====================================================================
  //  OBUNASIZ FOYDALANUVCHIGA SAHIFALAR RENDER QILINMAYDI
  //
  //  Ilgari sahifalar to'liq chizilar, ustidan esa `guardClick`
  //  bosishlarni ushlab turardi. Bunday "ustidan qo'yilgan" qulf
  //  printsipial ravishda ishonchsiz: DOM ham, React holati ham
  //  brauzerda, ya'ni qorovulni chetlab o'tish uchun bitta qator
  //  yetardi (aynan shu bo'lgan: `document.body.setAttribute(...)`).
  //
  //  Endi qulf TUZILMAVIY: obuna yo'q bo'lsa `renderPage()` umuman
  //  chaqirilmaydi — bosiladigan narsaning o'zi yo'q. Buni ochish
  //  uchun React holatini o'zgartirish kerak, u esa serverdan kelgan
  //  `subBlockedServer` ga bog'langan.
  //
  //  Demo hisobi ozod — u ko'rgazma uchun, obunasi bo'lmasligi normal.
  //  (Demo ekanligi ham serverdan tasdiqlanadi — yuqoriga qarang.)
  // =====================================================================
  const cloudBlocked =
    !LOCAL_ONLY && !isDemoUser &&
    (syncState.state === "offline" || syncState.state === "error");

  // ——— OBUNA QULFI (server tomondan) ———
  // Server yozishni RAD ETDI: subscription_rls_setup.sql dagi
  // has_active_sub() obunasiz foydalanuvchiga schools jadvaliga
  // yozishga ruxsat bermaydi.
  //
  // Bu "internet yo'q" EMAS. Ilgari ikkalasi ham "offline" holatiga
  // tushar va foydalanuvchi internetini bekorga tekshirib, "sayt
  // buzuq" deb qo'ng'iroq qilardi. Endi sabab ochiq aytiladi va
  // to'lov sahifasiga yo'l ko'rsatiladi.
  const subBlocked = !LOCAL_ONLY && !isDemoUser && syncState.state === "denied";

  // Sahifalar umuman render qilinmaydigan holat. Ikki manba ham SERVERNIKI:
  //   • `locked` — profil so'rovi (verifySubscription) aytgan holat;
  //   • `subBlocked` — bulut YOZISHNI rad etdi (RLS: has_active_sub()).
  // Ikkinchisi muhim: profil so'rovini brauzerda to'sib qo'yish mumkin
  // (o'shanda keshga qaytamiz), lekin serverning "yozishga ruxsat yo'q"
  // javobini soxtalashtirib bo'lmaydi — obuna yo'qligining haqiqiy isboti.
  const contentLocked = (locked || subBlocked) && !isDemoUser;

  // Kirishdagi sinxronizatsiya hali tugamagan (odatda 1 soniyacha).
  // Shu paytda kiritilgan o'zgarish bulutdan kelayotgan nusxa ostida
  // qolib ketishi mumkin — shuning uchun qisqa vaqt kutdiramiz.
  const syncPending = !LOCAL_ONLY && !isDemoUser && dataReady && !syncDone;

  // =====================================================================
  //  USTOZ ALMASHTIRISH — MUDDATI KELGANLARNI AVTOMATIK BAJARISH
  //
  //  Vaqtinchalik almashtirish (sanadan sanagacha) muddati tugasa darslar
  //  ESKI ustozga o'zi qaytadi; boshlanish sanasi kelganlar o'zi qo'llanadi.
  //  Tekshiruv: ma'lumot yuklanganda, oyna faollashganda va har daqiqada
  //  (tungi almashuv uchun). Faqat o'qish rejimida (bulut yo'q, obuna
  //  tugagan, kirishdagi sinxron tugamagan) HECH NARSA qilinmaydi —
  //  aks holda o'zgarish bulutga bormay, keyin bulut nusxasi ostida
  //  qolib ketardi.
  //  [teacherSubstitutions.js](./utils/teacherSubstitutions.js)
  // =====================================================================
  const [subsTick, setSubsTick] = useState(0);
  useEffect(() => {
    // Landing/kirish ekranida (foydalanuvchi yo'q) taymer kerak emas
    if (!userId) return;
    const bump = () => setSubsTick((t) => t + 1);
    const timer = setInterval(bump, 60 * 1000);
    window.addEventListener("focus", bump);
    document.addEventListener("visibilitychange", bump);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", bump);
      document.removeEventListener("visibilitychange", bump);
    };
  }, [userId]);

  useEffect(() => {
    if (!userId || isDistrictAdmin || !dataReady) return;
    if (syncPending || cloudBlocked || subBlocked || contentLocked) return;
    if (!hasDueSubstitutions(substitutions)) return;

    const res = runDueSubstitutions({
      substitutions, schedule, classSubjects, timeslots, teachers, classes, lunchGroups,
    });
    if (!res.changed) return;

    setSchedule(res.schedule);
    setClassSubjects(res.classSubjects);
    setSubstitutions(res.substitutions);

    const nameOf = (id) => teachers.find((t) => t.id === id)?.name || "ustoz";
    res.events.forEach((ev) => {
      const s = ev.sub;
      if (ev.type === "reverted") {
        const r = ev.summary || {};
        const issues = [];
        if (r.conflicts > 0) issues.push(`${r.conflicts} soatda ustoz ziddiyati`);
        if (r.missing > 0) issues.push(`${r.missing} dars topilmadi`);
        addToast(
          `Vaqtinchalik almashtirish tugadi (${fmtDate(s.endDate)}): darslar ${nameOf(s.oldTeacherId)}ga qaytarildi`
            + (issues.length ? ` — ${issues.join(", ")}, jadvalni tekshiring` : " ✓"),
          issues.length ? "warning" : "success"
        );
      } else if (ev.type === "applied") {
        addToast(
          `Rejalashtirilgan almashtirish boshlandi: ${nameOf(s.oldTeacherId)} → ${nameOf(s.newTeacherId)} (${fmtDate(s.startDate)} – ${fmtDate(s.endDate)})`,
          "info"
        );
      } else if (ev.type === "skipped") {
        addToast(
          `Rejalashtirilgan almashtirish (${nameOf(s.oldTeacherId)} → ${nameOf(s.newTeacherId)}) muddati o'tib ketgani uchun qo'llanmadi`,
          "warning"
        );
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, isDistrictAdmin, dataReady, syncPending, cloudBlocked, subBlocked, contentLocked, substitutions, subsTick]);

  // =====================================================================
  //  BIR MARTALIK KO'CHIRISH: 2–4 sinflarda «Alifbe» → «O'qish» / «Чтение»
  //  [readingMigration.js](./utils/readingMigration.js). Bayroq
  //  settings.migrations.alifbeReading bulutga ham ketadi — boshqa
  //  qurilmada qayta ishlamaydi va foydalanuvchi keyin Alifbeni ONGLI
  //  yoqsa, unga qarshi kurashmaydi. Faqat yozish mumkin bo'lganda.
  // =====================================================================
  useEffect(() => {
    if (!userId || isDistrictAdmin || !dataReady) return;
    if (syncPending || cloudBlocked || subBlocked || contentLocked) return;
    if (settings?.migrations?.alifbeReading) return;
    const res = migrateAlifbeToReading({ classes, subjects, teachers, classSubjects, schedule, uid: userId });
    if (res.changed) {
      setSubjects(res.subjects);
      setTeachers(res.teachers);
      setClassSubjects(res.classSubjects);
      if (res.schedule !== schedule) setSchedule(res.schedule);
      const st = res.stats;
      addToast(
        `2–4 sinflarda «Alifbe» o'rniga «O'qish» / «Чтение» qo'yildi: ${st.classes} ta sinf` +
          (st.lessons ? `, jadvalda ${st.lessons} ta dars` : "") +
          (st.created.length ? ` (yangi fan: ${st.created.join(", ")})` : ""),
        "info"
      );
    }
    setSettings((p) => ({ ...p, migrations: { ...(p?.migrations || {}), alifbeReading: Date.now() } }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, isDistrictAdmin, dataReady, syncPending, cloudBlocked, subBlocked, contentLocked, settings?.migrations?.alifbeReading]);

  // ——— PAROL TIKLASH EKRANI (hamma narsadan ustun) ———
  if (recoveryMode) {
    return (
      <AuthPage
        initialMode="reset"
        onAuth={(u) => { setRecoveryMode(false); setCurrentUser(u); }}
      />
    );
  }

  if (!currentUser) {
    // Avval landing (marketing) sahifa ko'rsatiladi; "Kirish" yoki
    // "Ro'yxatdan o'tish" bosilganda AuthPage ochiladi.
    if (!authView) {
      return (
        <Landing
          onLogin={() => setAuthView("login")}
          onRegister={() => setAuthView("register")}
        />
      );
    }
    return (
      <AuthPage
        onAuth={setCurrentUser}
        initialMode={authView}
        onBack={() => setAuthView(null)}
      />
    );
  }

  // ——— MAJBURIY PAROL ALMASHTIRISH ———
  // Superadmin vaqtinchalik parol o'rnatgan bo'lsa, foydalanuvchi
  // yangi parol qo'ymaguncha platformaga kirolmaydi.
  if (currentUser.mustChangePassword) {
    return (
      <ForcePasswordChange
        user={currentUser}
        onDone={(fresh) => setCurrentUser(fresh)}
        onLogout={handleLogout}
      />
    );
  }

  // ——— TUMAN ADMINI PANELI ———
  if (isDistrictAdmin) {
    return (
      <DistrictApp
        currentUser={currentUser}
        onLogout={handleLogout}
        darkMode={darkMode}
        setDarkMode={setDarkMode}
        toasts={toasts}
        addToast={addToast}
      />
    );
  }

  // ——— BIRINCHI KIRISH: bu qurilmada ma'lumot yo'q, bulutni kutamiz ———
  // Mahalliy nusxa bor bo'lsa bu ekran umuman ko'rsatilmaydi.
  if (firstLoad && !dataReady) {
    return (
      <div style={{
        minHeight: "100vh", display: "flex", flexDirection: "column",
        alignItems: "center", justifyContent: "center", gap: 14,
        background: "linear-gradient(135deg,#0f172a,#1e1b4b)", color: "#fff",
      }}>
        <div style={{ fontSize: 40 }}>☁️</div>
        <div style={{ fontSize: 16, fontWeight: 700 }}>Ma'lumotlar yuklanmoqda...</div>
        <div style={{ fontSize: 13, opacity: .7 }}>Birinchi kirish — biroz vaqt oladi</div>
      </div>
    );
  }

  function warnReadOnly() {
    addToast(
      "Bulutga ulanish yo'q — o'zgartirish saqlanmaydi. Internetni tekshiring va «Qayta urinish» tugmasini bosing",
      "warning"
    );
  }

  if (locked && showPayPage) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowPayPage(false)}
          style={{
            position: "fixed", top: 16, left: 16, zIndex: 3000,
            display: "inline-flex", alignItems: "center", gap: 6,
            height: 42, padding: "0 16px", border: "none", borderRadius: 12,
            background: "rgba(255,255,255,.92)", color: "#334155",
            fontSize: 14, fontWeight: 800, cursor: "pointer",
            boxShadow: "0 6px 18px rgba(0,0,0,.18)",
          }}
        >
          ← Platformaga qaytish
        </button>
        <SubscriptionPage
          user={currentUser}
          toast={addToast}
          onLogout={handleLogout}
          onUnlocked={() => {
            setShowPayPage(false);
            setCurrentUser(getCurrentUser());
          }}
        />
      </>
    );
  }

  // Element (yoki uning <main> gacha bo'lgan ajdodlaridan biri) qulfdan
  // ozod qilinganmi? `kind` — "pw" (mehmon rejimi) yoki "sync" (bulut
  // qulfi). Ruxsat DOM da emas, yuqoridagi WeakSet larda saqlanadi —
  // qarang: "QULFDAN OZOD HUDUDLAR" izohi.
  function allowedWithin(el, root, kind) {
    const set = allowNodes.current[kind];
    for (let n = el; n && n !== root; n = n.parentElement) {
      if (set.has(n)) return true;
    }
    return false;
  }

  function guardClick(e) {
    const root = e.currentTarget;
    // 1) BULUT QULFI — ulanish yo'q yoki bulut hali yuklanmagan bo'lsa
    if (cloudBlocked || syncPending || subBlocked) {
      const el = e.target.closest?.(
        "button, a, input, select, textarea, label, [role='button'], .btn"
      );
      if (el && !allowedWithin(el, root, "sync")) {
        e.preventDefault();
        e.stopPropagation();
        if (subBlocked) setPaywallOpen(true);
        else if (cloudBlocked) warnReadOnly();
        else addToast("Bulutdan oxirgi holat yuklanmoqda — bir soniya kuting", "info");
        return;
      }
    }
    // 2) MEHMON REJIMI (obuna tugagan)
    if (!locked) return;
    const el = e.target.closest?.(
      "button, a, input, select, textarea, label, [role='button'], .btn"
    );
    if (!el) return;
    if (allowedWithin(el, root, "pw")) return;
    e.preventDefault();
    e.stopPropagation();
    setPaywallOpen(true);
  }

  function guardFocus(e) {
    const root = e.currentTarget;
    const t = e.target;
    const isField = t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName);
    if ((cloudBlocked || syncPending || subBlocked) && isField && !allowedWithin(t, root, "sync")) {
      t.blur();
      e.stopPropagation();
      if (subBlocked) setPaywallOpen(true);
      else if (cloudBlocked) warnReadOnly();
      return;
    }
    if (!locked) return;
    if (isField && !allowedWithin(t, root, "pw")) {
      t.blur();
      e.stopPropagation();
      setPaywallOpen(true);
    }
  }

  const pageProps = { classes, subjects, teachers, rooms, timeslots, lunchGroups, schedule, classSubjects, toast: addToast, currentUser };

  function renderPage() {
    switch (activePage) {
      case "dashboard": return <DashboardPage {...pageProps} setActivePage={handleNavigate} darkMode={darkMode} setDarkMode={setDarkMode} />;
      case "classes": return <ClassesPage {...pageProps} setClasses={setClasses} />;
      case "subjects": return <SubjectsPage {...pageProps} setSubjects={setSubjects} setClassSubjects={setClassSubjects} setSchedule={setSchedule} />;
      case "teachers": return <TeachersPage {...pageProps} setTeachers={setTeachers} />;
      case "teacherAvailability": return <TeacherAvailabilityPage {...pageProps} setTeachers={setTeachers} />;
      case "classSubjects": return <ClassSubjectsPage {...pageProps} setClassSubjects={setClassSubjects} setSchedule={setSchedule} setTeachers={setTeachers} setSubjects={setSubjects} />;
      case "rooms": return <RoomsPage {...pageProps} setRooms={setRooms} />;
      case "timeslots": return <TimeslotsPage {...pageProps} setTimeslots={setTimeslots} shifts={shifts} setShifts={setShifts} />;
      case "lunchGroups": return <LunchGroupsPage {...pageProps} setLunchGroups={setLunchGroups} shifts={shifts} />;
      case "schedule": return (
        <SchedulePage
          {...pageProps} settings={settings} setSchedule={setSchedule}
          savedSchedules={savedSchedules} setSavedSchedules={setSavedSchedules}
          setActivePage={handleNavigate}
        />
      );
      case "savedSchedules": return (
        <SavedSchedulesPage
          {...pageProps} settings={settings} setSchedule={setSchedule}
          savedSchedules={savedSchedules} setSavedSchedules={setSavedSchedules}
          setActivePage={handleNavigate}
        />
      );
      case "backups": return (
        <BackupsPage
          currentUser={currentUser}
          toast={addToast}
          onRestore={handleRestoreVersion}
        />
      );
      case "teacherReplace": return (
        <TeacherReplacePage
          {...pageProps} setSchedule={setSchedule} setClassSubjects={setClassSubjects}
          substitutions={substitutions} setSubstitutions={setSubstitutions}
        />
      );
      case "analytics": return <AnalyticsPage {...pageProps} shifts={shifts} />;
      case "importExport": return <ImportExportPage {...pageProps} settings={settings} shifts={shifts} setSubjects={setSubjects} setTeachers={setTeachers} />;
      case "emaktab": return (
        <EmaktabExportPage
          {...pageProps} settings={settings}
          setClasses={setClasses} setSubjects={setSubjects}
          setTeachers={setTeachers} setRooms={setRooms}
        />
      );
      case "users": return currentUser.role === "superadmin" ? <UsersPage {...pageProps} /> : <DashboardPage {...pageProps} setActivePage={handleNavigate} darkMode={darkMode} setDarkMode={setDarkMode} />;
      case "standardHours": return currentUser.role === "superadmin" ? <StandardHoursPage {...pageProps} /> : <DashboardPage {...pageProps} setActivePage={handleNavigate} darkMode={darkMode} setDarkMode={setDarkMode} />;
      case "settings": return (
        <SettingsPage
          settings={settings} setSettings={setSettings}
          darkMode={darkMode} setDarkMode={setDarkMode}
          setClasses={setClasses} setSubjects={setSubjects}
          setTeachers={setTeachers} setRooms={setRooms}
          setTimeslots={setTimeslots} setSchedule={setSchedule}
          setClassSubjects={setClassSubjects} setLunchGroups={setLunchGroups}
          shifts={shifts} setShifts={setShifts}
          savedSchedules={savedSchedules} setSavedSchedules={setSavedSchedules}
          substitutions={substitutions} setSubstitutions={setSubstitutions}
          {...pageProps}
        />
      );
      default: return <DashboardPage {...pageProps} setActivePage={handleNavigate} darkMode={darkMode} setDarkMode={setDarkMode} />;
    }
  }

  return (
    <>
      <div className="app-layout">
        <button
          type="button"
          className="mobile-nav-toggle"
          onClick={() => setMobileNavOpen(true)}
          aria-label="Menyuni ochish"
          title="Menyu"
        >
          ☰
        </button>

        <div
          className={`sidebar-backdrop ${mobileNavOpen ? "show" : ""}`}
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />

        <Sidebar
          activePage={activePage}
          setActivePage={handleNavigate}
          schoolName={settings.schoolName}
          currentUser={currentUser}
          onLogout={handleLogout}
          darkMode={darkMode}
          setDarkMode={setDarkMode}
          mobileOpen={mobileNavOpen}
          onCloseMobile={() => setMobileNavOpen(false)}
        />
        <main
          className="main-content"
          onClickCapture={guardClick}
          onFocusCapture={guardFocus}
        >
          {subBlocked && (
            <div
              ref={allowRef}
              style={{
                display: "flex", alignItems: "center", justifyContent: "space-between",
                gap: 12, flexWrap: "wrap",
                background: "linear-gradient(135deg, rgba(245,158,11,.14), rgba(220,38,38,.12))",
                border: "1.5px solid rgba(217,119,6,.45)",
                borderRadius: 14, padding: "10px 16px", marginBottom: 16,
              }}
            >
              <div style={{ fontSize: 14, fontWeight: 700, color: "#b45309", lineHeight: 1.55 }}>
                💳 <b>Obuna faol emas</b> — server o'zgarishlarni qabul qilmayapti,
                shuning uchun tahrirlash to'xtatildi. Bulutdagi ma'lumotingiz
                joyida turibdi va obunani faollashtirgan zahoti jadvalingiz
                aynan qolgan joyidan ochiladi.
              </div>
              <button
                type="button"
                onClick={() => setShowPayPage(true)}
                style={{
                  border: "none", borderRadius: 11, height: 38, padding: "0 16px",
                  background: "linear-gradient(135deg,#16a34a,#059669)", color: "#fff",
                  fontSize: 13.5, fontWeight: 800, cursor: "pointer",
                  boxShadow: "0 5px 14px rgba(22,163,74,.32)", whiteSpace: "nowrap",
                }}
              >
                💳 To'lov qilish
              </button>
            </div>
          )}

          {cloudBlocked && (
            <div
              ref={allowRef}
              style={{
                display: "flex", alignItems: "center", justifyContent: "space-between",
                gap: 12, flexWrap: "wrap",
                background: "linear-gradient(135deg, rgba(220,38,38,.1), rgba(239,68,68,.1))",
                border: "1.5px solid rgba(220,38,38,.4)",
                borderRadius: 14, padding: "10px 16px", marginBottom: 16,
              }}
            >
              <div style={{ fontSize: 14, fontWeight: 700, color: "#b91c1c", lineHeight: 1.55 }}>
                📴 Bulut bilan aloqa yo'q — <b>faqat o'qish rejimi</b>.
                Ma'lumotni ko'rish va Excel'ga chiqarish mumkin, lekin o'zgartirish
                vaqtincha bloklandi (o'zgarish saqlanmay yo'qolib ketmasligi uchun).
              </div>
              <button
                type="button"
                onClick={handleRetrySync}
                disabled={retrying}
                style={{
                  border: "none", borderRadius: 11, height: 38, padding: "0 16px",
                  background: "linear-gradient(135deg,#dc2626,#b91c1c)", color: "#fff",
                  fontSize: 13.5, fontWeight: 800, cursor: retrying ? "wait" : "pointer",
                  boxShadow: "0 5px 14px rgba(220,38,38,.3)", whiteSpace: "nowrap",
                }}
              >
                {retrying ? "Ulanmoqda..." : "🔄 Qayta urinish"}
              </button>
            </div>
          )}

          {/* Yuqoridagi tasma FAQAT demo hisobiga ko'rinadi: oddiy
              foydalanuvchida quyidagi to'liq qulf paneli chiqadi va
              ikkita bir xil "To'lov qilish" tugmasi kerak emas. */}
          {locked && !contentLocked && (
            <div
              ref={pwAllowRef}
              style={{
                display: "flex", alignItems: "center", justifyContent: "space-between",
                gap: 12, flexWrap: "wrap",
                background: "linear-gradient(135deg, rgba(245,158,11,.12), rgba(249,115,22,.12))",
                border: "1.5px solid rgba(245,158,11,.4)",
                borderRadius: 14, padding: "10px 16px", marginBottom: 16,
              }}
            >
              <div style={{ fontSize: 14, fontWeight: 700, color: "#b45309" }}>
                🔒 Obuna faol emas — platformadan foydalanish uchun obunani faollashtiring.
              </div>
              <button
                type="button"
                onClick={() => setShowPayPage(true)}
                style={{
                  border: "none", borderRadius: 11, height: 38, padding: "0 16px",
                  background: "linear-gradient(135deg,#16a34a,#059669)", color: "#fff",
                  fontSize: 13.5, fontWeight: 800, cursor: "pointer",
                  boxShadow: "0 5px 14px rgba(22,163,74,.32)", whiteSpace: "nowrap",
                }}
              >
                💳 To'lov qilish
              </button>
            </div>
          )}

          {/* Obunasiz — sahifa MAZMUNI umuman chizilmaydi.
              Qarang: "OBUNASIZ FOYDALANUVCHIGA SAHIFALAR RENDER
              QILINMAYDI" izohi. */}
          {contentLocked ? (
            <div
              ref={pwAllowRef}
              style={{
                display: "flex", flexDirection: "column", alignItems: "center",
                justifyContent: "center", textAlign: "center", gap: 14,
                minHeight: "58vh", padding: "32px 20px",
              }}
            >
              <div style={{ fontSize: 54, lineHeight: 1 }}>🔒</div>
              <div style={{ fontSize: 21, fontWeight: 800, color: "#0f172a" }}>
                Obuna faol emas
              </div>
              <div style={{
                fontSize: 14.5, fontWeight: 600, color: "#64748b",
                maxWidth: 460, lineHeight: 1.65,
              }}>
                Ma'lumotlaringiz saqlanib turibdi va bulutdan hech qayerga
                yo'qolmaydi. Obunani faollashtirganingizdan so'ng jadvalingiz
                aynan qolgan joyidan ochiladi.
              </div>
              <button
                type="button"
                onClick={() => setShowPayPage(true)}
                style={{
                  marginTop: 6, border: "none", borderRadius: 13,
                  height: 48, padding: "0 30px",
                  background: "linear-gradient(135deg,#16a34a,#059669)", color: "#fff",
                  fontSize: 15.5, fontWeight: 800, cursor: "pointer",
                  boxShadow: "0 8px 20px rgba(22,163,74,.34)",
                }}
              >
                💳 Obunani faollashtirish
              </button>
              <div style={{ fontSize: 13, fontWeight: 600, color: "#94a3b8" }}>
                Savollar bo'lsa: <b>+998 94 136 66 67</b>
              </div>
            </div>
          ) : (
            renderPage()
          )}
        </main>
      </div>

      {/* Bulutga saqlash holati — o'ng pastda */}
      {!LOCAL_ONLY && !isDemoUser && (
        <SyncBadge state={syncState} onRetry={handleRetrySync} retrying={retrying} />
      )}

      {/* Lokal rejim — bulut uzilgan. Faqat `npm run dev` da ko'rinadi. */}
      {LOCAL_ONLY && (
        <div
          title="Ma'lumotlar faqat shu brauzerda saqlanmoqda. Supabase'dagi haqiqiy ma'lumotga tegilmaydi."
          style={{
            position: "fixed", bottom: 16, left: 16, zIndex: 2600,
            display: "inline-flex", alignItems: "center", gap: 7,
            height: 32, padding: "0 13px", borderRadius: 999,
            background: "linear-gradient(135deg,#7c3aed,#4f46e5)", color: "#fff",
            fontSize: 12, fontWeight: 800, pointerEvents: "none",
            boxShadow: "0 4px 14px rgba(79,70,229,.35)",
          }}
        >
          🔌 Lokal rejim — bulut uzilgan
        </div>
      )}

      {paywallOpen && (
        <PaywallModal
          user={currentUser}
          subState={subState}
          onClose={() => setPaywallOpen(false)}
          onGoPay={() => { setPaywallOpen(false); setShowPayPage(true); }}
        />
      )}

      <div className="toast-container">
        {toasts.map(t => (
          <div key={t.id} className={`toast ${t.type}`}>{t.message}</div>
        ))}
      </div>
    </>
  );
}

// =====================================================================
//  MAJBURIY PAROL ALMASHTIRISH EKRANI
//  Superadmin vaqtinchalik parol o'rnatgan foydalanuvchi uchun.
// =====================================================================
function ForcePasswordChange({ user, onDone, onLogout }) {
  const [pass1, setPass1] = useState("");
  const [pass2, setPass2] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSave() {
    if (busy) return;
    setError("");
    if (pass1.length < 6) return setError("Parol kamida 6 ta belgi bo'lsin");
    if (pass1 !== pass2) return setError("Ikkala parol bir xil emas");

    setBusy(true);
    try {
      const fresh = await completeForcedPasswordChange(pass1);
      onDone(fresh);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{
      minHeight: "100vh", display: "flex", alignItems: "center",
      justifyContent: "center", padding: 20,
      background: "linear-gradient(135deg,#0f172a,#1e1b4b)",
    }}>
      <div style={{
        width: "100%", maxWidth: 420, background: "#fff",
        borderRadius: 22, padding: "30px 28px",
        boxShadow: "0 24px 60px rgba(0,0,0,.35)",
      }}>
        <div style={{ fontSize: 40, textAlign: "center", marginBottom: 8 }}>🔐</div>
        <div style={{ fontSize: 19, fontWeight: 800, textAlign: "center", color: "#0f172a" }}>
          Yangi parol o'rnating
        </div>
        <div style={{
          fontSize: 13, color: "#64748b", textAlign: "center",
          marginTop: 8, marginBottom: 20, lineHeight: 1.6,
        }}>
          Siz vaqtinchalik parol bilan kirdingiz.<br />
          Xavfsizlik uchun davom etishdan oldin o'zingizga
          yangi parol o'rnatishingiz shart.
        </div>

        {error && (
          <div style={{
            marginBottom: 14, padding: "10px 13px", borderRadius: 11,
            background: "#fef2f2", border: "1px solid #fecaca",
            color: "#dc2626", fontSize: 13, fontWeight: 600,
          }}>
            ⚠️ {error}
          </div>
        )}

        <label style={{ fontSize: 11.5, fontWeight: 800, color: "#64748b", letterSpacing: .6 }}>
          YANGI PAROL
        </label>
        <div style={{ position: "relative", marginTop: 5, marginBottom: 14 }}>
          <input
            type={show ? "text" : "password"}
            value={pass1}
            onChange={(e) => { setPass1(e.target.value); setError(""); }}
            placeholder="Kamida 6 belgi"
            autoComplete="new-password"
            style={{
              width: "100%", height: 46, padding: "0 44px 0 14px",
              borderRadius: 12, border: "1.5px solid #e2e8f0",
              fontSize: 14.5, outline: "none", boxSizing: "border-box",
            }}
          />
          <button
            type="button"
            onClick={() => setShow(v => !v)}
            style={{
              position: "absolute", right: 8, top: "50%",
              transform: "translateY(-50%)", border: "none",
              background: "transparent", cursor: "pointer", fontSize: 17,
            }}
          >
            {show ? "🙈" : "👁️"}
          </button>
        </div>

        <label style={{ fontSize: 11.5, fontWeight: 800, color: "#64748b", letterSpacing: .6 }}>
          PAROLNI TAKRORLANG
        </label>
        <input
          type={show ? "text" : "password"}
          value={pass2}
          onChange={(e) => { setPass2(e.target.value); setError(""); }}
          placeholder="Yuqoridagi parolni qayta yozing"
          autoComplete="new-password"
          style={{
            width: "100%", height: 46, padding: "0 14px",
            borderRadius: 12, border: "1.5px solid #e2e8f0",
            fontSize: 14.5, outline: "none", boxSizing: "border-box",
            marginTop: 5, marginBottom: 20,
          }}
        />

        <button
          type="button"
          onClick={handleSave}
          disabled={busy}
          style={{
            width: "100%", height: 48, border: "none", borderRadius: 13,
            background: "linear-gradient(135deg,#2563eb,#3b82f6)", color: "#fff",
            fontSize: 15, fontWeight: 800, cursor: busy ? "wait" : "pointer",
            boxShadow: "0 8px 22px rgba(37,99,235,.35)",
          }}
        >
          {busy ? "Saqlanmoqda..." : "✓ Parolni saqlash va davom etish"}
        </button>

        <button
          type="button"
          onClick={onLogout}
          style={{
            width: "100%", marginTop: 12, height: 40, border: "none",
            borderRadius: 11, background: "transparent", color: "#64748b",
            fontSize: 13.5, fontWeight: 700, cursor: "pointer",
          }}
        >
          Chiqish ({user.email})
        </button>
      </div>
    </div>
  );
}
