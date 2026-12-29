// 本機字形辨識，裁切影像只留在記憶體。
const video = $('video');
const thumb = document.createElement('canvas');
thumb.width=600;
thumb.height=150;
const letters='ABCDEFGHIJKLMNOPQRSTUVWXYZ',digits='0123456789';
const ctx=c=>c.getContext('2d',{willReadFrequently:true}),canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
// 斜拍時相鄰字母的水平範圍會重疊，依相連筆畫找出獨立字元。
function connectedLetters(lum,w,h,cut){
  const seen=new Uint8Array(lum.length);
  const pixels=new Int32Array(lum.length);
  const groups=[];
  for(let start=0;start<lum.length;start++){
    if(seen[start] || lum[start]>cut)continue;
    let left=w,right=0,top=h,bottom=0;
    let count=1;
    pixels[0]=start;
    seen[start]=1;
    for(let n=0;n<count;n++){
      const pos=pixels[n],x=pos%w,y=Math.floor(pos/w);
      left=Math.min(left,x);right=Math.max(right,x);
      top=Math.min(top,y);bottom=Math.max(bottom,y);
      for(const next of [pos-1,pos+1,pos-w,pos+w]){
        if(next<0 || next>=lum.length || Math.abs(next%w-x)>1)continue;
        if(!seen[next] && lum[next]<=cut){
          seen[next]=1;
          pixels[count++]=next;
        }
      }
    }
    const height=bottom-top+1,width=right-left+1;
    // 螢幕顯示直幅照片時，兩側黑邊不屬於車牌。
    if(height>=h*.93 && (left<8 || right>w-9 || width>height*.85))continue;
    if(height<h*.23 || width<3 || width>height*1.4 || count<height*2)continue;
    groups.push({left,top,height,width,points:pixels.slice(0,count)});
  }

  const parts=[];
  for(const g of groups.sort((a,b)=>a.left-b.left)){

    const mask=Array(384);
    const patch=new Uint8Array(g.width*g.height);
    for(const pos of g.points){
      patch[(Math.floor(pos/w)-g.top)*g.width+pos%w-g.left]=1;
    }
    for(let y=0;y<24;y++)for(let x=0;x<16;x++){
      mask[y*16+x]=patch[Math.floor((y+.5)*g.height/24)*g.width+Math.floor((x+.5)*g.width/16)];
    }
    parts.push({mask,ratio:g.width/g.height,left:g.left,width:g.width,height:g.height,top:g.top});
  }
  return parts;
}
// 取景使用連通區域，單一字型模板用直欄投影。
function pieces(c,singleGlyph=false){
 const w=c.width,h=c.height,d=ctx(c).getImageData(0,0,w,h).data,lum=new Uint8Array(w*h),hist=new Uint32Array(256);
 let total=0;
 for(let i=0;i<lum.length;i++){let v=(d[4*i]+2*d[4*i+1]+d[4*i+2])>>2;hist[v]++;lum[i]=v;total+=v}
 let n=0,sum=0,best=0,cut=0;
 for(let i=0;i<255;i++){n+=hist[i];sum+=i*hist[i];let m=lum.length-n;if(!n||!m)continue;
 let score=n*m*(sum/n-(total-sum)/m)**2;if(score>best){best=score;cut=i}}
 if(best<lum.length**2*25){ctx(c).clearRect(0,0,w,h);return []}
 if(!singleGlyph){
   // 以亮背景百分位為基準，反光時逐次提高筆畫亮度上限。
   let bright=255,acc=0;
   while(bright>0 && acc+hist[bright]<lum.length*.16)acc+=hist[bright--];
   const dark=hist.findIndex(n=>n>lum.length*.001);
   const cuts=[cut,cut+.38*(bright-cut),cut+.68*(bright-cut),cut+.82*(bright-cut),cut+.9*(bright-cut),dark+.7*(cut-dark)];
   const groups=[];
   for(const level of cuts){
     const parts=connectedLetters(lum,w,h,level);
     // 取出對齊的字元列，排除車牌兩側邊框或陰影。
     for(const size of [7,6]){
       for(let i=0;i<=parts.length-size;i++){
         const row=parts.slice(i,i+size);
         // 只比較同列高度，避免手機外框比字高而淘汰整排車牌。
         const heights=row.map(p=>p.height);
         if(Math.min(...heights)<Math.max(...heights)*.68)continue;
         const centers=row.map(p=>p.left+p.width/2);
         const step=(centers[size-1]-centers[0])/(size-1);
         const aligned=row.every((p,j)=>{
           const gap=j===0?step:centers[j]-centers[j-1];
           return gap>step*.44 && gap<step*1.77 &&
             Math.abs(p.top-row[0].top)<p.height*.38;
         });
         if(!aligned)continue;
         if(parts.length>size && row.some(p=>p.width<step*.15))continue;
         if(size===6 && parts.length>=7 && groups.some(g=>g.length===7 && g.includes(row[2])))continue;
         groups.push(row);
       }
     }
   }
   return groups;
 }
 const top=Array(w).fill(h),bottom=Array(w).fill(-1),cols=Array(w).fill(0);
 for(let i=0;i<lum.length;i++){
   if(lum[i]>cut)continue;
   const x=i%w,y=Math.floor(i/w);
   cols[x]++;top[x]=Math.min(top[x],y);bottom[x]=y;
 }
 let parts=[];
 for(let x=0;x<w;x++){if(cols[x]<h*.035)continue;let a=x,y=h,z=0;
 while(x<w&&cols[x]>=h*.035){y=Math.min(y,top[x]);z=Math.max(z,bottom[x]);x++}
 if(z-y<h*.23||x-a<3)continue;
 const mask=[];for(let j=0;j<24;j++)for(let k=0;k<16;k++)mask.push(+(lum[(y+Math.floor((j+.5)*(z-y+1)/24))*w+a+Math.floor((k+.5)*(x-a)/16)]<=cut));
 parts.push({mask,ratio:(x-a)/(z-y+1)})}
 return parts
}
const templates=[];
for(const font of ['monospace','Arial','Consolas','Courier New','Georgia','Verdana','Tahoma','Impact','Arial Black','Bahnschrift','Cambria','Calibri','Trebuchet MS']){
 const c=canvas(120,130),g=ctx(c);g.font='bold 100px '+font;
 for(const ch of letters+digits){g.fillStyle='white';g.fillRect(0,0,120,130);g.fillStyle='black';g.fillText(ch,12,101);const p=pieces(c,true);if(p.length===1)templates.push({...p[0],ch})}
}
// 以統一座標繪製窄版車牌字體，涵蓋全部英數，筆畫寬度可調。
const plateStrokes={
  A:'M6 94L22 6H24L40 94M11 70H35',
  B:'M6 6V94H28Q40 94 40 81V62Q40 49 27 49H6H27Q40 49 40 36V18Q40 6 27 6Z',
  C:'M40 21Q40 6 24 6H20Q6 6 6 21V79Q6 94 20 94H24Q40 94 40 79',
  D:'M6 6V94H24Q40 94 40 77V23Q40 6 24 6Z',
  E:'M40 6H6V94H40M6 49H34', F:'M40 6H6V94M6 49H34',
  G:'M40 20Q40 6 26 6H20Q6 6 6 20V80Q6 94 20 94H26Q40 94 40 80V53H27',
  H:'M6 6V94M40 6V94M6 50H40', I:'M23 6V94',
  J:'M40 6V79Q40 94 23 94T6 79', K:'M6 6V94M40 6L6 55M20 36L40 94',
  L:'M6 6V94H40', M:'M6 94V6L23 58L40 6V94',
  N:'M6 94V6L40 94V6',O:'M6 20Q6 6 20 6H26Q40 6 40 20V80Q40 94 26 94H20Q6 94 6 80Z',
  P:'M6 94V6H27Q40 6 40 19V39Q40 52 27 52H6',
  R:'M6 94V6H27Q40 6 40 19V39Q40 52 27 52H6M22 52L40 94',
  S:'M40 20Q40 6 23 6T6 20V34Q6 42 23 50T40 66V80Q40 94 23 94T6 80',
  T:'M6 6H40M23 6V94', U:'M6 6V80Q6 94 23 94T40 80V6',
  V:'M6 6L23 94L40 6', W:'M6 6L10 94L23 48L36 94L40 6',
  X:'M6 6L40 94M40 6L6 94',Y:'M6 6L23 50L40 6M23 50V94', Z:'M6 6H40L6 94H40',
  1:'M8 25L23 6V94',2:'M6 20Q6 6 23 6T40 20V33L6 80V94H40',
  3:'M6 18Q6 6 23 6T40 18V35Q40 49 23 49Q40 49 40 63V80Q40 94 23 94T6 80',
  4:'M32 94V6L6 65H40',5:'M40 6H6V46H26Q40 46 40 60V80Q40 94 23 94T6 80',
  6:'M40 18Q40 6 23 6T6 20V80Q6 94 23 94T40 80V60Q40 46 23 46T6 60',
  7:'M6 6H40L15 94',8:'M6 20Q6 6 23 6T40 20V34Q40 48 23 48T6 34ZM6 62Q6 48 23 48T40 62V80Q40 94 23 94T6 80Z',
  9:'M6 82Q6 94 23 94T40 80V20Q40 6 23 6T6 20V40Q6 54 23 54T40 40'
};
plateStrokes.Q=plateStrokes.O+' M7 51L40 94';
plateStrokes[0]=plateStrokes.O;
for(const [ch,path] of Object.entries(plateStrokes)){
  for(const weight of [10,13]){
    const c=canvas(70,116),g=ctx(c);
    g.fillStyle='white';g.fillRect(0,0,70,116);
    g.translate(10,8);
    g.lineWidth=weight;g.lineJoin='round';g.lineCap='square';
    g.stroke(new Path2D(path));
    const shape=pieces(c,true)[0];
    if(shape)templates.push({...shape,ch});
  }
}
// 補充窄體粗筆畫字形，模擬左右斜拍的水平偏移量。
for(const skew of [-.15,-.08,0,.08,.15]){
 for(const ch of ['M','8']){
   const c=canvas(120,130),g=ctx(c);
   g.fillStyle='white';g.fillRect(0,0,120,130);
   g.setTransform(1,0,skew,1,35,10);
   g.fillStyle='black';
   if(ch==='M'){
     g.fill(new Path2D('M0 0H11L23 34L35 0H46V100H33V68L23 78L13 68V100H0Z'));
   }else{
     g.beginPath();
     g.roundRect(0,0,46,49,16);g.roundRect(0,41,46,59,16);g.fill();
     g.fillStyle='white';g.beginPath();
     g.roundRect(12,10,22,27,9);g.roundRect(12,48,22,41,9);g.fill();
   }
   const shape=pieces(c,true)[0];
   if(shape)templates.push({...shape,ch});
 }
}
// 各種亮度下分別比對，利用格式和字距排除漏字及錯切。
function rowProfile(mask){
  const rows=new Uint8Array(24);
  for(let j=0;j<384;j++)rows[j>>4]+=mask[j];
  return rows;
}
for(const t of templates)t.rows=rowProfile(t.mask);
function matchPlate(parts){
  let plate='',cost=0,worst=0,margin=Infinity;

  for(let i=0;i<parts.length;i++){
    const p=parts[i];
    p.rows=rowProfile(p.mask);
    const alpha=parts.length===7 ? i<3 : i>=4;
    // 細直筆畫縮放成固定寬度後會失真，先用原始寬高與逐列連續性判讀。
    if(!alpha && p.ratio<.29){
      const solidRows=p.rows.filter(n=>n>=4).length;
      let splitRows=0;
      for(let y=0;y<24;y++){
        const line=p.mask.slice(y*16,y*16+16).join('');
        if(/10+1/.test(line))splitRows++;
      }
      if(solidRows<21 || splitRows>2)return {plate:'?',score:Infinity};
      if(parts.length===7 && i===3)plate+='-';
      plate+='1';
      cost+=.08;
      continue;
    }
    let best=Infinity,win='';
    const byLetter={};
    for(const t of templates){
      if(!(alpha?letters:digits).includes(t.ch))continue;
      let diff=0;
      for(let j=0;j<384;j++){
        diff+=p.mask[j]^t.mask[j];
        if(diff*.78>=(best+.02)*384)break;
      }
      // 以每列的墨色比例補足細筆畫資訊，降低輕微位移的影響。
      if(diff*.78>=(best+.02)*384)continue;
      let profile=0;
      for(let y=0;y<24;y++)profile+=Math.abs(p.rows[y]-t.rows[y]);
      const score=(diff*.78+profile*.22)/384+.07*Math.abs(t.ratio-p.ratio);
      byLetter[t.ch]=Math.min(byLetter[t.ch]??Infinity,score);
      if(score<best){best=score;win=t.ch}
    }
    if(i===(parts.length===7?3:4))plate+='-';
    plate+=win;
    // 同字的不同字型不算競爭候選，保留其他字母或數字的最小差距。
    for(const ch of Object.keys(byLetter)){
      if(ch!==win)margin=Math.min(margin,byLetter[ch]-best);
    }

    worst=Math.max(worst,best);
    cost+=best;
  }
  return {plate,score:cost/parts.length+worst*.25,worst,margin};
}
function read(c){
  const groups=pieces(c);
  if(!groups.length)return '';
  const matches=groups.map(matchPlate).sort((a,b)=>a.score-b.score);
  const best=matches[0];
  // 單字差異太大或相近候選互相矛盾時，不自動放行。
  if(best.margin<.004 || best.worst>.235 || best.score>.222)return '?';
  const rival=matches.find(m=>m.plate!==best.plate);
  if(rival && rival.score-best.score<.009)return '?';
  return best.plate;
}

let direction='enter', source='', stream=null, epoch=0;
let previous='', streak=0, blank=0, locked=false, paused=false;
const statusText = text => $('result').textContent=text;

// 候選只存在本頁，核對時停止取樣，避免修改中的文字被新影格覆蓋。
let pendingReview=null;
function resetDetection(message,keepLock=false){
  pendingReview=null;
  $('review').hidden=true;
  $('reviewPlate').value='';
  $('reviewError').textContent='';
  $('pause').disabled=!source;
  previous='';
  streak=blank=0;
  locked=keepLock;
  ctx(thumb).clearRect(0,0,600,150);
  statusText(message);
}

function stopCamera(){
  // 讓尚未返回的權限請求失效。
  epoch++;
  stream?.getTracks().forEach(track=>track.stop());
  stream=null;
  video.srcObject=null;
  source='';
  paused=false;
  $('sample').hidden=true;
  $('pause').textContent='暫停';
  $('start').disabled=false;
  $('stop').disabled=$('pause').disabled=$('again').disabled=true;
  resetDetection('鏡頭已關閉');
}
function changeDirection(exit){
  direction=exit?'leave':'enter';
  if(!source && $('start').disabled)stopCamera();
  resetDetection(locked?'請先移開車牌或按重新辨識':paused?'已暫停':source?'等待辨識':'尚未啟動',locked);
}
function activate(mode){
  source=mode;
  $('sample').hidden=mode!=='sample';
  $('pause').disabled=$('again').disabled=$('stop').disabled=false;
  resetDetection('等待辨識');
}
async function startCamera(){
  stopCamera();
  const request=epoch;
  $('start').disabled=true;
  $('stop').disabled=false;
  statusText('請允許相機權限…');
  try{
    const media=await navigator.mediaDevices.getUserMedia({
      video:{width:{ideal:1280}},audio:false
    });
    if(request!==epoch){
      media.getTracks().forEach(track=>track.stop());
      return;
    }
    stream=media;
    video.srcObject=media;
    const track=media.getVideoTracks()[0];
    track.onended=()=>{
      if(request===epoch){
        stopCamera();
        statusText('相機中斷，請重新啟動');
      }
    };
    await video.play();
    if(request===epoch)activate('camera');
  }catch(error){
    if(request!==epoch)return;
    stopCamera();
    statusText(error.name==='NotAllowedError'?'相機權限遭拒，請允許權限或改用手動輸入。':'無法啟動，請檢查相機或改用手動輸入。');
  }
}

function accept(value){
  // 同一張車牌只送一次，切換方向不解除鎖定。
  if(locked){
    blank=value===''?blank+1:0;
    if(blank>=5)resetDetection('等待下一張車牌');
    return;
  }
  if(!value || value==='?'){
    resetDetection('請將整排字置中，避開反光，字寬約占綠框七至八成');
    return;
  }
  streak=previous===value?streak+1:1;
  previous=value;
  statusText(value+' · '+streak+' / 3');
  if(streak!==3)return;
  locked=true;
  pendingReview={direction,epoch};
  const action=direction==='enter'?'進場':'出場';
  statusText('待確認'+action+' · 辨識結果 '+value);
  $('reviewPlate').value=value;
  $('approve').textContent='確認'+action;
  $('review').hidden=false;
  $('pause').disabled=true;
}

function confirmDetection(){
  const job=pendingReview;
  if(!job || job.epoch!==epoch || job.direction!==direction || !source)return;
  if(state.pending || $('panel').open)return;
  const plate=$('reviewPlate').value.trim().toUpperCase();
  if(!valid(plate)){
    $('reviewError').textContent='請輸入 4–8 碼英數車牌，例如 ABC-1234。';
    $('reviewPlate').focus();
    return;
  }
  // 先清除候選再呼叫營運核心，連點也只送一次。
  const action=job.direction==='enter'?'進場':'出場';
  resetDetection(plate+' 已送出'+action+'請求，請移開車牌或重新辨識。',true);
  handleDetection(plate,job.direction);
}
$('approve').onclick=confirmDetection;
$('discard').onclick=()=>resetDetection('已取消，請移開車牌或重新辨識。',true);
$('reviewPlate').oninput=()=>{$('reviewError').textContent=''};

function scan(){
  if(!source || paused || pendingReview || document.hidden)return;
  if(state.pending || $('panel').open){
    if(!locked && streak)resetDetection('通行或確認完成後再辨識');
    return;
  }
  const camera=source==='camera';
  if(camera && video.readyState<2)return;
  const image=camera?video:$('sample');
  const w=camera?video.videoWidth:image.width;
  const h=camera?video.videoHeight:image.height;
  if(!w || !h)return;
  // 依照 object-fit:cover 和綠框的比例換算來源座標。
  const visible=Math.min(w,h*1.6);
  const width=visible*.88,height=visible/1.6*.36;
  // 透明影格不可疊到上一張已處理的車牌。
  ctx(thumb).clearRect(0,0,600,150);
  ctx(thumb).drawImage(image,(w-width)/2,(h-height)/2,width,height,0,0,600,150);
  let result=read(thumb);
  // 過近時字元可能被框線截斷，改用完整可見寬度再試一次。
  if(!result || (!locked && result==='?')){
    const fullHeight=visible/4;
    ctx(thumb).clearRect(0,0,600,150);
    ctx(thumb).drawImage(image,(w-visible)/2,(h-fullHeight)/2,visible,fullHeight,0,0,600,150);
    const wide=read(thumb);
    // 有字但無法確定時保留鎖定，不能視為車牌已經離開。
    if(wide)result=wide;
  }
  accept(result);
}
function loadExample(){
  stopCamera();
  const g=ctx($('sample'));
  g.fillStyle='white';
  g.fillRect(0,0,800,500);
  g.fillStyle='black';
  g.font='bold 116px monospace';
  g.textAlign='center';
  g.fillText($('example').value,400,291);
  activate('sample');
}
$('start').onclick=startCamera;
$('stop').onclick=stopCamera;
$('demo').onclick=loadExample;
$('pause').onclick=()=>{
  paused=!paused;
  $('pause').textContent=paused?'繼續':'暫停';
  resetDetection(paused?'已暫停辨識，影像仍開啟':locked?'請先移開車牌或重新辨識':'等待辨識',locked);
};
$('again').onclick=()=>{
  paused=false;
  $('pause').textContent='暫停';
  resetDetection('等待辨識');
};
window.addEventListener('pagehide',stopCamera);
// 辨識全程同步，一次只處理一幀。
setInterval(scan,300);
