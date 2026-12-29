export type TaskPointShare = { userId: string; position: number; pointsAwarded: number };

/** Splits an integer pool in assignment order, giving the remainder to earlier assignees. */
export function splitTaskPoints(total: number, assigneeIds: readonly string[]): TaskPointShare[] {
  if (!Number.isSafeInteger(total) || total < 0) {
    throw new RangeError('Task points must be a nonnegative safe integer.');
  }
  if (assigneeIds.length === 0 || new Set(assigneeIds).size !== assigneeIds.length) {
    throw new RangeError('A task needs at least one unique assignment.');
  }
  const base = Math.floor(total / assigneeIds.length);
  const remainder = total % assigneeIds.length;
  return assigneeIds.map((userId, position) => ({
    userId,
    position,
    pointsAwarded: base + (position < remainder ? 1 : 0),
  }));
}
