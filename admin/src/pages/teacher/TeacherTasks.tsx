import { useState, type ReactNode } from "react";
import { isMatch } from "date-fns";
import { ArrowLeft, Filter, GraduationCap, Plus, Save, Search, Send, UsersRound, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Badge, Button, Card, EmptyState, Field, PageHeader, Select, Tabs, TextInput } from "../../components/ui";
import type { AssessmentCategory, GradeAssessment, PlatformState, TaskSection } from "../../domain/types";
import { currentUser, getSchoolTimeZone } from "../../lib/domain";
import { timeZoneLabel } from "../../lib/format";
import { dateInputInTimeZone } from "../../lib/gradeAnalytics";
import { platform } from "../../lib/platform";
import { demoTaskSections, taskContentOptions } from "../../lib/taskContent";
import { usePlatformStore } from "../../store/usePlatformStore";
import { TaskInteractionWorkspace } from "./TaskInteractionWorkspace";

type TaskStatus = "draft" | "active" | "closed";
type TaskTab = TaskStatus | "all";
const tabs: TaskTab[] = ["active", "closed", "draft", "all"];

function taskStatus(task: GradeAssessment, timeZone: string): TaskStatus {
  if (task.status === "draft") return "draft";
  const today = dateInputInTimeZone(new Date(), timeZone);
  return task.assignment?.dueDate && task.assignment.dueDate >= today ? "active" : "closed";
}

function taskSections(task: GradeAssessment | undefined, translate: (key: string) => string) {
  const legacyContent = task?.id === "assessment-homework-8b-1" ? "greeting"
    : task?.id === "assessment-exam-8b-1" ? "mockOne" : "";
  return task?.assignment?.sections ?? demoTaskSections(task?.assignment?.contentId ?? legacyContent, translate);
}

function TaskCard({ title, category, date, assessmentDate, status, state, classId, progress, actions }: {
  title: string;
  category: AssessmentCategory;
  date?: string;
  assessmentDate?: string;
  status: TaskStatus;
  state: PlatformState;
  classId: string;
  progress?: string;
  actions?: ReactNode;
}) {
  const { t } = useTranslation();
  const group = state.classes.find((item) => item.id === classId);
  const zone = getSchoolTimeZone(state, group?.schoolId ?? "");
  const displayDate = date && isMatch(date, "yyyy-MM-dd") ? date : assessmentDate;
  return (
    <article className={`class-session-card operator-session-card teacher-task-card is-${category}${actions ? "" : " is-summary"}`}>
      <span className="session-color" aria-hidden="true" />
      <div className="operator-session-main">
        <div className="operator-session-time">
          <span className="operator-session-zone">{timeZoneLabel(zone)}</span>
          <span className="operator-session-date">{t(assessmentDate && !date ? "teacherTasks.assessmentDate" : "teacherTasks.dueDate")}</span>
          <strong>{displayDate ? <time dateTime={displayDate}>{displayDate.replaceAll("-", "/")}</time> : "—"}</strong>
        </div>
        <div className="operator-session-copy">
          <div className="operator-session-primary">
            <div className="operator-session-heading">
              <div className="teacher-task-heading">
                <h3>{title}</h3>
                <span className={`nav-session-type is-${category}`}>{t(`teacherTasks.${category}`)}</span>
              </div>
              <Badge tone={status === "active" ? "blue" : status === "draft" ? "orange" : "neutral"} className="operator-session-status">
                {t(`teacherTasks.${status}`)}
              </Badge>
            </div>
            <p className="operator-session-class"><GraduationCap size={14} /> {group?.name ?? t("teacherTasks.chooseClass")}</p>
          </div>
          {progress && (
            <div className="operator-session-meta teacher-task-progress">
              <span><UsersRound size={15} /> {t("teacherTasks.graded")} <strong>{progress}</strong></span>
            </div>
          )}
        </div>
      </div>
      {actions && <div className="session-actions operator-session-actions">{actions}</div>}
    </article>
  );
}

export function TeacherTasks() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const state = usePlatformStore((store) => store.state);
  const user = currentUser(state);
  const classes = state.classes.filter((item) => item.teacherId === user.id);
  const tasks = state.assessments.filter((item) => item.teacherId === user.id && item.status !== "archived")
    .map((item) => ({ item, status: taskStatus(item, getSchoolTimeZone(state, item.schoolId)) }));
  const [tab, setTab] = useState<TaskTab>(() => tasks.some(({ status }) => status === "active") ? "active" : "all");
  const [query, setQuery] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [category, setCategory] = useState<"" | AssessmentCategory>("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterCount = Number(Boolean(classFilter)) + Number(Boolean(category));
  const keyword = query.trim().toLowerCase();
  const matching = tasks.filter(({ item }) => {
    if (category && item.category !== category) return false;
    if (classFilter && item.classId !== classFilter) return false;
    const group = classes.find((entry) => entry.id === item.classId);
    const content = taskSections(item, t).map((section) => section.title).join(" ");
    return `${item.title} ${group?.name ?? ""} ${content}`.toLowerCase().includes(keyword);
  });
  const visible = matching.filter(({ status }) => tab === "all" || tab === status)
    .sort((a, b) => tab === "active"
      ? (a.item.assignment?.dueDate ?? "").localeCompare(b.item.assignment?.dueDate ?? "")
      : b.item.assessedAt.localeCompare(a.item.assessedAt));

  return (
    <div className="teacher-tasks">
      <PageHeader
        title={t("nav.tasks")}
        actions={<Button onClick={() => navigate("/teacher/tasks/new")}><Plus size={17} />{t("teacherTasks.publish")}</Button>}
      />
      <Card className="operator-schedule-filter-card">
        <div className="operator-schedule-filter-top">
          <div className="search-box">
            <Search size={17} aria-hidden="true" />
            <TextInput aria-label={t("teacherTasks.search")} placeholder={t("teacherTasks.search")} value={query} onChange={(event) => setQuery(event.target.value)} />
            {query && <button type="button" className="operator-schedule-search-clear" aria-label={t("teacherTasks.clearSearch")} onClick={() => setQuery("")}><X size={14} /></button>}
          </div>
          <Button variant="secondary" className={`operator-schedule-filter-toggle${filterCount ? " is-active" : ""}`} aria-expanded={filtersOpen} aria-controls="teacher-task-filters" onClick={() => setFiltersOpen(!filtersOpen)}>
            <Filter size={16} /> {t("teacherTasks.filter")}
            {filterCount > 0 && <span className="operator-schedule-filter-count">{filterCount}</span>}
          </Button>
        </div>
        {filtersOpen && (
          <div className="teacher-task-filters" id="teacher-task-filters">
            <Select aria-label={t("teacherTasks.class")} value={classFilter} onChange={(event) => setClassFilter(event.target.value)}>
              <option value="">{t("teacherTasks.allClasses")}</option>
              {classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </Select>
            <Select aria-label={t("teacherTasks.category")} value={category} onChange={(event) => setCategory(event.target.value as typeof category)}>
              <option value="">{t("teacherTasks.allTypes")}</option>
              <option value="homework">{t("teacherTasks.homework")}</option>
              <option value="exam">{t("teacherTasks.exam")}</option>
            </Select>
          </div>
        )}
      </Card>
      <div className="section-heading-row schedule-time-tabs">
        <Tabs<TaskTab> value={tab} onChange={setTab} items={tabs.map((value) => ({
          value,
          label: t(`teacherTasks.${value}`),
          count: matching.filter(({ status }) => value === "all" || value === status).length
        }))} />
      </div>
      <div className="session-list teacher-session-list">
        {visible.map(({ item, status }) => {
          const graded = new Set(state.assessmentScores.filter((score) =>
            score.assessmentId === item.id && score.status === "graded" && item.rosterStudentIds.includes(score.studentId)
          ).map((score) => score.studentId)).size;
          return (
            <TaskCard key={item.id} title={item.title} category={item.category} state={state} classId={item.classId}
              status={status} date={item.assignment?.dueDate}
              assessmentDate={!item.assignment && item.status === "published" ? dateInputInTimeZone(new Date(item.assessedAt), getSchoolTimeZone(state, item.schoolId)) : undefined}
              progress={status === "draft" ? undefined : `${graded} / ${item.rosterStudentIds.length}`}
              actions={
                <>
                  <Link className={`button button-sm ${status === "draft" ? "button-primary" : "button-secondary"}`} to={`/teacher/tasks/${item.id}`}>
                    {t(status === "draft" ? "teacherTasks.editContent" : "teacherTasks.viewContent")}
                  </Link>
                  {status !== "draft" && <Link className="button button-sm button-secondary" to={`/teacher/results?assessmentId=${encodeURIComponent(item.id)}`}>{t("teacherTasks.viewResult")}</Link>}
                </>
              }
            />
          );
        })}
        {visible.length === 0 && <EmptyState title={t("teacherTasks.empty")} />}
      </div>
    </div>
  );
}

export function TeacherTaskDetail() {
  const { taskId } = useParams();
  const { t } = useTranslation();
  const state = usePlatformStore((store) => store.state);
  const user = currentUser(state);
  const task = state.assessments.find((item) => item.id === taskId && item.teacherId === user.id && item.status !== "archived");
  const valid = taskId === "new" || task;
  return (
    <div className="teacher-task-detail">
      <Link className="button button-sm button-secondary" to="/teacher/tasks"><ArrowLeft size={15} /> {t("teacherTasks.back")}</Link>
      {valid ? <TaskWorkspace key={`${user.id}-${taskId}`} task={task} state={state} /> : <EmptyState title={t("teacherTasks.notFound")} />}
    </div>
  );
}

function TaskWorkspace({ task, state }: { task?: GradeAssessment; state: PlatformState }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const run = usePlatformStore((store) => store.run);
  const showToast = usePlatformStore((store) => store.showToast);
  const user = currentUser(state);
  const [title, setTitle] = useState(task?.title ?? "");
  const [category, setCategory] = useState<AssessmentCategory>(task?.category ?? "homework");
  const [classId, setClassId] = useState(task?.classId ?? "");
  const group = state.classes.find((item) => item.id === classId);
  const zone = getSchoolTimeZone(state, group?.schoolId ?? "");
  const today = dateInputInTimeZone(new Date(), zone);
  const [dueDate, setDueDate] = useState(() => {
    if (task) return task.assignment?.dueDate ?? "";
    const nextWeek = new Date(`${today}T00:00:00Z`);
    nextWeek.setUTCDate(nextWeek.getUTCDate() + 7);
    return nextWeek.toISOString().slice(0, 10);
  });
  const [contentId, setContentId] = useState(task?.assignment?.contentId || (!task || (task.status === "draft" && task.category === "homework") ? "custom" : ""));
  const [sections, setSections] = useState(() => taskSections(task, t));
  const [customSections, setCustomSections] = useState<TaskSection[]>([]);
  const [saveRevision, setSaveRevision] = useState(0);
  const writable = !task || task.status === "draft";
  const custom = contentId === "custom";
  const classes = state.classes.filter((item) => item.teacherId === user.id && item.status === "active");
  const hasRoster = state.classEnrollments.some((item) => item.status === "active" && item.classId === classId);
  const canSave = Boolean(title.trim() && classes.some((item) => item.id === classId)
    && /^\d{4}-\d{2}-\d{2}$/.test(dueDate) && isMatch(dueDate, "yyyy-MM-dd"));
  const questions = sections.flatMap((entry) => entry.items);
  const canPublish = canSave && dueDate >= today && hasRoster && questions.length > 0 && questions.every((item) => item.prompt.trim());
  const status = task ? taskStatus(task, zone) : "draft";

  function chooseContent(id: string) {
    if (custom) setCustomSections(sections);
    setContentId(id);
    setSections(id === "custom" ? customSections : demoTaskSections(id, t));
  }

  function save(publish: boolean, nextSections: TaskSection[] = sections, message?: string) {
    if (publish ? !canPublish : !canSave) return false;
    const result = run(() => platform.saveTeacherTask({
      assessmentId: task?.id, classId, title, category, assignment: { contentId, dueDate, sections: nextSections }, publish
    }), message ?? t(publish ? "teacherTasks.publishSuccess" : "teacherTasks.draftSaved"));
    if (result.ok && result.data) {
      setSaveRevision((revision) => revision + 1);
      if (result.data.id !== task?.id) navigate(`/teacher/tasks/${result.data.id}`, { replace: true });
    }
    return result.ok;
  }

  const contentPicker = writable && (
    <Field label={t("teacherTasks.content")}>
      <Select value={contentId} onChange={(event) => chooseContent(event.target.value)}>
        {category === "homework"
          ? <option value="custom">{t("teacherTasks.custom")}</option>
          : <option value="">{t("teacherTasks.chooseContent")}</option>}
        <optgroup label={t("teacherTasks.demo")}>
          {taskContentOptions[category].map((id) => <option key={id} value={id}>{t(`teacherTasks.${id}`)}</option>)}
        </optgroup>
      </Select>
    </Field>
  );

  return (
    <>
      <TaskCard title={title.trim() || t("teacherTasks.publish")} category={category} state={state} classId={classId}
        date={dueDate} status={status}
        assessmentDate={task?.status === "published" && !task.assignment ? dateInputInTimeZone(new Date(task.assessedAt), zone) : undefined} />
      <Card className="teacher-task-settings">
        {writable ? (
          <div className="teacher-task-fields">
            <Field label={t("teacherTasks.task")}><TextInput value={title} onChange={(event) => setTitle(event.target.value)} /></Field>
            <Field label={t("teacherTasks.category")}>
              <Select value={category} onChange={(event) => {
                const next = event.target.value as AssessmentCategory;
                setCategory(next);
                chooseContent(next === "homework" ? "custom" : "");
              }}>
                <option value="homework">{t("teacherTasks.homework")}</option>
                <option value="exam">{t("teacherTasks.exam")}</option>
              </Select>
            </Field>
            <Field label={t("teacherTasks.class")}>
              <Select value={classId} onChange={(event) => setClassId(event.target.value)}>
                <option value="">{t("teacherTasks.chooseClass")}</option>
                {classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </Select>
            </Field>
            <Field label={t("teacherTasks.dueDate")}>
              <TextInput value={dueDate} placeholder="YYYY-MM-DD" maxLength={10} onChange={(event) => setDueDate(event.target.value)} />
            </Field>
          </div>
        ) : <Badge tone="neutral">{t("teacherTasks.readOnly")}</Badge>}
        <div className="teacher-task-settings-actions">
          {writable ? <>
            <Button variant="secondary" disabled={!canSave} onClick={() => save(false)}><Save size={16} />{t("teacherTasks.saveDraft")}</Button>
            <Button disabled={!canPublish} onClick={() => save(true)}><Send size={16} />{t("teacherTasks.confirm")}</Button>
          </> : <Link className="button button-primary button-md" to={`/teacher/results?assessmentId=${encodeURIComponent(task.id)}`}>{t("teacherTasks.viewResult")}</Link>}
        </div>
      </Card>

      <TaskInteractionWorkspace
        key={contentId}
        state={state}
        sections={sections}
        onChange={setSections}
        contentPicker={contentPicker}
        readOnly={!writable || !custom}
        saveRevision={saveRevision}
        onSaveQuestion={(nextSections) => {
          if (canSave) return save(false, nextSections, t("teacherTasks.questionSaved"));
          showToast(t("teacherTasks.questionApplied"));
          return true;
        }}
      />
    </>
  );
}
