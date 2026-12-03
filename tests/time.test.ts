import { afterEach, describe, expect, it } from 'vitest';
import { copyTasks, createDefaults, startDay } from '../src/core/model';
import { calendarDayDistance, elapsedMs, formatElapsed, getDayView, getSchedule, hasClockJump, HOUR, MINUTE, parseWakeInput, realTimeLabel, toLocalInput } from '../src/core/time';
const at = (s: string) => new Date(s).getTime();
const originTz = process.env.TZ;
afterEach(() => { process.env.TZ = originTz; });
describe('timestamp-based personal clock', () => {
  it.each([
    ['2026-04-11T07:00:00+08:00', '2026-04-11T09:30:00+08:00', '02:30:00'],
    ['2026-04-11T15:00:00+08:00', '2026-04-11T17:36:00+08:00', '02:36:00'],
    ['2026-04-11T20:00:00+08:00', '2026-04-12T02:00:00+08:00', '06:00:00'],
    ['2026-04-11T07:00:00+08:00', '2026-04-12T09:00:00+08:00', '26:00:00'],
    ['2026-04-11T07:00:00+08:00', '2026-04-14T09:00:00+08:00', '74:00:00'],
  ])('%s → %s = %s', (wake, now, expected) => expect(formatElapsed(elapsedMs(at(wake), at(now)))).toBe(expected));
  it('recalculates directly after a three-hour app closure', () => {
    const wake = at('2026-04-11T07:00:00Z');
    expect(elapsedMs(wake, wake + 5 * HOUR) - elapsedMs(wake, wake + 2 * HOUR)).toBe(3 * HOUR);
  });
  it('never produces a negative time or wraps after 24 hours', () => {
    expect(formatElapsed(elapsedMs(1000, 0))).toBe('00:00:00');
    expect(formatElapsed(125 * HOUR, false)).toBe('125:00');
  });
  it('uses actual elapsed time over the spring DST gap', () => {
    process.env.TZ = 'America/New_York';
    const wake = at('2026-03-08T01:30:00-05:00'), now = at('2026-03-08T03:30:00-04:00');
    expect(formatElapsed(now - wake, false)).toBe('01:00');
    expect(realTimeLabel(now, wake)).toBe('03:30');
  });
  it('uses actual elapsed time across the repeated fall DST hour', () => {
    const wake = at('2026-11-01T01:30:00-04:00'), now = at('2026-11-01T01:30:00-05:00');
    expect(formatElapsed(now - wake, false)).toBe('01:00');
  });
  it('labels midnight and multiple calendar days correctly, including DST days', () => {
    process.env.TZ = 'Asia/Shanghai';
    const wake = at('2026-04-11T20:00:00+08:00');
    expect(realTimeLabel(wake + 6 * HOUR, wake)).toBe('次日 02:00');
    expect(realTimeLabel(wake + 48 * HOUR, wake)).toBe('4月13日 20:00');
    process.env.TZ = 'America/New_York';
    expect(calendarDayDistance(at('2026-03-09T00:15:00-04:00'), at('2026-03-08T00:15:00-05:00'))).toBe(1);
  });
  it('does not change elapsed time when the display timezone changes', () => {
    const wake = at('2026-04-11T07:00:00Z'), now = wake + 26 * HOUR;
    process.env.TZ = 'Asia/Shanghai'; const before = formatElapsed(now - wake);
    process.env.TZ = 'America/Los_Angeles'; expect(formatElapsed(now - wake)).toBe(before);
  });
  it('validates local date inputs, future dates and nonexistent DST times', () => {
    process.env.TZ = 'Asia/Shanghai'; const now = at('2026-04-11T17:36:00+08:00');
    expect(toLocalInput(parseWakeInput('2026-04-11T15:00', now))).toBe('2026-04-11T15:00');
    for (const input of ['', 'oops', '2026-02-30T15:00', '2026-04-12T15:00']) expect(() => parseWakeInput(input, now)).toThrow();
    process.env.TZ = 'America/New_York'; expect(() => parseWakeInput('2026-03-08T02:30', now)).toThrow();
  });
  it('allows choosing either occurrence of a repeated local DST time', () => {
    process.env.TZ = 'America/New_York'; const now = at('2026-11-02T12:00:00Z');
    expect(parseWakeInput('2026-11-01T01:30', now, 'later') - parseWakeInput('2026-11-01T01:30', now, 'earlier')).toBe(HOUR);
    process.env.TZ = 'Australia/Lord_Howe';
    expect(parseWakeInput('2026-04-05T01:45', now, 'later') - parseWakeInput('2026-04-05T01:45', now, 'earlier')).toBe(30 * MINUTE);
  });
  it('detects large visible wall-clock jumps without mistaking normal ticks for jumps', () => {
    expect(hasClockJump(1000, 2000, 10, 1010)).toBe(false);
    expect(hasClockJump(1000, 3_601_000, 10, 1010)).toBe(true);
    expect(hasClockJump(200_000, 0, 10, 1010)).toBe(true);
  });
});
describe('schedule projection', () => {
  const wake = at('2026-04-11T15:00:00+08:00');
  const day = () => startDay(createDefaults(wake), wake, wake).activeDay!;
  it('locates the exact task, remaining time and next task', () => {
    const view = getDayView(day(), wake + 156 * MINUTE);
    expect(view.current?.task.name).toBe('粤语词汇、听力');
    expect(view.remaining).toBe(84 * MINUTE);
    expect(view.next?.task.name).toBe('健身、午餐');
    expect(view.next?.realStart).toBe(wake + 4 * HOUR);
  });
  it('switches tasks exactly at the boundary and never marks behavior complete', () => {
    const view = getDayView(day(), wake + HOUR);
    expect(view.schedule[0].status).toBe('past');
    expect(view.schedule[1].status).toBe('current');
    expect(view.taskProgress).toBe(0);
    expect(view.schedule[0]).not.toHaveProperty('completed');
  });
  it('recalculates all real times after a wake correction and keeps the edited tasks', () => {
    const edited = day(); edited.tasks[0].durationMinutes = 90;
    const old = getSchedule(edited, wake); edited.wakeAt += 3 * HOUR;
    const next = getSchedule(edited, wake + 3 * HOUR);
    next.forEach((s, i) => expect(s.realStart - old[i].realStart).toBe(3 * HOUR));
    expect(edited.tasks[0].durationMinutes).toBe(90);
  });
  it('retains over-budget tasks while keeping planned bedtime at 16 hours', () => {
    const edited = day(); edited.tasks = [{ id: 'a', name: '长任务', durationMinutes: 1020 }];
    const view = getDayView(edited, wake + 16.5 * HOUR);
    expect(view.overplanned).toBe(HOUR); expect(view.bedtime).toBe(wake + 16 * HOUR);
    expect(view.current).not.toBeNull(); expect(view.overtime).toBe(.5 * HOUR);
  });
  it('handles an empty plan and finishes without a synthetic task', () => {
    const edited = day(); edited.tasks = [];
    const view = getDayView(edited, wake + HOUR);
    expect(view.current).toBeNull(); expect(view.next).toBeNull(); expect(view.unplanned).toBe(16 * HOUR);
    expect(getDayView(day(), wake + 26 * HOUR).elapsed).toBe(26 * HOUR);
  });
  it('owns an independent snapshot for each day', () => {
    const data = startDay(createDefaults(wake), wake, wake);
    const original = copyTasks(data.templates[0].tasks);
    data.activeDay!.tasks[0].name = '临时安排'; data.activeDay!.tasks.reverse();
    expect(data.templates[0].tasks).toEqual(original);
  });
});
