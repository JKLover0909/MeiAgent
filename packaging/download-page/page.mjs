import { text } from './strings.mjs';

export const languages = Object.keys(text);
const systems = { win32: 'Windows', linux: 'Linux', darwin: 'macOS' };

function preferredPlatform(agent = '') {
  if (/Android|Mobile|iPhone|iPad/i.test(agent)) return;
  const os = /Windows/.test(agent)
    ? 'win32'
    : /Linux/.test(agent)
      ? 'linux'
      : /Macintosh/.test(agent)
        ? 'darwin'
        : null;
  if (!os) return;
  if (/arm64|aarch64/i.test(agent)) return os + '-arm64';
  if (os !== 'darwin' && /x64|x86_64|Win64/i.test(agent)) return os + '-x64';
}

export function downloadPage(language, manifest, userAgent) {
  const words = text[language];
  const formatSize = new Intl.NumberFormat(language, { maximumFractionDigits: 1 });
  const entries = Object.entries(manifest.platforms).map(([platform, item]) => {
    const [os, arch] = platform.split('-');
    const unit = item.size < 1024 ? 0 : item.size < 1024 ** 2 ? 1 : 2;
    const size = formatSize.format(item.size / 1024 ** unit) + ' ' + ['B', 'KiB', 'MiB'][unit];
    return { ...item, platform, label: systems[os] + ' ' + arch, size };
  });
  const primary = entries.find((item) => item.platform === preferredPlatform(userAgent));
  const links = languages
    .map(
      (lang) =>
        `<a lang="${lang}" hreflang="${lang}" href="/${lang}/" ${lang === language ? 'aria-current="page"' : ''}>${lang.toUpperCase()}</a>`,
    )
    .join('');
  const action = primary
    ? `<a class="primary" href="/${primary.name}" download><span aria-hidden="true">↓</span> ${words.get} ${primary.label}</a>`
    : `<a class="primary" href="#downloads">${words.choose} <span aria-hidden="true">↓</span></a>`;
  return `<!doctype html>
<html lang="${language}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${words.title} · ${manifest.version}</title>
  <meta name="description" content="${words.summary}">
  <link rel="icon" href="/icon.png">
  <link rel="stylesheet" href="/style.css">
</head>
<body>
  <header>
    <a class="brand" href="/${language}/"><img src="/icon.png" width="33" height="33" alt=""> MeiAgent</a>
    <nav><a href="#downloads">${words.downloads}</a><a href="#guide">${words.guide}</a></nav>
    <div class="languages">${links}</div>
  </header>
  <main>
    <section class="intro">
      <div>
        <h1>${words.title}</h1>
        <p>${words.summary}</p>
        ${action}
        <small>${words.version} ${manifest.version}${primary ? ' · ' + primary.size : ''}</small>
      </div>
      <a class="preview" href="/workspace-${language}.png"><img src="/workspace-${language}.png" width="1788" height="1290" alt="${words.preview}"></a>
    </section>
    <section id="downloads">
      <h2>${words.more}</h2>
      ${entries
        .map(
          (item) => `<a class="installer" href="/${item.name}" download>
        <strong>${item.label}</strong><span>${item.name}</span><small>${item.size}</small><b aria-hidden="true">↓</b></a>`,
        )
        .join('')}
      <details><summary>${words.checksum}</summary>
        <p>${words.hashHelp}</p>
        ${entries.map((item) => `<small>${item.name}</small><code>${item.sha256}</code>`).join('')}
      </details>
    </section>
    <section id="guide">
      <h2>${words.start}</h2>
      ${words.topics.map(([title, body], index) => `<details><summary>${title}</summary><p>${body}</p>${index === 2 ? '<code>/compare plan.xlsx | actual.xlsx | SKU | Amount | review.xlsx</code>' : ''}</details>`).join('')}
    </section>
  </main>
  <footer>
    <a href="https://github.com/JKLover0909/MeiAgent">${words.source} ↗</a>
    <a href="/font-license.txt">${words.license}</a>
  </footer>
</body>
</html>`;
}
