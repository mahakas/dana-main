"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { useLocale, useMessages } from "@/lib/locale-context";

export interface MathKeyboardProps {
  /** درج قطعه در محل مکان‌نما؛ cursorOffset نسبت به ابتدای قطعه است. */
  onInsert: (insert: string, cursorOffset: number) => void;
}

interface MathItem {
  label: string;
  insert: string;
  titleFa: string;
  titleEn: string;
  cursor: number;
}

function sym(label: string, insert: string, titleFa: string, titleEn: string): MathItem {
  return { label, insert, titleFa, titleEn, cursor: insert.length };
}

function tpl(label: string, insert: string, titleFa: string, titleEn: string, marker = "{}"): MathItem {
  const index = insert.indexOf(marker);
  const cursor =
    index === -1 ? insert.length : marker === "{}" ? index + 1 : index + marker.length;
  return { label, insert, titleFa, titleEn, cursor };
}

const CATEGORIES: { id: string; titleFa: string; titleEn: string; items: MathItem[] }[] = [
  {
    id: "basic",
    titleFa: "پایه",
    titleEn: "Basic",
    items: [
      tpl("$…$", "${}$", "قاب فرمول درون‌خطی", "Inline math frame"),
      tpl("$$…$$", "$$  $$", "قاب فرمول نمایشی", "Display math frame", "  "),
      sym("+", "+", "جمع", "Plus"),
      sym("−", "-", "تفریق", "Minus"),
      sym("×", "\\times", "ضرب", "Times"),
      sym("÷", "\\div", "تقسیم", "Divided by"),
      sym("=", "=", "مساوی", "Equals"),
      sym("≠", "\\neq", "نامساوی", "Not equal"),
      sym("≤", "\\leq", "کوچک‌تر یا مساوی", "Less than or equal"),
      sym("≥", "\\geq", "بزرگ‌تر یا مساوی", "Greater than or equal"),
      sym("≈", "\\approx", "تقریباً مساوی", "Approximately equal"),
      sym("±", "\\pm", "مثبت یا منفی", "Plus or minus"),
      sym("∓", "\\mp", "منفی یا مثبت", "Minus or plus"),
      sym("∞", "\\infty", "بی‌نهایت", "Infinity"),
      sym("%", "\\%", "درصد", "Percent"),
      sym("°", "^\\circ", "درجه", "Degree"),
      tpl("()", "$\\left(\\right)$", "پرانتز", "Parentheses", "("),
      tpl("[]", "$\\left[\\right]$", "براکت مربعی", "Square brackets", "["),
      tpl("{}", "$\\left\\{\\right\\}$", "براکت آکولاد", "Braces", "\\{"),
      tpl("| |", "$\\left|\\right|$", "قدر مطلق", "Absolute value", "|"),
      tpl("⌊ ⌋", "$\\lfloor\\rfloor$", "کف تابع", "Floor function", "\\lfloor"),
      tpl("⌈ ⌉", "$\\lceil\\rceil$", "سقف تابع", "Ceiling function", "\\lceil"),
    ],
  },
  {
    id: "fraction-power",
    titleFa: "کسر و توان",
    titleEn: "Fractions and powers",
    items: [
      tpl("⁄", "$\\frac{}{}$", "کسر", "Fraction"),
      tpl("√", "$\\sqrt{}$", "جذر", "Square root"),
      tpl("ⁿ√", "$\\sqrt[n]{}$", "ریشه nام", "nth root"),
      tpl("x²", "$x^{2}$", "توان دو", "Squared"),
      tpl("xⁿ", "$x^{}$", "توان n", "Power n"),
      tpl("xₙ", "$x_{n}$", "زیرنویس n", "Subscript n"),
      tpl("aₙ", "$a_{n}$", "عضو دنباله aₙ", "Sequence term aₙ"),
      sym("e", "e", "عدد اویلر", "Euler's number"),
      tpl("eˣ", "$e^{x}$", "e به توان x", "e to the power x"),
      tpl("10ˣ", "$10^{x}$", "۱۰ به توان x", "10 to the power x"),
      sym("x²⁄", "^2", "افزودن توان ۲ (داخل فرمول)", "Add exponent 2 (inside formula)"),
      sym("_n", "_{n}", "افزودن زیرنویس n (داخل فرمول)", "Add subscript n (inside formula)"),
    ],
  },
  {
    id: "trigonometry",
    titleFa: "مثلثات",
    titleEn: "Trigonometry",
    items: [
      tpl("sin", "$\\sin{}$", "سینوس", "Sine"),
      tpl("cos", "$\\cos{}$", "کسینوس", "Cosine"),
      tpl("tan", "$\\tan{}$", "تانژانت", "Tangent"),
      tpl("cot", "$\\cot{}$", "کتانژانت", "Cotangent"),
      tpl("sec", "$\\sec{}$", "سکان", "Secant"),
      tpl("csc", "$\\csc{}$", "کسکانت", "Cosecant"),
      tpl("sin²", "$\\sin^{2}{}$", "مجذور سینوس", "Sine squared"),
      tpl("cos²", "$\\cos^{2}{}$", "مجذور کسینوس", "Cosine squared"),
      tpl("arcsin", "$\\arcsin{}$", "آرک‌سینوس", "Arcsine"),
      tpl("arccos", "$\\arccos{}$", "آرک‌کسینوس", "Arccosine"),
      tpl("arctan", "$\\arctan{}$", "آرک‌تانژانت", "Arctangent"),
      sym("π", "\\pi", "پی", "Pi"),
      sym("θ", "\\theta", "زاویه تتا", "Theta angle"),
      sym("°", "^\\circ", "درجه", "Degree"),
      sym("∠", "\\angle", "زاویه", "Angle"),
    ],
  },
  {
    id: "log-exp",
    titleFa: "لگاریتم و نمایی",
    titleEn: "Logarithms and exponentials",
    items: [
      tpl("log", "$\\log{}$", "لگاریتم", "Logarithm"),
      tpl("ln", "$\\ln{}$", "لگاریتم طبیعی", "Natural logarithm"),
      tpl("log₂", "$\\log_{2}{}$", "لگاریتم در مبنای ۲", "Logarithm base 2", "_{2}"),
      tpl("log₁₀", "$\\log_{10}{}$", "لگاریتم در مبنای ۱۰", "Logarithm base 10", "_{10}"),
      sym("e", "e", "عدد اویلر", "Euler's number"),
      tpl("eˣ", "$e^{x}$", "نمایی e", "Exponential e"),
      tpl("exp", "$\\exp{}$", "تابع نمایی", "Exponential function"),
      sym("¹⁰", "^{10}", "توان ۱۰ (داخل فرمول)", "Power 10 (inside formula)"),
    ],
  },
  {
    id: "calculus",
    titleFa: "مشتق و انتگرال",
    titleEn: "Calculus",
    items: [
      tpl("d/dx", "$\\frac{d}{dx}$", "مشتق نسبت به x", "Derivative with respect to x", "{d}"),
      tpl("dy/dx", "$\\frac{dy}{dx}$", "مشتق y نسبت به x", "Derivative of y with respect to x", "{dy}"),
      sym("f′(x)", "f'(x)", "مشتق تابع f", "Derivative of f"),
      sym("f′", "f'", "مشتق", "Derivative"),
      sym("∂", "\\partial", "مشتق جزئی", "Partial derivative"),
      tpl("∫", "$\\int_{}^{}$", "انتگرال نامعین", "Indefinite integral"),
      tpl("∫ₐᵇ", "$\\int_{a}^{b}$", "انتگرال معین", "Definite integral"),
      tpl("lim", "$\\lim_{x\\to}$", "حد وقتی x میل می‌کند", "Limit as x approaches", "_{"),
      tpl("lim∞", "$\\lim_{x\\to\\infty}$", "حد در بی‌نهایت", "Limit at infinity"),
      tpl("Σ", "$\\sum_{i=1}^{n}$", "مجموع از i=۱ تا n", "Sum from i=1 to n", "_{"),
      tpl("∏", "$\\prod_{i=1}^{n}$", "حاصل‌ضرب از i=۱ تا n", "Product from i=1 to n", "_{"),
      sym("∞", "\\infty", "بی‌نهایت", "Infinity"),
      sym("∇", "\\nabla", "نابلا", "Nabla"),
    ],
  },
  {
    id: "statistics",
    titleFa: "آمار و احتمال",
    titleEn: "Statistics and probability",
    items: [
      tpl("x̄", "$\\bar{x}$", "میانگین x", "Mean of x"),
      tpl("p̂", "$\\hat{p}$", "برآورد p", "Estimate p"),
      sym("σ", "\\sigma", "انحراف معیار", "Standard deviation"),
      sym("μ", "\\mu", "میانگین جامعه", "Population mean"),
      sym("P", "P", "احتمال", "Probability"),
      tpl("P(A|B)", "$P(A\\mid B)$", "احتمال شرطی", "Conditional probability"),
      tpl("C(n,k)", "$\\binom{n}{k}$", "ترکیب n روی k", "n choose k"),
      sym("n!", "n!", "فاکتوریل", "Factorial"),
      tpl("E(X)", "$\\mathbb{E}(X)$", "امید ریاضی", "Expected value"),
      tpl("Var(X)", "$\\mathrm{Var}(X)$", "واریانس", "Variance"),
      sym("∈", "\\in", "عضو مجموعه", "Set member"),
      tpl("x̄±s", "$\\bar{x}\\pm s$", "میانگین به‌علاوه/منهای پراکندگی", "Mean plus/minus spread"),
    ],
  },
  {
    id: "geometry-sets",
    titleFa: "هندسه و مجموعه",
    titleEn: "Geometry and sets",
    items: [
      sym("∠", "\\angle", "زاویه", "Angle"),
      sym("⊥", "\\perp", "عمود", "Perpendicular"),
      sym("∥", "\\parallel", "موازی", "Parallel"),
      tpl("△", "$\\triangle$", "مثلث", "Triangle"),
      sym("∈", "\\in", "عضو", "Member"),
      sym("∉", "\\notin", "غیرعضو", "Not a member"),
      sym("⊂", "\\subset", "زیرمجموعه", "Subset"),
      sym("⊆", "\\subseteq", "زیرمجموعه یا مساوی", "Subset or equal"),
      sym("∪", "\\cup", "اجتماع", "Union"),
      sym("∩", "\\cap", "اشتراک", "Intersection"),
      sym("∅", "\\emptyset", "مجموعه تهی", "Empty set"),
      sym("∀", "\\forall", "برای همه", "For all"),
      sym("∃", "\\exists", "وجود دارد", "Exists"),
      sym("⇒", "\\Rightarrow", "نتیجه می‌دهد", "Implies"),
      sym("⇔", "\\Leftrightarrow", "اگر و فقط اگر", "If and only if"),
      sym("∧", "\\land", "و منطقی", "Logical and"),
      sym("∨", "\\lor", "یا منطقی", "Logical or"),
      sym("¬", "\\lnot", "نقیض", "Negation"),
      sym("∼", "\\sim", "هم‌ارزی / تشابه", "Equivalence / similarity"),
      sym("≅", "\\cong", "هم‌نهشتی", "Congruent"),
      sym("≡", "\\equiv", "همانی", "Identical"),
      sym("∝", "\\propto", "متناسب با", "Proportional to"),
      tpl("→", "$\\vec{v}$", "بردار v", "Vector v"),
      sym("∴", "\\therefore", "بنابراین", "Therefore"),
      sym("∵", "\\because", "زیرا", "Because"),
    ],
  },
  {
    id: "greek",
    titleFa: "حروف یونانی",
    titleEn: "Greek letters",
    items: [
      sym("α", "\\alpha", "آلفا", "Alpha"),
      sym("β", "\\beta", "بتا", "Beta"),
      sym("γ", "\\gamma", "گاما", "Gamma"),
      sym("δ", "\\delta", "دلتا", "Delta"),
      sym("ε", "\\epsilon", "اپسیلون", "Epsilon"),
      sym("ζ", "\\zeta", "زتا", "Zeta"),
      sym("η", "\\eta", "اتا", "Eta"),
      sym("θ", "\\theta", "تتا", "Theta"),
      sym("ι", "\\iota", "یوتا", "Iota"),
      sym("κ", "\\kappa", "کاپا", "Kappa"),
      sym("λ", "\\lambda", "لامبدا", "Lambda"),
      sym("μ", "\\mu", "مو", "Mu"),
      sym("ν", "\\nu", "نو", "Nu"),
      sym("ξ", "\\xi", "گسی", "Xi"),
      sym("π", "\\pi", "پی", "Pi"),
      sym("ρ", "\\rho", "رو", "Rho"),
      sym("σ", "\\sigma", "سیگما", "Sigma"),
      sym("τ", "\\tau", "تاو", "Tau"),
      sym("υ", "\\upsilon", "اوپسیلون", "Upsilon"),
      sym("φ", "\\phi", "فی", "Phi"),
      sym("χ", "\\chi", "خی", "Chi"),
      sym("ψ", "\\psi", "پسی", "Psi"),
      sym("ω", "\\omega", "امگا", "Omega"),
      sym("Γ", "\\Gamma", "گامای بزرگ", "Capital Gamma"),
      sym("Δ", "\\Delta", "دلتای بزرگ", "Capital Delta"),
      sym("Θ", "\\Theta", "تتای بزرگ", "Capital Theta"),
      sym("Λ", "\\Lambda", "لامبدای بزرگ", "Capital Lambda"),
      sym("Ξ", "\\Xi", "گسی بزرگ", "Capital Xi"),
      sym("Π", "\\Pi", "پی بزرگ", "Capital Pi"),
      sym("Σ", "\\Sigma", "سیگمای بزرگ", "Capital Sigma"),
      sym("Φ", "\\Phi", "فی بزرگ", "Capital Phi"),
      sym("Ψ", "\\Psi", "پسی بزرگ", "Capital Psi"),
      sym("Ω", "\\Omega", "امگای بزرگ", "Capital Omega"),
    ],
  },
];

export function MathKeyboard({ onInsert }: MathKeyboardProps) {
  const m = useMessages();
  const locale = useLocale();
  const pick = (faTitle: string, enTitle: string) => (locale === "en" ? enTitle : faTitle);
  const [activeId, setActiveId] = useState(CATEGORIES[0]?.id ?? "basic");
  const active = CATEGORIES.find((category) => category.id === activeId) ?? CATEGORIES[0];

  return (
    <div className="rounded-[14px] border border-border/70 bg-bg/50 p-2">
      <div
        className="no-scrollbar flex gap-1 overflow-x-auto pb-2"
        role="tablist"
        aria-label={m.chat.mathKeyboard}
      >
        {CATEGORIES.map((category) => (
          <button
            key={category.id}
            type="button"
            role="tab"
            aria-selected={category.id === active?.id}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setActiveId(category.id)}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1 text-xs transition-colors",
              category.id === active?.id
                ? "border-primary/40 bg-primary-soft font-bold text-text shadow-sm"
                : "border-border/80 bg-surface/60 text-text-muted hover:border-border-strong hover:bg-surface hover:text-text",
            )}
          >
            {pick(category.titleFa, category.titleEn)}
          </button>
        ))}
      </div>

      <div className="grid max-h-44 grid-cols-4 gap-1.5 overflow-y-auto pe-1 sm:grid-cols-6 md:grid-cols-8">
        {active?.items.map((item) => (
          <button
            key={`${item.label}-${item.insert}`}
            type="button"
            dir="ltr"
            title={pick(item.titleFa, item.titleEn)}
            aria-label={pick(item.titleFa, item.titleEn)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onInsert(item.insert, item.cursor)}
            className="min-h-10 rounded-[10px] border border-border/80 bg-surface px-1 py-1.5 font-mono text-sm text-text transition-colors hover:border-primary/50 hover:bg-primary-soft active:scale-95"
          >
            {item.label}
          </button>
        ))}
      </div>

      <p className="pt-2 text-center text-[11px] leading-5 text-text-muted">
        {m.chat.mathKeyboardHint}
      </p>
    </div>
  );
}
