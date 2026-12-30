import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const taskModal = await readFile(new URL('../src/components/tasks/TaskModal.tsx', import.meta.url), 'utf8');
const taskForm = await readFile(new URL('../src/components/tasks/TaskForm.tsx', import.meta.url), 'utf8');

test('task modal uses a pinned header/footer and responsive two-column desktop form', () => {
  assert.match(taskModal, /flex w-full max-h-\[calc\(100dvh-2rem\)\]/);
  assert.match(taskModal, /md:w-\[90vw\]/);
  assert.match(taskModal, /lg:w-\[60vw\] lg:max-w-\[1100px\]/);
  assert.match(taskModal, /shrink-0 items-center justify-between border-b/);
  assert.match(taskForm, /grid min-h-0 flex-1 grid-cols-1 gap-6 overflow-y-auto[\s\S]*lg:grid-cols-2/);
  assert.match(taskForm, /shrink-0 gap-3 border-t border-slate-100 bg-white/);
});
