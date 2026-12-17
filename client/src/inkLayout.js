// Desk layout for the ink-wash office scene: pure data, no DOM or Three.js.

// Desk slots in fill order for a floor of X by Y: one by the left wall, the back wall, the rest of the left
// wall, then rows across the floor. A desk takes 96 along its wall and 92 out from it; the PM's desk and the
// moon gate keep the first 250 of the left wall.
export function deskSlots(X, Y) {
  const along = (from, limit) => {
    const out = [];
    for (let v = from; v + 96 <= limit - 20; v += 150) out.push(v);
    return out;
  };
  const left = along(250, Y).map((y) => ({ x: 40, y, dir: 'x' }));
  const back = along(190, X).map((x) => ({ x, y: 30, dir: 'y' }));
  const rows = [];
  for (let y = 220; y + 92 <= Y - 20; y += 190) along(190, X).forEach((x) => rows.push({ x, y, dir: 'y' }));
  return [...left.slice(0, 1), ...back, ...left.slice(1), ...rows];
}
