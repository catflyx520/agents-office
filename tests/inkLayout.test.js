const fs = require('fs');
const path = require('path');
const vm = require('vm');

function load() {
  const source = fs.readFileSync(path.join(__dirname, '../client/src/inkLayout.js'), 'utf8').replace(/^export /gm, '');
  const context = {};
  vm.createContext(context);
  vm.runInContext(source + '\nthis.deskSlots = deskSlots;', context);
  return context.deskSlots;
}

test('desks fit the floor without overlapping and leave room for a growing team', () => {
  const X = 780, Y = 600;
  const rects = load()(X, Y).map((s) => (s.dir === 'x' ? [s.x, s.y, s.x + 92, s.y + 96] : [s.x, s.y, s.x + 96, s.y + 92]));
  expect(rects.length).toBeGreaterThanOrEqual(12);
  rects.forEach((a, i) => {
    expect(a[0] >= 0 && a[1] >= 0 && a[2] <= X && a[3] <= Y).toBe(true);
    rects.slice(i + 1).forEach((b) => expect(a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]).toBe(false));
  });
});

test('the first desks line the walls before rows fill the floor', () => {
  const slots = load()(780, 600);
  expect(slots[0]).toEqual({ x: 40, y: 250, dir: 'x' });
  expect(slots.slice(1, 5).every((s) => s.y === 30 && s.dir === 'y')).toBe(true);
});
