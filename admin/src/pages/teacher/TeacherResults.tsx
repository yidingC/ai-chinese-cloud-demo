import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CalendarClock, ChevronLeft, ChevronRight, Clock3, GraduationCap, MapPin, Search, Timer, TrendingUp, UserRound, UsersRound } from "lucide-react";
import { usePlatformStore } from "../../store/usePlatformStore";
import { currentUser, getTeacherSessions, getUser, sessionRuntimeStatus } from "../../lib/domain";
import { getAcademicSchoolId, workspaceState } from "../../lib/academicScope";
import { answerAccuracy, buildClassAnalytics, buildClassScopeAnalytics, buildLearningSummary, buildPerformanceMatrix, buildSessionPerformanceMatrix, type ClassAnalytics, type ClassContentRow, type ClassContentStudent, type PerformanceColumn, type PerformanceMatrix, type PerformanceRow } from "../../lib/classAnalytics";
import { formatDateTime, formatMonthDay, formatRange } from "../../lib/format";
import { scoreTone } from "../../lib/gradeAnalytics";
import { GradeAnalysisCards } from "../../components/GradeAnalyticsPanels";
import { Avatar, Badge, Card, EmptyState, Modal, PageHeader, ProgressBar, Select, StatCard, TextInput } from "../../components/ui";
import { PmNote } from "../../components/PmNote";
import { OperatorSchoolSelect, SchoolScopeLabel, useOperatorSchoolScope } from "../../components/OperatorSchoolScope";
import type { AssessmentScoreStatus, ClassSession, GradeAssessment, Phase, PlatformState } from "../../domain/types";

const statusMeta = {
  good: { labelKey: "results.legendGood", tone: "mint" as const },
  ok: { labelKey: "results.legendOk", tone: "blue" as const },
  weak: { labelKey: "results.legendWeak", tone: "orange" as const }
};

function questionAccuracy(students: ClassContentStudent[], questionId: string) {
  const results = students
    .map((student) => student.questionResults?.[questionId])
    .filter((result): result is "correct" | "wrong" => result === "correct" || result === "wrong");
  const correct = results.filter((result) => result === "correct").length;
  return {
    correct,
    total: results.length,
    rate: results.length ? Math.round((correct / results.length) * 100) : null
  };
}

const phaseRank: Record<Phase, number> = { preview: 0, live: 1, review: 2 };

interface StudentItem {
  id: string;
  kind: ClassContentRow["kind"];
  title: string;
  phase: Phase;
  sessionTitle?: string;
  sessionStartAt?: string;
  detail: string;
  actionLabel: string;
  done: boolean;
  minutes: number;
  completedAt: string;
}

const ALL_SESSIONS_SCOPE = "__all_sessions__";
const SCHOOL_AGGREGATE_SCOPE = "__school_aggregate__";

/** 运营/教务已经先选了学校，班级名不再重复学校前缀。 */
function classNameWithoutSchool(state: PlatformState, rawClassName: string) {
  const className = rawClassName.trim();
  const schoolName = state.schools.find((school) => {
    const normalizedSchoolName = school.name.trim().toLocaleLowerCase();
    return normalizedSchoolName && className.toLocaleLowerCase().startsWith(normalizedSchoolName);
  })?.name.trim() ?? "";
  if (!schoolName || !className.toLocaleLowerCase().startsWith(schoolName.toLocaleLowerCase())) {
    return rawClassName;
  }
  return className.slice(schoolName.length).trim() || rawClassName;
}

function classDisplayName(state: PlatformState, session: ClassSession) {
  return classNameWithoutSchool(state, session.className);
}

interface StudentDetailRow {
  studentId: string;
  name: string;
  avatar: string;
  level: string;
  className: string;
  doneCount: number;
  total: number;
  minutes: number;
  lastAt: string;
  items: StudentItem[];
}

/** 从内容维度翻转成学生维度：每个学生完成了哪些项、用了多久。 */
function buildStudentRows(analytics: ClassAnalytics): StudentDetailRow[] {
  const map = new Map<string, StudentDetailRow>();
  analytics.rows.forEach((row) => {
    row.students.forEach((student: ClassContentStudent) => {
      const entry = map.get(student.studentId) ?? {
        studentId: student.studentId,
        name: student.name,
        avatar: student.avatar,
        level: student.level,
        className: student.className,
        doneCount: 0,
        total: 0,
        minutes: 0,
        lastAt: "",
        items: []
      };
      entry.total += 1;
      if (student.done) {
        entry.doneCount += 1;
        entry.minutes += student.minutes;
        if (student.completedAt > entry.lastAt) entry.lastAt = student.completedAt;
      }
      entry.items.push({
        id: row.id,
        kind: row.kind,
        title: row.title,
        phase: row.phase,
        sessionTitle: row.sessionTitle,
        sessionStartAt: row.sessionStartAt,
        detail: row.detail,
        actionLabel: row.actionLabel,
        done: student.done,
        minutes: student.minutes,
        completedAt: student.completedAt
      });
      map.set(student.studentId, entry);
    });
  });
  return [...map.values()]
    .map((row) => ({ ...row, items: [...row.items].sort((a, b) => phaseRank[a.phase] - phaseRank[b.phase] || a.title.localeCompare(b.title)) }))
    .sort((a, b) => b.doneCount / (b.total || 1) - a.doneCount / (a.total || 1) || b.minutes - a.minutes);
}

type ResultsVariant = "teacher" | "academic" | "operator" | "student";

function performanceMetricLabel(t: (key: string, options?: Record<string, unknown>) => string, metric: PerformanceColumn["metric"]) {
  if (metric === "participation") return t("results.heatmapMetricParticipation");
  if (metric === "averageScore") return t("results.heatmapMetricAverage");
  if (metric === "correctRate") return t("results.heatmapMetricCorrect");
  return t("results.heatmapMetricMastery");
}

function PerformanceHeatmap({
  matrix,
  accuracy,
  t,
  rowLabel,
  phaseLabel,
  columnSubLabel,
  onColumnClick,
  onRowClick
}: {
  matrix: PerformanceMatrix;
  accuracy: boolean;
  t: (key: string, options?: Record<string, unknown>) => string;
  rowLabel: (row: PerformanceRow) => string;
  phaseLabel: (phase: Phase) => string;
  columnSubLabel: (column: PerformanceColumn) => string;
  onColumnClick: (column: PerformanceColumn) => void;
  onRowClick: (row: PerformanceRow) => void;
}) {
  const isSchool = matrix.scope === "school";
  const showAverage = !isSchool && (accuracy || matrix.columns.length > 1);
  const phaseGroups: { phase: Phase; size: number }[] = [];
  if (accuracy) {
    matrix.columns.forEach(({ phase }) => {
      if (!phase) return;
      const previous = phaseGroups[phaseGroups.length - 1];
      if (previous?.phase === phase) previous.size += 1;
      else phaseGroups.push({ phase, size: 1 });
    });
  }
  const grouped = phaseGroups.length > 0;
  const formatValue = (value: number | null, percent: boolean) => value === null ? "—" : `${value}${percent ? "%" : ""}`;
  const columnText = (column: PerformanceColumn) =>
    isSchool && column.metric ? performanceMetricLabel(t, column.metric) : column.title;

  if (matrix.columns.length === 0 || matrix.rows.length === 0) {
    return <p className="performance-matrix-empty">{t("results.heatmapNoData")}</p>;
  }

  return (
    <div className="performance-matrix-scroll">
      <table className="performance-matrix" aria-label={t("results.heatmapTableAria")}>
        <thead>
          {grouped && (
            <tr className="performance-phase-row">
              <th scope="col" rowSpan={2} className="performance-matrix-name">{t("results.heatmapStudentCol")}</th>
              {phaseGroups.map(({ phase, size }) => <th scope="colgroup" colSpan={size} key={phase}>{phaseLabel(phase)}</th>)}
              <th scope="col" rowSpan={2} className="performance-matrix-average">{t("results.heatmapAverageAccuracy")}</th>
            </tr>
          )}
          <tr>
            {!grouped && <th scope="col" className="performance-matrix-name">
              {isSchool ? t("results.heatmapClassCol") : t("results.heatmapStudentCol")}
            </th>}
            {matrix.columns.map((column) => (
              <th scope="col" key={column.id}>
                {isSchool ? (
                  <div className="performance-column-button is-static">
                    <strong>{columnText(column)}</strong>
                  </div>
                ) : (
                  <button type="button" className="performance-column-button" onClick={() => onColumnClick(column)}>
                    <strong title={column.title}>{columnText(column)}</strong>
                    <small>{columnSubLabel(column)}</small>
                  </button>
                )}
              </th>
            ))}
            {showAverage && !grouped && <th scope="col" className="performance-matrix-average">{t(accuracy ? "results.heatmapAverageAccuracy" : "results.heatmapAverageCol")}</th>}
          </tr>
        </thead>
        <tbody>
          {matrix.rows.map((row) => (
            <tr key={row.id}>
              <th scope="row">
                <button type="button" className="performance-row-button" onClick={() => onRowClick(row)}>
                  {isSchool ? (
                    <span className="performance-class-mark">{row.avatar}</span>
                  ) : (
                    <Avatar label={row.avatar} tone={(row.average ?? 0) >= 85 ? "purple" : "orange"} />
                  )}
                  <span>
                    <strong>{rowLabel(row)}</strong>
                    <small>
                      {isSchool
                        ? t("results.heatmapClassStudents", { count: row.answeredCount })
                        : row.level}
                    </small>
                  </span>
                </button>
              </th>
              {matrix.columns.map((column) => {
                const cell = row.cells[column.id];
                const score = cell?.score ?? null;
                const value = formatValue(score, accuracy || (isSchool && column.metric !== "averageScore"));
                return (
                  <td key={column.id}>
                    <span
                      className={`performance-cell tone-${scoreTone(score)}`}
                      title={`${rowLabel(row)} · ${columnText(column)} · ${score === null ? t("results.heatmapUnansweredShort") : value}`}
                    >
                      {value}
                    </span>
                  </td>
                );
              })}
              {showAverage && (
                <td className="performance-matrix-average">
                  <strong>{formatValue(row.average, accuracy)}</strong>
                  <small>{t(accuracy ? "results.heatmapRoundsAnswered" : "results.heatmapAnsweredOf", { answered: row.answeredCount, total: matrix.columns.length })}</small>
                </td>
              )}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{t("results.heatmapColumnAverage")}</th>
            {matrix.columns.map((column) => {
              const cells = matrix.rows.map((row) => row.cells[column.id]).filter(Boolean);
              const values = cells
                .map((cell) => cell.score)
                .filter((value): value is number => typeof value === "number");
              const avg = accuracy ? answerAccuracy(cells) : values.length
                ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10
                : null;
              return (
                <td key={column.id}>
                  {formatValue(avg, accuracy || (isSchool && column.metric !== "averageScore"))}
                </td>
              );
            })}
            {showAverage && (
              <td className="performance-matrix-average">
                {accuracy && <strong>{formatValue(answerAccuracy(matrix.rows.flatMap((row) => Object.values(row.cells))), true)}</strong>}
              </td>
            )}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function AssessmentResultsDetail({
  state,
  assessment,
  school,
  className
}: {
  state: PlatformState;
  assessment: GradeAssessment;
  school: string;
  className: string;
}) {
  const { t } = useTranslation();
  const homework = assessment.category === "homework";
  const scoresByStudent = new Map(
    state.assessmentScores.filter((score) => score.assessmentId === assessment.id)
      .map((score) => [score.studentId, score])
  );
  const students = assessment.rosterStudentIds.map((studentId) => ({
    id: studentId,
    user: getUser(state, studentId),
    result: scoresByStudent.get(studentId)
  }));
  const gradedScores = students.flatMap(({ result }) =>
    result?.status === "graded" && result.score !== null ? [result.score] : []
  );
  const average = gradedScores.length
    ? Math.round(gradedScores.reduce((sum, score) => sum + score, 0) / gradedScores.length * 10) / 10
    : null;
  const missing = students.filter(({ result }) => !result || result.status === "pending" || result.status === "absent").length;
  const statusLabel: Record<AssessmentScoreStatus, string> = {
    graded: t("results.assessmentGraded"),
    pending: t("results.assessmentPending"),
    absent: t(homework ? "results.assessmentMissingHomework" : "results.assessmentMissingExam"),
    excused: t("results.assessmentExcused")
  };

  return (
    <div className="analytics-detail">
      <Card className="analytics-session-head">
        <div>
          <h2>{assessment.title}</h2>
          <div className="session-meta">
            <span className={`nav-session-type is-${assessment.category}`}>
              {t(homework ? "results.entryHomework" : "results.entryExam")}
            </span>
            {(school || className) && <span><GraduationCap size={15} />{[school, className].filter(Boolean).join(" · ")}</span>}
            <span><CalendarClock size={15} />{formatDateTime(assessment.assessedAt, state.ui.timeZone, state.ui.language)}</span>
            <span><UsersRound size={15} />{t("results.classSize", { count: students.length })}</span>
          </div>
        </div>
      </Card>
      <section className="stat-grid stat-grid-3 assessment-results-stats">
        <StatCard
          label={t("results.assessmentGraded")}
          value={`${gradedScores.length}/${students.length}`}
          icon={<UsersRound size={19} />}
          tone="blue"
          progress={students.length ? gradedScores.length / students.length * 100 : 0}
        />
        <StatCard
          label={t("results.assessmentAverage")}
          value={average ?? "—"}
          detail={t("results.assessmentMaxScore", { score: assessment.maxScore })}
          icon={<TrendingUp size={19} />}
          tone={homework ? "orange" : "purple"}
        />
        <StatCard
          label={t("results.assessmentWithoutGrade")}
          value={missing}
          icon={<Clock3 size={19} />}
          tone={homework ? "orange" : "danger"}
        />
      </section>
      <Card className="performance-matrix-card">
        <div className="performance-matrix-head">
          <h3>{t("results.assessmentStudentResults")}</h3>
        </div>
        {students.length ? (
          <div className="performance-matrix-scroll">
            <table className="performance-matrix assessment-results-table" aria-label={t("results.assessmentStudentResults")}>
              <thead>
                <tr>
                  <th scope="col" className="performance-matrix-name">{t("results.heatmapStudentCol")}</th>
                  <th scope="col">{t("results.assessmentStatus")}</th>
                  <th scope="col">{t("results.assessmentScore")}</th>
                </tr>
              </thead>
              <tbody>
                {students.map(({ id, user, result }) => {
                  const status = result?.status ?? "pending";
                  const score = result?.status === "graded" ? result.score : null;
                  return (
                    <tr key={id}>
                      <th scope="row">
                        <span className="assessment-results-student">
                          <Avatar label={user?.avatar ?? "?"} tone={score === null ? "neutral" : homework ? "orange" : "purple"} />
                          <strong>{user?.name ?? t("results.heatmapStudentCol")}</strong>
                        </span>
                      </th>
                      <td><Badge tone={status === "graded" ? "mint" : status === "absent" ? "danger" : "neutral"}>{statusLabel[status]}</Badge></td>
                      <td><strong>{score ?? "—"}</strong></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title={t("results.noStudentsTitle")} description={t("results.noStudentsDesc")} />
        )}
      </Card>
    </div>
  );
}

export function ResultsWorkspace({
  state,
  sessions: sourceSessions,
  variant,
  schoolName,
  schoolControl,
  schoolId,
  teacherId
}: {
  state: PlatformState;
  sessions: ClassSession[];
  variant: ResultsVariant;
  schoolName?: string;
  schoolControl?: ReactNode;
  schoolId?: string;
  teacherId?: string;
}) {
  const academic = variant === "academic";
  const oversight = variant === "academic" || variant === "operator";
  const student = variant === "student";
  const { t } = useTranslation();
  // 首页「最近课程结果」等入口可以带 ?sessionId= 直接切到对应课次。
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedSessionId = searchParams.get("sessionId") ?? "";
  const requestedAssessmentId = variant === "teacher" ? searchParams.get("assessmentId") ?? "" : "";
  const [selectedClassId, setSelectedClassId] = useState(() =>
    sourceSessions.find((session) => session.id === requestedSessionId)?.classId
      ?? (oversight ? SCHOOL_AGGREGATE_SCOPE : "")
  );
  const [selectedSessionId, setSelectedSessionId] = useState<string>(() =>
    requestedSessionId || (oversight ? ALL_SESSIONS_SCOPE : "")
  );
  const [sessionQuery, setSessionQuery] = useState("");
  const [sessionTimeRange, setSessionTimeRange] = useState<"all" | "today" | "7d" | "30d">("all");
  const [sessionSchoolId, setSessionSchoolId] = useState("");
  const [selectedAssessmentId, setSelectedAssessmentId] = useState(requestedAssessmentId);
  const [focusedAssessmentId, setFocusedAssessmentId] = useState("");
  const focusedAssessmentRef = useRef<HTMLButtonElement>(null);
  const [view, setView] = useState<"class" | "students">("class");
  const [drilldown, setDrilldown] = useState<ClassContentRow | null>(null);
  const [studentDetail, setStudentDetail] = useState<StudentDetailRow | null>(null);

  // 课程结果只展示老师已经结束的课次，并按上课时间从近到远排列。
  const completedSessions = useMemo(
    () =>
      sourceSessions
        .filter((session) => sessionRuntimeStatus(session) === "ended")
        .sort((a, b) => new Date(b.startAt).getTime() - new Date(a.startAt).getTime()),
    [sourceSessions]
  );

  const teacherAssessments = useMemo(() => {
    if (variant !== "teacher") return [];
    return state.assessments.filter((item) => item.teacherId === teacherId && item.status === "published");
  }, [state.assessments, teacherId, variant]);

  const teacherSchoolOptions = useMemo(() => {
    if (variant !== "teacher") return [];
    const schoolIds = new Set([...completedSessions, ...teacherAssessments].map((item) => item.schoolId));
    return state.schools.filter((school) => schoolIds.has(school.id));
  }, [completedSessions, state.schools, teacherAssessments, variant]);

  const classOptions = useMemo(() => {
    const seen = new Map<string, string>();
    completedSessions.forEach((session) => {
      if (session.classId && !seen.has(session.classId)) seen.set(session.classId, classDisplayName(state, session));
    });
    return [...seen].map(([id, name]) => ({ id, name }));
  }, [completedSessions, state]);

  const allClassesSelected = oversight && selectedClassId === SCHOOL_AGGREGATE_SCOPE;
  const selectedClass = allClassesSelected
    ? null
    : classOptions.find((item) => item.id === selectedClassId) ?? classOptions[0] ?? null;
  const classSessions = useMemo(
    () => allClassesSelected
      ? completedSessions
      : selectedClass
        ? completedSessions.filter((session) => session.classId === selectedClass.id)
        : [],
    [allClassesSelected, completedSessions, selectedClass]
  );

  useEffect(() => {
    if (oversight) {
      if (selectedSessionId !== ALL_SESSIONS_SCOPE && !classSessions.some((session) => session.id === selectedSessionId)) {
        setSelectedSessionId(ALL_SESSIONS_SCOPE);
      }
      return;
    }
    if (completedSessions.length === 0) {
      if (selectedSessionId) setSelectedSessionId("");
      return;
    }
    if (selectedSessionId && completedSessions.some((session) => session.id === selectedSessionId)) return;
    setSelectedSessionId(completedSessions[0].id);
  }, [classSessions, completedSessions, oversight, selectedSessionId]);

  // Consume result links once so filtering and manual selection can continue normally.
  useEffect(() => {
    if (!searchParams.has("sessionId") && !searchParams.has("assessmentId")) return;
    if (requestedAssessmentId && teacherAssessments.some((item) => item.id === requestedAssessmentId)) {
      setSelectedAssessmentId(requestedAssessmentId);
      setFocusedAssessmentId(requestedAssessmentId);
      setSessionQuery("");
      setSessionTimeRange("all");
      setSessionSchoolId("");
    }
    const next = new URLSearchParams(searchParams);
    next.delete("sessionId");
    next.delete("assessmentId");
    setSearchParams(next, { replace: true });
  }, [requestedAssessmentId, searchParams, setSearchParams, teacherAssessments]);

  useEffect(() => {
    const card = focusedAssessmentRef.current;
    if (!focusedAssessmentId || !card) return;
    const scrollTimer = window.setTimeout(() => {
      const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      card.scrollIntoView?.({ behavior: reduceMotion ? "instant" : "smooth", block: "center" });
      card.focus({ preventScroll: true });
    }, 0);
    const highlightTimer = window.setTimeout(() => setFocusedAssessmentId(""), 2400);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(highlightTimer);
    };
  }, [focusedAssessmentId]);

  const minStartAt = useMemo(() => {
    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    return (
      sessionTimeRange === "today"
        ? startOfToday.getTime()
        : sessionTimeRange === "7d"
          ? now - 7 * 24 * 60 * 60 * 1000
          : sessionTimeRange === "30d"
            ? now - 30 * 24 * 60 * 60 * 1000
            : Number.NEGATIVE_INFINITY
    );
  }, [sessionTimeRange]);

  const visibleSessions = useMemo(() => {
    const keyword = sessionQuery.trim().toLowerCase();
    const scope = oversight ? classSessions : completedSessions;
    return scope.filter((item) => {
      if (variant === "teacher" && sessionSchoolId && item.schoolId !== sessionSchoolId) return false;
      const startAt = new Date(item.startAt).getTime();
      const matchesTime = startAt >= minStartAt;
      const teacher = getUser(state, item.teacherId);
      const searchText = `${item.title} ${item.className} ${teacher?.name ?? ""} ${item.roomLabel} ${formatDateTime(item.startAt, state.ui.timeZone, state.ui.language)}`.toLowerCase();
      return matchesTime && (!keyword || searchText.includes(keyword));
    });
  }, [classSessions, completedSessions, minStartAt, oversight, sessionQuery, sessionSchoolId, state, variant]);

  const visibleAssessments = useMemo(() => {
    const keyword = sessionQuery.trim().toLowerCase();
    return teacherAssessments.flatMap((item) => {
      if (sessionSchoolId && item.schoolId !== sessionSchoolId) return [];
      if (Date.parse(item.assessedAt) < minStartAt) return [];
      const school = teacherSchoolOptions.find((option) => option.id === item.schoolId)?.name ?? "";
      const rawClassName = state.classes.find((group) => group.id === item.classId)?.name ?? "";
      const className = classNameWithoutSchool(state, rawClassName);
      const searchText = `${item.title} ${school} ${className}`.toLowerCase();
      return searchText.includes(keyword) ? [{ item, school, className }] : [];
    }).sort((a, b) => Date.parse(b.item.assessedAt) - Date.parse(a.item.assessedAt));
  }, [minStartAt, sessionQuery, sessionSchoolId, state, teacherAssessments, teacherSchoolOptions]);
  const selectedAssessment = visibleAssessments.find(({ item }) => item.id === selectedAssessmentId)
    ?? (visibleSessions.length === 0 ? visibleAssessments[0] : undefined);

  useEffect(() => {
    if (oversight) {
      if (selectedSessionId === ALL_SESSIONS_SCOPE) return;
      if (visibleSessions.some((item) => item.id === selectedSessionId)) return;
      setSelectedSessionId(ALL_SESSIONS_SCOPE);
      return;
    }
    if (visibleSessions.length === 0) return;
    if (visibleSessions.some((item) => item.id === selectedSessionId)) return;
    setSelectedSessionId(visibleSessions[0].id);
  }, [oversight, selectedSessionId, visibleSessions]);

  const selectedSession = completedSessions.find((item) => item.id === selectedSessionId) ?? null;
  const isSessionAggregate = oversight && (
    selectedSessionId === ALL_SESSIONS_SCOPE
    || !selectedSession
    || !classSessions.some((item) => item.id === selectedSession.id)
  );
  const displaySession = isSessionAggregate
    ? null
    : selectedSession ?? (!oversight ? completedSessions[0] ?? null : null);
  const scopedSessions = useMemo(
    () => (isSessionAggregate ? classSessions : displaySession ? [displaySession] : []),
    [classSessions, displaySession, isSessionAggregate]
  );
  const analytics = useMemo(() => buildClassScopeAnalytics(state, scopedSessions), [scopedSessions, state]);
  const teacherAccuracy = variant === "teacher";
  const aggregateSession = useMemo<ClassSession | null>(() => {
    if (!isSessionAggregate || classSessions.length === 0) return null;
    const newest = classSessions[0];
    const oldest = classSessions[classSessions.length - 1];
    const title = allClassesSelected
      ? t("results.schoolAggregateTitle", { school: schoolName ?? t("results.schoolFallback") })
      : selectedClass
        ? t("results.sessionAggregateTitle", { className: selectedClass.name })
        : "";
    if (!title) return null;
    return {
      ...newest,
      id: `${allClassesSelected ? "school" : selectedClass?.id ?? "scope"}::aggregate`,
      title,
      startAt: oldest.startAt,
      endAt: newest.endAt,
      roomLabel: ""
    };
  }, [allClassesSelected, classSessions, isSessionAggregate, schoolName, selectedClass, t]);
  const session = aggregateSession ?? displaySession;
  const studentRows = useMemo(() => (analytics ? buildStudentRows(analytics) : []), [analytics]);
  const learning = useMemo(() => (analytics ? buildLearningSummary(analytics) : null), [analytics]);
  const masteryTone = learning?.masteryRate === null || learning?.masteryRate === undefined
    ? "neutral" as const
    : learning.masteryRate >= 85
      ? "mint" as const
      : learning.masteryRate >= 60
        ? "orange" as const
        : "danger" as const;
  const matrixScope = allClassesSelected
    ? "school" as const
    : isSessionAggregate && classSessions.length > 1
      ? "class" as const
      : "session" as const;
  const matrix = useMemo(
    () => teacherAccuracy && analytics
      ? buildSessionPerformanceMatrix(analytics, true)
      : buildPerformanceMatrix(state, scopedSessions, matrixScope),
    [analytics, matrixScope, scopedSessions, state, teacherAccuracy]
  );
  const highlightStudentId = student ? currentUser(state).id : undefined;
  const visibleMatrix = useMemo(
    () => (student && highlightStudentId
      ? { ...matrix, rows: matrix.rows.filter((row) => row.id === highlightStudentId) }
      : matrix),
    [highlightStudentId, matrix, student]
  );
  const phaseLabel = (phase: Phase) =>
    phase === "preview" ? t("results.phasePreviewShort") : phase === "live" ? t("results.phaseLiveShort") : t("results.phaseReviewShort");
  const phaseGroupLabel = (phase: Phase) =>
    phase === "preview" ? t("results.phasePreview") : phase === "live" ? t("results.phaseLive") : t("results.phaseReview");
  const actionText = (label: string) => {
    if (label === "完成") return t("results.actionComplete");
    if (label === "播放") return t("results.actionPlay");
    if (label === "查看") return t("results.actionView");
    if (label === "下载") return t("results.actionDownload");
    return label;
  };
  const detailText = (kind: ClassContentRow["kind"], detail: string) =>
    kind === "interaction"
      ? t("results.questionCount", { count: Number(detail.match(/\d+/)?.[0] ?? 0) })
      : detail.replace("外链", t("results.externalLink"));
  const pageTitle = oversight || student ? t("results.titlePerformance") : t("results.titleTeacher");
  const pageDescription = student
    ? t("results.descStudent")
    : academic
      ? t("results.descAcademic", { school: schoolName ?? t("results.schoolFallback") })
      : variant === "operator"
        ? t("results.descOperator", { school: schoolName ?? t("results.schoolFallback") })
        : t("results.descTeacher");
  const schoolScope = schoolControl ?? (oversight && schoolName ? <SchoolScopeLabel name={schoolName} /> : null);
  const pageActions = student
    ? <Badge tone="blue">{t("results.badgeStudent")}</Badge>
    : undefined;
  const resultsFilterBar = oversight ? (
    <Card className="content-filter-bar results-filter-bar">
      {schoolScope}
      <Select
        value={allClassesSelected ? SCHOOL_AGGREGATE_SCOPE : selectedClass?.id ?? ""}
        onChange={(event) => {
          setSelectedClassId(event.target.value);
          setSelectedSessionId(ALL_SESSIONS_SCOPE);
          setSessionQuery("");
          setDrilldown(null);
        }}
        aria-label={t("results.classSelectAria")}
        disabled={classOptions.length === 0}
      >
        <option value={SCHOOL_AGGREGATE_SCOPE}>{t("results.schoolAggregateOption")}</option>
        {classOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </Select>
      <Select
        value={isSessionAggregate ? ALL_SESSIONS_SCOPE : selectedSessionId}
        onChange={(event) => setSelectedSessionId(event.target.value)}
        aria-label={t("results.sessionSelectAria")}
      >
        <option value={ALL_SESSIONS_SCOPE}>{t("results.sessionAggregateOption")}</option>
        {visibleSessions.map((item) => {
          const itemTeacher = getUser(state, item.teacherId);
          return (
            <option key={item.id} value={item.id}>
              {formatDateTime(item.startAt, state.ui.timeZone, state.ui.language)} · {item.title}
              {allClassesSelected ? ` · ${classDisplayName(state, item)}` : ""}
              {itemTeacher ? ` · ${itemTeacher.name}` : ""}
            </option>
          );
        })}
      </Select>
      <div className="search-box">
        <Search size={15} />
        <TextInput
          value={sessionQuery}
          onChange={(event) => setSessionQuery(event.target.value)}
          placeholder={t("results.searchAcademic")}
          aria-label={t("results.searchAria")}
        />
      </div>
    </Card>
  ) : null;

  function renderAssessmentEntry({ item, school, className }: (typeof visibleAssessments)[number]) {
    const active = selectedAssessment?.item.id === item.id;
    const focused = active && focusedAssessmentId === item.id;
    return (
      <button
        key={`assessment-${item.id}`}
        type="button"
        ref={focused ? focusedAssessmentRef : undefined}
        className={focused ? "active is-focused" : active ? "active" : ""}
        aria-pressed={active}
        onClick={() => setSelectedAssessmentId(item.id)}
      >
        <span className="nav-session-heading">
          <span className="nav-session-date">
            <span>{formatDateTime(item.assessedAt, state.ui.timeZone, state.ui.language)}</span>
          </span>
          <span className={`nav-session-type is-${item.category}`}>{t(item.category === "homework" ? "results.entryHomework" : "results.entryExam")}</span>
        </span>
        <strong>{item.title}</strong>
        <small>{[school, className, t("results.rosterCount", { count: item.rosterStudentIds.length })].filter(Boolean).join(" · ")}</small>
      </button>
    );
  }

  const sessionNav = !oversight && <aside className="analytics-session-nav">
          <div className="analytics-session-filters">
            <div className="search-box">
              <Search size={15} />
              <TextInput
                value={sessionQuery}
                onChange={(event) => setSessionQuery(event.target.value)}
                placeholder={oversight ? t("results.searchAcademic") : student ? t("results.searchStudent") : t("results.searchTeacher")}
                aria-label={t("results.searchAria")}
              />
            </div>
            <Select
              value={sessionTimeRange}
              onChange={(event) => setSessionTimeRange(event.target.value as "all" | "today" | "7d" | "30d")}
              aria-label={t("results.timeFilterAria")}
            >
              <option value="all">{t("results.timeAll")}</option>
              <option value="today">{t("results.timeToday")}</option>
              <option value="7d">{t("results.time7d")}</option>
              <option value="30d">{t("results.time30d")}</option>
            </Select>
            {variant === "teacher" && (
              <Select
                value={sessionSchoolId}
                onChange={(event) => setSessionSchoolId(event.target.value)}
                aria-label={t("results.schoolFilterAria")}
                disabled={teacherSchoolOptions.length <= 1}
              >
                <option value="">{t("results.schoolFilterAll")}</option>
                {teacherSchoolOptions.map((school) => <option key={school.id} value={school.id}>{school.name}</option>)}
              </Select>
            )}
          </div>
          <div className="analytics-session-list">
            {visibleSessions.map((item) => {
                const itemAnalytics = buildClassAnalytics(state, item);
                const schoolName = teacherSchoolOptions.find((school) => school.id === item.schoolId)?.name;
                const classLabel = schoolName ? classDisplayName(state, item) : item.className;
                return (
                  <button
                    key={`session-${item.id}`}
                    type="button"
                    className={!selectedAssessment && item.id === displaySession?.id ? "active" : ""}
                    aria-pressed={!selectedAssessment && item.id === displaySession?.id}
                    onClick={() => {
                      setSelectedAssessmentId("");
                      setSelectedSessionId(item.id);
                    }}
                  >
                    <span className="nav-session-heading">
                      <span className="nav-session-date">
                        <span>{formatDateTime(item.startAt, state.ui.timeZone, state.ui.language)}</span>
                        <span className="nav-session-room">· {item.roomLabel}</span>
                      </span>
                      {variant === "teacher" && <span className="nav-session-type is-classroom">{t("results.entryClassroom")}</span>}
                    </span>
                    <strong>{item.title}</strong>
                    <small>
                      {variant === "teacher" && schoolName && `${schoolName} · `}
                      {classLabel && `${classLabel} · `}
                      {t("results.rosterCount", { count: itemAnalytics.rosterSize })}
                      {!itemAnalytics.totalActions && ` · ${t("results.noRecord")}`}
                    </small>
                  </button>
                );
            })}
            {visibleAssessments.map(renderAssessmentEntry)}
            {visibleSessions.length === 0 && visibleAssessments.length === 0 && <p className="analytics-session-empty">{t("results.noMatch")}</p>}
          </div>
        </aside>;

  const pageHeader = (
    <PageHeader
      eyebrow={oversight || student ? "Class performance" : "Class analytics"}
      title={pageTitle}
      description={pageDescription}
      actions={pageActions}
    />
  );
  const layoutClass = `analytics-layout ${oversight ? "is-stacked" : teacherAccuracy ? "is-teacher-results" : ""}`;
  const assessmentDetail = selectedAssessment && <AssessmentResultsDetail
    state={state}
    assessment={selectedAssessment.item}
    school={selectedAssessment.school}
    className={selectedAssessment.className}
  />;

  if (!session || !analytics || assessmentDetail) {
    const emptyState = <EmptyState
      title={student ? t("results.emptyStudentTitle") : oversight ? t("results.emptyAcademicTitle") : t("results.emptyTeacherTitle")}
      description={student ? t("results.emptyStudentDesc") : oversight ? t("results.emptyAcademicDesc") : t("results.emptyTeacherDesc")}
    />;
    return (
      <>
        {pageHeader}
        {resultsFilterBar}
        {teacherAssessments.length > 0 ? (
          <div className={layoutClass}>
            {sessionNav}
            {assessmentDetail || emptyState}
          </div>
        ) : emptyState}
      </>
    );
  }

  const participation = analytics.rosterSize ? Math.round((analytics.reachedStudents / analytics.rosterSize) * 100) : 0;
  const totalSeconds = teacherAccuracy
    ? analytics.rows.reduce((sum, row) => sum + row.students.reduce(
        (seconds, member) => seconds + (member.done ? (member.timeSpentSeconds ?? member.minutes * 60) : 0), 0
      ), 0)
    : 0;
  const timeLabel = (seconds: number) =>
    seconds < 60
      ? t("results.seconds", { count: Math.round(seconds) })
      : t("results.minutes", { count: Math.round(seconds / 60) });
  const overallAccuracy = teacherAccuracy
    ? answerAccuracy(visibleMatrix.rows.flatMap((row) => Object.values(row.cells)))
    : null;
  const teacher = getUser(state, session.teacherId);
  const aggregateTeacherNames = [
    ...new Set(
      classSessions
        .map((item) => getUser(state, item.teacherId)?.name)
        .filter((name): name is string => Boolean(name))
    )
  ];
  const teacherLabel = isSessionAggregate
    ? aggregateTeacherNames.length === 1
      ? aggregateTeacherNames[0]
      : aggregateTeacherNames.length > 1
        ? t("results.teacherCount", { count: aggregateTeacherNames.length })
        : ""
    : teacher?.name ?? "";
  const scopedClassCount = new Set(classSessions.map((item) => item.classId)).size;
  const displayName = (studentId: string, name: string) => (studentId === highlightStudentId ? `${name}${t("results.meSuffix")}` : name);
  const drilldownAction = drilldown ? actionText(drilldown.actionLabel) : "";

  return (
    <>
      {pageHeader}
      {resultsFilterBar}
      <div className={layoutClass}>
        {sessionNav}

        <div className="analytics-detail">
          <Card className="analytics-session-head">
            <div>
              <h2>{session.title}</h2>
              <div className="session-meta">
                {!isSessionAggregate && (
                  <span>
                    <GraduationCap size={15} /> {oversight ? classDisplayName(state, session) : session.className}
                  </span>
                )}
                {oversight && teacherLabel && <span><UserRound size={15} /> {teacherLabel}</span>}
                <span><CalendarClock size={15} /> {formatRange(session.startAt, session.endAt, state.ui.timeZone, state.ui.language)}</span>
                {isSessionAggregate
                  ? (
                    <>
                      <span><Clock3 size={15} /> {t("results.classSessionCount", { count: classSessions.length })}</span>
                      {allClassesSelected && <span><GraduationCap size={15} /> {t("results.classCount", { count: scopedClassCount })}</span>}
                    </>
                  )
                  : <span><MapPin size={15} /> {session.roomLabel}</span>}
                <span>
                  <UsersRound size={15} /> {t(allClassesSelected ? "results.schoolSize" : "results.classSize", { count: analytics.rosterSize })}
                </span>
              </div>
            </div>
            {oversight && !isSessionAggregate && visibleSessions.length > 0 && (
              <div className="results-session-switcher">
                <button
                  type="button"
                  aria-label={t("results.previousSession")}
                  onClick={() => {
                    const index = visibleSessions.findIndex((item) => item.id === session.id);
                    if (index > 0) setSelectedSessionId(visibleSessions[index - 1].id);
                  }}
                  disabled={visibleSessions.findIndex((item) => item.id === session.id) <= 0}
                >
                  <ChevronLeft size={18} />
                </button>
                <span>
                  {visibleSessions.findIndex((item) => item.id === session.id) + 1} / {visibleSessions.length}
                </span>
                <button
                  type="button"
                  aria-label={t("results.nextSession")}
                  onClick={() => {
                    const index = visibleSessions.findIndex((item) => item.id === session.id);
                    if (index >= 0 && index < visibleSessions.length - 1) setSelectedSessionId(visibleSessions[index + 1].id);
                  }}
                  disabled={visibleSessions.findIndex((item) => item.id === session.id) >= visibleSessions.length - 1}
                >
                  <ChevronRight size={18} />
                </button>
              </div>
            )}
          </Card>

          <section className="stat-grid stat-grid-4">
            <StatCard
              label={t(teacherAccuracy ? "results.teacherReachedLabel" : allClassesSelected ? "results.schoolReachedLabel" : "results.reachedLabel")}
              value={`${analytics.reachedStudents}/${analytics.rosterSize}`}
              detail={t("results.participation", { rate: participation })}
              icon={<UsersRound size={20} />}
              tone="blue"
              progress={participation}
            />

            {teacherAccuracy ? (
              <>
                <StatCard
                  label={t("results.teacherCompletionLabel")}
                  value={`${analytics.averageRate}%`}
                  detail={t("results.averageRateDetail", { rows: analytics.rows.length, good: analytics.goodCount })}
                  icon={<TrendingUp size={20} />}
                  tone="orange"
                  progress={analytics.averageRate}
                />
                <StatCard
                  label={t("results.averageTimeLabel")}
                  value={analytics.totalActions ? timeLabel(totalSeconds / analytics.totalActions) : "—"}
                  detail={t("results.averageTimeDetail")}
                  icon={<Timer size={20} />}
                  tone="purple"
                />
                <StatCard
                  label={t("results.teacherTotalStudyLabel")}
                  value={analytics.totalActions ? timeLabel(totalSeconds) : "—"}
                  detail={t("results.totalStudyDetail")}
                  icon={<Clock3 size={20} />}
                  tone="mint"
                />
              </>
            ) : <>
            <PmNote block kind="口径" note="互动均分只统计有可判分题目的互动；先算每名学生均分，再按学生等权平均。">
              <StatCard
                label={t(allClassesSelected ? "results.averageScoreLabelSchool" : isSessionAggregate ? "results.averageScoreLabelClass" : "results.averageScoreLabelSession")}
                value={learning?.averageScore ?? "--"}
                detail={t("results.averageScoreDetail", { count: learning?.scorableInteractions ?? 0 })}
                icon={<TrendingUp size={20} />}
                tone="purple"
                progress={learning?.averageScore ?? 0}
              />
            </PmNote>
            <PmNote block kind="口径" note="掌握 = 学生在本范围的互动均分达到 85 分。">
              <StatCard
                label={t("results.masteryLabel")}
                value={learning?.masteryRate === null || learning?.masteryRate === undefined ? "--" : `${learning.masteryRate}%`}
                detail={t("results.masteryDetail", { count: learning?.masteryCount ?? 0, students: learning?.scoredStudents ?? 0 })}
                icon={<GraduationCap size={20} />}
                tone={masteryTone}
                progress={learning?.masteryRate ?? 0}
              />
            </PmNote>
            <PmNote block kind="口径" note="平均完成用时只统计已完成内容的学生；累计学习为本范围所有完成记录的总用时。">
              <StatCard
                label={t("results.averageTimeLabel")}
                value={analytics.totalActions ? t("results.minutes", { count: analytics.averageMinutes }) : "--"}
                detail={t("results.timeCardDetail", { count: analytics.totalMinutes })}
                icon={<Clock3 size={20} />}
                tone="orange"
              />
            </PmNote>
            </>}
          </section>


          <div className="performance-body">
            <Card className="performance-matrix-card">
              <div className={`performance-matrix-head${teacherAccuracy ? " has-accuracy-summary" : ""}`}>
                <div>
                  <span className="eyebrow">Answer heatmap</span>
                  <h3>{t("results.heatmapPageTitle")}</h3>
                  <p className="muted-copy">
                    {teacherAccuracy ? t("results.heatmapHintAccuracy") : matrixScope === "school"
                      ? t("results.heatmapHintSchool")
                      : matrixScope === "class"
                        ? t("results.heatmapHintClass")
                        : t("results.heatmapHintSession")}
                  </p>
                </div>
                {teacherAccuracy && (
                  <span className="performance-accuracy-summary">
                    {t("results.heatmapAccuracySummary", {
                      students: analytics.rosterSize,
                      answered: visibleMatrix.rows.filter((row) => row.answeredCount > 0).length,
                      rate: overallAccuracy === null ? "—" : `${overallAccuracy}%`
                    })}
                  </span>
                )}
              {matrixScope !== "school" && (
                  <div className="performance-legend" aria-label={t("results.heatmapLegend")}>
                    <span><i className="performance-cell tone-mint mini" />{t(teacherAccuracy ? "results.accuracyLegendMastery" : "results.heatmapLegendMastery")}</span>
                    <span><i className="performance-cell tone-blue mini" />{t(teacherAccuracy ? "results.accuracyLegendGood" : "results.heatmapLegendGood")}</span>
                    <span><i className="performance-cell tone-orange mini" />{t(teacherAccuracy ? "results.accuracyLegendMid" : "results.heatmapLegendMid")}</span>
                    <span><i className="performance-cell tone-danger mini" />{t(teacherAccuracy ? "results.accuracyLegendLow" : "results.heatmapLegendLow")}</span>
                  </div>
                )}
              </div>
              <PerformanceHeatmap
                matrix={visibleMatrix}
                accuracy={teacherAccuracy}
                t={t}
                phaseLabel={phaseLabel}
                rowLabel={(row) =>
                  matrixScope === "school"
                    ? classNameWithoutSchool(state, row.name)
                    : displayName(row.id, row.name)
                }
                columnSubLabel={(column) =>
                  teacherAccuracy && column.questionCount !== undefined
                    ? t("results.questionCount", { count: column.questionCount })
                    : column.phase
                    ? phaseLabel(column.phase)
                    : column.sublabel
                      ? formatMonthDay(column.sublabel, state.ui.timeZone, state.ui.language)
                      : ""
                }
                onColumnClick={(column) => {
                  if (column.rowId) {
                    const row = analytics.rows.find((item) => item.id === column.rowId);
                    if (row) setDrilldown(row);
                    return;
                  }
                  if (column.sessionId) setSelectedSessionId(column.sessionId);
                }}
                onRowClick={(row) => {
                  if (matrixScope === "school") {
                    setSelectedClassId(row.id);
                    setSelectedSessionId(ALL_SESSIONS_SCOPE);
                    setSessionQuery("");
                    return;
                  }
                  const detail = studentRows.find((item) => item.studentId === row.id);
                  if (detail) setStudentDetail(detail);
                }}
              />
            </Card>
          </div>
          <div className="section-heading-row">
            <div>
              <span className="eyebrow">Class completion</span>
              <h2>{view === "class" ? t(allClassesSelected ? "results.schoolCompletion" : "results.classCompletion") : t("results.studentCompletion")}</h2>
            </div>
            <PmNote kind="流程" note="按内容看全班适合定位薄弱环节；按学生看个人适合跟进个体完成情况。">
              <div className="analytics-view-switch">
              <div className="scope-choice">
                <button className={view === "class" ? "active" : ""} onClick={() => setView("class")}>{t(allClassesSelected ? "results.schoolViewClass" : "results.viewClass")}</button>
                <button className={view === "students" ? "active" : ""} onClick={() => setView("students")}>{t("results.viewStudents")}</button>
              </div>
              </div>
            </PmNote>
          </div>

          {view === "class" ? (
            <Card className="class-completion-card">
              <div className="class-completion-head">
                <div>
                  <strong>
                    {t(allClassesSelected ? "results.schoolSummary" : "results.classSummary", {
                      students: analytics.rosterSize,
                      rows: analytics.rows.length,
                      interactions: analytics.interactionCount,
                      materials: analytics.materialCount
                    })}
                  </strong>
                  <small>
                    {t("results.classSummaryHint", { good: analytics.goodCount, weak: analytics.weakCount })}
                  </small>
                </div>
                <PmNote kind="口径" note="完成率达到 85% 为完成较好，达到 60% 为基本完成。">
                  <div className="class-legend">
                    <span><i className="legend-dot dot-good" />{t("results.legendGood")}</span>
                    <span><i className="legend-dot dot-ok" />{t("results.legendOk")}</span>
                    <span><i className="legend-dot dot-weak" />{t("results.legendWeak")}</span>
                  </div>
                </PmNote>
              </div>

              <PmNote block kind="流程" note="点击任意内容可下钻查看每位学生的完成状态和用时。">
                <div className="class-section-list">
                {(["preview", "live", "review"] as Phase[]).map((phase) => {
                  const group = analytics.rows.filter((row) => row.phase === phase);
                  if (group.length === 0) return null;
                  return (
                    <Fragment key={phase}>
                      <div className="class-phase-divider">
                        <span>{phaseGroupLabel(phase)}</span>
                        <i />
                        <small>{t("results.itemCount", { count: group.length })}</small>
                      </div>
                      {group.map((row) => {
                        const meta = statusMeta[row.status];
                        return (
                          <button className="class-section-row" key={`${row.kind}-${row.id}`} onClick={() => setDrilldown(row)}>
                            <span className={`phase-badge phase-${row.phase}`}>{phaseLabel(row.phase)}</span>
                            <span className="class-section-name">
                              <strong>{row.title}</strong>
                              <small>
                                <i className={`content-kind kind-${row.kind}`}>{row.kind === "interaction" ? t("results.kindInteraction") : t("results.kindMaterial")}</i>
                                {detailText(row.kind, row.detail)}
                                {allClassesSelected && row.sessionClassName ? ` · ${classNameWithoutSchool(state, row.sessionClassName)}` : ""}
                                {row.sessionStartAt ? ` · ${formatDateTime(row.sessionStartAt, state.ui.timeZone, state.ui.language)}` : ""}
                              </small>
                            </span>
                            <span className="class-section-progress">
                              <ProgressBar value={row.rate} tone={row.status === "weak" ? "orange" : "mint"} />
                              <small>{t("results.rowProgress", { done: row.doneCount, total: row.total, action: actionText(row.actionLabel), rate: Math.round(row.rate) })}</small>
                            </span>
                            <span className="class-section-score">
                              <strong>{row.averageMinutes ? `${row.averageMinutes}′` : "--"}</strong>
                              <small>{t("results.averageTimeShort")}</small>
                            </span>
                            <Badge tone={meta.tone}>{t(meta.labelKey)}</Badge>
                            <ChevronRight size={16} className="class-section-arrow" />
                          </button>
                        );
                      })}
                    </Fragment>
                  );
                })}
                {analytics.rows.length === 0 && (
                  <EmptyState title={t("results.noContentTitle")} description={t("results.noContentDesc")} />
                )}
                </div>
              </PmNote>
            </Card>
          ) : (
            <Card className="class-completion-card">
                <PmNote block kind="口径" note="互动按有效提交去重，材料按查看、播放或下载去重。按完成比例排序，累计用时只计算已完成内容。">
                  <div className="class-completion-head">
                  <div>
                    <strong>{t(allClassesSelected ? "results.schoolStudentSummaryHead" : "results.studentSummaryHead", { students: studentRows.length, rows: analytics.rows.length })}</strong>
                    <small>{t("results.studentSummaryHint")}</small>
                  </div>
                  </div>
                </PmNote>

              <PmNote block kind="流程" note="点击任意学生可查看其完成的每一项内容、用时和最近记录。">
                <div className="class-section-list">
                {studentRows.map((row) => {
                  const rate = row.total ? (row.doneCount / row.total) * 100 : 0;
                  const status = rate >= 85 ? "good" : rate >= 60 ? "ok" : "weak";
                  const meta = statusMeta[status];
                  return (
                    <button className="student-progress-row" key={row.studentId} onClick={() => setStudentDetail(row)}>
                      <Avatar label={row.avatar} tone={rate >= 85 ? "purple" : "orange"} />
                      <span className="class-section-name">
                        <strong>{displayName(row.studentId, row.name)} · {row.level}</strong>
                        <small>{t("results.className", { name: oversight ? classNameWithoutSchool(state, row.className) : row.className })}</small>
                      </span>
                      <span className="class-section-progress">
                        <ProgressBar value={rate} tone={status === "weak" ? "orange" : "mint"} />
                        <small>{t("results.itemProgress", { done: row.doneCount, total: row.total, rate: Math.round(rate) })}</small>
                      </span>
                      <span className="class-section-score">
                        <strong>{row.minutes ? `${row.minutes}′` : "--"}</strong>
                        <small>{t("results.totalTime")}</small>
                      </span>
                      <Badge tone={meta.tone}>{t(meta.labelKey)}</Badge>
                      <ChevronRight size={16} className="class-section-arrow" />
                    </button>
                  );
                })}
                {studentRows.length === 0 && (
                  <EmptyState title={t("results.noStudentsTitle")} description={t("results.noStudentsDesc")} />
                )}
                </div>
              </PmNote>
            </Card>
          )}
        </div>
      </div>

      <Modal
        open={Boolean(drilldown)}
        title={drilldown
          ? drilldown.kind === "interaction"
            ? t("results.heatmapDrillTitle", { title: drilldown.title })
            : t("results.drillTitle", { title: drilldown.title, action: drilldownAction })
          : ""}
        onClose={() => setDrilldown(null)}
        width="820px"
        footer={
          <div className="modal-footer-split">
            <span>
              {drilldown
                ? t("results.drillFooter", {
                    action: drilldownAction,
                    done: drilldown.doneCount,
                    total: drilldown.total,
                    rate: Math.round(drilldown.rate),
                    minutes: drilldown.averageMinutes || "--"
                  })
                : ""}
            </span>
          </div>
        }
      >
        {drilldown && (
          <>
            <p className="muted-copy">
              {t("results.drillDescription", {
                kind: drilldown.kind === "interaction" ? t("results.kindInteraction") : t("results.kindMaterial"),
                detail: detailText(drilldown.kind, drilldown.detail),
                action: drilldownAction
              })}
            </p>

            <div className="class-drill-metrics">
              {drilldown.kind === "interaction" ? (
                <>
                  <div><strong>{drilldown.doneCount}/{drilldown.total}</strong><small>{t("results.metricAnswered")}</small></div>
                  {!teacherAccuracy && <div><strong>{drilldown.averageScore ?? "--"}</strong><small>{t("results.metricAverageScore")}</small></div>}
                  <div><strong>{drilldown.correctRate === null || drilldown.correctRate === undefined ? "--" : `${drilldown.correctRate}%`}</strong><small>{t("results.metricCorrectRate")}</small></div>
                  <div><strong>{drilldown.averageMinutes || "--"}</strong><small>{t("results.metricMinutes")}</small></div>
                </>
              ) : (
                <>
                  <div><strong>{drilldown.doneCount}/{drilldown.total}</strong><small>{t("results.metricReached", { action: drilldownAction })}</small></div>
                  <div><strong>{Math.round(drilldown.rate)}%</strong><small>{t("results.metricReach")}</small></div>
                  <div><strong>{drilldown.averageMinutes || "--"}</strong><small>{t("results.metricMinutes")}</small></div>
                  <div><strong>{drilldown.students.filter((student) => !student.done).length}</strong><small>{t("results.metricMissing", { action: drilldownAction })}</small></div>
                </>
              )}
            </div>

            {drilldown.kind === "interaction" && (drilldown.questions?.length ?? 0) > 0 && (
              <div className="modal-section question-accuracy-section">
                <div className="roster-modal-section-head">
                  <div>
                    <h4>{t("results.questionAccuracyTitle")}</h4>
                    <p className="muted-copy">{t("results.questionAccuracyHint")}</p>
                  </div>
                </div>
                <div className="question-accuracy-list">
                  {(drilldown.questions ?? []).map((question) => {
                    const stats = questionAccuracy(drilldown.students, question.id);
                    return (
                      <article className="question-accuracy-row" key={question.id}>
                        <span className="question-accuracy-label">{question.label}</span>
                        <div className="question-accuracy-main">
                          <strong>{question.prompt}</strong>
                          <span className={`question-accuracy-bar ${!question.scorable ? "is-unscored" : ""}`}>
                            <i style={{ width: `${question.scorable ? stats.rate ?? 0 : 0}%` }} />
                          </span>
                        </div>
                        <span className="question-accuracy-value">
                          <strong>{question.scorable ? (stats.rate === null ? "--" : `${stats.rate}%`) : "—"}</strong>
                          <small>
                            {question.scorable
                              ? t("results.questionAccuracyValue", { correct: stats.correct, total: stats.total })
                              : t("results.questionUnscored")}
                          </small>
                        </span>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="modal-section">
              <div className="roster-modal-section-head">
                <h4>{t("results.drillDetailTitle")}</h4>
              </div>
              <div className="class-drill-list">
                {[...drilldown.students]
                  .sort((a, b) => Number(b.done) - Number(a.done) || a.minutes - b.minutes)
                  .map((student) => (
                    <article className={`class-drill-row ${student.done ? "is-done" : "is-missing"}`} key={student.studentId}>
                      <Avatar label={student.avatar} tone={student.done ? "purple" : "neutral"} />
                      <div>
                        <strong>{displayName(student.studentId, student.name)} · {student.level}</strong>
                        <small>{t("results.className", { name: oversight ? classNameWithoutSchool(state, student.className) : student.className })}</small>
                      </div>
                      <span className="class-drill-figures">
                        {student.done ? (
                          <>
                            <b>{t("results.drillMinutes", { minutes: student.minutes })}</b>
                            <small>{formatDateTime(student.completedAt, state.ui.timeZone, state.ui.language)} {drilldownAction}</small>
                          </>
                        ) : (
                          <>
                            <b>{t("results.itemMissing", { action: drilldownAction })}</b>
                            <small>{t("results.drillNoRecord")}</small>
                          </>
                        )}
                      </span>
                    </article>
                  ))}
                {drilldown.students.length === 0 && <p className="muted-copy">{t("results.drillNoStudents")}</p>}
              </div>
            </div>
          </>
        )}
      </Modal>

      <Modal
        open={Boolean(studentDetail)}
        title={studentDetail ? t("results.studentDetailTitle", { name: displayName(studentDetail.studentId, studentDetail.name) }) : ""}
        onClose={() => setStudentDetail(null)}
        width="880px"
        footer={
          <div className="modal-footer-split">
            <span>
              {studentDetail
                ? t("results.studentDetailFooter", {
                    done: studentDetail.doneCount,
                    total: studentDetail.total,
                    minutes: studentDetail.minutes || 0,
                    last: studentDetail.lastAt
                      ? t("results.studentDetailLast", { time: formatDateTime(studentDetail.lastAt, state.ui.timeZone, state.ui.language) })
                      : ""
                  })
                : ""}
            </span>
          </div>
        }
      >
        {studentDetail && (
          <>
            <div className="class-drill-metrics">
              <div><strong>{studentDetail.doneCount}/{studentDetail.total}</strong><small>{t("results.metricDone")}</small></div>
              <div><strong>{Math.round((studentDetail.doneCount / (studentDetail.total || 1)) * 100)}%</strong><small>{t("results.metricRate")}</small></div>
              <div><strong>{studentDetail.minutes}</strong><small>{t("results.metricMinutesTotal")}</small></div>
              <div><strong>{studentDetail.total - studentDetail.doneCount}</strong><small>{t("results.metricIncomplete")}</small></div>
            </div>

            <div className="modal-section">
              <div className="roster-modal-section-head">
                <h4>
                  {t("results.studentHeading", {
                    name: displayName(studentDetail.studentId, studentDetail.name),
                    level: studentDetail.level,
                    className: oversight ? classNameWithoutSchool(state, studentDetail.className) : studentDetail.className
                  })}
                </h4>
              </div>
              <div className="class-drill-list">
                {studentDetail.items.map((item) => (
                  <article className={`class-drill-row ${item.done ? "is-done" : "is-missing"}`} key={`${item.kind}-${item.id}`}>
                    <span className={`phase-badge phase-${item.phase}`}>{phaseLabel(item.phase)}</span>
                    <div>
                      <strong>{item.title}</strong>
                      <small>
                        <i className={`content-kind kind-${item.kind}`}>{item.kind === "interaction" ? t("results.kindInteraction") : t("results.kindMaterial")}</i>
                        {detailText(item.kind, item.detail)}
                        {item.sessionStartAt ? ` · ${formatDateTime(item.sessionStartAt, state.ui.timeZone, state.ui.language)}` : ""}
                      </small>
                    </div>
                    <span className="class-drill-figures">
                      {item.done ? (
                        <>
                          <b>{t("results.itemDone", { action: actionText(item.actionLabel), minutes: item.minutes })}</b>
                          <small>{formatDateTime(item.completedAt, state.ui.timeZone, state.ui.language)}</small>
                        </>
                      ) : (
                        <>
                          <b>{t("results.itemMissing", { action: actionText(item.actionLabel) })}</b>
                          <small>{t("results.drillNoRecord")}</small>
                        </>
                      )}
                    </span>
                  </article>
                ))}
              </div>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}

export function TeacherResults() {
  const state = usePlatformStore((store) => store.state);
  const user = currentUser(state);
  const sessions = useMemo(() => getTeacherSessions(state, user.id), [state, user.id]);
  return <ResultsWorkspace state={state} sessions={sessions} variant="teacher" teacherId={user.id} />;
}

export function AcademicResults() {
  const rawState = usePlatformStore((store) => store.state);
  const user = currentUser(rawState);
  const schoolId = getAcademicSchoolId(rawState, user);
  const state = useMemo(() => workspaceState(rawState, schoolId), [rawState, schoolId]);
  const sessions = useMemo(
    () => state.sessions.filter((session) => session.status === "published"),
    [state.sessions]
  );
  return (
    <ResultsWorkspace
      state={state}
      sessions={sessions}
      variant="academic"
      schoolName={state.schools[0]?.name}
      schoolId={schoolId}
    />
  );
}

export function OperatorResults() {
  const rawState = usePlatformStore((store) => store.state);
  const { schools, selectedSchoolId, selectedSchool, selectSchool } = useOperatorSchoolScope(rawState);
  const state = useMemo(() => workspaceState(rawState, selectedSchoolId), [rawState, selectedSchoolId]);
  const sessions = useMemo(
    () => state.sessions.filter((session) => session.status === "published"),
    [state.sessions]
  );

  if (!selectedSchoolId) {
    return (
      <>
        <PageHeader
          eyebrow="Class performance"
          title="课堂表现"
          description="运营端暂无可查看的学校。"
        />
        <EmptyState title="暂无可用学校" description="请先在学校与教职工中创建或启用学校。" />
      </>
    );
  }

  return (
    <ResultsWorkspace
      key={selectedSchoolId}
      state={state}
      sessions={sessions}
      variant="operator"
      schoolName={selectedSchool?.name}
      schoolId={selectedSchoolId}
      schoolControl={
        <OperatorSchoolSelect
          className="results-scope-select"
          schools={schools}
          schoolId={selectedSchoolId}
          onChange={selectSchool}
        />
      }
    />
  );
}
