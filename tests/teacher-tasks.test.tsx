import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import App from "../admin/src/App";
import "../admin/src/i18n";
import { platform } from "../admin/src/lib/platform";
import { usePlatformStore } from "../admin/src/store/usePlatformStore";
import { createInteractionItem } from "../admin/src/components/InteractionEditor";

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

it("saves and reopens a task draft, publishes the mock exam, and links to its result", async () => {
  platform.resetDemo();
  platform.setCurrentUser("teacher-berenice");
  usePlatformStore.getState().refresh();
  window.location.hash = "#/teacher/tasks";
  render(<App />);

  expect(await screen.findByRole("heading", { name: "任务布置" })).toBeInTheDocument();
  const scheduleLink = screen.getByRole("link", { name: "我的课表" });
  const taskLink = screen.getByRole("link", { name: "任务布置" });
  const group = scheduleLink.closest(".sidebar-nav-group");
  expect(group).toContainElement(taskLink);

  fireEvent.click(screen.getByRole("button", { name: "布置任务" }));
  const submit = await screen.findByRole("button", { name: "发布" });
  expect(submit).toBeDisabled();
  const taskTitle = "HSK 1 · 模拟试卷一";
  fireEvent.change(screen.getByLabelText("任务名称"), { target: { value: taskTitle } });
  fireEvent.change(screen.getByLabelText("类型"), { target: { value: "exam" } });
  const classOption = screen.getByRole("option", { name: /圣心学校8年级B班/ }) as HTMLOptionElement;
  fireEvent.change(screen.getByLabelText("班级"), { target: { value: classOption.value } });
  fireEvent.change(screen.getByLabelText("HSK 3.0 内容"), { target: { value: "mockOne" } });
  expect(screen.getByRole("button", { name: /「十二」是哪个数字/ })).toHaveAttribute("aria-pressed", "true");
  const dueDateInput = screen.getByLabelText("截止日期") as HTMLInputElement;
  const defaultDueDate = dueDateInput.value;
  fireEvent.change(dueDateInput, { target: { value: "2099-02-30" } });
  expect(submit).toBeDisabled();
  fireEvent.change(dueDateInput, { target: { value: defaultDueDate } });
  expect(submit).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
  const draft = platform.getState().assessments.find((entry) => entry.title === taskTitle);
  expect(draft?.status).toBe("draft");
  expect(draft?.rosterStudentIds).toEqual([]);
  expect(platform.getState().assessmentScores.some((score) => score.assessmentId === draft?.id)).toBe(false);
  fireEvent.click(screen.getByRole("link", { name: "返回任务布置" }));
  fireEvent.click(await screen.findByRole("tab", { name: /^草稿/ }));
  fireEvent.click(screen.getByRole("link", { name: "编辑内容" }));
  expect(await screen.findByRole("button", { name: /「十二」是哪个数字/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "发布" }));
  expect(await screen.findByText("已发布 · 只读")).toBeInTheDocument();
  const state = platform.getState();
  const exam = state.assessments.find((entry) => entry.id === draft?.id);
  expect(exam?.status).toBe("published");
  expect(exam?.assignment).toMatchObject({ contentId: "mockOne", dueDate: defaultDueDate });
  expect(state.assessmentScores.filter((score) => score.assessmentId === exam?.id && score.status === "pending")).toHaveLength(5);

  const rounds = within(screen.getByRole("heading", { name: "互动轮次" }).closest("section")!);
  const details = within(screen.getByRole("heading", { name: "题目详情" }).closest("section")!);
  expect(rounds.getAllByRole("button")).toHaveLength(6);
  expect(details.getByText("十加二是十二。")).toBeInTheDocument();
  const secondPartQuestion = rounds.getByRole("button", { name: /第一次见面时/ });
  fireEvent.click(secondPartQuestion);
  expect(secondPartQuestion).toHaveAttribute("aria-pressed", "true");
  expect(details.getByText("第二部分")).toBeInTheDocument();
  expect(details.getByText("「你好」用于见面时打招呼。")).toBeInTheDocument();
  expect(details.queryByRole("button", { name: "保存本题" })).not.toBeInTheDocument();
  fireEvent.click(details.getByRole("button", { name: "预览" }));
  const preview = screen.getByRole("dialog", { name: /学生端预览/ });
  expect(within(preview).getByText("第一次见面时，你会说什么？")).toBeInTheDocument();
  fireEvent.click(within(preview.querySelector(".modal-header")!).getByRole("button", { name: "关闭" }));

  fireEvent.click(screen.getByRole("link", { name: "返回任务布置" }));
  const card = (await screen.findByRole("heading", { name: taskTitle })).closest("article")!;
  expect(within(card).getByText("0 / 5")).toBeInTheDocument();
  fireEvent.click(within(card).getByRole("link", { name: "查看结果" }));
  expect(await screen.findByRole("heading", { name: taskTitle })).toBeInTheDocument();
  const selectedResult = screen.getByRole("button", { name: /HSK 1 · 模拟试卷一/, pressed: true });
  const resultEntries = within(selectedResult.closest(".analytics-session-list")!).getAllByRole("button");
  expect(resultEntries[0]).toHaveTextContent("课堂");
  expect(resultEntries[0]).not.toBe(selectedResult);
  expect(resultEntries.filter((entry) => entry.textContent?.includes(taskTitle))).toHaveLength(1);
  await waitFor(() => expect(selectedResult).toHaveFocus());
});

it("shows vocabulary and lesson notes alongside HSK practice questions", async () => {
  platform.resetDemo();
  platform.setCurrentUser("teacher-berenice");
  usePlatformStore.getState().refresh();
  window.location.hash = "#/teacher/tasks/new";
  render(<App />);

  fireEvent.change(await screen.findByLabelText("HSK 3.0 内容"), { target: { value: "greeting" } });
  expect(screen.getByText("你好 (nǐ hǎo) · Halo")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /讲解/ }));
  expect(screen.getByText("A：你叫什么名字？")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /第一次见面时/ }));
  expect(screen.getByText("「你好」用于见面时打招呼。")).toBeInTheDocument();
});

it("authors task rounds with the classroom tools and saves a separate copy of imported questions", async () => {
  platform.resetDemo();
  platform.setCurrentUser("teacher-berenice");
  const libraryRound = platform.saveInteractionSet({
    lessonId: "", phase: "live", scope: "library", title: "导入测试轮次",
    items: [{ ...createInteractionItem("choice"), prompt: "互动库原题" }]
  }).data!;
  usePlatformStore.getState().refresh();
  window.location.hash = "#/teacher/tasks/new";
  render(<App />);

  fireEvent.change(await screen.findByLabelText("任务名称"), { target: { value: "轮次练习草稿" } });
  const classOption = screen.getByRole("option", { name: /圣心学校8年级B班/ }) as HTMLOptionElement;
  fireEvent.change(screen.getByLabelText("班级"), { target: { value: classOption.value } });
  const rounds = screen.getByRole("heading", { name: "互动轮次" }).closest("section")!;
  fireEvent.click(within(rounds).getByRole("button", { name: "新建互动轮次" }));
  fireEvent.click(within(rounds).getByRole("button", { name: "加题" }));
  fireEvent.click(screen.getByRole("button", { name: /^单选 \/ 多选/ }));
  fireEvent.change(screen.getByLabelText("题目说明"), { target: { value: "任务自编题目" } });

  fireEvent.click(within(rounds).getByRole("button", { name: "添加已有互动" }));
  const importDialog = within(screen.getByRole("dialog", { name: "添加已有互动" }));
  fireEvent.change(importDialog.getByLabelText("互动库"), { target: { value: libraryRound.set.id } });
  fireEvent.click(importDialog.getByRole("button", { name: "引入到任务" }));
  fireEvent.change(screen.getByLabelText("题目说明"), { target: { value: "任务修改后的题目" } });
  fireEvent.click(screen.getByRole("button", { name: "预览" }));
  const preview = screen.getByRole("dialog", { name: /学生端预览/ });
  expect(preview).toBeInTheDocument();
  fireEvent.click(within(preview.querySelector(".modal-header")!).getByRole("button", { name: "关闭" }));
  fireEvent.click(within(rounds).getByRole("button", { name: "上移轮次 导入测试轮次" }));
  fireEvent.click(screen.getByRole("button", { name: "保存本题" }));

  const state = platform.getState();
  const task = state.assessments.find((entry) => entry.title === "轮次练习草稿");
  expect(task?.status).toBe("draft");
  expect(task?.assignment?.sections?.map(({ items }) => items[0].prompt)).toEqual(["任务修改后的题目", "任务自编题目"]);
  expect(state.interactionVersions.find((entry) => entry.id === libraryRound.version.id)?.items[0].prompt).toBe("互动库原题");
});
