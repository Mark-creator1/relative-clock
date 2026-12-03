import { afterEach, describe, expect, it } from 'vitest';
import { createDefaults } from '../src/core/model';
import { containsMinute, currentTask, formatClock, hasClockJump, HOUR, intervalDuration, MINUTE, moveTask, parseClock, parseWakeInput, personalMinute, rangeLabel, sortTasks, validateSchedule } from '../src/core/time';
const wake = Date.parse('2026-12-04T21:00:00+08:00');
const originalTimezone = process.env.TZ;
afterEach(() => { process.env.TZ = originalTimezone; });
describe('07:00 personal wall clock', () => {
  it.each([[0,'07:00'],[1,'08:00'],[2,'09:00'],[4,'11:00'],[6,'13:00'],[10,'17:00'],[13,'20:00'],[16,'23:00'],[17,'00:00'],[24,'07:00'],[26,'09:00'],[72,'07:00']])('after %i hours shows %s without creating a new day', (hours, expected) => {
    const data = createDefaults(wake), id = data.day.id;
    expect(formatClock(personalMinute(data.day, wake + hours * HOUR))).toBe(expected); expect(data.day.id).toBe(id);
  });
  it('accounts for the wake timestamp seconds exactly', () => {
    const data = createDefaults(wake + 42_000);
    expect(formatClock(personalMinute(data.day, wake + MINUTE))).toBe('07:00');
    expect(formatClock(personalMinute(data.day, wake + MINUTE + 42_000))).toBe('07:01');
  });
  it('recalculates after closure and never relies on an accumulated timer', () => {
    const data = createDefaults(wake); expect(personalMinute(data.day, wake + 5 * HOUR) - personalMinute(data.day, wake + 2 * HOUR)).toBe(180);
  });
  it('supports custom starts and clamps a future wake record without silently rewriting it', () => {
    const data = createDefaults(wake); data.day.startMinutes = 570;
    expect(formatClock(personalMinute(data.day, wake + 20 * HOUR))).toBe('05:30');
    expect(personalMinute(data.day, wake - HOUR)).toBe(570); expect(data.day.wakeAt).toBe(wake);
  });
  it('uses absolute elapsed time through spring and fall DST transitions', () => {
    const data = createDefaults(Date.parse('2026-03-08T01:30:00-05:00'));
    expect(personalMinute(data.day, Date.parse('2026-03-08T03:30:00-04:00'))).toBe(480);
    data.day.wakeAt = Date.parse('2026-11-01T01:30:00-04:00');
    expect(personalMinute(data.day, Date.parse('2026-11-01T01:30:00-05:00'))).toBe(480);
  });
  it('rejects invalid local wake dates and distinguishes repeated DST times', () => {
    process.env.TZ = 'America/New_York';
    expect(() => parseWakeInput('2026-03-08T02:30', wake)).toThrow();
    expect(parseWakeInput('2026-11-01T01:30', wake, 'later') - parseWakeInput('2026-11-01T01:30', wake)).toBe(HOUR);
    for (const value of ['', 'oops', '2026-02-30T10:00', '2027-01-01T10:00']) expect(() => parseWakeInput(value, wake)).toThrow();
  });
  it('detects device time jumps', () => {
    expect(hasClockJump(0, 1000, 0, 1000)).toBe(false); expect(hasClockJump(0, 1_000_000, 0, 1000)).toBe(true);
  });
});
describe('explicit wall-clock schedules', () => {
  it('selects a current task by clock time independently of completion', () => {
    const data = createDefaults(wake), current = currentTask(data.tasks, data.day, wake + 2 * HOUR)!;
    expect(current.name).toBe('粤语 · 词汇、听力'); data.day.completedTaskIds.push(current.id);
    expect(currentTask(data.tasks, data.day, wake + 2 * HOUR)?.id).toBe(current.id);
    expect(currentTask(data.tasks, data.day, wake + 4 * HOUR)?.name).toBe('健身、午餐');
  });
  it('selects cross-midnight tasks on either side of midnight', () => {
    const task = { id: 'a', name: '阅读', startMinute: 1380, endMinute: 60 };
    expect(containsMinute(task, 1439)).toBe(true); expect(containsMinute(task, 0)).toBe(true); expect(containsMinute(task, 60)).toBe(false);
    expect(rangeLabel(task)).toBe('23:00 — 次日 01:00');
  });
  it('allows gaps and an empty schedule', () => {
    const data = createDefaults(wake); data.tasks = [];
    expect(() => validateSchedule(data.tasks, data.rest)).not.toThrow(); expect(currentTask(data.tasks, data.day, wake)).toBeNull();
  });
  it('rejects zero durations, task overlap and rest overlap', () => {
    const data = createDefaults(wake);
    expect(() => validateSchedule([{ ...data.tasks[0], endMinute: 420 }], data.rest)).toThrow();
    expect(() => validateSchedule([{ ...data.tasks[0], endMinute: 500 }, data.tasks[1]], data.rest)).toThrow('重叠');
    expect(() => validateSchedule([{ ...data.tasks[0], startMinute: 1370, endMinute: 30 }], data.rest)).toThrow('重叠');
  });
  it('sorts relative to the personal start and reorders stable ids while preserving durations', () => {
    const data = createDefaults(wake), a = data.tasks[0], b = data.tasks[1];
    const reordered = moveTask(data.tasks, b.id, -1, 420);
    expect(reordered[0].id).toBe(b.id); expect(reordered[0].startMinute).toBe(420); expect(intervalDuration(reordered[0])).toBe(180);
    expect(reordered[1].id).toBe(a.id); expect(intervalDuration(reordered[1])).toBe(60);
    expect(() => validateSchedule(reordered, data.rest)).not.toThrow();
    expect(sortTasks(data.tasks, 660)[0].id).toBe(data.tasks[2].id);
  });
  it.each(['24:00','07:60','7:00','00:00:00',''])('rejects invalid clock input %s', value => expect(() => parseClock(value)).toThrow());
});
