"use client";

import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { apiFetch } from "@/lib/api";
import { errorMessage } from "@/lib/format";
import { useMessages } from "@/lib/locale-context";
import {
  SCHOOL_PROVINCES,
  needsBranchSchool,
  periodForGradeSchool,
  type SchoolProfile,
  type SchoolTeachingStyle,
} from "@/lib/school-types";

const GRADES = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"] as const;
const BRANCHES = ["theoretical", "technical_vocational", "kar_danesh"] as const;
const STYLES: SchoolTeachingStyle[] = ["simple", "complete", "concise", "example", "socratic"];

const selectClass =
  "h-11 w-full rounded-[12px] border border-border bg-surface-2/45 px-3.5 text-sm text-text transition-all duration-200 hover:border-border-strong focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/12";

export function AcademicProfileForm({
  profile,
  onSaved,
  onCancel,
  completeOnboarding = true,
}: {
  profile: SchoolProfile;
  onSaved: (profile: SchoolProfile) => void;
  onCancel?: () => void;
  completeOnboarding?: boolean;
}) {
  const m = useMessages();
  const t = m.school;
  const [province, setProvince] = useState(profile.province ?? "");
  const [city, setCity] = useState(profile.city ?? "");
  const [schoolName, setSchoolName] = useState(profile.schoolName ?? "");
  const [gradeLevel, setGradeLevel] = useState(profile.gradeLevel ?? "10");
  const [studyBranch, setStudyBranch] = useState(profile.studyBranch ?? "theoretical");
  const [studyField, setStudyField] = useState(profile.studyField ?? "");
  const [teachingStyle, setTeachingStyle] = useState<SchoolTeachingStyle>(profile.teachingStyle ?? "simple");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const grade = GRADES.includes(gradeLevel as (typeof GRADES)[number]) ? gradeLevel : "10";
  const needsBranch = needsBranchSchool(grade);
  const period = periodForGradeSchool(grade);
  const periodLabel =
    period === "primary" ? t.periodPrimary : period === "lower_secondary" ? t.periodLower : t.periodUpper;
  const branchLabels: Record<(typeof BRANCHES)[number], string> = {
    theoretical: t.branchTheoretical,
    technical_vocational: t.branchTechnical,
    kar_danesh: t.branchKar,
  };
  const styleLabels: Record<SchoolTeachingStyle, string> = {
    simple: t.styleSimple,
    complete: t.styleComplete,
    concise: t.styleConcise,
    example: t.styleExample,
    socratic: t.styleSocratic,
  };

  async function submit() {
    setError(null);
    setSaved(false);
    if (!province.trim()) {
      setError(t.province);
      return;
    }
    if (city.trim().length < 2) {
      setError(t.city);
      return;
    }
    if (needsBranch && studyField.trim().length < 2) {
      setError(t.field);
      return;
    }
    setSaving(true);
    try {
      const next = await apiFetch<SchoolProfile>("/school/profile", {
        method: "PATCH",
        body: {
          province,
          city: city.trim(),
          schoolName: schoolName.trim() || null,
          educationPeriod: period,
          gradeLevel: grade,
          studyBranch: needsBranch ? studyBranch : null,
          studyField: needsBranch ? studyField.trim() : null,
          teachingStyle,
          completeOnboarding,
        },
      });
      setSaved(true);
      onSaved(next);
    } catch (saveError) {
      setError(errorMessage(saveError, m.common.error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[13px] bg-primary-soft text-link">
            <Icon name="user" size={19} />
          </span>
          <div>
            <CardTitle>{t.onboardingTitle}</CardTitle>
            <CardDescription className="mt-1 max-w-2xl">{t.onboardingBody}</CardDescription>
          </div>
        </div>
        {onCancel ? (
          <Button variant="ghost" size="sm" onClick={onCancel}>
            {t.cancelEdit}
          </Button>
        ) : null}
      </div>

      {error ? (
        <Alert tone="error" className="mt-4">
          {error}
        </Alert>
      ) : null}
      {saved ? (
        <Alert tone="success" className="mt-4">
          {t.savedProfile}
        </Alert>
      ) : null}

      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="school-province" className="text-sm font-semibold text-text">
            {t.province}
          </label>
          <select
            id="school-province"
            value={province}
            onChange={(event) => setProvince(event.target.value)}
            className={selectClass}
          >
            <option value="">—</option>
            {SCHOOL_PROVINCES.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <Input label={t.city} value={city} onChange={(event) => setCity(event.target.value)} maxLength={80} />
        <Input
          label={t.schoolName}
          hint={t.schoolNameHint}
          value={schoolName}
          onChange={(event) => setSchoolName(event.target.value)}
          maxLength={120}
        />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="school-grade" className="text-sm font-semibold text-text">
            {t.grade}
          </label>
          <select
            id="school-grade"
            value={grade}
            onChange={(event) => setGradeLevel(event.target.value)}
            className={selectClass}
          >
            {GRADES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="school-period" className="text-sm font-semibold text-text">
            {t.educationPeriod}
          </label>
          <input id="school-period" value={periodLabel} readOnly className={selectClass} aria-readonly />
          <p className="text-xs text-text-muted">{t.gradeBranchHint}</p>
        </div>
        {needsBranch ? (
          <>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="school-branch" className="text-sm font-semibold text-text">
                {t.branch}
              </label>
              <select
                id="school-branch"
                value={studyBranch}
                onChange={(event) =>
                  setStudyBranch(event.target.value as (typeof BRANCHES)[number])
                }
                className={selectClass}
              >
                {BRANCHES.map((branch) => (
                  <option key={branch} value={branch}>
                    {branchLabels[branch]}
                  </option>
                ))}
              </select>
            </div>
            <Input
              label={t.field}
              value={studyField}
              onChange={(event) => setStudyField(event.target.value)}
              maxLength={80}
              placeholder={t.field}
            />
          </>
        ) : null}
        <div className="flex flex-col gap-1.5 sm:col-span-2 lg:col-span-1">
          <label htmlFor="school-style" className="text-sm font-semibold text-text">
            {t.styleLabel}
          </label>
          <select
            id="school-style"
            value={teachingStyle}
            onChange={(event) => setTeachingStyle(event.target.value as SchoolTeachingStyle)}
            className={selectClass}
          >
            {STYLES.map((style) => (
              <option key={style} value={style}>
                {styleLabels[style]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-5 flex justify-end">
        <Button loading={saving} onClick={() => void submit()} icon={<Icon name="check" size={16} />}>
          {t.saveProfile}
        </Button>
      </div>
    </Card>
  );
}
