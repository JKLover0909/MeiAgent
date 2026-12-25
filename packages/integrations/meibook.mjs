import { AppError, requireThat } from '../protocol/errors.mjs';
import { endpoint, getJSON, request, eventStream, readBody } from '../protocol/http.mjs';

export const bookModes = ['work', 'chat', 'mkac', 'mes', 'wms', 'qa', 'research', 'cctvai'];

const warnings = {
  vi: 'Kết quả suy luận có độ tin cậy thấp. Hãy đối chiếu số liệu với nguồn.',
  en: 'Low-confidence inference. Check the figures against the source.',
  ja: '推定結果の信頼度は低いです。元の資料で数値を確認してください。',
};
function inferred(event) {
  const domain = event.wms_metadata || event.cctvai_metadata || event.wms;
  return (
    domain?.low_confidence ||
    domain?.source === 'llm_sql' ||
    event.confidence === 'low' ||
    domain?.intent === 'wms_sql_agent_answer' ||
    domain?.reason_codes?.some?.((reason) => String(reason).endsWith('SQL_AGENT_ANSWER_UNVERIFIED')) ||
    event.sources?.some?.((item) => item?.sql_unverified === true)
  );
}

export async function askMeibook({
  url,
  employeeId,
  mode,
  text,
  history,
  language,
  files = [],
  topic,
  signal,
  session,
  emit,
  saveSession,
}) {
  const base = endpoint(url);
  requireThat(bookModes.includes(mode), 'Select a Meibook mode');
  requireThat(text.length <= 4000, 'Meibook accepts up to 4000 characters');
  const employee = employeeId || '000000';
  const common = { question: text, employee_id: employee, ui_language: language === 'ja' ? 'ja' : 'vi' };
  const context = history
    .filter((m) => m.meta?.model === 'book:' + mode && (!m.meta.status || m.meta.status === 'done'))
    .slice(-16)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  const uploaded = [];
  let warned = false;
  try {
    let route, body;
    if (['chat', 'work'].includes(mode)) {
      requireThat(files.length <= 5, 'Attach up to five files in Meibook');
      for (const file of files) {
        const data = new FormData();
        data.set('file', new Blob([file.bytes]), file.name);
        data.set('employee_id', employee);
        const response = await fetch(base + '/chat/attachments', {
          method: 'POST',
          body: data,
          redirect: 'error',
          signal: AbortSignal.any([signal, AbortSignal.timeout(90000)]),
        });
        requireThat(response.ok, 'Meibook rejected an attachment');
        const added = JSON.parse((await readBody(response)).toString());
        requireThat(typeof added.id === 'string' && added.id, 'Meibook returned an invalid attachment');
        uploaded.push(added.id);
        if (added.truncated)
          emit({
            type: 'notice',
            text:
              'Meibook · ' +
              file.name +
              ' · ' +
              { vi: 'Tệp đã được rút gọn', en: 'Truncated attachment', ja: '一部のみ読み込み' }[language],
          });
      }
      body = { ...common, history: context, attachment_ids: uploaded, web_search: false };
      if (mode === 'work' && topic) body.research_topic = topic;
      route = '/' + mode + '/stream';
    } else {
      requireThat(!files.length, 'Choose Meibook Chat or Work to send attachments');
      if (!session) {
        const created = await getJSON(base + '/sessions', { body: {}, signal });
        session = created.session_id;
        requireThat(typeof session === 'string' && session, 'Unable to start Meibook session');
        saveSession(session);
      }
      body = { ...common, session_id: session, mode, stream: true, conversation_context: context };
      if (mode === 'research')
        Object.assign(body, { research_scope: 'topic', research_topic: topic || 'all' });
      if (mode === 'qa') body.qa_reset_context = !context.length;
      route = '/query/stream';
    }
    const response = await request(base + route, {
      body,
      accept: 'text/event-stream',
      timeout: 240000,
      signal,
    });
    let complete = false,
      received = false;
    for await (const { value, done } of eventStream(response)) {
      if (done || value?.type === 'done') {
        if (value?.truncated) emit({ type: 'notice', text: 'Meibook truncated this response.' });
        complete = true;
        break;
      }
      if (value?.type === 'error') throw new AppError('Meibook could not process the question', 502);
      if (value?.type === 'token' && typeof value.content === 'string') {
        received ||= !!value.content.trim();
        emit({ type: 'text', text: value.content });
      }
      if (value?.type === 'tool' && typeof value.name === 'string') {
        const status = ['start', 'started', 'running'].includes(value.status)
          ? 'running'
          : value.status === 'error'
            ? 'error'
            : 'done';
        emit({ type: 'step', name: 'Meibook · ' + value.name.slice(0, 80), status });
      }
      if (value?.type === 'status' && value.message)
        emit({ type: 'status', text: String(value.message).slice(0, 240) });
      const citations =
        value?.type === 'sources'
          ? value.sources
          : value?.type === 'citations'
            ? value.citations
            : undefined;
      if (Array.isArray(citations)) {
        for (const source of citations.slice(0, 25)) {
          if (!source || typeof source !== 'object') continue;
          emit({
            type: 'source',
            source: {
              label: String(
                source.filename || source.title || source.source || source.document || 'Meibook',
              ).slice(0, 200),
              location: String(source.page ?? source.page_number ?? source.url ?? '').slice(0, 160),
              external: true,
            },
          });
        }
      }
      if (!warned && value && inferred(value)) {
        warned = true;
        emit({ type: 'notice', confidence: 'low', text: warnings[language] || warnings.en });
      }
    }
    requireThat(complete, 'Meibook stream interrupted', 502, 'incomplete');
    requireThat(received, 'Meibook returned no answer', 502, 'empty');
  } finally {
    for (const id of uploaded) {
      const target = new URL(base + '/chat/attachments/' + encodeURIComponent(id));
      target.searchParams.set('employee_id', employee);
      try {
        const deleted = await fetch(target, {
          method: 'DELETE',
          redirect: 'error',
          signal: AbortSignal.timeout(4000),
        });
        if (!deleted.ok && deleted.status !== 404) throw Error();
        await deleted.body?.cancel();
      } catch {
        emit({ type: 'notice', text: 'The service could not confirm attachment removal.' });
      }
    }
  }
}
