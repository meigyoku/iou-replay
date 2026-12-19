'use strict';

// Draw in screen coordinates so labels stay legible on a phone and on large frames.
function drawBoxes(svg, group, result, rank, options) {
  const { selected, showTruth, showPredictions, cover, first, columns, blocker, scoreText } = options;
  const width = svg.clientWidth;
  const height = svg.clientHeight;
  if (!width || !height) return;
  const { rows } = result;
  const row = rows[rank];
  const sx = width / group.width;
  const sy = height / group.height;
  // Demo photos have safe margins. A user's frame always fits in full.
  const scale = cover ? Math.max(sx, sy) : Math.min(sx, sy);
  const dx = (width - scale * group.width) / 2;
  const dy = (height - scale * group.height) / 2;
  const ns = 'http://www.w3.org/2000/svg';
  const fragment = document.createDocumentFragment();
  const tags = [];
  const small = width < 470;
  const font = small ? 11 : 13;
  const tagHeight = font + 10;
  const color = { truth: '#c5fc6a', blocked: '#ff8568', matched: '#73f0cd', ignored: '#e9ccff' };
  const important = selected ?? (row?.match >= 0 ? row.match : row?.taken);

  function node(tag, attrs, text) {
    const el = document.createElementNS(ns, tag);
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
    if (text != null) el.textContent = text;
    fragment.append(el);
  }

  function draw(box, stroke, line, dash, opacity, caption, priority, anchor) {
    const [left, top, w, h] = box;
    const x = left * scale + dx;
    const y = top * scale + dy;
    const geometry = { x, y, width: w * scale, height: h * scale, fill: 'none' };
    if (!w || !h || x >= width || y >= height || x + geometry.width < 0 || y + geometry.height < 0) return;
    if (opacity === 1) node('rect', { ...geometry, stroke: '#10172f', 'stroke-width': line + 1.5, opacity: .55, 'stroke-dasharray': dash });
    node('rect', { ...geometry, stroke, 'stroke-width': line, 'stroke-dasharray': dash, opacity });
    if (!caption) return;
    tags.push({ ...geometry, stroke, caption, priority, anchor });
  }

  if (options.grid) {
    const w = group.width * scale;
    const h = group.height * scale;
    node('rect', { x: dx, y: dy, width: w, height: h, fill: '#1c304c', stroke: '#738cab' });
    for (let i = 1; i < 10; i++) {
      const x = dx + w * i / 10;
      const y = dy + h * i / 10;
      node('path', { d: 'M' + x + ' ' + dy + 'v' + h + 'M' + dx + ' ' + y + 'h' + w, stroke: '#293f5d' });
    }
  }

  if (showTruth) {
    group.truth.forEach((g, index) => {
      const focus = index === important;
      const labeled = focus || index === row?.taken || (index >= first && index < first + columns);
      draw(g.box, g.crowd ? color.ignored : color.truth, focus ? 3 : 2, 'none',
        labeled ? 1 : .35, labeled ? 'G' + (index + 1) : '', focus ? 1 : 4, 'top');
    });
  }

  if (showPredictions) {
    const prev = rows.slice(0, rank).filter((r, i) => rows.length <= 8 || i === blocker);
    if (row) prev.push(row);
    for (const item of prev) {
      const p = group.predictions[item.index];
      const current = row === item;
      const ink = !current ? 'white' : item.reason === 'matched' ? color.matched :
        item.reason === 'crowd' ? color.ignored : color.blocked;
      const score = scoreText(p.score);
      const label = 'P' + (item.index + 1) + (small || score.length > 8 ? '' : ' ' + score);
      draw(p.box, ink, current ? 3 : 2, current ? '10 6' : '6 5', 1, label,
        current ? 0 : 2, current ? 'bottom' : 'right');
    }
  }

  // Place the active labels first. Avoid ambiguous piles in dense scenes.
  const placed = [];
  for (const item of tags.sort((a,b) => a.priority - b.priority)) {
    const tw = Math.ceil(item.caption.length * font * .63) + 14;
    const preferredX = item.anchor === 'right' ? item.x + item.width - tw : item.x;
    const preferredY = item.anchor === 'top' ? item.y - tagHeight : item.y + item.height;
    const x = Math.max(2, Math.min(width - tw - 2, preferredX));
    for (const off of [0, 1, -1, 2, -2, 3, -3]) {
      const y = Math.max(2, Math.min(height - tagHeight - 2, preferredY + off * (tagHeight+2)));
      if (placed.some(r => x < r.x + r.w + 2 && x + tw + 2 > r.x && Math.abs(r.y - y) < tagHeight + 1)) continue;
      const title = item.caption;
      node('rect', {x,y,width:tw,height:tagHeight,fill:item.stroke,rx:3});
      node('text', {x:x+7,y:y+font+4,fill:'#101933','font-size':font,'font-weight':700,
        'font-family':'ui-monospace, Menlo, Consolas, monospace'}, title);
      placed.push({x,y,w:tw});
      break;
    }
  }
  svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
  svg.replaceChildren(fragment);
}
