import { useEffect, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Eye, Layers3, LibraryBig, Plus, Save, Shapes, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { changeInteractionItemType, createInteractionItem, InteractionEditor, INTERACTION_TYPE_OPTIONS } from "../../components/InteractionEditor";
import { StudentPhonePreview } from "../../components/InteractionPlayer";
import { QUESTION_TYPE_GROUPS, QuestionTypePicker } from "../../components/QuestionTypePicker";
import { Badge, Button, Card, Field, Modal, Select } from "../../components/ui";
import type { InteractionItem, InteractionType, PlatformState, TaskSection } from "../../domain/types";
import { currentUser, getCurrentInteractionVersion } from "../../lib/domain";
import { interactionTypeLabel, interactionTypeShortLabel } from "../../lib/interactionTypes";
import { platform } from "../../lib/platform";
import { usePlatformStore } from "../../store/usePlatformStore";

function move<T>(entries: T[], index: number, offset: number) {
  const target = index + offset;
  if (target < 0 || target >= entries.length) return entries;
  const next = [...entries];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function TaskInteractionWorkspace({
  state, sections, onChange, onSaveQuestion, contentPicker, readOnly, saveRevision
}: {
  state: PlatformState;
  sections: TaskSection[];
  onChange: (sections: TaskSection[]) => void;
  onSaveQuestion: (sections: TaskSection[]) => boolean;
  contentPicker?: ReactNode;
  readOnly: boolean;
  saveRevision: number;
}) {
  const { t } = useTranslation();
  const run = usePlatformStore((store) => store.run);
  const [roundId, setRoundId] = useState("");
  const [itemId, setItemId] = useState("");
  const [adding, setAdding] = useState(false);
  const isAdding = !readOnly && adding;
  const [typeOpen, setTypeOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryId, setLibraryId] = useState("");
  const [dirtyItems, setDirtyItems] = useState<string[]>([]);
  useEffect(() => { setDirtyItems([]); }, [saveRevision]);
  const round = sections.find((entry) => entry.id === roundId) ?? sections[0];
  const item = round?.items.find((entry) => entry.id === itemId) ?? round?.items[0];
  const itemIndex = item ? round.items.indexOf(item) : -1;
  const dirty = Boolean(item && dirtyItems.includes(item.id));
  const library = state.interactionSets.filter((entry) => entry.scope === "library" && !entry.deletedAt)
    .flatMap((entry) => {
      const items = getCurrentInteractionVersion(state, entry)?.items;
      return items?.length ? [{ id: entry.id, title: entry.title, items }] : [];
    });

  function selectRound(id: string, questionId = "") {
    setRoundId(id);
    setItemId(questionId);
    setAdding(false);
    setTypeOpen(false);
  }

  function updateRound(id: string, patch: Partial<TaskSection>) {
    onChange(sections.map((entry) => entry.id === id ? { ...entry, ...patch } : entry));
  }

  function appendRound(title: string, items: InteractionItem[] = []) {
    const id = crypto.randomUUID();
    const copy = items.map((entry) => ({ ...structuredClone(entry), id: crypto.randomUUID() }));
    onChange([...sections, { id, title, items: copy }]);
    selectRound(id);
  }

  function newRound() {
    let number = sections.length + 1;
    while (sections.some((entry) => entry.title === `互动轮次 ${number}`)) number += 1;
    appendRound(`互动轮次 ${number}`);
  }

  function addQuestion(type: InteractionType) {
    if (!round) return;
    const question = createInteractionItem(type);
    updateRound(round.id, { items: [...round.items, question] });
    selectRound(round.id, question.id);
    setDirtyItems((current) => [...current, question.id]);
  }

  function updateQuestion(question: InteractionItem) {
    if (!round || !item) return;
    updateRound(round.id, { items: round.items.map((entry) => entry.id === item.id ? question : entry) });
    setDirtyItems((current) => current.includes(question.id) ? current : [...current, question.id]);
  }

  function saveQuestion() {
    if (!item || !item.prompt.trim()) return;
    if (onSaveQuestion(sections)) setDirtyItems([]);
  }

  function saveRoundToLibrary(entry: TaskSection) {
    run(() => platform.saveInteractionSet({
      lessonId: "",
      scope: "library",
      title: entry.title.trim() || "未命名互动",
      phase: "live",
      items: entry.items,
      actorId: currentUser(state).id
    }), "已另存到互动库");
  }

  return (
    <div className="design-workspace teacher-task-workspace">
      <Card className="design-workspace-column design-rounds-column">
        <div className="design-panel-head design-panel-head-stacked">
          <div className="design-panel-heading-row">
            <div><span className="eyebrow">Rounds</span><h2>互动轮次</h2></div>
            {!readOnly && (
              <div className="design-panel-actions">
                <Button size="sm" variant="secondary" onClick={() => { setLibraryId(""); setLibraryOpen(true); }}><LibraryBig size={15} /> 添加已有互动</Button>
                <Button size="sm" onClick={newRound}><Layers3 size={15} /> 新建互动轮次</Button>
              </div>
            )}
          </div>
          {contentPicker}
        </div>
        <div className="design-round-list">
          {sections.map((entry, index) => {
            const selected = round?.id === entry.id;
            return (
              <article className={`design-round-card${selected ? " is-selected" : ""}`} key={entry.id}>
                <div className="design-round-top">
                  {readOnly ? (
                    <button type="button" className="design-round-main design-round-select" aria-pressed={selected} onClick={() => selectRound(entry.id)}>
                      <span className="design-round-index">#{index + 1}</span>
                      <strong className="design-round-title-static" title={entry.title}>{entry.title}</strong>
                    </button>
                  ) : (
                    <div className="design-round-main">
                      <button type="button" className="design-round-select" aria-pressed={selected} aria-label={`选择第 ${index + 1} 轮：${entry.title}`} onClick={() => selectRound(entry.id)}>
                        <span className="design-round-index">#{index + 1}</span>
                      </button>
                      <input className="design-round-title-input" aria-label={`轮次名称 ${index + 1}`} value={entry.title}
                        onFocus={() => { if (!selected) selectRound(entry.id); }}
                        onChange={(event) => updateRound(entry.id, { title: event.target.value })} />
                    </div>
                  )}
                  {!readOnly && (
                    <div className="design-round-actions">
                      <Button size="icon" variant="ghost" aria-label={`上移轮次 ${entry.title}`} title="上移轮次" disabled={index === 0} onClick={() => onChange(move(sections, index, -1))}><ArrowUp size={14} /></Button>
                      <Button size="icon" variant="ghost" aria-label={`下移轮次 ${entry.title}`} title="下移轮次" disabled={index === sections.length - 1} onClick={() => onChange(move(sections, index, 1))}><ArrowDown size={14} /></Button>
                      <Button size="icon" variant="ghost" aria-label={`另存到互动库 ${entry.title}`} title="另存到互动库" disabled={!entry.items.length} onClick={() => saveRoundToLibrary(entry)}><Save size={14} /></Button>
                      <Button size="icon" variant="ghost" className="danger-ghost" aria-label={`删除轮次 ${entry.title}`} title="删除轮次" onClick={() => {
                        onChange(sections.filter((candidate) => candidate.id !== entry.id));
                        if (selected) selectRound("");
                      }}><Trash2 size={14} /></Button>
                    </div>
                  )}
                </div>
                <div className="design-round-question-list">
                  {entry.items.map((question, index) => {
                    const selectedItem = selected && item?.id === question.id && !isAdding;
                    return (
                      <div className={`design-round-question-row${selectedItem ? " is-selected" : ""}`} key={question.id}>
                        <button type="button" className="design-round-question-main" aria-pressed={selectedItem} onClick={() => selectRound(entry.id, question.id)}>
                          <span className="design-round-question-number">{index + 1}</span>
                          <span className="design-round-question-type">{interactionTypeShortLabel(question.type)}</span>
                          <strong title={question.prompt}>{question.prompt || "未填写题干"}</strong>
                        </button>
                        {!readOnly && (
                          <div className="design-round-question-actions">
                            <button type="button" className="design-row-icon" aria-label={`上移题目 ${question.prompt}`} title="上移" disabled={index === 0} onClick={() => updateRound(entry.id, { items: move(entry.items, index, -1) })}><ArrowUp size={12} /></button>
                            <button type="button" className="design-row-icon" aria-label={`下移题目 ${question.prompt}`} title="下移" disabled={index === entry.items.length - 1} onClick={() => updateRound(entry.id, { items: move(entry.items, index, 1) })}><ArrowDown size={12} /></button>
                            <button type="button" className="design-row-icon is-danger" aria-label={`删除题目 ${question.prompt}`} title="删除" onClick={() => updateRound(entry.id, { items: entry.items.filter(({ id }) => id !== question.id) })}><Trash2 size={12} /></button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {!entry.items.length && !entry.notes?.length && <p className="design-round-question-empty">{t("teacherTasks.noQuestions")}</p>}
                  {!readOnly && <button type="button" className="design-round-add-question" onClick={() => { selectRound(entry.id); setAdding(true); }}><Plus size={13} /> 加题</button>}
                </div>
              </article>
            );
          })}
          {sections.length ? <p className="design-panel-foot">共 {sections.length} 轮</p> : (
            <div className="design-empty design-round-empty">
              <strong>{contentPicker && readOnly ? t("teacherTasks.chooseContent") : "还没有互动轮次"}</strong>
              {!readOnly && <Button variant="soft" size="sm" onClick={newRound}><Layers3 size={15} /> 创建第一个轮次</Button>}
            </div>
          )}
        </div>
      </Card>

      <Card className="design-workspace-column design-editor-column">
        <div className="design-panel-head">
          <div><span className="eyebrow">Question editor</span><h2>{isAdding ? "选择题型" : readOnly ? "题目详情" : "题目编辑"}</h2></div>
          {!isAdding && item && (
            <div className="design-question-editor-actions">
              {readOnly ? <Badge tone="purple">{interactionTypeLabel(item.type)}</Badge> : (
                <div className="design-question-type-menu" onKeyDown={(event) => { if (event.key === "Escape") setTypeOpen(false); }}>
                  <button type="button" className="design-question-type-trigger" aria-label="更换题型" aria-expanded={typeOpen} onClick={() => setTypeOpen(!typeOpen)}>
                    <Shapes size={14} /><span>{interactionTypeLabel(item.type)}</span><ChevronDown size={13} />
                  </button>
                  {typeOpen && (
                    <div className="design-question-type-popover" aria-label="题型列表">
                      {QUESTION_TYPE_GROUPS.map((group) => (
                        <section className="design-question-type-group" key={group.label}>
                          <span className="design-question-type-group-label">{group.label}</span>
                          <div className="design-question-type-options">
                            {group.types.map((type) => (
                              <button type="button" key={type} className={`design-question-type-option${item.type === type ? " is-selected" : ""}`} onClick={() => {
                                if (item.type !== type) updateQuestion(changeInteractionItemType(item, type));
                                setTypeOpen(false);
                              }}>{INTERACTION_TYPE_OPTIONS.find((entry) => entry.type === type)?.label ?? interactionTypeLabel(type)}</button>
                            ))}
                          </div>
                        </section>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <Button size="sm" variant="secondary" onClick={() => setPreviewOpen(true)}><Eye size={14} /> 预览</Button>
              {!readOnly && <Button size="sm" disabled={!item.prompt.trim()} onClick={saveQuestion}><Save size={14} /> 保存本题</Button>}
            </div>
          )}
        </div>
        {round && <div className="design-editor-round"><span className="design-round-index">#{sections.indexOf(round) + 1}</span><span><strong>{round.title || "未命名互动"}</strong></span></div>}
        {readOnly && item ? (
          <div className="design-question-detail">
            <div className="design-question-detail-head">
              <Badge tone="purple">{interactionTypeLabel(item.type)}</Badge>
              <span>第 {itemIndex + 1} 题</span>
            </div>
            <strong>{item.prompt || "未填写题干"}</strong>
            <p className={item.explanation ? "" : "is-muted"}>
              <span>解析</span>
              {item.explanation || "还没有填写解析。"}
            </p>
          </div>
        ) : readOnly && round?.notes?.length ? (
          <div className="design-question-detail">
            <ul className="teacher-task-notes">{round.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>
          </div>
        ) : isAdding ? <QuestionTypePicker onPick={addQuestion} onCancel={() => setAdding(false)} /> : item ? (
          <div className="design-question-editor">
            <div className="design-question-editor-meta">
              <span>第 {itemIndex + 1} 题</span>
              {dirty && <span className="design-question-save-state is-dirty">有未保存修改</span>}
            </div>
            <InteractionEditor single items={[item]} activeItemId={item.id} onChange={([next]) => { if (next) updateQuestion(next); }} />
          </div>
        ) : (
          <div className="design-empty design-editor-empty">
            <strong>{round ? t("teacherTasks.noQuestions") : contentPicker && readOnly ? t("teacherTasks.chooseContent") : "先选一个轮次"}</strong>
            {round && !readOnly && <Button variant="soft" size="sm" onClick={() => setAdding(true)}><Plus size={14} /> 加题</Button>}
          </div>
        )}
      </Card>

      <Modal open={libraryOpen && !readOnly} title="添加已有互动" onClose={() => setLibraryOpen(false)}
        footer={<Button disabled={!libraryId} onClick={() => {
          const source = library.find((entry) => entry.id === libraryId);
          if (!source) return;
          appendRound(source.title, source.items);
          setLibraryOpen(false);
        }}><LibraryBig size={15} /> 引入到任务</Button>}>
        <Field label="互动库">
          <Select value={libraryId} onChange={(event) => setLibraryId(event.target.value)}>
            <option value="">{library.length ? "选择互动轮次" : "互动库暂无可引入的轮次"}</option>
            {library.map((entry) => <option key={entry.id} value={entry.id}>{entry.title} · {entry.items.length} 题</option>)}
          </Select>
        </Field>
      </Modal>
      <Modal open={previewOpen && Boolean(item)} title={`学生端预览 · 第 ${itemIndex + 1} 题`} onClose={() => setPreviewOpen(false)} width="520px">
        {item && <StudentPhonePreview key={item.id} items={[item]} onClose={() => setPreviewOpen(false)} />}
      </Modal>
    </div>
  );
}
