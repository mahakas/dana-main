import type { FastifyReply } from "fastify";

/** بدنه خطای RFC 7807 (application/problem+json) با پیام‌های فارسی. */
export interface ProblemBody {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  errors?: { path: string; message: string }[];
}

/**
 * زمینه ساختاری یک خطای اعتبارسنجی zod (کد و پارامترهایش)؛ فقط داخلی است و
 * در بدنه پاسخ ارسال نمی‌شود. هنگام ارسال، پیام بر اساس زبان درخواست از
 * روی همین کد بازسازی می‌شود تا پیام پیش‌فرض zod در هیچ زبانی بیگانه نماند.
 */
export interface ValidationIssueContext {
  code: string;
  minimum?: number;
  maximum?: number;
  inclusive?: boolean;
  exact?: boolean;
  multipleOf?: number;
  expected?: string;
  received?: string;
  validation?: string;
  type?: string;
  options?: string[];
  keys?: string[];
}

export interface ProblemErrorItem {
  path: string;
  message: string;
  validation?: ValidationIssueContext;
}

export interface ProblemInput {
  status: number;
  title: string;
  detail?: string;
  errors?: ProblemErrorItem[];
  /** شناسه معنایی برای type؛ پیش‌فرض http-<status> */
  code?: string;
}

/** خطای قابل‌نمایش به کلاینت؛ در error handler به problem+json تبدیل می‌شود. */
export class ProblemError extends Error {
  readonly status: number;
  readonly type: string;
  readonly title: string;
  readonly detail?: string;
  readonly errors?: ProblemErrorItem[];

  constructor(input: ProblemInput) {
    super(input.detail ?? input.title);
    this.name = "ProblemError";
    this.status = input.status;
    this.title = input.title;
    this.detail = input.detail;
    this.errors = input.errors;
    this.type = `https://dana.example/problems/${input.code ?? `http-${input.status}`}`;
  }
}

export function problem(input: ProblemInput): ProblemError {
  return new ProblemError(input);
}

/**
 * خطای محافظ دیتابیس برای تغییر اقلام Blueprint منتشرشده.
 * Trigger با SQLSTATE اختصاصی DA001 آن را می‌دهد تا هیچ مسیر نوشتنی (API یا SQL
 * مستقیم) نتواند قانون تغییرناپذیری را دور بزند و پیام خام دیتابیس به کلاینت نشت نکند.
 */
export function isPublishedBlueprintImmutableViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    ((error as { code?: unknown }).code === "DA001" ||
      (error as { code?: unknown }).code === "DA002" ||
      (error as { code?: unknown }).code === "DA003")
  );
}

/** اگر خطا مربوط به تغییرناپذیری باشد، آن را به ProblemError پایدار تبدیل می‌کند. */
export function translatePublishedBlueprintViolation(error: unknown): never {
  if (isPublishedBlueprintImmutableViolation(error)) {
    throw problem({
      status: 409,
      title: "نسخهٔ منتشرشده تغییر نمی‌کند",
      code: "BLUEPRINT_PUBLISHED_IMMUTABLE",
      detail: "ترکیب آزمون منتشرشده تغییرناپذیر است؛ برای تغییر، نسخهٔ تازه بسازید.",
    });
  }
  throw error;
}

export function unauthorized(detail = "توکن معتبر نیست یا نشست منقضی شده است."): ProblemError {
  return problem({ status: 401, title: "احراز هویت نامعتبر", detail });
}

export function forbidden(detail = "برای این عملیات مجوز ندارید."): ProblemError {
  return problem({ status: 403, title: "دسترسی مجاز نیست", detail });
}

export function notFound(detail = "مورد درخواستی پیدا نشد."): ProblemError {
  return problem({ status: 404, title: "یافت نشد", detail });
}

export function conflict(detail: string): ProblemError {
  return problem({ status: 409, title: "وضعیت نامعتبر", detail });
}

export function badRequest(detail: string, errors?: ProblemErrorItem[]): ProblemError {
  return problem({ status: 422, title: "درخواست نامعتبر", detail, errors });
}

export function tooManyRequests(detail: string): ProblemError {
  return problem({ status: 429, title: "درخواست بیش از حد", detail });
}

/**
 * کاتالوگ انگلیسی عنوان‌ها و جزئیات خطا؛ کلید هر مدخل، متن فارسی فعلی API است.
 * متن ناشناخته به فارسی برمی‌گردد (پیش‌فرض، بدون تغییر رفتار قبلی و تست‌ها).
 * انتخاب زبان فقط از هدر Accept-Language درخواست است؛ پیش‌فرض فارسی.
 */
const TITLE_EN: Record<string, string> = {
  "احراز هویت نامعتبر": "Invalid authentication",
  "دسترسی مجاز نیست": "Access denied",
  "یافت نشد": "Not found",
  "وضعیت نامعتبر": "Invalid state",
  "درخواست نامعتبر": "Invalid request",
  "درخواست بیش از حد": "Too many requests",
  "خطای سرور": "Server error",
  "سرویس کوییز": "Quiz service",
  "سرویس پردازش فایل": "File processing service",
  "حجم فایل بیش از حد مجاز": "File too large",
  "نوع محتوا پشتیبانی نمی‌شود": "Unsupported media type",
  "متد پشتیبانی نمی‌شود": "Method not allowed",
  "خطا در درخواست": "Request failed",
  "تعمیر در حال انجام است": "Maintenance in progress",
  "داشبورد والد": "Parent dashboard",
  "فضای معلم": "Teacher space",
  "ساخت PDF گزارش ناموفق بود": "Report PDF generation failed",
  "آرشیو امتحانات غیرفعال است": "Exam archive is disabled",
  "خرید درون‌برنامه‌ای غیرفعال است": "In-app purchase is disabled",
  "صف پردازش در دسترس نیست": "Processing queue unavailable",
  "مالکیت خرید تأیید نشد": "Purchase ownership could not be verified",
  "پلن خرید پیدا نشد": "Purchase plan not found",
  "پیکربندی خرید نامعتبر است": "Invalid purchase configuration",
  "دیتابیس در دسترس نیست": "Database unavailable",
  "مدل از فایل تنظیمات می‌آید": "Model comes from the config file",
};

const TITLE_BY_STATUS_EN: Record<number, string> = {
  400: "Invalid request",
  401: "Invalid authentication",
  403: "Access denied",
  404: "Not found",
  405: "Method not allowed",
  409: "Invalid state",
  413: "File too large",
  415: "Unsupported media type",
  422: "Invalid request",
  429: "Too many requests",
  500: "Server error",
};

const DETAIL_EN: Record<string, string> = {
  "توکن معتبر نیست یا نشست منقضی شده است.": "Invalid token or expired session.",
  "برای این عملیات مجوز ندارید.": "You are not authorized for this operation.",
  "مورد درخواستی پیدا نشد.": "The requested item was not found.",
  "مسیر یا مورد درخواستی پیدا نشد.": "The requested route or item was not found.",
  "این مسیر وجود ندارد.": "This route does not exist.",
  "نوع محتوای ارسالی پشتیبانی نمی‌شود.": "The submitted content type is not supported.",
  "فایل ارسالی بزرگ‌تر از سقف مجاز است.": "The uploaded file exceeds the size limit.",
  "درخواست با خطا مواجه شد.": "The request failed.",
  "به سقف درخواست در دقیقه رسیدید؛ کمی صبر کنید و دوباره تلاش کنید.":
    "You have reached the per-minute request limit; wait a moment and try again.",
  "سقف پیام چت امروز شما پر شده است؛ فردا دوباره تلاش کنید.":
    "You have reached your daily chat limit; please try again tomorrow.",
  "سقف کوییز امروز شما پر شده است؛ فردا دوباره تلاش کنید.":
    "You have reached your daily quiz limit; please try again tomorrow.",
  "تولید پاسخ متوقف شد.": "Response generation was stopped.",
  "مقدار تنظیم باید عدد صحیح بین ۲۵۶ و ۸۱۹۲ باشد.": "The value must be an integer between 256 and 8192.",
  "آرشیو امتحانات رسمی در حال حاضر توسط مدیریت غیرفعال شده است.":
    "The official exam archive has been disabled by the administration.",
  "خرید درون‌برنامه‌ای در حال حاضر توسط مدیریت غیرفعال است.":
    "In-app purchases are currently disabled by the administration.",
  "developerPayload خرید با کاربر واردشده هم‌خوانی ندارد.":
    "The purchase developerPayload does not match the signed-in user.",
  "developerPayload خرید باید برابر شناسهٔ کاربر واردشده باشد.":
    "The purchase developerPayload must equal the signed-in user ID.",
  "اتصال به صف پس‌زمینه برقرار نشد؛ کمی بعد دوباره تأیید کنید.":
    "Could not reach the background queue; confirm again shortly.",
  "ثبت پرداخت خرید ناموفق بود.": "Failed to record the purchase payment.",
  "ثبت پیش‌نمایش ایمپورت ناموفق بود.": "Failed to record the import preview.",
  "دیتابیس در دسترس نیست": "Database is unavailable",
  "زمان آزمون به پایان رسیده است.": "The test time is over.",
  "ساخت آزمون ناموفق بود.": "Failed to create the test.",
  "ساخت سفارش خرید ناموفق بود.": "Failed to create the purchase order.",
  "فایل ارسال‌شده خالی است.": "The uploaded file is empty.",
  "فایل باید متن UTF-8 معتبر باشد.": "The file must be valid UTF-8 text.",
  "فایل متنی نباید بایت صفر داشته باشد.": "The text file must not contain null bytes.",
  "فرمت فایل باید json یا markdown باشد (پسوند json/md یا پارامتر format).":
    "The file format must be json or markdown (json/md extension or format parameter).",
  "محتوای ایمپورت نباید نویسهٔ صفر داشته باشد.": "The import content must not contain null characters.",
  "پلن فعالی برای این محصول تعریف نشده است؛ با پشتیبانی تماس بگیرید.":
    "No active plan is configured for this product; contact support.",
  "پاسخ طولانی‌تر از حد مجاز بود و کامل تولید نشد؛ خلاصه‌تر بپرسید.":
    "The answer exceeded the length limit and was not completed; try asking for a shorter answer.",
  "ورودی درخواست با قالب مورد انتظار هم‌خوانی ندارد.": "The request body does not match the expected format.",
  "flag پیدا نشد.": "Flag not found.",
  "آخرین مالک را نمی‌توان به نقش دیگری تغییر داد؛ اول یک مالک دیگر تعیین کنید.":
    "The last owner cannot be changed to another role; appoint another owner first.",
  "آخرین مالک قابل لغو نیست؛ اول مالک دیگری تعیین کنید.":
    "The last owner cannot be removed; appoint another owner first.",
  "این ایمیل قبلاً برای حساب دیگری ثبت شده است.": "This email is already registered to another account.",
  "این بازپرداخت قبلاً پردازش شده است.": "This refund has already been processed.",
  "این تلاش قبلاً ثبت شده است.": "This attempt has already been recorded.",
  "این سفارش در وضعیت قابل پرداخت نیست.": "This order is not in a payable state.",
  "این پرداخت قبلاً ناموفق یا منقضی شده است.": "This payment has already failed or expired.",
  "این پرداخت هنوز به درگاه هدایت نشده است.": "This payment has not been redirected to the gateway yet.",
  "بازپرداخت جزئی با درگاه زرین‌پال ممکن نیست؛ این متد فقط بازپرداخت کامل انجام می‌دهد.":
    "Partial refunds are not supported by ZarinPal; this method only performs full refunds.",
  "بازپرداخت در درگاه انجام نشد و مبلغی جابه‌جا نشد. وضعیت پرداخت دست‌نخورده ماند؛ بعد از رفع مشکل درگاه دوباره تلاش کنید.":
    "The gateway refund failed and no money moved. The payment status is unchanged; try again after the gateway issue is fixed.",
  "بازپرداخت ناموفق بود": "Refund failed.",
  "برای امنیت، تغییر نقش یا عضویت خودتان را ادمین دیگری انجام می‌دهد؛ اینجا ممکن نیست.":
    "For security, another admin must change your own role or membership; it cannot be done here.",
  "برای امنیت، لغو عضویت خودتان را ادمین دیگری انجام می‌دهد؛ اینجا ممکن نیست.":
    "For security, another admin must cancel your own membership; it cannot be done here.",
  "به‌روزرسانی flag ناموفق بود.": "Failed to update the flag.",
  "به‌روزرسانی تنظیم ناموفق بود.": "Failed to update the setting.",
  "به‌روزرسانی پلن ناموفق بود.": "Failed to update the plan.",
  "تأیید پرداخت ناموفق بود؛ اگر مبلغی کسر شده، از درگاه استعلام کنید.":
    "Payment verification failed; if money was deducted, check with the gateway.",
  "تعداد تلاش‌های ناموفق زیاد است؛ کد جدید بگیرید.": "Too many failed attempts; request a new code.",
  "تعداد کدهای ارسالی زیاد است؛ چند دقیقه بعد دوباره تلاش کنید.":
    "Too many codes requested; try again in a few minutes.",
  "تعداد کدهای درخواستی از این شبکه زیاد است؛ یک ساعت بعد دوباره تلاش کنید.":
    "Too many codes requested from this network; try again in an hour.",
  "شما آخرین مالک ادمین هستید؛ پیش از حذف حساب، مالک دیگری تعیین کنید.":
    "You are the last admin owner; assign another owner before deleting your account.",
  "تلاش کوییز پیدا نشد.": "Quiz attempt not found.",
  "تنظیم پیدا نشد.": "Setting not found.",
  "تولید کوییز ناموفق": "Quiz generation failed.",
  "ثبت درخواست بازپرداخت ناموفق بود.": "Failed to create the refund request.",
  "ثبت عضو تیم ناموفق بود.": "Failed to add the team member.",
  "ثبت ماده ناموفق بود.": "Failed to save the material.",
  "ثبت کوییز ناموفق بود.": "Failed to save the quiz.",
  "حساب شما تعلیق یا حذف شده است.": "Your account has been suspended or deleted.",
  "درخواست بازپرداخت پیدا نشد.": "Refund request not found.",
  "درخواست‌کننده و تأییدکننده نباید یک نفر باشند؛ ادمین دیگری باید تأیید کند.":
    "Requester and approver must be different people; another admin must approve.",
  "سؤالی برای این کوییز ثبت نشده است.": "No questions have been saved for this quiz.",
  "ساخت حساب کاربری ناموفق بود.": "Failed to create the user account.",
  "ساخت سفارش ناموفق بود.": "Failed to create the order.",
  "ساخت پرداخت ناموفق بود.": "Failed to create the payment.",
  "ساخت کوییز در حال حاضر توسط مدیریت غیرفعال است.": "Quiz creation is currently disabled by an administrator.",
  "ساخت گفتگو ناموفق بود.": "Failed to create the conversation.",
  "سفارش پرداخت پیدا نشد.": "Payment order not found.",
  "سفارش پیدا نشد.": "Order not found.",
  "شروع کوییز ناموفق بود.": "Failed to start the quiz.",
  "شما عضو تیم ادمین نیستید.": "You are not a member of the admin team.",
  "عضویت ادمین فعال برای این کاربر پیدا نشد.": "No active admin membership was found for this user.",
  "عضویت ادمین پیدا نشد.": "Admin membership not found.",
  "فاکتور پیدا نشد.": "Invoice not found.",
  "فایل ارسال نشده یا خالی است.": "No file was uploaded, or it is empty.",
  "فایل باید متنی (txt یا md) باشد.": "The file must be text (txt or md).",
  "فایل را با multipart/form-data ارسال کنید.": "Upload the file as multipart/form-data.",
  "فقط فایل‌های متنی با پسوند txt یا md پذیرفته می‌شوند.":
    "Only text files with a txt or md extension are accepted.",
  "فقط پرداخت تأییدشده قابل بازپرداخت است.": "Only verified payments can be refunded.",
  "ماده انتخابی متن استخراج‌شده ندارد.": "The selected material has no extracted text.",
  "ماده درسی پیدا نشد.": "Study material not found.",
  "مبلغ بازپرداخت از مبلغ باقی‌مانده پرداخت بیشتر است.":
    "The refund amount exceeds the remaining payment amount.",
  "مبلغ بازپرداخت از مبلغ پرداخت بیشتر است.": "The refund amount exceeds the payment amount.",
  "مدل خروجی معتبری برنگرداند؛ دوباره تلاش کنید.": "The model did not return valid output; please try again.",
  "مشکلی پیش آمد؛ دوباره تلاش کنید.": "Something went wrong; please try again.",
  "نقش ادمین شما برای این عملیات مجوز ندارد.": "Your admin role is not authorized for this operation.",
  "نقش ادمین نامعتبر است.": "Invalid admin role.",
  "نوع این تنظیم پشتیبانی نمی‌شود.": "This setting type is not supported.",
  "هدر X-Admin-Reason برای این عملیات اجباری است (حداقل ۵ نویسه).":
    "The X-Admin-Reason header is required for this operation (minimum 5 characters).",
  "ورود با کد پیامکی موقتاً بسته است؛ کمی بعد تلاش کنید.":
    "SMS code sign-in is temporarily closed; try again shortly.",
  "پرداخت پیدا نشد.": "Payment not found.",
  "پلن پیدا نشد یا غیرفعال است.": "Plan not found or inactive.",
  "پلن پیدا نشد.": "Plan not found.",
  "کاربر پیدا نشد.": "User not found.",
  "کاربر پیدا نشد؛ کاربر باید ابتدا با شماره موبایل وارد برنامه شده باشد.":
    "User not found; the user must first sign in with a mobile number.",
  "کد تأیید منقضی شده یا وجود ندارد؛ کد جدید بگیرید.":
    "The verification code has expired or does not exist; request a new code.",
  "کد تخفیف معتبر نیست یا منقضی شده است.": "The discount code is invalid or expired.",
  "کد وارد شده صحیح نیست.": "The entered code is incorrect.",
  "کوییز پیدا نشد.": "Quiz not found.",
  "گفتگو پیدا نشد.": "Conversation not found.",
  "یکی از سؤال‌ها متعلق به این کوییز نیست.": "One of the questions does not belong to this quiz.",
  "یکی از مواد درسی پیدا نشد یا آماده نیست.": "One of the study materials was not found or is not ready.",
  "یکی از مواد درسی پیدا نشد.": "One of the study materials was not found.",
  "مقدار cursor معتبر نیست.": "Invalid cursor value.",
  "ذخیره پاسخ ناموفق بود.": "Failed to save the answer.",
  "چت معلم در حال حاضر توسط مدیریت غیرفعال است.": "Teacher chat is currently disabled by an administrator.",
  "پین‌کردن گفتگو در حال حاضر توسط مدیریت غیرفعال است.":
    "Pinning conversations is currently disabled by an administrator.",
  "آپلود فایل درسی در حال حاضر توسط مدیریت غیرفعال است.":
    "Study file upload is currently disabled by an administrator.",
  "این نوع فایل پشتیبانی نمی‌شود؛ فایل متنی، PDF، Word یا تصویر ارسال کنید.":
    "This file type is not supported; send a text file, PDF, Word document, or image.",
  "محتوای فایل با نوع آن همخوانی ندارد؛ یک فایل سالم ارسال کنید.":
    "The file content does not match its type; please send a valid file.",
  "فایل باید متن UTF-8 باشد.": "The file must be UTF-8 text.",
  "از این PDF متن قابل استخراج پیدا نشد؛ اگر فایل اسکن تصویری است، صفحه‌ها را به‌صورت تصویر آپلود کنید.":
    "No extractable text was found in this PDF; if it is a scanned file, upload the pages as images.",
  "خواندن این فایل PDF ممکن نشد؛ فایل خراب یا رمزدار است.":
    "This PDF could not be read; the file may be damaged or password-protected.",
  "از این فایل Word متن قابل استخراج پیدا نشد.": "No extractable text was found in this Word file.",
  "خواندن این فایل Word ممکن نشد؛ فایل خراب است.": "This Word file could not be read; the file may be damaged.",
  "از این تصویر متن خوانده نشد؛ تصویر واضح‌تری با نور بهتر آپلود کنید.":
    "No text could be read from this image; upload a clearer image with better lighting.",
  "خواندن متن از تصویر در حال حاضر ممکن نیست؛ کمی بعد دوباره تلاش کنید.":
    "Reading text from images is currently unavailable; please try again shortly.",
  "فایل متنی خالی است یا متن خوانا ندارد.": "The text file is empty or has no readable text.",
  "متن استخراج‌شده بیش از حد طولانی است؛ فایل را به بخش‌های کوچک‌تر تقسیم کنید.":
    "The extracted text is too long; split the file into smaller parts.",
  "عنوان یا وضعیت پین را ارسال کنید.": "Send a title or a pin state.",
  "تولید پاسخ با خطا مواجه شد؛ دوباره تلاش کنید.": "Failed to generate a response; please try again.",
  "پاسخی تولید نشد؛ دوباره تلاش کنید.": "No response was generated; please try again.",
  // پیام‌های سفارشی اعتبارسنجی zod؛ هر پیام سفارشی تازه در اسکیماها باید اینجا معادل انگلیسی داشته باشد.
  "شناسه معتبر نیست": "Invalid id",
  "شناسه پرداخت معتبر نیست": "Invalid payment id",
  "شناسه سفارش معتبر نیست": "Invalid order id",
  "شناسه پلن معتبر نیست": "Invalid plan id",
  "شناسه کاربر معتبر نیست": "Invalid user id",
  "شناسه گفتگو معتبر نیست": "Invalid conversation id",
  "شناسه ماده معتبر نیست": "Invalid material id",
  "شناسه کوییز معتبر نیست": "Invalid quiz id",
  "شناسه تلاش معتبر نیست": "Invalid attempt id",
  "دلیل حداقل ۵ نویسه است": "Reason must be at least 5 characters",
  "مبلغ باید عدد صحیح باشد": "Amount must be an integer",
  "مبلغ باید مثبت باشد": "Amount must be positive",
  "مبلغ بیش از حد بزرگ است": "Amount is too large",
  "قیمت باید عدد صحیح باشد": "Price must be an integer",
  "قیمت نمی‌تواند منفی باشد": "Price cannot be negative",
  "قیمت بیش از حد بزرگ است": "Price is too large",
  "عنوان نباید خالی باشد": "Title cannot be empty",
  "حداقل یکی از فیلدهای پلن لازم است": "At least one plan field is required",
  "مقدار تنظیم باید true یا false باشد": "Setting value must be true or false",
  "حداقل یکی از enabled یا rollout لازم است": "At least one of enabled or rollout is required",
  "حداقل یکی از enabled، rollout یا description لازم است": "At least one of enabled, rollout or description is required",
  "درصد rollout باید بین ۰ تا ۱۰۰ باشد": "Rollout percentage must be between 0 and 100",
  "پلن‌های rollout باید فهرستی از کدها باشند": "Rollout plans must be a list of codes",
  "توضیح حداکثر ۲۰۰ نویسه است": "Description must be at most 200 characters",
  "نام حداکثر ۸۰ نویسه است": "Name must be at most 80 characters",
  "ایمیل معتبر نیست": "Invalid email",
  "حداقل یک ماده درسی لازم است": "At least one study material is required",
  "عنوان حداکثر ۱۲۰ نویسه است": "Title must be at most 120 characters",
  "پیام خالی است": "Message cannot be empty",
  "پیام بیش از ۴۰۰۰ نویسه است": "Message must be at most 4000 characters",
  "شماره موبایل باید با ۰۹ شروع شود و ۱۱ رقم باشد": "Mobile number must start with 09 and be 11 digits",
  "کد باید ۶ رقم باشد": "Code must be 6 digits",
  "داشبورد والد و لینک فرزند در حال حاضر توسط مدیریت غیرفعال است.": "The parent dashboard and child linking are currently disabled by an administrator.",
  "فضای معلم در حال حاضر توسط مدیریت غیرفعال است.": "The teacher space is currently disabled by an administrator.",
  "انتقال اشتراک در حال حاضر بسته است.": "Subscription transfer is currently unavailable.",
  "کد لینک نامعتبر است یا منقضی شده است؛ از فرزندتان کد تازه بخواهید.": "The link code is invalid or expired; ask your child for a new code.",
  "تعداد تلاش برای این کد تمام شده است؛ از فرزندتان کد تازه بخواهید.": "The attempt limit for this code is used up; ask your child for a new code.",
  "نمی‌توانید خودتان را به‌عنوان فرزند لینک کنید.": "You cannot link yourself as a child.",
  "این فرزند قبلاً لینک شده است.": "This child is already linked.",
  "دانش‌آموز با این شماره پیدا نشد.": "No student was found with this number.",
  "فرزند پیدا نشد.": "Child not found.",
  "لینک والد پیدا نشد.": "Parent link not found.",
  "لینک خانواده پیدا نشد.": "Family link not found.",
  "این دانش‌آموز زیر ۱۳ سال نیست؛ رضایت والد لازم ندارد.": "This student is not under 13; parental consent is not needed.",
  "برای ثبت رضایت، ایمیل والد لازم است؛ در پروفایل ایمیل بگذارید یا ایمیل را همراه درخواست بفرستید.": "A parent email is required to record consent; add an email in your profile or send it with the request.",
  "اشتراک فعالی برای انتقال ندارید.": "You have no active subscription to transfer.",
  "شما معلم تأییدشده نیستید؛ برای ساخت کلاس ابتدا نقش معلم بگیرید.": "You are not an approved teacher; get the teacher role before creating a class.",
  "کلاس پیدا نشد.": "Class not found.",
  "کد کلاس معتبر نیست.": "The class code is invalid.",
  "شما عضو این کلاس هستید.": "You are already a member of this class.",
  "نمی‌توانید به کلاس خودتان به‌عنوان دانش‌آموز بپیوندید.": "You cannot join your own class as a student.",
  "عضویت این دانش‌آموز در کلاس پیدا نشد.": "This student's class membership was not found.",
  "ساخت کد کلاس ممکن نشد؛ کمی بعد دوباره تلاش کنید.": "Could not generate a class code; try again shortly.",
  "شما همین حالا این نقش را دارید.": "You already have this role.",
  "درخواست این نقش قبلاً ثبت شده و در انتظار بررسی است.": "A request for this role is already pending review.",
  "برای سن زیر ۱۳ سال، ایمیل والد لازم است.": "A parent email is required for ages under 13.",
  "درخواست نقش پیدا نشد.": "Role request not found.",
  "این درخواست قبلاً بررسی شده است.": "This request has already been reviewed.",
  "درخواست خودتان را نمی‌توانید بررسی کنید؛ ادمین دیگری باید بررسی کند.": "You cannot review your own request; another administrator must review it.",
  "نقش خودتان را نمی‌توانید از این مسیر عوض کنید.": "You cannot change your own role through this route.",
  "فرمت خروجی باید pdf یا docx باشد.": "The output format must be pdf or docx.",
  "در حال حاضر ساخت PDF گزارش ممکن نیست؛ کمی بعد دوباره تلاش کنید.": "Report PDF generation is currently unavailable; try again shortly.",
  "ساخت کد لینک ناموفق بود.": "Creating the link code failed.",
  "ساخت لینک والد ناموفق بود.": "Creating the parent link failed.",
  "ساخت کلاس ناموفق بود.": "Creating the class failed.",
  "ثبت درخواست نقش ناموفق بود.": "Submitting the role request failed.",
  "نام کلاس نباید خالی باشد": "Class name cannot be empty",
  "نام کلاس حداکثر ۸۰ نویسه است": "Class name must be at most 80 characters",
  "کد کلاس باید ۶ نویسه باشد": "Class code must be 6 characters",
  "شناسه کلاس معتبر نیست": "Invalid class id",
  "شناسه دانش‌آموز معتبر نیست": "Invalid student id",
  "سال تولد باید عدد صحیح باشد": "Birth year must be an integer",
  "سال تولد معتبر نیست": "Invalid birth year",
  "ایمیل والد معتبر نیست": "Invalid parent email",
  "نام مدل حداقل ۲ نویسه است": "Model name must be at least 2 characters",
  "نام مدل فقط حروف کوچک لاتین، عدد، خط تیره و زیرخط": "Model name may only contain lowercase letters, digits, dashes and underscores",
  "نام مدل بالادست را بنویسید": "Enter the upstream model name",
  "آدرس سرویس باید با http یا https شروع شود": "The service URL must start with http or https",
  "برای این پرووایدر آدرس سرویس (base URL) اجباری است": "A base URL is required for this provider",
  "حداقل یک تغییر بفرستید": "Send at least one change",
  "شناسه مدل معتبر نیست": "Invalid model id",
  "مدل پیدا نشد.": "Model not found.",
  "این مدل در config.yaml تعریف شده است؛ از پنل فقط مدل‌هایی که در پنل ساخته‌اید قابل ویرایش‌اند.": "This model is defined in config.yaml; only models created in the panel can be edited there.",
  "این مدل در config.yaml تعریف شده است؛ از پنل فقط مدل‌های ساخته‌شده در پنل قابل حذف‌اند.": "This model is defined in config.yaml; only models created in the panel can be deleted there.",
};

export function resolveProblemLocale(
  acceptLanguage: string | string[] | undefined,
): "fa" | "en" {
  const raw = Array.isArray(acceptLanguage) ? acceptLanguage.join(",") : (acceptLanguage ?? "");
  return raw.trim().toLowerCase().startsWith("en") ? "en" : "fa";
}

function localizeDetail(detail: string): string {
  const mapped = DETAIL_EN[detail];
  if (mapped) return mapped;
  const route = /^مسیر (\S+) (\S+) وجود ندارد\.$/.exec(detail);
  if (route?.[1] && route[2]) return `Route ${route[1]} ${route[2]} not found.`;
  const fileSize = /^حداکثر حجم فایل (\S+) مگابایت است\.$/.exec(detail);
  if (fileSize?.[1]) return `Maximum file size is ${fileSize[1]} MB.`;
  return detail;
}

const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

function faNum(value: number): string {
  return String(value).replace(/\d/g, (d) => FA_DIGITS[Number(d)] ?? d);
}

/** بازسازی پیام پیش‌فرض zod به فارسی از روی کد خطا؛ پیام سفارشی فارسی دست‌نخورده می‌ماند. */
function renderValidationFa(ctx: ValidationIssueContext): string {
  switch (ctx.code) {
    case "invalid_type": {
      if (ctx.received === "undefined") return "این فیلد الزامی است.";
      switch (ctx.expected) {
        case "string":
          return "مقدار باید متن باشد.";
        case "number":
          return "مقدار باید عدد باشد.";
        case "integer":
          return "مقدار باید عدد صحیح باشد.";
        case "boolean":
          return "مقدار باید true یا false باشد.";
        case "array":
          return "مقدار باید فهرست باشد.";
        case "object":
          return "مقدار باید یک شیء باشد.";
        default:
          return "نوع مقدار معتبر نیست.";
      }
    }
    case "too_small": {
      const min = ctx.minimum ?? 0;
      if (ctx.type === "string")
        return ctx.exact ? `طول متن باید دقیقاً ${faNum(min)} نویسه باشد.` : `متن باید دست‌کم ${faNum(min)} نویسه باشد.`;
      if (ctx.type === "array")
        return ctx.exact ? `باید دقیقاً ${faNum(min)} مورد باشد.` : `دست‌کم ${faNum(min)} مورد لازم است.`;
      return ctx.inclusive === false ? `مقدار باید بیش از ${faNum(min)} باشد.` : `مقدار باید دست‌کم ${faNum(min)} باشد.`;
    }
    case "too_big": {
      const max = ctx.maximum ?? 0;
      if (ctx.type === "string")
        return ctx.exact ? `طول متن باید دقیقاً ${faNum(max)} نویسه باشد.` : `متن نباید بیش از ${faNum(max)} نویسه باشد.`;
      if (ctx.type === "array")
        return ctx.exact ? `باید دقیقاً ${faNum(max)} مورد باشد.` : `نباید بیش از ${faNum(max)} مورد باشد.`;
      return ctx.inclusive === false ? `مقدار باید کمتر از ${faNum(max)} باشد.` : `مقدار نباید بیش از ${faNum(max)} باشد.`;
    }
    case "invalid_string": {
      switch (ctx.validation) {
        case "email":
          return "ایمیل معتبر نیست.";
        case "url":
          return "نشانی معتبر نیست.";
        case "uuid":
        case "cuid":
        case "cuid2":
        case "ulid":
          return "شناسه معتبر نیست.";
        case "datetime":
        case "date":
        case "time":
        case "duration":
          return "مقدار زمانی معتبر نیست.";
        default:
          return "قالب مقدار معتبر نیست.";
      }
    }
    case "unrecognized_keys":
      return "فیلد ناشناخته ارسال شده است.";
    case "not_multiple_of":
      return ctx.multipleOf === undefined ? "مقدار معتبر نیست." : `مقدار باید مضرب ${faNum(ctx.multipleOf)} باشد.`;
    default:
      return "مقدار معتبر نیست.";
  }
}

/** بازسازی پیام پیش‌فرض zod به انگلیسی از روی کد خطا. */
function renderValidationEn(ctx: ValidationIssueContext): string {
  switch (ctx.code) {
    case "invalid_type": {
      if (ctx.received === "undefined") return "This field is required.";
      switch (ctx.expected) {
        case "string":
          return "Value must be a string.";
        case "number":
          return "Value must be a number.";
        case "integer":
          return "Value must be an integer.";
        case "boolean":
          return "Value must be true or false.";
        case "array":
          return "Value must be an array.";
        case "object":
          return "Value must be an object.";
        default:
          return "Invalid value type.";
      }
    }
    case "too_small": {
      const min = ctx.minimum ?? 0;
      if (ctx.type === "string")
        return ctx.exact ? `Must contain exactly ${min} character(s).` : `Must contain at least ${min} character(s).`;
      if (ctx.type === "array")
        return ctx.exact ? `Must contain exactly ${min} item(s).` : `Must contain at least ${min} item(s).`;
      return ctx.inclusive === false ? `Value must be greater than ${min}.` : `Value must be at least ${min}.`;
    }
    case "too_big": {
      const max = ctx.maximum ?? 0;
      if (ctx.type === "string")
        return ctx.exact ? `Must contain exactly ${max} character(s).` : `Must contain at most ${max} character(s).`;
      if (ctx.type === "array")
        return ctx.exact ? `Must contain exactly ${max} item(s).` : `Must contain at most ${max} item(s).`;
      return ctx.inclusive === false ? `Value must be less than ${max}.` : `Value must be at most ${max}.`;
    }
    case "invalid_string": {
      switch (ctx.validation) {
        case "email":
          return "Invalid email address.";
        case "url":
          return "Invalid URL.";
        case "uuid":
        case "cuid":
        case "cuid2":
        case "ulid":
          return "Invalid id format.";
        case "datetime":
        case "date":
        case "time":
        case "duration":
          return "Invalid date/time value.";
        default:
          return "Invalid format.";
      }
    }
    case "unrecognized_keys":
      return "Unknown field.";
    case "not_multiple_of":
      return ctx.multipleOf === undefined ? "Invalid value." : `Value must be a multiple of ${ctx.multipleOf}.`;
    default:
      return "Invalid value.";
  }
}

function hasPersian(text: string): boolean {
  return /[؀-ۿ]/.test(text);
}

function localizeErrorItem(item: ProblemErrorItem, locale: "fa" | "en"): string {
  if (locale === "en") {
    const mapped = DETAIL_EN[item.message];
    if (mapped) return mapped;
    if (item.validation) return renderValidationEn(item.validation);
    return localizeDetail(item.message);
  }
  if (hasPersian(item.message)) return item.message;
  if (item.validation) return renderValidationFa(item.validation);
  return item.message;
}

/** بومی‌سازی یک متن خطای قالبی (مثل رویدادهای خطای SSE) بر اساس هدر زبان درخواست. */
export function localizeProblemMessage(
  message: string,
  acceptLanguage: string | string[] | undefined,
): string {
  return resolveProblemLocale(acceptLanguage) === "en" ? localizeDetail(message) : message;
}

export function sendProblem(reply: FastifyReply, err: ProblemError, instance?: string): FastifyReply {
  const locale = resolveProblemLocale(reply.request?.headers["accept-language"]);
  // query و fragment هرگز در instance بازتاب نمی‌یابند (ممکن است توکن یا داده حساس داشته باشند).
  const safeInstance = instance?.split(/[?#]/, 1)[0];
  const body: ProblemBody = {
    type: err.type,
    title:
      locale === "en" ? (TITLE_EN[err.title] ?? TITLE_BY_STATUS_EN[err.status] ?? err.title) : err.title,
    status: err.status,
    detail: locale === "en" && err.detail ? localizeDetail(err.detail) : err.detail,
    instance: safeInstance,
    errors: err.errors?.map((item) => ({ path: item.path, message: localizeErrorItem(item, locale) })),
  };
  return reply.code(err.status).type("application/problem+json").send(body);
}
