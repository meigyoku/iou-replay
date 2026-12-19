'use strict';

const $ = id => document.getElementById(id);
const element = (tag, text, style) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (style) node.className = style;
  return node;
};
const orange = [164, 363, 994, 298];
const blue = [577, 339, 788, 279];
const target = (box, crowd = false) => ({ box, crowd });
const prediction = (box, score) => ({ box, score });
const demos = [
  {
    file: 'Photo finish',
    hint: 'Can a perfect overlap count as a false positive?',
    truth: [target(orange), target(blue)],
    predictions: [prediction([320, 351, 980, 295], .95), prediction(orange, .81)],
  },
  {
    file: 'Double take',
    hint: 'Two predictions for one car. Which one counts?',
    truth: [target(orange), target(blue)],
    predictions: [prediction([198, 357, 876, 280], .93), prediction(blue, .89), prediction(orange, .68)],
  },
  {
    file: 'Crowd region',
    hint: 'See why several predictions can be ignored by the same region.',
    truth: [target(orange), target([568, 310, 842, 349], true)],
    predictions: [prediction(orange, .95), prediction(blue, .81), prediction([652, 378, 457, 144], .64)],
  },
].map(d => ({ ...d, width: 1536, height: 1024, label: 'Car', omitted: 0 }));

const photoURL = $('photo').getAttribute('src');
let library = demos;
let imported = null;
let active = 0;
let group, result, rank, threshold, targetPage, selected, swapPair;
let timer = null;
let imageURL = null;
let originalThreshold = .5;
let hasSwapped = false;

const pName = row => 'P' + (row.index + 1);
const gName = j => 'G' + (j + 1) + (group.truth[j].crowd ? '*' : '');
const valueText = v => v.toFixed(3);
const count = (n, noun) => n + ' ' + noun + (n === 1 ? '' : 's');
const columns = 3;

function scoreText(value) {
  for (let digits = 2; digits <= 6; digits++) {
    const label = value.toFixed(digits);
    if (!group.predictions.some(p => p.score !== value && p.score.toFixed(digits) === label)) return label;
  }
  return String(value);
}

function overlapText(value) {
  const rounded = valueText(value);
  const cutoff = Math.min(threshold, 1 - 1e-10);
  if (value < cutoff && Number(rounded) >= cutoff) return '<' + valueText(threshold);
  if (value < 1 && Number(rounded) === 1) return '<1.000';
  return rounded;
}

function priorOwner(row) {
  if (selected !== null && row && row.values[selected] >= Math.min(threshold, 1 - 1e-10)) {
    const owner = result.owners[selected];
    if (owner >= 0 && owner < rank) return owner;
  }
  return row?.blocker ?? -1;
}

function titleFor(item) {
  return item.categoryId === undefined ? item.file : item.file + ' · ' + item.label;
}

function notice(text = '') {
  $('notice').textContent = text;
  $('notice').hidden = !text;
}

function forgetPhoto() {
  if (imageURL) URL.revokeObjectURL(imageURL);
  imageURL = null;
  $('image-file').value = '';
  $('image').querySelector('span').textContent = 'Attach image';
  $('image').setAttribute('aria-label', 'Attach image');
  $('image').title = 'Attach a local image';
  $('photo').hidden = true;
  $('photo').removeAttribute('src');
}

function openGroup(source, index, initial = .5) {
  stop();
  forgetPhoto();
  notice();
  library = source;
  active = index;
  originalThreshold = initial;
  const item = source[index];
  const demo = source === demos;
  $('stage').classList.toggle('local', !demo);
  $('kind').textContent = demo ? 'Demo case / 0' + (index + 1) :
    item.imageId === undefined ? 'Replay file' : 'Image ' + item.imageId + ' / Class ' + item.categoryId;
  $('case-name').textContent = titleFor(item);
  $('cases').title = titleFor(item) + ' — choose a case';
  $('image').hidden = demo;
  if (demo) {
    $('photo').src = photoURL;
    $('photo').alt = 'Orange and blue racing cars in a synthetic photo finish';
    $('photo').hidden = false;
  }
  $('cutoff').hidden = !item.omitted;
  $('cutoff').textContent = item.omitted + ' predictions omitted. Swaps use the original top 100 only. A full re-sort can differ at a tied cutoff.';
  $('dimensions').textContent = demo ? '' : item.width + ' × ' + item.height;
  reset();
}

function reset() {
  stop();
  const original = library[active];
  group = { ...original, predictions: original.predictions.map(p => ({...p})) };
  hasSwapped = false;
  threshold = originalThreshold;
  $('threshold').value = Math.round(threshold * 100);
  $('targets').checked = $('detections').checked = true;
  result = Match.evaluate(group, threshold);
  go(Match.scan([group], threshold)[0].focus);
}

function focusTarget(row) {
  if (!row) return 0;
  if (row.match >= 0) return row.match;
  if (row.taken >= 0) return row.taken;
  return Math.max(0, row.values.indexOf(Math.max(...row.values)));
}

function go(next, targetIndex = null) {
  rank = Math.max(-1, Math.min(next, result.rows.length - 1));
  selected = targetIndex;
  targetPage = Math.floor((selected ?? focusTarget(result.rows[rank])) / columns);
  render();
}

function draw() {
  drawBoxes($('overlay'), group, result, rank, {
    selected,
    blocker: priorOwner(result.rows[rank]),
    scoreText,
    first: targetPage * columns,
    columns,
    grid: $('photo').hidden,
    showTruth: $('targets').checked,
    showPredictions: $('detections').checked,
    cover: library === demos,
  });
}

function showTotals() {
  const {tp, fp, fn, ignored} = result.totals;
  const summary = [
    element('span', tp + ' matched', 'good'),
    element('span', count(fp, 'false positive'), 'bad'),
    element('span', fn + ' missed'),
  ];
  if (ignored) summary.push(element('span', ignored + ' ignored'));
  $('summary').replaceChildren(...summary);
  const note = library === demos ? 'Synthetic demo' : 'Local data';
  $('group-label').textContent = [note, group.label, count(group.truth.length, 'ground truth'),
    hasSwapped ? 'Edited scores' : 'Original scores'].join('  ·  ');
}

function render() {
  const n = result.rows.length;
  $('threshold-value').textContent = Number.isInteger(threshold * 100) ? threshold.toFixed(2) : String(threshold);
  $('count').textContent = count(n, 'prediction');
  $('step').max = Math.max(1, n);
  $('step').value = rank + 1;
  $('position').textContent = (rank + 1) + ' / ' + n;
  $('step').disabled = n < 2;
  $('previous').disabled = rank <= 0;
  $('next').disabled = rank >= n - 1;
  $('replay').disabled = n < 2;
  renderMatrix();
  explain();
  draw();
  showTotals();
}

function status(row) {
  if (row.reason === 'matched') return ['TP', 'match', 'True positive'];
  if (row.reason === 'crowd') return ['IGN', 'crowd', 'Ignored'];
  return ['FP', 'blocked', 'False positive'];
}

function renderMatrix() {
  const table = $('matrix').querySelector('table');
  const n = group.truth.length;
  const start = targetPage * columns;
  const end = Math.min(n, start + columns);
  $('pages').hidden = n <= columns;
  $('prev-target').disabled = !start;
  $('next-target').disabled = end >= n;
  $('range').textContent = 'Targets ' + (start + 1) + '–' + end + ' of ' + n;
  table.hidden = !result.rows.length;
  $('empty').hidden = !table.hidden;
  const header = element('tr');
  header.append(element('th', 'Box'), element('th', 'Score'));
  for (let j = start; j < end; j++) {
    const th = element('th', gName(j));
    th.title = group.truth[j].crowd ? 'Crowd · intersection over prediction area' : 'Ground truth · IoU';
    header.append(th);
  }
  header.append(element('th', 'Result'));
  table.tHead.replaceChildren(header);

  const body = document.createDocumentFragment();
  result.rows.forEach((row, i) => {
    const tr = element('tr');
    tr.dataset.rank = i;
    if (i === rank) tr.className = 'current';
    const name = element('button', pName(row));
    name.setAttribute('aria-label', 'Step ' + (i + 1) + ', prediction ' + pName(row));
    name.setAttribute('aria-pressed', String(i === rank));
    const cell = element('td');
    cell.append(name);
    const actualScore = group.predictions[row.index].score;
    const s = element('td', scoreText(actualScore));
    s.title = String(actualScore);
    tr.append(cell, s);
    for (let j = start; j < end; j++) {
      const v = row.values[j];
      const taken = result.owners[j] >= 0 && result.owners[j] < i && v >= Math.min(threshold, 1 - 1e-10);
      const color = j === row.match ? status(row)[1] : taken ? 'blocked' : '';
      const button = element('button', overlapText(v), color);
      const metric = group.truth[j].crowd ? 'coverage' : 'IoU';
      button.title = pName(row) + ' / ' + gName(j) + ' ' + metric + ' ' + v;
      button.setAttribute('aria-label', button.title);
      button.dataset.target = j;
      if (i === rank && j === selected) button.classList.add('picked');
      const cell = element('td', undefined, 'cell');
      cell.append(button);
      tr.append(cell);
    }
    const [label, style, title] = status(row);
    const badge = element('span', label, 'badge ' + style);
    badge.title = title;
    const outcome = element('td');
    outcome.append(badge);
    tr.append(outcome);
    body.append(tr);
  });
  table.tBodies[0].replaceChildren(body);
  const current = table.tBodies[0].rows[rank];
  if (current) {
    const parent = $('matrix');
    const rect = current.getBoundingClientRect();
    const bounds = parent.getBoundingClientRect();
    const top = bounds.top + table.tHead.offsetHeight;
    if (rect.top < top) parent.scrollTop -= top - rect.top + 4;
    if (rect.bottom > bounds.bottom) parent.scrollTop += rect.bottom - bounds.bottom + 4;
  }
}

function cellReason(row, j) {
  const v = row.values[j];
  const name = gName(j);
  const metric = group.truth[j].crowd ? 'Coverage' : 'IoU';
  const precision = v < threshold && Number(valueText(v)) >= threshold ? String(v) : valueText(v);
  const evidence = pName(row) + ' × ' + name + ' · ' + metric + ' ' + precision + '. ';
  if (j === row.match) return [name + (group.truth[j].crowd ? ' is a crowd region.' : ' was available.'),
    evidence + (group.truth[j].crowd ? 'The crowd absorbs this prediction without a hit or a penalty.' :
    'This was the highest eligible overlap with a free regular target.')];
  if (v < Math.min(threshold, 1 - 1e-10)) return ['Below the threshold.', evidence + 'This pair does not reach ' + threshold + '.'];
  const owner = result.owners[j];
  if (owner >= 0 && owner < rank) return [name + ' was already taken.', evidence + pName(result.rows[owner]) + ' claimed it at step ' + (owner + 1) + '.'];
  if (group.truth[j].crowd && row.reason === 'matched') return ['Regular target first.', evidence + 'A regular match takes priority over crowd coverage.'];
  return ['Another target won.', evidence + gName(row.match) + ' had higher overlap or won an exact tie by appearing later in the input.'];
}

function decision(row) {
  if (!row) return ['No predictions.', 'There are no detections for this image and class. Each regular ground truth is missed.'];
  if (selected !== null) return cellReason(row, selected);
  const p = pName(row);
  if (row.reason === 'matched') {
    const g = gName(row.match);
    const fallback = row.taken >= 0 && row.values[row.taken] > row.values[row.match];
    return [p + ' claims ' + g + '.', (fallback ? gName(row.taken) + ' was already taken. ' : '') +
      'The best available regular match is ' + g + ' with IoU ' + valueText(row.values[row.match]) + '.'];
  }
  if (row.reason === 'blocked') {
    const g = gName(row.taken);
    const owner = result.rows[row.blocker];
    const exact = row.values[row.taken] === 1;
    const lead = group.predictions[owner.index].score === group.predictions[row.index].score ?
      ' claimed it first on a score tie.' : ' claimed it first with a higher score.';
    const tail = group.truth.length === 2 && row.values[1 - row.taken] < threshold ?
      ' ' + gName(1 - row.taken) + ' falls below the threshold.' : ' No free target qualifies.';
    return [exact ? 'Perfect overlap. Already taken.' : g + ' was already taken.',
      p + ' ' + (exact ? 'covers ' + g + ' exactly' : 'has IoU ' + valueText(row.values[row.taken]) + ' with ' + g) +
      ', but ' + pName(owner) + lead + tail];
  }
  if (row.reason === 'crowd') return ['Ignored in a crowd.',
    gName(row.match) + ' covers ' + (row.values[row.match] * 100).toFixed(1) + '% of ' + p +
    '. Crowd targets can absorb multiple predictions. This adds neither a TP nor an FP.'];
  if (row.reason === 'absent') return ['No target in this class.', 'There is no ground truth for this image and category. Another class cannot absorb ' + p + '.'];
  if (row.reason === 'empty') return ['Zero-area prediction.', p + ' has zero width or height. Its overlap is zero.'];
  return ['Below the threshold.', 'No overlap reaches ' + threshold + '. The best is ' +
    overlapText(Math.max(...row.values)) + ' with ' + gName(focusTarget(row)) + '.'];
}

function explain() {
  const row = result.rows[rank];
  const [, style, title] = row ? status(row) : ['', 'blocked', 'No detections'];
  $('outcome').className = 'eyebrow ' + style;
  $('outcome').textContent = row ? 'Step ' + (rank + 1) + ' / ' + title : 'Ground truth only';
  const [heading, detail] = decision(row);
  $('headline').textContent = heading;
  $('detail').textContent = detail;
  const blocker = priorOwner(row);
  const other = blocker >= 0 ? blocker : rank > 0 ? rank - 1 : 1;
  swapPair = result.rows.length < 2 ? null : [result.rows[other].index, row.index].sort((a,b) => a-b);
  const sameScore = swapPair && group.predictions[swapPair[0]].score === group.predictions[swapPair[1]].score;
  $('swap').disabled = !swapPair || sameScore;
  $('swap').querySelector('span').textContent = !swapPair ? 'Two predictions needed' : sameScore ? 'Equal scores · input order wins' :
    'Swap P' + (swapPair[0]+1) + ' and P' + (swapPair[1]+1) + ' scores';
}

function stop() {
  clearInterval(timer);
  timer = null;
  $('replay').querySelector('use').setAttribute('href', '#play');
  $('replay').querySelector('span').textContent = 'Replay';
  $('replay').setAttribute('aria-label', 'Replay');
}

$('replay').onclick = () => {
  if (timer !== null) return stop();
  $('replay').querySelector('use').setAttribute('href', '#pause');
  $('replay').querySelector('span').textContent = 'Pause';
  $('replay').setAttribute('aria-label', 'Pause');
  go(0);
  timer = setInterval(() => {
    go(rank + 1);
    if (rank >= result.rows.length - 1) stop();
  }, 1450);
};
$('previous').onclick = () => { stop(); go(rank - 1); };
$('next').onclick = () => { stop(); go(rank + 1); };
$('step').oninput = () => { stop(); go(Number($('step').value) - 1); };
$('reset').onclick = reset;
$('targets').onchange = $('detections').onchange = draw;
$('threshold').oninput = () => {
  stop();
  threshold = Number($('threshold').value) / 100;
  result = Match.evaluate(group, threshold);
  go(rank);
};
$('swap').onclick = () => {
  stop();
  const [i, j] = swapPair;
  const p = group.predictions;
  [p[i].score, p[j].score] = [p[j].score, p[i].score];
  hasSwapped = p.some((d,k) => d.score !== library[active].predictions[k].score);
  result = Match.evaluate(group, threshold);
  go(Math.max(...result.rows.map((r, k) => r.index === i || r.index === j ? k : -1)));
};
function pageTargets(direction) {
  stop();
  selected = null;
  targetPage += direction;
  render();
}
$('prev-target').onclick = () => pageTargets(-1);
$('next-target').onclick = () => pageTargets(1);
$('matrix').onclick = event => {
  const tr = event.target.closest('tr[data-rank]');
  if (!tr) return;
  const cell = event.target.closest('[data-target]');
  const j = cell ? Number(cell.dataset.target) : null;
  const i = Number(tr.dataset.rank);
  const keyboard = event.detail === 0;
  stop();
  go(i, i === rank && j === selected ? null : j);
  if (keyboard) {
    const current = $('matrix').querySelector('tr.current');
    (current.querySelector('[data-target="' + j + '"]') || current.querySelector('button')).focus({preventScroll:true});
  }
};

function show(dialog) {
  stop();
  document.querySelector('dialog[open]')?.close();
  $(dialog).showModal();
}
for (const button of document.querySelectorAll('.close')) {
  button.onclick = () => button.closest('dialog').close();
}
$('guide').onclick = () => show('help');
$('open').onclick = () => {
  $('file-error').textContent = '';
  show('files');
};

function saveCase() {
  stop();
  const content = JSON.stringify(Match.toCase(group, threshold), null, 2);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], {type:'application/json'}));
  link.download = 'iou-replay-case.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  notice('Case exported without images, filenames or class names. Check box coordinates and scores before sharing.');
}
$('save').onclick = saveCase;

let request = 0;
$('files').onclose = () => { request++; };
async function readJSON(file, label) {
  if (!file) throw new Error('Choose ' + label + '.');
  if (file.size > 100e6) throw new Error('Use a file under 100 MB. Export fewer images if needed.');
  const raw = await file.text();
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(file.name + ' is not valid JSON. Check the file and try again.');
  }
}

async function loadInput(singleCase) {
  const token = ++request;
  $('file-error').textContent = '';
  $('load-data').disabled = true;
  $('load-data').textContent = 'Reading files…';
  try {
    let data;
    if (singleCase) {
      const saved = Match.fromCase(await readJSON($('case-file').files[0], 'a replay case'));
      data = { items: [saved.group], threshold: saved.threshold };
    } else {
      const [truth, predictions] = await Promise.all([
        readJSON($('truth-file').files[0], 'a ground-truth file'),
        readJSON($('pred-file').files[0], 'a predictions file'),
      ]);
      data = {items: Match.fromCoco(truth, predictions), threshold: .5};
    }
    if (token !== request || !$('files').open) return;
    const first = Match.scan(data.items, data.threshold)[0];
    imported = data;
    $('files').close();
    openGroup(data.items, first.index, data.threshold);
    for (const input of $('files').querySelectorAll('input')) input.value = '';
    if (data.items.length > 1) {
      const intro = first.blocked ? 'Showing the largest blocked overlap gap.' : 'Showing the group with the most errors.';
      notice(data.items.length.toLocaleString('en-US') + ' groups loaded. ' + intro + ' Use the case title to browse.');
    }
  } catch (error) {
    if (token === request) $('file-error').textContent = error.message;
  } finally {
    $('case-file').value = '';
    $('load-data').disabled = false;
    $('load-data').textContent = 'Inspect detections';
  }
}
$('load-data').onclick = () => loadInput(false);
$('case-file').onchange = () => { if ($('case-file').files.length) loadInput(true); };

$('image').onclick = () => {
  stop();
  if (imageURL) {
    forgetPhoto();
    notice();
    draw();
  } else $('image-file').click();
};
$('image-file').onchange = async () => {
  const file = $('image-file').files[0];
  if (!file) return;
  $('image-file').value = '';
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 50e6) {
    return notice('Choose a PNG, JPEG or WebP under 50 MB.');
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  const current = group;
  try {
    img.src = url;
    await img.decode();
    if (group !== current) return;
    if (img.naturalWidth !== group.width || img.naturalHeight !== group.height) {
      return notice('Wrong image size. This case needs ' + group.width + ' × ' + group.height + ' pixels.');
    }
    forgetPhoto();
    imageURL = url;
    $('photo').src = url;
    $('photo').alt = 'Locally attached image';
    $('photo').hidden = false;
    $('image').querySelector('span').textContent = 'Remove image';
    $('image').title = 'Remove image';
    $('image').setAttribute('aria-label','Remove image');
    notice('Attached ' + file.name + ' for this view. Check that it matches your case.');
    draw();
  } catch {
    notice('Could not decode this image. Try a different file.');
  } finally {
    if (url !== imageURL) URL.revokeObjectURL(url);
  }
};

let listing, order, page;
const pageSize = 8;
function choose(source) {
  listing = source;
  const demo = source === demos;
  const cutoff = library === source ? threshold : imported?.threshold ?? .5;
  order = demo ? source.map((_,index) => ({index})) : Match.scan(source,cutoff);
  page = 0;
  $('filters').hidden = demo || source.length === 1;
  $('search').value = '';
  $('blocked-only').checked = false;
  $('scan-note').textContent = 'Original scores at ' + cutoff.toFixed(2) + ' IoU. Ranked by the overlap of each blocked prediction minus the overlap of the earlier winner.';
  $('switch-note').textContent = 'Switching cases resets score edits and removes any attached image.';
  $('other-cases').hidden = demo && !imported;
  $('other-cases').textContent = demo ? 'Back to imported files' : 'Browse built-in demos';
  renderChoices();
  if (!$('picker').open) show('picker');
}

function renderChoices() {
  const query = $('search').value.trim().toLowerCase();
  const demo = listing === demos;
  const filtered = order.filter(summary => {
    if ($('blocked-only').checked && !summary.blocked) return false;
    const it = listing[summary.index];
    return !query || [it.file, it.label, it.imageId, it.categoryId].join(' ').toLowerCase().includes(query);
  });
  const root = $('choices');
  root.replaceChildren();
  const from = page * pageSize;
  for (const entry of filtered.slice(from, from + pageSize)) {
    const item = listing[entry.index];
    const opt = element('button', titleFor(item));
    if (listing === library && active === entry.index) opt.classList.add('active');
    const gap = entry.gap > 0 ? ' · +' + valueText(entry.gap) + ' IoU' : '';
    const extra = item.imageId === undefined ? 'Local case' : 'Image ' + item.imageId + ' · Class ' + item.categoryId;
    opt.append(element('small', demo ? item.hint :
      extra + ' · ' + entry.tp + ' TP · ' + entry.fp + ' FP · ' + entry.fn + ' FN · ' + entry.blocked + ' blocked' + gap));
    opt.onclick = () => {
      const nextThreshold = demo ? .5 : listing === library ? threshold : imported.threshold;
      $('picker').close();
      openGroup(listing, entry.index, nextThreshold);
    };
    root.append(opt);
  }
  if (!filtered.length) root.append(element('p','No matching groups. Try another search or clear the filter.'));
  $('more').hidden = filtered.length <= pageSize;
  $('prev-page').disabled = !page;
  $('next-page').disabled = from + pageSize >= filtered.length;
  $('results-count').textContent = (from+1) + '–' + Math.min(from+pageSize,filtered.length) + ' / ' + filtered.length;
}
$('cases').onclick = () => choose(library);
$('examples').onclick = () => choose(demos);
$('other-cases').onclick = () => choose(listing === demos ? imported.items : demos);
$('search').oninput = $('blocked-only').onchange = () => { page = 0; renderChoices(); };
$('prev-page').onclick = () => { page--; renderChoices(); };
$('next-page').onclick = () => { page++; renderChoices(); };
new ResizeObserver(draw).observe($('overlay'));
openGroup(demos,0);
