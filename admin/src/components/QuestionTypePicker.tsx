import type { InteractionType } from "../domain/types";
import { INTERACTION_TYPE_OPTIONS } from "./InteractionEditor";
import { Button } from "./ui";

export const QUESTION_TYPE_GROUPS: Array<{ label: string; types: InteractionType[] }> = [
  { label: "基础题型", types: ["choice", "picture", "match", "picture-match", "memory", "order", "fill", "poll"] },
  { label: "句子与练习", types: ["situation", "dialogue", "pinyin-match", "category", "word-build", "correction", "listening"] },
  { label: "口语表达", types: ["read-aloud", "picture-talk", "open-qa"] }
];

export function QuestionTypePicker({
  onPick,
  onCancel
}: {
  onPick: (type: InteractionType) => void;
  onCancel: () => void;
}) {
  return (
    <div className="design-question-type-picker">
      <div className="design-question-type-picker-head">
        <p>选一种题型开始编辑</p>
        <Button size="sm" variant="ghost" onClick={onCancel}>取消</Button>
      </div>
      {QUESTION_TYPE_GROUPS.map((group) => (
        <section className="design-question-type-group" key={group.label}>
          <h3>{group.label}</h3>
          <div className="design-question-type-grid">
            {group.types.map((type) => {
              const option = INTERACTION_TYPE_OPTIONS.find((item) => item.type === type);
              if (!option) return null;
              return (
                <button type="button" className="design-question-type-card" key={type} onClick={() => onPick(type)}>
                  <strong>{option.label}</strong>
                  <span>{option.hint}</span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
