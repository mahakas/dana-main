import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RichText } from "./RichText";

function render(content: string): string {
  return renderToStaticMarkup(createElement(RichText, { content }));
}

describe("RichText", () => {
  it("تیترهای ساختاریافته را به کارت‌های مسئله، مراحل، جواب و نکته تبدیل می‌کند", () => {
    const html = render(
      [
        "### مسئله",
        "مشتق $f(x)=x^2$ را حساب کن.",
        "",
        "### حل گام‌به‌گام",
        "1. توان را پایین بیاور.",
        "2. یکی از توان کم کن.",
        "",
        "### جواب نهایی",
        "**$f'(x)=2x$**",
        "",
        "### نکته",
        "برای توابع مرکب از قاعدهٔ زنجیره استفاده کن.",
      ].join("\n"),
    );

    for (const title of ["مسئله", "حل گام‌به‌گام", "جواب نهایی", "نکته"]) {
      expect(html).toContain(`role="heading"`);
      expect(html).toContain(title);
    }
    expect(html).toContain("<ol");
    expect(html).toContain("<strong");
    expect(html).toContain("katex");
  });

  it("فرمول درون‌خطی با \\(...\\) و جدول GFM را بدون خطای فرمول رندر می‌کند", () => {
    const html = render(
      [
        "مقدار \\(x^2\\) و $\\frac{1}{2}$ را ببین.",
        "",
        "و فرمول نمایشی \\[\\int_0^1 x\\,dx\\]",
        "",
        "| عنوان | مقدار |",
        "| --- | ---: |",
        "| سرعت | 5 |",
      ].join("\n"),
    );

    expect(html).toContain("<table");
    expect(html).toContain("<th");
    expect(html).toContain("mfrac");
    expect(html).toContain("katex-display");
    expect(html).not.toContain("\\(");
    expect(html).not.toContain("\\[");
    expect(html).not.toContain("katex-error");
  });

  it("پررهنگ شامل فرمول و ترکیب چند تکه را درست رندر می‌کند", () => {
    const html = render("**$f'(x)=2x$** و *متن ساده* و `const x = 1`");
    expect(html).toContain("<strong");
    expect(html).toContain("<em>");
    expect(html).toContain("<code");
    expect(html).not.toContain("**");
    expect(html).not.toContain("katex-error");
  });

  it("HTML خام و لینک ناامن را اجرا نمی‌کند", () => {
    const html = render(
      [
        "<script>alert(1)</script>",
        "",
        "[لینک امن](https://example.com) و [لینک ناامن](javascript:alert(1))",
        "",
        "$\\href{javascript:alert(1)}{x}$",
      ].join("\n"),
    );

    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain('href="https://example.com"');
    expect(html).not.toContain('href="javascript:');
  });
});
