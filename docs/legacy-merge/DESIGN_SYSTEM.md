# سیستم طراحی دانا (Design System)

سبک بصری: **Premium Immersive EdTech** — پس‌زمینهٔ سرمه‌ای تیره، شیشه‌مات کنترل‌شده (Glassmorphism)، نورهای گرادیانی بنفش/فیروزه‌ای و لهجهٔ طلایی. همهٔ رنگ‌ها از توکن‌ها و متغیرهای CSS می‌آیند تا دو تم تاریک و روشن بدون تکرار کد پشتیبانی شوند.

## ۱. منابع حقیقت

| منبع | مسیر | نقش |
| --- | --- | --- |
| توکن‌های TS | [`packages/ui/src/tokens.ts`](../packages/ui/src/tokens.ts) | پالت دو تم (`palette`)، شعاع‌ها (`radii`)، سایه‌ها (`shadows`)، گرادیان‌ها (`gradients`)، حرکت (`motion`)، `cssVariables()` |
| متغیرهای CSS | [`apps/web/src/app/globals.css`](../apps/web/src/app/globals.css) | `:root, [data-theme='dark']` و `[data-theme='light']`؛ کلاس‌های `.glass`، `.brand-gradient`، `.text-gradient`، `.page-glow`، `.mesh-bg`، `.grid-lines`، `.prose-dana` |
| Tailwind | [`apps/web/tailwind.config.ts`](../apps/web/tailwind.config.ts) | نگاشت رنگ‌ها به `var(--…)`، فونت‌ها، انیمیشن‌ها (`float`, `shimmer`, `fadeUp`, `pulseGlow`) |
| کامپوننت‌ها | [`packages/ui/src/components.tsx`](../packages/ui/src/components.tsx) | ۱۵ کامپوننت پایه با `cn` (`clsx` + `tailwind-merge`) |
| تم و زبان | [`apps/web/src/lib/theme.tsx`](../apps/web/src/lib/theme.tsx) | `ThemeProvider`، `useTheme`، دیکشنری `dict` |

> قاعده: در کامپوننت‌های جدید رنگ HEX هاردکد نکنید؛ از `var(--primary)`، `var(--surface)` و… یا کلاس‌های Tailwind (`bg-surface`, `text-muted`) استفاده کنید. HEX فقط در `tokens.ts`/`globals.css` مجاز است.

## ۲. رنگ‌ها

### تم تاریک (پیش‌فرض)

| توکن | متغیر CSS | مقدار | کاربرد |
| --- | --- | --- | --- |
| Background | `--bg` | `#070B18` | پس‌زمینهٔ اصلی |
| Background Secondary | `--bg-2` | `#0B1224` | لایه‌های عمیق‌تر، بلوک کد |
| Surface | `--surface` | `#0F1830` | کارت‌ها |
| Surface Secondary | `--surface-2` | `#15203D` | کنترل‌ها، هاور، چیپ‌ها |
| Border | `--border` | `#24324F` | مرزها |
| Text | `--text` | `#F4F7FF` | متن اصلی |
| Muted | `--muted` | `#9AA8C7` | متن کم‌اهمیت |
| Primary | `--primary` | `#3B63F5` | دکمهٔ اصلی، لینک، حلقهٔ فوکوس |
| Primary Foreground | `--primary-fg` | `#FFFFFF` | متن روی Primary |
| Purple | `--purple` | `#9B7DFF` | گرادیان برند، تأکید |
| Aqua | `--aqua` | `#2DE2C5` | موفقیت/درخشش، گرادیان |
| Gold | `--gold` | `#F6C56B` | نشان‌ها، دستاورد، برجسته‌سازی |
| Danger | `--danger` | `#FF6B7A` | خطا، حذف |
| Success | `--success` | `#35D49A` | موفقیت |
| Warning | `--warning` | `#F6B45B` | هشدار |

### تم روشن

| توکن | متغیر CSS | مقدار |
| --- | --- | --- |
| Background | `--bg` | `#F5F7FC` |
| Background Secondary | `--bg-2` | `#EDF1F9` |
| Surface | `--surface` | `#FFFFFF` |
| Surface Secondary | `--surface-2` | `#F2F5FB` |
| Border | `--border` | `#DFE6F2` |
| Text | `--text` | `#0E1729` |
| Muted | `--muted` | `#5B6B88` |
| Primary | `--primary` | `#2B55E6` |
| Purple | `--purple` | `#6D3FF0` |
| Aqua | `--aqua` | `#0D9488` |
| Gold | `--gold` | `#9A6A12` |
| Danger | `--danger` | `#D93A4B` |
| Success | `--success` | `#0F9D6B` |
| Warning | `--warning` | `#A26A0B` |

مقادیر روشن برای تأمین کنتراست کافی روی پس‌زمینهٔ روشن تیره‌تر شده‌اند (مثلاً Aqua از `#2DE2C5` به `#0D9488` و Gold از `#F6C56B` به `#9A6A12`).

### شیشه و درخشش

- `--glass`: تاریک `rgba(15, 24, 48, 0.62)` / روشن `rgba(255, 255, 255, 0.72)`؛ کلاس `.glass` = پس‌زمینهٔ شیشه + `backdrop-filter: blur(18px) saturate(1.25)` + مرز نیمه‌شفاف.
- `--glow`: تاریک `rgba(59, 99, 245, 0.35)` / روشن `rgba(43, 85, 230, 0.22)`.

## ۳. تایپوگرافی

| نقش | فونت | منبع |
| --- | --- | --- |
| متن فارسی/RTL | **Vazirmatn Variable** | `@fontsource-variable/vazirmatn` (self-hosted) |
| متن لاتین/LTR | **Inter Variable** | `@fontsource-variable/inter` |
| کد و مونواسپیس | **JetBrains Mono Variable** | `@fontsource-variable/jetbrains-mono` |

- `body` در حالت RTL: `Vazirmatn Variable, Inter Variable, Segoe UI, Tahoma, system-ui, sans-serif` با `font-feature-settings: 'ss01'`.
- `html[dir='ltr'] body`: `Inter Variable` اول.
- Tailwind: `font-sans` (فارسی)، `font-latin` (Inter)، `font-mono`.
- متن Markdown در کلاس `.prose-dana`: `line-height: 2`، `font-size: 0.95rem`، `overflow-wrap: anywhere`؛ کد درون‌خطی و بلوک کد `direction: ltr` می‌گیرند.
- فرمول‌های ریاضی با **KaTeX** (`remark-math` + `rehype-katex`) رندر می‌شوند و CSS آن در `layout.tsx` وارد شده است.

## ۴. فاصله، شعاع، سایه و حرکت

### شعاع (`radii`)

| توکن | مقدار | کاربرد نمونه |
| --- | --- | --- |
| `xs` | `6px` | کد درون‌خطی |
| `sm` | `10px` | برچسب‌ها |
| `md` | `14px` | بلوک کد، کارت‌های کوچک |
| `lg` | `20px` | کارت‌ها |
| `xl` | `28px` | پنل‌های بزرگ/هیرو |
| `full` | `999px` | چیپ‌ها، آواتار |
| Tailwind `rounded-4xl` | `2rem` | پنل‌های ویژه |

### سایه‌ها (`shadows`)

- `sm`: `0 1px 2px rgba(4,10,28,.25)` · `md`: `0 8px 24px rgba(4,10,28,.28)` · `lg`: `0 24px 64px rgba(4,10,28,.36)`
- `glow`: `0 0 0 1px rgba(59,99,245,.35), 0 18px 60px rgba(59,99,245,.25)` برای دکمه/کارت تأکیدی.

### گرادیان‌ها

- `gradients.brand` / `.brand-gradient`: `linear-gradient(135deg, #3B63F5 0%, #9B7DFF 55%, #2DE2C5 100%)`
- `gradients.surface`: دو نور شعاعی آبی/بنفش در گوشه‌های بالا.
- `gradients.text` / `.text-gradient`: متن گرادیانی (در تم روشن نسخهٔ تیره‌تر جایگزین می‌شود).
- `.mesh-bg`، `.page-glow` و `.grid-lines` برای عمق پس‌زمینه.

### حرکت (`motion`)

| توکن | مقدار |
| --- | --- |
| `fast` | `160ms` |
| `base` | `240ms` |
| `slow` | `420ms` |
| `easing` | `cubic-bezier(0.22, 1, 0.36, 1)` |

انیمیشن‌های Tailwind: `animate-float` (۶ ثانیه)، `animate-shimmer` (۲٫۴ ثانیه)، `animate-fadeUp` (۰٫۵ ثانیه)، `animate-pulseGlow` (۳٫۵ ثانیه). کتابخانهٔ **Motion** برای ترنزیشن‌های UI و **Three.js** برای صحنهٔ سه‌بعدی هیرو (`components/HeroScene.tsx`، بارگذاری تنبل و فقط کلاینت) استفاده شده‌اند.

## ۵. کتابخانهٔ کامپوننت‌ها (`@dana/ui`)

| کامپوننت | امضا/پرپ‌های مهم | توضیح |
| --- | --- | --- |
| `Button` | `variant?: primary\|secondary\|ghost\|danger\|outline` (پیش‌فرض `primary`)، `size?: sm\|md\|lg\|icon`، `loading` | با `forwardRef`، حالت `disabled` هنگام loading، اسپینر داخلی، حلقهٔ فوکوس |
| `Card` | `glass?: boolean` | کارت با پس‌زمینهٔ سطح یا شیشه |
| `CardTitle` / `CardDescription` | پرپ‌های HTML | عنوان و توضیح کارت |
| `Input` / `Textarea` / `Label` | `forwardRef` | فیلدهای فرم با استایل یکسان |
| `FieldError` | `children` | پیام خطای فیلد |
| `Badge` | `tone?: … \| gold` | برچسب وضعیت/دسته |
| `Progress` | `value` | نوار پیشرفت |
| `Skeleton` | `className` | اسکلتون بارگذاری |
| `EmptyState` | متن/آیکون/اکشن | حالت خالی |
| `Spinner` | `className` | اسپینر |
| `Tabs` | — | تب‌ها |
| `Dialog` | `maxWidth?: string` (پیش‌فرض `max-w-lg`) | مودال با overlay |

کامپوننت‌های اختصاصی وب در `apps/web/src/components/`:

- `AppShell` — پوستهٔ برنامه: ناوبری کناری (گروه‌های یادگیری/ابزارها/حساب/مدیریت)، نوار بالا، اعلان‌ها، منوی کاربر، کشوی موبایل.
- `Markdown` — رندر Markdown + ریاضی + کد + نقل‌قول با `.prose-dana`.
- `HeroScene` — صحنهٔ سه‌بعدی سبک با Three.js (dynamic import، بدون SSR).
- `ThemeLangToggle` — سوییچ تم تاریک/روشن و زبان فارسی/English.
- `Pwa` — ثبت Service Worker، دکمهٔ نصب، بنر آفلاین.
- `Toast` — اعلان‌های کوتاه داخل برنامه.
- `States` — حالت‌های بارگذاری/خطا/خالی مشترک.
- `Logo` — نشان برند.

## ۶. دو تم و دو جهت

- **تم:** `ThemeProvider` مقدار `data-theme="dark"|"light"` را روی `<html>` می‌گذارد؛ پیش‌فرض `dark`؛ انتخاب کاربر در `localStorage` با کلید `dana-theme` ذخیره و در پروفایل سرور نیز نگهداری می‌شود.
- **زبان/جهت:** `lang="fa" dir="rtl"` پیش‌فرض در `layout.tsx`. با انتخاب English، `lang="en"` و `dir="ltr"` روی `<html>` اعمال می‌شود (ذخیره در `dana-locale`).
- دیکشنری `dict` در `theme.tsx` کلیدهای دوزبانهٔ پوسته، لندینگ و ورود را دارد. **صفحات ابزار درون داشبورد عمدتاً فارسی‌محور هستند** و ترجمهٔ کامل انگلیسی آن‌ها انجام نشده است؛ این یک شکاف شناخته‌شده است.
- در CSS از ویژگی‌های منطقی (`padding-inline-start`, `border-inline-start`, `text-align: start`) استفاده شده تا RTL/LTR بدون نسخهٔ جداگانه کار کند.

## ۷. دسترس‌پذیری (وضعیت صادقانه)

رعایت‌شده:
- حلقهٔ فوکوس سراسری `:focus-visible` با `outline: 2px solid var(--primary)`.
- دکمه‌ها و کنترل‌ها `aria-label` در جاهای حساس (ناوبری، تم/زبان، دیالوگ‌ها) دارند؛ `Dialog` دارای `role="dialog"`، `aria-modal="true"` و بستن با کلید Escape است.
- کنتراست متن‌ها در هر دو تم با رنگ‌های تیره‌تر/روشن‌تر تنظیم شده است.
- قاعدهٔ `@media (prefers-reduced-motion: reduce)` در `globals.css` انیمیشن‌ها را برای کاربران حساس به حرکت کاهش می‌دهد.

انجام‌نشده:
- ممیزی خودکار با axe/Lighthouse و تست صفحه‌خوان واقعی انجام نشده است.
- بازبینی دستی کامل همهٔ ۳۴ صفحه برای aria و ترتیب فوکوس انجام نشده است.

## ۸. قواعد مشارکت طراحی

1. رنگ جدید فقط با افزودن توکن در `tokens.ts` و متغیر در `globals.css` برای هر دو تم.
2. هر کامپوننت جدید باید حالت‌های loading / empty / error / disabled و فوکوس کیبورد داشته باشد.
3. متن رابط جدید باید در `dict` با کلید و هر دو زبان اضافه شود (حتی اگر فعلاً فارسی‌محور است).
4. اعداد، تاریخ و مبالغ فقط با کمک `apps/web/src/lib/format.ts` (`faNum`, `toman`, `faDate`, `faDateTime`, `faDay`) نمایش داده شوند.
5. آیکون‌ها از `lucide-react` با اندازهٔ یکنواخت (معمولاً ۱۶/۱۸/۲۰) و `aria-hidden` برای تزئینی‌ها.
6. افکت شیشه‌ای را محدود به هدرها/کارت‌های شاخص نگه دارید؛ برای خوانایی طولانی از سطوح مات استفاده کنید.
