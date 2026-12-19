// One image, one category, COCO bbox, area=all. Works as a classic script offline.
const Match = (() => {
  'use strict';

  const maxDets = 100;
  const maxArea = 1e10;

  function overlap(prediction, target) {
    const [x, y, w, h] = prediction.box;
    const [a, b, c, d] = target.box;
    const width = Math.min(x + w, a + c) - Math.max(x, a);
    const height = Math.min(y + h, b + d) - Math.max(y, b);
    if (width <= 0 || height <= 0) return 0;
    const intersection = width * height;
    // A crowd can absorb any number of detections. Its denominator is detection area.
    return intersection / (target.crowd ? w * h : w * h + c * d - intersection);
  }

  function evaluate(group, threshold) {
    checkThreshold(threshold);
    const { truth, predictions } = group;
    const order = predictions.map((_, i) => i)
      .sort((a, b) => predictions[b].score - predictions[a].score);
    const owners = truth.map(() => -1);
    const floor = Math.min(threshold, 1 - 1e-10);
    const rows = [];
    const totals = { tp: 0, fp: 0, fn: truth.filter(g => !g.crowd).length, ignored: 0, blocked: 0 };

    for (const index of order) {
      const values = truth.map(g => overlap(predictions[index], g));
      let normal = -1;
      let crowd = -1;
      let taken = -1;
      for (let j = 0; j < truth.length; j++) {
        if (values[j] < floor) continue;
        // Later targets win exact ties, keeping input order within each target type.
        if (truth[j].crowd) {
          if (crowd < 0 || values[j] >= values[crowd]) crowd = j;
        } else if (owners[j] >= 0) {
          if (taken < 0 || values[j] >= values[taken]) taken = j;
        } else if (normal < 0 || values[j] >= values[normal]) {
          normal = j;
        }
      }
      const match = normal >= 0 ? normal : crowd;
      // A blocked prediction may have lost several eligible targets. Highlight
      // the largest improvement over their owners without changing the matches.
      if (match < 0 && taken >= 0) {
        const gain = j => values[j] - rows[owners[j]].values[j];
        for (let j = 0; j < values.length; j++) {
          if (owners[j] >= 0 && values[j] >= floor && gain(j) > gain(taken)) taken = j;
        }
      }
      const blocker = taken < 0 ? -1 : owners[taken];
      let reason;
      if (normal >= 0) {
        owners[normal] = rows.length;
        reason = 'matched';
        totals.tp++;
        totals.fn--;
      } else if (crowd >= 0) {
        reason = 'crowd';
        totals.ignored++;
      } else {
        const [, , width, height] = predictions[index].box;
        reason = !width || !height ? 'empty' :
          taken >= 0 ? 'blocked' : (truth.length ? 'below' : 'absent');
        if (reason === 'blocked') totals.blocked++;
        totals.fp++;
      }
      // index is the stable prediction number. owners and blocker are ranks in rows.
      rows.push({ index, values, match, taken, blocker, reason });
    }
    return { rows, owners, totals };
  }

  function assert(test, message) {
    if (!test) throw new Error(message);
  }

  function checkThreshold(t) {
    assert(Number.isFinite(t) && t >= 0.01 && t <= 1, 'Use a threshold from 0.01 to 1.');
  }

  function checkBox(box, context, allowEmpty = false) {
    assert(Array.isArray(box) && box.length === 4 && box.every(Number.isFinite)
      && box[2] >= 0 && box[3] >= 0 && (allowEmpty || box[2] * box[3] > 0)
      && box[2] * box[3] <= maxArea,
      context + ' needs a pixel bbox [x, y, width, height] with ' +
        (allowEmpty ? 'non-negative' : 'positive') + ' dimensions and area at most 1e10.');
  }

  function checkSize(image) {
    assert([image?.width, image?.height].every(v => Number.isSafeInteger(v) && v > 0),
      'Every image needs positive integer width and height.');
  }

  function truthBox(a, context) {
    checkBox(a?.bbox, context);
    const flag = a.iscrowd === undefined ? 0 : a.iscrowd;
    assert([0, 1, false, true].includes(flag), context + ' has invalid iscrowd. Use 0 or 1.');
    if (a.area !== undefined) {
      assert(Number.isFinite(a.area) && a.area >= 0 && a.area <= maxArea,
        context + ' area is outside the supported all-area range.');
    }
    return { box: a.bbox, crowd: Boolean(flag) };
  }

  function predictionBox(a, context) {
    checkBox(a?.bbox, context, true);
    assert(Number.isFinite(a.score), context + ' needs a numeric score.');
    return { box: a.bbox, score: a.score };
  }

  function table(items, name) {
    const lookup = new Map();
    for (const item of items) {
      assert(Number.isSafeInteger(item?.id), name + ' needs integer IDs.');
      assert(!lookup.has(item.id), 'Duplicate ' + name + ' ID ' + item.id + '.');
      lookup.set(item.id, item);
    }
    return lookup;
  }

  function fromCoco(data, results) {
    assert(Array.isArray(data?.images) && Array.isArray(data?.categories)
      && Array.isArray(data?.annotations),
      'Select a COCO ground-truth object with images, categories and annotations.');
    assert(Array.isArray(results), 'Predictions must be a COCO results array.');
    const images = table(data.images, 'image');
    for (const image of images.values()) checkSize(image);
    const labels = table(data.categories, 'category');
    const groups = new Map();

    function forBox(a, context) {
      const image = images.get(a?.image_id);
      const label = labels.get(a?.category_id);
      assert(image, context + ' refers to an unknown image_id (' + a?.image_id + ').');
      assert(label, context + ' refers to an unknown category_id (' + a?.category_id + ').');
      const key = image.id + '/' + label.id;
      if (!groups.has(key)) {
        groups.set(key, {
          imageId: image.id, categoryId: label.id,
          file: String(image.file_name ?? ('Image ' + image.id)),
          label: String(label.name ?? ('Category ' + label.id)),
          width: image.width, height: image.height, truth: [], predictions: [], omitted: 0,
        });
      }
      return groups.get(key);
    }

    const ids = new Set();
    data.annotations.forEach((a, i) => {
      const context = 'Annotation ' + (i + 1);
      const group = forBox(a, context);
      assert(Number.isSafeInteger(a.id) && a.id > 0 && !ids.has(a.id),
        context + ' needs a unique positive integer id (COCO reserves 0 for unmatched).');
      ids.add(a.id);
      group.truth.push(truthBox(a, context));
    });
    results.forEach((a, i) => {
      const context = 'Prediction ' + (i + 1);
      forBox(a, context).predictions.push(predictionBox(a, context));
    });
    assert(groups.size, 'There are no boxes to inspect in these files.');
    let work = 0;
    for (const group of groups.values()) {
      const all = group.predictions;
      if (all.length > maxDets) {
        group.omitted = all.length - maxDets;
        const keep = new Set([...all].sort((a, b) => b.score - a.score).slice(0, maxDets));
        group.predictions = all.filter(p => keep.has(p));
      }
      work += group.truth.length * group.predictions.length;
      assert(group.truth.length <= 1000 && work <= 5e6,
        'Too many box pairs. Export a smaller set of images or categories.');
    }
    return [...groups.values()];
  }

  // Visit one matrix at a time. A blocker with worse localization is a useful first stop.
  function scan(groups, threshold) {
    return groups.map((group, index) => {
      const { rows, totals } = evaluate(group, threshold);
      let focus = rows.length - 1;
      let gap = -Infinity;
      rows.forEach((row, rank) => {
        if (row.reason !== 'blocked') return;
        const delta = row.values[row.taken] - rows[row.blocker].values[row.taken];
        if (delta > gap) {
          gap = delta;
          focus = rank;
        }
      });
      return { index, focus, gap, ...totals };
    }).sort((a, b) => b.gap - a.gap || b.fp + b.fn - a.fp - a.fn || a.index - b.index);
  }

  // An allowlist keeps image paths, original names, IDs and project metadata private.
  function toCase(group, threshold) {
    return {
      format: 'iou-replay/1', width: group.width, height: group.height, threshold,
      omitted: group.omitted ?? 0,
      truth: group.truth.map(g => ({ bbox: g.box, iscrowd: Number(g.crowd) })),
      predictions: group.predictions.map(p => ({ bbox: p.box, score: p.score })),
    };
  }

  function fromCase(data) {
    assert(data?.format === 'iou-replay/1', 'Select an IoU Replay case file.');
    checkThreshold(data.threshold);
    checkSize(data);
    assert(Array.isArray(data.truth) && Array.isArray(data.predictions)
      && data.truth.length <= 1000 && data.predictions.length <= maxDets
      && data.truth.length + data.predictions.length > 0, 'Missing or invalid case boxes.');
    const omitted = data.omitted ?? 0;
    assert(Number.isSafeInteger(omitted) && omitted >= 0 && (!omitted || data.predictions.length === maxDets),
      'Invalid number of omitted predictions.');
    const group = {
      width: data.width, height: data.height, file: 'Imported case', label: 'Object', omitted,
      truth: data.truth.map((a, i) => truthBox(a, 'Target ' + (i + 1))),
      predictions: data.predictions.map((a, i) => predictionBox(a, 'Prediction ' + (i + 1))),
    };
    return { group, threshold: data.threshold };
  }

  return { overlap, evaluate, scan, fromCoco, fromCase, toCase };
})();

if (typeof module !== 'undefined') module.exports = Match;
