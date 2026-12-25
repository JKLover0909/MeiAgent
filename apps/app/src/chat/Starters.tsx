import { ArrowUpRight, FileSpreadsheet, FileText, Presentation, ScanText } from 'lucide-react';
import { useLocale } from '../locale';
import { useDesk } from '../desk';
import { Mark } from '../ui';

export function Greeting() {
  const { summary } = useDesk();
  const { t } = useLocale();
  const name = summary.settings.name;
  return (
    <div className="greeting">
      <Mark size={46} />
      <h1>
        {name
          ? t(
              'Chào ' + name + ', bạn cần làm gì?',
              'How can I help, ' + name + '?',
              name + 'さん、何をお手伝いしましょうか？',
            )
          : t(
              'Bạn muốn làm gì hôm nay?',
              'What would you like to do?',
              '今日は何をお手伝いしましょうか？',
            )}
      </h1>
    </div>
  );
}

export function Starters({
  model,
  insert,
  attach,
}: {
  model: string;
  insert: (value: string) => void;
  attach: () => void;
}) {
  const { t } = useLocale();
  const { show } = useDesk();
  const local = model === 'local';
  const book = model.startsWith('book:');
  const cards = [
    {
      icon: FileText,
      color: 'blue',
      label: t('Soạn văn bản', 'Write a document', '文書を作成'),
      prompt: t(
        'Soạn tài liệu Word ngắn gọn về ',
        'Create a concise Word document about ',
        '次の内容を Word 文書にまとめてください。',
      ),
      command: t(
        '/word Ke-hoach.docx\n# Kế hoạch\nMục tiêu\n- Công việc\n- Người phụ trách',
        '/word Plan.docx\n# Plan\nGoal\n- Task\n- Owner',
        '/word 計画.docx\n# 計画\n目標\n- 作業\n- 担当者',
      ),
    },
    {
      icon: FileSpreadsheet,
      color: 'green',
      label: local
        ? t('Tạo bảng tính', 'New spreadsheet', '表計算を作成')
        : t('Phân tích dữ liệu', 'Analyze data', 'データを分析'),
      prompt: t(
        'Phân tích toàn bộ bảng tính, đối chiếu các tổng và ghi rõ nguồn từng kết quả.',
        'Analyze the full spreadsheet. Check totals and cite source rows.',
        '表全体を分析し、合計を確認して参照行を明記してください。',
      ),
      command: t(
        '/excel Theo-doi.xlsx\nHạng mục,Số lượng\nA,12\nB,18',
        '/excel Tracker.xlsx\nItem,Quantity\nA,12\nB,18',
        '/excel 一覧.xlsx\n項目,数量\nA,12\nB,18',
      ),
    },
    {
      icon: Presentation,
      color: 'orange',
      label: t('Tạo trình chiếu', 'Create slides', 'スライドを作成'),
      prompt: t(
        'Tạo bài trình chiếu PowerPoint 5 trang có ghi chú thuyết trình về ',
        'Create five PowerPoint slides with speaker notes on ',
        '発表者ノート付きのスライドを5枚作成してください。テーマは',
      ),
      command: t(
        '/slides Bao-cao.pptx\nBáo cáo tuần\nKết quả\n---\nKế hoạch tiếp theo\nViệc cần làm',
        '/slides Report.pptx\nWeekly report\nResults\n---\nNext steps\nAction items',
        '/slides 報告.pptx\n週報\n成果\n---\n今後の計画\nタスク',
      ),
    },
    {
      icon: ScanText,
      color: 'purple',
      label: t('Đọc tài liệu', 'Read a file', '資料を読む'),
      prompt: t(
        'Tóm tắt tài liệu đính kèm và dẫn nguồn cho các ý chính.',
        'Summarize the attached file and cite the key points.',
        '添付資料を要約し、要点の出典を示してください。',
      ),
      command: '/read',
    },
  ];
  if (book) return null;
  return (
    <div className="starter-wrap">
      <div className="starters">
        {cards.map(({ icon: Icon, color, label, prompt, command }) => (
          <button
            key={label}
            onClick={() => {
              insert(local ? command : prompt);
              if (command === '/read') attach();
            }}
          >
            <Icon className={color} />
            {label}
          </button>
        ))}
      </div>
      {local && (
        <div className="setup-hint">
          {t('Dùng lệnh cục bộ hoặc', 'Use local commands or', 'ローカルコマンドを使うか、')}
          <button className="link" onClick={() => show('models')}>
            {t('kết nối mô hình AI', 'connect an AI model', 'AI モデルに接続')}
            <ArrowUpRight size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
