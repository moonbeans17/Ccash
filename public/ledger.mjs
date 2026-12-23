export const categories = ['Housing', 'Food', 'Transport', 'Shopping', 'Health', 'Bills', 'Entertainment', 'Other'];
export const groups = ['Income', 'Expenses', 'Bills', 'Savings', 'Debt'];
export const currencies = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'PHP', 'INR', 'JPY', 'SGD', 'NZD'];
export const emptyLedger = () => ({ version: 1, currency: 'PHP', accounts: [], transactions: [], budgets: [] });
export function assignListMonths(ledger, fallbackMonth) {
  let changed=false;
  for (const items of [ledger.shopping,ledger.notes]) {
    for (const item of items||[]) {
      if (item.month===undefined) { item.month=fallbackMonth; changed=true; }
    }
  }
  return changed;
}
export const monthlyList = (items, month) => (items||[]).filter(item=>item.month===month);
export const profileFromSearch = search => {
  const profile = new URLSearchParams(search).get('profile');
  return ['wife','household'].includes(profile) ? profile : 'me';
};
// Keep the original key for the owner's existing data and backups.
export const profileStorageKey = profile => profile === 'household' ? 'moneymatter-manual-v1-household' : profile === 'wife' ? 'moneymatter-manual-v1-wife' : 'moneymatter-manual-v1';
export const validDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
export function paydayRange(month, period) {
  const [year, number] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, number, 0)).getUTCDate();
  const nextMonth = new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 7);
  const payday = Math.min(30, lastDay);
  if (period === '15') return { start: month + '-15', end: month + '-' + (payday - 1) };
  if (period === '30') return { start: month + '-' + payday, end: nextMonth + '-14' };
  return { start: month + '-01', end: month + '-' + lastDay };
}
export function dateInRange(date, range) {
  return validDate(date) && date >= range.start && date <= range.end;
}
const text = (s) => typeof s === 'string' && s.trim().length > 0 && s.length <= 120;
const amount = (n) => Number.isSafeInteger(n) && Math.abs(n) <= 100000000000;
export function parseMoney(s, signed = false) {
  if (typeof s !== 'string' || !(signed ? /^-?\d+(\.\d{1,2})?$/ : /^\d+(\.\d{1,2})?$/).test(s.trim())) throw new Error('Enter a valid amount with up to two decimal places.');
  const n = Math.round(Number(s) * 100);
  if (!amount(n) || (!signed && n <= 0)) throw new Error('Enter a valid amount.');
  return n;
}
export function validateLedger(d) {
  if (!d || d.version !== 1 || !currencies.includes(d.currency) || !Array.isArray(d.accounts) ||
    !Array.isArray(d.transactions) || !Array.isArray(d.budgets)) throw new Error('Invalid backup format.');
  const ids = new Set();
  for (const a of d.accounts) {
    if (!a || !text(a.id) || ids.has(a.id) || !text(a.name) || !amount(a.opening)) throw new Error('Invalid account.');
    ids.add(a.id);
  }
  const txIds = new Set();
  for (const t of d.transactions) {
    if (!t || !text(t.id) || txIds.has(t.id) || !ids.has(t.accountId) || !text(t.name) ||
      !['income', 'expense'].includes(t.type) || !categories.includes(t.category) ||
      !amount(t.amount) || t.amount <= 0 || !validDate(t.date)) throw new Error('Invalid transaction.');
    txIds.add(t.id);
  }
  const budgetKeys = new Set();
  for (const b of d.budgets) {
    const key = b && b.month + '/' + b.category;
    if (!b || !/^\d{4}-(0[1-9]|1[0-2])$/.test(b.month) || !categories.includes(b.category) ||
      !amount(b.amount) || b.amount <= 0 || budgetKeys.has(key) ||
      (b.purpose !== undefined && !text(b.purpose)) ||
      (b.date !== undefined && (!validDate(b.date) || b.date.slice(0,7)!==b.month)) ||
      ((b.paidDate !== undefined || b.paidAmount !== undefined) && (!validDate(b.paidDate) || !amount(b.paidAmount) || b.paidAmount<=0))) throw new Error('Invalid budget.');
    budgetKeys.add(key);
  }
  if (d.plans !== undefined) {
    if (!Array.isArray(d.plans)) throw new Error('Invalid planner.');
    const planIds = new Set();
    for (const p of d.plans) {
      if (!p || !text(p.id) || planIds.has(p.id) || !text(p.name) || !groups.includes(p.group) ||
          !/^\d{4}-(0[1-9]|1[0-2])$/.test(p.month) || !amount(p.planned) || p.planned < 0 ||
          !amount(p.actual) || p.actual < 0 ||
          (p.date !== undefined && (!validDate(p.date) || p.date.slice(0,7) !== p.month))) throw new Error('Invalid planner item.');
      planIds.add(p.id);
    }
  }
  if (d.carryovers !== undefined) {
    if (!d.carryovers || typeof d.carryovers !== 'object' || Array.isArray(d.carryovers)) throw new Error('Invalid carryover.');
    for (const [key, value] of Object.entries(d.carryovers)) {
      if (!/^\d{4}-(0[1-9]|1[0-2])\/(15|30)$/.test(key) || !amount(value)) throw new Error('Invalid carryover.');
    }
  }
  if (d.sharedBills !== undefined) {
    if (!Array.isArray(d.sharedBills)) throw new Error('Invalid household bills.');
    const billIds = new Set(), billNames = new Set(), links = new Set();
    for (const b of d.sharedBills) {
      if (!b || !text(b.id) || billIds.has(b.id) || !text(b.name) || !validDate(b.dueDate) ||
          !amount(b.amount) || b.amount <= 0 || !['unpaid','paid'].includes(b.status)) throw new Error('Invalid household bill.');
      const nameKey = b.name.trim().toLowerCase()+'/'+b.dueDate.slice(0,7);
      if (billNames.has(nameKey)) throw new Error('This bill already exists for that month.');
      billIds.add(b.id); billNames.add(nameKey);
      if (b.status === 'paid') {
        if (!['me','wife'].includes(b.payer) || !validDate(b.paidDate)) throw new Error('Choose a payer and payment date.');
        if (b.link) {
          if (!text(b.link.id) || !['plan','tx'].includes(b.link.kind)) throw new Error('Invalid linked payment.');
          const linkKey=b.payer+'/'+b.link.kind+'/'+b.link.id;
          if (links.has(linkKey)) throw new Error('This payment is already linked to another bill.');
          links.add(linkKey);
        }
      } else if (b.payer || b.paidDate || b.link) throw new Error('Unpaid bills cannot have a payment.');
    }
  }
  for (const [collection, kind] of [[d.shopping,'shopping'],[d.notes,'note']]) {
    if (collection === undefined) continue;
    if (!Array.isArray(collection)) throw new Error('Invalid '+kind+' list.');
    const itemIds=new Set();
    for (const item of collection) {
      if (!item || !text(item.id) || itemIds.has(item.id) || !text(item.name) ||
          !['Low','Medium','High'].includes(item.priority) ||
          (item.month!==undefined && !/^\d{4}-(0[1-9]|1[0-2])$/.test(item.month))) throw new Error('Invalid '+kind+' item.');
      itemIds.add(item.id);
      if (kind==='shopping') {
        if (!amount(item.estimate) || item.estimate<0 || !['monthly','15','30'].includes(item.payday) ||
            !['todo','purchased'].includes(item.status) || typeof item.includeExpense!=='boolean' ||
            (item.status==='purchased' && (!validDate(item.purchaseDate)||!amount(item.actual)||item.actual<0)) ||
            (item.payer!==undefined&&!['me','wife'].includes(item.payer))) throw new Error('Invalid shopping item.');
      } else if (typeof item.body!=='string' || item.body.length>4000 ||
        (item.dueDate && !validDate(item.dueDate)) || typeof item.done!=='boolean') throw new Error('Invalid note.');
    }
  }
  d.currency = 'PHP';
  return d;
}
export function balance(account, transactions) {
  return transactions.filter(t => t.accountId === account.id)
    .reduce((sum, t) => sum + (t.type === 'income' ? t.amount : -t.amount), account.opening);
}
export function totals(transactions) {
  return transactions.reduce((s, t) => {
    s[t.type] += t.amount;
    return s;
  }, { income: 0, expense: 0 });
}

export function plannerRows(ledger, month, period = 'monthly') {
  const range = paydayRange(month, period);
  const rows = (ledger.plans || []).filter(p => p.date ? dateInRange(p.date, range) : period === 'monthly' && p.month === month);
  const existing = [];
  for (const b of ledger.budgets) {
    const planned=period==='monthly'&&b.month===month?b.amount:0;
    const actual=dateInRange(b.paidDate,range)?b.paidAmount:0;
    if (planned||actual) existing.push({group:'Expenses',name:b.purpose||b.category,date:actual?b.paidDate:b.date,planned,actual});
  }
  for (const t of ledger.transactions.filter(t => dateInRange(t.date, range))) {
    const group = t.type === 'income' ? 'Income' : ['Bills', 'Housing'].includes(t.category) ? 'Bills' : 'Expenses';
    existing.push({group, name:t.name, planned:0, actual:t.amount, date:t.date, transactionId:t.id});
  }
  return [...rows, ...existing];
}
export function plannerTotals(rows) {
  return groups.map(group => ({group, ...rows.filter(r => r.group === group)
    .reduce((s,r) => ({planned:s.planned+r.planned, actual:s.actual+r.actual}), {planned:0,actual:0})}));
}

// A shared bill is counted exactly once, even if it was previously recorded in a personal ledger.
export function personalRowsWithBills(ledger, bills, profile, month, period = 'monthly', sharedShopping = []) {
  const range = paydayRange(month,period);
  const paid = bills.filter(b=>b.status==='paid' && b.payer===profile);
  const rows = plannerRows(ledger,month,period).filter(row=>!paid.some(b=>b.link &&
    (b.link.kind==='plan' ? row.id===b.link.id : row.transactionId===b.link.id)));
  const shopping=(ledger.shopping||[]).filter(s=>s.status==='purchased'&&s.includeExpense&&dateInRange(s.purchaseDate,range)).map(s=>({
    group:'Expenses',name:s.name,planned:s.estimate,actual:s.actual,date:s.purchaseDate,shoppingId:s.id
  }));
  const sharedItems=sharedShopping.filter(s=>s.payer===profile&&s.status==='purchased'&&s.includeExpense&&dateInRange(s.purchaseDate,range)).map(s=>({
    group:'Expenses',name:s.name,planned:s.estimate,actual:s.actual,date:s.purchaseDate,sharedShoppingId:s.id
  }));
  return [...rows,...shopping,...sharedItems,...paid.filter(b=>dateInRange(b.paidDate,range)).map(b=>({
    group:'Bills', name:b.name, planned:b.amount, actual:b.amount, date:b.paidDate, sharedBillId:b.id
  }))];
}
