import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const html = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
const start = html.indexOf('function parseLength');
const end = html.indexOf('function totals', start);
assert.ok(start >= 0 && end > start, 'Production geometry functions must remain extractable');
const sandbox = { module: { exports: {} } };
vm.runInNewContext(`${html.slice(start, end)};module.exports={parseLength,parseOptional,calcRect,polygonCalc,calcLShape,isBalcony,weightedArea};`, sandbox);
const { parseLength, parseOptional, calcRect, polygonCalc, calcLShape, weightedArea } = sandbox.module.exports;
const wall = (length, direction) => ({ length: String(length), direction });

test('rectangle 5 × 4 has area 20 m² and perimeter 18 m', () => {
  const result = calcRect({ rectangle: { length: '5', width: '4', checks: ['', '', '', ''] } });
  assert.equal(result.status, 'measured');
  assert.equal(result.area, 20);
  assert.equal(result.perimeter, 18);
});

test('L-shaped room with 2 × 2 cutout has area 20 m²', () => {
  const result = calcLShape([wall(6, 'right'), wall(4, 'down'), wall(4, 'left'), wall(2, 'up'), wall(2, 'left'), wall(2, 'up')]);
  assert.equal(result.status, 'measured');
  assert.equal(result.area, 20);
  assert.equal(result.perimeter, 20);
});

test('orthogonal polygon uses shoelace area and sums wall lengths', () => {
  const result = polygonCalc([wall(5, 'right'), wall(4, 'down'), wall(5, 'left'), wall(4, 'up')], 'orthogonal');
  assert.equal(result.area, 20);
  assert.equal(result.perimeter, 18);
});

test('open orthogonal contour is rejected without an area', () => {
  const result = polygonCalc([wall(5, 'right'), wall(4, 'down'), wall(4, 'left'), wall(3, 'up')], 'orthogonal');
  assert.equal(result.status, 'error');
  assert.match(result.message, /не замкнут/);
  assert.equal('area' in result, false);
});

test('self-intersecting orthogonal contour is rejected', () => {
  const result = polygonCalc([wall(4, 'right'), wall(4, 'down'), wall(2, 'left'), wall(2, 'up'), wall(4, 'right'), wall(4, 'up'), wall(6, 'left'), wall(2, 'down')], 'orthogonal');
  assert.equal(result.status, 'error');
  assert.match(result.message, /Самопересечение/);
});

test('comma, point, meters and centimeters are parsed', () => {
  assert.equal(parseLength('2,75 м'), 2.75);
  assert.equal(parseLength('2.75'), 2.75);
  assert.equal(parseLength('275 см'), 2.75);
  assert.equal(parseOptional('98,56'), 98.56);
});

test('zero and negative wall lengths are not measured', () => {
  for (const length of ['0', '-1']) {
    const result = calcRect({ rectangle: { length, width: '4', checks: ['', '', '', ''] } });
    assert.equal(result.status, 'error');
    assert.equal('area' in result, false);
  }
});

test('balcony coefficient affects accounted area only', () => {
  const room = { name: 'Лоджия', isBalcony: true, coefficient: 0.5 };
  const measured = { status: 'measured', area: 10 };
  assert.equal(weightedArea(room, measured), 5);
  assert.equal(weightedArea({ ...room, coefficient: 0 }, measured), 0);
  assert.equal(weightedArea({ ...room, coefficient: 1 }, measured), 10);
});
