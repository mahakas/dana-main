# نقشهٔ جامع پروژهٔ دانا (Blueprint)

> این سند مرجع دائمی «هر چیزی که برای تغییر یک‌جای دانا باید یادت باشد» است: هویت بصری و توکن‌های دقیق، قواعد UI/UX، معماری فرانت‌اند و بک‌اند، داده و امنیت، تنظیم‌های ادمین و روش کار. اگر روزی خواستی فقط یک بخش را عوض کنی، اول همین سند و بخش «نقشهٔ تغییر» (§۱۱) را بخوان تا تغییر با بقیهٔ پروژه هم‌خوان بماند. برای ساخت پروژه‌ای مشابه از صفر، اسکیل محلی «بیس‌پلن ساخت پروژهٔ دانا» همین قواعد را گام‌به‌گام دارد.
>
> **ترتیب اعتبار:** برای رنگ/توکن دقیق و رفتار واقعی، همیشه کد منبع معتبر است (`apps/web/app/globals.css`، `tailwind.config.ts`، `specs/openapi.yaml`، مایگریشن‌ها و تنظیم‌ها). اگر این سند با کد اختلاف پیدا کرد، کد را باور کن و همین سند را به‌روز کن. مستندات تخصصی‌تر (`DESIGN_SYSTEM.md`، `FRONTEND_ARCHITECTURE.md`، `ANIMATION_SYSTEM.md`، `SECURITY-PRIVACY.md`، `STACK-DECISIONS.md`، `ROUTE_INVENTORY.md`، `docs/ops/`) جزئیات تکمیلی‌اند؛ قواعد پایه اینجا یک‌جا آمده است.

---

## ۰. دامنه و قواعد غیرقابل مذاکره

دانا یک **معلم هوشمند فارسی برای وب، اندروید و iOS** است: دانش‌آموز موبایل را با OTP وارد می‌کند، جزوه آپلود می‌کند، با معلم چت می‌کند، کوییز/فلش‌کارت/برنامهٔ امتحان/آزمون آزمایشی و شفاهی می‌سازد، والد و معلم لینک می‌شوند، و ادمین کنترل کامل همه‌چیز را از پنل دارد.

قواعد قطعی (خط قرمز):

1. **فارسی اول، RTL کامل.** پیش‌فرض `fa` و `rtl`؛ انگلیسی (`en`/`ltr`) زبان دوم قابل خاموش‌کردن توسط ادمین است. هیچ متن قابل‌نمایشی مستقیم در JSX ننویس؛ کلید در `apps/web/lib/messages/fa.ts` و `en.ts`.
2. **پول همیشه `BIGINT` ریال در دیتابیس/API است؛ نمایش همیشه تومان.** هیچ `float`/`REAL`/`DOUBLE` برای پول. ورودی کاربر (تومان) پیش از ذخیره به ریال تبدیل و با `BigInt`/رشته مدیریت می‌شود.
3. **هیچ رازی در کد، مستند، git، تنظیمات دیتابیس یا خروجی ابزار نیست.** فقط متغیر محیطی/vault. `.env.example` فقط نام متغیرهاست، بدون مقدار واقعی. توکن‌ها/کلیدها هرگز در URL، لاگ یا پیام خطا چاپ نمی‌شوند.
4. **پرداخت فقط سمت سرور verify می‌شود.** به callback، پارامتر مرورگر، مبلغ کلاینت یا «موفق» بودن ظاهری اعتماد نکن؛ مبلغ و وضعیت سفارش در سرور تطبیق داده می‌شود. درگاه خارجی (Stripe و مشابه) ممنوع؛ فقط درگاه ایرانی و IAP بازار/Myket (طبق `STACK-DECISIONS.md`).
5. **دادهٔ کودک حداقل است.** زیر ۱۳ سال رضایت والد/سرپرست لازم است؛ محتوای چت در گزارش والد نمی‌آید؛ ایمیل/داده‌های شخصی در لاگ نمی‌افتد.
6. **هویت مدل زیرین هرگز فاش نمی‌شود.** سه لایه: دستور سیستمی، تشخیص قطعی/پاک‌سازی ورودی پیش از مدل، و `OutputStreamGuard` روی خروجی (جریان و ذخیره) به‌علاوهٔ پیام‌های خطای پاک‌سازی‌شده. یک نمونه در `lib/guard` / `packages/ai` و سند `SECURITY-PRIVACY.md`.
7. **TypeScript strict؛ `any` ممنوع مگر با توضیح.** هیچ برند یا دارایی «Astra AI» استفاده نمی‌شود؛ نام محصول «دانا» است.
8. **ظاهر با توکن، نه رنگ خام.** رویکرد «Premium Immersive EdTech»: تاریک عمیق سرمه‌ای، لایه‌های سطحی، درخشش‌های محدود، حرکت هدفمند و کم‌مصرف، RTL تمیز.
9. **کنترل کامل ادمین روی هر قابلیت:** هر رفتار قابل‌تنظیم باید کلید ثبت‌شده در `RUNTIME_SETTINGS` (قابل تغییر از پنل، با audit) داشته باشد؛ مجوزها با `ADMIN_PERMISSIONS`/`ROLE_PERMISSIONS` و `requireAdmin` سمت سرور اعمال شوند؛ قابلیت جدید بدون کلید/مجوز/ممیزی ناقص است.
10. **هیچ دادهٔ ساختگی در UI نیست.** داده از API واقعی می‌آید؛ حالت‌های `loading`/`error`/`empty` صریح‌اند. اعلان‌های خطا با پیام محلی‌شده و قابل‌فهم نمایش داده می‌شوند.

> یادداشت دامنه: پنل پیامک و اتصال درگاه پرداخت جزو کار جاری نبوده و تغییر داده نشده‌اند. ارسال واقعی پیامک تا اتصال پنل SMS روی رفتار توسعه می‌ماند.

---

## ۱. سیستم طراحی: پالت دقیق و تم

### ۱.۱ راهبرد تم

- توکن‌ها در `apps/web/app/globals.css` به‌صورت کانال RGB جدا با فاصله (`R G B`) تعریف می‌شوند تا شفافیت Tailwind (`rgb(var(--token) / <alpha-value>)`) کار کند.
- `:root` = پوستهٔ **روشن**؛ `[data-theme="dark"]` = پوستهٔ **تاریک**.
- `RootLayout` در HTML اولیه `data-theme="dark"` می‌گذارد؛ پس **تجربهٔ اولیه تاریک است** و اگر کاربر روشن را ذخیره کرده باشد، اسکریپت درون‌خطی هد قبل از رنگ‌آمیزی `localStorage["dana.theme"]` را می‌خواند و فقط مقادیر `"light"`/`"dark"` را اعمال می‌کند. `ThemeToggle` پس از mount با `dataset.theme` هم‌گام می‌شود، مقدار را عوض و در `dana.theme` ذخیره می‌کند. `suppressHydrationWarning` روی `<html>` هست.
- هر رنگ جدید فقط با افزودن متغیر در هر دو بلوک + نگاشت در `tailwind.config.ts` اضافه می‌شود. **هگزا/مقدار خام رنگ در JSX و صفحات ممنوع است** (به‌جز داخل SVG آیکون/نمودار یا پیکربندی که ناچار است).
- رنگ‌های معنایی (`success`, `warning`, `danger`, `streak`) معنای ثابت دارند و با آیکون/متن/الگو همراه‌اند، نه فقط رنگ. رنگ برند (`primary`) و مکمل‌ها را برای «وضعیت» استفاده نکن.

### ۱.۲ جدول کامل توکن‌های رنگ (منبع: `globals.css`)

| توکن | روشن (RGB / Hex) | تاریک (RGB / Hex) | کاربرد |
|---|---|---|---|
| `--bg` | `245 247 252` / `#F5F7FC` | `7 11 24` / `#070B18` | پس‌زمینهٔ بدنه |
| `--bg-muted` | `237 241 249` / `#EDF1F9` | `11 18 36` / `#0B1224` | نواحی فرورفته/پس‌زمینهٔ ثانویه |
| `--surface` | `255 255 255` / `#FFFFFF` | `15 24 48` / `#0F1830` | کارت و پنل |
| `--surface-2` | `242 245 251` / `#F2F5FB` | `21 32 61` / `#15203D` | سطح دوم (ورودی/کارت داخلی) |
| `--surface-3` | `233 238 248` / `#E9EEF8` | `28 42 78` / `#1C2A4E` | سطح سوم/فشرده |
| `--border` | `223 230 242` / `#DFE6F2` | `36 50 79` / `#24324F` | مرز معمولی |
| `--border-strong` | `199 210 228` / `#C7D2E4` | `54 73 110` / `#36496E` | مرز hover/تأکید |
| `--text` | `14 23 41` / `#0E1729` | `244 247 255` / `#F4F7FF` | متن اصلی |
| `--text-muted` | `91 107 136` / `#5B6B88` | `154 168 199` / `#9AA8C7` | متن کمکی |
| `--primary` | `43 85 230` / `#2B55E6` | `59 99 245` / `#3B63F5` | اقدام اصلی/انتخاب/فوکوس |
| `--primary-hover` | `34 68 196` / `#2244C4` | `84 120 255` / `#5478FF` | hover دکمهٔ اصلی |
| `--primary-soft` | `232 238 255` / `#E8EEFF` | `22 37 79` / `#16254F` | زمینهٔ ملایم برند |
| `--link` | `43 85 230` / `#2B55E6` | `138 163 255` / `#8AA3FF` | لینک متنی |
| `--iris` | `109 63 240` / `#6D3FF0` | `155 125 255` / `#9B7DFF` | مکمل بنفش (گرادیان/نمودار) |
| `--iris-soft` | `240 234 255` / `#F0EAFF` | `37 28 79` / `#251C4F` | زمینهٔ ملایم iris |
| `--aqua` | `13 148 136` / `#0D9488` | `45 226 197` / `#2DE2C5` | مکمل فیروزه‌ای (تسلط/پیشرفت) |
| `--aqua-soft` | `223 247 244` / `#DFF7F4` | `12 51 52` / `#0C3334` | زمینهٔ ملایم aqua |
| `--accent` | `154 106 18` / `#9A6A12` | `246 197 107` / `#F6C56B` | طلایی ملایم (در Tailwind: `gold`) |
| `--accent-soft` | `251 240 214` / `#FBF0D6` | `56 43 18` / `#382B12` | زمینهٔ ملایم طلایی |
| `--success` | `21 128 61` / `#15803D` | `52 211 153` / `#34D399` | موفقیت |
| `--warning` | `180 83 9` / `#B45309` | `251 191 36` / `#FBBF24` | هشدار |
| `--danger` | `185 28 28` / `#B91C1C` | `248 113 113` / `#F87171` | خطا/خطر |
| `--streak` | `194 65 12` / `#C2410C` | `251 146 60` / `#FB923C` | streak/شعله |
| `--hero-glow-1` | `43 85 230` | `46 91 255` | درخشش هیرو (آبی) |
| `--hero-glow-2` | `109 63 240` | `124 58 237` | درخشش هیرو (بنفش) |
| `--hero-glow-3` | `13 148 136` | `20 184 166` | درخشش هیرو (فیروزه‌ای) |
| `--hero-glow-4` | `154 106 18` | `246 197 107` | درخشش هیرو (طلایی) |
| `--glass` | `255 255 255` | `15 24 48` | پس‌زمینهٔ شیشه‌ای |
| `--glass-alpha` | `0.72` | `0.62` | شفافیت شیشه |

### ۱.۳ نگاشت Tailwind

- رنگ‌ها: `bg`, `muted` (`--bg-muted`), `surface`, `surface-2`, `surface-3`, `border`, `border-strong`, `text`, `text-muted`, `primary` + `primary-hover`/`primary-soft`, `link`, `iris`/`iris-soft`, `aqua`/`aqua-soft`, `gold`/`gold-soft` (روی `--accent`/`--accent-soft`), `accent`, `success`, `warning`, `danger`, `streak`.
- فونت‌ها: `font-sans` (Vazirmatn Variable → Vazirmatn → IRANSans → Tahoma → Noto Sans Arabic → system-ui), `font-latin` (Inter Variable), `font-mono` (JetBrains Mono Variable).
- شعاع‌ها (override): `sm 10px`, `md 14px`, `lg 20px`, `xl 26px`, `2xl 32px`; گردی‌های موردی: کارت شاخص `rounded-[20px]`، کنترل‌ها `rounded-[12px]`، آیکون‌ها `rounded-[13px]/[14px]`.
- سایه‌ها: `sm`, `md`, `lg`, `glow` (primary)، `glow-iris`, `glow-aqua`, `card` (روشن: مرز نرم + سایهٔ عمقی)، `card-dark` (تاریک: هایلایت inset بالا + سایهٔ سیاه عمیق). `shadow-glow*` فقط برای عناصر برند/CTA، نه همه‌جا.
- عرض‌ها: `max-w-page = 1240px` (کلاس `page-container`)، `max-w-prose = 720px`. فاصله‌ها: شبکهٔ ۴px + `18=4.5rem`, `22=5.5rem`.
- easing: `ease-premium = cubic-bezier(0.2, 0, 0, 1)`. پلاگین Tailwind ندارد.

### ۱.۴ تایپوگرافی و RTL

- **فارسی:** `Vazirmatn Variable` (self-host از Fontsource)؛ `body` با `line-height: 1.8`. **انگلیسی:** `Inter Variable` روی `html[lang="en"] body` با `line-height: 1.65`. **اعداد/کد:** `JetBrains Mono Variable` و کلاس `tabular`.
- مقیاس رایج: عنوان صفحه `text-xl sm:text-2xl font-extrabold`؛ عنوان کارت `text-base font-extrabold`؛ بدنه `text-sm leading-7`؛ توضیح `text-xs leading-6`؛ برچسب ریز `text-[11px] font-semibold`؛ Eyebrow `eyebrow` (uppercase/tracking). `h1..h4` دارای `text-wrap: balance`؛ در `fa` tracking منفی خاموش است.
- جهت از `html[dir]` می‌آید. **فقط خصوصیات منطقی**: `ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*`؛ آیکون جهت‌دار با `rtl:rotate-180`. ورودی‌های عددی/موبایل/کد OTP با `dir="ltr"` و `inputMode` مناسب. هنوز از `left/right` فیزیکی در چیدمان استفاده نکن.
- اعداد با `formatNumber/formatPercent/formatToman/formatBytes` و کلاس `tabular`؛ تاریخ‌ها با `formatDate/formatDateTime` (تقویم فارسی و منطقهٔ `Asia/Tehran` برای `fa`). متن‌های ترکیبی «عدد + واحد» با `fill()` و پیام‌های i18n.

### ۱.۵ فاصله و ریتم صفحات

- `page-container`: عرض کامل تا `1240px` + پدینگ افقی واکنش‌گرا + `padding-bottom` امن موبایل.
- کارت‌ها: `surface-card` با `p-4 sm:p-5/6`؛ فاصلهٔ بخش‌ها `mt-5/8`؛ گریدها `grid gap-4 sm:grid-cols-2 lg:grid-cols-3/4`.
- حداقل ناحیهٔ لمسی ۴۴px برای اقدام اصلی در موبایل؛ `focus-visible` سراسری با حلقهٔ برند.

---

## ۲. کلاس‌ها و الگوهای CSS پایه (`globals.css`)

| کلاس/الگو | قاعده |
|---|---|
| `glass-panel` | پس‌زمینهٔ `rgb(var(--glass) / var(--glass-alpha))` + blur + مرز ظریف؛ برای هدر/مودال/کشو |
| `surface-card` | روشن: سطح سفید + مرز + `shadow-card`؛ تاریک: گرادیان ملایم سطح + خط نوری inset بالا + سایهٔ عمیق |
| `surface-card-hover` | **فقط** برای کارت قابل‌کلیک؛ `translateY(-2px)` و مرز قوی‌تر |
| `bg-hero-glow` / `bg-app-glow` / `bg-grid` / `bg-dots` | پس‌زمینه‌های محیطی تزئینی با `aria-hidden`، `pointer-events-none` |
| `text-gradient` / `text-gradient-gold` / `border-gradient` | گرادیان‌های محدود برای تیتر/مرز کارت شاخص |
| `eyebrow` / `section-title` / `field-label` | برچسب‌های تایپوگرافی استاندارد |
| `link-quiet` | لینک کم‌تأکید با hover برند |
| `kbd` | نمایش کلید میانبر |
| `pb-safe` / `mb-safe` / `bottom-nav-offset` | احترام به safe-area و نوار ناوبری پایین موبایل |
| `chat-shell` | ارتفاع چت با `100dvh` و safe-area |
| `tabular` | اعداد هم‌عرض؛ `caret`، `typing-dot` برای تایپینگ |
| `mask-fade-x` | محوشدگی لبه‌های اسکرول افقی |
| `perspective-1200` / `preserve-3d` / `backface-hidden` / `rotate-y-180` | چرخش سه‌بعدی فلش‌کارت |
| `animate-dana-float` / orb | شناوری تزئینی محدود |

کیفریم‌ها/انیمیشن‌های Tailwind: `fade-up`, `msg-in`, `dots`, `flame`, `shimmer`, `pop`, `shake`, `floaty`, `pulse-soft`, `caret`. همه با `@media (prefers-reduced-motion: reduce)` در CSS خنثی/کوتاه می‌شوند.

---

## ۳. کتابخانهٔ کامپوننت‌ها (`components/ui`)

| کامپوننت | قرارداد دقیق |
|---|---|
| `Button` / `buttonClasses` | واریانت‌ها: `primary` (گرادیان primary→iris، متن سفید، `shadow-glow`)، `secondary` (primary-soft)، `soft` (surface-2 + border)، `ghost`، `danger`؛ سایز `sm h-9`, `md h-11`, `lg h-12`؛ پایه `rounded-md font-bold` + `focus-visible` + `active:scale-[.98]`؛ `loading` ⇒ `disabled` و `aria-busy` + اسپینر؛ `fullWidth`؛ آیکون با `Icon` |
| `Input` | ارتفاع `h-11`، `rounded-[12px]`، حلقهٔ فوکوس ۴px با primary؛ `label`، `hint`، `error` با `aria-describedby`/`aria-invalid`؛ متن خطا معنادار |
| `Badge` | ۸ لحن: `neutral`, `primary`, `success`, `warning`, `danger`, `iris`, `aqua`, `gold`؛ قرص + نقطهٔ رنگی + مرز؛ همیشه متن دارد |
| `Alert` | لحن‌ها `info/success/warning/error`؛ آیکون؛ `error` با `role="alert"` و بقیه `role="status"` |
| `Card` / `CardTitle` / `CardDescription` | پایه روی `surface-card`؛ `CardTitle` پیش‌فرض `h2` (با امکان تغییر سطح) |
| `StatCard` | کارت آمار با لحن `primary/iris/aqua/gold`، آیکون، مقدار `ReactNode` (در `div`، بدون `<p>` تودرتو) و برچسب |
| `EmptyState` | آیکون + عنوان + توضیح + اقدام اختیاری |
| `Skeleton` / `SkeletonRows` | shimmer؛ هم‌اندازهٔ محتوای واقعی برای جلوگیری از پرش چیدمان |
| `Table` | پوشش اسکرول افقی؛ سرستون/ردیف‌های خوانا؛ در موبایل جایگزین کارتی در صورت لزوم |
| `ToastProvider` | ناحیهٔ ثابت پایین با `z-[100]` و `aria-live="polite"`؛ حداکثر ۳ اعلان اخیر نگه داشته می‌شود |
| `Icon` | تنها منبع SVG درون‌خطی؛ آیکون جدید فقط همان‌جا اضافه می‌شود. آیکون تزئینی `aria-hidden`؛ دکمهٔ صرفاً آیکونی `aria-label` |
| `OtpInput` | ۶ خانه، جابه‌جایی خودکار، paste، لرزش خطا، `dir="ltr"` |
| `LanguageSwitcher` / `ThemeToggle` / `Logo` | کنترل‌های سراسری؛ زبان فقط وقتی ادمین `english_enabled` را روشن کرده باشد نمایش داده می‌شود |

الگوهای صفحه: `PageHeader` (کاشی آیکون `primary-soft` + `h1` + توضیح + `eyebrow` + actions راست‌چین/منطقی)؛ `AppHeader`؛ `Sidebar`؛ ناوبری موبایل؛ `CommandPalette` (`Cmd/Ctrl+K`)؛ `ScrollProgress`؛ `PageTransition`.

نمودارها: `MasteryRing` (SVG سبک) و نمودار میله‌ای مطالعه با `Recharts` فقط در داشبورد. 3D فقط در هیروی لندینگ.

---

## ۴. پوستهٔ اپ، ناوبری و مسیرها

### ۴.۱ پوسته (`components/layout/Shell.tsx`)

- وضعیت احراز هویت: `checking | guest | authed`. بازیابی نشست با `readToken()` یا `refreshSession()`؛ در حالت آفلاین با پروفایل کش‌شده در `dana.user` کاربر `authed` می‌ماند. تازه‌سازی `/me` پس از اتصال. رویدادهای بین‌تبی نشست مدیریت می‌شوند. تا پایان بررسی، اسپینر/حالت انتظار؛ برای مهمان `AuthGate` با کارت ورود.
- **دسکتاپ:** `aside` ثابت/چسبان با عرض `272px` (ناوبری گروه‌بندی‌شده از `nav.ts`) + هدر چسبان `72px`.
- **موبایل:** هدر چسبان `64px`؛ ناوبری پایین ۵ ستون (`داشبورد/چت/مواد/آزمون/بیشتر`) با نشانگر متحرک برای مسیر فعال؛ «بیشتر» کشوی ناوبری کامل را باز می‌کند.
- **کشوی موبایل:** `AnimatePresence` + فنر؛ جهت‌آگاه RTL: در `fa` از `x:+56` و در غیر آن `-56`؛ هنگام باز بودن، فوکوس/دسترسی و بستن با Escape رعایت شود.
- **اسکرول:** `ScrollProgress` بالای صفحه؛ لینک پرش «رفتن به محتوا» (`#main`)؛ هدر `AppHeader` شامل مسیر راهنما (breadcrumb) در دسکتاپ، عنوان موبایل، دکمهٔ جستجو (CommandPalette)، کنترل زبان/تم در دسکتاپ، چیپ پلن با لینک `/a/billing`، منوی آواتار (پروفایل، صورتحساب، لینک ادمین فقط برای `user.role === "admin"`، زبان/تم موبایل، خروج).
- **زمان مطالعه:** heartbeat فقط وقتی `GET /meta/parent-teacher` بگوید `studyTimeEnabled`؛ بر پایهٔ visibility و بازهٔ ۶۰ ثانیه‌ای؛ خروج با `clearSession` و هدایت به `/login`.
- `/a/layout.tsx` پوسته را می‌آورد؛ `/a/template.tsx` گذار صفحه با `useSafeReducedMotion`. `/admin` پوستهٔ مستقل خود را دارد (همان توکن‌ها) و `/admin/content` هم‌خانواده است.

### ۴.۲ ناوبری (`components/layout/nav.ts`)

گروه‌ها از پیام‌های i18n ساخته می‌شوند: اصلی (داشبورد، چت)، یادگیری (مواد، فلش‌کارت، پادکست، تخته‌سفید)، سنجش (کوییز، برنامهٔ امتحان، آزمون آزمایشی، امتحان شفاهی، آرشیو امتحانات)، خانواده/معلم (والد، معلم)، حساب (صورتحساب، پروفایل). آدرس‌ها ثابت و انگلیسی‌اند (`/a/...`).

### ۴.۳ فهرست واقعی مسیرها

- عمومی: `/`, `/login`, `/install`, `/offline`, `/shared/exam-prep/[token]`، `app/error.tsx`، `app/not-found.tsx`.
- اپ: `/a`, `/a/chat`, `/a/materials`, `/a/exam-prep`, `/a/exam-prep/[planId]`, `/a/quiz`, `/a/flashcards`, `/a/mock-exam`, `/a/exam-archive`, `/a/exam-archive/[slug]`, `/a/oral-exam`, `/a/podcasts`, `/a/whiteboard`, `/a/parent`, `/a/teacher`, `/a/billing`, `/a/profile`.
- ادمین: `/admin`, `/admin/content`.
- API داخلی Next: `app/api/assetlinks/route.ts` (rewrite `/.well-known/assetlinks.json`), `app/manifest.ts` (داینامیک بر اساس زبان/`english_enabled`), `app/icon.svg`.
- فایل‌های مسیر نازک‌اند؛ منطق/ویو در `features/*` یا کامپوننت‌های دامنه.

### ۴.۴ ساختار فرانت‌اند

```
apps/web/
├─ app/           # App Router: مسیرها، layout، template، globals.css
├─ components/
│  ├─ ui/         # پایه‌های بدون منطق دامنه
│  ├─ layout/     # Shell, AppHeader, Sidebar, PageHeader, CommandPalette, nav
│  ├─ motion/     # Reveal, Stagger, PageTransition, ScrollProgress, Parallax, TiltCard, Magnetic, AnimatedCounter, MotionProvider
│  ├─ 3d/         # HeroScene, HeroSceneMount (فقط لندینگ، dynamic ssr:false)
│  ├─ charts/     # MasteryRing, StudyBarChart
│  ├─ chat/       # ChatBubble, Composer, RichText (KaTeX), MathKeyboard
│  ├─ auth/       # PhoneOtpForm
│  └─ pwa/        # InstallPrompt, ServiceWorkerRegister
├─ features/      # landing, auth, dashboard, podcasts, admin (+ panels)
├─ hooks/
├─ lib/           # api, auth, session, session-channel, sse, format, i18n, locale-*, messages, types, cn, plan, badges, dashboard, session-redirect
├─ e2e/           # Playwright
└─ public/        # sw.js, icons, screenshots, manifest
```

- **Server Components:** لندینگ، `install`، `offline`، متادیتا. `getServerLocale()` فقط دیکشنری زبان فعال را بار می‌کند، `/meta/locales` را با revalidate ۳۰ ثانیه می‌خواند و در خطا به `fa` برمی‌گردد.
- **Client Components:** `/a/*`, `/admin/*`, `/login`, `/shared/*` (نشست/API/مرورگر).
- **State:** هر صفحه مالک state خودش است (بدون کتابخانهٔ سراسری داده)؛ `LocaleProvider` زبان/پیام‌ها/جهت را می‌دهد؛ `ThemeToggle` تم را مدیریت می‌کند؛ `ToastProvider` اعلان‌ها.

---

## ۵. نشست، API و آپلود در فرانت‌اند (قواعد پایه)

### ۵.۱ نشست امن و هم‌گام

- **توکن دسترسی فقط در حافظه** (`memoryToken`) است؛ در `localStorage` ذخیره نمی‌شود و کلید قدیمی `dana.accessToken` حذف می‌شود. `localStorage["dana.user"]` فقط پروفایل نمایشی است.
- **refresh token** در کوکی `httpOnly` (`dana_refresh`, `SameSite=Lax`, `Path=/v1/auth`, در production `Secure`) با چرخش در هر تمدید؛ شناسهٔ نشست در DB با هش SHA-256 و تشخیص استفادهٔ مجدد. `session_ttl_days` تنظیم ادمین (پیش‌فرض ۳۰، بازهٔ ۱–۹۰) است.
- **بازیابی خودکار:** `/login` هنگام باز شدن، نشست را با `refreshSession()` بررسی و در صورت معتبر بودن به `/a` (یا `next` داخلی و غیرحلقه‌ای امن) هدایت می‌کند؛ هنگام بررسی «در حال بررسی نشست…» با `role="status"`.
- **هم‌گامی بین تب‌ها:** `session-channel.ts` روی `BroadcastChannel("dana.session")` با پشتیبان `storage` روی کلید `dana.session.event`؛ رویدادها `login | logout | expired` با شناسهٔ یکتا برای حذف تکراری. ورود در یک تب بقیه را وارد می‌کند؛ خروج/انقضا همه را به `/login` می‌برد. `clearSession({broadcast:false})` برای جلوگیری از پژواک.
- **تمدید تک‌پروازی:** `api.ts` تمدید را با Web Locks (`navigator.locks`, نام `dana.session.refresh`) بین تب‌ها سریال می‌کند؛ بدون Web Locks، پس از ۱۸۰ms یک بار دیگر تلاش می‌کند. نتیجهٔ تمدید: `ok | expired | offline`. در 401 یک بار refresh و تکرار درخواست؛ در `expired` نشست پاک، رویداد `expired` منتشر و `dana:session-expired` روی window dispatch می‌شود؛ در `offline` نشست محلی حفظ می‌شود.

### ۵.۲ لایهٔ API

- `API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001/v1"`. `apiFetch` هدر `Authorization: Bearer` (اگر توکن باشد)، `credentials: "include"` و `Accept-Language` را از کوکی زبان می‌فرستد.
- خطای RFC 7807 سرور به پیام محلی‌شده تبدیل می‌شود؛ خطای شبکه/آفلاین پیام جدا دارد. هرگز پیام خام سرور یا جزئیات داخلی به کاربر نشان داده نمی‌شود.
- برای آپلود از XHR استفاده می‌شود (`apiUploadForm`, `apiPutPresigned`, `uploadMaterialFile`, `apiFetchBlob`, `apiStream`) تا `upload.onprogress` واقعی در دسترس باشد. مسیر مواد: یا presigned PUT + `POST /materials/:id/complete` یا multipart مستقیم `POST /materials`.
- `lib/sse.ts` برای استریم چت (SSE)؛ قطع اتصال مرورگر تولید سرور را متوقف نمی‌کند؛ `POST /chat/threads/:id/stop` توقف صریح است.
- قالب‌بندی‌ها در `lib/format.ts`: `formatNumber`, `formatToman` (ورودی ریال as bigint/int، تقسیم بر ۱۰ و نمایش تومان با واحد), `formatPercent`, `formatDate/DateTime`, `formatBytes`, `uploadPercent` (`null` اگر `lengthComputable` false یا total≤0), `normalizeDigits`, `normalizeAlphanumericCode`, `maskPhone`, `initialOf`, `errorMessage`.
- `lib/plan.ts`: `iconForPlan` (pro→award، plus→spark، بقیه→shield).
- `encodeHeaderValue` برای `X-Admin-Reason` فارسی (percent-encode؛ سرور decode و کاراکترهای کنترلی را حذف می‌کند).

### ۵.۳ الگوی واحد دکمه/ناحیهٔ آپلود (نباید تکرار یا متفاوت شود)

1. وضعیت `UploadProgress { loaded, total, lengthComputable }` از `xhr.upload.onprogress`؛ هیچ درصد ساختگی یا انیمیشن جعلی تا ۱۰۰٪ نیست.
2. تا ۱۰۰٪: نمایش زندهٔ مقدار آپلودشده از کل (KB/MB با `formatBytes`)، درصد با `uploadPercent` (اگر نامعلوم، حالت بدون درصد) و نوار `role="progressbar"` با `aria-valuemin/max/now` و گرادیان `from-primary via-iris to-aqua`.
3. پس از ۱۰۰٪ فاز «پردازش روی سرور» با متن روشن و نشانگر نامعین/وضعیت واقعی (نه ۱۰۰٪ تمام‌شده).
4. اگر `onProgress` نبود، پیام عمومی «در حال آپلود» نمایش داده می‌شود. در مواد، چت، شفاهی و ایمپورت محتوای ادمین همین رفتار باید حفظ شود.
5. نمایش/عدم نمایش نوار پیشرفت آپلود تابع تنظیم ادمین `materials_upload_progress_enabled` (و `media_upload_progress_enabled` / `content_import_progress_enabled` برای رسانه/ایمپورت) است. `materials_upload_enabled` کل آپلود را کنترل می‌کند.

---

## ۶. حرکت، انیمیشن و دسترس‌پذیری

- **کتابخانه:** `motion@15.0.3` با `import ... from "motion/react"`؛ `MotionProvider` ریشه با `MotionConfig reducedMotion="user"` و transition پیش‌فرض `{ duration: 0.32, ease: [0.2, 0, 0, 1] }`.
- **کاهش حرکت:** `hooks/use-reduced-motion-safe.ts` با `useReducedMotion` + `useSyncExternalStore` تا در سرور و اولین رندر کلاینت `false` برگرداند (سازگار با hydration). در CSS هم رسانهٔ `prefers-reduced-motion: reduce` اسکرول نرم و انیمیشن‌های تزئینی را خاموش می‌کند.
- **فقط transform/opacity** (تنها استثناها: عرض نوار پیشرفت و ارتفاع خودکار در AnimatePresence). `whileInView` با `once: true`. پاک‌سازی کامل listener/observer/rAF/timer در cleanup.
- **3D فقط لندینگ:** `three@0.187.0` + `@react-three/fiber@9.8.2` فقط در `HeroScene` با `next/dynamic(..., { ssr: false })` و fallback استاتیک؛ بدون WebGL یا کاهش حرکت شدید، fallback. هرگز در چت/فرم/جدول/ابزار یادگیری بارگذاری نشود.
- کامپوننت‌های motion: `Reveal`, `Stagger`/`StaggerItem`, `PageTransition`, `ScrollProgress`, `Parallax`, `TiltCard`, `Magnetic`, `AnimatedCounter`.
- الگوهای تعاملی: ورود حباب پیام (`msg-in`)، تایپینگ (`typing-dot`)، چرخش فلش‌کارت (`rotateY`, `preserve-3d`، در کاهش حرکت فوری)، تایمر آزمون با `role="timer"`، کشوی نخ چت موبایل، Toast، پخش‌کنندهٔ پادکست با موج قابل‌کلیک و ذخیرهٔ موقعیت.
- **دسترس‌پذیری:** سلسله‌مراتب درست عنوان‌ها (`h1` در PageHeader/هیرو، `h2` برای بخش‌ها)، skip-link به `#main`، `aria-label` برای کنترل‌های آیکونی، `aria-current` برای آیتم فعال ناوبری، وضعیت‌ها با متن/آیکون+رنگ، `focus-visible` همه‌جا، `role="alert"` برای خطا و `role="status"` برای اعلان‌ها، کنتراست WCAG AA در هر دو تم.
- **hydration:** هر کد وابسته به مرورگر (`localStorage`، media query، `matchMedia`) باید پس از mount/با hook امن مقدار دهد؛ در سرور مقدار پایدار (پیش‌فرض) برگردد.

---

## ۷. بک‌اند: معماری، API و سرویس‌ها

### ۷.۱ پشته و مونوریپو

- `pnpm` workspace (`apps/*`, `packages/*`) با Node ≥22 و `pnpm@11.25.0`؛ بدون Turborepo (اسکریپت‌های `pnpm -r`).
- `apps/web` (`@dana/web`): Next.js `^15.1.4` App Router، React 19، Tailwind `3.4`، TypeScript، Vitest، Playwright.
- `apps/api` (`@dana/api`): Fastify 5، `pg` خام، Zod، JWT، BullMQ/ioredis، AWS SDK S3، pdf-parse/mammoth/tesseract.js، nodemailer؛ ورودی `src/index.ts` و کارگر `src/worker.ts`.
- `packages/shared` (`@dana/shared`): اسکیمای Zod مشترک (`PhoneSchema`, `OtpSchema`, `RoleSchema`, `PaginationSchema`, `ProblemSchema`, `ChatModeSchema`, ...).
- `packages/ai` (`@dana/ai`): آداپتورهای مدل، پرامپت‌ها، `guard` (هویت مدل)، RAG، کوییز، `examPrep`، `podcast`؛ `createProviders` با `AI_PROVIDER=mock` (پیش‌فرض) یا `openai` (سازگار OpenAI) و سرویس‌های جدا برای embedding/rerank.
- دیتابیس: PostgreSQL + pgvector؛ Redis 7 برای صف/قفل؛ ذخیره‌سازی سازگار S3 (RustFS در compose) با fallback دیسک محلی؛ سرویس‌های محلی embedding (TEI/BGE-M3)، rerank و صدا (faster-whisper STT، Piper TTS، FFmpeg).

### ۷.۲ ترکیب اپ Fastify (`apps/api/src/app.ts`)

- پلاگین‌ها: `@fastify/cookie`, CORS با `WEB_ORIGIN` و `credentials: true`, JWT (`JWT_SECRET`, `ACCESS_TTL_SECONDS`؛ پیش‌فرض ۹۰۰ ثانیه / ۱۵ دقیقه), multipart با `MAX_UPLOAD_MB`؛ پارسر catch-all بدنهٔ خالی برای پروکسی‌ها.
- `onSend`: هدرهای امنیتی + `Cache-Control: no-store`؛ `onResponse`: متریک Prometheus با الگوی مسیر (بدون شناسهٔ خام).
- احراز هویت: decorate `request.user` + `authenticate`/`requireAdmin`؛ توکن‌های access و refresh با `typ` جدا (جلوگیری از استفادهٔ متقابل). `TRUST_PROXY` پیش‌فرض `false`؛ اگر پشت پروکسی معتبر است، مقدار دقیق (IP/CIDR/false) تنظیم شود تا `X-Forwarded-For` جعلی سقف نرخ را دور نزند.
- محدودیت نرخ AI: ۳۰ درخواست در دقیقه به ازای هر IP روی مسیرهای تعریف‌شده؛ شمارنده در Redis مشترک است (چند replica) و در قطع Redis موقتاً حافظه‌ای می‌شود (`lib/rate-limit.ts`).
- خطاها: RFC 7807 (`type`, `title`, `status`, `detail`, `instance`, `errors[]`)؛ پیام‌ها با `Accept-Language` فارسی/انگلیسی؛ خطای اعتبارسنجی Zod بازسازی‌شده و بدون نشت جزئیات داخلی.
- DI: `env/db/providers/payments/invoicePdf/reportPdf/queues/storage/transcriber/tts/audioTools/mailer/iapVerifier/metrics` برای تست.
- ورودی‌ها با Zod (`parseInput`) و خروجی‌ها serialize شده؛ `specs/openapi.yaml` قرارداد (~۱۴۶ مسیر) و `pnpm lint:openapi` اعتبارسنجی.
- سلامت: `/health` و `/v1/health`. متریک: `GET /metrics` (در production نیازمند `METRICS_TOKEN` در هدر `Authorization: Bearer`؛ بدون توکن در production 404).
- مسیر پایهٔ API: `/v1`؛ مسیرهای عمومی: `/health`, `/metrics`؛ بقیه زیر `/v1/*`.

### ۷.۳ ماژول‌ها (`apps/api/src/modules`)

`auth`, `me`, `meta`, `materials`, `chat`, `quizzes`, `examPrep`, `flashcards`, `mockExams`, `oralExams`, `examArchive`, `podcasts`, `whiteboards`, `billing`, `payments`, `iap`, `family`, `teacher`, `gamification`, `admin`, `adminContent`, `ops`.

کتابخانه‌های مشترک (`src/lib`): `auth`, `sessions`, `otp`, `problem`, `validate`, `serialize`, `pagination`, `settings`, `admin-permissions`, `audit`, `idempotency`, `queryRewrite`, `rag`, `embeddings`, `rerank`, `extract`, `mediaProcessing`, `materialProcessing`, `materialContext`, `queue`, `generation-control`, `usage`, `aiJson`, `prompts/providers` (از `@dana/ai`)، `guard`, `audio`, `stt`, `tts`, `transcribe.py`, `docx`, `report`, `examImport`, `contentImport`, `mailer`, `weeklyDigest`, `sm2`, `gamification`, `payments/*` (+ `invoice_weasyprint.py`), `iap`, `metrics`, `storage`.

قواعد API:

- **صفحه‌بندی:** cursor + `limit` (۱ تا ۱۰۰، پیش‌فرض ۲۰) طبق `PaginationSchema`.
- **ایدمپوتنسی:** عملیات حساس (سفارش، خرید IAP، ایمپورت) با `idempotency_key`/`Idempotency-Key` و قید یکتا در DB؛ درگاه/پرداخت هرگز دو بار اعمال نمی‌شود.
- **هم‌زمانی:** کد OTP و چرخش نشست اتمیک؛ سهمیهٔ AI با `ai_quota_reservations` و advisory lock؛ رزرو سهمیهٔ روزانه/ماهانه پیش از فراخوانی مدل.
- **اعتبارسنجی ورودی** همیشه در سرور؛ به هیچ فیلد کلاینتی برای مالکیت/قیمت/نقش اعتماد نکن (ID کاربر از توکن، قیمت از DB).
- **گزارش/فاکتور PDF** فارسی و راست‌به‌چپ؛ مبالغ ریال/تومان طبق قاعده.
- **ورکرها (`worker.ts`):** صف‌های BullMQ `dana-materials` (هم‌روندی ۲)، `dana-media` (۱)، `dana-content` (۱)؛ اتصال Redis تنبل و در دسترس‌نبودن Redis صف را خاموش می‌کند نه اپ را؛ `jobId` یکتا، backoff نمایی، پاک‌سازی دوره‌ای. زمان‌بندها: پاک‌سازی نگه‌داری رسانه هر ساعت، تطبیق پرداخت هر ۱۰ دقیقه (اگر `reconciliation_enabled`)، خلاصهٔ هفتگی والد هر ۱۵ دقیقه. خاموش‌کردن `materials_processing_queue_enabled` ⇒ پردازش هم‌زمان در درخواست؛ `media_processing_queue_enabled` مشابه.

### ۷.۴ داده (مایگریشن‌های `db/migrations/0001` تا `0017`)

- `0001_init`: `users`, `sessions`, `otp_codes`, `materials`, `material_chunks` (بردار), `chat_threads`, `chat_messages`, `quizzes`, `quiz_questions`, `quiz_attempts`, `subjects`, `official_exams`, `official_exam_questions`, `plans`, `orders`, `payments`, `subscriptions`, `wallets`, `wallet_transactions`, `coupons`, `invoices`, `notifications`, `ai_usage`, `audit_logs`, `outbox`.
- `0002_admin`: `admin_members`, `admin_approvals` (چهارچشمی), `refunds`, `content_reports`, `feature_flags`, `notification_campaigns`.
- `0003_legal`: `user_consents`؛ `0004_app_settings`: `app_settings` (کلید/مقدار JSON + به‌روزرسان/زمان).
- `0005_otp_ip`، `0006_thread_pin`، `0007_material_chunk_version`، `0010_invoice_sequence` (توالی شمارهٔ فاکتور).
- `0008_exam_prep`: `exam_preps`, `exam_topics`, `exam_materials`, `flashcards`.
- `0009_mock_oral_exams`: `mock_exams`, `mock_attempts`, `oral_exams`.
- `0011_media`: `podcasts`, `whiteboards`.
- `0012_family_teacher`: `family_link_codes`, `parent_links`, `role_requests`, `teacher_classes`, `class_members`.
- `0013_phase7_remaining`: `streaks`, `badges`, `user_badges`, ...
- `0014_order_idempotency`, `0015_quota_reservations` (`ai_quota_reservations`), `0016_phase7_final` (`daily_challenges`, `study_time_daily`, `teacher_lessons`), `0017_phase9_archive` (`official_exam_versions`, `official_exam_attempts`, `content_import_jobs`, `content_exam_archive_requests` و گسترش `official_exams`).
- همهٔ مایگریشن‌ها با SQL خام و `IF NOT EXISTS`/idempotent؛ `pnpm db:migrate` همه را به ترتیب اجرا می‌کند؛ تغییر اسکیما = مایگریشن جدید + به‌روزرسانی `package.json` (`db:migrate`) + OpenAPI/تست‌ها. `pnpm db:seed` داده نمونه می‌کارد.
- پول: ستون‌های ریالی `BIGINT`؛ هرگز `float`. شناسه‌ها UUID/رشته؛ زمان‌ها UTC در DB و نمایش `Asia/Tehran`/تقویم زبان. soft-delete با `deleted_at/deleted_by` (مثلاً مواد/امتحانات) و حفظ سوابق مالی/ممیزی حتی پس از حذف حساب (ناشناس‌سازی).

---

## ۸. تنظیم‌های زمان‌اجرا و کنترل ادمین (`apps/api/src/lib/settings.ts`)

- **قاعده:** فقط کلیدهای ثبت‌شده در `RUNTIME_SETTINGS` از پنل قابل تغییرند. هر کلید: `type: boolean|number|text`، `defaultValue`، برچسب/توضیح `fa` و `en`، و در صورت نیاز `min`/`max`/`maxLength`. کلید ثبت‌نشده = رد. مقدار نبود ردیف = پیش‌فرض. **رازها هرگز در تنظیمات ذخیره نمی‌شوند** (فقط env/vault).
- خواندن: `readSettingValue(key, db)`؛ نوشتن فقط با مجوز `settings.write`، دلیل اجباری `X-Admin-Reason` و ثبت `audit_logs`. تنظیم `maintenance_mode` از مسیرهای غیرضروری/عمومی مراقبت می‌کند.
- ۸۱ کلید فعلی در گروه‌های زیر (پیش‌فرض‌ها در پرانتز مهم‌ترند؛ برای بازه‌ها/برچسب‌ها منبع اصلی `settings.ts` است):

| گروه | کلیدها (پیش‌فرض) |
|---|---|
| عمومی/هویت | `maintenance_mode` (false) |
| چت و AI | `ai_chat_enabled` (true), `ai_quiz_enabled` (true), `english_enabled` (true), `chat_max_tokens` (1500؛ 256–8192), `quiz_max_tokens` (2000), `chat_pinning_enabled` (true), `chat_sources_enabled` (true), `rag_query_rewrite_enabled` (false), `rag_rerank_enabled` (false) |
| ورود/نشست | `otp_ttl_seconds` (300؛ 60–600), `otp_max_attempts` (5؛ 3–10), `otp_phone_codes_per_10min` (3), `otp_ip_limit_per_hour` (10), `session_ttl_days` (30؛ 1–90) |
| مواد/RAG | `materials_upload_enabled` (true), `materials_upload_progress_enabled`, `rag_embeddings_enabled`, `materials_presigned_upload_enabled`, `materials_processing_queue_enabled`, `rag_chunk_max_tokens` (800), `rag_chunk_overlap_tokens` (150), `materials_text_edit_enabled`, `materials_scanned_pdf_ocr_enabled`, `materials_scanned_pdf_max_pages` (10) |
| یادگیری/آزمون | `exam_prep_enabled`, `exam_prep_max_tokens` (2500), `exam_prep_sharing_enabled`, `flashcards_enabled`, `flashcard_first_interval_days` (1), `flashcard_second_interval_days` (6), `quiz_essay_grading_enabled`, `quiz_essay_grading_max_tokens` (1000), `mastery_learning_threshold` (40), `mastery_mastered_threshold` (80), `mock_exam_enabled`, `mock_exam_max_tokens` (4000), `mock_exam_default_duration_min` (30), `oral_exam_enabled`, `oral_exam_max_tokens` (1000), `exam_archive_enabled`, `exam_archive_max_attempts_per_day` (20) |
| رسانه/پادکست/تخته | `podcasts_enabled`, `podcast_max_tokens` (1500), `media_stt_enabled`, `media_processing_queue_enabled`, `media_upload_progress_enabled`, `media_audio_max_mb` (20), `media_audio_max_seconds` (600), `media_audio_retention_days` (30), `podcast_retention_days` (90), `whiteboard_enabled` |
| پرداخت/مالی | `payments_enabled` (true), `wallet_topup_enabled`, `payment_pending_expiry_minutes` (15), `reconciliation_enabled`, `invoice_vat_percent` (10), `iap_enabled` (false), `iap_require_developer_payload` (true), `iap_product_map` |
| خانواده/معلم/گیمیفیکیشن | `parent_enabled`, `teacher_enabled`, `gamification_enabled`, `family_subscription_transfer_enabled`, `family_link_code_ttl_minutes` (30), `family_link_code_max_attempts` (5), `daily_challenge_enabled`, `daily_challenge_xp` (30), `daily_challenge_max_tokens` (800), `study_time_enabled`, `study_heartbeat_max_seconds` (60), `teacher_lessons_enabled`, `teacher_lesson_max_tokens` (4096), `teacher_lesson_quiz_questions` (5), `parent_weekly_digest_enabled`, `parent_weekly_digest_email_enabled`, `parent_weekly_digest_interval_days` (7), `parent_consent_email_enabled` |
| اندروید/ایمپورت | `android_assetlinks_fingerprints` (text), `content_import_progress_enabled`, `content_import_max_mb` (2) |

- **الگوی افزودن قابلیت:** کلید در `RUNTIME_SETTINGS` ثبت کن → در منطق سرور با `readSettingValue` بخوان → در UI فرانت اندپوینت/فیلد ادمین را با کنترل مجوز اضافه کن → در تست و مستندات به‌روز کن. اگر قابلیت باید در فرانت هم دیده شود، از `/meta/*` یا پاسخ API بیاور، نه env سمت کلاینت.

### ۸.۱ نقش‌ها و مجوزهای ادمین (`lib/admin-permissions.ts`)

- نقش‌ها: `owner`, `admin`, `support`, `finance`, `content`, `moderator`, `analyst`.
- مجوزها: `users.read`, `users.act`, `users.role`, `payments.read`, `payments.inquiry`, `payments.verify`, `payments.refund`, `payments.refund.approve`, `plans.read`, `plans.write`, `coupons.read`, `coupons.write`, `flags.read`, `flags.write`, `settings.read`, `settings.write`, `materials.backfill`, `admins.read`, `admins.write`, `audit.read`, `content.read`, `content.write`, `content.publish`, `content.archive`, `ops.read`.
- `owner`: همه مجوزها (از جمله مدیریت ادمین‌ها). `admin`: همه به‌جز `admins.*`. `support`: `users.read/act`, `payments.read/inquiry`. `finance`: `payments.read/inquiry/verify/refund`, `plans.read`, `coupons.read/write`, `audit.read`. `content`: `content.read/write/publish/archive`, `audit.read`. `moderator`: `users.read/act`, `audit.read`. `analyst`: `users.read`, `payments.read`, `plans.read`, `audit.read`, `content.read`, `ops.read`.
- `can(role, permission)` تنها مرجع؛ `requireAdmin(permission)` در مسیر سرور (نه فقط UI). آخرین `owner` را نمی‌توان حذف/تنزل داد. اقدامات پرخطر (بازپرداخت، حذف آرشیوی) چهارچشمی (`admin_approvals`) و برای تأیید نیاز به مجوز جدا (`payments.refund.approve`) دارند. هر نوشتن ادمین `X-Admin-Reason` الزامی دارد و در `audit_logs` با actor/action/target/reason ثبت می‌شود. کاربر عادی با نقش `student/parent/teacher/admin` از پنل ادمین جداست؛ لینک `/admin` فقط برای `user.role === "admin"`.

---

## ۹. امنیت، حریم خصوصی و عملیات

- **OTP/نشست:** کد ۶ رقمی هش scrypt؛ محدودیت تلاش، سقف شماره در ۱۰ دقیقه و سقف IP در ساعت از تنظیمات ادمین؛ پاسخ چالش‌محور برای جلوگیری از افشای وجود شماره؛ چرخش refresh با تشخیص استفادهٔ مجدد ⇒ ابطال همهٔ نشست‌های آن خانواده/کاربر؛ خروج همهٔ دستگاه‌ها (`/auth/logout-all`).
- **هدرها/CSP:** `next.config.ts` هدرهای امنیتی (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy`, CORP, Permissions-Policy با میکروفون فقط self)؛ HSTS فقط در production؛ CSP هم‌خاستگاه با `unsafe-inline` لازم Next و `unsafe-eval` فقط در توسعه، و `connect-src` فقط مبدأهای واقعی API/S3 (`API_INTERNAL_URL` برای rewrite)؛ `poweredByHeader: false`؛ `/sw.js` بدون کش. API هم هدرهای امنیتی و `Cache-Control: no-store` دارد.
- **CSP/امنیت مرورگر:** از `dangerouslySetInnerHTML` فقط برای اسکریپت‌های کنترل‌شدهٔ هد (تم/نصب PWA) استفاده شده؛ HTML کاربر با sanitize/رندر امن (RichText/KaTeX) نمایش داده می‌شود؛ لینک‌های کاربر با `rel="noopener noreferrer"`.
- **کمیت AI:** سهمیهٔ روزانه/ماهانه با رزرو اتمیک؛ محدودیت ۳۰/دقیقه/IP؛ خطاهای ارائه‌دهنده پاک‌سازی و بدون نام مدل/ارائه‌دهنده؛ پرامپت‌ها و `guard` در `packages/ai`؛ `eval:ai` (مجموعهٔ طلایی ۹ سنجه‌ای شامل سنجه‌های ایستا و زنده؛ آستانهٔ کل ۰٫۸ و نشت هویت صفر). پیش از تعویض مدل/پرامپت `pnpm eval:ai` را روی مدل مقصد اجرا کن.
- **کودک/والد:** رضایت والد برای زیر ۱۳ با تاریخ تولد کامل و `user_consents`؛ لینک والد با کد یک‌بارمصرف (`family_link_codes`) و داشبورد رابطه‌محور بدون محتوای پیام؛ خلاصهٔ هفتگی فقط تجمیعی؛ حذف حساب داده‌های مالی/ممیزی را ناشناس و بقیه را پاک می‌کند.
- **IAP/اندروید:** تأیید سروری بازار با RSA و مایکت با API سروربه‌سرور + fallback RSA؛ ایدمپوتنسی؛ assetlinks از تنظیم ادمین (`android_assetlinks_fingerprints`) و مسیر `/api/assetlinks`.
- **PWA:** `sw.js` نسخه‌دار (`dana-shell-v3` فعلی)؛ precache پوستهٔ آفلاین و آیکون‌ها؛ ناوبری network-first با fallback `/offline`؛ دارایی‌های Next شبکه‌محور با fallback کش؛ هرگز کش‌کردن `/v1`، `/api`، احراز هویت، `/a`، `/admin`، `/shared`، `/login` یا متدهای غیر GET؛ کش صفحه‌ها با خروج/ورود پاک می‌شود؛ افزایش نسخه با هر تغییر رفتار کش. ثبت SW فقط در بستر امن (HTTPS یا `localhost`/`127.0.0.1`) انجام می‌شود و خطای ثبت نباید صفحه را خراب کند.
- **مراقبت/عملیات:** `docs/ops/monitoring.md` (Prometheus، `/metrics`، تست بار k6، هشدارها)، `docs/ops/backup-restore.md` (پشتیبان رمزگذاری‌شده/بازگردانی)، `docs/ops/content-import.md` (ایمپورت JSON/Markdown با پیش‌نمایش/تأیید/صف/نسخه‌ها). متریک‌ها: `dana_http_requests_total`, `dana_http_request_duration_seconds`, `dana_uptime_seconds`, حافظه، `dana_db_available`.
- **CI/گیت:** GitHub Actions روی push/PR؛ typecheck/test/build. تغییرات باید با CI سبز و شاخهٔ هم‌گام با ریموت تحویل شوند. تست E2E به API/DB/Chrome محلی نیاز دارد.

---

## ۱۰. دستورها و دروازهٔ کیفیت

```bash
pnpm install
pnpm db:up                    # postgres + redis (Docker)
pnpm db:migrate               # scripts/migrate.sh: همهٔ مایگریشن‌ها به ترتیب + ثبت در schema_migrations
pnpm db:seed                  # داده نمونه (اختیاری)
pnpm --filter @dana/api dev   # API روی 3001
pnpm --filter @dana/web dev   # وب روی 3000
pnpm --filter @dana/api worker:dev
pnpm typecheck                # همهٔ پکیج‌ها/اپ‌ها
pnpm test                     # تست‌های واحد/یکپارچگی
pnpm eval:ai                  # ارزیابی مجموعهٔ طلایی AI
pnpm lint:openapi             # اعتبارسنجی specs/openapi.yaml
pnpm build                    # build همه (مراقب dev در حال اجرا باش)
pnpm --filter @dana/web test:e2e   # Playwright (نیازمند API/DB محلی و Chrome)
```

پیش از هر تحویل: typecheck سبز، تست‌های مرتبط سبز (و در صورت امکان کل تست‌ها)، build سبز، `eval:ai` در صورت تغییر AI، OpenAPI در صورت تغییر API، بررسی دستی RTL/تم روشن و تاریک/موبایل، نبود راز/دادهٔ واقعی، و به‌روزرسانی مستندات و پنل ادمین.

---

## ۱۱. نقشهٔ تغییر: «اگر فلان را خواستی، این‌ها را بخوان/عوض کن»

| درخواست تغییر | فایل‌ها/قواعد کلیدی |
|---|---|
| رنگ/پالت/تم | `apps/web/app/globals.css` (هر دو بلوک) → `tailwind.config.ts` → همین سند §۱؛ هیچ رنگ خامی در JSX نگذار؛ هر دو تم را چشمی/تست کن |
| فونت/تایپوگرافی/RTL | `globals.css` (`body`, `html[lang=en]`, `h1..h4`) → `tailwind.config.ts` → پیام‌ها/قالب‌بندی؛ خصوصیات منطقی و `dir="ltr"` ورودی‌ها |
| دکمه/ورودی/کامپوننت پایه | `components/ui/*` → مصرف‌کننده‌ها؛ واریانت جدید را در همان فایل با توکن اضافه کن نه کلاس موردی در صفحات |
| هدر، ناوبری، پوسته | `components/layout/Shell.tsx`, `AppHeader.tsx`, `Sidebar.tsx`, `nav.ts` → `lib/messages/*` (برچسب‌ها) → تست RTL/موبایل |
| صفحه/مسیر جدید | `app/.../page.tsx` نازک → view در `features/...` → آیتم `nav.ts` → کلیدهای `messages/fa.ts` + `en.ts` (تایپ `Messages` جاافتادگی را می‌گیرد) → `ROUTE_INVENTORY.md` و §۴ همین سند → تست/اسکرین‌شات |
| ورود/نشست/تمدید | `lib/api.ts`, `lib/session.ts`, `lib/session-channel.ts`, `lib/session-redirect.ts`, `features/auth/LoginView.tsx`, `components/layout/Shell.tsx`؛ سمت سرور `modules/auth.ts`, `lib/sessions.ts`, `lib/otp.ts`؛ تست‌های session/E2E |
| آپلود/پیشرفت | `lib/format.ts` (`uploadPercent`), `lib/api.ts` (XHR), الگوی §۵.۳، تنظیم‌های `*_upload_progress_enabled`؛ در مواد/چت/شفاهی/ایمپورت هم‌رفتار بمان |
| چت/AI/پرامپت | `packages/ai/src/*` → `apps/api/src/modules/chat.ts` → `guard` و سند `SECURITY-PRIVACY.md` → `pnpm eval:ai`؛ نام مدل فقط env |
| کلید/تنظیم ادمین جدید | `apps/api/src/lib/settings.ts` (`RUNTIME_SETTINGS` fa/en + بازه) → خواندن با `readSettingValue` → UI ادمین → تست/ممیزی؛ راز را در DB نگذار |
| مجوز/نقش ادمین | `lib/admin-permissions.ts` (`ADMIN_PERMISSIONS`, `ROLE_PERMISSIONS`) → `requireAdmin` در ماژول مربوطه → پنل ادمین → تست‌های RBAC؛ `X-Admin-Reason` و audit |
| API/قرارداد جدید | `apps/api/src/modules/*` + اسکیمای Zod (مشترک در `packages/shared` اگر لازم است) → `specs/openapi.yaml` → `pnpm lint:openapi` → `lib/types.ts` و مصرف فرانت |
| دیتابیس | مایگریشن جدید در `db/migrations/` + افزودن به `pnpm db:migrate` → `db/seed.sql` در صورت نیاز → serialize/تست |
| پول/پرداخت | قاعدهٔ BIGINT ریال/نمایش تومان؛ `modules/payments.ts`, `billing.ts`, `lib/payments/*`؛ verify سرور، ایدمپوتنسی، تطبیق/بازپرداخت چهارچشمی؛ درگاه خارجی ممنوع |
| صف/کارگر | `apps/api/src/lib/queue.ts`, `worker.ts`, `lib/materialProcessing.ts`/`mediaProcessing.ts`؛ jobId یکتا، backoff، cleanup، کارگر جدا؛ خاموشی Redis نباید اپ را بشکند |
| PWA/سرویس‌ورکر | `apps/web/public/sw.js` (نسخه را بالا ببر)، `components/pwa/*`, `app/manifest.ts`, `app/install`, `app/offline`؛ هرگز API/احراز هویت را کش نکن |
| انیمیشن | `components/motion/*`, `MotionProvider`؛ فقط transform/opacity، احترام به reduced-motion، پاک‌سازی؛ 3D فقط لندینگ |
| متن/ترجمه | `apps/web/lib/messages/fa.ts` + `en.ts` هم‌زمان؛ `fill()` برای جای‌گذاری؛ هیچ رشتهٔ فارسی/انگلیسی مستقیم در JSX |
| مستندات | همین سند + مستند تخصصی مربوطه + changelog کوتاه در `docs/changelog/` در صورت تغییر رفتار |

---

## ۱۲. فهرست مستندات مرتبط

- `docs/DESIGN_SYSTEM.md` — خلاصهٔ سیستم طراحی (جزئیات دقیق پالت در همین سند §۱).
- `docs/FRONTEND_ARCHITECTURE.md` — ساختار فرانت‌اند، Server/Client، پنل ادمین، تست‌ها.
- `docs/ANIMATION_SYSTEM.md` — اصول حرکت، کامپوننت‌ها، صحنهٔ سه‌بعدی، عملکرد.
- `docs/STACK-DECISIONS.md` — انتخاب‌های استک و دلیل انحراف از مرجع، شرایط بازبینی.
- `docs/ROUTE_INVENTORY.md` — فهرست مسیرها و نمای کلی API.
- `docs/SECURITY-PRIVACY.md` — جزئیات امنیت، حریم خصوصی، RBAC، سهمیه و شناسهٔ مدل.
- `docs/INTEGRATION.md` — یکپارچه‌سازی‌ها؛ `docs/DELIVERY.md` — وضعیت تحویل؛ `docs/MVP.md` — دامنه/معیار پذیرش.
- `docs/ops/monitoring.md`، `docs/ops/backup-restore.md`، `docs/ops/content-import.md`.
- `specs/openapi.yaml` — قرارداد API؛ `db/migrations/` — اسکیمای داده؛ `README.md` — نمای کلی و راه‌اندازی.
