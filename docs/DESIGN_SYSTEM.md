# سیستم طراحی دانا — Premium Immersive EdTech

> منبع حقیقت: `apps/web/app/globals.css` و `apps/web/tailwind.config.ts`. هر کامپوننت باید از توکن‌ها استفاده کند؛ رنگ hex پراکنده در صفحات مجاز نیست.
>
> **مرجع کامل و به‌روز پالت (RGB/Hex هر دو تم)، الگوهای کامپوننت، حرکت، دسترس‌پذیری و نقشهٔ تغییر:** [`PROJECT_BLUEPRINT.md`](PROJECT_BLUEPRINT.md). این سند خلاصهٔ تخصصی است؛ در اختلاف، کد توکن‌ها و سپس Blueprint مبناست.

## ۱. هویت بصری

سبک «Premium Immersive EdTech» با هدف تمرکز طولانی‌مدت دانش‌آموز و حس محصول حرفه‌ای:

- **تاریک (پیش‌فرض تجربهٔ شبانه)**: پس‌زمینهٔ سرمه‌ای بسیار عمیق چندلایه (`#070B18` / `#0B1224`)، سطوح `#0F1830` تا `#1C2A4E`، درخشش‌های محیطی محدود در هیرو و کارت‌های شاخص.
- **روشن**: سفید مایل به خاکستری (`#F5F7FC`) با سطوح سفید و مرزهای آبی‌خاکستری روشن، کنتراست بالا برای مطالعهٔ روز.
- **رنگ اصلی**: آبی الکتریکی/ایندیگو (`--primary`) برای اقدام اصلی، لینک و حالت انتخاب‌شده.
- **مکمل‌ها**: بنفش ملایم (`--iris`) برای گرادیان‌های کنترل‌شده و فیروزه‌ای (`--aqua`) برای موفقیت/تسلط/پیشرفت؛ طلایی (`--accent`) به‌عنوان تأکید کم‌مصرف (زمان، نشان، هشدار ملایم).
- **وضعیت‌ها**: `success`, `warning`, `danger`, `streak` معنای ثابت دارند و با آیکون/متن هم همراه‌اند (نه فقط رنگ).

## ۲. توکن‌های رنگ (کانال RGB + alpha)

| گروه | متغیرها | کاربرد |
|---|---|---|
| پس‌زمینه | `--bg`, `--bg-muted` | بدنه و بخش‌های فرورفته |
| سطح | `--surface`, `--surface-2`, `--surface-3` | کارت، ورودی، حالت فشرده/غیرفعال |
| مرز | `--border`, `--border-strong` | جداکننده و حالت hover |
| متن | `--text`, `--text-muted`, `--link` | متن اصلی/کمکی/لینک |
| برند | `--primary`, `--primary-hover`, `--primary-soft` | دکمهٔ اصلی، انتخاب، فوکوس |
| مکمل | `--iris`, `--iris-soft`, `--aqua`, `--aqua-soft` | گرادیان، موفقیت، نمودار |
| تأکید | `--accent`, `--accent-soft` (در Tailwind: `gold`) | طلایی ملایم |
| وضعیت | `--success`, `--warning`, `--danger`, `--streak` | بازخورد معنایی |
| شیشه | `--glass`, `--glass-alpha` | هدر/مودال/کشو با `glass-panel` |
| روکش و تأکید | `--overlay`, `--on-accent` | پس‌زمینهٔ مودال/کشو (`bg-overlay/65`) و متن روی طلایی/تأکید (`text-on-accent`) |

در Tailwind: `bg`, `bg-muted`, `surface`, `surface-2`, `surface-3`, `border`, `border-strong`, `text`, `text-muted`, `primary`, `primary-soft`, `iris`, `iris-soft`, `aqua`, `aqua-soft`, `gold`, `gold-soft`, `accent`, `overlay`, `on-accent`, `success`, `warning`, `danger`, `streak`, `link`.

## ۳. تایپوگرافی

- **فارسی**: `Vazirmatn Variable` (self-host از Fontsource) با `line-height: 1.8`.
- **انگلیسی**: `Inter Variable` با `line-height: 1.65` روی `html[lang="en"]`.
- **اعداد/کد**: `JetBrains Mono Variable` و کلاس `tabular` برای هم‌ترازی اعداد.
- **مقیاس**: عنوان صفحه `text-xl sm:text-2xl font-extrabold`، عنوان کارت `text-base font-extrabold`، بدنه `text-sm leading-7`، توضیح `text-xs leading-6`، برچسب کوچک `text-[11px] font-semibold`.
- **RTL/LTR**: جهت صفحه از `html[dir]` می‌آید؛ کلاس‌های منطقی `ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*` و `rtl:rotate-180` برای آیکون جهت‌دار استفاده می‌شوند. ورودی‌های عددی/تلفن/کد با `dir="ltr"`.

## ۴. فاصله، شعاع و سایه

- **شعاع**: `sm 10px`, `md 14px`, `lg 20px`, `xl 26px`, `2xl 32px` (در Tailwind override). کارت‌های شاخص `rounded-[20px]`، کنترل‌ها `rounded-[12px]`، آیکون‌ها `rounded-[13px]/[14px]`.
- **فاصله**: شبکهٔ ۴px؛ padding کارت `p-4 sm:p-5/6`، فاصلهٔ بخش‌ها `mt-5/8`، عرض محتوا `max-w-page = 1240px` با `page-container`.
- **سایه**: `shadow-card` برای کارت، `shadow-glow` برای دکمه/آیکون برند، سایه‌های عمقی فقط در دارک. گرادیان‌ها ملایم و حداکثر دو-سه رنگ‌اند.

## ۵. کامپوننت‌های پایه (`components/ui`)

| کامپوننت | توضیح |
|---|---|
| `Button` | واریانت‌های `primary` (گرادیان آبی→بنفش)، `secondary`، `ghost`، `soft`، `danger`؛ سایز `sm/md/lg`، `loading`، `icon`، `fullWidth` |
| `Card` / `CardTitle` / `CardDescription` | پایه روی کلاس `surface-card`؛ سازگار با هر دو پوسته |
| `Input` | ارتفاع ۴۴px، حلقهٔ فوکوس ۴px، `hint` و `error` با `aria-describedby` |
| `Alert` | چهار لحن با `role="alert"/"status"` و آیکون |
| `Badge` | نُه لحن با نقطهٔ رنگی و مرز |
| `StatCard` | کارت آمار با آیکون رنگی و مقدار `ReactNode` (بدون `<p>` تودرتو) |
| `EmptyState` | حالت خالی با آیکون، عنوان، توضیح و اقدام |
| `Skeleton` / `SkeletonRows` | اسکلتون با shimmer |
| `Icon` | مجموعهٔ SVG درون‌خطی؛ افزودن آیکون جدید فقط در همین فایل |
| `OtpInput` | ۶ خانه با جابه‌جایی خودکار، paste و لرزش خطا |
| `Toast`, `LanguageSwitcher`, `ThemeToggle`, `Logo` | عناصر سراسری |

## ۶. الگوهای صفحه

- **سربرگ صفحه**: `PageHeader` با آیکون در کاشی `primary-soft`، عنوان، توضیح و اقدام‌ها.
- **کارت شیشه‌ای/سطحی**: کلاس `surface-card`؛ در دارک گرادیان ملایم سطح و خط نوری بالای کارت. `surface-card-hover` فقط برای کارت‌های قابل کلیک.
- **پس‌زمینه‌های محیطی**: `bg-hero-glow`، `bg-app-glow`، `bg-grid`، `bg-dots` با `aria-hidden` و `pointer-events-none`.
- **چیدمان چت**: `chat-shell` ارتفاع را با `100dvh` و `safe-area-inset-bottom` تنظیم می‌کند؛ در دسکتاپ سه ستون (ناوبری سراسری، پنل گفتگوها `ThreadsPanel` و فضای چت) و در موبایل کشوی گفتگوها از سمت end باز می‌شود. هدر چت (`ChatHeader`) هویت واقعی دانا، وضعیت زنده، سهمیهٔ پیام و عنوان گفتگوی فعال را نشان می‌دهد؛ پاسخ‌های مدل با `RichText` (تیتر، جدول، ریاضی KaTeX، کد و کارت‌های مسئله/مراحل/جواب/نکته/مثال) و منابع در `ChatBubble` رندر می‌شوند و اسکرول هوشمند فقط وقتی کاربر پایین گفتگوست دنبال می‌شود.
- **نوار پیشرفت**: `role="progressbar"` با `aria-valuemin/max/now` و گرادیان `from-primary via-iris to-aqua`.
- **پدینگ لمسی**: حداقل ۴۴px برای دکمه‌های اصلی در موبایل؛ `focus-visible` سراسری.

## ۷. دسترس‌پذیری

- ساختار عنوان‌ها منطقی (`h1` در `PageHeader` یا هیرو، `h2` برای بخش‌ها).
- همهٔ آیکون‌های تزئینی `aria-hidden`؛ دکمه‌های آیکونی `aria-label` دارند.
- وضعیت‌ها فقط با رنگ منتقل نمی‌شوند (متن/آیکون/الگو).
- `prefers-reduced-motion` در CSS و کامپوننت‌های Motion رعایت می‌شود.
- کنتراست متن اصلی/کمکی در هر دو پوسته با نسبت‌های WCAG AA برای متن معمولی تنظیم شده است.

## ۸. قواعد توسعه

1. رنگ جدید فقط با افزودن متغیر در `:root` و `[data-theme="dark"]` و نگاشت Tailwind؛ رنگ خام در صفحه ممنوع.
2. برای نمایش عدد از `formatNumber/formatPercent/formatToman` و `tabular-nums` استفاده شود.
3. انیمیشن فقط روی `transform` و `opacity` (به‌جز نوار پیشرفت با `width` کنترل‌شده).
4. هیچ متن فارسی/انگلیسی مستقیم در JSX نوشته نشود؛ کلید در هر دو فایل پیام اضافه شود.
