const seedDays = [
  {
    title: '抵达京都 · 古都初见',
    startTime: '09:30',
    activities: [
      { time: '09:30', title: '抵达关西机场', detail: '机场接送 · 约 1小时20分', cost: 620, duration: 80 },
      { time: '11:10', title: '前往京都站', detail: '包车 · 约 1小时20分', cost: 360, duration: 80 },
      { time: '12:40', title: '午餐 · 京都拉面小路', detail: '京都站 10F · 预计 1小时', cost: 480, duration: 60 },
      { time: '14:00', title: '入住 · 四季京都酒店', detail: '东山区 · 2间家庭房', cost: 8900, duration: 30 },
      { time: '15:00', title: '清水寺与二年坂', detail: '步行游览 · 约 2小时', cost: 1600, duration: 120 }
    ]
  },
  ...['岚山竹林 · 渡月桥', '伏见稻荷 · 宇治抹茶', '奈良一日 · 与鹿相遇', '返程 · 带着春色回家'].map(title => ({ title, startTime: '09:00', activities: [] }))
];
const stateKey = 'familyTripPlanner';
const CURRENT_SCHEMA_VERSION = 11;
const builtInCategories = ['市内交通', '往返交通', '住宿费', '旅行物品', '购物', '餐饮费', '门票', '其他'];
const supportedCurrencies = ['CNY', 'JPY', 'KRW', 'USD', 'HKD', 'MOP', 'EUR'];
const defaultExchangeRates = { CNY: 1, JPY: 0.05, KRW: 0.0052, USD: 7.2, HKD: 0.92, MOP: 0.9, EUR: 7.8 };
const builtInCurrencyNames = { CNY: '人民币', JPY: '日元', KRW: '韩元', USD: '美元', HKD: '港币', MOP: '澳门币', EUR: '欧元' };
const tripHandleDatabaseName = 'familyTripFileHandles';
const tripHandleStoreName = 'handles';
function parseStoredState() {
  const raw = localStorage.getItem(stateKey);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed.storageSchemaVersion && parsed.storageSchemaVersion > CURRENT_SCHEMA_VERSION) {
      console.warn(`本地行程数据版本 ${parsed.storageSchemaVersion} 高于当前版本 ${CURRENT_SCHEMA_VERSION}`);
      return null;
    }
    return parsed;
  } catch (error) {
    console.warn('本地行程数据无法解析，将使用默认行程', error);
    return null;
  }
}
const storedState = parseStoredState();
const legacyTrip = storedState?.days?.length
  ? { id: 'trip-legacy', name: '京都慢游 · 春日家庭行', destination: '日本京都', startDate: '2026-04-03', endDate: '2026-04-07', members: Number(storedState.members) || 4, days: storedState.days }
  : null;
const state = storedState?.trips?.length
  ? { trips: storedState.trips, activeTripId: storedState.activeTripId || storedState.trips[0].id }
  : { trips: [legacyTrip || { id: 'trip-default', name: '京都慢游 · 春日家庭行', destination: '日本京都', startDate: '2026-04-03', endDate: '2026-04-07', members: 4, days: seedDays }], activeTripId: legacyTrip?.id || 'trip-default' };
const dirtyTripIds = new Set(Array.isArray(storedState?.dirtyTripIds) ? storedState.dirtyTripIds : []);
let selectedDay = 0;
let editingIndex = -1;
let editingAlternativeIndex = -1;
let addingActivityAlternative = false;
let addingDayAlternativeIndex = -1;
let insertingActivityIndex = -1;
let insertingAroundActivity = false;
let newActivityTime = '';
let newActivityDuration = 0;
let selectedExampleTrip = null;
const daysBoard = document.querySelector('#daysBoard');
const toast = document.querySelector('#toast');
const dialog = document.querySelector('#activityDialog');
const form = document.querySelector('#activityForm');
const tripDialog = document.querySelector('#tripDialog');
const tripForm = document.querySelector('#tripForm');
const planDialog = document.querySelector('#planDialog');
const planForm = document.querySelector('#planForm');
const editTripDialog = document.querySelector('#editTripDialog');
const editTripForm = document.querySelector('#editTripForm');
const currencyDialog = document.querySelector('#currencyDialog');
const currencyForm = document.querySelector('#currencyForm');
const categoryDialog = document.querySelector('#categoryDialog');
const categoryForm = document.querySelector('#categoryForm');
const printDialog = document.querySelector('#printDialog');
const $ = selector => document.querySelector(selector);

function persist(markFileDirty = true) {
  if (markFileDirty) dirtyTripIds.add(currentTrip().id);
  localStorage.setItem(stateKey, JSON.stringify({ ...state, dirtyTripIds: [...dirtyTripIds], storageSchemaVersion: CURRENT_SCHEMA_VERSION }));
}
function markTripFileSaved(tripId) {
  dirtyTripIds.delete(tripId);
  persist(false);
}
function supportsFileHandles() {
  return 'showOpenFilePicker' in window && 'showSaveFilePicker' in window && 'indexedDB' in window;
}
function openHandleDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(tripHandleDatabaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(tripHandleStoreName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function readTripHandle(tripId) {
  if (!supportsFileHandles()) return null;
  const database = await openHandleDatabase();
  return new Promise((resolve, reject) => {
    const request = database.transaction(tripHandleStoreName, 'readonly').objectStore(tripHandleStoreName).get(tripId);
    request.onsuccess = () => { database.close(); resolve(request.result || null); };
    request.onerror = () => { database.close(); reject(request.error); };
  });
}
async function storeTripHandle(tripId, handle) {
  if (!supportsFileHandles()) return;
  const database = await openHandleDatabase();
  await new Promise((resolve, reject) => {
    const request = database.transaction(tripHandleStoreName, 'readwrite').objectStore(tripHandleStoreName).put(handle, tripId);
    request.onsuccess = () => { database.close(); resolve(); };
    request.onerror = () => { database.close(); reject(request.error); };
  });
}
async function canWriteHandle(handle) {
  if ((await handle.queryPermission({ mode: 'readwrite' })) === 'granted') return true;
  return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
}
function tripFileData(trip) {
  return {
    format: 'FamilyTrip',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    trip: {
      ...trip,
      familyMembers: trip.familyMembers || defaultFamilyMembers(trip.members),
      expenseSummary: {
        activityTotal: expenseTotal(trip),
        estimatedTotal: expenseTotal(trip),
        baseCurrency: 'CNY',
        exchangeRates: trip.exchangeRates,
        displayCurrency: trip.displayCurrency
      }
    }
  };
}
function migrateTripFile(fileData) {
  if (!fileData || fileData.format !== 'FamilyTrip' || !fileData.trip || !Array.isArray(fileData.trip.days)) throw new Error('文件格式不正确');
  const sourceVersion = fileData.schemaVersion === undefined ? 1 : Number(fileData.schemaVersion);
  if (!Number.isInteger(sourceVersion) || sourceVersion < 1) throw new Error('文件版本号不正确');
  if (sourceVersion > CURRENT_SCHEMA_VERSION) throw new Error(`文件版本 ${sourceVersion} 高于当前应用支持的版本 ${CURRENT_SCHEMA_VERSION}，请升级应用后再打开`);
  let trip = { ...fileData.trip };
  if (sourceVersion < 2) {
    trip.familyMembers = Array.isArray(trip.familyMembers) ? trip.familyMembers : [];
    trip.days = trip.days.map(day => ({ ...day, alternatives: Array.isArray(day.alternatives) ? day.alternatives : [] }));
  }
  if (sourceVersion < 3) {
    trip.days = trip.days.map(day => ({
      ...day,
      activities: (Array.isArray(day.activities) ? day.activities : []).map(activity => ({
        ...activity,
        timeLocked: activity.timeLocked === true || Boolean(activity.time)
      })),
      alternatives: (Array.isArray(day.alternatives) ? day.alternatives : []).map(option => ({
        ...option,
        activities: (Array.isArray(option.activities) ? option.activities : []).map(activity => ({
          ...activity,
          timeLocked: activity.timeLocked === true || Boolean(activity.time)
        }))
      }))
    }));
  }
  if (sourceVersion < 4) {
    trip.exchangeRates = trip.exchangeRates || defaultExchangeRates;
    trip.displayCurrency = trip.displayCurrency || 'CNY';
  }
  if (sourceVersion < 6) trip.customCategories = [];
  return { trip: normalizeTrip({ ...trip, id: `trip-${Date.now()}` }), migratedFrom: sourceVersion, schemaVersion: CURRENT_SCHEMA_VERSION };
}
function defaultFamilyMembers(count) {
  return Array.from({ length: count }, (_, index) => ({
    id: `member-${index + 1}`,
    name: index === 0 ? '主要联系人' : `成员 ${index + 1}`,
    role: index < 2 ? '成人' : '儿童',
    age: index < 2 ? null : 8,
    weights: index < 2 ? { transport: 1, ticket: 1, dining: 1 } : { transport: 0.5, ticket: 0.5, dining: 0.5 }
  }));
}
function currentTrip() { return state.trips.find(trip => trip.id === state.activeTripId) || state.trips[0]; }
function activateNewTripExample(fileData) {
  const { trip } = migrateTripFile(fileData);
  selectedExampleTrip = trip;
  const startDate = new Date();
  const localIso = date => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  $('#newTripName').value = trip.name || '';
  $('#newTripDestination').value = trip.destination || '';
  $('#newTripMembers').value = trip.members;
  $('#newTripStart').value = localIso(startDate);
  $('#newTripEnd').value = localIso(new Date(startDate.getTime() + (trip.days.length - 1) * 86400000));
  $('#newTripExampleHint').textContent = `已载入「${trip.name || trip.destination}」，包含 ${trip.days.length} 天游程；创建后可继续编辑每项安排。`;
}
function normalizeTrip(trip) {
  const days = Array.isArray(trip.days) && trip.days.length ? trip.days : [{ title: '第一天', startTime: '09:00', activities: [] }];
  const members = Number(trip.members) || 1;
  const familyMembers = (Array.isArray(trip.familyMembers) && trip.familyMembers.length ? trip.familyMembers : defaultFamilyMembers(members)).map(normalizeMember);
  const customCurrencies = normalizeCustomCurrencies(trip.customCurrencies);
  const currencies = [...supportedCurrencies, ...customCurrencies.map(currency => currency.code)];
  const exchangeRates = Object.fromEntries(currencies.map(currency => {
    const rate = Number(trip.exchangeRates?.[currency]);
    return [currency, currency === 'CNY' ? 1 : Number.isFinite(rate) && rate > 0 ? rate : defaultExchangeRates[currency] || 1];
  }));
  const displayCurrency = currencies.includes(trip.displayCurrency) ? trip.displayCurrency : 'CNY';
  const todos = Array.isArray(trip.todos) ? trip.todos.map((todo, index) => normalizeTodo(todo, index)) : defaultTodos();
  const customCategories = [...new Set((Array.isArray(trip.customCategories) ? trip.customCategories : []).map(category => String(category).trim()).filter(category => category && !builtInCategories.includes(category)))].slice(0, 30);
  return { ...trip, members: familyMembers.length, familyMembers, customCurrencies, exchangeRates, displayCurrency, todos, customCategories, days: days.map((day, index) => ({ ...day, isDayZero: index === 0 && day.isDayZero === true, isTitleCustom: day.isTitleCustom === true, title: day.title || (day.isDayZero ? '行前准备' : `第 ${index + 1} 天`), startTime: day.startTime || (index === 0 ? '09:30' : '09:00'), endTime: day.endTime || '21:00', activities: keepAccommodationLast(Array.isArray(day.activities) ? day.activities.map(activity => normalizeActivity(activity, currencies)) : []), alternatives: Array.isArray(day.alternatives) ? day.alternatives.map(alternative => normalizeDayAlternative(alternative, currencies)) : [] })) };
}
function normalizeCustomCurrencies(customCurrencies) {
  const usedCodes = new Set(supportedCurrencies);
  return (Array.isArray(customCurrencies) ? customCurrencies : []).reduce((currencies, currency) => {
    if (!currency || typeof currency !== 'object') return currencies;
    const code = String(currency.code || '').trim().toUpperCase();
    const name = String(currency.name || '').trim();
    if (!/^[A-Z]{3}$/.test(code) || !name || usedCodes.has(code) || currencies.length >= 30) return currencies;
    usedCodes.add(code);
    currencies.push({ code, name });
    return currencies;
  }, []);
}
function currencyCodes(trip) {
  return [...supportedCurrencies, ...trip.customCurrencies.map(currency => currency.code)];
}
function defaultTodos() {
  return [
    '行程单、注意事项记录、任务卡', '请假', '预订车票 / 机票（确认行李额）',
    '确认手提与托运行李限额', '预订住宿', '准备采购旅行用品',
    '出国准备：签证、换外币、购买保险', '安装地图、交通、翻译 App',
    '预订门票', '安排接送站 / 机场', '行前检查：水电气、证件、停车',
    '记账并补充完整行程', '出国准备：了解退税', '记录费用，整理纪念品与照片'
  ].map((text, index) => normalizeTodo({ text }, index));
}
function normalizeTodo(todo, index) {
  return { id: todo.id || `todo-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`, text: String(todo.text || '').trim(), completed: todo.completed === true };
}
function normalizeMember(member, index) {
  const parsedAge = member.age === null || member.age === '' ? null : Number(member.age);
  const age = Number.isFinite(parsedAge) ? parsedAge : null;
  const role = age !== null ? (age < 12 ? '儿童' : age >= 60 ? '老人' : '成人') : (member.role || '成人');
  const defaults = role === '儿童' ? 0.5 : role === '老人' ? 0.8 : 1;
  const normalizeWeight = value => {
    const weight = Number(value);
    return Number.isFinite(weight) ? Math.min(2, Math.max(0, weight)) : defaults;
  };
  return { id: member.id || `member-${index + 1}`, name: member.name || `成员 ${index + 1}`, role, age, weights: { transport: normalizeWeight(member.weights?.transport ?? defaults), ticket: normalizeWeight(member.weights?.ticket ?? defaults), dining: normalizeWeight(member.weights?.dining ?? defaults) } };
}
function normalizeActivity(activity, currencies = supportedCurrencies) {
  const alternatives = Array.isArray(activity.alternatives) ? activity.alternatives.map(item => normalizeActivity({ ...item, alternatives: [] }, currencies)) : [];
  const type = ['accommodation', 'transport', 'overnightTransport', 'purchase', 'waiting'].includes(activity.type) ? activity.type : 'activity';
  const hasTime = type === 'waiting' || (typeof activity.hasTime === 'boolean' ? activity.hasTime : !isUntimedActivity({ type }));
  const hasCost = typeof activity.hasCost === 'boolean' ? activity.hasCost : true;
  const normalized = { ...activity, type, fromLocation: String(activity.fromLocation || ''), toLocation: String(activity.toLocation || ''), hasTime, hasCost, completed: activity.completed === true, alternatives };
  if (hasTime) {
    normalized.duration = Number(activity.duration) || 60;
    normalized.timeFixed = activity.timeFixed === true && Boolean(activity.time);
    normalized.timeLocked = normalized.timeFixed || activity.timeLocked === true;
  } else {
    delete normalized.time;
    delete normalized.duration;
    delete normalized.timeLocked;
    delete normalized.timeFixed;
  }
  if (hasCost) {
    const expenses = Array.isArray(activity.expenses) ? activity.expenses : [{
      category: activity.category,
      cost: activity.cost,
      currency: activity.currency,
      costMode: activity.costMode
    }].filter(Boolean);
    normalized.expenses = expenses.map(expense => {
      expense = expense && typeof expense === 'object' ? expense : {};
      const sourceCategory = expense.category || '其他';
      const cost = Number(expense.cost);
      return {
        category: sourceCategory === '交通费' ? '市内交通' : sourceCategory === '机票' ? '往返交通' : sourceCategory,
        cost: Number.isFinite(cost) ? Math.max(0, cost) : 0,
        currency: currencies.includes(expense.currency) ? expense.currency : 'CNY',
        costMode: expense.costMode === 'perPerson' ? 'perPerson' : 'total'
      };
    });
    delete normalized.category;
    delete normalized.cost;
    delete normalized.currency;
    delete normalized.costMode;
  } else {
    delete normalized.expenses;
    delete normalized.category;
    delete normalized.costMode;
    delete normalized.cost;
    delete normalized.currency;
  }
  return normalized;
}
function isUntimedActivity(activity) {
  return activity.type === 'accommodation' || activity.type === 'purchase';
}
function keepAccommodationLast(activities) {
  const ordered = [
    ...activities.filter(activity => activity.type !== 'accommodation'),
    ...activities.filter(activity => activity.type === 'accommodation')
  ];
  activities.splice(0, activities.length, ...ordered);
  return activities;
}
function normalizeDayAlternative(alternative, currencies = supportedCurrencies) {
  return { id: alternative.id || `day-option-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: alternative.name || '备用方案', activities: keepAccommodationLast(Array.isArray(alternative.activities) ? alternative.activities.map(activity => normalizeActivity(activity, currencies)) : []) };
}
function expenseCategory(category) {
  if (category === '市内交通' || category === '往返交通') return 'transport';
  if (category === '门票') return 'ticket';
  if (category === '餐饮费') return 'dining';
  return null;
}
function expenseTotalForTrip(expense, trip) {
  if (expense.costMode !== 'perPerson') return Number(expense.cost || 0);
  const key = expenseCategory(expense.category);
  const units = key ? trip.familyMembers.reduce((sum, member) => sum + member.weights[key], 0) : trip.members;
  return Number(expense.cost || 0) * units;
}
function convertFromCny(amount, currency, trip) {
  return amount / trip.exchangeRates[currency];
}
function activityTotalCny(activity, trip) {
  if (!activity.hasCost) return 0;
  return activity.expenses.reduce((total, expense) => total + expenseTotalForTrip(expense, trip) * trip.exchangeRates[expense.currency], 0);
}
function formatCurrency(amount, currency) {
  const digits = ['JPY', 'KRW'].includes(currency) ? 0 : 2;
  return new Intl.NumberFormat('zh-CN', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount);
}
function currencyOptions(trip) {
  const options = [
    ...supportedCurrencies.map(code => ({ code, name: builtInCurrencyNames[code] })),
    ...trip.customCurrencies
  ];
  return options.map(({ code, name }) => `<option value="${escapeHtml(code)}">${escapeHtml(name)} ${escapeHtml(code)}</option>`).join('');
}
function renderCurrencyOptions(trip = currentTrip()) {
  const options = currencyOptions(trip);
  $('#displayCurrency').innerHTML = options;
  $('#displayCurrency').value = trip.displayCurrency;
}
function renderExpenseEditors(expenses = [{ category: '其他', cost: 0, currency: 'CNY', costMode: 'total' }]) {
  const categoryOptions = [...builtInCategories, ...currentTrip().customCategories]
    .map(category => `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`).join('');
  const currencies = currencyOptions(currentTrip());
  $('#activityExpenses').innerHTML = expenses.map((expense, index) => `
    <div class="expense-editor-row" data-expense-row>
      <div class="expense-editor-fields">
        <select data-expense-category aria-label="第 ${index + 1} 项费用类别">${categoryOptions}</select>
        <input data-expense-cost type="number" min="0" step="0.01" value="${Number(expense.cost) || 0}" aria-label="第 ${index + 1} 项费用金额" required>
        <select data-expense-currency aria-label="第 ${index + 1} 项费用币种">${currencies}</select>
      </div>
      <div class="expense-row-actions">
        <div class="cost-mode-switch" role="group" aria-label="第 ${index + 1} 项费用计费方式">
          <button type="button" data-expense-mode="total" aria-pressed="${expense.costMode !== 'perPerson'}" class="${expense.costMode !== 'perPerson' ? 'active' : ''}">总费用</button>
          <button type="button" data-expense-mode="perPerson" aria-pressed="${expense.costMode === 'perPerson'}" class="${expense.costMode === 'perPerson' ? 'active' : ''}">人均</button>
        </div>
        <button type="button" class="remove-expense-button" data-remove-expense aria-label="删除第 ${index + 1} 项费用">删除</button>
      </div>
    </div>`).join('');
  $('#activityExpenses').querySelectorAll('[data-expense-row]').forEach((row, index) => {
    row.querySelector('[data-expense-category]').value = expenses[index].category || '其他';
    row.querySelector('[data-expense-currency]').value = expenses[index].currency || 'CNY';
  });
}
function readExpenseEditors() {
  return [...$('#activityExpenses').querySelectorAll('[data-expense-row]')].map(row => ({
    category: row.querySelector('[data-expense-category]').value,
    cost: Number(row.querySelector('[data-expense-cost]').value) || 0,
    currency: row.querySelector('[data-expense-currency]').value,
    costMode: row.querySelector('[data-expense-mode].active').dataset.expenseMode
  }));
}
function renderCategoryList() {
  const trip = currentTrip();
  $('#categoryList').innerHTML = trip.customCategories.length
    ? trip.customCategories.map((category, index) => `<div class="category-row"><span>${escapeHtml(category)}</span><button type="button" class="link-button" data-remove-category="${index}">删除</button></div>`).join('')
    : '<p class="category-empty">暂无自定义类别</p>';
  $('#categoryList').querySelectorAll('[data-remove-category]').forEach(button => button.addEventListener('click', () => {
    const index = Number(button.dataset.removeCategory);
    const category = trip.customCategories[index];
    const activityUsesCategory = activity => activity.expenses?.some(expense => expense.category === category)
      || activity.alternatives?.some(alternative => activityUsesCategory(alternative));
    const inUse = trip.days.some(day => day.activities.some(activityUsesCategory)
      || day.alternatives.some(option => option.activities.some(activityUsesCategory)));
    if (inUse) return showToast(`“${category}”已被安排使用，暂不能删除`);
    trip.customCategories.splice(index, 1);
    persist();
    renderCategoryList();
    renderExpenseEditors(readExpenseEditors());
  }));
}
function openCategoryDialog() {
  renderCategoryList();
  categoryDialog.showModal();
  $('#newCategoryName').focus();
}
function renderMembers() {
  const trip = currentTrip();
  const colors = ['orange', 'blue-bg', 'yellow', 'pink'];
  $('#memberList').innerHTML = trip.familyMembers.map((member, index) => `<div class="member-row"><span class="member-avatar ${colors[index % colors.length]}">${escapeHtml(member.name.slice(0, 1))}</span><div><strong>${escapeHtml(member.name)}</strong><small>${member.role}${member.age !== null ? ` · ${member.age}岁` : ''}</small></div><span class="check">✓</span></div>`).join('');
}
function renderTodos() {
  const todos = currentTrip().todos;
  const completed = todos.filter(todo => todo.completed).length;
  $('#todoProgress').textContent = `${completed} / ${todos.length} 已完成`;
  $('#todoList').innerHTML = todos.map(todo => `<li class="todo-item${todo.completed ? ' is-complete' : ''}" data-todo-id="${escapeHtml(todo.id)}"><label class="todo-check"><input type="checkbox" data-todo-complete ${todo.completed ? 'checked' : ''} aria-label="标记完成：${escapeHtml(todo.text)}"><span>${escapeHtml(todo.text)}</span></label><div class="todo-actions"><button type="button" data-todo-edit title="编辑待办" aria-label="编辑待办">✎</button><button type="button" data-todo-delete title="删除待办" aria-label="删除待办">×</button></div></li>`).join('');
}
function handleTodoListChange(event) {
  const checkbox = event.target.closest('[data-todo-complete]');
  if (!checkbox) return;
  const todo = currentTrip().todos.find(item => item.id === checkbox.closest('[data-todo-id]').dataset.todoId);
  if (!todo) return;
  todo.completed = checkbox.checked;
  persist();
  renderTodos();
}
function handleTodoListClick(event) {
  const row = event.target.closest('[data-todo-id]');
  if (!row) return;
  const trip = currentTrip();
  const index = trip.todos.findIndex(todo => todo.id === row.dataset.todoId);
  if (index < 0) return;
  if (event.target.closest('[data-todo-delete]')) {
    trip.todos.splice(index, 1);
    persist();
    renderTodos();
    return;
  }
  if (!event.target.closest('[data-todo-edit]')) return;
  const todo = trip.todos[index];
  const label = row.querySelector('.todo-check');
  label.innerHTML = `<input class="todo-edit-input" maxlength="80" value="${escapeHtml(todo.text)}" aria-label="编辑待办内容">`;
  const actions = row.querySelector('.todo-actions');
  actions.innerHTML = '<button type="button" data-todo-save title="保存" aria-label="保存">✓</button><button type="button" data-todo-cancel title="取消" aria-label="取消">×</button>';
  const input = row.querySelector('.todo-edit-input');
  input.focus();
  input.select();
}
function handleTodoListEdit(event) {
  const row = event.target.closest('[data-todo-id]');
  if (!row) return;
  if (event.target.closest('[data-todo-cancel]')) return renderTodos();
  if (!event.target.closest('[data-todo-save]')) return;
  const text = row.querySelector('.todo-edit-input').value.trim();
  if (!text) return showToast('待办内容不能为空');
  const todo = currentTrip().todos.find(item => item.id === row.dataset.todoId);
  if (todo) todo.text = text;
  persist();
  renderTodos();
}
function memberEditorRow(member, index) {
  return `<div class="member-editor-row" data-member-index="${index}">
    <div class="member-editor-top"><strong>成员 ${index + 1}</strong><button type="button" class="remove-member" data-remove-member="${index}">删除</button></div>
    <div class="member-editor-fields"><label>姓名<input data-member-name value="${escapeHtml(member.name)}" maxlength="20" required></label><label>年龄<input data-member-age type="number" min="0" max="120" value="${member.age ?? ''}"></label></div>
    <div class="weight-grid"><label>交通<input data-weight="transport" type="number" min="0" max="2" step="0.1" value="${member.weights.transport}"></label><label>门票<input data-weight="ticket" type="number" min="0" max="2" step="0.1" value="${member.weights.ticket}"></label><label>餐饮<input data-weight="dining" type="number" min="0" max="2" step="0.1" value="${member.weights.dining}"></label></div>
  </div>`;
}
function renderMembersEditor() {
  $('#membersEditor').innerHTML = currentTrip().familyMembers.map(memberEditorRow).join('');
  $('#membersEditor').querySelectorAll('[data-remove-member]').forEach(button => button.addEventListener('click', () => {
    if (currentTrip().familyMembers.length <= 1) return showToast('至少保留 1 位同行人');
    currentTrip().familyMembers.splice(Number(button.dataset.removeMember), 1);
    currentTrip().members = currentTrip().familyMembers.length;
    renderMembersEditor();
  }));
}
function formatDate(date) {
  return new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', weekday: 'short' }).format(date);
}
function dateRange(startDate, endDate) {
  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  return { start, days: Math.floor((end - start) / 86400000) + 1 };
}
function dayDateOffset(day, dayIndex, hasDayZero) {
  return day.isDayZero ? -1 : dayIndex - (hasDayZero ? 1 : 0);
}
function updateEditTripDaysHint() {
  const startDate = $('#editTripStart').value;
  const endDate = $('#editTripEnd').value;
  if (!startDate || !endDate) return;
  const range = dateRange(startDate, endDate);
  const trip = currentTrip();
  const tripDays = trip.days[0]?.isDayZero ? trip.days.slice(1) : trip.days;
  const removedDays = tripDays.slice(range.days);
  const hasContent = removedDays.some(day => day.activities.length || day.alternatives.length);
  $('#editTripDaysHint').textContent = range.days < 1 ? '结束日期不能早于开始日期' : `将显示 ${range.days} 天${hasContent ? '；缩短日期会移除超出范围的安排' : ''}`;
  $('#editTripRemoveWarning').hidden = !(range.days < tripDays.length && hasContent);
  if (!hasContent) $('#editTripConfirmRemove').checked = false;
}
function toggleDayZero() {
  const trip = currentTrip();
  const hasDayZero = trip.days[0]?.isDayZero === true;
  if (hasDayZero) {
    const preparationDay = trip.days[0];
    const hasContent = preparationDay.activities.length > 0 || preparationDay.alternatives.length > 0;
    if (hasContent && !window.confirm('移除 Day0 会删除其中的准备安排，是否继续？')) return;
    trip.days.shift();
    selectedDay = Math.max(0, selectedDay - 1);
    showToast('Day0 准备日已移除');
  } else {
    trip.days.unshift({ isDayZero: true, title: '行前准备', startTime: '09:00', activities: [], alternatives: [] });
    selectedDay += 1;
    showToast('已添加 Day0，可在出发前安排采购和准备事项');
  }
  persist();
  renderApp();
}
function updateDayZeroButton() {
  const button = $('#toggleDayZero');
  const hasDayZero = currentTrip().days[0]?.isDayZero === true;
  button.textContent = hasDayZero ? '− 移除 Day0 准备日' : '＋ 添加 Day0 准备日';
  button.setAttribute('aria-pressed', String(hasDayZero));
}
function openEditTripDialog() {
  const trip = currentTrip();
  $('#editTripName').value = trip.name || '';
  $('#editTripStart').value = trip.startDate;
  $('#editTripEnd').value = trip.endDate;
  $('#editTripConfirmRemove').checked = false;
  updateEditTripDaysHint();
  editTripDialog.showModal();
  $('#editTripName').focus();
}
function formatTime(minutes) {
  return `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
function endTimeFor(startTime, duration) {
  return formatTime(timeToMinutes(startTime) + Number(duration));
}
function syncActivityEndTime() {
  const startTime = $('#activityStartTime').value;
  const duration = Number($('#activityDuration').value);
  if (startTime && Number.isInteger(duration) && duration >= 10) $('#activityEndTime').value = endTimeFor(startTime, duration);
}
function syncActivityDuration() {
  const startTime = $('#activityStartTime').value;
  const endTime = $('#activityEndTime').value;
  if (!startTime || !endTime) return;
  let duration = timeToMinutes(endTime) - timeToMinutes(startTime);
  if ($('#activityType').value === 'overnightTransport' && duration < 0) duration += 1440;
  if (duration >= 10) $('#activityDuration').value = duration;
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}
function timeToMinutes(value) {
  const [hours, minutes] = value.split(':').map(Number);
  return (hours * 60) + minutes;
}
function safeFilePart(value) {
  return String(value || '').trim().replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '');
}
function tripFileName(trip) {
  const date = String(trip.startDate || '').replace(/-/g, '');
  const destination = safeFilePart(trip.destination) || '未命名地点';
  const name = safeFilePart(trip.name);
  return `${date}_${destination}${name ? `_${name}` : ''}.trip.json`;
}
function tripDisplayName(trip) {
  return trip.name || trip.destination || '未命名行程';
}
function showToast(message) {
  toast.textContent = message; toast.classList.add('show');
  window.setTimeout(() => toast.classList.remove('show'), 2400);
}
function activityStartTime(day, index) {
  let current = timeToMinutes(day.startTime);
  for (let itemIndex = 0; itemIndex < index; itemIndex += 1) {
    const item = day.activities[itemIndex];
    if (!item.hasTime) continue;
    if (item.timeLocked && item.time) current = timeToMinutes(item.time);
    current += Number(item.duration);
  }
  const activity = day.activities[index];
  if (!activity?.hasTime) return current;
  return activity?.timeLocked && activity.time ? timeToMinutes(activity.time) : current;
}
function shiftOverlappingActivities(day, index) {
  const activity = day.activities[index];
  if (!activity?.hasTime) return;
  let nextStart = activityStartTime(day, index) + Math.max(0, Number(activity.duration) || 0);
  for (let nextIndex = index + 1; nextIndex < day.activities.length; nextIndex += 1) {
    const nextActivity = day.activities[nextIndex];
    if (!nextActivity.hasTime) continue;
    const start = activityStartTime(day, nextIndex);
    if (start > nextStart) break;
    if (nextActivity.timeFixed) break;
    if (start < nextStart && nextActivity.timeLocked && nextStart >= 1440) break;
    if (start < nextStart && nextActivity.timeLocked) nextActivity.time = formatTime(nextStart);
    nextStart = Math.max(start, nextStart) + Math.max(0, Number(nextActivity.duration) || 0);
  }
}
function activityTimeConflicts(day) {
  const conflicts = new Map();
  const scheduled = day.activities
    .map((activity, index) => ({
      activity,
      index,
      start: activityStartTime(day, index),
      end: activityStartTime(day, index) + Math.max(0, Number(activity.duration) || 0)
    }))
    .filter(item => item.activity.hasTime && item.end > item.start);
  scheduled.forEach((item, index) => {
    scheduled.slice(index + 1).forEach(other => {
      const start = Math.max(item.start, other.start);
      const end = Math.min(item.end, other.end);
      const overlap = end - start;
      if (overlap <= 0) return;
      const addConflict = (current, partner) => {
        const items = conflicts.get(current.index) || [];
        items.push({ title: partner.activity.title, minutes: overlap, start, end });
        conflicts.set(current.index, items);
      };
      addConflict(item, other);
      addConflict(other, item);
    });
  });
  return conflicts;
}
function gapHtml(dayIndex, insertIndex, start, end) {
  const duration = end - start;
  if (duration < 10) return '';
  return `<div class="schedule-gap"><span>未安排 · ${formatTime(start)}–${formatTime(end)} · ${Math.floor(duration / 60)}小时${duration % 60 ? `${duration % 60}分钟` : ''}</span><button class="gap-add" data-action="insert-activity" data-day="${dayIndex}" data-insert-index="${insertIndex}" data-insert-time="${formatTime(start)}" data-insert-duration="${duration}">＋ 插入安排</button></div>`;
}
function updateTripProgress() {
  const trip = currentTrip();
  const activities = trip.days.flatMap(day => day.activities);
  const completed = activities.filter(activity => activity.completed).length;
  const percentage = activities.length ? Math.round(completed / activities.length * 100) : 0;
  $('#tripProgress').textContent = `${percentage}%`;
  $('#tripProgressBar').style.width = `${percentage}%`;
  $('#tripProgressBar').parentElement.setAttribute('aria-valuenow', percentage);
  $('#tripProgressCount').textContent = `${completed} / ${activities.length} 项安排已完成`;
  let availableMinutes = 0;
  let plannedMinutes = 0;
  let overtimeMinutes = 0;
  trip.days.forEach(day => {
    if (day.isDayZero) return;
    const dayStart = timeToMinutes(day.startTime);
    const dayEnd = timeToMinutes(day.endTime || '21:00');
    availableMinutes += Math.max(0, dayEnd - dayStart);
    let latestScheduledEnd = dayStart;
    day.activities.forEach((activity, index) => {
      if (!activity.hasTime) return;
      const activityStart = activityStartTime(day, index);
      const activityEnd = activityStart + Math.max(0, Number(activity.duration) || 0);
      if (activity.type !== 'overnightTransport') latestScheduledEnd = Math.max(latestScheduledEnd, activityEnd);
      plannedMinutes += Math.max(0, Math.min(activityEnd, dayEnd) - Math.max(activityStart, dayStart));
    });
    overtimeMinutes += Math.max(0, latestScheduledEnd - dayEnd);
  });
  const planPercentage = availableMinutes ? Math.min(100, Math.round(plannedMinutes / availableMinutes * 100)) : 0;
  const formatHours = minutes => (minutes / 60).toLocaleString('zh-CN', { maximumFractionDigits: 1 });
  $('#tripPlanProgress').textContent = `${planPercentage}%`;
  $('#tripPlanProgressBar').style.width = `${planPercentage}%`;
  $('#tripPlanProgressBar').parentElement.setAttribute('aria-valuenow', planPercentage);
  const overtimeLabel = overtimeMinutes ? ` · 超时 ${Math.floor(overtimeMinutes / 60)}小时${overtimeMinutes % 60 ? `${overtimeMinutes % 60}分钟` : ''}` : '';
  $('#tripPlanProgressCount').textContent = `${formatHours(plannedMinutes)} / ${formatHours(availableMinutes)} 小时已安排${overtimeLabel}`;
}
function renderTimeline() {
  const trip = currentTrip();
  const range = dateRange(trip.startDate, trip.endDate);
  const hasDayZero = trip.days[0]?.isDayZero === true;
  daysBoard.innerHTML = trip.days.map((day, dayIndex) => {
    const activities = day.activities;
    const timeConflicts = activityTimeConflicts(day);
    const dayEnd = timeToMinutes(day.endTime || '21:00');
    const accommodationIndex = activities.findIndex(activity => activity.type === 'accommodation');
    let previousEnd = timeToMinutes(day.startTime);
    let latestScheduledEnd = previousEnd;
    const activityHtml = activities.length ? activities.map((activity, index) => {
      const start = activityStartTime(day, index);
      const conflicts = timeConflicts.get(index) || [];
      const isAccommodation = activity.type === 'accommodation';
      const isLastAccommodation = isAccommodation && index === activities.length - 1;
      const isTransport = activity.type === 'transport' || activity.type === 'overnightTransport';
      const isOvernightTransport = activity.type === 'overnightTransport';
      const isPurchase = activity.type === 'purchase';
      const isWaiting = activity.type === 'waiting';
      const gap = activity.hasTime
        ? gapHtml(dayIndex, index, previousEnd, start)
        : index === accommodationIndex && dayEnd > previousEnd ? gapHtml(dayIndex, index, previousEnd, dayEnd) : '';
      if (activity.hasTime) {
        previousEnd = start + Number(activity.duration);
        if (!isOvernightTransport) latestScheduledEnd = Math.max(latestScheduledEnd, previousEnd);
      }
      const alternativeButtons = activity.alternatives.map((alternative, alternativeIndex) => `<button class="alternative-chip" data-action="select-activity-alternative" data-alternative-index="${alternativeIndex}">备选：${escapeHtml(alternative.title)}</button>`).join('');
      const routeHtml = isTransport ? `<div class="activity-route"><span>${escapeHtml(activity.fromLocation || '出发地点')}</span><b aria-label="前往">→</b><span>${escapeHtml(activity.toLocation || '到达地点')}</span></div>` : '';
      const arrivalNextDay = isOvernightTransport && activity.hasTime && start + Number(activity.duration) >= 1440;
      const timeHtml = isAccommodation ? `<span class="accommodation-time-label">${isLastAccommodation ? '入住' : '住宿'}</span>${isLastAccommodation || activity.timeFixed ? `<small>${formatTime(activity.timeFixed ? start : dayEnd)}</small>` : ''}` : activity.hasTime ? `<span>${formatTime(start)}</span><small>${activity.duration}分钟${arrivalNextDay ? ` · 次日 ${formatTime(start + Number(activity.duration))} 到达` : ''}</small>` : '';
      const conflictTime = minutes => `${minutes >= 1440 ? '次日 ' : ''}${formatTime(minutes)}`;
      const conflictHtml = conflicts.length ? `<div class="time-overlap-warning" role="status">⚠ 时间重叠：${conflicts.map(conflict => `与「${escapeHtml(conflict.title)}」重叠 ${conflict.minutes} 分钟（${conflictTime(conflict.start)}–${conflictTime(conflict.end)}）`).join('；')}</div>` : '';
      const movementActions = isAccommodation ? '' : '<button data-action="up">上移</button><button data-action="down">下移</button><button data-action="insert-before">在之前插入行程</button><button data-action="insert-after">在之后插入行程</button>';
      if (isWaiting) {
        return `${gap}<div class="activity activity-waiting${conflicts.length ? ' has-time-overlap' : ''}" data-day="${dayIndex}" data-index="${index}">
          <div class="time">${activity.timeFixed ? `<span>${formatTime(start)}</span>` : ''}</div><span class="activity-dot"></span><div class="activity-card is-waiting${activity.timeFixed ? ' is-time-fixed' : ''}${conflicts.length ? ' has-time-overlap' : ''}" draggable="true" data-day="${dayIndex}" data-index="${index}" aria-label="拖动等待安排：${escapeHtml(activity.title)} ${activity.duration}分钟">
            <span class="waiting-summary">${escapeHtml(activity.title)} ${activity.duration}分钟</span>
            <details class="activity-menu"><summary aria-label="更多操作" title="更多操作">⋮</summary><div class="activity-menu-items"><button data-action="toggle-complete" aria-pressed="${activity.completed}">${activity.completed ? '取消完成' : '标记完成'}</button>${movementActions}<button data-action="edit">编辑</button><button data-action="add-alternative">添加备用安排</button><button data-action="delete">删除</button></div></details>
            ${conflictHtml}
          </div>
        </div>`;
      }
      return `${gap}<div class="activity${!activity.hasTime ? ' activity-untimed' : ''}${isAccommodation ? ' activity-accommodation' : ''}${isTransport ? ' activity-transport' : ''}${isOvernightTransport ? ' activity-overnight-transport' : ''}${isPurchase ? ' activity-purchase' : ''}${conflicts.length ? ' has-time-overlap' : ''}"><div class="time">${timeHtml}</div><span class="activity-dot"></span>
        <div class="activity-card${activity.completed ? ' is-complete' : ''}${!activity.hasTime ? ' is-untimed' : ''}${!activity.hasCost ? ' is-no-cost' : ''}${activity.timeFixed ? ' is-time-fixed' : ''}${isAccommodation ? ' is-accommodation' : ''}${isTransport ? ' is-transport' : ''}${isOvernightTransport ? ' is-overnight-transport' : ''}${isPurchase ? ' is-purchase' : ''}${conflicts.length ? ' has-time-overlap' : ''}" draggable="true" data-day="${dayIndex}" data-index="${index}" aria-label="${isAccommodation ? '住宿安排，可拖动到其他天：' : '拖动安排：'}${escapeHtml(activity.title)}"><div class="activity-main"><div><h4>${escapeHtml(activity.title)}</h4>${routeHtml}${activity.detail ? `<p>${escapeHtml(activity.detail)}</p>` : ''}</div></div>
          ${activity.hasCost ? `<div class="activity-meta expense-meta">${activity.expenses.map(expense => `<strong>${escapeHtml(expense.category)} ${formatCurrency(expenseTotalForTrip(expense, trip), expense.currency)}</strong>`).join('')}</div>` : ''}
        <details class="activity-menu"><summary aria-label="更多操作" title="更多操作">⋮</summary><div class="activity-menu-items"><button data-action="toggle-complete" aria-pressed="${activity.completed}">${activity.completed ? '取消完成' : '标记完成'}</button>${movementActions}<button data-action="edit">编辑</button><button data-action="add-alternative">添加备用安排</button><button data-action="delete">删除</button></div></details>
        ${conflictHtml}
        ${alternativeButtons ? `<div class="activity-alternatives"><span>备用方案：</span>${alternativeButtons}</div>` : ''}</div></div>`;
    }).join('') : '<div class="empty-state">暂无安排</div>';
    const date = new Date(range.start);
    date.setDate(date.getDate() + dayDateOffset(day, dayIndex, hasDayZero));
    const dayNumber = day.isDayZero ? 0 : dayIndex + 1 - (hasDayZero ? 1 : 0);
    const dayAlternatives = day.alternatives.map((alternative, alternativeIndex) => `<button class="alternative-chip" data-day="${dayIndex}" data-alternative-index="${alternativeIndex}" data-action="select-day-alternative">备用：${escapeHtml(alternative.name)}</button>`).join('');
    const endGap = !day.isDayZero && accommodationIndex < 0 && activities.length && dayEnd > previousEnd
      ? gapHtml(dayIndex, activities.length, previousEnd, dayEnd)
      : '';
    const overtimeMinutes = Math.max(0, latestScheduledEnd - dayEnd);
    const overtimeHtml = !day.isDayZero && overtimeMinutes >= 10
      ? `<div class="schedule-overrun" role="status">超出当日结束时间 ${Math.floor(overtimeMinutes / 60)}小时${overtimeMinutes % 60 ? `${overtimeMinutes % 60}分钟` : ''}</div>`
      : '';
    return `<section class="day-column" data-day="${dayIndex}">
      <div class="day-column-header"><div class="day-heading"><div class="day-heading-meta"><span class="day-label">DAY ${dayNumber}</span><small>${formatDate(date)}</small>${!day.isDayZero && trip.days.length - (hasDayZero ? 1 : 0) > 1 ? `<div class="day-reorder"><span class="day-drag-handle" draggable="true" data-day="${dayIndex}" title="拖动整天调整顺序" aria-hidden="true">⠿</span><button type="button" data-move-day="${dayIndex}" data-direction="-1" aria-label="将 DAY ${dayNumber} 左移一天" title="左移一天"${dayIndex === (hasDayZero ? 1 : 0) ? ' disabled' : ''}>‹</button><button type="button" data-move-day="${dayIndex}" data-direction="1" aria-label="将 DAY ${dayNumber} 右移一天" title="右移一天"${dayIndex === trip.days.length - 1 ? ' disabled' : ''}>›</button></div>` : ''}</div><div class="day-heading-line"><h3>${escapeHtml(day.title)}</h3><button class="day-title-edit" type="button" data-edit-day-title="${dayIndex}" aria-label="修改 DAY ${dayNumber} 标题" title="修改标题">✎</button></div><div class="day-title-editor" data-day-title-editor="${dayIndex}" hidden><input type="text" maxlength="60" aria-label="每日标题"><button type="button" data-save-day-title="${dayIndex}">保存</button><button type="button" data-cancel-day-title="${dayIndex}">取消</button></div></div><div class="day-plan-actions"><label class="day-start">开始 <input data-day-start="${dayIndex}" type="time" value="${day.startTime}"></label><label class="day-start">结束 <input data-day-end="${dayIndex}" type="time" value="${day.endTime || '21:00'}"></label><button class="plan-button" data-day="${dayIndex}" data-action="add-day-alternative">＋ 备用整日</button>${dayAlternatives}</div></div>
      <div class="timeline">${activityHtml}${endGap}${overtimeHtml}<div class="day-end-marker"><span>当日结束</span><time>${formatTime(dayEnd)}</time></div><button class="day-add-button" data-action="add-day-activity" data-day="${dayIndex}">＋ 添加安排</button></div>
    </section>`;
  }).join('');
  updateTripProgress();
  daysBoard.querySelectorAll('[data-edit-day-title]').forEach(button => button.addEventListener('click', () => {
    const dayIndex = Number(button.dataset.editDayTitle);
    const editor = daysBoard.querySelector(`[data-day-title-editor="${dayIndex}"]`);
    const input = editor.querySelector('input');
    input.value = trip.days[dayIndex].title;
    button.hidden = true;
    button.previousElementSibling.hidden = true;
    editor.hidden = false;
    input.focus();
    input.select();
  }));
  daysBoard.querySelectorAll('[data-save-day-title]').forEach(button => button.addEventListener('click', () => {
    const dayIndex = Number(button.dataset.saveDayTitle);
    const input = daysBoard.querySelector(`[data-day-title-editor="${dayIndex}"] input`);
    const title = input.value.trim();
    if (!title) {
      showToast('每日标题不能为空');
      input.focus();
      return;
    }
    trip.days[dayIndex].title = title;
    trip.days[dayIndex].isTitleCustom = true;
    persist();
    renderTimeline();
    showToast('每日标题已更新');
  }));
  daysBoard.querySelectorAll('[data-cancel-day-title]').forEach(button => button.addEventListener('click', () => renderTimeline()));
  daysBoard.querySelectorAll('[data-day-title-editor] input').forEach(input => input.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      input.closest('.day-title-editor').querySelector('[data-save-day-title]').click();
    } else if (event.key === 'Escape') {
      renderTimeline();
    }
  }));
  daysBoard.querySelectorAll('.activity-card, .day-plan-actions [data-action], .schedule-gap [data-action], .day-add-button').forEach(card => card.addEventListener('click', event => {
    const actionElement = event.target.closest('[data-action]');
    const action = actionElement?.dataset.action;
    if (!action) return;
    card.querySelector('.activity-menu')?.removeAttribute('open');
    const dayIndex = Number(card.dataset.day);
    const index = Number(card.dataset.index);
    const activities = trip.days[dayIndex].activities;
    if (action === 'toggle-complete') {
      activities[index].completed = !activities[index].completed;
      persist(); renderTimeline(); return;
    }
    if (action === 'add-day-activity') {
      selectedDay = dayIndex; insertingActivityIndex = activities.length; insertingAroundActivity = false; newActivityTime = ''; newActivityDuration = 0; openEditor(); return;
    }
    if (action === 'insert-activity') {
      selectedDay = dayIndex; insertingActivityIndex = Number(actionElement.dataset.insertIndex); insertingAroundActivity = false; newActivityTime = actionElement.dataset.insertTime; newActivityDuration = Number(actionElement.dataset.insertDuration); openEditor(); return;
    }
    if (action === 'insert-before' || action === 'insert-after') {
      selectedDay = dayIndex;
      insertingActivityIndex = index + (action === 'insert-after' ? 1 : 0);
      insertingAroundActivity = true;
      newActivityTime = '';
      newActivityDuration = 0;
      addingActivityAlternative = false;
      openEditor();
      return;
    }
    if (action === 'select-day-alternative') {
      const alternativeIndex = Number(actionElement.dataset.alternativeIndex);
      const alternative = trip.days[dayIndex].alternatives[alternativeIndex];
      [trip.days[dayIndex].activities, alternative.activities] = [alternative.activities, trip.days[dayIndex].activities];
      keepAccommodationLast(trip.days[dayIndex].activities);
      keepAccommodationLast(alternative.activities);
      persist(); renderTimeline(); updateCost(); showToast(`已切换到整日备用方案“${alternative.name}”，原方案已保留为备用`);
      return;
    }
    if (action === 'add-day-alternative') {
      addingDayAlternativeIndex = dayIndex;
      $('#planName').value = `备用方案 ${trip.days[dayIndex].alternatives.length + 1}`;
      planDialog.showModal();
      $('#planName').focus();
      return;
    }
    if (action === 'select-activity-alternative') {
      const alternativeIndex = Number(actionElement.dataset.alternativeIndex);
      const activity = activities[index];
      const primary = { ...activity, alternatives: [] };
      const alternative = activity.alternatives[alternativeIndex];
      Object.assign(activity, { ...alternative, alternatives: activity.alternatives });
      activity.alternatives[alternativeIndex] = primary;
      keepAccommodationLast(activities);
      persist(); renderTimeline(); updateCost(); showToast('已切换活动备用方案，原安排已保留为备用');
      return;
    }
    if (action === 'add-alternative') {
      selectedDay = dayIndex; addingActivityAlternative = true; openEditor(index); return;
    }
    if (action === 'edit') { selectedDay = dayIndex; return openEditor(index); }
    if (action === 'delete') { activities.splice(index, 1); persist(); renderTimeline(); updateCost(); showToast('安排已删除'); return; }
    if (action === 'up' && activities[index].type !== 'accommodation' && index > 0) [activities[index - 1], activities[index]] = [activities[index], activities[index - 1]];
    if (action === 'down' && activities[index].type !== 'accommodation' && index < activities.length - 1 && activities[index + 1].type !== 'accommodation') [activities[index], activities[index + 1]] = [activities[index + 1], activities[index]];
    if (action === 'up' || action === 'down') { persist(); renderTimeline(); showToast('顺序已调整，后续时间自动顺延'); }
  }));
  let draggedActivity = null;
  let draggedDay = null;
  const clearDayDropIndicators = () => daysBoard.querySelectorAll('.day-drop-before, .day-drop-after').forEach(column => column.classList.remove('day-drop-before', 'day-drop-after'));
  daysBoard.querySelectorAll('[data-move-day]').forEach(button => button.addEventListener('click', () => {
    const sourceIndex = Number(button.dataset.moveDay);
    const direction = Number(button.dataset.direction);
    const targetIndex = sourceIndex + direction;
    moveDay(sourceIndex, direction < 0 ? targetIndex : targetIndex + 1);
    const movedButton = daysBoard.querySelector(`[data-move-day="${targetIndex}"][data-direction="${direction}"]:not(:disabled)`)
      || daysBoard.querySelector(`[data-move-day="${targetIndex}"]:not(:disabled)`);
    movedButton?.focus();
  }));
  daysBoard.querySelectorAll('.day-drag-handle').forEach(handle => {
    handle.addEventListener('dragstart', event => {
      draggedDay = Number(handle.dataset.day);
      handle.closest('.day-column').classList.add('is-day-dragging');
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', 'day');
    });
    handle.addEventListener('dragend', () => {
      draggedDay = null;
      handle.closest('.day-column').classList.remove('is-day-dragging');
      clearDayDropIndicators();
    });
  });
  daysBoard.querySelectorAll('.activity-card').forEach(card => {
    card.addEventListener('dragstart', event => {
      draggedActivity = { dayIndex: Number(card.dataset.day), activityIndex: Number(card.dataset.index) };
      card.classList.add('is-dragging');
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', 'activity');
    });
    card.addEventListener('dragend', () => {
      draggedActivity = null;
      card.classList.remove('is-dragging');
      daysBoard.querySelectorAll('.is-drag-over').forEach(target => target.classList.remove('is-drag-over'));
    });
    card.addEventListener('dragover', event => {
      if (!draggedActivity) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      card.classList.add('is-drag-over');
    });
    card.addEventListener('dragleave', () => card.classList.remove('is-drag-over'));
    card.addEventListener('drop', event => {
      if (!draggedActivity) return;
      event.preventDefault();
      event.stopPropagation();
      card.classList.remove('is-drag-over');
      const targetDayIndex = Number(card.dataset.day);
      const targetIndex = Number(card.dataset.index);
      moveActivity(draggedActivity.dayIndex, draggedActivity.activityIndex, targetDayIndex, targetIndex);
      draggedActivity = null;
    });
  });
  daysBoard.querySelectorAll('.day-column').forEach(column => {
    column.addEventListener('dragover', event => {
      if (draggedDay !== null) {
        const targetIndex = Number(column.dataset.day);
        clearDayDropIndicators();
        if (trip.days[targetIndex].isDayZero) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        const before = event.clientX < column.getBoundingClientRect().left + column.offsetWidth / 2;
        column.classList.add(before ? 'day-drop-before' : 'day-drop-after');
        return;
      }
      if (!draggedActivity) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      column.classList.add('is-drag-over');
    });
    column.addEventListener('dragleave', event => {
      if (!column.contains(event.relatedTarget)) column.classList.remove('is-drag-over', 'day-drop-before', 'day-drop-after');
    });
    column.addEventListener('drop', event => {
      if (draggedDay !== null) {
        const targetIndex = Number(column.dataset.day);
        if (trip.days[targetIndex].isDayZero) return;
        event.preventDefault();
        const before = event.clientX < column.getBoundingClientRect().left + column.offsetWidth / 2;
        const sourceIndex = draggedDay;
        draggedDay = null;
        clearDayDropIndicators();
        column.classList.remove('is-day-dragging');
        moveDay(sourceIndex, targetIndex + (before ? 0 : 1));
        return;
      }
      if (!draggedActivity) return;
      event.preventDefault();
      column.classList.remove('is-drag-over');
      moveActivity(draggedActivity.dayIndex, draggedActivity.activityIndex, Number(column.dataset.day), trip.days[Number(column.dataset.day)].activities.length);
      draggedActivity = null;
    });
  });
  const restoreFocusAfterTimelineRender = relatedTarget => {
    if (!relatedTarget) return;
    if (relatedTarget.dataset?.dayEnd !== undefined) {
      daysBoard.querySelector(`[data-day-end="${relatedTarget.dataset.dayEnd}"]`)?.focus();
    } else if (relatedTarget.dataset?.dayStart !== undefined) {
      daysBoard.querySelector(`[data-day-start="${relatedTarget.dataset.dayStart}"]`)?.focus();
    }
  };
  const commitDayStartTime = (input, relatedTarget) => {
    const dayIndex = Number(input.dataset.dayStart);
    const day = trip.days[dayIndex];
    if (!day) return;
    const startTime = input.value;
    if (!startTime || !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) || timeToMinutes(startTime) >= timeToMinutes(day.endTime || '21:00')) {
      input.value = day.startTime;
      showToast('开始时间需早于结束时间');
      return;
    }
    if (startTime === day.startTime) return;
    day.startTime = startTime;
    persist();
    renderTimeline();
    showToast('开始时间已更新，全天行程自动顺延');
    restoreFocusAfterTimelineRender(relatedTarget);
  };
  const commitDayEndTime = (input, relatedTarget) => {
    const dayIndex = Number(input.dataset.dayEnd);
    const day = trip.days[dayIndex];
    if (!day) return;
    const endTime = input.value;
    if (!endTime || !/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime) || timeToMinutes(endTime) <= timeToMinutes(day.startTime)) {
      input.value = day.endTime || '21:00';
      showToast('结束时间需晚于开始时间');
      return;
    }
    if (endTime === (day.endTime || '21:00')) return;
    day.endTime = endTime;
    persist();
    renderTimeline();
    showToast('当日结束时间已更新');
    restoreFocusAfterTimelineRender(relatedTarget);
  };
  daysBoard.querySelectorAll('[data-day-start]').forEach(input => {
    input.addEventListener('blur', event => {
      commitDayStartTime(event.target, event.relatedTarget);
    });
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        event.target.blur();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        const day = trip.days[Number(event.target.dataset.dayStart)];
        if (day) event.target.value = day.startTime;
        event.target.blur();
      }
    });
  });
  daysBoard.querySelectorAll('[data-day-end]').forEach(input => {
    input.addEventListener('blur', event => {
      commitDayEndTime(event.target, event.relatedTarget);
    });
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        event.target.blur();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        const day = trip.days[Number(event.target.dataset.dayEnd)];
        if (day) event.target.value = day.endTime || '21:00';
        event.target.blur();
      }
    });
  });
}
function moveDay(sourceIndex, insertionIndex) {
  const trip = currentTrip();
  const firstTripDay = trip.days[0]?.isDayZero ? 1 : 0;
  if (sourceIndex < firstTripDay || sourceIndex >= trip.days.length || insertionIndex < firstTripDay || insertionIndex > trip.days.length) return;
  const targetIndex = insertionIndex > sourceIndex ? insertionIndex - 1 : insertionIndex;
  if (sourceIndex === targetIndex) return;
  const selected = trip.days[selectedDay];
  const [day] = trip.days.splice(sourceIndex, 1);
  trip.days.splice(targetIndex, 0, day);
  selectedDay = trip.days.indexOf(selected);
  trip.days.forEach((item, index) => {
    if (!item.isTitleCustom && /^第 \d+ 天$/.test(item.title)) item.title = `第 ${index + 1 - firstTripDay} 天`;
  });
  persist();
  renderTimeline();
  showToast('整日安排顺序已调整，日期已更新');
}
function moveActivity(sourceDayIndex, sourceIndex, targetDayIndex, targetIndex) {
  const trip = currentTrip();
  const sourceActivities = trip.days[sourceDayIndex]?.activities;
  const targetActivities = trip.days[targetDayIndex]?.activities;
  if (!sourceActivities || !targetActivities || !sourceActivities[sourceIndex]) return;
  const activity = sourceActivities[sourceIndex];
  if (sourceDayIndex === targetDayIndex && activity.type === 'accommodation') return;
  if (sourceDayIndex === targetDayIndex && (targetIndex === sourceIndex || targetIndex === sourceIndex + 1)) return;
  sourceActivities.splice(sourceIndex, 1);
  if (!activity.timeFixed) {
    activity.timeLocked = false;
    delete activity.time;
  }
  const adjustedIndex = sourceDayIndex === targetDayIndex && targetIndex > sourceIndex ? targetIndex - 1 : targetIndex;
  const firstAccommodationIndex = targetActivities.findIndex(item => item.type === 'accommodation');
  const lastAllowedIndex = firstAccommodationIndex < 0 ? targetActivities.length : firstAccommodationIndex;
  const insertionIndex = activity.type === 'accommodation'
    ? targetActivities.length
    : Math.max(0, Math.min(adjustedIndex, lastAllowedIndex));
  targetActivities.splice(insertionIndex, 0, activity);
  keepAccommodationLast(sourceActivities);
  if (targetActivities !== sourceActivities) keepAccommodationLast(targetActivities);
  persist();
  renderTimeline();
  updateCost();
  showToast(sourceDayIndex === targetDayIndex ? '安排顺序已调整，后续时间自动顺延' : '安排已移动到其他天，时间已自动顺延');
}
function updateCost() {
  const trip = currentTrip();
  renderCurrencyOptions(trip);
  const total = expenseTotal(trip);
  const displayCurrency = trip.displayCurrency;
  const displayedTotal = convertFromCny(total, displayCurrency, trip);
  $('#memberCount').textContent = `${trip.members} 人同行`;
  const memberRoleCounts = trip.familyMembers.reduce((counts, member) => {
    counts[member.role] = (counts[member.role] || 0) + 1;
    return counts;
  }, {});
  $('#memberHint').textContent = ['成人', '儿童', '老人']
    .filter(role => memberRoleCounts[role])
    .map(role => `${memberRoleCounts[role]} 位${role}`)
    .join(' · ');
  $('#totalCost').textContent = formatCurrency(displayedTotal, displayCurrency);
  $('#perPerson').textContent = formatCurrency(displayedTotal / trip.members, displayCurrency);
  $('#displayCurrency').value = displayCurrency;
  renderCategorySummaries(trip, displayCurrency, total);
  renderMembers();
}
function formatSummaryDuration(minutes) {
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return `${hours ? `${hours}小时` : ''}${remainingMinutes ? `${remainingMinutes}分` : ''}` || '0分';
}
function renderCategorySummaries(trip, displayCurrency, totalCostCny) {
  const expenses = new Map();
  const durations = new Map();
  const activityTypeNames = {
    activity: '普通活动',
    accommodation: '住宿',
    transport: '交通',
    overnightTransport: '卧铺交通',
    purchase: '物品购买',
    waiting: '等待'
  };
  trip.days.forEach(day => day.activities.forEach(activity => {
    if (activity.hasCost) {
      activity.expenses.forEach(expense => {
        const category = expense.category || '其他';
        expenses.set(category, (expenses.get(category) || 0) + expenseTotalForTrip(expense, trip) * trip.exchangeRates[expense.currency]);
      });
    }
    if (activity.hasTime && Number(activity.duration) > 0) {
      const category = activityTypeNames[activity.type] || '普通活动';
      durations.set(category, (durations.get(category) || 0) + Number(activity.duration));
    }
  }));
  const renderRows = (container, entries, total, formatValue) => {
    const rows = [...entries].filter(([, value]) => value > 0);
    container.innerHTML = rows.length
      ? rows.map(([category, value]) => `<div class="summary-stat-row"><div><span>${escapeHtml(category)}</span><strong>${escapeHtml(formatValue(value))}</strong></div></div>`).join('')
      : '<small class="summary-stat-empty">暂无统计</small>';
  };
  renderRows(
    $('#expenseCategorySummary'),
    expenses,
    totalCostCny,
    amount => formatCurrency(convertFromCny(amount, displayCurrency, trip), displayCurrency)
  );
  const totalDuration = [...durations.values()].reduce((sum, value) => sum + value, 0);
  renderRows($('#timeCategorySummary'), durations, totalDuration, formatSummaryDuration);
}
function renderTripHeader() {
  const trip = currentTrip();
  const range = dateRange(trip.startDate, trip.endDate);
  $('#tripName').textContent = tripDisplayName(trip);
  $('#tripNameCrumb').textContent = tripDisplayName(trip);
  const startLabel = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric' }).format(range.start);
  const endLabel = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric' }).format(new Date(`${trip.endDate}T00:00:00`));
  $('#tripMeta').innerHTML = `${startLabel} — ${endLabel} <span class="muted-separator">·</span> ${range.days}天${Math.max(0, range.days - 1)}晚 <span class="muted-separator">·</span> ${escapeHtml(trip.destination)}`;
  $('#tripFileName').textContent = tripDisplayName(trip);
  $('#tripFilePath').textContent = tripFileName(trip);
}
function renderApp() {
  const trip = currentTrip();
  selectedDay = Math.min(selectedDay, trip.days.length - 1);
  renderCurrencyOptions(trip);
  renderTripHeader(); renderTimeline(); renderTodos(); updateCost();
  updateDayZeroButton();
}
function setActivityTimeEnabled(enabled) {
  $('#toggleActivityTime').classList.toggle('is-active', enabled);
  $('#toggleActivityTime').setAttribute('aria-pressed', String(enabled));
  $('#activityTimeFields').hidden = !enabled;
  $('#activityFixedTimeOption').hidden = !enabled;
  $('#activityStartTime').required = enabled;
  $('#activityEndTime').required = enabled;
  if (enabled && Number($('#activityDuration').value) < 10) $('#activityDuration').value = 60;
  if (enabled) syncActivityEndTime();
}
function setActivityCostEnabled(enabled) {
  $('#toggleActivityCost').classList.toggle('is-active', enabled);
  $('#toggleActivityCost').setAttribute('aria-pressed', String(enabled));
  $('#activityCostFields').hidden = !enabled;
}
function syncActivityTypeFields() {
  const type = $('#activityType').value;
  const isTransport = type === 'transport' || type === 'overnightTransport';
  $('#transportLocationFields').hidden = !isTransport;
  $('#activityEndTimeLabel').textContent = type === 'overnightTransport' ? '到达时间' : '结束时间';
  $('#overnightTimeHint').hidden = type !== 'overnightTransport';
}
function openEditor(index = -1) {
  editingIndex = index;
  const activity = index >= 0 ? currentTrip().days[selectedDay].activities[index] : { type: 'activity', title: '', detail: '', expenses: [{ category: '其他', cost: 0, currency: 'CNY', costMode: 'total' }], duration: 60, hasTime: true, hasCost: true };
  $('#dialogMode').textContent = addingActivityAlternative ? '新增活动备用方案' : (insertingAroundActivity ? '插入行程' : (index >= 0 ? '编辑安排' : '新增安排'));
  $('#dialogTitle').textContent = index >= 0 ? activity.title : '添加行程';
  $('#activityName').value = activity.title; $('#activityDetail').value = activity.detail;
  $('#activityType').value = activity.type || 'activity';
  $('#transportFrom').value = activity.fromLocation || '';
  $('#transportTo').value = activity.toLocation || '';
  renderCurrencyOptions(); renderExpenseEditors(activity.expenses?.length ? activity.expenses : [{ category: '其他', cost: 0, currency: 'CNY', costMode: 'total' }]); $('#activityDuration').value = index < 0 && newActivityDuration >= 10 ? newActivityDuration : activity.duration;
  const day = currentTrip().days[selectedDay];
  const suggestedIndex = insertingActivityIndex < 0 ? day.activities.length : insertingActivityIndex;
  $('#activityStartTime').value = index >= 0 && activity.timeLocked ? activity.time : newActivityTime || formatTime(activityStartTime(day, index >= 0 ? index : suggestedIndex));
  $('#activityTimeFixed').checked = activity.timeFixed === true;
  syncActivityTypeFields();
  setActivityTimeEnabled(activity.hasTime);
  setActivityCostEnabled(activity.hasCost);
  dialog.showModal(); $('#activityName').focus();
}
function openCurrencyDialog() {
  const trip = currentTrip();
  renderCurrencyRates(trip);
  currencyDialog.showModal();
  $('#currencyRateGrid input').focus();
}
function renderCurrencyRates(trip = currentTrip()) {
  $('#currencyRateGrid').innerHTML = currencyCodes(trip)
    .filter(currency => currency !== 'CNY')
    .map(currency => {
      const name = builtInCurrencyNames[currency] || trip.customCurrencies.find(item => item.code === currency).name;
      return `<label>${escapeHtml(name)} ${escapeHtml(currency)}<input id="rate${escapeHtml(currency)}" type="number" min="0.0001" step="any" value="${trip.exchangeRates[currency]}" required></label>`;
    }).join('');
}
['activityStartTime', 'activityDuration'].forEach(id => document.querySelector(`#${id}`).addEventListener('input', syncActivityEndTime));
document.querySelector('#activityEndTime').addEventListener('input', syncActivityDuration);
document.addEventListener('wheel', event => {
  const input = event.target.closest?.('input[type="time"]');
  if (!input || !event.deltaY) return;
  event.preventDefault();
  const [hours, minutes] = (input.value || '09:00').split(':').map(Number);
  const direction = event.deltaY < 0 ? 1 : -1;
  const nextMinutes = (hours * 60 + minutes + direction * 5 + 1440) % 1440;
  input.value = formatTime(nextMinutes);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}, { passive: false });
$('#activityType').addEventListener('change', event => {
  const defaultCategory = { accommodation: '住宿费', transport: '市内交通', overnightTransport: '往返交通', purchase: '旅行物品' }[event.target.value];
  if (defaultCategory) {
    const firstExpenseCategory = $('#activityExpenses [data-expense-category]');
    if (firstExpenseCategory) firstExpenseCategory.value = defaultCategory;
  }
  if (event.target.value === 'waiting') {
    setActivityTimeEnabled(true);
    if (!$('#activityName').value.trim()) $('#activityName').value = '候车';
  }
  syncActivityTypeFields();
});
$('#toggleActivityTime').addEventListener('click', () => {
  if ($('#activityType').value === 'waiting') return showToast('等待安排需要记录持续时间');
  setActivityTimeEnabled(!$('#toggleActivityTime').classList.contains('is-active'));
});
$('#toggleActivityCost').addEventListener('click', () => setActivityCostEnabled(!$('#toggleActivityCost').classList.contains('is-active')));
$('#addActivityExpense').addEventListener('click', () => {
  const expenses = readExpenseEditors();
  expenses.push({ category: '其他', cost: 0, currency: currentTrip().displayCurrency, costMode: 'total' });
  renderExpenseEditors(expenses);
});
$('#activityExpenses').addEventListener('click', event => {
  const modeButton = event.target.closest('[data-expense-mode]');
  if (modeButton) {
    const row = modeButton.closest('[data-expense-row]');
    row.querySelectorAll('[data-expense-mode]').forEach(button => {
      const selected = button === modeButton;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    return;
  }
  const removeButton = event.target.closest('[data-remove-expense]');
  if (removeButton) {
    const expenses = readExpenseEditors();
    expenses.splice([...$('#activityExpenses').querySelectorAll('[data-expense-row]')].indexOf(removeButton.closest('[data-expense-row]')), 1);
    if (!expenses.length) expenses.push({ category: '其他', cost: 0, currency: 'CNY', costMode: 'total' });
    renderExpenseEditors(expenses);
  }
});
form.addEventListener('submit', event => {
  event.preventDefault();
  const type = $('#activityType').value;
  const hasTime = $('#toggleActivityTime').classList.contains('is-active');
  const hasCost = $('#toggleActivityCost').classList.contains('is-active');
  let duration = hasTime ? Number($('#activityDuration').value) : 0;
  if (hasTime && (!Number.isInteger(duration) || duration < 10)) return showToast('时长需为 10 分钟以上的整数');
  const startTime = hasTime ? $('#activityStartTime').value : '';
  const endTime = $('#activityEndTime').value;
  if (hasTime && (!startTime || !endTime)) return showToast('请填写开始和结束时间');
  if (hasTime) {
    if (endTimeFor(startTime, duration) !== endTime) return showToast('请修改到达时间或时长，使两者保持一致');
  }
  const fromLocation = $('#transportFrom').value.trim();
  const toLocation = $('#transportTo').value.trim();
  const activity = normalizeActivity({
    type, fromLocation, toLocation, title: $('#activityName').value.trim(), detail: $('#activityDetail').value.trim(), hasTime, hasCost,
    ...(hasTime ? { duration, time: startTime, timeLocked: Boolean(startTime), timeFixed: $('#activityTimeFixed').checked } : {}),
    ...(hasCost ? { expenses: readExpenseEditors() } : {})
  }, currencyCodes(currentTrip()));
  if (!activity.title) return showToast('请填写安排名称');
  const day = currentTrip().days[selectedDay];
  const previousStartTime = editingIndex >= 0 && day.activities[editingIndex].hasTime
    ? activityStartTime(day, editingIndex)
    : null;
  const suggestedIndex = insertingActivityIndex < 0 ? day.activities.length : insertingActivityIndex;
  const suggestedTime = hasTime ? formatTime(editingIndex >= 0 ? activityStartTime(day, editingIndex) : (newActivityTime ? timeToMinutes(newActivityTime) : activityStartTime(day, suggestedIndex))) : '';
  if (hasTime) activity.timeLocked = activity.timeFixed || addingActivityAlternative || startTime !== suggestedTime || Boolean(newActivityTime)
    || (editingIndex >= 0 && day.activities[editingIndex].timeLocked);
  if (addingActivityAlternative) {
    currentTrip().days[selectedDay].activities[editingIndex].alternatives.push(activity);
  } else if (editingIndex >= 0) {
    currentTrip().days[selectedDay].activities[editingIndex] = normalizeActivity({ ...currentTrip().days[selectedDay].activities[editingIndex], ...activity }, currencyCodes(currentTrip()));
    if (hasTime && previousStartTime !== null && timeToMinutes(startTime) > previousStartTime) {
      shiftOverlappingActivities(day, editingIndex);
    }
  }
  else {
    if (!activity.timeLocked) delete activity.time;
    currentTrip().days[selectedDay].activities.splice(insertingActivityIndex < 0 ? currentTrip().days[selectedDay].activities.length : insertingActivityIndex, 0, activity);
  }
  keepAccommodationLast(currentTrip().days[selectedDay].activities);
  const wasAlternative = addingActivityAlternative;
  const wasInserted = insertingAroundActivity;
  addingActivityAlternative = false; insertingActivityIndex = -1; insertingAroundActivity = false; newActivityTime = ''; newActivityDuration = 0;
  persist(); dialog.close(); renderTimeline(); updateCost(); showToast(wasAlternative ? '活动备用方案已添加' : (editingIndex >= 0 ? '安排已更新，后续时间自动顺延' : (wasInserted ? '安排已插入，后续时间自动顺延' : '安排已添加')));
});
function xmlEscape(value) {
  return String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]);
}
function zipStore(files) {
  const encoder = new TextEncoder();
  const crc32 = bytes => {
    let crc = 0xffffffff;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
  };
  const chunks = [];
  const directory = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBytes = encoder.encode(name);
    const data = encoder.encode(content);
    const crc = crc32(data);
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true); localView.setUint16(6, 0x0800, true);
    localView.setUint32(14, crc, true); localView.setUint32(18, data.length, true); localView.setUint32(22, data.length, true);
    localView.setUint16(26, nameBytes.length, true); local.set(nameBytes, 30); local.set(data, 30 + nameBytes.length);
    chunks.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true); centralView.setUint16(6, 20, true); centralView.setUint16(8, 0x0800, true);
    centralView.setUint32(16, crc, true); centralView.setUint32(20, data.length, true); centralView.setUint32(24, data.length, true);
    centralView.setUint16(28, nameBytes.length, true); centralView.setUint32(42, offset, true); central.set(nameBytes, 46);
    directory.push(central);
    offset += local.length;
  }
  const directoryOffset = offset;
  const directorySize = directory.reduce((size, entry) => size + entry.length, 0);
  chunks.push(...directory);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, directory.length, true); endView.setUint16(10, directory.length, true);
  endView.setUint32(12, directorySize, true); endView.setUint32(16, directoryOffset, true);
  chunks.push(end);
  return new Blob(chunks, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
function createItineraryWorkbook(rows, dayRanges) {
  const columns = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];
  const cellXml = (value, column, rowNumber) => {
    const reference = `${column}${rowNumber}`;
    if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${reference}" s="${['G', 'H', 'I'].includes(column) ? 3 : 2}"><v>${value}</v></c>`;
    return `<c r="${reference}" s="${rowNumber === 1 ? 1 : 2}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
  };
  const header = ['日期', '星期', '时间', '目的地/活动', '项目', '币种', '单价', '人数', '费用'];
  const sheetRows = [header, ...rows].map((values, index) => {
    const rowNumber = index + 1;
    return `<row r="${rowNumber}">${values.map((value, columnIndex) => cellXml(value, columns[columnIndex], rowNumber)).join('')}</row>`;
  }).join('');
  const merges = dayRanges.filter(range => range.end > range.start)
    .flatMap(range => [`<mergeCell ref="A${range.start}:A${range.end}"/>`, `<mergeCell ref="B${range.start}:B${range.end}"/>`]);
  const files = {
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="行程表" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.##"/></numFmts><fonts count="2"><font><sz val="11"/><name val="等线"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="等线"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF000000"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="dotted"><color rgb="FF777777"/></left><right style="dotted"><color rgb="FF777777"/></right><top style="dotted"><color rgb="FF777777"/></top><bottom style="dotted"><color rgb="FF777777"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="1" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="21"/><cols><col min="1" max="1" width="13" customWidth="1"/><col min="2" max="2" width="8" customWidth="1"/><col min="3" max="3" width="18" customWidth="1"/><col min="4" max="4" width="42" customWidth="1"/><col min="5" max="6" width="12" customWidth="1"/><col min="7" max="9" width="12" customWidth="1"/></cols><sheetData>${sheetRows}</sheetData><autoFilter ref="A1:I${rows.length + 1}"/>${merges.length ? `<mergeCells count="${merges.length}">${merges.join('')}</mergeCells>` : ''}</worksheet>`
  };
  return zipStore(files);
}
function exportExcel() {
  const trip = currentTrip();
  const rows = [];
  const dayRanges = [];
  const startDate = new Date(`${trip.startDate}T00:00:00Z`);
  const projectNames = { '市内交通': '市内交通', '往返交通': '往返交通', '住宿费': '住宿', '旅行物品': '旅行物品', '餐饮费': '餐饮', '门票': '门票' };
  const hasDayZero = trip.days[0]?.isDayZero === true;
  trip.days.forEach((day, dayIndex) => {
    if (!day.activities.length) return;
    const date = new Date(startDate);
    date.setUTCDate(date.getUTCDate() + dayDateOffset(day, dayIndex, hasDayZero));
    const dateLabel = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
    const weekday = date.getUTCDay() || 7;
    const firstRow = rows.length + 2;
    day.activities.forEach((activity, index) => {
      const startMinutes = activity.hasTime ? activityStartTime(day, index) : 0;
      const start = activity.hasTime ? formatTime(startMinutes) : '';
      const end = activity.hasTime ? endTimeFor(start, activity.duration) : '';
      const isLastAccommodation = activity.type === 'accommodation' && index === day.activities.length - 1;
      const timeLabel = isLastAccommodation ? `入住 ${activity.timeFixed ? start : day.endTime || '21:00'}` : activity.type === 'overnightTransport' && startMinutes + Number(activity.duration) >= 1440 ? `${start}-次日${end}` : `${start}-${end}`;
      const description = [activity.title, ['transport', 'overnightTransport'].includes(activity.type) ? `${activity.fromLocation} → ${activity.toLocation}` : '', activity.detail].filter(Boolean).join(' · ');
      const expenses = activity.hasCost ? activity.expenses : [];
      (expenses.length ? expenses : [null]).forEach((expense, expenseIndex) => {
        const expenseType = expense ? expenseCategory(expense.category) : null;
        const people = expense?.costMode === 'perPerson'
          ? (expenseType ? trip.familyMembers.reduce((sum, member) => sum + member.weights[expenseType], 0) : trip.members)
          : (expense ? 1 : '');
        rows.push([
          dateLabel, weekday, activity.hasTime || isLastAccommodation ? timeLabel : '未记录时间',
          expenseIndex === 0 ? description : '',
          expense ? (projectNames[expense.category] || expense.category) : '',
          expense ? expense.currency : '',
          expense ? Number(expense.cost || 0) : '', people, expense ? expenseTotalForTrip(expense, trip) : ''
        ]);
      });
    });
    dayRanges.push({ start: firstRow, end: rows.length + 1 });
  });
  const blob = createItineraryWorkbook(rows, dayRanges);
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = `${safeFilePart(trip.name) || '行程'}-行程.xlsx`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('Excel 行程表已下载');
}
function expenseTotal(trip) {
  return trip.days.reduce((total, day) => total + day.activities.reduce((sum, activity) => sum + activityTotalCny(activity, trip), 0), 0);
}
function downloadTripFile(fileData, trip) {
  const blob = new Blob([JSON.stringify(fileData, null, 2)], { type: 'application/json;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = tripFileName(trip);
  link.click();
  URL.revokeObjectURL(link.href);
}
async function saveTripFile() {
  const trip = currentTrip();
  const fileData = tripFileData(trip);
  try {
    if (supportsFileHandles()) {
      let handle = await readTripHandle(trip.id);
      if (!handle || !(await canWriteHandle(handle))) {
        handle = await window.showSaveFilePicker({
          suggestedName: tripFileName(trip),
          types: [{ description: '行迹旅行文件', accept: { 'application/json': ['.trip.json', '.json'] } }]
        });
        await storeTripHandle(trip.id, handle);
      }
      const writable = await handle.createWritable();
      await writable.write(JSON.stringify(fileData, null, 2));
      await writable.close();
      markTripFileSaved(trip.id);
      showToast(`行程已保存到 ${handle.name}`);
      return;
    }
  } catch (error) {
    if (error.name === 'AbortError') return;
    console.error('保存行程文件失败', error);
    if (error.name === 'SecurityError' || error.name === 'NotSupportedError') {
      downloadTripFile(fileData, trip);
      markTripFileSaved(trip.id);
      showToast('当前环境不能写回原文件，已下载行程文件');
      return;
    }
    showToast(`无法保存到原文件：${error.message}`);
    return;
  }
  downloadTripFile(fileData, trip);
  markTripFileSaved(trip.id);
  showToast('当前浏览器不支持原文件保存，已下载行程文件');
}
async function importTripFile(file) {
  const parsed = JSON.parse(await file.text());
  const migration = migrateTripFile(parsed);
  const trip = migration.trip;
  state.trips.push(trip);
  state.activeTripId = trip.id;
  selectedDay = 0;
  persist(false);
  renderApp();
  return migration;
}
async function openTripFileWithHandle() {
  try {
    const [handle] = await window.showOpenFilePicker({
      multiple: false,
      types: [{ description: '行迹旅行文件', accept: { 'application/json': ['.trip.json', '.json'] } }]
    });
    const migration = await importTripFile(await handle.getFile());
    await storeTripHandle(migration.trip.id, handle);
    showToast(migration.migratedFrom < CURRENT_SCHEMA_VERSION ? `行程文件已打开并从 v${migration.migratedFrom} 升级到 v${CURRENT_SCHEMA_VERSION}` : `行程文件已打开：${handle.name}`);
  } catch (error) {
    if (error.name === 'AbortError') return;
    console.error('打开行程文件失败', error);
    showToast(`无法打开行程文件：${error.message}`);
  }
}
function openTripFile(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  importTripFile(file)
    .then(migration => showToast(migration.migratedFrom < CURRENT_SCHEMA_VERSION ? `行程文件已打开并从 v${migration.migratedFrom} 升级到 v${CURRENT_SCHEMA_VERSION}` : '行程文件已打开'))
    .catch(error => showToast(`无法打开行程文件：${error.message}`))
    .finally(() => { event.target.value = ''; });
}
document.querySelector('#printPdf').addEventListener('click', () => printDialog.showModal());
['closePrintDialog', 'cancelPrintDialog'].forEach(id => document.querySelector(`#${id}`).addEventListener('click', () => printDialog.close()));
document.querySelector('#confirmPrint').addEventListener('click', () => {
  document.body.classList.toggle('print-itinerary-only', document.querySelector('#printItineraryOnly').checked);
  printDialog.close();
  window.print();
});
window.addEventListener('afterprint', () => document.body.classList.remove('print-itinerary-only'));
window.addEventListener('beforeunload', event => {
  if (!dirtyTripIds.size) return;
  event.preventDefault();
  event.returnValue = '';
});
document.querySelector('#exportExcel').addEventListener('click', exportExcel);
document.querySelector('#saveTripFile').addEventListener('click', saveTripFile);
document.querySelector('#openTripFile').addEventListener('click', () => {
  if (supportsFileHandles()) openTripFileWithHandle();
  else document.querySelector('#tripFileInput').click();
});
document.querySelector('#tripFileInput').addEventListener('change', openTripFile);
$('#todoForm').addEventListener('submit', event => {
  event.preventDefault();
  const input = $('#newTodoText');
  const text = input.value.trim();
  if (!text) return;
  currentTrip().todos.push(normalizeTodo({ text }, currentTrip().todos.length));
  persist();
  renderTodos();
  input.value = '';
  input.focus();
});
$('#todoList').addEventListener('change', handleTodoListChange);
$('#todoList').addEventListener('click', event => {
  if (event.target.closest('[data-todo-save], [data-todo-cancel]')) handleTodoListEdit(event);
  else handleTodoListClick(event);
});
$('#todoList').addEventListener('keydown', event => {
  if (!event.target.matches('.todo-edit-input')) return;
  if (event.key === 'Enter') {
    event.preventDefault();
    handleTodoListEdit({ target: event.target.closest('[data-todo-id]').querySelector('[data-todo-save]') });
  } else if (event.key === 'Escape') {
    renderTodos();
  }
});
document.querySelector('#addMember').addEventListener('click', () => {
  const trip = currentTrip();
  trip.familyMembers = [...(trip.familyMembers || []), normalizeMember({ id: `member-${Date.now()}`, name: `成员 ${trip.familyMembers.length + 1}`, role: '成人' }, trip.familyMembers.length)];
  trip.members = trip.familyMembers.length;
  persist();
  renderMembersEditor();
  renderMembers();
  updateCost();
  showToast(`已添加成员，费用已重算为 ${trip.members} 人`);
});
const membersDialog = document.querySelector('#membersDialog');
const membersForm = document.querySelector('#membersForm');
document.querySelector('#manageMembers').addEventListener('click', () => { renderMembersEditor(); membersDialog.showModal(); });
document.querySelector('#addMemberInDialog').addEventListener('click', () => {
  const trip = currentTrip();
  trip.familyMembers.push(normalizeMember({ id: `member-${Date.now()}`, name: `成员 ${trip.familyMembers.length + 1}`, role: '成人' }, trip.familyMembers.length));
  trip.members = trip.familyMembers.length;
  renderMembersEditor();
});
['closeMembersDialog', 'cancelMembersDialog'].forEach(id => document.querySelector(`#${id}`).addEventListener('click', () => membersDialog.close()));
membersForm.addEventListener('submit', event => {
  event.preventDefault();
  const rows = [...document.querySelectorAll('.member-editor-row')];
  const members = rows.map((row, index) => normalizeMember({
    ...currentTrip().familyMembers[index],
    name: row.querySelector('[data-member-name]').value.trim(),
    age: row.querySelector('[data-member-age]').value,
    weights: {
      transport: row.querySelector('[data-weight="transport"]').value,
      ticket: row.querySelector('[data-weight="ticket"]').value,
      dining: row.querySelector('[data-weight="dining"]').value
    }
  }, index));
  if (members.some(member => !member.name)) return showToast('请填写每位成员的姓名');
  currentTrip().familyMembers = members;
  currentTrip().members = members.length;
  persist();
  membersDialog.close();
  renderApp();
  showToast('成员与优惠权重已保存，费用已重算');
});
document.querySelector('#newTripButton').addEventListener('click', () => {
  const today = new Date();
  const iso = date => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  selectedExampleTrip = null;
  $('#newTripExample').value = '';
  $('#newTripUploadFile').value = '';
  $('#newTripExampleHint').textContent = '选择示例后，可以继续修改行程名称、目的地、日期和同行人数。';
  $('#newTripName').value = '';
  $('#newTripDestination').value = '';
  $('#newTripStart').value = iso(today);
  $('#newTripEnd').value = iso(new Date(today.getTime() + 4 * 86400000));
  $('#newTripMembers').value = currentTrip().members;
  tripDialog.showModal(); $('#newTripName').focus();
});
$('#newTripExample').addEventListener('change', async event => {
  const path = event.target.value;
  selectedExampleTrip = null;
  if (!path) {
    $('#newTripExampleHint').textContent = '选择示例后，可以继续修改行程名称、目的地、日期和同行人数。';
    $('#newTripName').value = '';
    $('#newTripDestination').value = '';
    return;
  }

  if (window.location.protocol === 'file:') {
    const exampleFileInput = $('#newTripExampleFile');
    exampleFileInput.dataset.examplePath = path;
    exampleFileInput.value = '';
    $('#newTripExample').value = '';
    $('#newTripExampleHint').textContent = `本地打开时，请在文件选择器中选择 ${path.split('/').pop()}。`;
    exampleFileInput.click();
    return;
  }

  const submitButton = tripForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  $('#newTripExampleHint').textContent = '正在载入示例…';
  try {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const fileData = await response.json();
    if ($('#newTripExample').value !== path) return;
    activateNewTripExample(fileData);
  } catch (error) {
    if ($('#newTripExample').value !== path) return;
    $('#newTripExample').value = '';
    $('#newTripExampleHint').textContent = '示例载入失败。请确认通过网站或本地 HTTP 服务器打开应用后重试。';
    console.error(`无法载入行程示例 ${path}`, error);
    showToast('示例载入失败，请通过网站或本地 HTTP 服务器打开应用');
  } finally {
    submitButton.disabled = false;
  }
});
$('#newTripExampleFile').addEventListener('change', async event => {
  const input = event.target;
  const file = input.files?.[0];
  const path = input.dataset.examplePath;
  input.value = '';
  if (!file || !path) return;
  if (file.name !== path.split('/').pop()) {
    $('#newTripExampleHint').textContent = `请选择 ${path.split('/').pop()}，或重新选择示例。`;
    showToast(`请选择对应的示例文件 ${path.split('/').pop()}`);
    return;
  }
  try {
    const fileData = JSON.parse(await file.text());
    $('#newTripExample').value = path;
    activateNewTripExample(fileData);
  } catch (error) {
    $('#newTripExample').value = '';
    $('#newTripExampleHint').textContent = '示例载入失败，请确认 JSON 文件格式正确后重试。';
    console.error(`无法载入行程示例 ${path}`, error);
    showToast('示例载入失败，请确认 JSON 文件格式正确');
  }
});
$('#uploadNewTripFile').addEventListener('click', () => $('#newTripUploadFile').click());
$('#newTripUploadFile').addEventListener('change', async event => {
  const input = event.target;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const fileData = JSON.parse(await file.text());
    activateNewTripExample(fileData);
    $('#newTripExample').value = '';
  } catch (error) {
    console.error(`无法载入行程文件 ${file.name}`, error);
    $('#newTripExampleHint').textContent = '行程文件载入失败，请确认文件格式正确后重试。';
    showToast(`无法载入行程文件：${error.message}`);
  }
});
$('#displayCurrency').addEventListener('change', event => {
  currentTrip().displayCurrency = event.target.value;
  persist();
  updateCost();
});
$('#currencySettings').addEventListener('click', openCurrencyDialog);
['closeCurrencyDialog', 'cancelCurrencyDialog'].forEach(id => $(`#${id}`).addEventListener('click', () => currencyDialog.close()));
$('#newCurrencyCode').addEventListener('input', event => { event.target.value = event.target.value.toUpperCase(); });
$('#addCurrency').addEventListener('click', () => {
  const trip = currentTrip();
  const name = $('#newCurrencyName').value.trim();
  const code = $('#newCurrencyCode').value.trim().toUpperCase();
  const rate = Number($('#newCurrencyRate').value);
  if (!name) return showToast('请输入币种名称');
  if (!/^[A-Z]{3}$/.test(code)) return showToast('币种代码需为 3 位英文字母');
  if ([...supportedCurrencies, ...trip.customCurrencies.map(currency => currency.code)].includes(code)) return showToast('该币种代码已存在');
  if (!Number.isFinite(rate) || rate <= 0) return showToast('汇率必须大于 0');
  if (trip.customCurrencies.length >= 30) return showToast('最多添加 30 种自定义币种');
  trip.customCurrencies.push({ name, code });
  trip.exchangeRates[code] = rate;
  persist();
  $('#newCurrencyName').value = '';
  $('#newCurrencyCode').value = '';
  $('#newCurrencyRate').value = '';
  renderCurrencyOptions(trip);
  renderCurrencyRates(trip);
  showToast(`已添加 ${name} ${code}，现在可在行程安排中选择`);
});
currencyForm.addEventListener('submit', event => {
  event.preventDefault();
  const exchangeRates = { CNY: 1 };
  const trip = currentTrip();
  for (const currency of currencyCodes(trip).filter(item => item !== 'CNY')) {
    const rate = Number($(`#rate${currency}`).value);
    if (!Number.isFinite(rate) || rate <= 0) return showToast(`${currency} 汇率必须大于 0`);
    exchangeRates[currency] = rate;
  }
  trip.exchangeRates = exchangeRates;
  persist();
  currencyDialog.close();
  renderTimeline();
  updateCost();
  showToast('汇率已更新，预计总花费已重新折算');
});
$('#manageCategories').addEventListener('click', openCategoryDialog);
$('#addCategory').addEventListener('click', () => {
  const name = $('#newCategoryName').value.trim();
  const trip = currentTrip();
  if (!name) return showToast('请输入费用类别名称');
  if (builtInCategories.includes(name) || trip.customCategories.includes(name)) return showToast('该费用类别已存在');
  trip.customCategories.push(name);
  persist();
  $('#newCategoryName').value = '';
  renderCategoryList();
  renderExpenseEditors(readExpenseEditors());
  showToast(`已添加费用类别“${name}”`);
});
$('#doneCategory').addEventListener('click', () => categoryDialog.close());
$('#closeCategoryDialog').addEventListener('click', () => categoryDialog.close());
categoryForm.addEventListener('submit', event => { event.preventDefault(); categoryDialog.close(); });
document.querySelector('#editTripButton').addEventListener('click', openEditTripDialog);
$('#toggleDayZero').addEventListener('click', toggleDayZero);
['editTripStart', 'editTripEnd'].forEach(id => document.querySelector(`#${id}`).addEventListener('change', updateEditTripDaysHint));
['closeTripDialog', 'cancelTripDialog'].forEach(id => document.querySelector(`#${id}`).addEventListener('click', () => tripDialog.close()));
['closeEditTripDialog', 'cancelEditTripDialog'].forEach(id => document.querySelector(`#${id}`).addEventListener('click', () => editTripDialog.close()));
['closeActivityDialog', 'cancelActivityDialog'].forEach(id => document.querySelector(`#${id}`).addEventListener('click', () => { addingActivityAlternative = false; insertingActivityIndex = -1; insertingAroundActivity = false; newActivityTime = ''; newActivityDuration = 0; dialog.close(); }));
['closePlanDialog', 'cancelPlanDialog'].forEach(id => document.querySelector(`#${id}`).addEventListener('click', () => { addingDayAlternativeIndex = -1; planDialog.close(); }));
planForm.addEventListener('submit', event => {
  event.preventDefault();
  const dayIndex = addingDayAlternativeIndex;
  const name = $('#planName').value.trim();
  if (dayIndex < 0 || !name) return showToast('请填写备用方案名称');
  const day = currentTrip().days[dayIndex];
  day.alternatives.push(normalizeDayAlternative({ name, activities: day.activities.map(activity => ({ ...activity, alternatives: [] })) }, currencyCodes(currentTrip())));
  addingDayAlternativeIndex = -1;
  persist(); planDialog.close(); renderTimeline(); showToast('整日备用方案已添加');
});
tripForm.addEventListener('submit', event => {
  event.preventDefault();
  const name = $('#newTripName').value.trim();
  const destination = $('#newTripDestination').value.trim();
  const startDate = $('#newTripStart').value;
  const endDate = $('#newTripEnd').value;
  const members = Number($('#newTripMembers').value);
  if (!destination || !startDate || !endDate || !Number.isInteger(members) || members < 1 || members > 30) return showToast('请填写目的地、日期和同行人数');
  const range = dateRange(startDate, endDate);
  if (range.days < 1 || range.days > 31) return showToast('旅行时长需为 1 到 31 天');
  if ($('#newTripExample').value && !selectedExampleTrip) return showToast('请等待示例载入完成后再创建行程');
  const days = Array.from({ length: range.days }, (_, index) => {
    const templateDay = selectedExampleTrip?.days[index];
    return templateDay
      ? JSON.parse(JSON.stringify(templateDay))
      : { title: index === 0 ? `抵达 · ${destination}` : `第 ${index + 1} 天`, startTime: '09:00', activities: [], alternatives: [] };
  });
  const trip = normalizeTrip({
    ...(selectedExampleTrip || {}),
    id: `trip-${Date.now()}`,
    name,
    destination,
    startDate,
    endDate,
    members,
    familyMembers: defaultFamilyMembers(members),
    days
  });
  state.trips.push(trip); state.activeTripId = trip.id; selectedDay = 0; persist(); tripDialog.close(); renderApp(); showToast('新行程已创建');
});
editTripForm.addEventListener('submit', event => {
  event.preventDefault();
  const trip = currentTrip();
  const name = $('#editTripName').value.trim();
  const startDate = $('#editTripStart').value;
  const endDate = $('#editTripEnd').value;
  const range = dateRange(startDate, endDate);
  if (!startDate || !endDate || range.days < 1 || range.days > 31) return showToast('日期范围需为 1 到 31 天');
  const hasDayZero = trip.days[0]?.isDayZero === true;
  const preparationDays = hasDayZero ? trip.days.slice(0, 1) : [];
  const previousDays = hasDayZero ? trip.days.slice(1) : trip.days;
  const removedDays = previousDays.slice(range.days);
  const hasContent = removedDays.some(day => day.activities.length || day.alternatives.length);
  if (hasContent && !$('#editTripConfirmRemove').checked) return showToast('请确认是否删除缩短天数后的超出安排');
  trip.name = name;
  trip.startDate = startDate;
  trip.endDate = endDate;
  trip.days = [...preparationDays, ...Array.from({ length: range.days }, (_, index) => previousDays[index] || ({ title: index === 0 ? `抵达 · ${trip.destination}` : `第 ${index + 1} 天`, startTime: '09:00', activities: [], alternatives: [] }))];
  trip.days.forEach((day, index) => {
    if (day.isDayZero && !day.isTitleCustom && !day.title) day.title = '行前准备';
    else if (!day.isTitleCustom && (!day.title || /^第 \d+ 天$/.test(day.title))) {
      const dayNumber = index - (hasDayZero ? 1 : 0);
      day.title = dayNumber === 0 ? `抵达 · ${trip.destination}` : `第 ${dayNumber + 1} 天`;
    }
  });
  selectedDay = Math.min(selectedDay, trip.days.length - 1);
  persist();
  editTripDialog.close();
  renderApp();
  showToast('行程名称和天数已更新');
});
state.trips = state.trips.map(normalizeTrip);
persist(false);
tripDialog.addEventListener('cancel', event => { event.preventDefault(); tripDialog.close(); });
dialog.addEventListener('cancel', event => { event.preventDefault(); addingActivityAlternative = false; insertingActivityIndex = -1; insertingAroundActivity = false; newActivityTime = ''; newActivityDuration = 0; dialog.close(); });
membersDialog.addEventListener('cancel', event => { event.preventDefault(); membersDialog.close(); });
planDialog.addEventListener('cancel', event => { event.preventDefault(); addingDayAlternativeIndex = -1; planDialog.close(); });
editTripDialog.addEventListener('cancel', event => { event.preventDefault(); editTripDialog.close(); });
currencyDialog.addEventListener('cancel', event => { event.preventDefault(); currencyDialog.close(); });
categoryDialog.addEventListener('cancel', event => { event.preventDefault(); categoryDialog.close(); });
renderApp();
