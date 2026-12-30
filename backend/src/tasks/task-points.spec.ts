import { splitTaskPoints } from './task-points.js';

describe('splitTaskPoints', () => {
  it('splits evenly and gives the remainder to earlier assignments', () => {
    expect(splitTaskPoints(15, ['a', 'b'])).toEqual([
      { userId: 'a', position: 0, pointsAwarded: 8 },
      { userId: 'b', position: 1, pointsAwarded: 7 },
    ]);
  });

  it('preserves zero shares when there are more assignees than points', () => {
    expect(splitTaskPoints(2, ['a', 'b', 'c'])).toEqual([
      { userId: 'a', position: 0, pointsAwarded: 1 },
      { userId: 'b', position: 1, pointsAwarded: 1 },
      { userId: 'c', position: 2, pointsAwarded: 0 },
    ]);
  });

  it('rejects invalid pools and assignments', () => {
    expect(() => splitTaskPoints(-1, ['a'])).toThrow(RangeError);
    expect(() => splitTaskPoints(1.5, ['a'])).toThrow(RangeError);
    expect(() => splitTaskPoints(1, [])).toThrow(RangeError);
    expect(() => splitTaskPoints(1, ['a', 'a'])).toThrow(RangeError);
  });
});
