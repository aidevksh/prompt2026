// Shared Mermaid setup for the Majung deliverables (load after mermaid.min.js 11.17.2).
mermaid.initialize({
  startOnLoad: false,
  securityLevel: 'strict',
  theme: 'base',
  fontFamily: 'Apple SD Gothic Neo, Malgun Gothic, Noto Sans KR, sans-serif',
  themeVariables: {
    primaryColor: '#ebe2fb', primaryBorderColor: '#392460', primaryTextColor: '#251c37',
    secondaryColor: '#e8f2eb', tertiaryColor: '#f4f0fa', lineColor: '#5a536a', fontSize: '13px',
    actorBkg: '#ebe2fb', actorBorder: '#392460', signalColor: '#251c37', noteBkgColor: '#fff1d1', noteBorderColor: '#c9a54a',
  },
  flowchart: { htmlLabels: true, curve: 'basis', useMaxWidth: true, nodeSpacing: 22, rankSpacing: 26, padding: 10 },
  sequence: { mirrorActors: false, useMaxWidth: true, showSequenceNumbers: false, wrap: true, messageFontSize: 12, actorFontSize: 12, noteFontSize: 11 },
  er: { useMaxWidth: true, fontSize: 11 },
});
window.addEventListener('load', async () => {
  try { await mermaid.run({ querySelector: 'pre.mermaid' }); }
  finally { document.documentElement.dataset.mermaid = 'done'; }
});
