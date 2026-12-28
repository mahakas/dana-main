import type { IconName } from "@/components/ui/Icon";
import type { Messages } from "@/lib/i18n";

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
}

export interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

/** گروه‌بندی ناوبری بر اساس دامنهٔ کاری (اصلی، یادگیری، سنجش، خانواده، حساب). */
export function buildNavGroups(m: Messages): NavGroup[] {
  return [
    {
      id: "main",
      label: m.nav.groupMain,
      items: [
        { href: "/a", label: m.nav.dashboard, icon: "home" },
        { href: "/a/today", label: m.nav.today, icon: "sun" },
        { href: "/a/school", label: m.nav.school, icon: "school" },
        { href: "/a/chat", label: m.nav.chat, icon: "chat" },
      ],
    },
    {
      id: "learning",
      label: m.nav.groupLearning,
      items: [
        { href: "/a/materials", label: m.nav.materials, icon: "book" },
        { href: "/a/notebook", label: m.nav.notebook, icon: "bookmark" },
        { href: "/a/flashcards", label: m.nav.flashcards, icon: "layers" },
        { href: "/a/podcasts", label: m.nav.podcasts, icon: "podcast" },
        { href: "/a/whiteboard", label: m.nav.whiteboard, icon: "board" },
        { href: "/a/videos", label: m.nav.videos, icon: "play" },
      ],
    },
    {
      id: "assessment",
      label: m.nav.groupAssessment,
      items: [
        { href: "/a/quiz", label: m.nav.quiz, icon: "quiz" },
        { href: "/a/diagnostic", label: m.nav.diagnostic, icon: "target" },
        { href: "/a/writing", label: m.nav.writing, icon: "edit" },
        { href: "/a/mistakes", label: m.nav.mistakes, icon: "refresh" },
        { href: "/a/exam-prep", label: m.nav.examPrep, icon: "calendar" },
        { href: "/a/mock-exam", label: m.nav.mockExam, icon: "clock" },
        { href: "/a/konkur", label: m.nav.konkur, icon: "target" },
        { href: "/a/counsel", label: m.nav.counsel, icon: "compass" },
        { href: "/a/exam-archive", label: m.nav.examArchive, icon: "award" },
        { href: "/a/oral-exam", label: m.oralExam.title, icon: "mic" },
      ],
    },
    {
      id: "family",
      label: m.nav.groupFamily,
      items: [
        { href: "/a/parent", label: m.nav.parent, icon: "users" },
        { href: "/a/teacher", label: m.nav.teacher, icon: "school" },
      ],
    },
    {
      id: "account",
      label: m.nav.groupAccount,
      items: [
        { href: "/a/billing", label: m.nav.billing, icon: "credit" },
        { href: "/a/profile", label: m.nav.profile, icon: "user" },
      ],
    },
  ];
}

export function isNavActive(pathname: string, href: string): boolean {
  if (href === "/a") return pathname === "/a" || pathname === "/a/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export interface Crumb {
  label: string;
  href?: string;
}

export function resolvePage(
  pathname: string,
  m: Messages,
  userRole?: string,
): { title: string; crumbs: Crumb[] } {
  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    if (pathname.startsWith("/admin/content")) {
      return {
        title: m.contentAdmin.title,
        crumbs: [
          { label: m.admin.title, href: "/admin" },
          { label: m.contentAdmin.title },
        ],
      };
    }
    return { title: m.admin.title, crumbs: [{ label: m.admin.title }] };
  }

  const groups = buildNavGroups(m);
  for (const group of groups) {
    for (const item of group.items) {
      if (isNavActive(pathname, item.href)) {
        const isDetail = pathname !== item.href && pathname !== `${item.href}/`;
        const crumbs: Crumb[] = [{ label: m.nav.dashboard, href: "/a" }];
        if (item.href !== "/a") {
          crumbs.push({ label: item.label, href: isDetail ? item.href : undefined });
        }
        if (isDetail) crumbs.push({ label: m.shell.detail });
        return { title: item.label, crumbs };
      }
    }
  }
  if (userRole === "admin") {
    return { title: m.common.appName, crumbs: [{ label: m.nav.dashboard, href: "/a" }] };
  }
  return { title: m.nav.dashboard, crumbs: [{ label: m.nav.dashboard }] };
}
