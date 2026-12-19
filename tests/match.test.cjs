const test = require('node:test');
const assert = require('node:assert/strict');
const Match = require('../docs/match.js');

const gt = (box, crowd = false) => ({ box, crowd });
const dt = (box, score) => ({ box, score });
const a = [0, 0, 10, 10];
const b = [4, 0, 10, 10];
const race = {
  width: 20, height: 20, truth: [gt(a), gt(b)],
  predictions: [dt([1.5, 0, 10, 10], .92), dt(a, .82)],
};
const annotations = {
  images: [{ id: 0, width: 20, height: 20, file_name: '/private/path/test.jpg' }],
  categories: [{ id: 0, name: 'secret object' }, { id: 1, name: 'cat' }],
  annotations: [{ id: 1, image_id: 0, category_id: 0, bbox: a }],
};
const detection = { bbox: a, score: .99, image_id: 0, category_id: 0 };

test('a perfect overlap can lose its target to a higher-scoring prediction', () => {
  const { rows, totals } = Match.evaluate(race, .5);
  assert.deepEqual(totals, { tp: 1, fp: 1, fn: 1, blocked: 1, ignored: 0 });
  assert.deepEqual(rows.map(row => row.match), [0, -1]);
  assert.deepEqual(rows[0].values, [85 / 115, 60 / 100]);
  assert.equal(rows[1].values[0], 1);
  assert.equal(rows[1].reason, 'blocked');
  assert.equal(rows[1].taken, 0);
  assert.equal(rows[1].blocker, 0);
});

test('a later detection takes its next-best available target after a score swap', () => {
  const swapped = { ...race, predictions: [dt(race.predictions[0].box, .82), dt(a, .92)] };
  const { rows, totals } = Match.evaluate(swapped, .5);
  assert.deepEqual(rows.map(row => [row.index, row.match]), [[1, 0], [0, 1]]);
  assert.equal(totals.tp, 2);
  assert.equal(rows[1].taken, 0);
  assert.equal(totals.blocked, 0);
  assert.equal(Match.evaluate(swapped, .61).totals.tp, 1);
});

test('a higher IoU for the blocked detection is not necessarily a lost TP', () => {
  const group = { ...race, truth: [gt(a)] };
  const top = Match.scan([race, group], .5);
  assert.equal(top[0].focus, 1);
  assert.equal(top[0].gap, 1 - 85 / 115);
  assert.equal(top[0].tp, 1);
  assert.equal(top[1].tp, 1);
});

test('threshold equality is inclusive and exact score ties keep input order', () => {
  const pair = { truth: [gt(a)], predictions: [dt([0, 0, 5, 10], .5), dt(a, .5)] };
  assert.deepEqual(Match.evaluate(pair, .5).rows.map(r => r.reason), ['matched', 'blocked']);
  assert.deepEqual(Match.evaluate(pair, .51).rows.map(r => r.reason), ['below', 'matched']);
  assert.equal(Match.evaluate(pair, 1).totals.tp, 1);
  assert.throws(() => Match.evaluate(pair, NaN), /threshold/);
});

test('equal overlap ties prefer the later available ground truth', () => {
  const tied = { truth: [gt(a), gt(a)], predictions: [dt(a, .6), dt(a, .5)] };
  assert.deepEqual(Match.evaluate(tied, .5).owners, [1, 0]);
});

test('a crowd is reusable and covers detections by intersection over detection area', () => {
  const crowd = gt([0, 0, 50, 50], true);
  const cases = { truth: [crowd], predictions: [dt(a, .8), dt(b, .3)] };
  const out = Match.evaluate(cases, .75);
  assert.equal(out.totals.ignored, 2);
  assert.equal(out.totals.fn, 0);
  assert.equal(out.rows[1].values[0], 1);
  assert.deepEqual(out.owners, [-1]);
});

test('regular matches take precedence over higher crowd coverage', () => {
  const group = { ...race, truth: [gt([0, 0, 50, 50], true), gt(a)] };
  const out = Match.evaluate(group, .5);
  assert.deepEqual(out.rows.map(row => row.match), [1, 0]);
  assert.deepEqual(out.rows.map(row => row.reason), ['matched', 'crowd']);
  assert.equal(out.totals.blocked, 0);
});

test('scan puts contested groups first, ranked by better localization', () => {
  const mild = { truth: [gt(a)], predictions: [dt(a, 1), dt(b, .8)] };
  const severe = { truth: [gt(a)], predictions: [dt([0, 0, 5, 10], 1), dt(a, .8)] };
  const order = Match.scan([mild, race, severe], .5);
  assert.deepEqual(order.map(r => r.index), [2, 1, 0]);
  assert.equal(order[0].gap, .5);
});

test('a prediction in another class is an FP and does not consume the GT', () => {
  const groups = Match.fromCoco(annotations, [{ ...detection, category_id: 1 }]);
  assert.equal(groups.length, 2);
  assert.equal(Match.evaluate(groups[0], .5).totals.fn, 1);
  assert.equal(Match.evaluate(groups[1], .5).rows[0].reason, 'absent');
  assert.equal(Match.scan(groups, .5).find(s => s.fn === 1).focus, -1);
});

test('no cross-frame matches when category IDs agree', () => {
  const data = { ...annotations, images: [...annotations.images, {id: 2, width: 20, height: 20}] };
  const groups = Match.fromCoco(data, [{ ...detection, image_id: 2 }]);
  assert.deepEqual(groups.map(g => Match.evaluate(g, .5).totals.tp), [0, 0]);
});

test('top 100 are selected by score, even when the best detection is last', () => {
  const many = Array.from({ length: 102 }, () => ({ ...detection, bbox: b, score: .1 }));
  const [group] = Match.fromCoco(annotations, [...many, detection]);
  assert.equal(group.omitted, 3);
  assert.equal(group.predictions.length, 100);
  assert.equal(Match.evaluate(group, .5).totals.tp, 1);
  const saved = Match.toCase(group,.5);
  assert.equal(Match.fromCase(saved).group.omitted, 3);
});

test('a zero-area detection keeps its rank and is a false positive', () => {
  const [g] = Match.fromCoco(annotations, [{ ...detection, bbox: [0, 0, 0, 8] }]);
  assert.equal(Match.evaluate(g, .5).totals.fp, 1);
  assert.equal(Match.evaluate(g, .5).rows[0].reason, 'empty');
});

test('case round trip drops unrelated data and preserves the decision trace', () => {
  const [group] = Match.fromCoco(annotations, [detection]);
  const json = JSON.stringify(Match.toCase(group, .73));
  assert.doesNotMatch(json, /private|secret|test.jpg|image_id|category_id/);
  const restored = Match.fromCase(JSON.parse(json));
  assert.equal(restored.threshold, .73);
  assert.deepEqual(Match.evaluate(restored.group, .73), Match.evaluate(group, .73));
});

test('invalid input never silently merges or discards boxes', () => {
  assert.throws(() => Match.fromCoco(null, []), /ground-truth/);
  assert.throws(() => Match.fromCoco(annotations, {}), /array/);
  assert.throws(() => Match.fromCoco(annotations, [{ ...detection, category_id: 12 }]), /category_id/);
  assert.throws(() => Match.fromCoco(annotations, [{ ...detection, image_id: 7 }]), /image_id/);
  assert.throws(() => Match.fromCoco(annotations, [{ ...detection, score: '0.7' }]), /numeric/);
  assert.throws(() => Match.fromCoco(annotations, [{ ...detection, bbox: [0, 0, -2, 5] }]), /bbox/);
  assert.throws(() => Match.fromCoco({ ...annotations, images: [...annotations.images, ...annotations.images] }, []), /Duplicate/);
  assert.throws(() => Match.fromCoco({ ...annotations, annotations: [{ ...annotations.annotations[0], id: 0 }] }, []), /positive integer/);
  assert.throws(() => Match.fromCase({ ...Match.toCase(race, .5), truth: [null] }), /bbox/);
});

test('stable top-100 selection and the scope of a fixed-pool experiment', () => {
  const many = Array.from({ length: 101 }, (_, i) => ({
    ...detection, bbox: i === 100 ? a : [0, 0, 2, 2], score: i < 2 ? .1 : .95,
  }));
  const [kept] = Match.fromCoco(annotations, many);
  assert.equal(kept.omitted, 1);
  kept.predictions[0].score = .95;
  kept.predictions[99].score = .1;
  assert.equal(Match.evaluate(kept, .5).totals.tp, 1);
  // If we instead scored the full file again, the previously excluded tied box enters.
  many[0].score = .95;
  many[100].score = .1;
  const [reselected] = Match.fromCoco(annotations, many);
  assert.equal(Match.evaluate(reselected, .5).totals.tp, 0);
});

test('the documented COCO example works without image files', () => {
  const groups = Match.fromCoco(require('../examples/truth.json'), require('../examples/predictions.json'));
  const order = Match.scan(groups,.5);
  assert.deepEqual(order.map(s => [s.tp, s.fp, s.fn, s.ignored]), [[1, 1, 1, 0], [0, 0, 0, 2]]);
  assert.equal(order[0].blocked, 1);
});

test('the largest gap can belong to a different target than the highest IoU', () => {
  const box = x => [x, 0, 10, 10];
  const competing = {
    truth: [gt(box(10)), gt(box(14))],
    predictions: [dt(box(7), 1), dt(box(14), .9), dt(box(12.25), .8)],
  };
  const row = Match.evaluate(competing, .5).rows[2];
  assert.equal(row.reason, 'blocked');
  assert.equal(row.taken, 0);
  assert.equal(row.blocker, 0);
  assert.ok(Math.abs(Match.scan([competing], .5)[0].gap - (7.75/12.25-7/13)) < 1e-9);
});
