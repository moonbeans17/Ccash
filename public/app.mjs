import { readState, saveLocal, syncWorkspace, clearLocal, pending, Conflict } from './sync.mjs?v=1';
import { categories, emptyLedger, parseMoney, validateLedger, balance, totals, validDate, groups, plannerRows, plannerTotals, profileFromSearch, profileStorageKey, paydayRange, dateInRange, personalRowsWithBills, assignListMonths, monthlyList } from './ledger.mjs?v=8';

const $ = s => document.querySelector(s);
const profile = profileFromSearch(window.location.search);
const profileName = profile === 'household' ? 'Household' : profile === 'wife' ? 'Real' : 'Ann';
const personName = id => id==='wife'?'Real':'Ann';
const escape = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today = () => {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
};
const profiles = ['me','wife','household'];
const deviceLedgers = {};
for (const id of profiles) {
  try {
    const raw = localStorage.getItem(profileStorageKey(id));
    if (raw) {
      const data = validateLedger(JSON.parse(raw));
      assignListMonths(data,today().slice(0,7));
      deviceLedgers[id] = data;
    }
  } catch {}
}
let workspace={}, ledger=deviceLedgers[profile]||emptyLedger(), storageOK=false, saving=false, localState=null;
let connection='Checking', conflict=false;
const hasData = data => ['accounts','transactions','budgets','plans','sharedBills','shopping','notes'].some(k=>data[k]?.length) || Object.keys(data.carryovers||{}).length;
function applyState(state) {
  localState=state;
  storageOK=!!state;
  workspace=state?.data||{};
  ledger=workspace[profile]||emptyLedger();
}
function monitor() {
  $('#connection').textContent=connection;
  $('#connection').dataset.status=connection.toLowerCase();
  $('#sync-status').textContent=conflict?'Sync conflict · device changes saved.':pending(localState)?'Changes saved on this device · pending sync.':localState?.lastSync?'Synced across devices.':'Connect once to enable offline editing.';
  $('#resolve-sync').hidden=!conflict;
}
async function scheduleSync() {
  try {
    const registration=await navigator.serviceWorker?.ready;
    await registration?.sync?.register('ccash-sync');
  } catch {}
}
async function refreshCloud(migrate=false,resolution) {
  if(saving||$('#dialog').open)return;
  saving=true;
  try {
    const state=await readState();
    applyState(state);
    if(!navigator.onLine){connection='Offline';render();return;}
    connection='Syncing';monitor();
    const legacy=migrate?Object.fromEntries(Object.entries(deviceLedgers).filter(([,data])=>hasData(data))):{};
    applyState(await syncWorkspace(legacy,resolution));
    conflict=false;
    connection='Online';
    notice('');
    $('#device-backup').hidden=!deviceLedgers[profile]||!hasData(deviceLedgers[profile]);
    render();
  } catch(error) {
    conflict=error instanceof Conflict;
    connection=conflict?'Online':error.message.includes('Sign in again')?'Sign in required':'Offline';
    if(error.message.includes('Sign in again'))notice(error.message);
    if(!storageOK)notice('Connect and sign in once before offline editing.');
  } finally {
    saving=false;
    monitor();
  }
}
document.querySelectorAll('[data-profile]').forEach(link => {
  if (link.dataset.profile === profile) link.setAttribute('aria-current', 'page');
});
$('#profile-name').textContent = profileName;
document.title = `CCash · ${profileName}`;
if (profile==='household') document.querySelectorAll('nav button').forEach(b=>b.hidden=!['overview','shopping','notes'].includes(b.dataset.page));
let page = 'overview', month = today().slice(0,7), period = 'monthly', search = '', editing = null;
const money = n => new Intl.NumberFormat('en-PH', { style:'currency', currency:'PHP', maximumFractionDigits:0, minimumFractionDigits:0 }).format(n/100);
const decimal = n => String(n/100);
const notice = s => { $('#notice').textContent = s; };
function readProfile(id) {
  return workspace[id] || (!storageOK && deviceLedgers[id]) || emptyLedger();
}
function sharedBills() {
  try { return readProfile('household').sharedBills || []; }
  catch { notice('Shared bills could not be read. Open Household to restore its backup.'); return []; }
}
function sharedPaymentLink(id,kind) {
  return sharedBills().find(b=>b.status==='paid' && b.payer===profile && b.link?.kind===kind && b.link.id===id);
}
function dashboardRows(month,period) {
  let shopping=[];
  try { shopping=readProfile('household').shopping||[]; } catch {}
  return personalRowsWithBills(ledger,sharedBills(),profile,month,period,shopping);
}
async function save(next) {
  validateLedger(next);
  if(!storageOK)throw new Error('Connect and sign in once before saving offline.');
  if(saving)throw new Error('Sync is in progress. Try again in a moment.');
  saving=true;
  try{
    applyState(await saveLocal(workspace,{...workspace,[profile]:next}));
    connection=navigator.onLine?'Online':'Offline';
    monitor();
    scheduleSync();
  }finally{saving=false;}
  // The dialog closes before the queued refresh needs to render.
  setTimeout(()=>refreshCloud(),0);
}
const copy = () => structuredClone(ledger);
const options = (values, selected) => values.map(v => {
  const [value, label] = Array.isArray(v) ? v : [v,v];
  return `<option value="${escape(value)}" ${value===selected?'selected':''}>${escape(label)}</option>`;
}).join('');
const monthTx = () => ledger.transactions.filter(t => t.date.startsWith(month));
const monthPicker = () => `<label class="month-picker" title="${month}"><span aria-hidden="true">${new Date(month+'-01T12:00:00').toLocaleDateString('en-US',{month:'short'})}</span><input type="month" id="month" aria-label="Selected month" value="${month}"></label>`;
const shortDate = date => new Date(date+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
const rangeLabel = range => shortDate(range.start)+' – '+shortDate(range.end);
const defaultDate = () => dateInRange(today(),paydayRange(month,period)) ? today() : paydayRange(month,period).start;
const empty = s => `<div class="empty">${escape(s)}</div>`;
const icon = name => `<span class="lucide i-${name}" aria-hidden="true"></span>`;
const groupIcons = { Income:'banknote', Expenses:'shopping-cart', Bills:'receipt-text', Savings:'piggy-bank', Debt:'credit-card' };
const action = (name,id,label) => `<button type="button" data-action="${name}" data-id="${escape(id)}">${name.startsWith("delete-")?icon("trash-2"):name!=="edit-plan"?icon("pencil"):""}${label}</button>`;
const txRow = t => `<div class="row"><div><strong>${escape(t.name)}</strong><span class="muted">${escape(t.category)} · ${escape(ledger.accounts.find(a=>a.id===t.accountId)?.name)} · ${t.date}</span></div>
  <div class="right"><strong class="${t.type==='income'?'positive':'negative'}">${t.type==='income'?'+':'−'}${money(t.amount)}</strong>
  ${action('edit-tx',t.id,'Edit')} ${action('delete-tx',t.id,'Delete')}</div></div>`;
const sorted = tx => [...tx].sort((a,b)=>b.date.localeCompare(a.date));
function budgetRows() {
  const budgets = ledger.budgets.filter(b=>b.month===month);
  return budgets.length ? budgets.map(b=>{
    const spent = (b.paidAmount||0)+monthTx().filter(t=>t.type==='expense' && t.category===b.category).reduce((s,t)=>s+t.amount,0);
    const percent = Math.min(100, Math.round(spent/b.amount*100));
    return `<div class="row"><div style="width:100%"><div class="panel-head"><strong>${escape(b.category==='Housing'?'House':b.category)}</strong><span class="muted">${percent}%</span></div>
      ${b.purpose?`<span>${escape(b.purpose)}</span>`:''}${b.date?`<span class="entry-date">${shortDate(b.date)}</span>`:''}
      <div class="progress"><span style="width:${percent}%;background:${spent>b.amount?'var(--red)':'var(--green)'}"></span></div>
      <span class="muted">${money(spent)} of ${money(b.amount)}</span>
      ${b.paidDate?`<span class="entry-date">Paid · ${money(b.paidAmount)} · ${shortDate(b.paidDate)}</span>`:''}
      <div>${b.paidDate?`<button type="button" data-action="undo-budget" data-id="${escape(b.category)}">Undo payment</button>`:`<button type="button" class="primary" data-action="pay-budget" data-id="${escape(b.category)}">${icon('check')}Mark paid</button>`} ${action('edit-budget',b.category,'Edit')} ${action('delete-budget',b.category,'Delete')}</div></div></div>`;
  }).join('') : empty('No budgets for this month yet.');
}
function chart() {
  const [y,m] = month.split('-').map(Number);
  const months = Array.from({length:6},(_,i)=>{
    const d = new Date(y,m-6+i,1);
    const id = d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');
    return { label:d.toLocaleString(undefined,{month:'short'}), ...totals(ledger.transactions.filter(t=>t.date.startsWith(id))) };
  });
  const max = Math.max(1,...months.flatMap(m=>[m.income,m.expense]));
  return `<div class="chart" role="img" aria-label="Six month income and expense chart">${months.map(m=>`<div class="bar-group" title="${m.label}: income ${money(m.income)}, expenses ${money(m.expense)}">
    <i class="bar income" style="height:${m.income/max*100}%"></i><i class="bar expense" style="height:${m.expense/max*100}%"></i></div>`).join('')}</div>
    <div class="chart-labels">${months.map(m=>`<span>${m.label}</span>`).join('')}</div>
    <div class="legend"><span><i class="income"></i>Income</span><span><i class="expense"></i>Expenses</span></div>`;
}
function planner() {
  const rows = dashboardRows(month, period);
  const summary = plannerTotals(rows);
  const income = summary[0];
  const out = summary.slice(1);
  const spent = out.reduce((s,r)=>s+r.actual,0);
  const remaining = income.actual-spent;
  const plannedRemaining = income.planned-out.reduce((s,r)=>s+r.planned,0);
  const carryover = period === 'monthly' ? 0 : (ledger.carryovers?.[month+'/'+period] || 0);
  const range = paydayRange(month,period);
  const available = remaining+carryover;
  const nextMonth = period==='15' ? month : new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),1)).toISOString().slice(0,7);
  const nextPeriod = period==='15' ? '30' : '15';
  const nextSummary = plannerTotals(dashboardRows(nextMonth,nextPeriod));
  const nextAllocation = nextSummary.slice(1).reduce((sum,r)=>sum+r.planned,0);
  const periodTabs = `<div class="payday-tabs" role="group" aria-label="Budget period">${[['monthly','Monthly overview'],['15','15th payday'],['30','30th payday']].map(([id,label])=>`<button type="button" data-action="select-period" data-id="${id}" aria-pressed="${period===id}">${label}</button>`).join('')}</div>`;
  const paydayCards = period==='monthly' ? '' : `<div class="payday-heading"><div><h2>${period}th payday</h2><span class="muted">${rangeLabel(range)}</span></div><form id="carryover-form"><label for="carryover">Carryover from previous payday</label><input id="carryover" inputmode="decimal" value="${decimal(carryover)}" aria-label="Carryover amount"><button type="submit">Save</button></form></div>
      <div class="payday-summary"><section class="panel payday-available"><span class="muted">Available until next payday</span><strong class="payday-amount">${money(available)}</strong><span>${money(income.actual)} income + ${money(carryover)} carryover − ${money(spent)} actual allocation</span><span class="muted">After planned allocations: ${money(plannedRemaining+carryover)}</span></section>
      <section class="panel next-payday"><h2>Next payday</h2><span class="muted">${rangeLabel(paydayRange(nextMonth,nextPeriod))}</span><dl><dt>Planned salary</dt><dd>${money(nextSummary[0].planned)}</dd><dt>Planned allocated</dt><dd>${money(nextAllocation)}</dd><dt>Projected remaining</dt><dd>${money(nextSummary[0].planned-nextAllocation)}</dd></dl></section></div>`;
  const colors = ['var(--tint)','var(--tint-strong)','var(--secondary)','var(--tertiary)'];
  const max = Math.max(1,...out.flatMap(r=>[r.planned,r.actual]));
  let offset=0;
  const segments=out.map((r,i)=>{
    const from=offset; offset+=spent?r.actual/spent*100:0;
    return colors[i]+' '+from+'% '+offset+'%';
  });
  const allocation=spent?'conic-gradient('+segments.join(',')+')':'var(--fill)';
  const remainingPct=income.actual?Math.max(0,Math.min(100,remaining/income.actual*100)):0;
  const table=(r)=> {
    const items=rows.filter(x=>x.group===r.group);
    return `<section class="planner-panel"><div class="planner-heading"><h2 class="icon-label">${icon(groupIcons[r.group])}${r.group}</h2><button type="button" data-action="add-plan" data-id="${r.group}" aria-label="Add ${r.group} item">${icon("plus")}</button></div>
      <table><thead><tr><th>Name / Date</th><th>Planned</th><th>Actual</th><th>%</th></tr></thead><tbody>
      ${items.map(x=>`<tr><td>${x.sharedBillId?`<a class="shared-link" href="/?profile=household">${escape(x.name)} · Shared</a>`:x.id?action('edit-plan',x.id,escape(x.name)):x.transactionId?action('edit-tx',x.transactionId,escape(x.name)):escape(x.name)}<span class="entry-date">${x.date?shortDate(x.date):'Date not recorded'}</span></td><td>${money(x.planned)}</td><td>${money(x.actual)}</td><td>${x.planned?Math.round(x.actual/x.planned*100)+'%':'—'}</td></tr>`).join('')||'<tr><td colspan="4" class="table-empty">Add your first item</td></tr>'}
      <tr class="total"><td>Total</td><td>${money(r.planned)}</td><td>${money(r.actual)}</td><td>${r.planned?Math.round(r.actual/r.planned*100)+'%':'—'}</td></tr></tbody></table></section>`;
  };
  return `<div class="filter-bar planner-toolbar"><button type="button" aria-label="Previous month" data-action="previous-month">${icon("chevron-left")}</button>${monthPicker()}<button type="button" aria-label="Next month" data-action="next-month">${icon("chevron-right")}</button>${periodTabs}</div>
    ${paydayCards}
    <div class="planner-cards">${summary.map((r,i)=>`<div class="stat"><span class="icon-label">${icon(groupIcons[r.group])}${r.group}</span><strong>${money(r.actual)}</strong><small>Planned ${money(r.planned)}</small></div>`).join('')}</div>
    <div class="planner-overviews">
      <section class="planner-panel"><div class="planner-heading"><h2>Overview</h2></div><table><thead><tr><th></th><th>Planned</th><th>Actual</th></tr></thead><tbody>${summary.map(r=>`<tr><td>${r.group}</td><td>${money(r.planned)}</td><td>${money(r.actual)}</td></tr>`).join('')}<tr class="total"><td>Remaining</td><td>${money(plannedRemaining)}</td><td>${money(remaining)}</td></tr></tbody></table></section>
      <section class="planner-panel"><div class="planner-heading"><h2>Amount Left</h2></div><div class="ring" style="background:conic-gradient(var(--tint) ${100-remainingPct}%,var(--fill) 0)"><div><strong>${money(remaining)}</strong><small>Remaining</small></div></div></section>
      <section class="planner-panel"><div class="planner-heading"><h2>Cash Flow</h2></div><div class="flow">${out.map(r=>`<div class="flow-row"><span>${r.group}</span><div><i style="width:${r.planned/max*100}%"></i><b style="width:${r.actual/max*100}%"></b></div></div>`).join('')}<div class="legend"><span><i style="background:var(--tint-soft)"></i>Planned</span><span><i style="background:var(--tint)"></i>Actual</span></div></div></section>
      <section class="planner-panel"><div class="planner-heading"><h2>Allocation</h2></div><div class="pie" style="background:${allocation}"></div><div class="allocation-legend">${out.map((r,i)=>`<span><i style="background:${colors[i]}"></i>${r.group} ${spent?Math.round(r.actual/spent*100):0}%</span>`).join('')}</div></section>
    </div><div class="planner-tables">${summary.map(table).join('')}</div>${period==='monthly'?'':`<section class="panel payday-carry"><strong>Carryover to next payday</strong><span>${money(available)}</span><small>Remaining funds based on recorded amounts. Enter the amount you want to carry in the next payday.</small></section>`}<p class="planner-note">${period==='monthly'?'Monthly overview uses calendar dates. Older undated entries stay here until you edit and date them.':'Only dated entries in this payday range are included. Monthly category budgets and undated legacy entries remain in Monthly overview.'} Recorded transactions also appear here. Avoid entering the same amount twice.</p>`;
}
function householdDashboard() {
  const bills=ledger.sharedBills||[];
  const due=bills.filter(b=>b.dueDate.startsWith(month));
  const paid=due.filter(b=>b.status==='paid');
  const total=due.reduce((sum,b)=>sum+b.amount,0);
  const paidTotal=paid.reduce((sum,b)=>sum+b.amount,0);
  let summary='';
  try {
    const people=['me','wife'].map(id=>{
      const personal=readProfile(id);
      const rows=personalRowsWithBills(personal,bills,id,month,'monthly',ledger.shopping||[]);
      const totals=plannerTotals(rows);
      const shared=rows.filter(r=>r.sharedBillId||r.sharedShoppingId).reduce((sum,r)=>sum+r.actual,0);
      const out=totals.slice(1).reduce((sum,r)=>sum+r.actual,0);
      return {id,income:totals[0].actual,personal:out-shared,shared,remaining:totals[0].actual-out};
    });
    const combined=people.reduce((t,p)=>({income:t.income+p.income,personal:t.personal+p.personal,shared:t.shared+p.shared,remaining:t.remaining+p.remaining}),{income:0,personal:0,shared:0,remaining:0});
    summary=`<div class="household-cards">${[['Combined income',combined.income],['Personal allocations',combined.personal],['Shared payments',combined.shared],['Combined remaining',combined.remaining],['Ann remaining',people[0].remaining],['Real remaining',people[1].remaining]].map(([label,value])=>`<div class="stat"><span>${label}</span><strong>${money(value)}</strong></div>`).join('')}</div>
    <section class="panel"><h2>Combined monthly finances</h2><div class="household-scroll"><table class="household-table"><thead><tr><th>Person</th><th>Income</th><th>Personal allocations</th><th>Shared payments</th><th>Remaining</th></tr></thead><tbody>${people.map(p=>`<tr><td>${personName(p.id)}</td><td class="money">${money(p.income)}</td><td class="money">${money(p.personal)}</td><td class="money">${money(p.shared)}</td><td class="money">${money(p.remaining)}</td></tr>`).join('')}</tbody></table></div><p class="muted">Shared bills and purchases are assigned to the person who paid. Combined totals count each payment once, by its payment date.</p></section>`;
  } catch(err) { summary=`<div class="panel" role="alert">${escape(err.message)}</div>`; }
  return `<div class="filter-bar"><button type="button" aria-label="Previous month" data-action="previous-month">${icon('chevron-left')}</button>${monthPicker()}<button type="button" aria-label="Next month" data-action="next-month">${icon('chevron-right')}</button><span class="muted">Household monthly overview</span></div>
    ${summary}<div class="household-cards"><div class="stat"><span>Shared bills this month</span><strong>${money(total)}</strong></div><div class="stat"><span>Paid · ${paid.length}/${due.length}</span><strong>${money(paidTotal)}</strong></div><div class="stat"><span>Unpaid</span><strong>${money(total-paidTotal)}</strong></div></div>
    <section class="panel"><div class="panel-head"><h2>Shared bills</h2></div><p class="muted">Add each household bill once. Record its payer and payment date when paid.</p><div class="household-scroll"><table class="household-table"><thead><tr><th>Bill</th><th>Amount</th><th>Due date</th><th>Paid by</th><th>Payment date</th><th>Status</th><th>Actions</th></tr></thead><tbody>
    ${due.map(b=>`<tr><td><strong>${escape(b.name)}</strong>${b.link?' <span class="muted">Linked</span>':''}</td><td class="money">${money(b.amount)}</td><td>${shortDate(b.dueDate)}</td><td>${b.payer?personName(b.payer):'—'}</td><td>${b.paidDate?shortDate(b.paidDate):'—'}</td><td><span class="bill-status ${b.status}">${icon(b.status==='paid'?'check':'receipt-text')}${b.status==='paid'?'Paid':'Unpaid'}</span></td><td class="bill-actions">${b.status==='unpaid'?action('pay-bill',b.id,'Mark paid')+' ':''}${action('edit-bill',b.id,'Edit')}</td></tr>`).join('')||'<tr><td colspan="7" class="empty">No shared bills yet. Use Add shared bill to get started.</td></tr>'}</tbody></table></div></section>
    <p class="muted">Already entered an electricity or water payment in Ann or Real? Link that existing payment when marking the bill paid so it is counted only once. Shared bill payments appear in dashboards. A linked account transaction also updates its account balance.</p>`;
}
function shoppingPage() {
  const items=monthlyList(ledger.shopping,month);
  const pending=items.filter(x=>x.status==='todo');
  const purchased=items.filter(x=>x.status==='purchased');
  return `${listMonthToolbar('Shopping month')}<div class="household-cards"><div class="stat"><span>Still to buy</span><strong>${pending.length}</strong></div><div class="stat"><span>Estimated remaining cost</span><strong>${money(pending.reduce((s,x)=>s+x.estimate,0))}</strong></div><div class="stat"><span>Purchased total</span><strong>${money(purchased.reduce((s,x)=>s+x.actual,0))}</strong></div></div>
  <section class="panel"><h2>Shopping list</h2><div class="list-stack">${[...pending,...purchased].map(x=>`<div class="row list-item"><div class="list-info"><strong>${escape(x.name)}</strong><span class="muted">${priorityBadge(x.priority)} · ${x.payday==='monthly'?'Any payday':x.payday+'th payday'} · ${x.status==='purchased'?'Purchased '+shortDate(x.purchaseDate):'To buy'}</span>${x.includeExpense&&x.status==='purchased'?'<span class="entry-date">Included in expenses</span>':''}</div><div class="right"><strong>${money(x.status==='purchased'?x.actual:x.estimate)}</strong>${x.status==='todo'?action('buy-shop',x.id,'Mark purchased')+' ':''}${action('edit-shop',x.id,'Edit')} ${action('delete-shop',x.id,'Delete')}</div></div>`).join('')||empty('No shopping items for this month. Add an item to start planning.')}</div></section>`;
}
const priorityBadge = priority => `<span class="priority-badge priority-${priority.toLowerCase()}">${escape(priority)}</span>`;
const listMonthToolbar = label => `<div class="filter-bar"><button type="button" aria-label="Previous month" data-action="previous-month">${icon('chevron-left')}</button>${monthPicker()}<button type="button" aria-label="Next month" data-action="next-month">${icon('chevron-right')}</button><span class="muted">${label}</span></div>`;
function notesPage() {
  const notes=monthlyList(ledger.notes,month);
  return `${listMonthToolbar('Notes month')}<div class="household-cards"><div class="stat"><span>Pending reminders</span><strong>${notes.filter(n=>!n.done).length}</strong></div><div class="stat"><span>Completed</span><strong>${notes.filter(n=>n.done).length}</strong></div></div>
  <section class="panel"><h2>Notes &amp; reminders</h2><div class="list-stack">${[...notes].sort((a,b)=>Number(a.done)-Number(b.done)||(a.dueDate||'9999').localeCompare(b.dueDate||'9999')).map(n=>`<div class="row list-item"><div class="list-info"><label class="note-title"><input type="checkbox" data-note-id="${escape(n.id)}" ${n.done?'checked':''} aria-label="Mark ${escape(n.name)} complete"><strong>${escape(n.name)}</strong></label><span class="muted">${priorityBadge(n.priority)} · ${n.dueDate?shortDate(n.dueDate):'No due date'}${n.dueDate&&n.dueDate<today()&&!n.done?' · Overdue':''}</span>${n.body?`<p class="note-body">${escape(n.body)}</p>`:''}</div><div class="right">${action('edit-note',n.id,'Edit')} ${action('delete-note',n.id,'Delete')}</div></div>`).join('')||empty('No notes or reminders for this month.')}</div><p class="muted">Reminders appear here when you open CCash. They do not send background notifications.</p></section>`;
}
const mobileLayout = matchMedia('(max-width: 820px)');
function alignQuickAdd() {
  const toolbar=$('#content .planner-toolbar');
  if (mobileLayout.matches && toolbar) toolbar.insertBefore($('#add'),toolbar.querySelector('.payday-tabs'));
  else $('.header-actions').append($('#add'));
}
mobileLayout.addEventListener('change',alignQuickAdd);
function render() {
  $('.header-actions').append($('#add'));
  document.querySelectorAll('nav button').forEach(b=>{ b.classList.toggle('active',b.dataset.page===page); b.setAttribute('aria-current',b.dataset.page===page?'page':'false'); });
  $('#title').textContent = page==='shopping'?'Shopping List':page==='notes'?'Notes & Reminders':page==='budgets'?'Budget (Expenses)':profile==='household'?'Household':page==='overview'?'Dashboard':page[0].toUpperCase()+page.slice(1);
  $('#add-label').textContent = page==='shopping'?'Add item':page==='notes'?'Add note':profile==='household'?'Add shared bill':page==='accounts'?'Add account':page==='budgets'?'Set budget':page==='overview'?'Quick add':'Add transaction';
  let html = '';
  if (page==='shopping') {
    html=shoppingPage();
  } else if (page==='notes') {
    html=notesPage();
  } else if (profile==='household') {
    html=householdDashboard();
  } else if (page==='overview') {
    html = planner();
  } else if (page==='transactions') {
    const tx = sorted(ledger.transactions).filter(t=>[t.name,t.category].join(' ').toLowerCase().includes(search.toLowerCase()));
    html = `<div class="panel"><div class="filter-bar"><span class="lucide i-search" aria-hidden="true"></span><input id="search" placeholder="Search transactions" aria-label="Search transactions" value="${escape(search)}"></div>
      <div id="tx-list">${tx.map(txRow).join('') || empty('No transactions found.')}</div></div>`;
  } else if (page==='accounts') {
    html = `<div class="panel"><div class="panel-head"><h2>Your accounts</h2></div>${ledger.accounts.map(a=>`<div class="row"><div><strong>${escape(a.name)}</strong><span class="muted">Opening ${money(a.opening)}</span></div>
      <div class="right"><strong>${money(balance(a,ledger.transactions))}</strong>${action('edit-account',a.id,'Edit')} ${action('delete-account',a.id,'Delete')}</div></div>`).join('') || empty('Create a cash, bank, or other account to track manually.')}</div>`;
  } else {
    html = `<div class="filter-bar"><span class="muted">Budget month</span>${monthPicker()}</div><div class="panel"><h2>Category budgets</h2>${budgetRows()}</div>`;
  }
  $('#content').innerHTML = html;
  alignQuickAdd();
}
function openForm(kind,id) {
  if (profile!=='household' && ['plan','tx'].includes(kind) && id && sharedPaymentLink(id,kind)) {
    notice('This payment is linked to a household bill. Edit it from Household first.'); return;
  }
  if (kind==='tx' && !ledger.accounts.length) {
    notice('Create an account first.'); page='accounts'; render(); openForm('account'); return;
  }
  editing = {kind,id,month};
  const field = (label,name,value,type='text',extra='') => `<label>${label}<input name="${name}" type="${type}" value="${escape(value)}" ${extra} required></label>`;
  const select = (label,name,values,value) => `<label>${label}<select name="${name}">${options(values,value)}</select></label>`;
  const listMonth = value => `<p class="muted">Month: ${new Date(value+'-01T12:00:00').toLocaleDateString('en-PH',{month:'long',year:'numeric'})}</p>`;
  let fields='', title='';
  if (kind==='choose-plan') {
    title='Choose section';
    fields='<div class="section-choices">'+groups.map(group=>`<button type="button" data-action="add-plan" data-id="${group}">${icon(groupIcons[group])}${group}</button>`).join('')+'</div>';
  } else if (kind==='shop' || kind==='purchase') {
    const item=(ledger.shopping||[]).find(x=>x.id===id);
    title=kind==='purchase'?'Mark purchased':item?'Edit shopping item':'Add shopping item';
    fields=listMonth(item?.month||month)+field('Item name','name',item?.name||'','text','maxlength="120"')+
      field('Estimated cost','estimate',decimal(item?.estimate||0),'text','inputmode="decimal"')+
      select('Priority','priority',['Low','Medium','High'],item?.priority||'Medium')+
      select('Preferred payday','payday',[['monthly','Any payday'],['15','15th payday'],['30','30th payday']],item?.payday||'monthly')+
      select('Status','status',[['todo','To buy'],['purchased','Purchased']],kind==='purchase'?'purchased':item?.status||'todo')+
      field('Purchase date','purchaseDate',item?.purchaseDate||today(),'date')+
      field('Actual cost','actual',decimal(item?.actual??item?.estimate??0),'text','inputmode="decimal"')+
      (profile==='household'?select('Paid by','payer',[['me','Ann'],['wife','Real']],item?.payer||'me'):'')+
      `<label class="check-option"><input type="checkbox" name="includeExpense" ${item?.includeExpense?'checked':''}>Include purchase in dashboard expenses</label><p class="muted">Leave unchecked if the purchase is already recorded elsewhere.</p>`;
  } else if (kind==='note') {
    const item=(ledger.notes||[]).find(x=>x.id===id);
    title=item?'Edit note or reminder':'Add note or reminder';
    fields=listMonth(item?.month||month)+field('Title','name',item?.name||'','text','maxlength="120"')+
      `<label>Notes<textarea name="body" rows="5" maxlength="4000">${escape(item?.body||'')}</textarea></label><label>Reminder date (optional)<input type="date" name="dueDate" value="${escape(item?.dueDate||'')}"></label>`+
      select('Priority','priority',['Low','Medium','High'],item?.priority||'Medium')+
      `<label class="check-option"><input type="checkbox" name="done" ${item?.done?'checked':''}>Completed</label>`;
  } else if (kind==='bill' || kind==='payment') {
    const bill=(ledger.sharedBills||[]).find(b=>b.id===id);
    const links=[['','Record a new payment']];
    for (const person of ['me','wife']) {
      const data=readProfile(person);
      const records=[
        ...(data.plans||[]).filter(p=>['Bills','Expenses'].includes(p.group)&&p.actual>0).map(p=>({...p,kind:'plan',amount:p.actual})),
        ...data.transactions.filter(t=>t.type==='expense').map(t=>({...t,kind:'tx'}))
      ];
      for (const r of records) {
        if ((ledger.sharedBills||[]).some(b=>b.id!==id&&b.payer===person&&b.link?.kind===r.kind&&b.link.id===r.id)) continue;
        links.push([JSON.stringify({person,kind:r.kind,id:r.id}),`${personName(person)} · ${r.name} · ${money(r.amount)} · ${r.date?shortDate(r.date):r.month}`]);
      }
    }
    const selectedLink=bill?.link?JSON.stringify({person:bill.payer,...bill.link}):'';
    title=kind==='payment'?'Mark shared bill paid':bill?'Edit shared bill':'Add shared bill';
    fields=field('Bill name','name',bill?.name||'','text','maxlength="120"')+
      field('Amount','amount',bill?decimal(bill.amount):'','text','inputmode="decimal"')+
      field('Due date','dueDate',bill?.dueDate||defaultDate(),'date')+
      select('Status','status',[['unpaid','Unpaid'],['paid','Paid']],kind==='payment'?'paid':bill?.status||'unpaid')+
      select('Paid by','payer',[['me','Ann'],['wife','Real']],bill?.payer||'me')+
      field('Payment date (when paid)','paidDate',bill?.paidDate||today(),'date')+
      select('Existing personal payment (optional)','link',links,selectedLink)+
      '<p class="muted">If you already recorded this payment in a personal dashboard or account, select it here. Otherwise choose Record a new payment. Payer, amount and payment date must match the existing entry.</p>';
    if (bill) fields+=action('delete-bill',bill.id,'Delete bill');
  } else if (kind==='plan') {
    const item=(ledger.plans||[]).find(p=>p.id===id);
    title=item?'Edit Item':'Add Item';
    editing.group=item?.group||id;
    const billNames=['Electric','Water','Internet','Rent'];
    if (item && !billNames.includes(item.name)) billNames.push(item.name);
    fields=`<p class="muted">Section: ${escape(editing.group)}</p>`+
      (editing.group==='Bills'?`<label>Name<select name="name" required>${options([['','Select bill'],...billNames],item?.name||'')}</select></label>`:field('Name','name',item?.name||'','text','maxlength="120"'))+
      field('Entry / payment date','date',item?.date||(!item?defaultDate():''),'date')+
      field('Planned amount','planned',decimal(item?.planned||0),'text','inputmode="decimal"')+
      field('Actual amount','actual',decimal(item?.actual||0),'text','inputmode="decimal"');
    if (item) fields+=action('delete-plan',item.id,'Delete item');
  } else if (kind==='account') {
    const a=ledger.accounts.find(a=>a.id===id);
    title=a?'Edit account':'Add account';
    fields=field('Account name','name',a?.name||'','text','maxlength="120"')+field('Opening balance','opening',decimal(a?.opening||0),'text','inputmode="decimal"');
  } else if (kind==='tx') {
    const t=ledger.transactions.find(t=>t.id===id);
    title=t?'Edit transaction':'Add transaction';
    fields=select('Type','type',[['expense','Expense'],['income','Income']],t?.type||'expense')+
      field('Description','name',t?.name||'','text','maxlength="120"')+
      field('Amount','amount',t?decimal(t.amount):'','text','inputmode="decimal"')+
      select('Account','accountId',ledger.accounts.map(a=>[a.id,a.name]),t?.accountId||ledger.accounts[0].id)+
      select('Category','category',categories,t?.category||'Other')+field('Date','date',t?.date||defaultDate(),'date');
  } else if (kind==='budget-payment') {
    const b=ledger.budgets.find(b=>b.month===month&&b.category===id);
    title='Mark budget paid';
    fields=`<p class="muted">${escape(b.purpose||b.category)}</p>`+
      field('Paid amount','paidAmount',decimal(b.amount),'text','inputmode="decimal"')+
      field('Payment date','paidDate',today(),'date')+
      '<p class="muted">This records the payment in Expenses. Avoid recording the same payment twice.</p>';
  } else {
    const b=ledger.budgets.find(b=>b.month===month && b.category===id);
    title=b?'Edit budget':'Set monthly budget';
    fields=select('Category','category',categories.map(c=>[c,c==='Housing'?'House':c]),b?.category||'Food')+
      field('For','purpose',b?.purpose||'','text','maxlength="120"')+
      field('Date','date',b?.date||(today().startsWith(month)?today():month+'-01'),'date',`min="${paydayRange(month,'monthly').start}" max="${paydayRange(month,'monthly').end}"`)+
      field('Limit','amount',b?decimal(b.amount):'','text','inputmode="decimal"');
    if (b) fields=fields.replace('<select name="category">','<select name="category" disabled>');
  }
  $('#dialog-title').textContent=title; $('#fields').innerHTML=fields; $('#form-error').textContent='';
  $('#form button[type=submit]').style.display=kind==='choose-plan'?'none':'';
  if (!$('#dialog').open) $('#dialog').showModal();
  else $('#fields input, #fields button')?.focus();
}
$('#form').addEventListener('submit',async e=>{
  e.preventDefault();
  if (editing.kind==='choose-plan') return;
  try {
    const next=copy(), f=Object.fromEntries(new FormData(e.target)), {kind,id}=editing;
    if (kind==='shop' || kind==='purchase') {
      const existing=(next.shopping||[]).find(x=>x.id===id);
      const item={id:existing?.id||crypto.randomUUID(),month:existing?.month||editing.month,name:f.name.trim(),estimate:parseMoney(f.estimate,true),priority:f.priority,payday:f.payday,status:f.status,includeExpense:!!f.includeExpense};
      if (f.status==='purchased') {
        item.purchaseDate=f.purchaseDate; item.actual=parseMoney(f.actual,true);
        if (profile==='household') {
          item.payer=f.payer;
        }
      }
      next.shopping=[...(next.shopping||[]).filter(x=>x.id!==item.id),item];
    } else if (kind==='note') {
      const existing=(next.notes||[]).find(x=>x.id===id);
      const item={id:existing?.id||crypto.randomUUID(),month:existing?.month||editing.month,name:f.name.trim(),body:f.body,priority:f.priority,dueDate:f.dueDate,done:!!f.done};
      next.notes=[...(next.notes||[]).filter(x=>x.id!==item.id),item];
    } else if (kind==='bill' || kind==='payment') {
      const existing=(next.sharedBills||[]).find(b=>b.id===id);
      const bill={id:existing?.id||crypto.randomUUID(),name:f.name.trim(),amount:parseMoney(f.amount),dueDate:f.dueDate,status:f.status};
      if (f.status==='paid') {
        bill.payer=f.payer; bill.paidDate=f.paidDate;
        const payerData=readProfile(f.payer);
        if (f.link) {
          const link=JSON.parse(f.link);
          if (link.person!==f.payer) throw new Error('Choose the person who recorded this payment.');
          const record=link.kind==='plan'?(payerData.plans||[]).find(p=>p.id===link.id):payerData.transactions.find(t=>t.id===link.id);
          if (!record || (link.kind==='plan'?record.actual:record.amount)!==bill.amount || (record.date && record.date!==bill.paidDate)) throw new Error('Linked payment amount and date must match.');
          bill.link={kind:link.kind,id:link.id};
        }
      }
      if (existing?.link && (!bill.link||bill.link.id!==existing.link.id||bill.payer!==existing.payer)) {
        if (!confirm('Remove the link? The original personal payment will remain in that profile.')) return;
      }
      next.sharedBills=[...(next.sharedBills||[]).filter(b=>b.id!==bill.id),bill];
    } else if (kind==='plan') {
      const existing=(next.plans||[]).find(p=>p.id===id);
      if (!validDate(f.date)) throw new Error('Choose the date this entry occurred.');
      const item={id:existing?.id||crypto.randomUUID(),month:f.date.slice(0,7),date:f.date,group:existing?.group||editing.group,name:f.name.trim(),planned:parseMoney(f.planned,true),actual:parseMoney(f.actual,true)};
      next.plans=(next.plans||[]).filter(p=>p.id!==item.id);
      next.plans.push(item);
    } else if (kind==='account') {
      const a={id:id||crypto.randomUUID(),name:f.name.trim(),opening:parseMoney(f.opening,true)};
      next.accounts=next.accounts.filter(x=>x.id!==a.id); next.accounts.push(a);
    } else if (kind==='tx') {
      const t={id:id||crypto.randomUUID(),name:f.name.trim(),amount:parseMoney(f.amount),type:f.type,accountId:f.accountId,category:f.category,date:f.date};
      if (!validDate(t.date)) throw new Error('Choose a valid date.');
      next.transactions=next.transactions.filter(x=>x.id!==t.id); next.transactions.push(t);
    } else if (kind==='budget-payment') {
      const b=next.budgets.find(b=>b.month===editing.month&&b.category===id);
      if (!b||b.paidDate) throw new Error('This budget has already been paid or removed.');
      b.paidAmount=parseMoney(f.paidAmount);
      b.paidDate=f.paidDate;
    } else {
      const category=id||f.category;
      if (!id && next.budgets.some(b=>b.month===month&&b.category===category)) throw new Error('A budget already exists for that category.');
      const existing=next.budgets.find(b=>b.month===month&&b.category===category);
      next.budgets=next.budgets.filter(b=>!(b.month===month&&b.category===category));
      if (!validDate(f.date)||!f.date.startsWith(month)) throw new Error('Choose a date in the selected budget month.');
      next.budgets.push({...existing,month,category,purpose:f.purpose.trim(),date:f.date,amount:parseMoney(f.amount)});
    }
    await save(next); $('#dialog').close(); notice('Saved.'); render();
  } catch(err) { $('#form-error').textContent=err.message; }
});
document.addEventListener('click',async e=>{
  if (e.target.id==='month') { try { e.target.showPicker?.(); } catch {} return; }
  const b=e.target.closest('button'); if (!b) return;
  if (b.dataset.page) { closeMenu(); page=b.dataset.page; notice(''); render(); return; }
  if (b.id==='add') { openForm(page==='shopping'?'shop':page==='notes'?'note':profile==='household'?'bill':page==='overview'?'choose-plan':page==='accounts'?'account':page==='budgets'?'budget':'tx'); return; }
  if (b.id==='cancel') { $('#dialog').close(); return; }
  const [verb,kind]=(b.dataset.action||'').split('-'), id=b.dataset.id;
  if (kind==='period' && ['monthly','15','30'].includes(id)) { period=id; render(); return; }
  if (kind==='month') {
    const [year,m]=month.split('-').map(Number);
    const d=new Date(year,m-1+(verb==='next'?1:-1),1);
    month=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'); render(); return;
  }
  if (verb==='add' && kind==='plan') { openForm('plan',id); return; }
  if (verb==='pay' && kind==='bill') { openForm('payment',id); return; }
  if (verb==='pay' && kind==='budget') { openForm('budget-payment',id); return; }
  if (verb==='undo' && kind==='budget') {
    try {
      const next=copy(), b=next.budgets.find(b=>b.month===month&&b.category===id);
      delete b.paidDate; delete b.paidAmount;
      await save(next); notice('Payment removed.'); render();
    } catch(err) { notice(err.message); }
    return;
  }
  if (verb==='buy' && kind==='shop') { openForm('purchase',id); return; }
  if (!kind) return;
  if (verb==='edit') { openForm(kind,id); return; }
  if (verb==='delete') {
    if (profile!=='household' && ['plan','tx'].includes(kind) && sharedPaymentLink(id,kind)) { notice('This payment is linked to a household bill. Remove its link first.'); return; }
    if (kind==='account' && ledger.transactions.some(t=>t.accountId===id)) { notice('Delete or move the account’s transactions first.'); return; }
    if (!confirm('Delete this item?')) return;
    try {
      const next=copy();
      if (kind==='bill') { next.sharedBills=(next.sharedBills||[]).filter(b=>b.id!==id); }
      if (kind==='shop') { next.shopping=(next.shopping||[]).filter(x=>x.id!==id); }
      if (kind==='note') { next.notes=(next.notes||[]).filter(x=>x.id!==id); }
      if (kind==='plan') { next.plans=(next.plans||[]).filter(p=>p.id!==id); }
      if (kind==='tx') next.transactions=next.transactions.filter(t=>t.id!==id);
      if (kind==='account') next.accounts=next.accounts.filter(a=>a.id!==id);
      if (kind==='budget') next.budgets=next.budgets.filter(b=>!(b.month===month&&b.category===id));
      await save(next); if (document.querySelector("#dialog").open) document.querySelector("#dialog").close(); notice('Deleted.'); render();
    } catch(err) { notice(err.message); }
  }
});
document.addEventListener('submit',async e=>{
  if (e.target.id!=='carryover-form') return;
  e.preventDefault();
  try {
    const next=copy();
    next.carryovers={...next.carryovers,[month+'/'+period]:parseMoney($('#carryover').value,true)};
    await save(next); notice('Carryover saved.'); render();
  } catch(err) { notice(err.message); }
});
document.addEventListener('change',async e=>{
  if (e.target.dataset.noteId) {
    try {
      const next=copy();
      const note=next.notes.find(n=>n.id===e.target.dataset.noteId);
      if (!note) throw new Error('Reminder not found.');
      note.done=e.target.checked;
      await save(next); render();
    } catch(err) { notice(err.message); render(); }
    return;
  }
  if (e.target.id==='month' && /^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value)) { month=e.target.value; render(); }
});
document.addEventListener('input',e=>{
  if (e.target.id==='search') {
    search=e.target.value;
    $('#tx-list').innerHTML=sorted(ledger.transactions).filter(t=>[t.name,t.category].join(' ').toLowerCase().includes(search.toLowerCase())).map(txRow).join('')||empty('No transactions found.');
  }
});
function exportBackup(data, suffix='') {
  if (!data) { notice('No data to export.'); return; }
  const backup={...data,backupProfile:profile,...(profile==='household'?{sharedBills:data.sharedBills||[]}:{} )};
  const url=URL.createObjectURL(new Blob([JSON.stringify(backup,null,2)],{type:'application/json'}));
  const a=document.createElement('a'); a.href=url; a.download='ccash-'+profileName.toLowerCase()+suffix+'-'+today()+'.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
}
$('#export').onclick=()=>exportBackup(ledger);
$('#device-backup').onclick=()=>exportBackup(deviceLedgers[profile],'-device');
$('#import').onclick=()=>$('#file').click();
$('#file').onchange=async e=>{
  const file=e.target.files[0]; if (!file) return;
  try {
    if (file.size>5000000) throw new Error('Backup is too large.');
    const next=validateLedger(JSON.parse(await file.text()));
    assignListMonths(next,today().slice(0,7));
    if ((next.backupProfile&&next.backupProfile!==profile) || (profile==='household')!==Array.isArray(next.sharedBills)) throw new Error('Choose a backup for this profile.');
    if (confirm('Restore this backup to '+profileName+'? It replaces only this profile’s data across all devices.')) { await save(next); notice('Backup restored.'); render(); }
  } catch(err) { notice('Restore failed: '+err.message); }
  e.target.value='';
};
const root = document.documentElement;
function applyAppearance(theme) {
  root.dataset.theme = theme === 'dark' ? 'dark' : 'light';
  $('#theme-toggle').setAttribute('aria-checked',String(theme==='dark'));
  $('#theme-toggle').title=theme==='dark'?'Switch to light mode':'Switch to dark mode';
  $('meta[name="theme-color"]').content=theme==='dark'?'#1c1c1e':'#f2f2f7';
  const color = theme === 'dark' ? '#0a84ff' : '#0071e3';
  const rgb = color.slice(1).match(/../g).map(x => parseInt(x,16)/255).map(x => x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  const luminance = .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
  root.style.setProperty('--accent-ink', luminance > .179 ? '#000' : '#fff');
}
const appearance = { theme: 'light' };
try { Object.assign(appearance, JSON.parse(localStorage.getItem('moneymatter-appearance') || '{}')); } catch {}
if (!['light','dark'].includes(appearance.theme)) appearance.theme='light';
applyAppearance(appearance.theme);
$('#theme-toggle').addEventListener('click',()=>{
  appearance.theme=appearance.theme==='dark'?'light':'dark';
  applyAppearance(appearance.theme);
  try { localStorage.setItem('moneymatter-appearance',JSON.stringify(appearance)); } catch {}
});
render();
$('#device-backup').hidden = !deviceLedgers[profile] || !hasData(deviceLedgers[profile]);
monitor();
await refreshCloud(true);
render();
window.addEventListener('online',()=>refreshCloud());
window.addEventListener('offline',()=>{connection='Offline';monitor();});
navigator.serviceWorker?.addEventListener('message',event=>{if(event.data==='ccash-synced')refreshCloud();});
setInterval(()=>{if(!document.hidden)refreshCloud();},30000);
$('#sync-retry').onclick=()=>refreshCloud();
$('#resolve-sync').addEventListener('click',event=>{
  const resolution=event.target.dataset.resolution;
  if(resolution&&confirm(resolution==='device'?'Use this device’s edits for conflicting records?':'Use cloud edits for conflicting records?'))refreshCloud(false,resolution);
});
$('.logout-form').addEventListener('submit',async event=>{
  event.preventDefault();
  if(!navigator.onLine){notice('Connect to the internet before signing out.');return;}
  await refreshCloud();
  try{await clearLocal();event.target.submit();}
  catch(error){notice(error.message);}
});
window.addEventListener('focus',()=>refreshCloud());
document.addEventListener('visibilitychange',()=>{if (!document.hidden) refreshCloud();});

function closeMenu() {
  document.querySelector('#sidebar').classList.remove('open');
  document.querySelector('#scrim').hidden=true;
  document.querySelector('#menu-toggle').setAttribute('aria-expanded','false');
}
document.querySelector('#menu-toggle').onclick=()=>{
  document.querySelector('#sidebar').classList.add('open');
  document.querySelector('#scrim').hidden=false;
  document.querySelector('#menu-toggle').setAttribute('aria-expanded','true');
};
document.querySelector('#scrim').onclick=closeMenu;
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeMenu();});




