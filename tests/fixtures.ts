export function legacyV1(now: number) {
  const tasks = [['早餐',60],['自定义粤语',180],['健身',120],['阅读',60],['粤语',180],['晚餐',120],['打字',60],['娱乐',180]].map(([name,durationMinutes], index) => ({ id: `legacy-${index}`, name, durationMinutes }));
  return { schemaVersion: 2, revision: 4, updatedAt: now, settings: { theme: 'dark', showSeconds: false, plannedSleepMinutes: 480, activeTemplateId: 'daily' }, templates: [{ id: 'daily', name: '我的安排', tasks, createdAt: now, updatedAt: now },{ id:'extra',name:'另一个旧模板',tasks:[],createdAt:now,updatedAt:now }], activeDay: { id: 'same-personal-day', wakeAt: now - 2 * 3600_000, templateId: 'daily', tasks: structuredClone(tasks), plannedSleepMinutes: 480, updatedAt: now }, wakeHistory: [] };
}
