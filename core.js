export const STORAGE_KEY = 'daily-ledger-pwa:v1';
export const SCHEMA_VERSION = 2;
export const MAX_AMOUNT_CENTS = 9_999_999_999;
export const NOTE_MAX_LENGTH = 500;
export const CATEGORY_NAME_MAX_LENGTH = 12;
export const BUDGET_NAME_MAX_LENGTH = 20;
export const UNCATEGORIZED_ID = '__uncategorized__';

export const COLOR_PALETTE = [
  { key: 'orange', value: '#F97316', soft: '#FFF0E5' },
  { key: 'amber', value: '#D97706', soft: '#FFF5DD' },
  { key: 'rose', value: '#E05273', soft: '#FFEAF0' },
  { key: 'violet', value: '#7C5CDB', soft: '#F1ECFF' },
  { key: 'blue', value: '#3978D4', soft: '#EAF2FF' },
  { key: 'teal', value: '#168D87', soft: '#E5F7F4' },
  { key: 'green', value: '#2A8C5A', soft: '#E8F6ED' },
  { key: 'slate', value: '#667085', soft: '#EEF0F4' },
];

export const ICON_KEYS = [
  'utensils', 'coffee', 'bus', 'shopping-bag', 'package', 'gamepad', 'heart-pulse',
  'house', 'book', 'gift', 'paw', 'plane', 'briefcase', 'baby', 'dumbbell', 'tag',
];

export const DEFAULT_CATEGORIES = [
  { id: 'cat_food', name: '餐饮', icon: 'utensils', color: 'orange' },
  { id: 'cat_transport', name: '交通', icon: 'bus', color: 'blue' },
  { id: 'cat_shopping', name: '购物', icon: 'shopping-bag', color: 'rose' },
  { id: 'cat_daily', name: '日用', icon: 'package', color: 'teal' },
  { id: 'cat_fun', name: '娱乐', icon: 'gamepad', color: 'violet' },
  { id: 'cat_medical', name: '医疗', icon: 'heart-pulse', color: 'amber' },
  { id: 'cat_housing', name: '住房', icon: 'house', color: 'green' },
  { id: 'cat_other', name: '其他', icon: 'tag', color: 'slate' },
];

export function pad2(value) {
  return String(value).padStart(2, '0');
}

export function todayString(now = new Date()) {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function currentMonthString(now = new Date()) {
  return todayString(now).slice(0, 7);
}

export function isDateString(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day, 12);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

export function isMonthString(value) {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function monthOfDate(dateString) {
  return dateString.slice(0, 7);
}

export function previousMonth(monthString) {
  const [year, month] = monthString.split('-').map(Number);
  const date = new Date(year, month - 2, 1, 12);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
}

export function nextMonth(monthString) {
  const [year, month] = monthString.split('-').map(Number);
  const date = new Date(year, month, 1, 12);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
}

export function daysInMonth(monthString) {
  const [year, month] = monthString.split('-').map(Number);
  return new Date(year, month, 0, 12).getDate();
}

export function addDays(dateString, amount) {
  const [year, month, day] = dateString.split('-').map(Number);
  const date = new Date(year, month - 1, day + amount, 12);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function formatChineseDate(dateString, includeYear = false) {
  if (!isDateString(dateString)) return dateString;
  const [year, month, day] = dateString.split('-').map(Number);
  return includeYear ? `${year}年${month}月${day}日` : `${month}月${day}日`;
}

export function formatChineseMonth(monthString) {
  if (!isMonthString(monthString)) return monthString;
  const [year, month] = monthString.split('-').map(Number);
  return `${year}年${month}月`;
}

export function weekdayLabel(dateString) {
  if (!isDateString(dateString)) return '';
  const [year, month, day] = dateString.split('-').map(Number);
  return `周${'日一二三四五六'[new Date(year, month - 1, day, 12).getDay()]}`;
}

export function formatDateTime(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function formatDateTimeCN(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function parseAmountToCents(input) {
  if (input === null || input === undefined) return null;
  let text = String(input).trim();
  if (!text) return null;
  text = text.replace(/[¥￥,，\s]/g, '').replace(/^\+/, '');
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const [wholeRaw, fractionRaw = ''] = text.split('.');
  const whole = wholeRaw.replace(/^0+(?=\d)/, '') || '0';
  const fraction = (fractionRaw + '00').slice(0, 2);
  if (whole.length > 8) return null;
  const cents = Number(whole) * 100 + Number(fraction);
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > MAX_AMOUNT_CENTS) return null;
  return cents;
}

export function centsToInput(cents) {
  const value = Math.abs(Math.trunc(cents));
  const fraction = pad2(value % 100);
  return fraction === '00' ? String(Math.floor(value / 100)) : `${Math.floor(value / 100)}.${fraction.replace(/0$/, '')}`;
}

export function formatPlainAmount(cents) {
  const value = Math.abs(Math.trunc(cents));
  return `${Math.floor(value / 100)}.${pad2(value % 100)}`;
}

export function formatCurrency(cents) {
  const sign = cents < 0 ? '-' : '';
  const value = Math.abs(Math.trunc(cents));
  const yuan = Math.floor(value / 100).toLocaleString('en-US');
  return `${sign}¥${yuan}.${pad2(value % 100)}`;
}

export function formatPercent(value, digits = 1) {
  if (!Number.isFinite(value)) return '—';
  return `${value.toFixed(digits).replace(/\.0$/, '')}%`;
}

export function makeId(prefix = 'id', now = new Date()) {
  if (globalThis.crypto?.randomUUID) return `${prefix}_${globalThis.crypto.randomUUID()}`;
  const random = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${now.getTime().toString(36)}_${random}`;
}

export function getColor(colorKey) {
  return COLOR_PALETTE.find((color) => color.key === colorKey) || COLOR_PALETTE[COLOR_PALETTE.length - 1];
}

export function createInitialState(now = new Date()) {
  const timestamp = now.toISOString();
  return {
    schemaVersion: SCHEMA_VERSION,
    categories: DEFAULT_CATEGORIES.map((category, index) => ({
      ...category,
      isBuiltIn: true,
      order: index,
      archivedAt: null,
      createdAt: new Date(now.getTime() + index).toISOString(),
      updatedAt: timestamp,
    })),
    expenses: [],
    budgetPlans: [],
  };
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function defaultBudgetName(startDate, endDate) {
  if (!isDateString(startDate) || !isDateString(endDate)) return '预算计划';
  const [startYear, startMonth, startDay] = startDate.split('-').map(Number);
  const [endYear, endMonth, endDay] = endDate.split('-').map(Number);
  const left = startYear === endYear ? `${startMonth}月${startDay}日` : `${startYear}年${startMonth}月${startDay}日`;
  const right = startYear === endYear ? `${endMonth}月${endDay}日` : `${endYear}年${endMonth}月${endDay}日`;
  return `${left}–${right}预算`;
}
export function normalizeState(raw, now = new Date()) {
  if (!isPlainObject(raw)) return createInitialState(now);
  const timestamp = now.toISOString();
  const categories = [];
  const usedNames = new Set();
  const usedIds = new Set();
  const usedOrders = new Set();
  let nextOrder = 0;

  if (Array.isArray(raw.categories)) {
    for (const item of raw.categories) {
      if (!isPlainObject(item)) continue;
      const name = typeof item.name === 'string' ? Array.from(item.name.trim()).slice(0, CATEGORY_NAME_MAX_LENGTH).join('') : '';
      if (!name || usedNames.has(name.toLocaleLowerCase('zh-CN'))) continue;
      let id = typeof item.id === 'string' && item.id ? item.id : makeId('cat', now);
      if (usedIds.has(id)) id = makeId('cat', now);
      usedIds.add(id);
      usedNames.add(name.toLocaleLowerCase('zh-CN'));
      let order = Number.isSafeInteger(item.order) && item.order >= 0 && !usedOrders.has(item.order) ? item.order : null;
      if (order === null) {
        while (usedOrders.has(nextOrder)) nextOrder += 1;
        order = nextOrder;
      }
      usedOrders.add(order);
      nextOrder = Math.max(nextOrder, order + 1);
      categories.push({
        id,
        name,
        icon: ICON_KEYS.includes(item.icon) ? item.icon : 'tag',
        color: COLOR_PALETTE.some((entry) => entry.key === item.color) ? item.color : 'slate',
        isBuiltIn: Boolean(item.isBuiltIn),
        order,
        archivedAt: typeof item.archivedAt === 'string' ? item.archivedAt : null,
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : timestamp,
        updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : timestamp,
      });
    }
  }

  if (categories.length === 0) {
    categories.push({
      id: 'cat_recovery', name: '其他', icon: 'tag', color: 'slate', isBuiltIn: false, order: nextOrder,
      archivedAt: null, createdAt: timestamp, updatedAt: timestamp,
    });
  }
  if (!categories.some((category) => !category.archivedAt)) {
    categories[0].archivedAt = null;
  }

  const expenses = [];
  const expenseIds = new Set();
  if (Array.isArray(raw.expenses)) {
    for (const item of raw.expenses) {
      if (!isPlainObject(item)) continue;
      if (!Number.isSafeInteger(item.amountCents) || item.amountCents <= 0 || item.amountCents > MAX_AMOUNT_CENTS) continue;
      if (!isDateString(item.expenseDate)) continue;
      let id = typeof item.id === 'string' && item.id ? item.id : makeId('exp', now);
      if (expenseIds.has(id)) id = makeId('exp', now);
      expenseIds.add(id);
      expenses.push({
        id,
        amountCents: item.amountCents,
        categoryId: typeof item.categoryId === 'string' ? item.categoryId : UNCATEGORIZED_ID,
        note: typeof item.note === 'string' ? Array.from(item.note.trim()).slice(0, NOTE_MAX_LENGTH).join('') : '',
        expenseDate: item.expenseDate,
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : timestamp,
        updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : timestamp,
      });
    }
  }

  const budgetPlans = [];
  const usedPlanIds = new Set();
  const usedPlanNames = new Set();
  const addPlan = (item, fallbackName) => {
    if (!isPlainObject(item)) return;
    const amountCents = typeof item === 'number' ? item : item.amountCents;
    const startDate = item.startDate;
    const endDate = item.endDate;
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > MAX_AMOUNT_CENTS) return;
    if (!isDateString(startDate) || !isDateString(endDate) || startDate > endDate) return;
    let id = typeof item.id === 'string' && item.id ? item.id : makeId('budget', now);
    if (usedPlanIds.has(id)) id = makeId('budget', now);
    usedPlanIds.add(id);
    let name = typeof item.name === 'string' ? Array.from(item.name.trim()).slice(0, BUDGET_NAME_MAX_LENGTH).join('') : '';
    if (!name) name = defaultBudgetName(startDate, endDate);
    let candidate = name;
    let suffix = 2;
    while (usedPlanNames.has(candidate.toLocaleLowerCase('zh-CN'))) {
      candidate = `${name}（${suffix}）`;
      suffix += 1;
    }
    usedPlanNames.add(candidate.toLocaleLowerCase('zh-CN'));
    budgetPlans.push({
      id,
      name: candidate || fallbackName,
      amountCents,
      startDate,
      endDate,
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : timestamp,
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : timestamp,
    });
  };

  if (Array.isArray(raw.budgetPlans)) {
    for (const item of raw.budgetPlans) addPlan(item, '预算计划');
  } else if (isPlainObject(raw.budgets)) {
    for (const [month, entry] of Object.entries(raw.budgets).sort(([a], [b]) => a.localeCompare(b))) {
      if (!isMonthString(month)) continue;
      const amountCents = typeof entry === 'number' ? entry : entry?.amountCents;
      if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > MAX_AMOUNT_CENTS) continue;
      const [year, monthNumber] = month.split('-').map(Number);
      addPlan({
        id: `budget_migrated_${month}`,
        name: `${year}年${monthNumber}月预算`,
        amountCents,
        startDate: `${month}-01`,
        endDate: `${month}-${pad2(daysInMonth(month))}`,
        createdAt: typeof entry?.updatedAt === 'string' ? entry.updatedAt : timestamp,
        updatedAt: typeof entry?.updatedAt === 'string' ? entry.updatedAt : timestamp,
      }, '历史预算');
    }
  }

  return { schemaVersion: SCHEMA_VERSION, categories, expenses, budgetPlans };
}

export function getCategory(state, categoryId) {
  return state.categories.find((category) => category.id === categoryId) || null;
}

export function getCategoryName(state, categoryId) {
  return getCategory(state, categoryId)?.name || '未分类';
}

export function getCategoryUsageCount(state, categoryId) {
  return state.expenses.reduce((count, expense) => count + (expense.categoryId === categoryId ? 1 : 0), 0);
}

function categoryOrderCompare(a, b) {
  return (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER)
    || String(a.createdAt).localeCompare(String(b.createdAt));
}

export function orderedCategories(state) {
  return [...state.categories].sort(categoryOrderCompare);
}

export function activeCategories(state) {
  return state.categories.filter((category) => !category.archivedAt).sort(categoryOrderCompare);
}

export function reorderActiveCategories(state, orderedIds) {
  if (!Array.isArray(orderedIds)) throw new Error('用途顺序无效');
  const active = activeCategories(state);
  const currentIds = active.map((category) => category.id);
  if (orderedIds.length !== currentIds.length || new Set(orderedIds).size !== orderedIds.length || orderedIds.some((id) => !currentIds.includes(id))) {
    throw new Error('用途顺序已发生变化，请重试');
  }
  const slots = active.map((category) => category.order);
  const orderById = new Map(orderedIds.map((id, index) => [id, slots[index]]));
  return {
    ...state,
    categories: state.categories.map((category) => orderById.has(category.id) ? { ...category, order: orderById.get(category.id) } : category),
  };
}

export function sortExpensesNewest(expenses) {
  return [...expenses].sort((a, b) => {
    const dateOrder = b.expenseDate.localeCompare(a.expenseDate);
    if (dateOrder !== 0) return dateOrder;
    return String(b.createdAt).localeCompare(String(a.createdAt));
  });
}

export function expensesForDate(state, dateString) {
  return sortExpensesNewest(state.expenses.filter((expense) => expense.expenseDate === dateString));
}

export function expensesForMonth(state, monthString) {
  return sortExpensesNewest(state.expenses.filter((expense) => monthOfDate(expense.expenseDate) === monthString));
}

export function dailySummary(state, dateString) {
  const expenses = expensesForDate(state, dateString);
  return {
    date: dateString,
    expenses,
    count: expenses.length,
    totalCents: expenses.reduce((sum, expense) => sum + expense.amountCents, 0),
  };
}

export function monthStats(state, monthString, now = new Date()) {
  const expenses = expensesForMonth(state, monthString);
  const totalCents = expenses.reduce((sum, expense) => sum + expense.amountCents, 0);
  const currentMonth = currentMonthString(now);
  let elapsedDays = daysInMonth(monthString);
  if (monthString === currentMonth) elapsedDays = now.getDate();
  if (monthString > currentMonth) elapsedDays = 0;

  const daily = Array.from({ length: daysInMonth(monthString) }, (_, index) => ({
    day: index + 1,
    date: `${monthString}-${pad2(index + 1)}`,
    totalCents: 0,
    count: 0,
  }));
  for (const expense of expenses) {
    const day = Number(expense.expenseDate.slice(-2));
    if (daily[day - 1]) {
      daily[day - 1].totalCents += expense.amountCents;
      daily[day - 1].count += 1;
    }
  }

  const categoryMap = new Map();
  for (const expense of expenses) {
    const key = getCategory(state, expense.categoryId) ? expense.categoryId : UNCATEGORIZED_ID;
    const current = categoryMap.get(key) || { categoryId: key, totalCents: 0, count: 0 };
    current.totalCents += expense.amountCents;
    current.count += 1;
    categoryMap.set(key, current);
  }
  const categoryBreakdown = [...categoryMap.values()]
    .map((entry) => ({
      ...entry,
      categoryName: getCategoryName(state, entry.categoryId),
      color: getColor(getCategory(state, entry.categoryId)?.color).value,
      percentage: totalCents > 0 ? (entry.totalCents / totalCents) * 100 : 0,
    }))
    .sort((a, b) => b.totalCents - a.totalCents || a.categoryName.localeCompare(b.categoryName, 'zh-CN'));

  const previous = expensesForMonth(state, previousMonth(monthString));
  const previousTotalCents = previous.reduce((sum, expense) => sum + expense.amountCents, 0);
  const deltaCents = totalCents - previousTotalCents;
  return {
    month: monthString,
    expenses,
    count: expenses.length,
    totalCents,
    elapsedDays,
    averageCents: elapsedDays > 0 ? Math.round(totalCents / elapsedDays) : 0,
    previousTotalCents,
    deltaCents,
    changePercent: previousTotalCents > 0 ? (deltaCents / previousTotalCents) * 100 : null,
    daily,
    categoryBreakdown,
  };
}

export function monthDateRange(monthString) {
  if (!isMonthString(monthString)) throw new Error('月份无效');
  return { startDate: `${monthString}-01`, endDate: `${monthString}-${pad2(daysInMonth(monthString))}` };
}

export function budgetStatusForPlan(state, plan) {
  if (!plan) return null;
  const spentCents = state.expenses.reduce((sum, expense) => {
    return sum + (expense.expenseDate >= plan.startDate && expense.expenseDate <= plan.endDate ? expense.amountCents : 0);
  }, 0);
  const percentage = (spentCents / plan.amountCents) * 100;
  const status = percentage >= 100 ? 'over' : percentage >= 80 ? 'warning' : 'normal';
  return {
    planId: plan.id,
    planName: plan.name,
    startDate: plan.startDate,
    endDate: plan.endDate,
    budgetCents: plan.amountCents,
    spentCents,
    remainingCents: plan.amountCents - spentCents,
    percentage,
    status,
  };
}

export function budgetPlanTimeState(plan, today = todayString()) {
  if (today < plan.startDate) return 'upcoming';
  if (today > plan.endDate) return 'ended';
  return 'active';
}

export function budgetPlansForDate(state, dateString) {
  return state.budgetPlans.filter((plan) => dateString >= plan.startDate && dateString <= plan.endDate);
}

export function budgetPlansForMonth(state, monthString, now = new Date()) {
  if (!isMonthString(monthString)) return [];
  const today = todayString(now);
  const { startDate: monthStart, endDate: monthEnd } = monthDateRange(monthString);
  const ranks = { active: 0, upcoming: 1, ended: 2 };
  return state.budgetPlans
    .filter((plan) => plan.startDate <= monthEnd && plan.endDate >= monthStart)
    .map((plan) => ({
      ...budgetStatusForPlan(state, plan),
      timeframe: budgetPlanTimeState(plan, today),
    }))
    .sort((a, b) => {
      const rankOrder = ranks[a.timeframe] - ranks[b.timeframe];
      if (rankOrder !== 0) return rankOrder;
      if (a.timeframe === 'active') return a.endDate.localeCompare(b.endDate) || a.planName.localeCompare(b.planName, 'zh-CN');
      if (a.timeframe === 'upcoming') return a.startDate.localeCompare(b.startDate);
      return b.endDate.localeCompare(a.endDate);
    });
}

export function allBudgetPlans(state, now = new Date()) {
  const today = todayString(now);
  const ranks = { active: 0, upcoming: 1, ended: 2 };
  return state.budgetPlans
    .map((plan) => ({
      ...budgetStatusForPlan(state, plan),
      timeframe: budgetPlanTimeState(plan, today),
    }))
    .sort((a, b) => {
      const rankOrder = ranks[a.timeframe] - ranks[b.timeframe];
      if (rankOrder !== 0) return rankOrder;
      if (a.timeframe === 'upcoming') return a.startDate.localeCompare(b.startDate);
      return b.endDate.localeCompare(a.endDate) || a.planName.localeCompare(b.planName, 'zh-CN');
    });
}

function validateExpenseInput(state, input, existing, now) {
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0 || input.amountCents > MAX_AMOUNT_CENTS) {
    throw new Error('请输入有效金额，最多两位小数');
  }
  const category = getCategory(state, input.categoryId);
  if (!category) throw new Error('请选择用途');
  const keepsArchivedCategory = existing && existing.categoryId === input.categoryId && category.archivedAt;
  if (category.archivedAt && !keepsArchivedCategory) throw new Error('该用途已停用，请选择其他用途');
  if (!isDateString(input.expenseDate)) throw new Error('请选择有效日期');
  if (input.expenseDate > todayString(now)) throw new Error('花销日期不能晚于今天');
  const note = typeof input.note === 'string' ? input.note.trim() : '';
  if (Array.from(note).length > NOTE_MAX_LENGTH) throw new Error(`备注最多 ${NOTE_MAX_LENGTH} 个字符`);
  return { ...input, note };
}

export function saveExpense(state, input, now = new Date()) {
  const existing = input.id ? state.expenses.find((expense) => expense.id === input.id) : null;
  if (input.id && !existing) throw new Error('这笔账目已不存在');
  const clean = validateExpenseInput(state, input, existing, now);
  const timestamp = now.toISOString();
  const expense = {
    id: existing?.id || makeId('exp', now),
    amountCents: clean.amountCents,
    categoryId: clean.categoryId,
    note: clean.note,
    expenseDate: clean.expenseDate,
    createdAt: existing?.createdAt || timestamp,
    updatedAt: timestamp,
  };
  const expenses = existing
    ? state.expenses.map((item) => (item.id === existing.id ? expense : item))
    : [...state.expenses, expense];
  return { state: { ...state, expenses }, expense };
}

export function deleteExpense(state, expenseId) {
  if (!state.expenses.some((expense) => expense.id === expenseId)) throw new Error('这笔账目已不存在');
  return { ...state, expenses: state.expenses.filter((expense) => expense.id !== expenseId) };
}

export function saveCategory(state, input, now = new Date()) {
  const existing = input.id ? state.categories.find((category) => category.id === input.id) : null;
  if (input.id && !existing) throw new Error('该用途已不存在');
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const length = Array.from(name).length;
  if (length < 1 || length > CATEGORY_NAME_MAX_LENGTH) throw new Error(`名称需要 1–${CATEGORY_NAME_MAX_LENGTH} 个字符`);
  const normalized = name.toLocaleLowerCase('zh-CN');
  if (state.categories.some((category) => category.id !== existing?.id && category.name.toLocaleLowerCase('zh-CN') === normalized)) {
    throw new Error('已有同名用途，请换一个名称');
  }
  if (!ICON_KEYS.includes(input.icon)) throw new Error('请选择用途图标');
  if (!COLOR_PALETTE.some((color) => color.key === input.color)) throw new Error('请选择用途颜色');
  const active = input.active !== false;
  const timestamp = now.toISOString();
  const maxOrder = state.categories.reduce((maximum, item) => Math.max(maximum, Number.isSafeInteger(item.order) ? item.order : -1), -1);
  const category = {
    id: existing?.id || makeId('cat', now),
    name,
    icon: input.icon,
    color: input.color,
    isBuiltIn: existing?.isBuiltIn || false,
    order: existing?.order ?? maxOrder + 1,
    archivedAt: active ? null : (existing?.archivedAt || timestamp),
    createdAt: existing?.createdAt || timestamp,
    updatedAt: timestamp,
  };
  const categories = existing
    ? state.categories.map((item) => (item.id === existing.id ? category : item))
    : [...state.categories, category];
  if (!categories.some((item) => !item.archivedAt)) throw new Error('至少需要保留一个启用的用途');
  return { state: { ...state, categories }, category };
}

export function deleteCategory(state, categoryId) {
  if (!getCategory(state, categoryId)) throw new Error('该用途已不存在');
  if (getCategoryUsageCount(state, categoryId) > 0) throw new Error('已有账目使用该用途，只能停用，不能删除');
  const categories = state.categories.filter((category) => category.id !== categoryId);
  if (!categories.some((category) => !category.archivedAt)) throw new Error('至少需要保留一个启用的用途');
  return { ...state, categories };
}

export function saveBudgetPlan(state, input, now = new Date()) {
  const existing = input.id ? state.budgetPlans.find((plan) => plan.id === input.id) : null;
  if (input.id && !existing) throw new Error('该预算计划已不存在');
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0 || input.amountCents > MAX_AMOUNT_CENTS) {
    throw new Error('请输入有效的预算金额');
  }
  if (!isDateString(input.startDate) || !isDateString(input.endDate)) throw new Error('请选择有效的开始和结束日期');
  if (input.startDate > input.endDate) throw new Error('结束日期不能早于开始日期');
  const customName = typeof input.name === 'string' ? input.name.trim() : '';
  if (Array.from(customName).length > BUDGET_NAME_MAX_LENGTH) throw new Error(`预算名称最多 ${BUDGET_NAME_MAX_LENGTH} 个字符`);
  let name = customName || defaultBudgetName(input.startDate, input.endDate);
  const duplicate = state.budgetPlans.some((plan) => plan.id !== existing?.id && plan.name.toLocaleLowerCase('zh-CN') === name.toLocaleLowerCase('zh-CN'));
  if (duplicate) {
    if (customName) throw new Error('已有同名预算计划，请换一个名称');
    let suffix = 2;
    const baseName = name;
    while (state.budgetPlans.some((plan) => plan.id !== existing?.id && plan.name.toLocaleLowerCase('zh-CN') === name.toLocaleLowerCase('zh-CN'))) {
      name = `${baseName}（${suffix}）`;
      suffix += 1;
    }
  }
  const timestamp = now.toISOString();
  const plan = {
    id: existing?.id || makeId('budget', now),
    name,
    amountCents: input.amountCents,
    startDate: input.startDate,
    endDate: input.endDate,
    createdAt: existing?.createdAt || timestamp,
    updatedAt: timestamp,
  };
  const budgetPlans = existing
    ? state.budgetPlans.map((item) => (item.id === existing.id ? plan : item))
    : [...state.budgetPlans, plan];
  return { state: { ...state, budgetPlans }, plan };
}

export function deleteBudgetPlan(state, planId) {
  if (!state.budgetPlans.some((plan) => plan.id === planId)) throw new Error('该预算计划已不存在');
  return { ...state, budgetPlans: state.budgetPlans.filter((plan) => plan.id !== planId) };
}

export function normalizeForMatch(value) {
  return String(value ?? '').toLocaleLowerCase('zh-CN').replace(/[\s¥￥,，]/g, '');
}

function tokenMatchesExpense(state, expense, token) {
  const categoryName = getCategoryName(state, expense.categoryId);
  const note = expense.note || '';
  const fullDate = formatChineseDate(expense.expenseDate, true);
  const shortDate = formatChineseDate(expense.expenseDate, false);
  const numericToken = /^(?:[¥￥]?\d[\d,，]*(?:\.\d{1,2})?)$/.test(token);
  const plain = normalizeForMatch(formatPlainAmount(expense.amountCents));
  const plainShort = plain.replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
  const plainNoDotZero = plain.replace(/0+$/, '').replace(/\.$/, '');
  const currency = normalizeForMatch(formatCurrency(expense.amountCents));

  if (numericToken) {
    const amountToken = normalizeForMatch(token);
    if ([plain, plainShort, plainNoDotZero, currency].some((value) => value.includes(amountToken))) return true;
  }
  const needle = token.toLocaleLowerCase('zh-CN');
  return [categoryName, note, expense.expenseDate, fullDate, shortDate]
    .some((value) => String(value).toLocaleLowerCase('zh-CN').includes(needle));
}

export function searchExpenses(state, criteria = {}) {
  const keyword = typeof criteria.keyword === 'string' ? criteria.keyword.trim() : '';
  const tokens = keyword ? keyword.split(/\s+/).filter(Boolean) : [];
  const dateFrom = isDateString(criteria.dateFrom) ? criteria.dateFrom : '';
  const dateTo = isDateString(criteria.dateTo) ? criteria.dateTo : '';
  const minCents = Number.isSafeInteger(criteria.minCents) ? criteria.minCents : null;
  const maxCents = Number.isSafeInteger(criteria.maxCents) ? criteria.maxCents : null;
  const categoryIds = Array.isArray(criteria.categoryIds) ? criteria.categoryIds.filter(Boolean) : [];

  const items = sortExpensesNewest(state.expenses.filter((expense) => {
    if (dateFrom && expense.expenseDate < dateFrom) return false;
    if (dateTo && expense.expenseDate > dateTo) return false;
    if (minCents !== null && expense.amountCents < minCents) return false;
    if (maxCents !== null && expense.amountCents > maxCents) return false;
    if (categoryIds.length > 0) {
      const effectiveId = getCategory(state, expense.categoryId) ? expense.categoryId : UNCATEGORIZED_ID;
      if (!categoryIds.includes(effectiveId)) return false;
    }
    if (tokens.some((token) => !tokenMatchesExpense(state, expense, token))) return false;
    return true;
  }));

  return {
    items,
    count: items.length,
    totalCents: items.reduce((sum, expense) => sum + expense.amountCents, 0),
  };
}

export function validateSearchCriteria(criteria) {
  if (criteria.dateFrom && criteria.dateTo && criteria.dateFrom > criteria.dateTo) return '开始日期不能晚于结束日期';
  if (criteria.dateFrom && criteria.dateFrom > todayString()) return '开始日期不能晚于今天';
  if (criteria.dateTo && criteria.dateTo > todayString()) return '结束日期不能晚于今天';
  if (criteria.minCents !== null && criteria.maxCents !== null && criteria.minCents > criteria.maxCents) return '最低金额不能高于最高金额';
  return '';
}

export function buildReport(state, scope, period, now = new Date()) {
  if (!['day', 'month'].includes(scope)) throw new Error('导出周期无效');
  if (scope === 'day' && !isDateString(period)) throw new Error('导出日期无效');
  if (scope === 'month' && !isMonthString(period)) throw new Error('导出月份无效');
  const rows = (scope === 'day' ? expensesForDate(state, period) : expensesForMonth(state, period)).map((expense) => {
    const category = getCategory(state, expense.categoryId);
    return {
      ...expense,
      categoryName: getCategoryName(state, expense.categoryId),
      categoryColor: getColor(category?.color).value,
      categoryArchived: Boolean(category?.archivedAt),
    };
  });
  const totalCents = rows.reduce((sum, row) => sum + row.amountCents, 0);
  const categoryMap = new Map();
  const dayMap = new Map();
  for (const row of rows) {
    const categoryKey = getCategory(state, row.categoryId) ? row.categoryId : UNCATEGORIZED_ID;
    const category = categoryMap.get(categoryKey) || { categoryName: row.categoryName, categoryColor: row.categoryColor, amountCents: 0, count: 0 };
    category.amountCents += row.amountCents;
    category.count += 1;
    categoryMap.set(categoryKey, category);
    const day = dayMap.get(row.expenseDate) || { date: row.expenseDate, amountCents: 0, count: 0 };
    day.amountCents += row.amountCents;
    day.count += 1;
    dayMap.set(row.expenseDate, day);
  }
  const categorySummary = [...categoryMap.values()].sort((a, b) => b.amountCents - a.amountCents || a.categoryName.localeCompare(b.categoryName, 'zh-CN'));
  const dailySummary = [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date));
  return {
    scope,
    period,
    periodLabel: scope === 'day' ? formatChineseDate(period, true) : formatChineseMonth(period),
    title: scope === 'day' ? '花销日报' : '花销月报',
    filenameBase: scope === 'day' ? `花销日报_${period}` : `花销月报_${period}`,
    rows,
    totalCents,
    count: rows.length,
    categorySummary,
    dailySummary,
    generatedAt: now.toISOString(),
    generatedAtLabel: formatDateTimeCN(now.toISOString()),
  };
}