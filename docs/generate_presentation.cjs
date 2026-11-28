const fs = require('fs');
const path = require('path');
const moduleRoot = process.env.TIMETRACKER_PPTXGENJS_MODULES;
const pptxgen = require(moduleRoot ? path.join(moduleRoot, 'pptxgenjs') : 'pptxgenjs');

const root = path.resolve(__dirname, '..');
const contentPath = path.join(root, 'docs', 'results', 'presentation-content.json');
const content = JSON.parse(fs.readFileSync(contentPath, 'utf8'));
const pptx = new pptxgen();
pptx.layout = 'LAYOUT_WIDE';
pptx.author = 'TimeTracker project team';
pptx.subject = 'Distributed systems project results';
pptx.title = 'TimeTracker Distributed Final';
pptx.company = 'TimeTracker';
pptx.lang = 'fr-FR';
pptx.theme = { headFontFace: 'Aptos Display', bodyFontFace: 'Aptos', lang: 'fr-FR' };

const chartByTitle = {
  'Load results': 'latency-vs-load.png',
  'Event latency': 'event-latency-distribution.png',
  'Failure experiments': 'failure-recovery-times.png',
};

for (const item of content) {
  const slide = pptx.addSlide();
  slide.background = { color: '202738' };
  slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 13.333, h: 0.10,
    line: { color: '6336A6', transparency: 100 }, fill: { color: '6336A6' } });
  slide.addText(item.title, { x: 0.65, y: 0.48, w: 12.0, h: 0.68,
    fontFace: 'Aptos Display', fontSize: 30, bold: true, color: 'FFFFFF', margin: 0,
    breakLine: false, fit: 'shrink' });
  const imageName = chartByTitle[item.title];
  const bodyWidth = imageName ? 5.3 : 11.7;
  let y = 1.55;
  for (const text of item.bullets) {
    slide.addText(text, { x: 0.95, y, w: bodyWidth, h: 0.86,
      fontFace: 'Aptos', fontSize: 19, color: 'E8E6ED', margin: 0.03,
      valign: 'mid', breakLine: false, fit: 'shrink',
      bullet: { indent: 18 }, paraSpaceAfterPt: 8 });
    y += 1.08;
  }
  if (imageName) {
    const imagePath = path.join(root, 'docs', 'results', 'graphs', imageName);
    slide.addImage({ path: imagePath, x: 6.55, y: 1.62, w: 6.15, h: 3.34 });
  }
  slide.addText('TimeTracker · mesures tirées des fichiers bruts', { x: 0.65, y: 7.12,
    w: 12.0, h: 0.19, fontFace: 'Aptos', fontSize: 9, color: 'C9C5D2', margin: 0 });
}

pptx.writeFile({ fileName: path.join(root, 'docs', 'presentation.pptx') })
  .then(() => console.log('Wrote docs/presentation.pptx'))
  .catch(error => { console.error(error); process.exit(1); });
