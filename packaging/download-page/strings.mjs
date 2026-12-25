export const text = {
  vi: {
    title: 'MeiAgent cho máy tính',
    summary: 'Đọc tài liệu, đối chiếu bảng tính và tạo báo cáo ngay trong thư mục dự án của bạn.',
    downloads: 'Bản cài đặt',
    guide: 'Hướng dẫn',
    preview: 'Ví dụ tổng hợp chi phí và lưu thành bảng Excel trong MeiAgent',
    get: 'Tải cho',
    choose: 'Chọn bản cài đặt',
    version: 'Phiên bản',
    more: 'Các nền tảng và mã kiểm tra',
    checksum: 'Kiểm tra tệp đã tải',
    hashHelp:
      'So sánh mã SHA-256 của tệp vừa tải với mã tương ứng dưới đây. Dùng Get-FileHash trên Windows hoặc sha256sum trên Linux.',
    start: 'Bắt đầu với MeiAgent',
    topics: [
      [
        'Cài đặt và chọn thư mục',
        'Trên Windows, mở tệp .exe và chọn nơi cài đặt. Trên Linux, mở gói .deb bằng trình cài đặt hoặc cấp quyền chạy cho tệp AppImage rồi mở tệp. Tạo thư mục cho dự án đầu tiên và chọn thư mục đó trong ứng dụng.',
      ],
      [
        'Đọc và chỉnh sửa tài liệu',
        'Nhấn Ctrl + U để đính kèm tệp, hoặc kéo tệp vào cuộc trò chuyện. Chọn Công cụ cục bộ và nhập /read để xem nội dung. Mở tệp trong bảng Tệp dự án để sửa hoặc khôi phục phiên bản trước.',
      ],
      [
        'Đối chiếu hai bảng tính',
        'Chép plan.xlsx và actual.xlsx có hai cột SKU và Amount vào thư mục dự án. Gửi lệnh dưới đây để so sánh. Bấm vào một số trong kết quả để xem lại dòng nguồn.',
      ],
      [
        'Kết nối mô hình AI',
        'Mở Cài đặt → Mô hình. Nhập địa chỉ API tương thích OpenAI và khóa nếu dịch vụ yêu cầu. Chọn mô hình hỗ trợ công cụ rồi lưu. Mô hình sẽ nhận các yêu cầu và nội dung tệp cần xử lý.',
      ],
      [
        'Kiểm soát việc ghi tệp',
        'Chọn Hỏi trước để xem nội dung trước khi ghi. Chế độ Chỉ đọc cho phép phân tích và tra cứu. Nhấn Esc hai lần để dừng tác vụ đang chạy.',
      ],
    ],
    source: 'Mã nguồn',
    license: 'Giấy phép phông chữ',
  },
  en: {
    title: 'MeiAgent for desktop',
    summary: 'Read documents, compare spreadsheets and prepare reports in your project folder.',
    downloads: 'Downloads',
    guide: 'Guide',
    preview: 'Example of grouping expenses and saving an Excel report in MeiAgent',
    get: 'Download for',
    choose: 'Choose an installer',
    version: 'Version',
    more: 'All platforms and checksums',
    checksum: 'Verify your download',
    hashHelp:
      'Compare the SHA-256 of the downloaded file with the value listed below. Use Get-FileHash on Windows or sha256sum on Linux.',
    start: 'Get started with MeiAgent',
    topics: [
      [
        'Install and choose a folder',
        'On Windows, open the .exe and select the installation folder. On Linux, open the .deb with the package installer or mark the AppImage as executable and run it. Create a project folder and select it in the app.',
      ],
      [
        'Read and edit documents',
        'Press Ctrl + U or drag a document into the conversation. Select Local tools and type /read to see the contents. Open a file in the project panel to make edits or restore a previous version.',
      ],
      [
        'Compare spreadsheets',
        'Place plan.xlsx and actual.xlsx in the project folder. Both need SKU and Amount columns. Run the command below, then select a number in the results to see its source row.',
      ],
      [
        'Connect an AI model',
        'Open Settings → Models. Enter an OpenAI-compatible API base URL and a key if required. Choose a model with tool support and save. The model receives requests and the file content needed for each task.',
      ],
      [
        'Control file changes',
        'Select Ask first to review proposed changes. Use Read only for analysis and search. Press Escape twice to stop a running task.',
      ],
    ],
    source: 'Source code',
    license: 'Font license',
  },
  ja: {
    title: 'デスクトップ版 MeiAgent',
    summary: 'プロジェクトフォルダー内の文書を読み、表を照合し、レポートを作成できます。',
    downloads: 'ダウンロード',
    guide: 'ガイド',
    preview: 'MeiAgent で経費を集計し、Excel に保存する例',
    get: 'ダウンロード',
    choose: 'インストーラーを選択',
    version: 'バージョン',
    more: '対応 OS とチェックサム',
    checksum: 'ファイルの確認',
    hashHelp:
      'ダウンロードしたファイルの SHA-256 を下記の値と比較してください。Windows では Get-FileHash、Linux では sha256sum を使用できます。',
    start: 'MeiAgent の使い方',
    topics: [
      [
        'インストールとフォルダーの選択',
        'Windows では .exe を開いてインストール先を選びます。Linux では .deb をインストールするか、AppImage に実行権限を付けて開きます。プロジェクト用のフォルダーを作成し、アプリで選んでください。',
      ],
      [
        '文書の読み込みと編集',
        'Ctrl + U またはドラッグでファイルを添付します。ローカルツールを選び、/read と入力すると内容を確認できます。プロジェクトのファイルを開いて編集したり、以前の版を復元したりできます。',
      ],
      [
        '表の照合',
        'SKU と Amount の列を持つ plan.xlsx と actual.xlsx をプロジェクトに置きます。下記のコマンドで照合し、結果の数値を押すと元の行を確認できます。',
      ],
      [
        'AI モデルの接続',
        '設定 → モデルを開き、OpenAI 互換の API アドレスと必要なキーを入力します。ツール対応のモデルを選んで保存します。リクエストと処理に必要なファイルの内容がモデルに送信されます。',
      ],
      [
        'ファイルの変更管理',
        '変更前に確認するモードを選ぶと、書き込み前に内容を確認できます。検索や分析には読み取り専用を使用します。Esc を2回押すと実行中の作業が停止します。',
      ],
    ],
    source: 'ソースコード',
    license: 'フォントのライセンス',
  },
};
