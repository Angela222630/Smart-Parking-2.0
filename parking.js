
// 共用資料格式。畫面使用 01–06，陣列索引使用 0–5。
const $ = id => document.getElementById(id);
const key = 'smartParking.final.v1';
const defaults = {rate:30, free:15, cap:300, grace:15};
const carColors = ['blue','red','white'];
const normalizePlate = plate => plate.replace('-','');
const valid = plate => typeof plate==='string' &&
  /^[A-Z0-9]{1,4}-?[A-Z0-9]{1,4}$/.test(plate) && normalizePlate(plate).length>=4;

function validRates(rates){
  return !!rates && rates.free<=1440 && Object.keys(defaults).every(name=>
    Number.isInteger(rates[name]) && rates[name]>=0 && rates[name]<=99999
  );
}

function fresh(){
  return {
    v:1, pending:null, rates:{...defaults}, bays:Array(6).fill(null),
    records:{}, queue:[], history:[], log:[]
  };
}

// 場內與歷史共用付款核對，避免畫面總額與營收加總不同。
function validPayments(car){
  if(!Array.isArray(car.payments))return false;
  let total=0;
  for(const payment of car.payments){
    if(!payment || !Number.isFinite(payment.at) ||
       !Number.isSafeInteger(payment.amount) || payment.amount<0 ||
       typeof payment.method!=='string')return false;
    total+=payment.amount;
  }
  return total===car.paid;
}

function validHistory(car){
  return !!car && valid(car.plate) && validPayments(car) &&
    Number.isInteger(car.bay) && car.bay>=0 && car.bay<6 &&
    Number.isFinite(car.start) && Number.isFinite(car.end) &&
    Number.isInteger(car.duration) && car.duration>=0;
}

function consistent(data){
  if(!data || data.v!==1 || !validRates(data.rates))return false;
  if(!Array.isArray(data.bays) || data.bays.length!==6 ||
     !data.records || typeof data.records!=='object' || Array.isArray(data.records))return false;
  if(![data.log,data.history,data.queue].every(Array.isArray))return false;
  if(!data.history.every(validHistory) || !data.log.every(line=>typeof line==='string'))return false;

  // 以同一組車牌鍵比對六個格位、索引及候車；有空位時不應還有候車。
  const seen=new Set();
  for(const [index,id] of data.bays.entries()){
    if(id===null)continue;
    const car=data.records[id];
    if(!car || car.bay!==index || seen.has(id) || !valid(car.plate) ||
       normalizePlate(car.plate)!==id || !carColors.includes(car.color) ||
       !Number.isFinite(car.start) || !Number.isFinite(car.until) ||
       !validRates(car.rates) || !validPayments(car))return false;
    seen.add(id);
  }
  if(seen.size!==Object.keys(data.records).length)return false;
  if(data.queue.length && seen.size<6)return false;
  const job=data.pending;
  if(job!==null && (!job || !['enter','leave'].includes(job.action) || !seen.has(job.id)))return false;
  for(const waiting of data.queue){
    if(!waiting || !valid(waiting.plate) || !Number.isFinite(waiting.at))return false;
    const id=normalizePlate(waiting.plate);
    if(seen.has(id))return false;
    seen.add(id);
  }
  return true;
}

let writable=true;
function loadState(){
  try{
    const raw=localStorage.getItem(key);
    if(raw===null)return fresh();
    const data=JSON.parse(raw);
    if(consistent(data))return data;
  }catch{
    // 無權讀取或 JSON 損壞時，和一致性檢查失敗採用相同保護。
  }
  writable=false;
  $('warning').textContent='無法讀取舊資料，已保留原內容。本次操作僅在記憶體中有效。';
  return fresh();
}

let state=loadState();
function saveState(){
  if(!writable)return;
  try{
    localStorage.setItem(key,JSON.stringify(state));
    $('warning').textContent='';
  }catch{
    $('warning').textContent='瀏覽器無法儲存，本次變更可能遺失。';
  }
}

const minutes=(start,now)=>Math.max(0,Math.floor((now-start)/1000));
const clock=t=>new Date(t).toLocaleTimeString('zh-TW',{hour12:false});
function say(text,error=false){$('msg').textContent=text;$('msg').className=error?'bad':''}
function log(text,now){state.log.unshift(clock(now)+'　'+text);state.log.length=Math.min(40,state.log.length)}
function commit(text,now){
 log(text,now);saveState();say(text);render();
 if(!$('historyPage').hidden)renderHistory();
}
// 每 24 小時封頂一次，只有首段扣免費時間。費率固定使用進場快照。
function calculateFee(car,now){
  const {rate,free,cap}=car.rates;
  const duration=minutes(car.start,now);
  // 方案 B：首次結算後只看最近一次寬限截止時間，免費結算也算一次。
  if(car.payments.length){
    const overdueMs=Math.max(0,now-car.until);
    // 真實 1 秒模擬 1 分鐘。直接用時間差進位，避免漏收不足一分鐘的逾期。
    const hours=Math.ceil(overdueMs/60000);
    const due=hours*rate;
    return {m:duration,gross:car.paid+due,grace:now<=car.until,due,hours};
  }
  const charge=elapsed=>Math.min(cap,Math.ceil(elapsed/60)*rate);
  const firstDay=charge(Math.max(0,Math.min(1440,duration)-free));
  const remaining=Math.max(0,duration-1440);
  const fullDays=Math.floor(remaining/1440);
  const gross=firstDay+fullDays*charge(1440)+charge(remaining%1440);
  return {m:duration,gross,grace:false,due:gross,hours:0};
}

// 取得通行許可時先占位，再保存通行狀態。候車時間不列入費用。
function place(plate,bay,now){
  const id=normalizePlate(plate);
  state.bays[bay]=id;
  state.pending={action:'enter',id};
  state.records[id]={
    color:carColors[Math.floor(Math.random()*carColors.length)],
    plate,bay,start:now,rates:{...state.rates},paid:0,until:0,payments:[]
  };
}

function handleCarEnter(plate,now=Date.now()){
  const id=normalizePlate(plate);
  if(state.records[id])return say('已在場內，禁止重複進場。',true);
  if(state.queue.some(item=>normalizePlate(item.plate)===id))return say('已在候車佇列。',true);
  const bay=state.bays.indexOf(null);
  if(bay<0){
    const count=state.queue.length;
    const message=plate+'，目前候車 '+count+' 台，將排在第 '+(count+1)+' 位，等候期間不計費。';
    return ask('車位已滿',message,'加入排隊',()=>enqueueCar(plate,Date.now()));
  }
  place(plate,bay,now);
  commit(plate+' 正在進入 0'+(bay+1)+' 號車位',now);
  runPassage();
}

function enqueueCar(plate,now){
  state.queue.push({plate,at:now});
  commit(plate+' 加入候車佇列',now);
}

function cancelWaiting(waiting){
  const index=state.queue.indexOf(waiting);
  if(index<0 || state.pending)return;
  state.queue.splice(index,1);
  commit(waiting.plate+' 取消候車',Date.now());
}

// 只取隊首，空佇列不派位。
function admitNext(bay,now){
  const next=state.queue.shift();
  if(!next)return '';
  place(next.plate,bay,now);
  return '，'+next.plate+' 遞補 0'+(bay+1)+' 號';
}

function getCar(plate){
  const car=state.records[normalizePlate(plate)];
  if(!car)say('查無場內車牌，無法繳費或出場。',true);
  return car;
}

function ask(title,body,label,action,html=''){
 $('title').textContent=title;$('bodyText').textContent=body;$('fields').innerHTML=html;$('confirm').textContent=label;
 $('confirm').onclick=()=>{if(!$('panel').open)return;$('panel').close();action()};$('panel').showModal()
}
$('cancel').onclick=()=>$('panel').close();
function summary(car,fee){
  const {free,rate,cap}=car.rates;
  return [
    car.plate+'　車位 0'+(car.bay+1),
    '入場 '+clock(car.start)+'　已停 '+fee.m+' 分鐘',
    car.payments.length
      ? '寬限至 '+clock(car.until)+'，逾期 '+fee.hours+' 小時 × $'+rate+'（進位計費）'
      : '前 '+free+' 分鐘免費，每小時 $'+rate,
    '一般費每日上限 $'+cap+'，已繳 $'+car.paid,
    '逾期另計，每小時 $'+rate+'，不足一小時進位，不封頂。',
    fee.grace?'寬限內免補繳':'累計 $'+fee.gross+'　應付 $'+fee.due
  ].join('\n');
}

function bill(car,now=Date.now()){
  const fee=calculateFee(car,now);
  if(fee.grace)return say('已完成繳費，請直接出場。');
  // 差額為零時不用再結算，避免重新取得寬限。
  if(car.payments.length && !fee.due)return say('目前無須補繳，請直接出場。');
  const methods='<label>模擬付款方式<select id="method"><option>現金</option><option>信用卡</option><option>行動支付</option></select></label>';
  const message=summary(car,fee)+(car.rates.grace
    ? '\n完成後請在 '+car.rates.grace+' 分鐘內按出場或在出口重新辨識。'
    : '\n寬限為 0 分鐘，確認後立即出場。');
  ask(fee.hours?'逾期補繳':'停車結算',message,fee.due?'模擬付款':'免費結算',()=>{
    confirmPayment(car,fee.due,$('method')?.value || '免費',Date.now());
  },fee.due?methods:'');
}

function confirmPayment(car,quoted,method,now){
  const fee=calculateFee(car,now);
  if(fee.grace || state.records[normalizePlate(car.plate)]!==car)return;
  // 結算視窗停留期間可能跨過計費分界，必須重新報價。
  if(fee.due!==quoted){
    say('金額已更新，請重新確認。',true);
    return bill(car,now);
  }
  car.paid+=fee.due;
  car.until=now+car.rates.grace*1000;
  car.payments.push({at:now,amount:fee.due,method});
  const next=car.rates.grace?'請按出場或在出口重新辨識。':'零寬限，立即出場。';
  commit(car.plate+' 結算 $'+fee.due+'（'+method+'），'+next,now);
  // 零寬限若等下一次點擊就會再次逾期，故以付款當下判定放行。
  if(car.rates.grace===0)handleCarExit(car,now);
}

function handleCarExit(car,now=Date.now()){
  const fee=calculateFee(car,now);
  if(fee.due>0)return bill(car,now);
  state.pending={action:'leave',id:normalizePlate(car.plate)};
  commit(car.plate+' 已放行，正在出場',now);
  runPassage();
}
// 先保存通行許可，再播放動畫。復原時不再執行繳費或分配。
async function runPassage(){
 const job=state.pending;
 const c=state.records[job.id];
 await driveCar(c,job.action==='leave');
 if(state.pending!==job)return;
 state.pending=null;
 const now=Date.now();
 if(job.action==='leave'){
   finishExit(c,now);
   if(state.pending)runPassage();
 }else{
   commit(c.plate+' 已停入 0'+(c.bay+1)+' 號車位',now);
 }
}
function finishExit(car,now){
  const id=normalizePlate(car.plate);
  if(state.records[id]!==car)return;
  const duration=minutes(car.start,now);
  state.history.push({...car,end:now,duration});
  delete state.records[id];
  state.bays[car.bay]=null;
  // 釋放和遞補合併存檔，避免恢復成有空位但仍在排隊的狀態。
  const admission=admitNext(car.bay,now);
  commit(car.plate+' 離場，停 '+duration+' 分鐘，實收 $'+car.paid+admission,now);
}

function renderQueue(){
  $('queue').textContent=state.queue.length?'':'目前沒有候車車輛';
  state.queue.forEach((waiting,index)=>{
    const row=document.createElement('div');
    row.className='row';
    row.textContent=(index+1)+' · '+waiting.plate;
    const time=document.createElement('small');
    time.id='wait'+index;
    const cancel=document.createElement('button');
    cancel.disabled=!!state.pending;
    cancel.textContent='取消';
    cancel.onclick=()=>cancelWaiting(waiting);
    row.append(time,cancel);
    $('queue').append(row);
  });
}

function render(){
 const n=Object.keys(state.records).length,r=state.rates;
 $('metrics').innerHTML=[n===6?'滿場':'已停','空位','候車','使用率'].map((s,i)=>'<div>'+s+'<strong>'+[n+'/6',6-n,state.queue.length,Math.round(n/6*100)+'%'][i]+'</strong></div>').join('');
 $('rates').textContent='每小時 $'+r.rate+' · 前 '+r.free+' 分鐘免費 · 上限 $'+r.cap+'/日 · 寬限 '+r.grace+' 分鐘';
 $('metrics').classList.toggle('full',n===6);
 for(const id of ['enter','leave','pay','config'])$(id).disabled=!!state.pending;
 document.querySelectorAll('.car').forEach(b=>b.remove());
 for(const [id,c] of Object.entries(state.records)){
   if(state.pending?.id===id)continue;
   const b=carButton(c);
   b.id='bay'+c.bay;
   positionCar(b,bayX(c.bay),bayY(c.bay),c.bay<3?0:180);
 }
 renderQueue();
 $('log').textContent=state.log.length?'':'尚無進出紀錄';
 for(const line of state.log){const row=document.createElement('div');row.className='row';row.textContent=line;$('log').append(row)}
 tick()
}
function tick(){
 const now=Date.now();
 for(const c of Object.values(state.records)){
 const f=calculateFee(c,now),b=$('bay'+c.bay);if(!b)continue;
   b.classList.toggle('paid',f.grace);
   b.querySelector('small').textContent=f.grace?'已繳 '+Math.ceil((c.until-now)/1000)+' 分':f.m+' 分 · $'+f.due
 }
 state.queue.forEach((q,i)=>$('wait'+i).textContent=minutes(q.at,now)+' 分')
}
// 費率設定由 history.js 的設定頁處理。
// 鏡頭與鍵盤共用驗證，不依場內紀錄推測進出方向。
function handleDetection(plate,action){
 if(state.pending || $('panel').open) return;
 const p=plate.trim().toUpperCase();
 if(!valid(p))return say('請輸入 4–8 碼英數車牌，例如 ABC-1234。',true);
 if(!$('typing').hidden) $('plate').value=p;
 if(action==='enter')return handleCarEnter(p);
 const c=getCar(p);
 if(c && action==='leave')handleCarExit(c);
 if(c && action==='pay')bill(c);
}
for(const action of ['enter','leave','pay']){
 $(action).onclick=()=>handleDetection($('plate').value,action);
}
$('plate').onkeydown=e=>{if(e.key==='Enter'&&!e.repeat)$('enter').click()};
drawMap();
render();
if(state.pending){
 say('正在復原未完成的通行。');
 runPassage();
}
setInterval(tick,500)


