/**
 * Thai school grade levels with automatic promotion.
 *
 * A member stores the grade they reported (`gradeLevel`) and the moment they
 * reported it (`gradeLevelSetAt`). The *current* grade is derived, never
 * stored: it moves up one level for every academic year that has started
 * since the report. Only the start of a new academic year (term 1 opening)
 * promotes a student; term 2 and the school breaks do not change the grade.
 *
 * Calendar: the Thai government school year opens in mid May. The Ministry of
 * Education publishes the exact dates every year, so the opening date is kept
 * in one overridable table. Until an override is added, 16 May is used.
 */

const DEFAULT_YEAR_START = { month: 5, day: 16 };

/**
 * Official term-1 opening per Gregorian year, e.g. { 2027: { month: 5, day: 17 } }.
 * Add a row when the Ministry publishes a date that differs from 16 May.
 */
export const ACADEMIC_YEAR_START_OVERRIDES = {};

// Promotion ladder, lowest to highest.
const LADDER = [
  { code: "k1", label: "อนุบาล 1", short: "อ.1" },
  { code: "k2", label: "อนุบาล 2", short: "อ.2" },
  { code: "k3", label: "อนุบาล 3", short: "อ.3" },
  { code: "p1", label: "ประถมศึกษาปีที่ 1", short: "ป.1" },
  { code: "p2", label: "ประถมศึกษาปีที่ 2", short: "ป.2" },
  { code: "p3", label: "ประถมศึกษาปีที่ 3", short: "ป.3" },
  { code: "p4", label: "ประถมศึกษาปีที่ 4", short: "ป.4" },
  { code: "p5", label: "ประถมศึกษาปีที่ 5", short: "ป.5" },
  { code: "p6", label: "ประถมศึกษาปีที่ 6", short: "ป.6" },
  { code: "m1", label: "มัธยมศึกษาปีที่ 1", short: "ม.1" },
  { code: "m2", label: "มัธยมศึกษาปีที่ 2", short: "ม.2" },
  { code: "m3", label: "มัธยมศึกษาปีที่ 3", short: "ม.3" },
  { code: "m4", label: "มัธยมศึกษาปีที่ 4", short: "ม.4" },
  { code: "m5", label: "มัธยมศึกษาปีที่ 5", short: "ม.5" },
  { code: "m6", label: "มัธยมศึกษาปีที่ 6", short: "ม.6" },
];

// Levels that never change automatically.
const STATIC_LEVELS = [
  { code: "post", label: "จบ ม.6 แล้ว / อุดมศึกษา", short: "จบ ม.6+" },
  { code: "other", label: "อื่น ๆ (ปวช. ปวส. หรือหลักสูตรอื่น)", short: "อื่น ๆ" },
];

/** Options for a <select>, in display order. */
export const GRADE_LEVEL_OPTIONS = [...LADDER, ...STATIC_LEVELS].map(({ code, label, short }) => ({ code, label, short }));

const BY_CODE = new Map(GRADE_LEVEL_OPTIONS.map((option) => [option.code, option]));
const LADDER_INDEX = new Map(LADDER.map((option, index) => [option.code, index]));

export function isValidGradeLevel(code) {
  return BY_CODE.has(String(code ?? "").trim());
}

/** Calendar date in Thailand (UTC+7) for a moment in time. */
function bangkokParts(date) {
  const shifted = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  return { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() };
}

/**
 * Academic year (Gregorian year in which it opened) containing `date`.
 * 2026-05-15 -> 2025, 2026-05-16 -> 2026 under the default calendar.
 */
export function academicYearOf(date) {
  const when = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(when.getTime())) return null;
  const { year, month, day } = bangkokParts(when);
  const start = ACADEMIC_YEAR_START_OVERRIDES[year] || DEFAULT_YEAR_START;
  return month * 100 + day >= start.month * 100 + start.day ? year : year - 1;
}

/**
 * Current grade for a member's stored values.
 * Returns { code: "" } when nothing valid is stored.
 */
export function resolveGradeLevel({ gradeLevel, gradeLevelSetAt } = {}, now = new Date()) {
  const stored = String(gradeLevel ?? "").trim();
  const option = BY_CODE.get(stored);
  if (!option) return { code: "", label: "", short: "", academicYear: academicYearOf(now), yearsPromoted: 0 };

  const nowYear = academicYearOf(now);
  const startIndex = LADDER_INDEX.get(stored);
  if (startIndex === undefined) {
    return { ...option, academicYear: nowYear, yearsPromoted: 0 };
  }

  const setYear = gradeLevelSetAt ? academicYearOf(gradeLevelSetAt) : nowYear;
  const yearsPromoted = Math.max(0, (nowYear ?? 0) - (setYear ?? nowYear ?? 0));
  const index = startIndex + yearsPromoted;
  const resolved = index >= LADDER.length ? STATIC_LEVELS[0] : LADDER[index];
  return { ...resolved, academicYear: nowYear, yearsPromoted };
}
