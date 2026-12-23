import test from 'node:test';
import assert from 'node:assert/strict';
import { balance, emptyLedger, parseMoney, totals, validateLedger, validDate, profileFromSearch, profileStorageKey, paydayRange, plannerRows, plannerTotals, personalRowsWithBills, assignListMonths, monthlyList } from '../public/ledger.mjs';
test('monthly lists retain prior months and legacy records are assigned once', () => {
  const data=emptyLedger();
  data.shopping=[{id:'one',name:'Milk',estimate:500,priority:'Low',payday:'monthly',status:'todo',includeExpense:false}];
  data.notes=[{id:'two',name:'Call',body:'',priority:'High',done:false,dueDate:''}];
  assert.equal(assignListMonths(data,'2026-12'),true);
  assert.equal(assignListMonths(data,'2027-01'),false);
  assert.equal(monthlyList(data.shopping,'2026-12').length,1);
  assert.equal(monthlyList(data.notes,'2026-12').length,1);
  assert.equal(monthlyList(data.shopping,'2027-01').length,0);
  assert.equal(monthlyList(data.notes,'2027-01').length,0);
  validateLedger(data);
});
test('shopping and reminders stay with their profile; purchase expense is included once only when selected', () => {
  const ann=emptyLedger(), real=emptyLedger();
  ann.shopping=[
    {id:'one',name:'Groceries',priority:'High',estimate:1500,payday:'15',status:'purchased',purchaseDate:'2026-12-20',actual:1400,includeExpense:true},
    {id:'two',name:'Soap',priority:'Low',estimate:500,payday:'15',status:'purchased',purchaseDate:'2026-12-20',actual:500,includeExpense:false}
  ];
  ann.notes=[{id:'note',name:'Water bill',body:'Check due date',dueDate:'2026-12-25',priority:'High',done:false}];
  validateLedger(ann);
  assert.equal(plannerTotals(personalRowsWithBills(ann,[],'me','2026-12','15'))[1].actual,1400);
  assert.equal(plannerTotals(personalRowsWithBills(real,[],'wife','2026-12','15'))[1].actual,0);
  assert.equal(real.notes,undefined);
  const shared=[{...ann.shopping[0],payer:'wife'}];
  assert.equal(plannerTotals(personalRowsWithBills(real,[],'wife','2026-12','15',shared))[1].actual,1400);
  assert.equal(plannerTotals(personalRowsWithBills(real,[],'me','2026-12','15',shared))[1].actual,0);
});
test('a shared bill is counted once for its payer, including when linked to existing data', () => {
  const ann=emptyLedger(), real=emptyLedger(), household=emptyLedger();
  ann.plans=[{id:'existing-water',month:'2026-12',date:'2026-12-20',name:'Water',group:'Bills',planned:500,actual:500}];
  household.sharedBills=[
    {id:'water',name:'Water',dueDate:'2026-12-22',amount:500,status:'paid',payer:'me',paidDate:'2026-12-20',link:{kind:'plan',id:'existing-water'}},
    {id:'power',name:'Electricity',dueDate:'2026-12-25',amount:1500,status:'paid',payer:'wife',paidDate:'2026-12-26'},
    {id:'net',name:'Internet',dueDate:'2026-12-25',amount:1000,status:'unpaid'}
  ];
  validateLedger(household);
  const a=personalRowsWithBills(ann,household.sharedBills,'me','2026-12','15');
  const r=personalRowsWithBills(real,household.sharedBills,'wife','2026-12','15');
  assert.equal(plannerTotals(a)[2].actual,500);
  assert.equal(plannerTotals(r)[2].actual,1500);
  assert.equal(plannerTotals([...a,...r])[2].actual,2000);
  household.sharedBills.push({id:'duplicate',name:' ELECTRICITY ',dueDate:'2026-12-30',amount:1500,status:'unpaid'});
  assert.throws(()=>validateLedger(household),/already exists/);
  assert.equal(profileStorageKey(profileFromSearch('?profile=household')),'moneymatter-manual-v1-household');
});
test('payday periods handle February and December rollover without overlapping dates', () => {
  assert.deepEqual(paydayRange('2026-12','30'), {start:'2026-12-30',end:'2027-01-14'});
  assert.deepEqual(paydayRange('2027-02','15'), {start:'2027-02-15',end:'2027-02-27'});
  assert.deepEqual(paydayRange('2027-02','30'), {start:'2027-02-28',end:'2027-03-14'});
});
test('dated and legacy entries stay in their correct views and carryover does not become income', () => {
  const data=emptyLedger();
  data.plans=[
    {id:'old',month:'2026-12',name:'Legacy',group:'Income',planned:0,actual:500},
    {id:'a',month:'2026-12',date:'2026-12-15',name:'Salary',group:'Income',planned:9000,actual:9000},
    {id:'b',month:'2026-12',date:'2026-12-30',name:'Second salary',group:'Income',planned:9000,actual:9000},
    {id:'c',month:'2027-01',date:'2027-01-14',name:'Water',group:'Bills',planned:1000,actual:800},
    {id:'d',month:'2027-01',date:'2027-01-15',name:'New payday',group:'Expenses',planned:100,actual:100}
  ];
  data.carryovers={'2026-12/30':500};
  validateLedger(data);
  assert.equal(plannerTotals(plannerRows(data,'2026-12','15'))[0].actual,9000);
  assert.deepEqual(plannerRows(data,'2026-12','30').map(r=>r.id),['b','c']);
  assert.equal(plannerTotals(plannerRows(data,'2026-12'))[0].actual,18500);
  assert.equal(plannerTotals(plannerRows(data,'2026-12','30'))[0].actual,9000);
});
test('each finance profile has a distinct storage key and the original ledger stays with Me', () => {
  assert.equal(profileFromSearch(''), 'me');
  assert.equal(profileStorageKey(profileFromSearch('?profile=me')), 'moneymatter-manual-v1');
  assert.equal(profileStorageKey(profileFromSearch('?profile=wife')), 'moneymatter-manual-v1-wife');
  assert.equal(profileFromSearch('?profile=invalid'), 'me');
  const browserStorage = new Map([[profileStorageKey('me'), 'existing ledger']]);
  browserStorage.set(profileStorageKey('wife'), 'wife ledger');
  assert.equal(browserStorage.get(profileStorageKey('me')), 'existing ledger');
});

test('money uses integer minor units and rejects invalid inputs', () => {
  assert.equal(parseMoney('12.34'), 1234);
  assert.equal(parseMoney('-3.50', true), -350);
  for (const s of ['0', '-2', 'NaN', '1.234', '1e3']) assert.throws(() => parseMoney(s));
});
test('balances and monthly totals use transaction signs', () => {
  const tx = [{ accountId: 'a', type: 'income', amount: 500 }, { accountId: 'a', type: 'expense', amount: 125 }];
  assert.equal(balance({ id: 'a', opening: 1000 }, tx), 1375);
  assert.deepEqual(totals(tx), { income: 500, expense: 125 });
});
test('restore validates references and dates', () => {
  assert.equal(validDate('2026-02-30'), false);
  const data = emptyLedger();
  data.transactions.push({ id: 'x', accountId: 'missing', name: 'Food', type: 'expense', category: 'Food', amount: 1, date: '2026-12-23' });
  assert.throws(() => validateLedger(data));
  assert.deepEqual(validateLedger(emptyLedger()), emptyLedger());
});

test('all new and imported ledgers use Philippine pesos without changing amounts', () => {
  assert.equal(emptyLedger().currency,'PHP');
  const legacy = {...emptyLedger(),currency:'USD',accounts:[{id:'cash',name:'Cash',opening:12345}]};
  assert.equal(validateLedger(legacy).currency,'PHP');
  assert.equal(legacy.accounts[0].opening,12345);
});

test('budget purpose and date are saved and legacy monthly budgets still work', () => {
  const data=emptyLedger();
  data.budgets=[{month:'2026-12',category:'Food',amount:50000,purpose:'Groceries',date:'2026-12-15'},{month:'2026-12',category:'Transport',amount:10000}];
  validateLedger(data);
  const rows=plannerRows(data,'2026-12');
  assert.equal(rows[0].name,'Groceries');
  assert.equal(rows[0].date,'2026-12-15');
  assert.equal(rows[1].name,'Transport');
  data.budgets[0].date='2027-01-01';
  assert.throws(()=>validateLedger(data));
});

test('paid budget counts once as an expense on its actual payment date', () => {
  const data=emptyLedger();
  data.budgets=[{month:'2026-12',category:'Housing',purpose:'House supplies',date:'2026-12-31',amount:50000,paidDate:'2027-01-05',paidAmount:45000}];
  validateLedger(data);
  assert.equal(plannerTotals(plannerRows(data,'2026-12'))[1].planned,50000);
  assert.equal(plannerTotals(plannerRows(data,'2026-12'))[1].actual,0);
  assert.equal(plannerTotals(plannerRows(data,'2026-12','30'))[1].actual,45000);
  assert.equal(plannerTotals(plannerRows(data,'2027-01'))[1].actual,45000);
  delete data.budgets[0].paidDate;
  assert.throws(()=>validateLedger(data));
  delete data.budgets[0].paidAmount;
  assert.equal(plannerTotals(plannerRows(data,'2027-01'))[1].actual,0);
});
