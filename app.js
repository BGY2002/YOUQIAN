import {
  STORAGE_KEY, COLOR_PALETTE, ICON_KEYS, NOTE_MAX_LENGTH, CATEGORY_NAME_MAX_LENGTH, BUDGET_NAME_MAX_LENGTH,
  todayString, currentMonthString, monthOfDate, previousMonth, nextMonth, addDays,
  isDateString, formatCurrency, formatPlainAmount, formatPercent, formatChineseDate,
  formatChineseMonth, weekdayLabel, parseAmountToCents, centsToInput, getColor,
  createInitialState, normalizeState, getCategory, getCategoryName, getCategoryUsageCount,
  activeCategories, orderedCategories, reorderActiveCategories, dailySummary, monthStats, budgetStatusForPlan, budgetPlansForMonth,
  budgetPlansForDate, allBudgetPlans, monthDateRange, defaultBudgetName, saveExpense, deleteExpense,
  saveCategory, deleteCategory, saveBudgetPlan, deleteBudgetPlan, searchExpenses,
  validateSearchCriteria, buildReport,
} from './core.js';
import { generateReportFile, toShareFile } from './exporter.js';

const appRoot = document.getElementById('app');
const toastRoot = document.createElement('div');
toastRoot.id = 'toast-root';
toastRoot.className = 'toast-root';
toastRoot.setAttribute('aria-live', 'polite');
document.body.appendChild(toastRoot);

let storageAvailable = true;
let startupWarning = '';
let toastTimer = 0;

const emptySearch = () => ({ keyword: '', dateFrom: '', dateTo: '', categoryIds: [], minCents: null, maxCents: null });
const ui = {
  tab: 'ledger',
  selectedDate: todayString(),
  selectedMonth: currentMonthString(),
  searchOpen: false,
  search: emptySearch(),
  searchLimit: 50,
  sheet: null,
  exportBusy: false,
  lastExport: null,
  exportTimer: 0,
  exportRequestId: 0,
};

function loadInitialState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const initial = createInitialState();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
      return initial;
    }
    try {
      const parsed = JSON.parse(raw);
      const normalized = normalizeState(parsed);
      const needsMigration = parsed?.schemaVersion !== 2 || !Array.isArray(parsed?.budgetPlans);
      if (needsMigration) {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
          startupWarning = '预算已升级为可按任意时间段设置的计划。';
        } catch {
          startupWarning = '新预算数据暂未写入本地，原数据仍保留；请检查浏览器存储空间。';
        }
      }
      return normalized;
    } catch {
      try { localStorage.setItem(`${STORAGE_KEY}:recovery:${Date.now()}`, raw); } catch { /* Ignore recovery write failure. */ }
      startupWarning = '检测到本地数据异常，已保留原始副本并恢复到可用状态。';
      const recovered = createInitialState();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(recovered));
      return recovered;
    }
  } catch {
    storageAvailable = false;
    startupWarning = '本地存储当前不可用，账目无法持久保存。';
    return createInitialState();
  }
}

let state = loadInitialState();
const FAB_POSITION_KEY = 'daily-ledger-pwa:fab-position:v1';
const DEFAULT_FAB_POSITION = Object.freeze({ xRatio: 1, yRatio: 0.66 });
const FAB_DRAG_THRESHOLD = 6;
let fabDrag = null;
let suppressFabClickUntil = 0;
let fabPreference = loadFabPosition();

function loadFabPosition() {
  try {
    const raw = localStorage.getItem(FAB_POSITION_KEY);
    if (!raw) return { ...DEFAULT_FAB_POSITION };
    const parsed = JSON.parse(raw);
    if (typeof parsed?.xRatio !== 'number' || typeof parsed?.yRatio !== 'number'
      || parsed.xRatio < 0 || parsed.xRatio > 1 || parsed.yRatio < 0 || parsed.yRatio > 1) {
      return { ...DEFAULT_FAB_POSITION };
    }
    return { xRatio: parsed.xRatio, yRatio: parsed.yRatio };
  } catch {
    return { ...DEFAULT_FAB_POSITION };
  }
}

function saveFabPosition(position) {
  try {
    localStorage.setItem(FAB_POSITION_KEY, JSON.stringify(position));
    fabPreference = { ...position };
    return true;
  } catch {
    return false;
  }
}

let categoryDrag = null;
let expenseGesture = null;
let suppressExpenseClickUntil = 0;
let inputFocusSnapshot = null;
const EXPENSE_SWIPE_WIDTH = 84;
const EXPENSE_SWIPE_THRESHOLD = 42;
const LONG_PRESS_MS = 550;
const LONG_PRESS_TOLERANCE = 8;

function persistState(nextState, successMessage = '') {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
    state = nextState;
    if (successMessage) showToast(successMessage);
    return true;
  } catch {
    showToast('保存失败，请检查浏览器存储空间后重试', 'error');
    return false;
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function icon(name, extraClass = '') {
  const safeName = /^[a-z0-9-]+$/.test(name) ? name : 'tag';
  return `<svg class="icon ${extraClass}" aria-hidden="true"><use href="#i-${safeName}"></use></svg>`;
}

function showToast(message, type = 'success', duration = 3600) {
  window.clearTimeout(toastTimer);
  toastRoot.innerHTML = `<div class="toast toast--${type}">${icon(type === 'error' ? 'info' : type === 'info' ? 'info' : 'check')}<span>${escapeHtml(message)}</span></div>`;
  requestAnimationFrame(() => toastRoot.firstElementChild?.classList.add('is-visible'));
  toastTimer = window.setTimeout(() => {
    const toast = toastRoot.firstElementChild;
    if (!toast) return;
    toast.classList.remove('is-visible');
    window.setTimeout(() => { if (toastRoot.firstElementChild === toast) toastRoot.innerHTML = ''; }, 240);
  }, duration);
}

function setFormError(form, message = '') {
  let box = form.querySelector('.form-error');
  if (!box) {
    box = document.createElement('p');
    box.className = 'form-error';
    box.setAttribute('role', 'alert');
    form.querySelector('.sheet-actions, .form-actions')?.before(box) || form.append(box);
  }
  box.textContent = message;
  box.hidden = !message;
}

function relativeDayLabel(dateString, today = todayString()) {
  if (dateString === today) return '今天';
  if (dateString === addDays(today, -1)) return '昨天';
  return `${formatChineseDate(dateString)} · ${weekdayLabel(dateString)}`;
}

function budgetSeverity(status) {
  if (!status) return -1;
  return status.status === 'over' ? 2 : status.status === 'warning' ? 1 : 0;
}

function budgetEscalationMessage(before, after, dates) {
  const planIds = new Set();
  for (const date of [...new Set(dates.filter(Boolean))]) {
    budgetPlansForDate(after, date).forEach((plan) => planIds.add(plan.id));
  }
  const alerts = [];
  for (const planId of planIds) {
    const plan = after.budgetPlans.find((item) => item.id === planId);
    const beforeStatus = budgetStatusForPlan(before, plan);
    const afterStatus = budgetStatusForPlan(after, plan);
    if (budgetSeverity(afterStatus) <= Math.max(0, budgetSeverity(beforeStatus)) || !afterStatus) continue;
    if (afterStatus.status === 'over') alerts.push(`“${plan.name}”已超出 ${formatCurrency(Math.abs(afterStatus.remainingCents))}`);
    else alerts.push(`“${plan.name}”已使用 ${Math.floor(afterStatus.percentage)}%`);
  }
  return alerts.length ? `预算提醒：${alerts.join('；')}` : '';
}

function isTextEntry(element) {
  return Boolean(element?.matches?.('input:not([type="radio"]):not([type="checkbox"]):not([type="hidden"]), textarea, select'));
}

function captureInputFocus(event) {
  if (!isTextEntry(event.target)) return;
  inputFocusSnapshot = {
    element: event.target,
    scrollY: window.scrollY,
    scale: window.visualViewport?.scale || 1,
  };
}

function restoreInputViewport(event) {
  const snapshot = inputFocusSnapshot;
  if (!snapshot || event.target !== snapshot.element) return;
  window.setTimeout(() => {
    const active = document.activeElement;
    if (isTextEntry(active)) return;
    const currentScale = window.visualViewport?.scale || 1;
    if (snapshot.scale <= 1.01 && currentScale <= 1.01 && Math.abs(window.scrollY - snapshot.scrollY) > 2) {
      window.scrollTo({ top: snapshot.scrollY, behavior: 'auto' });
    }
    inputFocusSnapshot = null;
  }, 70);
}
function visibleViewport() {
  const viewport = window.visualViewport;
  return {
    left: viewport?.offsetLeft || 0,
    top: viewport?.offsetTop || 0,
    width: viewport?.width || window.innerWidth,
    height: viewport?.height || window.innerHeight,
  };
}

function getFabBounds(element = document.getElementById('global-fab')) {
  const viewport = visibleViewport();
  const width = element?.offsetWidth || 118;
  const height = element?.offsetHeight || 54;
  const margin = 12;
  const navReserve = 92;
  const minX = viewport.left + margin;
  const maxX = Math.max(minX, viewport.left + viewport.width - width - margin);
  const minY = viewport.top + 12;
  const maxY = Math.max(minY, viewport.top + viewport.height - navReserve - height);
  return { minX, maxX, minY, maxY, viewport, width, height };
}

function applyFabPosition(x, y) {
  const element = document.getElementById('global-fab');
  if (!element) return;
  element.style.left = `${Math.round(x)}px`;
  element.style.top = `${Math.round(y)}px`;
}

function positionFabFromPreference() {
  const element = document.getElementById('global-fab');
  if (!element || fabDrag) return;
  const bounds = getFabBounds(element);
  const x = bounds.minX + fabPreference.xRatio * (bounds.maxX - bounds.minX);
  const y = bounds.minY + fabPreference.yRatio * (bounds.maxY - bounds.minY);
  applyFabPosition(x, y);
}

function renderGlobalFab() {
  if (ui.searchOpen || ui.sheet) return '';
  return `<button type="button" id="global-fab" class="fab global-fab" data-global-fab data-action="add-expense" aria-label="记一笔，按住可拖动调整位置">
    <span class="fab-plus">${icon('plus')}</span><span class="fab-label">记一笔</span><span class="fab-grip">${icon('grip')}</span>
  </button>`;
}
function bottomNav() {
  const items = [
    { tab: 'ledger', label: '账目', icon: 'list' },
    { tab: 'stats', label: '统计', icon: 'chart' },
    { tab: 'categories', label: '用途', icon: 'tag' },
  ];
  return `<nav class="bottom-nav" aria-label="主导航">${items.map((item) => `
    <button type="button" class="nav-item ${ui.tab === item.tab ? 'is-active' : ''}" data-action="set-tab" data-tab="${item.tab}" aria-current="${ui.tab === item.tab ? 'page' : 'false'}">
      ${icon(item.icon)}<span>${item.label}</span>
    </button>`).join('')}</nav>`;
}

function renderTopbar(eyebrow, title, action = '') {
  return `<header class="topbar">
    <div>
      <p class="eyebrow"><span class="eyebrow-dot"></span>${escapeHtml(eyebrow)}</p>
      <h1>${escapeHtml(title)}</h1>
    </div>
    ${action}
  </header>`;
}

function renderExpenseRow(expense, options = {}) {
  const category = getCategory(state, expense.categoryId);
  const color = getColor(category?.color);
  const name = getCategoryName(state, expense.categoryId);
  const archived = category?.archivedAt;
  return `<div class="expense-swipe-row" data-expense-id="${escapeHtml(expense.id)}">
    <button type="button" class="expense-delete-action" data-action="delete-expense" data-id="${escapeHtml(expense.id)}" aria-label="删除${escapeHtml(name)}，${formatCurrency(expense.amountCents)}">${icon('trash')}<span>删除</span></button>
    <button type="button" class="expense-row" data-expense-row data-action="edit-expense" data-id="${escapeHtml(expense.id)}" aria-label="编辑${escapeHtml(name)}，${formatCurrency(expense.amountCents)}">
      <span class="category-mark" style="--cat-color:${color.value};--cat-soft:${color.soft}">${icon(category?.icon || 'tag')}</span>
      <span class="expense-copy">
        <span class="expense-name">${escapeHtml(name)}${archived ? '<em class="mini-badge">已停用</em>' : ''}</span>
        <span class="expense-note ${expense.note ? '' : 'is-empty'}">${escapeHtml(expense.note || '未填写备注')}</span>
      </span>
      <span class="expense-amount">−${formatCurrency(expense.amountCents)}</span>
      ${icon('chevron-right', 'row-chevron')}
    </button>
  </div>`;
}

function renderLedger() {
  const today = todayString();
  if (ui.selectedDate > today) ui.selectedDate = today;
  const summary = dailySummary(state, ui.selectedDate);
  const canGoNext = ui.selectedDate < today;
  return `<div class="screen ledger-screen">
    ${renderTopbar('日常账本', '把每一笔，记得清楚', `<button type="button" class="icon-button icon-button--light" data-action="open-search" aria-label="搜索全部账目">${icon('search')}</button>`)}
    <button type="button" class="search-entry" data-action="open-search">
      ${icon('search')}<span>搜索金额、用途、日期或备注</span><kbd>全部账目</kbd>
    </button>
    <section class="day-card" aria-labelledby="day-total-label">
      <div class="day-card__top">
        <button type="button" class="date-arrow" data-action="prev-date" aria-label="前一天">${icon('chevron-left')}</button>
        <label class="date-title-control">
          <span class="date-relative">${escapeHtml(relativeDayLabel(ui.selectedDate, today))}</span>
          <input id="ledger-date" class="native-date" type="date" value="${ui.selectedDate}" max="${today}" aria-label="选择账目日期">
          ${icon('calendar', 'native-date-icon')}
        </label>
        <button type="button" class="date-arrow" data-action="next-date" aria-label="后一天" ${canGoNext ? '' : 'disabled'}>${icon('chevron-right')}</button>
      </div>
      <div class="day-card__amount">
        <p id="day-total-label">当日总花费</p>
        <strong>${formatCurrency(summary.totalCents)}</strong>
        <span>${summary.count ? `共 ${summary.count} 笔账目` : '这一天还没有花销'}</span>
      </div>
      <div class="day-card__footer">
        <span><i class="status-dot"></i>${summary.count ? '已按最新记录自动汇总' : '点一下加号，记下第一笔'}</span>
        <button type="button" class="text-button text-button--on-green" data-action="open-export" data-scope="day" data-period="${ui.selectedDate}" ${summary.count ? '' : 'disabled'}>${icon('download')}导出日报</button>
      </div>
    </section>
    <section class="section-block" aria-labelledby="day-detail-title">
      <div class="section-heading">
        <div><p class="eyebrow">DETAILS</p><h2 id="day-detail-title">${ui.selectedDate === today ? '今日明细' : '当日明细'}</h2></div>
        <span class="count-pill">${summary.count} 笔</span>
      </div>
      ${summary.count ? `<div class="expense-list">${summary.expenses.map((expense) => renderExpenseRow(expense)).join('')}</div>` : `
        <div class="empty-state">
          <div class="empty-state__art">${icon('receipt')}</div>
          <h3>这一天还很安静</h3>
          <p>记录一笔花销，当日总额会自动计算。</p>
          <button type="button" class="secondary-button" data-action="add-expense">${icon('plus')}记一笔</button>
        </div>`}
    </section>
    <div class="fab-space"></div>
  </div>`;
}

function changeSummaryText(stats) {
  if (stats.previousTotalCents === 0) return '上月无消费';
  if (stats.deltaCents === 0) return '与上月持平';
  const sign = stats.deltaCents > 0 ? '+' : '−';
  return `较上月 ${sign}${formatCurrency(Math.abs(stats.deltaCents))} · ${sign}${formatPercent(Math.abs(stats.changePercent || 0))}`;
}

function budgetTimeframeLabel(timeframe) {
  if (timeframe === 'upcoming') return '即将开始';
  if (timeframe === 'ended') return '已结束';
  return '进行中';
}

function renderBudgetPlanCard(plan) {
  const statusLabel = plan.status === 'over' ? '已超支' : plan.status === 'warning' ? '接近上限' : plan.timeframe === 'upcoming' ? '尚未开始' : '预算充足';
  return `<article class="budget-card budget-plan-card budget-card--${plan.status}">
    <div class="budget-plan-head">
      <div class="budget-plan-title"><span class="plan-state plan-state--${plan.timeframe}">${budgetTimeframeLabel(plan.timeframe)}</span><h3>${escapeHtml(plan.planName)}</h3><p>${formatChineseDate(plan.startDate, true)} – ${formatChineseDate(plan.endDate, true)}</p></div>
      <button type="button" class="round-edit" data-action="open-budget" data-id="${escapeHtml(plan.planId)}" aria-label="修改${escapeHtml(plan.planName)}">${icon('edit')}</button>
    </div>
    <div class="budget-numbers">
      <div><span>${plan.remainingCents >= 0 ? '还可使用' : '已经超出'}</span><strong>${formatCurrency(Math.abs(plan.remainingCents))}</strong></div>
      <p>${formatCurrency(plan.spentCents)} <span>/ ${formatCurrency(plan.budgetCents)}</span></p>
    </div>
    <div class="budget-progress" role="progressbar" aria-label="${escapeHtml(plan.planName)}预算使用进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(Math.min(100, plan.percentage))}"><i style="width:${Math.min(100, plan.percentage)}%"></i></div>
    <div class="budget-caption"><span>计划期累计已使用 ${formatPercent(plan.percentage)}</span><span>${statusLabel}</span></div>
  </article>`;
}

function renderBudgetSection(plans) {
  return `<section class="budget-section">
    <div class="section-heading budget-section-heading">
      <div><p class="eyebrow">BUDGET PLANS</p><h2>预算计划</h2></div>
      <button type="button" class="budget-manage-link" data-action="open-budget-manager">管理全部${icon('chevron-right')}</button>
    </div>
    ${plans.length ? plans.map(renderBudgetPlanCard).join('') : `<div class="budget-card budget-card--empty"><div class="card-heading-row"><div><h3>这个月还没有预算计划</h3><p class="budget-empty-copy">可以只给某几天、一次旅行或任意一段日期设置预算；不同计划可以重叠。</p></div><span class="budget-empty-icon">${icon('wallet')}</span></div></div>`}
    <button type="button" class="add-budget-inline" data-action="open-budget">${icon('plus')}新建预算计划</button>
  </section>`;
}
function renderStats() {
  const today = todayString();
  const currentMonth = currentMonthString();
  if (ui.selectedMonth > currentMonth) ui.selectedMonth = currentMonth;
  const stats = monthStats(state, ui.selectedMonth);
  const monthBudgetPlans = budgetPlansForMonth(state, ui.selectedMonth);
  const maxDaily = Math.max(1, ...stats.daily.map((day) => day.totalCents));
  const canNext = ui.selectedMonth < currentMonth;
  const changePositive = stats.deltaCents > 0;
  const budgetMarkup = renderBudgetSection(monthBudgetPlans);

  return `<div class="screen stats-screen">
    ${renderTopbar('消费洞察', '月度统计', `<button type="button" class="icon-button icon-button--light" data-action="open-export" data-scope="month" data-period="${ui.selectedMonth}" aria-label="导出本月账目" ${stats.count ? '' : 'disabled'}>${icon('download')}</button>`)}
    <div class="month-navigator">
      <button type="button" class="date-arrow" data-action="prev-month" aria-label="上个月">${icon('chevron-left')}</button>
      <label class="month-title-control"><span>${formatChineseMonth(ui.selectedMonth)}</span><input id="stats-month" class="native-date native-month" type="month" value="${ui.selectedMonth}" max="${currentMonth}" aria-label="选择统计月份">${icon('calendar', 'native-date-icon')}</label>
      <button type="button" class="date-arrow" data-action="next-month" aria-label="下个月" ${canNext ? '' : 'disabled'}>${icon('chevron-right')}</button>
    </div>
    <section class="stat-hero">
      <p>本月总花费</p>
      <strong>${formatCurrency(stats.totalCents)}</strong>
      <span class="change-pill ${changePositive ? 'is-up' : stats.deltaCents < 0 ? 'is-down' : ''}">${escapeHtml(changeSummaryText(stats))}</span>
      <div class="stat-grid">
        <div><span>消费笔数</span><b>${stats.count}<small> 笔</small></b></div>
        <div><span>日均消费</span><b>${formatCurrency(stats.averageCents)}</b></div>
      </div>
      <div class="stat-hero__foot"><span>日均按当月已过 ${stats.elapsedDays} 天计算</span><button type="button" data-action="open-export" data-scope="month" data-period="${ui.selectedMonth}" ${stats.count ? '' : 'disabled'}>${icon('share')}导出月报</button></div>
    </section>
    ${budgetMarkup}
    <section class="panel-card trend-card">
      <div class="card-heading-row"><div><p class="eyebrow">DAILY TREND</p><h2>每日消费趋势</h2></div><span class="card-caption">最高 ${formatCurrency(maxDaily === 1 && stats.totalCents === 0 ? 0 : maxDaily)}</span></div>
      <div class="bar-scroll" tabindex="0" aria-label="每日消费柱状图，可横向滚动">
        <div class="bar-chart" style="width:${stats.daily.length * 34}px">
          ${stats.daily.map((day) => {
            const height = day.totalCents > 0 ? Math.max(5, (day.totalCents / maxDaily) * 100) : 0;
            const future = day.date > today;
            return `<div class="bar-column ${future ? 'is-future' : ''}" title="${formatChineseDate(day.date)}：${formatCurrency(day.totalCents)}，${day.count} 笔" aria-label="${formatChineseDate(day.date)}，${formatCurrency(day.totalCents)}，${day.count} 笔">
              <div class="bar-track"><i style="height:${height}%"></i></div><span>${day.day}</span>
            </div>`;
          }).join('')}
        </div>
      </div>
    </section>
    <section class="panel-card category-stats-card">
      <div class="card-heading-row"><div><p class="eyebrow">BY PURPOSE</p><h2>用途占比</h2></div><span class="card-caption">${stats.categoryBreakdown.length} 个用途</span></div>
      ${stats.categoryBreakdown.length ? `<div class="category-stats-list">${stats.categoryBreakdown.map((item) => {
        const category = getCategory(state, item.categoryId);
        return `<div class="category-stat-row">
          <span class="category-mark category-mark--small" style="--cat-color:${item.color};--cat-soft:${getColor(category?.color).soft}">${icon(category?.icon || 'tag')}</span>
          <div class="category-stat-main"><div><b>${escapeHtml(item.categoryName)}</b><span>${item.count} 笔</span><strong>${formatCurrency(item.totalCents)}</strong></div><div class="share-track"><i style="width:${Math.max(1, item.percentage)}%;background:${item.color}"></i></div><small>${formatPercent(item.percentage)}</small></div>
        </div>`;
      }).join('')}</div>` : `<div class="mini-empty"><span>${icon('chart')}</span><p>本月还没有可统计的账目</p></div>`}
    </section>
    <div class="fab-space"></div>
  </div>`;
}

function renderCategoryList(list, sortable = false) {
  return list.map((category) => {
    const color = getColor(category.color);
    const used = getCategoryUsageCount(state, category.id);
    const row = `<button type="button" class="category-manage-row" data-action="edit-category" data-id="${escapeHtml(category.id)}">
      <span class="category-mark" style="--cat-color:${color.value};--cat-soft:${color.soft}">${icon(category.icon)}</span>
      <span class="category-manage-copy"><b>${escapeHtml(category.name)}</b><small>${used ? `${used} 笔账目使用` : '尚未使用'}</small></span>
      ${category.archivedAt ? '<span class="state-badge">已停用</span>' : `<span class="state-badge state-badge--active">启用中</span>`}
      ${icon('chevron-right', 'row-chevron')}
    </button>`;
    if (!sortable) return row;
    return `<div class="category-sort-row" data-category-id="${escapeHtml(category.id)}">
      <button type="button" class="category-drag-handle" data-drag-handle data-id="${escapeHtml(category.id)}" aria-label="拖动调整${escapeHtml(category.name)}的顺序，或使用上下方向键" title="按住拖动，方向键微调">${icon('grip')}</button>
      ${row}
    </div>`;
  }).join('');
}

function renderCategories() {
  const enabled = activeCategories(state);
  const archived = orderedCategories(state).filter((category) => category.archivedAt);
  return `<div class="screen categories-screen">
    ${renderTopbar('我的分类方式', '用途管理', `<button type="button" class="primary-button primary-button--compact" data-action="add-category">${icon('plus')}新增用途</button>`)}
    <div class="info-banner">${icon('info')}<p>按住左侧把手拖动，可调整记账时的用途顺序；也可以聚焦把手后使用上下方向键。改名或换样式后，历史账目会同步更新。</p></div>
    <section class="section-block">
      <div class="section-heading"><div><p class="eyebrow">ACTIVE</p><h2>启用中的用途</h2></div><span class="count-pill">${enabled.length} 个</span></div>
      <div class="category-manage-list category-sort-list">${renderCategoryList(enabled, true)}</div>
    </section>
    ${archived.length ? `<section class="section-block"><div class="section-heading"><div><p class="eyebrow">ARCHIVED</p><h2>已停用用途</h2></div><span class="count-pill">${archived.length} 个</span></div><div class="category-manage-list">${renderCategoryList(archived)}</div></section>` : ''}
    <div class="tip-card"><span>${icon('check')}</span><div><b>至少保留一个启用用途</b><p>停用用途仍会出现在统计、搜索和导出报告里。</p></div></div>
    <div class="fab-space"></div>
  </div>`;
}

function renderActiveTab() {
  if (ui.tab === 'stats') return renderStats();
  if (ui.tab === 'categories') return renderCategories();
  return renderLedger();
}
function searchFilterCount(criteria = ui.search) {
  let count = 0;
  if (criteria.dateFrom || criteria.dateTo) count += 1;
  if (criteria.categoryIds.length) count += 1;
  if (criteria.minCents !== null || criteria.maxCents !== null) count += 1;
  return count;
}

function renderSearchChips() {
  const criteria = ui.search;
  const chips = [];
  if (criteria.dateFrom || criteria.dateTo) {
    const label = criteria.dateFrom && criteria.dateTo
      ? `${formatChineseDate(criteria.dateFrom)}–${formatChineseDate(criteria.dateTo)}`
      : criteria.dateFrom ? `${formatChineseDate(criteria.dateFrom)}起` : `截至${formatChineseDate(criteria.dateTo)}`;
    chips.push(`<span class="filter-chip">${icon('calendar')}${escapeHtml(label)}</span>`);
  }
  if (criteria.categoryIds.length) {
    const names = criteria.categoryIds.slice(0, 2).map((id) => getCategoryName(state, id));
    if (criteria.categoryIds.length > 2) names.push(`等 ${criteria.categoryIds.length} 个`);
    chips.push(`<span class="filter-chip">${icon('tag')}${escapeHtml(names.join('、'))}</span>`);
  }
  if (criteria.minCents !== null || criteria.maxCents !== null) {
    const label = criteria.minCents !== null && criteria.maxCents !== null
      ? `${formatCurrency(criteria.minCents)}–${formatCurrency(criteria.maxCents)}`
      : criteria.minCents !== null ? `不低于 ${formatCurrency(criteria.minCents)}` : `不高于 ${formatCurrency(criteria.maxCents)}`;
    chips.push(`<span class="filter-chip">${icon('wallet')}${escapeHtml(label)}</span>`);
  }
  return chips.join('');
}

function paginateSearchResults(items, limit) {
  const groups = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (!last || last.date !== item.expenseDate) groups.push({ date: item.expenseDate, items: [item] });
    else last.items.push(item);
  }
  const visible = [];
  let displayedCount = 0;
  for (const group of groups) {
    if (visible.length > 0 && displayedCount >= limit) break;
    visible.push(group);
    displayedCount += group.items.length;
  }
  return { groups: visible, displayedCount, hasMore: displayedCount < items.length };
}

function renderSearchResults() {
  const result = searchExpenses(state, ui.search);
  if (!result.count) {
    const hasCondition = Boolean(ui.search.keyword.trim() || searchFilterCount(ui.search));
    return `<div class="search-result-empty">
      <div class="empty-state__art">${icon('search')}</div>
      <h3>${hasCondition ? '没有找到符合条件的账目' : '还没有可以搜索的账目'}</h3>
      <p>${hasCondition ? '换一个关键词，或者减少一些筛选条件再试试。' : '记下第一笔花销后，就可以在这里按金额、用途、日期和备注查找。'}</p>
      ${hasCondition ? `<button type="button" class="secondary-button" data-action="clear-search">清空全部条件</button>` : ''}
    </div>`;
  }
  const paged = paginateSearchResults(result.items, ui.searchLimit);
  const groups = paged.groups.map((group) => {
    const subtotal = group.items.reduce((sum, item) => sum + item.amountCents, 0);
    return `<section class="search-day-group">
      <div class="search-day-heading"><b>${escapeHtml(formatChineseDate(group.date, true))} · ${weekdayLabel(group.date)}</b><span>${group.items.length} 笔 · ${formatCurrency(subtotal)}</span></div>
      <div class="expense-list">${group.items.map((expense) => renderExpenseRow(expense)).join('')}</div>
    </section>`;
  }).join('');
  return `<div class="search-summary"><div><span>匹配账目</span><strong>${result.count}<small> 笔</small></strong></div><div><span>匹配合计</span><strong>${formatCurrency(result.totalCents)}</strong></div></div>
    ${groups}
    ${paged.hasMore ? `<button type="button" class="load-more-button" data-action="load-more-search">加载更多 <span>剩余 ${result.count - paged.displayedCount} 笔</span></button>` : `<p class="search-end-note">已显示全部 ${result.count} 笔匹配账目</p>`}`;
}

function refreshSearchResults() {
  const container = document.getElementById('search-results');
  if (container) container.innerHTML = renderSearchResults();
  const inlineClear = document.getElementById('search-inline-clear');
  if (inlineClear) inlineClear.hidden = !ui.search.keyword;
}

function renderSearchPage() {
  const filterCount = searchFilterCount();
  const activeChips = renderSearchChips();
  return `<div class="screen search-screen">
    <header class="search-topbar">
      <button type="button" class="icon-button" data-action="close-search" aria-label="返回账目">${icon('arrow-left')}</button>
      <div><p class="eyebrow">SEARCH ALL</p><h1>搜索账目</h1></div>
      <span class="search-scope-badge">全部历史</span>
    </header>
    <div class="search-input-wrap">
      ${icon('search')}
      <input id="search-keyword" type="search" value="${escapeHtml(ui.search.keyword)}" placeholder="金额、用途、日期或备注" autocomplete="off" enterkeyhint="search" aria-label="搜索关键词">
      <button type="button" id="search-inline-clear" class="input-clear" data-action="clear-keyword" aria-label="清空关键词" ${ui.search.keyword ? '' : 'hidden'}>${icon('close')}</button>
    </div>
    <div class="search-toolbar">
      <button type="button" class="filter-button ${filterCount ? 'is-active' : ''}" data-action="open-search-filters">${icon('filter')}筛选${filterCount ? `<b>${filterCount}</b>` : ''}</button>
      <div class="active-filter-chips">${activeChips}</div>
      ${(filterCount || ui.search.keyword) ? `<button type="button" class="clear-all-button" data-action="clear-search">清空</button>` : ''}
    </div>
    <section id="search-results" class="search-results" aria-live="polite">${renderSearchResults()}</section>
  </div>`;
}

function inputValue(name, value, placeholder = '', extra = '') {
  return `<input name="${name}" value="${escapeHtml(value ?? '')}" placeholder="${escapeHtml(placeholder)}" ${extra}>`;
}

function renderExpenseSheet(sheet) {
  const expense = sheet.expenseId ? state.expenses.find((item) => item.id === sheet.expenseId) : null;
  const active = activeCategories(state);
  const selectedCategoryId = sheet.categoryId || expense?.categoryId || active[0]?.id || '';
  const options = [...active];
  if (expense) {
    const existingCategory = getCategory(state, expense.categoryId);
    if (existingCategory?.archivedAt) options.unshift(existingCategory);
  }
  return `<form id="expense-form" class="sheet-form" novalidate>
    <input type="hidden" name="id" value="${escapeHtml(expense?.id || '')}">
    <div class="sheet-header"><div><p class="eyebrow">${expense ? 'EDIT EXPENSE' : 'NEW EXPENSE'}</p><h2 id="sheet-title">${expense ? '编辑这笔花销' : '记一笔花销'}</h2></div><button type="button" class="icon-button" data-action="close-sheet" aria-label="关闭">${icon('close')}</button></div>
    <div class="amount-field"><label for="expense-amount">金额</label><div><span>¥</span><input id="expense-amount" name="amount" value="${escapeHtml(expense ? centsToInput(expense.amountCents) : '')}" placeholder="0.00" inputmode="decimal" autocomplete="off" enterkeyhint="next" aria-describedby="amount-hint"><small>CNY</small></div><p id="amount-hint">最多两位小数</p></div>
    <fieldset class="field-group"><legend>花费用途</legend><div class="category-choice-grid">${options.map((category) => {
      const color = getColor(category.color);
      return `<label class="category-choice" style="--cat-color:${color.value};--cat-soft:${color.soft}"><input type="radio" name="categoryId" value="${escapeHtml(category.id)}" ${category.id === selectedCategoryId ? 'checked' : ''}><span>${icon(category.icon)}<b>${escapeHtml(category.name)}</b>${category.archivedAt ? '<small>已停用</small>' : ''}</span></label>`;
    }).join('')}</div></fieldset>
    <label class="field field--large"><span>日期</span><input name="expenseDate" type="date" value="${expense?.expenseDate || sheet.defaultDate || todayString()}" max="${todayString()}" required></label>
    <label class="field field--large"><span>备注 <small>选填</small></span><textarea name="note" placeholder="例如：和朋友吃午饭，点了牛肉面" maxlength="${NOTE_MAX_LENGTH}" autocomplete="off">${escapeHtml(expense?.note || '')}</textarea></label>
    <p class="note-counter"><span id="note-count">${Array.from(expense?.note || '').length}</span> / ${NOTE_MAX_LENGTH} 字</p>
    <p class="form-error" role="alert" hidden></p>
    <div class="sheet-actions">
      ${expense ? `<button type="button" class="danger-text-button" data-action="delete-expense" data-id="${escapeHtml(expense.id)}">${icon('trash')}删除</button>` : '<span></span>'}
      <div class="action-pair"><button type="button" class="secondary-button" data-action="close-sheet">取消</button><button type="submit" class="primary-button">${icon('check')}${expense ? '保存修改' : '保存账目'}</button></div>
    </div>
  </form>`;
}

function renderBudgetSheet(sheet) {
  const existing = sheet.planId ? state.budgetPlans.find((plan) => plan.id === sheet.planId) : null;
  const copyFrom = sheet.copyFromId ? state.budgetPlans.find((plan) => plan.id === sheet.copyFromId) : null;
  const source = existing || copyFrom;
  const range = source ? { startDate: source.startDate, endDate: source.endDate } : monthDateRange(ui.selectedMonth);
  const title = existing ? '编辑预算计划' : copyFrom ? '复制预算计划' : '新建预算计划';
  const initialName = existing ? existing.name : copyFrom ? sheet.copyName : '';
  return `<form id="budget-form" class="sheet-form" novalidate>
    <input type="hidden" name="id" value="${escapeHtml(existing?.id || '')}">
    <input type="hidden" name="returnToManager" value="${sheet.returnToManager ? 'yes' : ''}">
    <div class="sheet-header"><div><p class="eyebrow">BUDGET PLAN</p><h2 id="sheet-title">${title}</h2></div><button type="button" class="icon-button" data-action="close-sheet" aria-label="关闭">${icon('close')}</button></div>
    <p class="sheet-intro">起止日期当天都计入计划。预算只用于提醒，不会限制记账；多个计划可以重叠并分别统计。</p>
    <div class="filter-quick-row budget-preset-row"><span>快捷时段</span><div><button type="button" data-action="budget-date-preset" data-preset="week">本周</button><button type="button" data-action="budget-date-preset" data-preset="month">本月</button><button type="button" data-action="budget-date-preset" data-preset="next-month">下月</button><button type="button" data-action="budget-date-preset" data-preset="quarter">本季度</button><button type="button" data-action="budget-date-preset" data-preset="year">本年</button><button type="button" data-action="budget-date-preset" data-preset="selected-month">所选月</button></div></div>
    <div class="two-column-fields budget-date-fields"><label class="field"><span>开始日期</span><input name="startDate" type="date" value="${range.startDate}" required></label><label class="field"><span>结束日期</span><input name="endDate" type="date" value="${range.endDate}" required></label></div>
    <label class="field field--large"><span>预算名称 <small>选填，最多 ${BUDGET_NAME_MAX_LENGTH} 字</small></span><input name="name" value="${escapeHtml(initialName)}" placeholder="留空将按日期自动命名" maxlength="${BUDGET_NAME_MAX_LENGTH}" autocomplete="off"></label>
    <label class="field field--large"><span>计划预算金额</span><div class="money-input"><b>¥</b><input name="amount" value="${escapeHtml(source ? centsToInput(source.amountCents) : '')}" placeholder="例如 1500" inputmode="decimal" autocomplete="off"></div></label>
    <p class="budget-range-preview">${icon('calendar')}计划范围：<b id="budget-range-text">${formatChineseDate(range.startDate, true)} – ${formatChineseDate(range.endDate, true)}</b></p>
    <p class="form-error" role="alert" hidden></p>
    <div class="sheet-actions">
      ${existing ? `<button type="button" class="danger-text-button" data-action="remove-budget-plan" data-id="${escapeHtml(existing.id)}">${icon('trash')}删除计划</button>` : '<span></span>'}
      <div class="action-pair"><button type="button" class="secondary-button" data-action="close-sheet">取消</button><button type="submit" class="primary-button">${icon('check')}${existing ? '保存修改' : '创建计划'}</button></div>
    </div>
  </form>`;
}

function renderBudgetManagerSheet() {
  const plans = allBudgetPlans(state);
  const labels = { active: '进行中', upcoming: '即将开始', ended: '已结束' };
  return `<div class="budget-manager">
    <div class="sheet-header"><div><p class="eyebrow">ALL PLANS</p><h2 id="sheet-title">全部预算计划</h2></div><button type="button" class="icon-button" data-action="close-sheet" aria-label="关闭">${icon('close')}</button></div>
    <p class="sheet-intro">按“进行中、即将开始、已结束”排列。修改计划时间或金额后，使用进度会立即重新计算。</p>
    ${plans.length ? `<div class="budget-manager-list">${plans.map((plan) => `<article class="budget-manager-item budget-manager-item--${plan.status}">
      <button type="button" class="budget-manager-main" data-action="open-budget" data-id="${escapeHtml(plan.planId)}" data-return="manager"><span class="plan-state plan-state--${plan.timeframe}">${labels[plan.timeframe]}</span><b>${escapeHtml(plan.planName)}</b><small>${formatChineseDate(plan.startDate, true)} – ${formatChineseDate(plan.endDate, true)}</small><em>${formatCurrency(plan.spentCents)} / ${formatCurrency(plan.budgetCents)}</em></button>
      <button type="button" class="budget-copy-button" data-action="copy-budget-plan" data-id="${escapeHtml(plan.planId)}" aria-label="复制${escapeHtml(plan.planName)}">${icon('plus')}<span>复制</span></button>
    </article>`).join('')}</div>` : `<div class="mini-empty budget-manager-empty"><span>${icon('wallet')}</span><p>还没有预算计划</p></div>`}
    <button type="button" class="primary-button budget-manager-add" data-action="open-budget" data-return="manager">${icon('plus')}新建预算计划</button>
  </div>`;
}

function iconOptionGrid(selected) {
  return ICON_KEYS.map((key) => `<label class="icon-choice"><input type="radio" name="icon" value="${key}" ${key === selected ? 'checked' : ''}><span>${icon(key)}</span><small class="sr-only">${key}</small></label>`).join('');
}

function renderCategorySheet(sheet) {
  const existing = sheet.categoryId ? getCategory(state, sheet.categoryId) : null;
  const selectedIcon = existing?.icon || 'tag';
  const selectedColor = existing?.color || 'green';
  const used = existing ? getCategoryUsageCount(state, existing.id) : 0;
  return `<form id="category-form" class="sheet-form" novalidate>
    <input type="hidden" name="id" value="${escapeHtml(existing?.id || '')}">
    <div class="sheet-header"><div><p class="eyebrow">${existing ? 'EDIT PURPOSE' : 'NEW PURPOSE'}</p><h2 id="sheet-title">${existing ? '编辑用途' : '新增用途'}</h2></div><button type="button" class="icon-button" data-action="close-sheet" aria-label="关闭">${icon('close')}</button></div>
    <label class="field field--large"><span>用途名称</span><input name="name" value="${escapeHtml(existing?.name || '')}" placeholder="例如：宠物、学习" maxlength="${CATEGORY_NAME_MAX_LENGTH}" autocomplete="off" autofocus></label>
    <fieldset class="field-group"><legend>选择图标</legend><div class="icon-choice-grid">${iconOptionGrid(selectedIcon)}</div></fieldset>
    <fieldset class="field-group"><legend>选择颜色</legend><div class="color-choice-grid">${COLOR_PALETTE.map((color) => `<label class="color-choice" style="--swatch:${color.value}"><input type="radio" name="color" value="${color.key}" ${color.key === selectedColor ? 'checked' : ''}><span></span><small class="sr-only">${color.key}</small></label>`).join('')}</div></fieldset>
    <label class="toggle-row"><span><b>启用这个用途</b><small>关闭后不会出现在新账目中</small></span><input type="checkbox" name="active" value="yes" ${!existing?.archivedAt ? 'checked' : ''}><i></i></label>
    ${existing ? `<p class="usage-note">${used ? `已有 ${used} 笔历史账目使用此用途，因此可以停用但不能删除。` : '还没有账目使用这个用途，可以安全删除。'}</p>` : ''}
    <p class="form-error" role="alert" hidden></p>
    <div class="sheet-actions">
      ${existing && used === 0 ? `<button type="button" class="danger-text-button" data-action="delete-category" data-id="${escapeHtml(existing.id)}">${icon('trash')}删除</button>` : '<span></span>'}
      <div class="action-pair"><button type="button" class="secondary-button" data-action="close-sheet">取消</button><button type="submit" class="primary-button">${icon('check')}${existing ? '保存修改' : '创建用途'}</button></div>
    </div>
  </form>`;
}
function formatFileSize(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function renderExportSheet(sheet) {
  const report = buildReport(state, sheet.scope, sheet.period);
  const periodName = sheet.scope === 'day' ? '这一天的' : '这个月的';
  const exported = ui.lastExport || sheet.exported || null;
  if (exported) {
    return `<div class="sheet-header"><div><p class="eyebrow">FILE READY</p><h2 id="sheet-title">文件已生成</h2></div><button type="button" class="icon-button" data-action="close-sheet" aria-label="关闭" ${ui.exportBusy ? 'disabled' : ''}>${icon('close')}</button></div>
      <div class="export-ready-card"><span class="export-file-icon">${icon(exported.format === 'pdf' ? 'receipt' : 'chart')}</span><div><b>${escapeHtml(exported.filename)}</b><small>${exported.format === 'pdf' ? 'PDF 文档' : 'Excel 工作簿'} · ${formatFileSize(exported.blob.size)}</small></div><i>${icon('check')}</i></div>
      ${sheet.error ? `<div class="inline-notice inline-notice--red">${icon('info')}${escapeHtml(sheet.error)}</div>` : ''}
      <div class="inline-notice inline-notice--amber">${icon('info')}<span>文件只暂存在当前页面内存中，不会保存到应用存储或导出历史。分享、取消、保存或关闭后立即清除，10 分钟未操作也会自动清除。</span></div>
      <div class="export-ready-actions"><button type="button" class="primary-button" data-action="share-generated">${icon('share')}分享到其他应用</button><button type="button" class="secondary-button" data-action="save-generated">${icon('download')}手动保存</button></div>`;
  }
  return `<form id="export-form" class="sheet-form" novalidate>
    <div class="sheet-header"><div><p class="eyebrow">EXPORT REPORT</p><h2 id="sheet-title">导出${sheet.scope === 'day' ? '日报' : '月报'}</h2></div><button type="button" class="icon-button" data-action="close-sheet" aria-label="关闭" ${ui.exportBusy ? 'disabled' : ''}>${icon('close')}</button></div>
    <div class="export-period-card"><span>${icon(sheet.scope === 'day' ? 'calendar' : 'chart')}</span><div><small>导出周期</small><b>${escapeHtml(report.periodLabel)}</b></div><div class="export-period-total"><small>${periodName}总花费</small><strong>${formatCurrency(report.totalCents)}</strong></div></div>
    <fieldset class="field-group"><legend>选择文件格式</legend><div class="format-choice-grid">
      <label class="format-choice"><input type="radio" name="format" value="pdf" ${sheet.format !== 'xlsx' ? 'checked' : ''}><span class="format-glyph format-glyph--pdf">PDF</span><div><b>PDF 报告</b><small>适合直接阅读、打印和转发</small></div></label>
      <label class="format-choice"><input type="radio" name="format" value="xlsx" ${sheet.format === 'xlsx' ? 'checked' : ''}><span class="format-glyph format-glyph--xlsx">XLS</span><div><b>Excel 表格</b><small>可继续计算、排序和编辑</small></div></label>
    </div></fieldset>
    <div class="export-preview"><div><span>包含内容</span><b>${report.count} 笔账目 · 用途名称 · 金额 · 备注${sheet.scope === 'month' ? ' · 每日小计' : ''}</b></div><p>${icon('info')}导出包含${periodName}全部账目，不受搜索或筛选条件影响。生成的文件只临时存在内存中。</p></div>
    ${sheet.error ? `<div class="inline-notice inline-notice--red">${icon('info')}${escapeHtml(sheet.error)}</div>` : ''}
    <div class="form-error" role="alert" hidden></div>
    <div class="sheet-actions"><span></span><div class="action-pair"><button type="button" class="secondary-button" data-action="close-sheet" ${ui.exportBusy ? 'disabled' : ''}>取消</button><button type="submit" class="primary-button primary-button--generate" ${ui.exportBusy ? 'disabled' : ''}>${ui.exportBusy ? '<i class="spinner" aria-hidden="true"></i>正在生成…' : `${icon('download')}生成文件`}</button></div></div>
  </form>`;
}

function renderExportSaveSheet(sheet) {
  const exported = sheet.exported || ui.lastExport;
  return `<div class="sheet-header"><div><p class="eyebrow">SAVE LOCAL FILE</p><h2 id="sheet-title">无法直接分享</h2></div><button type="button" class="icon-button" data-action="decline-save" aria-label="关闭">${icon('close')}</button></div>
    <div class="save-choice-illustration"><span>${icon('share')}</span><i>${icon('arrow-left')}</i><span>${icon('download')}</span></div>
    <p class="save-choice-copy">当前浏览器或系统没有完成文件分享。是否将 <b>${escapeHtml(exported?.filename || '报告文件')}</b> 保存到手机本地？保存后可以在微信或 QQ 中选择该文件发送。</p>
    <div class="inline-notice inline-notice--amber">${icon('info')}<span>选择“保存到本地”后，系统下载的文件由你在文件管理中手动删除；应用不会保留副本。选择“暂不保存”会立即清除临时文件。</span></div>
    <div class="save-choice-actions"><button type="button" class="secondary-button" data-action="decline-save">暂不保存</button><button type="button" class="primary-button" data-action="save-generated">${icon('download')}保存到本地</button></div>`;
}

function renderSearchFilterSheet() {
  const criteria = ui.search;
  const selected = new Set(criteria.categoryIds);
  const today = todayString();
  const currentMonth = currentMonthString();
  const prevMonth = previousMonth(currentMonth);
  return `<form id="search-filter-form" class="sheet-form" novalidate>
    <div class="sheet-header"><div><p class="eyebrow">FILTERS</p><h2 id="sheet-title">筛选账目</h2></div><button type="button" class="icon-button" data-action="close-sheet" aria-label="关闭">${icon('close')}</button></div>
    <div class="filter-quick-row"><span>快捷日期</span><div><button type="button" data-action="search-date-preset" data-preset="today">今天</button><button type="button" data-action="search-date-preset" data-preset="month">本月</button><button type="button" data-action="search-date-preset" data-preset="last-month">上月</button></div></div>
    <div class="two-column-fields filter-date-fields"><label class="field"><span>开始日期</span><input name="dateFrom" type="date" value="${criteria.dateFrom}" max="${today}"></label><label class="field"><span>结束日期</span><input name="dateTo" type="date" value="${criteria.dateTo}" max="${today}"></label></div>
    <label class="field field--large"><span>最低金额</span><div class="money-input"><b>¥</b><input name="minAmount" value="${criteria.minCents !== null ? centsToInput(criteria.minCents) : ''}" placeholder="不限" inputmode="decimal" autocomplete="off"></div></label>
    <label class="field field--large"><span>最高金额</span><div class="money-input"><b>¥</b><input name="maxAmount" value="${criteria.maxCents !== null ? centsToInput(criteria.maxCents) : ''}" placeholder="不限" inputmode="decimal" autocomplete="off"></div></label>
    <fieldset class="field-group"><legend>指定用途 <small>不勾选代表全部，可多选</small></legend><div class="filter-category-grid">${orderedCategories(state).map((category) => {
      const color = getColor(category.color);
      return `<label class="filter-category-choice" style="--cat-color:${color.value};--cat-soft:${color.soft}"><input type="checkbox" name="categoryIds" value="${escapeHtml(category.id)}" ${selected.has(category.id) ? 'checked' : ''}><span>${icon(category.icon)}<b>${escapeHtml(category.name)}</b>${category.archivedAt ? '<small>已停用</small>' : ''}</span></label>`;
    }).join('')}</div></fieldset>
    <p class="form-error" role="alert" hidden></p>
    <div class="sheet-actions"><button type="button" class="text-button" data-action="reset-search-filters">恢复默认</button><div class="action-pair"><button type="button" class="secondary-button" data-action="close-sheet">取消</button><button type="submit" class="primary-button">${icon('filter')}应用筛选</button></div></div>
  </form>`;
}

function renderConfirmSheet(sheet) {
  return `<div class="confirm-content"><span class="confirm-icon ${sheet.danger ? 'confirm-icon--danger' : ''}">${icon(sheet.danger ? 'trash' : 'info')}</span><h2 id="sheet-title">${escapeHtml(sheet.title)}</h2><p>${escapeHtml(sheet.message)}</p><div class="save-choice-actions"><button type="button" class="secondary-button" data-action="close-sheet">取消</button><button type="button" class="${sheet.danger ? 'danger-button' : 'primary-button'}" data-action="confirm-sheet">${escapeHtml(sheet.confirmLabel || '确认')}</button></div></div>`;
}

function renderSheet() {
  const sheet = ui.sheet;
  if (!sheet) return '';
  let content = '';
  let extraClass = '';
  if (sheet.type === 'expense') content = renderExpenseSheet(sheet);
  if (sheet.type === 'budget') content = renderBudgetSheet(sheet);
  if (sheet.type === 'budgetManager') { content = renderBudgetManagerSheet(); extraClass = ' bottom-sheet--tall'; }
  if (sheet.type === 'category') content = renderCategorySheet(sheet);
  if (sheet.type === 'searchFilters') { content = renderSearchFilterSheet(); extraClass = ' bottom-sheet--tall'; }
  if (sheet.type === 'export') content = renderExportSheet(sheet);
  if (sheet.type === 'exportSave') content = renderExportSaveSheet(sheet);
  if (sheet.type === 'confirm') content = renderConfirmSheet(sheet);
  return `<div class="sheet-layer"><button type="button" class="sheet-backdrop" data-action="close-sheet" aria-label="关闭弹窗" ${ui.exportBusy ? 'disabled' : ''}></button><section class="bottom-sheet${extraClass}" role="dialog" aria-modal="true" aria-labelledby="sheet-title">${content}</section></div>`;
}

function render() {
  const today = todayString();
  if (ui.selectedDate > today) ui.selectedDate = today;
  if (ui.selectedMonth > currentMonthString()) ui.selectedMonth = currentMonthString();
  appRoot.innerHTML = ui.searchOpen
    ? renderSearchPage()
    : `<div class="app-frame">${renderActiveTab()}${bottomNav()}${renderGlobalFab()}</div>${renderSheet()}`;
  if (ui.searchOpen) appRoot.insertAdjacentHTML('beforeend', renderSheet());
  document.body.classList.toggle('has-sheet', Boolean(ui.sheet));
  document.body.classList.toggle('is-search-open', ui.searchOpen);
  requestAnimationFrame(() => {
    positionFabFromPreference();
    if (!ui.sheet) return;
    const target = appRoot.querySelector('.bottom-sheet [autofocus]') || appRoot.querySelector('.bottom-sheet input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"])');
    if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
  });
}

function closeSheet() {
  if (ui.exportBusy) return;
  if (ui.sheet?.type === 'export' || ui.sheet?.type === 'exportSave') releaseExport('sheet-closed');
  ui.sheet = null;
  render();
}

function openSheet(sheet) {
  ui.sheet = sheet;
  render();
}
function openExpenseSheet(expenseId = '') {
  const expense = expenseId ? state.expenses.find((item) => item.id === expenseId) : null;
  if (expenseId && !expense) { showToast('这笔账目已不存在', 'error'); return; }
  const defaultDate = ui.tab === 'ledger' && ui.selectedDate <= todayString() ? ui.selectedDate : todayString();
  openSheet({ type: 'expense', expenseId: expense?.id || '', defaultDate, categoryId: expense?.categoryId || '' });
}

function openCategorySheet(categoryId = '') {
  const category = categoryId ? getCategory(state, categoryId) : null;
  if (categoryId && !category) { showToast('该用途已不存在', 'error'); return; }
  openSheet({ type: 'category', categoryId: category?.id || '' });
}

function openBudgetSheet(planId = '', options = {}) {
  const plan = planId ? state.budgetPlans.find((item) => item.id === planId) : null;
  if (planId && !plan) { showToast('该预算计划已不存在', 'error'); return; }
  openSheet({
    type: 'budget',
    planId: plan?.id || '',
    copyFromId: options.copyFromId || '',
    copyName: options.copyName || '',
    returnToManager: Boolean(options.returnToManager),
  });
}

function nextBudgetCopyName(source) {
  const suffix = ' 副本';
  const base = `${Array.from(source.name).slice(0, BUDGET_NAME_MAX_LENGTH - Array.from(suffix).length).join('')}${suffix}`;
  let candidate = base;
  let number = 2;
  const names = new Set(state.budgetPlans.map((plan) => plan.name.toLocaleLowerCase('zh-CN')));
  while (names.has(candidate.toLocaleLowerCase('zh-CN'))) {
    const tail = ` ${number}`;
    candidate = `${Array.from(base).slice(0, BUDGET_NAME_MAX_LENGTH - Array.from(tail).length).join('')}${tail}`;
    number += 1;
  }
  return candidate;
}

function openBudgetManager() {
  openSheet({ type: 'budgetManager' });
}

function openExportSheet(scope, period) {
  const report = buildReport(state, scope, period);
  if (!report.count) { showToast('该周期没有可导出的账目', 'info'); return; }
  releaseExport('new-export');
  openSheet({ type: 'export', scope, period, format: 'pdf', exported: null, error: '' });
}

function openConfirm(options) {
  openSheet({ type: 'confirm', ...options });
}

function handleExpenseSubmit(form) {
  const data = new FormData(form);
  const amountCents = parseAmountToCents(data.get('amount'));
  if (amountCents === null) { setFormError(form, '请输入大于 0 的金额，最多两位小数'); form.elements.amount?.focus(); return; }
  const note = String(data.get('note') || '');
  if (Array.from(note).length > NOTE_MAX_LENGTH) { setFormError(form, `备注最多 ${NOTE_MAX_LENGTH} 个字符`); return; }
  const input = {
    id: String(data.get('id') || '') || undefined,
    amountCents,
    categoryId: String(data.get('categoryId') || ''),
    note,
    expenseDate: String(data.get('expenseDate') || ''),
  };
  try {
    const existing = input.id ? state.expenses.find((item) => item.id === input.id) : null;
    const before = state;
    const result = saveExpense(before, input);
    const alertMessage = budgetEscalationMessage(before, result.state, [existing?.expenseDate, result.expense.expenseDate]);
    if (!persistState(result.state)) return;
    ui.sheet = null;
    if (!ui.searchOpen) {
      ui.tab = 'ledger';
      ui.selectedDate = result.expense.expenseDate;
      ui.selectedMonth = monthOfDate(result.expense.expenseDate);
    }
    render();
    showToast(existing ? '账目已更新' : '已记下这笔花销');
    if (alertMessage) window.setTimeout(() => showToast(alertMessage, 'info', 5200), 700);
  } catch (error) {
    setFormError(form, error.message || '保存失败，请重试');
  }
}

function handleCategorySubmit(form) {
  const data = new FormData(form);
  const input = {
    id: String(data.get('id') || '') || undefined,
    name: String(data.get('name') || ''),
    icon: String(data.get('icon') || ''),
    color: String(data.get('color') || ''),
    active: data.get('active') === 'yes',
  };
  try {
    const result = saveCategory(state, input);
    if (!persistState(result.state)) return;
    ui.sheet = null;
    render();
    showToast(input.id ? '用途已更新' : '新用途已创建');
  } catch (error) {
    setFormError(form, error.message || '保存失败，请重试');
  }
}

function handleBudgetSubmit(form) {
  const data = new FormData(form);
  const amountCents = parseAmountToCents(data.get('amount'));
  if (amountCents === null) { setFormError(form, '请输入大于 0 的预算金额，最多两位小数'); form.elements.amount?.focus(); return; }
  try {
    const result = saveBudgetPlan(state, {
      id: String(data.get('id') || '') || undefined,
      name: String(data.get('name') || ''),
      amountCents,
      startDate: String(data.get('startDate') || ''),
      endDate: String(data.get('endDate') || ''),
    });
    if (!persistState(result.state)) return;
    const returnToManager = data.get('returnToManager') === 'yes';
    if (returnToManager) openSheet({ type: 'budgetManager' });
    else { ui.sheet = null; render(); }
    showToast(data.get('id') ? '预算计划已更新' : '预算计划已创建');
  } catch (error) {
    setFormError(form, error.message || '预算保存失败');
  }
}

function handleSearchFilterSubmit(form) {
  const data = new FormData(form);
  const readOptionalAmount = (raw) => {
    const text = String(raw || '').trim();
    if (!text) return null;
    return parseAmountToCents(text);
  };
  const minCents = readOptionalAmount(data.get('minAmount'));
  const maxCents = readOptionalAmount(data.get('maxAmount'));
  if (String(data.get('minAmount') || '').trim() && minCents === null) { setFormError(form, '最低金额格式不正确'); return; }
  if (String(data.get('maxAmount') || '').trim() && maxCents === null) { setFormError(form, '最高金额格式不正确'); return; }
  const criteria = {
    ...ui.search,
    dateFrom: String(data.get('dateFrom') || ''),
    dateTo: String(data.get('dateTo') || ''),
    categoryIds: data.getAll('categoryIds').map(String),
    minCents,
    maxCents,
  };
  const validation = validateSearchCriteria(criteria);
  if (validation) { setFormError(form, validation); return; }
  ui.search = criteria;
  ui.searchLimit = 50;
  ui.sheet = null;
  render();
}

function applySearchDatePreset(preset, form) {
  if (!form) return;
  const today = todayString();
  const month = currentMonthString();
  let from = '';
  let to = '';
  if (preset === 'today') { from = today; to = today; }
  if (preset === 'month') { from = `${month}-01`; to = today; }
  if (preset === 'last-month') {
    const prev = previousMonth(month);
    const [year, mon] = prev.split('-').map(Number);
    from = `${prev}-01`;
    to = `${prev}-${String(new Date(year, mon, 0, 12).getDate()).padStart(2, '0')}`;
  }
  form.elements.dateFrom.value = from;
  form.elements.dateTo.value = to;
  setFormError(form, '');
}

function updateBudgetRangePreview(form) {
  const preview = form?.querySelector('#budget-range-text');
  if (!preview) return;
  const start = form.elements.startDate?.value;
  const end = form.elements.endDate?.value;
  if (isDateString(start) && isDateString(end) && start <= end) preview.textContent = `${formatChineseDate(start, true)} – ${formatChineseDate(end, true)}`;
}

function applyBudgetDatePreset(preset, form) {
  if (!form) return;
  const today = todayString();
  const current = new Date();
  const month = currentMonthString(current);
  const monthNumber = current.getMonth() + 1;
  let range = monthDateRange(ui.selectedMonth);
  if (preset === 'week') {
    const weekday = current.getDay();
    const start = addDays(today, weekday === 0 ? -6 : 1 - weekday);
    range = { startDate: start, endDate: addDays(start, 6) };
  } else if (preset === 'month') {
    range = monthDateRange(month);
  } else if (preset === 'next-month') {
    range = monthDateRange(nextMonth(month));
  } else if (preset === 'quarter') {
    const startMonth = Math.floor((monthNumber - 1) / 3) * 3 + 1;
    const endMonth = startMonth + 2;
    const startMonthString = `${current.getFullYear()}-${String(startMonth).padStart(2, '0')}`;
    const endMonthString = `${current.getFullYear()}-${String(endMonth).padStart(2, '0')}`;
    range = { startDate: monthDateRange(startMonthString).startDate, endDate: monthDateRange(endMonthString).endDate };
  } else if (preset === 'year') {
    range = { startDate: `${current.getFullYear()}-01-01`, endDate: `${current.getFullYear()}-12-31` };
  } else if (preset === 'selected-month') {
    range = monthDateRange(ui.selectedMonth);
  }
  form.elements.startDate.value = range.startDate;
  form.elements.endDate.value = range.endDate;
  updateBudgetRangePreview(form);
  setFormError(form, '');
}
function moveCategoryWithKeyboard(categoryId, delta) {
  const active = activeCategories(state);
  const ids = active.map((category) => category.id);
  const index = ids.indexOf(categoryId);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= ids.length) return;
  [ids[index], ids[target]] = [ids[target], ids[index]];
  try {
    const next = reorderActiveCategories(state, ids);
    if (!persistState(next)) return;
    const name = getCategoryName(state, categoryId);
    render();
    const handles = [...document.querySelectorAll('[data-drag-handle]')];
    handles.find((handle) => handle.dataset.id === categoryId)?.focus({ preventScroll: false });
    showToast(`${name}已移动到第 ${target + 1} 位`, 'info', 2200);
  } catch (error) {
    showToast(error.message || '用途排序失败', 'error');
  }
}

function beginCategoryDrag(event, handle) {
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  const row = handle.closest('.category-sort-row');
  const list = row?.closest('.category-sort-list');
  if (!row || !list) return;
  event.preventDefault();
  closeOpenExpenseSwipe();
  categoryDrag = {
    pointerId: event.pointerId,
    handle,
    row,
    list,
    startY: event.clientY,
    id: row.dataset.categoryId,
    originalIds: [...list.querySelectorAll('.category-sort-row')].map((item) => item.dataset.categoryId),
    moved: false,
  };
  try { handle.setPointerCapture(event.pointerId); } catch { /* Pointer capture can be unavailable in older WebViews. */ }
  row.classList.add('is-dragging');
  row.style.pointerEvents = 'none';
  document.body.classList.add('is-sorting-categories');
}

function moveCategoryDrag(event) {
  if (!categoryDrag || event.pointerId !== categoryDrag.pointerId) return;
  event.preventDefault();
  if (Math.abs(event.clientY - categoryDrag.startY) > 3) categoryDrag.moved = true;
  const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('.category-sort-row');
  if (target && target !== categoryDrag.row && categoryDrag.list.contains(target)) {
    const rect = target.getBoundingClientRect();
    if (event.clientY < rect.top + rect.height / 2) categoryDrag.list.insertBefore(categoryDrag.row, target);
    else categoryDrag.list.insertBefore(categoryDrag.row, target.nextSibling);
  }
  const edge = 58;
  if (event.clientY < edge) window.scrollBy(0, -10);
  else if (event.clientY > window.innerHeight - edge) window.scrollBy(0, 10);
}

function finishCategoryDrag(event, cancelled = false) {
  if (!categoryDrag || event.pointerId !== categoryDrag.pointerId) return;
  const drag = categoryDrag;
  categoryDrag = null;
  try { drag.handle.releasePointerCapture(event.pointerId); } catch { /* Ignore when capture was not acquired. */ }
  drag.row.classList.remove('is-dragging');
  drag.row.style.pointerEvents = '';
  document.body.classList.remove('is-sorting-categories');
  if (cancelled) {
    render();
    return;
  }
  const orderedIds = [...drag.list.querySelectorAll('.category-sort-row')].map((item) => item.dataset.categoryId);
  const changed = orderedIds.some((id, index) => id !== drag.originalIds[index]);
  if (!changed) return;
  try {
    const next = reorderActiveCategories(state, orderedIds);
    if (!persistState(next)) {
      render();
      return;
    }
    const index = orderedIds.indexOf(drag.id) + 1;
    render();
    showToast(`${getCategoryName(state, drag.id)}已移动到第 ${index} 位`, 'info', 2400);
  } catch (error) {
    render();
    showToast(error.message || '用途排序保存失败', 'error');
  }
}
function setExpenseRowOffset(row, offset, animate = true) {
  if (!row) return;
  const wrapper = row.closest('.expense-swipe-row');
  if (!wrapper) return;
  row.style.transition = animate ? 'transform .2s cubic-bezier(.2,.75,.25,1)' : 'none';
  row.style.transform = `translateX(${offset}px)`;
  const open = offset <= -EXPENSE_SWIPE_THRESHOLD;
  wrapper.classList.toggle('is-open', open);
  if (Math.abs(offset) > 1) {
    wrapper.classList.add('is-swiping');
  } else if (!open) {
    window.setTimeout(() => {
      if (!wrapper.classList.contains('is-open')) wrapper.classList.remove('is-swiping');
    }, animate ? 220 : 0);
  }
}

function closeOpenExpenseSwipe(exceptId = '') {
  document.querySelectorAll('.expense-swipe-row.is-open').forEach((wrapper) => {
    if (exceptId && wrapper.dataset.expenseId === exceptId) return;
    setExpenseRowOffset(wrapper.querySelector('.expense-row'), 0);
    wrapper.classList.remove('is-open');
  });
}

function beginExpenseGesture(event, row) {
  if (!row || expenseGesture) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  const wrapper = row.closest('.expense-swipe-row');
  if (!wrapper) return;
  const wasOpen = wrapper.classList.contains('is-open');
  closeOpenExpenseSwipe(wrapper.dataset.expenseId);
  const gesture = {
    pointerId: event.pointerId,
    row,
    wrapper,
    id: wrapper.dataset.expenseId,
    startX: event.clientX,
    startY: event.clientY,
    currentX: event.clientX,
    baseOffset: wasOpen ? -EXPENSE_SWIPE_WIDTH : 0,
    swiping: false,
    moved: false,
    cancelled: false,
    longPressFired: false,
    timer: 0,
  };
  gesture.timer = window.setTimeout(() => {
    if (expenseGesture !== gesture || gesture.moved || gesture.cancelled || gesture.longPressFired) return;
    gesture.longPressFired = true;
    suppressExpenseClickUntil = Date.now() + 900;
    expenseGesture = null;
    closeOpenExpenseSwipe();
    if (navigator.vibrate) navigator.vibrate(12);
    openConfirmDeleteExpense(gesture.id);
  }, LONG_PRESS_MS);
  expenseGesture = gesture;
}

function moveExpenseGesture(event) {
  if (!expenseGesture || event.pointerId !== expenseGesture.pointerId) return;
  const gesture = expenseGesture;
  const dx = event.clientX - gesture.startX;
  const dy = event.clientY - gesture.startY;
  gesture.currentX = event.clientX;
  if (Math.abs(dy) > LONG_PRESS_TOLERANCE && Math.abs(dy) > Math.abs(dx)) {
    window.clearTimeout(gesture.timer);
    gesture.cancelled = true;
    return;
  }
  if (Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy)) {
    window.clearTimeout(gesture.timer);
    gesture.swiping = true;
    gesture.moved = true;
    if (event.cancelable) event.preventDefault();
    const offset = Math.max(-EXPENSE_SWIPE_WIDTH - 8, Math.min(0, gesture.baseOffset + dx));
    setExpenseRowOffset(gesture.row, offset, false);
  }
}

function finishExpenseGesture(event, cancelled = false) {
  if (!expenseGesture || event.pointerId !== expenseGesture.pointerId) return;
  const gesture = expenseGesture;
  expenseGesture = null;
  window.clearTimeout(gesture.timer);
  if (gesture.longPressFired) return;
  if (cancelled || gesture.cancelled) {
    if (gesture.swiping) setExpenseRowOffset(gesture.row, gesture.baseOffset, true);
    return;
  }
  if (gesture.swiping) {
    const finalOffset = Math.max(-EXPENSE_SWIPE_WIDTH - 8, Math.min(0, gesture.baseOffset + gesture.currentX - gesture.startX));
    setExpenseRowOffset(gesture.row, finalOffset <= -EXPENSE_SWIPE_THRESHOLD ? -EXPENSE_SWIPE_WIDTH : 0, true);
    suppressExpenseClickUntil = Date.now() + 280;
  } else if (gesture.baseOffset < 0) {
    setExpenseRowOffset(gesture.row, 0, true);
    suppressExpenseClickUntil = Date.now() + 280;
  }
}
function beginFabDrag(event, element) {
  if (fabDrag || (event.pointerType === 'mouse' && event.button !== 0)) return;
  const rect = element.getBoundingClientRect();
  fabDrag = {
    pointerId: event.pointerId,
    element,
    startX: event.clientX,
    startY: event.clientY,
    offsetX: event.clientX - rect.left,
    offsetY: event.clientY - rect.top,
    moved: false,
  };
  try { element.setPointerCapture(event.pointerId); } catch { /* Ignore unsupported pointer capture. */ }
}

function moveFabDrag(event) {
  if (!fabDrag || event.pointerId !== fabDrag.pointerId) return;
  const dx = event.clientX - fabDrag.startX;
  const dy = event.clientY - fabDrag.startY;
  if (!fabDrag.moved && Math.hypot(dx, dy) < FAB_DRAG_THRESHOLD) return;
  if (!fabDrag.moved) {
    fabDrag.moved = true;
    fabDrag.element.classList.add('is-dragging');
    closeOpenExpenseSwipe();
  }
  if (event.cancelable) event.preventDefault();
  const bounds = getFabBounds(fabDrag.element);
  const x = Math.max(bounds.minX, Math.min(bounds.maxX, event.clientX - fabDrag.offsetX));
  const y = Math.max(bounds.minY, Math.min(bounds.maxY, event.clientY - fabDrag.offsetY));
  applyFabPosition(x, y);
}

function finishFabDrag(event, cancelled = false) {
  if (!fabDrag || event.pointerId !== fabDrag.pointerId) return;
  const drag = fabDrag;
  fabDrag = null;
  try { drag.element.releasePointerCapture(event.pointerId); } catch { /* Ignore unsupported pointer capture. */ }
  drag.element.classList.remove('is-dragging');
  if (!drag.moved) return;
  suppressFabClickUntil = Date.now() + 350;
  if (cancelled) {
    positionFabFromPreference();
    return;
  }
  const bounds = getFabBounds(drag.element);
  const left = Number.parseFloat(drag.element.style.left) || drag.element.getBoundingClientRect().left;
  const top = Number.parseFloat(drag.element.style.top) || drag.element.getBoundingClientRect().top;
  const xRatio = bounds.maxX > bounds.minX ? Math.max(0, Math.min(1, (left - bounds.minX) / (bounds.maxX - bounds.minX))) : 0;
  const yRatio = bounds.maxY > bounds.minY ? Math.max(0, Math.min(1, (top - bounds.minY) / (bounds.maxY - bounds.minY))) : 0;
  if (saveFabPosition({ xRatio, yRatio })) showToast('已记住记账按钮的位置', 'info', 2400);
  else showToast('按钮已移动，但浏览器未能记住这个位置', 'error', 3600);
}
function clearKeywordOnly() {
  ui.search.keyword = '';
  ui.searchLimit = 50;
  const input = document.getElementById('search-keyword');
  if (input) input.value = '';
  const clear = document.getElementById('search-inline-clear');
  if (clear) clear.hidden = true;
  refreshSearchResults();
}

function openConfirmDeleteExpense(expenseId) {
  const expense = state.expenses.find((item) => item.id === expenseId);
  if (!expense) return;
  openConfirm({
    title: '删除这笔账目？',
    message: `${formatChineseDate(expense.expenseDate, true)}的 ${formatCurrency(expense.amountCents)} 记录删除后无法恢复，相关日总额、月统计和预算进度会立即重新计算。`,
    confirmLabel: '确认删除',
    danger: true,
    onConfirm: () => {
      try {
        const next = deleteExpense(state, expenseId);
        if (!persistState(next)) return;
        ui.sheet = null;
        render();
        showToast('账目已删除');
      } catch (error) {
        showToast(error.message || '删除失败', 'error');
      }
    },
  });
}

function openConfirmDeleteCategory(categoryId) {
  const category = getCategory(state, categoryId);
  if (!category) return;
  openConfirm({
    title: `删除“${category.name}”？`,
    message: '这个用途没有被任何账目使用，删除后无法恢复。',
    confirmLabel: '确认删除',
    danger: true,
    onConfirm: () => {
      try {
        const next = deleteCategory(state, categoryId);
        if (!persistState(next)) return;
        ui.sheet = null;
        render();
        showToast('用途已删除');
      } catch (error) {
        showToast(error.message || '删除失败', 'error');
      }
    },
  });
}

function openConfirmRemoveBudgetPlan(planId, returnToManager = false) {
  const plan = state.budgetPlans.find((item) => item.id === planId);
  if (!plan) return;
  openConfirm({
    title: `删除“${plan.name}”？`,
    message: '预算计划删除后无法恢复，已有账目和统计不会受到影响。',
    confirmLabel: '删除计划',
    danger: true,
    onConfirm: () => {
      try {
        const next = deleteBudgetPlan(state, planId);
        if (!persistState(next)) return;
        if (returnToManager) openSheet({ type: 'budgetManager' });
        else { ui.sheet = null; render(); }
        showToast('预算计划已删除');
      } catch (error) {
        showToast(error.message || '删除失败', 'error');
      }
    },
  });
}

function releaseExport(reason = 'manual') {
  if (ui.exportTimer) {
    window.clearTimeout(ui.exportTimer);
    ui.exportTimer = 0;
  }
  ui.exportRequestId += 1;
  const hadFile = Boolean(ui.lastExport);
  ui.lastExport = null;
  if (ui.sheet && (ui.sheet.type === 'export' || ui.sheet.type === 'exportSave')) ui.sheet.exported = null;
  document.dispatchEvent(new CustomEvent('ledger:export-release', { detail: { reason, hadFile } }));
  return hadFile;
}

function armExportExpiry(exported) {
  if (ui.exportTimer) window.clearTimeout(ui.exportTimer);
  ui.exportTimer = window.setTimeout(() => {
    if (ui.lastExport !== exported) return;
    releaseExport('timeout');
    if (ui.sheet?.type === 'export' || ui.sheet?.type === 'exportSave') ui.sheet = null;
    render();
    showToast('临时导出文件已自动清除，需要时请重新导出', 'info', 4800);
  }, 10 * 60 * 1000);
}

function downloadExport(exported) {
  if (!exported?.blob) { showToast('没有可保存的文件', 'error'); return false; }
  let url = '';
  try {
    url = URL.createObjectURL(exported.blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = exported.filename;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    if (url) URL.revokeObjectURL(url);
    showToast('浏览器未能保存文件，请重试', 'error');
    return false;
  }
}

function showSaveChoice() {
  ui.exportBusy = false;
  ui.sheet = { type: 'exportSave', exported: null };
  render();
}

function showReadyExport(exported, error = '') {
  ui.exportBusy = false;
  ui.sheet = { type: 'export', scope: exported.scope, period: exported.period, format: exported.format, exported: null, error };
  render();
}

async function attemptShare(exported) {
  let shareFile;
  try {
    shareFile = toShareFile(exported);
  } catch {
    showSaveChoice();
    return;
  }
  let canShare = typeof navigator.share === 'function';
  if (canShare && typeof navigator.canShare === 'function') {
    try { canShare = navigator.canShare({ files: [shareFile] }); } catch { canShare = false; }
  }
  if (!canShare) { showSaveChoice(); return; }
  try {
    await navigator.share({ files: [shareFile], title: exported.filename, text: '日常账本导出文件' });
    releaseExport('share-success');
    ui.sheet = null;
    render();
    showToast('文件已交给系统分享，临时副本已清除');
  } catch (error) {
    if (error?.name === 'AbortError') {
      releaseExport('share-cancelled');
      ui.sheet = null;
      render();
      showToast('已取消分享，临时文件已清除；需要时请重新导出', 'info', 4800);
    } else {
      showSaveChoice();
    }
  }
}

async function handleExportSubmit(form) {
  if (ui.exportBusy || !ui.sheet || ui.sheet.type !== 'export') return;
  const data = new FormData(form);
  const format = String(data.get('format') || 'pdf');
  const { scope, period } = ui.sheet;
  releaseExport('regenerate');
  const requestId = ui.exportRequestId;
  ui.exportBusy = true;
  ui.sheet = { type: 'export', scope, period, format, exported: null, error: '' };
  render();
  await new Promise((resolve) => window.setTimeout(resolve, 40));
  try {
    const report = buildReport(state, scope, period);
    const generated = await generateReportFile(report, format);
    if (requestId !== ui.exportRequestId) {
      ui.exportBusy = false;
      return;
    }
    const exported = { ...generated, scope, period };
    ui.lastExport = exported;
    armExportExpiry(exported);
    ui.exportBusy = false;
    showReadyExport(exported);
  } catch (error) {
    if (requestId !== ui.exportRequestId) { ui.exportBusy = false; return; }
    releaseExport('generation-failed');
    ui.exportBusy = false;
    ui.sheet = { type: 'export', scope, period, format, exported: null, error: error?.message || '文件生成失败，请重试' };
    render();
  }
}
async function confirmSheetAction() {
  const callback = ui.sheet?.onConfirm;
  if (typeof callback !== 'function') return;
  try { await callback(); } catch (error) { showToast(error?.message || '操作失败，请重试', 'error'); }
}

function handleAction(target) {
  const action = target.dataset.action;
  if (!action) return;
  const sheet = ui.sheet;

  if (action === 'set-tab') {
    releaseExport('tab-switched');
    ui.tab = target.dataset.tab || 'ledger';
    ui.searchOpen = false;
    ui.sheet = null;
    render();
    window.scrollTo({ top: 0, behavior: 'instant' });
    return;
  }
  if (action === 'open-search') {
    ui.tab = 'ledger';
    ui.sheet = null;
    ui.searchOpen = true;
    render();
    window.setTimeout(() => document.getElementById('search-keyword')?.focus({ preventScroll: true }), 60);
    return;
  }
  if (action === 'close-search') { releaseExport('search-opened'); ui.searchOpen = false; ui.sheet = null; render(); window.scrollTo({ top: 0, behavior: 'instant' }); return; }
  if (action === 'add-expense') { openExpenseSheet(); return; }
  if (action === 'edit-expense') { openExpenseSheet(target.dataset.id || ''); return; }
  if (action === 'prev-date') { ui.selectedDate = addDays(ui.selectedDate, -1); ui.selectedMonth = monthOfDate(ui.selectedDate); render(); return; }
  if (action === 'next-date') { if (ui.selectedDate < todayString()) ui.selectedDate = addDays(ui.selectedDate, 1); ui.selectedMonth = monthOfDate(ui.selectedDate); render(); return; }
  if (action === 'prev-month') { ui.selectedMonth = previousMonth(ui.selectedMonth); render(); return; }
  if (action === 'next-month') { if (ui.selectedMonth < currentMonthString()) ui.selectedMonth = nextMonth(ui.selectedMonth); render(); return; }
  if (action === 'open-export') { openExportSheet(target.dataset.scope || 'day', target.dataset.period || ui.selectedDate); return; }
  if (action === 'open-budget') { openBudgetSheet(target.dataset.id || '', { returnToManager: target.dataset.return === 'manager' }); return; }
  if (action === 'open-budget-manager') { openBudgetManager(); return; }
  if (action === 'copy-budget-plan') {
    const source = state.budgetPlans.find((plan) => plan.id === target.dataset.id);
    if (!source) { showToast('该预算计划已不存在', 'error'); return; }
    openBudgetSheet('', { copyFromId: source.id, copyName: nextBudgetCopyName(source), returnToManager: true });
    return;
  }
  if (action === 'budget-date-preset') { applyBudgetDatePreset(target.dataset.preset || '', target.closest('form')); return; }
  if (action === 'add-category') { openCategorySheet(); return; }
  if (action === 'edit-category') { openCategorySheet(target.dataset.id || ''); return; }
  if (action === 'delete-expense') { openConfirmDeleteExpense(target.dataset.id || ''); return; }
  if (action === 'delete-category') { openConfirmDeleteCategory(target.dataset.id || ''); return; }
  if (action === 'remove-budget-plan') { openConfirmRemoveBudgetPlan(target.dataset.id || '', target.closest('form')?.elements.returnToManager?.value === 'yes'); return; }
  if (action === 'confirm-sheet') { confirmSheetAction(); return; }
  if (action === 'close-sheet') { closeSheet(); return; }
  if (action === 'open-search-filters') { openSheet({ type: 'searchFilters' }); return; }
  if (action === 'clear-keyword') { clearKeywordOnly(); return; }
  if (action === 'clear-search') { ui.search = emptySearch(); ui.searchLimit = 50; render(); return; }
  if (action === 'load-more-search') { ui.searchLimit += 50; refreshSearchResults(); return; }
  if (action === 'search-date-preset') { applySearchDatePreset(target.dataset.preset || '', target.closest('form')); return; }
  if (action === 'reset-search-filters') {
    const form = target.closest('form');
    if (!form) return;
    form.elements.dateFrom.value = '';
    form.elements.dateTo.value = '';
    form.elements.minAmount.value = '';
    form.elements.maxAmount.value = '';
    form.querySelectorAll('input[name="categoryIds"]').forEach((input) => { input.checked = false; });
    setFormError(form, '');
    return;
  }
  if (action === 'share-generated') {
    const exported = ui.lastExport;
    if (exported && !ui.exportBusy) attemptShare(exported);
    return;
  }
  if (action === 'save-generated') {
    const exported = ui.lastExport;
    if (downloadExport(exported)) {
      releaseExport('save-local');
      ui.sheet = null;
      render();
      showToast('已交给系统下载，应用内临时副本已清除；下载文件请自行管理', 'success', 5200);
    }
    return;
  }
  if (action === 'decline-save') {
    releaseExport('save-declined');
    ui.sheet = null;
    render();
    showToast('未保存文件，内存中的临时文件已清除', 'info');
  }
}

document.addEventListener('focusin', captureInputFocus);
document.addEventListener('focusout', restoreInputViewport);
document.addEventListener('click', (event) => {
  if ((Date.now() < suppressExpenseClickUntil && event.target.closest?.('[data-expense-row]'))
    || (Date.now() < suppressFabClickUntil && event.target.closest?.('[data-global-fab]'))) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}, true);

document.addEventListener('pointerdown', (event) => {
  const fab = event.target.closest?.('[data-global-fab]');
  if (fab) {
    beginFabDrag(event, fab);
    return;
  }
  const dragHandle = event.target.closest?.('[data-drag-handle]');
  if (dragHandle) {
    beginCategoryDrag(event, dragHandle);
    return;
  }
  const expenseRow = event.target.closest?.('[data-expense-row]');
  if (expenseRow) {
    beginExpenseGesture(event, expenseRow);
    return;
  }
  if (!event.target.closest?.('.expense-swipe-row')) closeOpenExpenseSwipe();
});

document.addEventListener('pointermove', (event) => {
  if (fabDrag) moveFabDrag(event);
  else if (categoryDrag) moveCategoryDrag(event);
  else if (expenseGesture) moveExpenseGesture(event);
}, { passive: false });

document.addEventListener('pointerup', (event) => {
  if (fabDrag) finishFabDrag(event, false);
  else if (categoryDrag) finishCategoryDrag(event, false);
  else if (expenseGesture) finishExpenseGesture(event, false);
});

document.addEventListener('pointercancel', (event) => {
  if (fabDrag) finishFabDrag(event, true);
  else if (categoryDrag) finishCategoryDrag(event, true);
  else if (expenseGesture) finishExpenseGesture(event, true);
});

window.addEventListener('scroll', () => closeOpenExpenseSwipe(), { passive: true });
window.addEventListener('resize', () => positionFabFromPreference());
window.visualViewport?.addEventListener('resize', () => positionFabFromPreference());
window.visualViewport?.addEventListener('scroll', () => positionFabFromPreference());

document.addEventListener('contextmenu', (event) => {
  if (event.target.closest?.('[data-expense-row]')) event.preventDefault();
});
document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-action]');
  if (!target || target.disabled) return;
  handleAction(target);
});

document.addEventListener('submit', (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();
  const formId = form.getAttribute('id');
  if (formId === 'expense-form') handleExpenseSubmit(form);
  else if (formId === 'category-form') handleCategorySubmit(form);
  else if (formId === 'budget-form') handleBudgetSubmit(form);
  else if (formId === 'search-filter-form') handleSearchFilterSubmit(form);
  else if (formId === 'export-form') handleExportSubmit(form);
});

document.addEventListener('change', (event) => {
  const target = event.target;
  if (target.id === 'ledger-date') {
    if (!isDateString(target.value)) return;
    ui.selectedDate = target.value > todayString() ? todayString() : target.value;
    ui.selectedMonth = monthOfDate(ui.selectedDate);
    render();
  } else if (target.id === 'stats-month') {
    if (!target.value) return;
    ui.selectedMonth = target.value > currentMonthString() ? currentMonthString() : target.value;
    render();
  } else if (target.closest('#budget-form') && (target.name === 'startDate' || target.name === 'endDate')) {
    updateBudgetRangePreview(target.closest('form'));
  }
});

document.addEventListener('input', (event) => {
  const target = event.target;
  if (target.id === 'search-keyword') {
    ui.search.keyword = target.value;
    ui.searchLimit = 50;
    refreshSearchResults();
    const inlineClear = document.getElementById('search-inline-clear');
    if (inlineClear) inlineClear.hidden = !target.value;
  } else if (target.name === 'note' && target.closest('#expense-form')) {
    const counter = document.getElementById('note-count');
    if (counter) counter.textContent = String(Array.from(target.value).length);
  }
});

document.addEventListener('keydown', (event) => {
  const dragHandle = event.target.closest?.('[data-drag-handle]');
  if (dragHandle && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
    event.preventDefault();
    moveCategoryWithKeyboard(dragHandle.dataset.id, event.key === 'ArrowUp' ? -1 : 1);
    return;
  }
  const expenseRow = event.target.closest?.('[data-expense-row]');
  if (expenseRow && event.key === 'Delete') {
    event.preventDefault();
    openConfirmDeleteExpense(expenseRow.dataset.id);
    return;
  }
  if (event.key === 'Escape' && ui.sheet) { event.preventDefault(); closeSheet(); }
});

window.addEventListener('pagehide', () => {
  releaseExport('pagehide');
  ui.sheet = null;
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) render();
});

render();
if (startupWarning) window.setTimeout(() => showToast(startupWarning, storageAvailable ? 'info' : 'error', 5600), 350);

function showUpdateReady(worker) {
  window.clearTimeout(toastTimer);
  toastRoot.innerHTML = `<div class="toast toast--update is-visible">${icon('info')}<span>新版本已就绪</span><button type="button" id="reload-new-version">刷新</button></div>`;
  document.getElementById('reload-new-version')?.addEventListener('click', () => {
    worker.postMessage({ type: 'SKIP_WAITING' });
  }, { once: true });
}

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!refreshing) return;
      location.reload();
    });
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((registration) => {
      const notifyWaiting = (worker) => {
        if (worker && navigator.serviceWorker.controller) {
          window.__waitingWorker = worker;
          showUpdateReady(worker);
        }
      };
      notifyWaiting(registration.waiting);
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'installed') notifyWaiting(registration.waiting || worker);
        });
      });
      document.addEventListener('click', (event) => {
        if (event.target?.closest?.('#reload-new-version')) refreshing = true;
      }, true);
      window.setTimeout(() => registration.update().catch(() => {}), 2500);
    }).catch(() => { /* The app remains usable without offline caching. */ });
  }, { once: true });
}