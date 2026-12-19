import assert from 'node:assert/strict';
import test from 'node:test';
import { SeenPath, ObservedVersions } from './extension/history.mjs';

function windowOf(ids, id = 'a') {
  const nodes = ids.map(i => ({ id: String(i), text: '同样的内容', role: i % 2 ? 'user' : 'assistant' }));
  return { id, nodes, active: nodes.at(-1).id };
}
const ids = map => map.nodes.map(n => n.id);
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => i + a);

test('realistic reverse traversal retains twelve nodes with only two mounted', () => {
  const history = new SeenPath();
  let earliest = 12;
  for (const [from, to] of [[7,12], [7,10], [5,8], [3,6], [1,4], [1,2], [7,12]]) {
    const result = history.merge(windowOf(range(from, to)));
    earliest = Math.min(earliest, from);
    assert.deepEqual(ids(result), range(earliest, 12).map(String));
    assert.equal(result.mounted, to - from + 1);
    assert.equal(result.nodes.filter(n => !n.cached).length, result.mounted);
    assert.equal(result.segments, 1);
    for (const n of result.nodes) assert.equal(n.parent, n === result.nodes[0] ? null : String(n.id - 1));
  }
});

test('disjoint observations remain disconnected until an actual bridge exists', () => {
  const history = new SeenPath();
  history.merge(windowOf([5,6]));
  const split = history.merge(windowOf([1,2]));
  assert.equal(split.segments, 2);
  assert.deepEqual(split.nodes.filter(n => !n.parent).map(n => n.id), ['5','1']);
  const joined = history.merge(windowOf([2,3,4,5]));
  assert.deepEqual(ids(joined), ['1','2','3','4','5','6']);
  assert.equal(joined.segments, 1);
});

test('new answer replaces conflicting suffix without manufacturing a fork', () => {
  const history = new SeenPath();
  history.merge(windowOf([1,2,3,4]));
  const updated = history.merge(windowOf([1,8]));
  assert.equal(updated.changed, true);
  assert.deepEqual(ids(updated), ['1','8']);
  assert.equal(updated.nodes[1].parent, '1');
});

test('reversed order never produces a cycle', () => {
  const history = new SeenPath();
  history.merge(windowOf([1,2,3]));
  const result = history.merge(windowOf([3,2,1]));
  assert.equal(result.changed, true);
  assert.deepEqual(result.nodes.map(n => n.parent), [null,'3','2']);
});

test('live text wins over a cached copy, duplicate prompt text does not collapse IDs', () => {
  const history = new SeenPath();
  history.merge(windowOf([1,2,3,4]));
  const update = windowOf([4,5]);
  update.nodes[0].text = '补全后的回答';
  const map = history.merge(update);
  assert.deepEqual(ids(map), ['1','2','3','4','5']);
  assert.equal(map.nodes[3].text, '补全后的回答');
});

test('conversation change, return and disconnect discard previous content', () => {
  const history = new SeenPath();
  history.merge(windowOf([1,2,3]));
  assert.deepEqual(ids(history.merge(windowOf([2,3], 'b'))), ['2','3']);
  assert.deepEqual(ids(history.merge(windowOf([1,2]))), ['1','2']);
  history.clear();
  assert.deepEqual(ids(history.merge(windowOf([2]))), ['2']);
});

test('arbitrary window order converges with overlapping observations', () => {
  for (let stride = 1; stride < 31; stride++) {
    const history = new SeenPath();
    let result;
    for (let i = 0; i < 31; i++) {
      const start = (i * stride) % 31;
      result = history.merge(windowOf(range(start, start + 3)));
      assert.equal(new Set(ids(result)).size, result.nodes.length);
    }
    assert.deepEqual(ids(result), range(0,33).map(String));
    assert.equal(result.segments, 1);
  }
});

test('only distinct observed answers with a matching explicit parent create a branch', () => {
  for (const parent of [undefined, 'wrong', '1']) {
    const cache = new SeenPath();
    const versions = new ObservedVersions();
    const visit = (answer, id) => {
      const map = windowOf([1,answer], id);
      map.nodes[1].explicitParent = parent;
      map.nodes[1].versionControl = true;
      return versions.apply(cache.merge(map));
    };
    assert.equal(visit(2).forks, 0);
    assert.equal(visit(2).forks, 0);
    const other = visit(4);
    assert.equal(other.forks, parent === '1' ? 1 : 0);
    if (parent === '1') {
      assert.equal(other.nodes.length, 3);
      assert.equal(other.nodes.at(-1).alternative, true);
      assert.equal(other.nodes.at(-1).parent, '1');
    }
    assert.equal(visit(6,'new').forks, 0);
  }
});
