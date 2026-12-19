// No bundler required. Inline this fixed set of assets, never a user's local files.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const read = name => readFileSync(new URL('../docs/' + name, import.meta.url));
let html = read('index.html').toString();
function inline(marker, source) {
  if (html.split(marker).length !== 2) throw Error('Missing or duplicate ' + marker);
  html = html.replace(marker, () => source);
}
inline('<link rel="stylesheet" href="style.css">', '<style>\n' + read('style.css') + '</style>');
inline('src="photo.webp"', 'src="data:image/webp;base64,' + read('photo.webp').toString('base64') + '"');
for (const file of ['match.js', 'overlay.js', 'app.js']) {
  const source = read(file).toString();
  if (/<\/script/i.test(source)) throw Error('Cannot inline a literal closing script tag in ' + file);
  inline('<script src="' + file + '"></script>', '<script>\n' + source + '</script>');
}
const root = new URL('../dist/', import.meta.url);
mkdirSync(root, {recursive:true});
writeFileSync(new URL('iou-replay.html', root), html);
console.log('dist/iou-replay.html (' + Buffer.byteLength(html) + ' bytes)');
