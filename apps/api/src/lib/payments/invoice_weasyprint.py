"""ساخت PDF فاکتور از HTML خوانده‌شده از stdin و نوشتن بایت‌های PDF در stdout.

WeasyPrint چیدمان راست‌به‌چپ و اتصال حروف فارسی را درست انجام می‌دهد؛ به همین
دلیل تولید PDF سروری فاکتور (سند ۰۹ §۱۰) به این اسکریپت کوچک سپرده شده است.
ورودی نامعتبر یا نبود WeasyPrint یعنی خروجی ناموفق و خطای خوانا در سمت TS.
"""

import sys

from weasyprint import HTML


def main() -> int:
    html = sys.stdin.read()
    if not html.strip():
        print("empty html", file=sys.stderr)
        return 2
    HTML(string=html).write_pdf(sys.stdout.buffer)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
