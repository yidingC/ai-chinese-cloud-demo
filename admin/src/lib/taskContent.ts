import type { TaskSection } from "../domain/types";

function choice(id: string, prompt: string, choices: string[], answer: number, explanation: string): TaskSection["items"][number] {
  return {
    id, type: "choice", prompt, explanation, multiple: false,
    choices: choices.map((text, index) => ({ id: `${id}-${index}`, text, isCorrect: index === answer }))
  };
}

const greeting = choice("greeting", "第一次见面时，你会说什么？", ["你好！", "再见！", "晚安！", "不用谢！"], 0, "「你好」用于见面时打招呼。");
const introduce = choice("introduce", "别人问「你叫什么名字？」你怎么回答？", ["我很好。", "我叫安妮。", "我七岁。", "我在学校。"], 1, "用「我叫……」介绍自己的名字。");
const numbers = choice("numbers", "「十二」是哪个数字？", ["2", "10", "12", "20"], 2, "十加二是十二。");
const time = choice("time", "08:00 怎么说？", ["六点", "七点", "九点", "八点"], 3, "08:00 是八点整。");
const daily = choice("daily", "早上去学校之前，你通常做什么？", ["睡觉", "吃早饭", "吃晚饭", "放学"], 1, "早上吃的是早饭。");
const school = choice("school", "你每天去哪儿上课？", ["商店", "医院", "学校", "车站"], 2, "「学校」是学生上课的地方。");

export const taskContentOptions = {
  homework: ["greeting", "numbers", "daily"],
  exam: ["mockOne", "mockTwo"]
};

export function demoTaskSections(id: string, translate: (key: string) => string): TaskSection[] {
  const section = (key: string, items: TaskSection["items"], notes?: string[]): TaskSection =>
    ({ id: key, title: translate(`teacherTasks.${key}`), items, notes });
  switch (id) {
    case "greeting":
      return [
        section("vocabulary", [], ["你好 (nǐ hǎo) · Halo", "再见 (zài jiàn) · Sampai jumpa"]),
        section("lessonNotes", [], ["A：你叫什么名字？", "B：我叫安妮。"]),
        section("practice", [greeting, introduce])
      ];
    case "numbers":
      return [
        section("vocabulary", [], ["八 (bā) · delapan", "十二 (shí èr) · dua belas", "点 (diǎn) · pukul"]),
        section("lessonNotes", [], ["A：现在几点？", "B：现在八点。"]),
        section("practice", [numbers, time])
      ];
    case "daily":
      return [
        section("vocabulary", [], ["早饭 (zǎofàn) · sarapan", "学校 (xuéxiào) · sekolah"]),
        section("lessonNotes", [], ["我早上吃早饭，然后去学校。"]),
        section("practice", [daily, school])
      ];
    case "mockOne":
      return [section("paperOne", [numbers, time]), section("paperTwo", [greeting, introduce])];
    case "mockTwo":
      return [section("paperOne", [school, daily]), section("paperTwo", [introduce, time])];
    default:
      return [];
  }
}
