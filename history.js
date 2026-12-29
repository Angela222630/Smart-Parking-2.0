// 只取符合車牌的副本，預設最近離場在前。空白查詢會列出全部。
function searchHistory(history,query){
  const key=normalizePlate(query.trim().toUpperCase());
  return history.filter(car=>normalizePlate(car.plate).includes(key)).reverse();
}

// 三向快速排序。相同值保持輸入順序，避免相同金額時打亂離場先後。
function quickSort(records,field,ascending){
  if(records.length<2)return records.slice();
  const pivot=records[Math.floor(records.length/2)][field];
  const before=[],equal=[],after=[];
  for(const record of records){
    const value=record[field];
    if(value===pivot)equal.push(record);
    else if(ascending ? value<pivot : value>pivot)before.push(record);
    else after.push(record);
  }
  return quickSort(before,field,ascending).concat(equal,quickSort(after,field,ascending));
}

// 付款、進場、離場各用自己的時間戳。跨午夜時，昨日繳的錢不列入今天。
function dailyStats(data,now){
  const date=new Date(now);
  const start=date.setHours(0,0,0,0);
  const end=date.setDate(date.getDate()+1);
  const today=time=>time>=start && time<end;
  let income=0,entries=0,exits=0,totalMinutes=0;
  function addVisit(car){
    if(today(car.start))entries++;
    if(today(car.end)){
      exits++;
      totalMinutes+=car.duration;
    }
    for(const payment of car.payments){
      if(today(payment.at))income+=payment.amount;
    }
  }
  data.history.forEach(addVisit);
  Object.values(data.records).forEach(addVisit);
  return {income,entries,exits,average:exits?totalMinutes/exits:null};
}

const money=value=>'$'+value.toLocaleString('zh-TW');
function renderStats(){
  const now=Date.now();
  const stats=dailyStats(state,now);
  $('today').textContent=new Date(now).toLocaleDateString('zh-TW');
  $('income').textContent=money(stats.income);
  $('entries').textContent=stats.entries;
  $('exits').textContent=stats.exits;
  $('average').textContent=stats.average===null?'—':Number(stats.average.toFixed(1))+' 分';
}

function renderRows(){
  let list=searchHistory(state.history,$('search').value);
  const [field,direction]=$('order').value.split('-');
  if(direction)list=quickSort(list,field,direction==='asc');
  $('matches').textContent=list.length+' / '+state.history.length+' 筆';
  const fragment=document.createDocumentFragment();
  for(const car of list){
    const row=document.createElement('tr');
    const methods=car.payments.filter(p=>p.amount>0).map(p=>p.method);
    const values=[
      car.plate, String(car.bay+1).padStart(2,'0'),
      new Date(car.start).toLocaleString('zh-TW',{hour12:false}),
      new Date(car.end).toLocaleString('zh-TW',{hour12:false}),
      car.duration+' 分鐘',methods.join('、') || '免費',money(car.paid)
    ];
    for(const value of values){
      const cell=document.createElement('td');
      cell.textContent=value;
      row.append(cell);
    }
    fragment.append(row);
  }
  $('rows').replaceChildren(fragment);
  $('empty').hidden=list.length>0;
  $('empty').textContent=state.history.length?'找不到符合的車牌，請修改搜尋條件。':'尚無離場紀錄。車輛通過出口後會顯示在這裡。';
}
function renderHistory(){
  renderStats();
  renderRows();
}
$('search').oninput=renderRows;
$('order').onchange=renderRows;

// 表單保留草稿，通過全部檢查後才整批套用。
function showRates(){
  $('currentRates').textContent='目前設定 · '+$('rates').textContent;
  for(const key of Object.keys(defaults)){
    $('r'+key).value=state.rates[key];
  }
  $('rateStatus').textContent='';
  $('rateStatus').className='';
}
// 只改表單草稿，確認儲存後才更新新車費率。
function restoreDefaults(){
  for(const [key,value] of Object.entries(defaults)){
    $('r'+key).value=value;
  }
  $('rateStatus').className='';
  $('rateStatus').textContent='已填入預設值，按「儲存設定」後生效。';
}
function saveRates(event){
  event.preventDefault();
  const rates={};
  for(const key of Object.keys(defaults)){
    const input=$('r'+key);
    if(!input.validity.valid || !Number.isInteger(input.valueAsNumber)){
      $('rateStatus').className='bad';
      $('rateStatus').textContent='請在「'+input.parentElement.textContent+'」輸入 0 到 '+input.max+' 的整數。設定尚未變更。';
      input.focus();
      return;
    }
    rates[key]=input.valueAsNumber;
  }
  if(!validRates(rates) || rates.free>1440)return;
  state.rates=rates;
  commit('費率已更新',Date.now());
  showRates();
  $('rateStatus').textContent=$('warning').textContent?'設定已套用，但無法確認本機儲存。':'已儲存，新入場車輛將使用此費率。';
}
$('rateForm').onsubmit=saveRates;
$('revert').onclick=showRates;
$('restoreDefaults').onclick=restoreDefaults;
$('rateForm').oninput=()=>{$('rateStatus').textContent=''};

const pages={home:'monitor',historyTab:'historyPage',config:'settingsPage'};
function showPage(id){
  if(!$(pages[id]).hidden)return;
  // 離開監控時關閉所有媒體軌並清除未確認的車牌。
  if(id!=='home')selectMode(false);
  for(const [button,page] of Object.entries(pages)){
    $(page).hidden=button!==id;
    if(button===id)$(button).setAttribute('aria-current','page');
    else $(button).removeAttribute('aria-current');
  }
  document.title='智慧停車場 2.0｜'+$(id).textContent.replace('▣','').trim();
  if(id==='historyTab')renderHistory();
  if(id==='config')showRates();
}
for(const id of Object.keys(pages))$(id).onclick=()=>showPage(id);
setInterval(()=>{
  if(!$('historyPage').hidden && $('today').textContent!==new Date().toLocaleDateString('zh-TW'))renderStats();
},1000);
