export type Language = 'vi' | 'en' | 'ja';
export type Mode = 'ask' | 'auto' | 'read';
export type Theme = 'system' | 'light' | 'dark';
export type Settings = {
  name: string;
  theme: Theme;
  language: Language;
  fontSize: number;
  instructions: string;
  memory: boolean;
  models: string[];
  baseUrl: string;
  hasKey: boolean;
  encryptedStorage: boolean;
  meibookUrl: string;
  meibookAuth: 'direct' | 'password';
  meibookAccount: string | null;
  employeeId: string;
  researchTopic: string;
  reasoning: string;
  commands: boolean;
  mcp: boolean;
  sendImages: boolean;
  notify: boolean;
  feedbackUrl: string;
  autoUpdates: boolean;
  authRequired: boolean;
  account: string | null;
};
export type Workspace = { id: string; name: string; root: string };
export type Note = { id: string; content: string; created: number };
export type Skill = { id: string; names: Record<Language, string>; prompt: string; builtin: boolean };
export type Connector = {
  id: string;
  name: string;
  kind: 'http' | 'stdio';
  target: string;
  args: string[];
};
export type Project = { workspace: Workspace; notes: Note[]; skills: Skill[]; servers: Connector[] };
export type Task = { text: string; done: boolean };
export type Thread = {
  id: string;
  workspace: string;
  title: string;
  pinned: number;
  archived: number;
  updated: number;
  hasDraft?: number;
};
export type Attachment = { id: string; name: string; size?: number };
export type FileRef = {
  bookSource?: { message: string; index: number };
  path?: string;
  attachmentId?: string;
  version?: string;
  thread?: string;
  location?: string;
  label?: string;
};
export type Source = FileRef & {
  label: string;
  location: string;
  external?: boolean;
  bookPage?: 'research' | 'mkac';
  bookReport?: string;
};
export type Step = { name: string; status: string; path?: string };
export type InputEvidence = {
  path: string;
  attachmentId?: string;
  sheet: string;
  first: number;
  last: number;
  used: number;
  matched: number;
  nonNumeric: number;
  missingKeys?: number;
  duplicateKeys?: number;
  column?: string;
  unit?: string;
};
export type ComparisonSide = {
  value: number | null;
  count: number;
  lines: number[];
  unit?: string;
  mixed?: boolean;
};
export type Comparison = {
  group: string;
  status: 'same' | 'changed' | 'actual_only' | 'baseline_only' | 'invalid' | 'unit' | 'duplicate';
  difference?: number;
  percent?: number | null;
  baseline: ComparisonSide;
  actual: ComparisonSide;
};
export type Report = {
  column?: string;
  groupBy?: string;
  groups: number;
  resultOffset?: number;
  evidence: InputEvidence[];
} & (
  | {
      operation: 'sum' | 'average' | 'min' | 'max' | 'count' | 'distinct';
      results: { group: string; value: number; rows: number; unit?: string }[];
      filters?: { column: string; op: string; value: unknown }[];
    }
  | {
      operation: 'compare';
      results: Comparison[];
      duplicates: 'flag' | 'sum';
      tolerance: number;
      counts: Record<Comparison['status'], number>;
    }
);
export type Artifact = { path: string; size: number; sha256?: string };
type Clarification = { question?: string; text: string };
export type Message = {
  id: string;
  role: 'assistant' | 'user';
  content: string;
  created: number;
  meta: {
    status?: string;
    error?: { message: string; code: string };
    attachments?: Attachment[];
    skill?: string;
    model: string;
    mode: Mode;
    steps?: Step[];
    notices?: string[];
    clarifications?: Clarification[];
    elapsed?: number;
    confidence?: 'low';
    artifacts?: Artifact[];
    sources?: Source[];
    reports?: Report[];
  };
};
export type Decision = 'allow' | 'deny' | 'thread' | 'copy' | 'answer' | 'revise';
export type Approval = {
  id: string;
  thread: string;
  kind: string;
  detail?: string;
  path?: string;
  destination?: string;
  remember: boolean;
  allowCopy: boolean;
  allowRevision?: boolean;
  options?: string[];
  size?: number;
};
export type Queued = { id: string; text: string; review?: boolean };
export type Conversation = {
  thread: Thread & {
    todos: Task[];
    draft: string;
    composer?: { mode: Mode; model: string; skillId?: string; attachments: string[] };
  };
  draftFiles: Attachment[];
  messages: Message[];
  approval?: Approval;
  running: boolean;
  queue: Queued[];
  sequence: number;
  status?: string;
  cursor: number;
};
export type Summary = {
  version: string;
  authRequired: boolean;
  unlocked: boolean;
  canPick: boolean;
  canReveal: boolean;
  canUpdate: boolean;
  settings: Settings;
  workspaces: Workspace[];
  initial: string;
  threads: Thread[];
  running: string[];
  commands: string[];
  bookModes: string[];
  pendingFeedback: number;
};
export type Entry = { path: string; name: string; size: number; folder: boolean; modified: number };
export type Version = { path: string; id: string; created: number; kind: string; size: number };
export type ChartSeries = {
  label: string;
  rows: [string, number][];
  truncated: boolean;
};
export type Unit = {
  label: string;
  text: string;
  image?: string;
  notes?: string;
  page?: number;
  style?: 'title' | 'heading1' | 'heading2' | 'heading3' | 'list';
  table?: number;
  row?: string[];
  heading?: boolean;
  charts?: ChartSeries[];
  pictures?: string[];
  pictureCount?: number;
  caption?: string;
};
export type DocView = {
  path: string;
  size: number;
  sha256: string;
  total: number;
  kind: string;
  units: Unit[];
  source?: string;
  table?: { rows: (string | number | null | boolean)[][]; name: string; offset: number };
  sheets?: string[];
};
export type Update = { available: boolean; name?: string; size?: number; version: string; file?: string };
export type RunEvent = (
  | { type: 'ready' | 'locked' | 'settled' }
  | { type: 'begin'; answer: Message; user: Message; title: string; queue: Queued[] }
  | { type: 'text' | 'status' | 'notice'; text: string }
  | { type: 'skill'; name: string }
  | ({ type: 'step' } & Step)
  | { type: 'artifact'; artifact: Artifact }
  | { type: 'source'; source: Source }
  | { type: 'calculation'; report: Report }
  | { type: 'approval'; request: Approval }
  | { type: 'decision'; choice: Decision }
  | { type: 'clarification'; item: Clarification }
  | { type: 'queue'; queue: Queued[] }
  | { type: 'todos'; items: Task[] }
  | { type: 'finish'; answer: Message }
  | { type: 'error'; error: { message: string } }
  | { type: 'download'; percent: number }
) & { thread?: string; answerId?: string; seq?: number; cursor?: number };
