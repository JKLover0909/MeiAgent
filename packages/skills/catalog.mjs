import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { requireThat } from '../protocol/errors.mjs';

const definitions = [
  [
    'word',
    'Soạn văn bản',
    'Write documents',
    '文書作成',
    'Agree on audience, decision and deadline. Use a short heading and lead with the action requested. Keep quoted wording intact. For an existing document use exact replacements, verify them by reading the result and provide the file name.',
  ],
  [
    'sheets',
    'Bảng tính',
    'Spreadsheets',
    '表計算',
    'Inspect headers, row boundaries and units before calculating. Use the spreadsheet tools for every aggregate. Quote the source tab and number of included rows. Separate incompatible units, preserve formula cells and flag missing values.',
  ],
  [
    'slides',
    'Trình chiếu',
    'Presentations',
    'スライド作成',
    'Plan one claim per slide. Pair a short headline with a maximum of four short points or one chart. Add speaker notes for the evidence. Use only supplied figures. End with a clear decision or next step and create a PPTX.',
  ],
  [
    'pdf',
    'Đọc PDF',
    'Read PDFs',
    'PDFの読解',
    'Read the table of contents and relevant page ranges. For scans use page images when available. Retain units and footnotes. Cite each statement with the actual page number and state when a page is illegible.',
  ],
  [
    'reconcile',
    'Đối chiếu số liệu',
    'Reconcile tables',
    '照合',
    'Identify the natural key and verify uniqueness on both sides. Show matched records, duplicates and rows present on only one side. Compare amounts at the same precision. Keep unmatched entries separate from zero.',
  ],
  [
    'variance',
    'Phân tích chênh lệch',
    'Variance analysis',
    '差異分析',
    'Confirm the actual and baseline periods use the same units. Group at the same grain, calculate the absolute delta and divide only by a non-zero baseline. Label causes as hypotheses unless supported by the source.',
  ],
  [
    'minutes',
    'Biên bản họp',
    'Meeting notes',
    '議事録',
    'Convert the meeting record into a purpose, decisions, open questions and an action table. Preserve names as supplied. Leave the owner or due date open if it was not assigned.',
  ],
  [
    'tasks',
    'Quản lý công việc',
    'Task planning',
    'タスク管理',
    'Collect tasks with an outcome and completion criteria. Resolve dependencies. Record a small checklist and update progress as evidence arrives. Keep any unconfirmed task open.',
  ],
  [
    'reference',
    'Tổng hợp tài liệu',
    'Research synthesis',
    '資料の整理',
    'Find relevant passages across the workspace. Cite file and page, paragraph or row for each conclusion. Reconcile disagreements by date and authority. Call out any question the documents cannot answer.',
  ],
  [
    'reply',
    'Soạn thư trả lời',
    'Draft a reply',
    '返信文',
    'Draft a reply using the sender’s language and formality. Acknowledge the request, give the answer, follow with the next step. Avoid unsupported promises. Return the subject and body for review.',
  ],
  [
    'announcement',
    'Thông báo nội bộ',
    'Announcements',
    '社内のお知らせ',
    'Give the effective date, audience and action in the first lines. Follow with the practical change, exceptions and a contact if one was provided. Check for ambiguous dates or unclear ownership.',
  ],
  [
    'update',
    'Báo cáo tiến độ',
    'Status updates',
    '進捗報告',
    'Report outcomes since the last update, work in progress and risks. Separate observed issues from forecasts. Attach an owner and a date to each decision request when given.',
  ],
  [
    'report',
    'Báo cáo hiệu suất',
    'Performance report',
    '実績レポート',
    'Use the provided reporting period and data definitions. Summarize outcomes, drill into meaningful changes, and document exclusions. Use the spreadsheet tools for totals and retain calculation evidence.',
  ],
  [
    'article',
    'Bài hướng dẫn',
    'Write a guide',
    '手順書',
    'Name the reader’s problem, explain prerequisites, give reproducible steps and describe the expected outcome. Include a recovery step for likely failures. Remove private identifiers from examples.',
  ],
  [
    'draft',
    'Sáng tạo nội dung',
    'Draft content',
    'コンテンツ作成',
    'Check the intended audience, channel, voice and length. Write a concrete opening and support it with the supplied facts. End with a direct call to action when appropriate.',
  ],
  [
    'skill',
    'Thiết kế kỹ năng',
    'Design a skill',
    'スキル作成',
    'Identify a reusable task. Define when the skill should apply, required inputs, steps, constraints, expected output and a realistic acceptance test. If asked to save the skill, use create_skill to present the instructions for approval.',
  ],
];
export const builtins = definitions.map(([id, vi, en, ja, prompt]) => ({
  id,
  names: { vi, en, ja },
  prompt,
  builtin: true,
}));
export function catalog(store, workspace) {
  return [...builtins, ...store.get('skills:' + workspace, [])];
}
export const skillFields = {
  name: z
    .string()
    .trim()
    .min(1)
    .max(75)
    .regex(/^[^\r\n\0]+$/),
  prompt: z.string().trim().min(3).max(12000),
};
export function saveSkill(store, workspace, input) {
  const { id, name, prompt } = z
    .object({
      id: z.uuid().optional(),
      ...skillFields,
    })
    .parse(input);
  const key = 'skills:' + workspace;
  const own = store.get(key, []);
  requireThat(!id || own.some((item) => item.id === id), 'Skill not found');
  requireThat(own.length < 75 || id, 'Skill limit reached');
  const record = {
    id: id || randomUUID(),
    names: { vi: name, en: name, ja: name },
    prompt,
    builtin: false,
  };
  store.set(key, [...own.filter((s) => s.id !== id), record]);
  return record;
}
export function deleteSkill(store, workspace, id) {
  const key = 'skills:' + workspace;
  return store.set(
    key,
    store.get(key, []).filter((item) => item.id !== id),
  );
}
export function selectSkill(list, id, text) {
  if (id) return list.find((item) => item.id === id);
  const rules = [
    ['minutes', /biên bản|meeting (notes|minutes)|議事録/i],
    ['variance', /chênh lệch|variance|差異/i],
    ['reconcile', /đối chiếu|reconcile|照合/iu],
    ['slides', /pptx|trình chiếu|slide|スライド/i],
    ['sheets', /excel|xlsx|csv|bảng tính|表計算/i],
    ['word', /docx|\bword\b|công văn|文書作成/i],
    ['pdf', /\bpdf\b/i],
    ['tasks', /checklist|việc cần làm|タスク/i],
    ['reply', /phản hồi|trả lời thư|reply to|返信/i],
    ['announcement', /thông báo|announcement|社内/i],
    ['update', /tiến độ|status update|進捗/i],
    ['report', /hiệu suất|performance report|実績/i],
    ['article', /hướng dẫn|write a guide|手順書/i],
    ['reference', /tổng hợp|summarize|資料/i],
    ['draft', /nội dung|draft content|コンテンツ/i],
    ['skill', /tạo kỹ năng|create a skill|スキル作成/i],
  ];
  const selected = rules.find(([, pattern]) => pattern.test(text))?.[0];
  return list.find((item) => item.id === selected);
}
