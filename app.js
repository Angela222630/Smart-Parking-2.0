const byId = id => document.getElementById(id);

// 回到手動模式時釋放鏡頭，包括點選地圖上的車。
function selectMode(camera) {
  if(!camera && !byId('lens').hidden) stopCamera();
  byId('pay').hidden = camera;
  byId('typing').hidden = camera;
  byId('lens').hidden = !camera;
  byId('manual').setAttribute('aria-pressed', !camera);
  byId('camera').setAttribute('aria-pressed', camera);
}
function selectDirection(exit) {
  if(byId('exit').getAttribute('aria-pressed')===String(exit)) return;
  changeDirection(exit);
  byId('entry').setAttribute('aria-pressed', !exit);
  byId('exit').setAttribute('aria-pressed', exit);
}
function fillPlate(plate) {
  selectMode(false);
  byId('plate').value = plate;
  byId('plate').focus();
}
function randomPlate() {
  const letters = Array.from({length:3}, () => String.fromCharCode(65 + Math.floor(Math.random()*26)));
  fillPlate(letters.join('') + '-' + Math.floor(1000 + Math.random()*9000));
}
byId('manual').onclick = () => selectMode(false);
byId('camera').onclick = () => selectMode(true);
byId('entry').onclick = () => selectDirection(false);
byId('exit').onclick = () => selectDirection(true);
byId('clear').onclick = () => fillPlate('');
byId('random').onclick = randomPlate;

// 車格由左至右、由上至下排列，空位保留 null。


function drawMap() {
  const map = byId('map');
  map.innerHTML = `<svg viewBox="0 0 1200 600" aria-label="左側入口、右側出口，單向車道">
  <defs>
    <pattern id="tile" width="32" height="22" patternUnits="userSpaceOnUse">
      <rect width="32" height="22" fill="#d8d7ce" stroke="#b2b4ac"/>
    </pattern>
    <pattern id="stripe" width="14" height="30" patternUnits="userSpaceOnUse">
      <rect width="14" height="30" fill="white"/><path fill="#ee4036" d="M0 0L14 8V22L0 14Z"/>
    </pattern>
    <radialGradient id="leaf" cx=".3" cy=".2" r=".8">
      <stop stop-color="#bade53"/><stop offset=".6" stop-color="#60a238"/><stop offset="1" stop-color="#176043"/>
    </radialGradient>
    <filter id="grain"><feTurbulence baseFrequency=".55" numOctaves="3"/></filter>
    <g id="tree" fill="url(#leaf)">
      <circle cx="8" cy="9" r="42" fill="#15241d" opacity=".3"/>
      <circle r="42"/><circle cx="-21" cy="8" r="24"/><circle cx="20" cy="-10" r="26"/>
      <circle cy="-18" r="27"/><circle cx="8" cy="14" r="22"/>
    </g>
    <g id="edge">
      <path fill="url(#tile)" stroke="white" stroke-width="5" d="M0 0H1200V222H1040Q990 222 990 171V52H210V171Q210 222 160 222H0Z"/>
      <path fill="#42834b" d="M0 0H1200V160H1050V31H150V160H0Z"/>
      ${Array.from({length:23},(_,i)=>`<use href="#tree" transform="translate(${i*54} 4) scale(.66)"/>`).join('')}
      <use href="#tree" x="60" y="80"/><use href="#tree" x="1130" y="80"/>
      <path stroke="#fff" stroke-width="6" fill="none" d="M210 226V52H990V226M470 52V226M730 52V226"/>
    </g>
    <path id="arrow" fill="white" d="M-40 -7H0V-21L40 0 0 21V7H-40Z"/>
  </defs>
  <rect width="1200" height="600" fill="#414953"/>
  <rect width="1200" height="600" opacity=".23" filter="url(#grain)"/>
  <use href="#edge"/><use href="#edge" transform="translate(1200 600) rotate(180)"/>
  <path stroke="white" stroke-width="4" stroke-dasharray="32 27" d="M390 300H550M650 300H810"/>
  <use href="#arrow" x="340" y="300"/><use href="#arrow" x="600" y="300"/><use href="#arrow" x="860" y="300"/>
  ${[94,1106].map((x,i)=>`<g transform="translate(${x} 0)">
      <rect x="-55" y="149" width="110" height="50" rx="9" fill="#00685f" stroke="white" stroke-width="3"/>
      <rect id="pole${i}" x="-6" y="222" width="14" height="163" fill="url(#stripe)" stroke="#ddd" rx="4"/>
      <rect x="-20" y="370" width="40" height="65" rx="7" fill="#ffbc23" stroke="#98541d" stroke-width="3"/>
      <circle cy="385" r="9" fill="#384657"/><circle id="lamp${i}" cy="415" r="11" fill="#ff342c" stroke="#2b303b" stroke-width="5"/>
    </g>
    `).join('')}
  <g fill="white" font-size="32" font-weight="bold">
    <text x="94" y="186" text-anchor="middle">入口</text><text x="1106" y="186" text-anchor="middle">出口</text>
    ${state.bays.map((_,i)=>`<text x="${224+i%3*260}" y="${i<3?94:414}">0${i+1}</text>`).join('')}
  </g></svg>`;
}
const bayX = i => 340 + i%3*260;
const bayY = i => i<3 ? 144 : 456;

// 所有座標使用地圖的 1200 × 600 比例，縮放視窗時路徑仍對齊。
function carButton(c) {
  const b = document.createElement('button');
  b.className = 'car';
  b.title = c.plate;
  b.innerHTML = `<img src="${c.color}.svg" alt="${c.plate}"><small></small>`;
  b.onclick = () => {
    fillPlate(c.plate);
    say(summary(c,calculateFee(c,Date.now())));
  };
  byId('map').append(b);
  return b;
}
function positionCar(b,x,y,angle) {
  b.style.left = x/12+'%';
  b.style.top = y/6+'%';
  b.querySelector('img').style.transform = 'rotate('+angle+'deg)';
}
function animateStep(ms,draw) {
  return new Promise(resolve => {
    const start = performance.now();
    function frame(now) {
      const t = Math.min(1,Math.max(0,(now-start)/ms));
      draw(t*t*(3-2*t));
      if(t<1) requestAnimationFrame(frame);
      else resolve();
    }
    requestAnimationFrame(frame);
  });
}
async function rotateGate(i,open) {
  const lamp = byId('lamp'+i);
  lamp.setAttribute('fill','#ff342c');
  await animateStep(520,t=>{
    const degrees = (i ? -90 : 90)*(open?t:1-t);
    byId('pole'+i).setAttribute('transform',`rotate(${degrees} 0 385)`);
  });
  if(open) lamp.setAttribute('fill','#26e88d');
}
async function driveCar(c,leaving) {
  const b = carButton(c);
  b.disabled = true;
  const x = bayX(c.bay), sign = c.bay<3 ? -1 : 1;
  const move = (x,y,angle=90)=>positionCar(b,x,y,angle);
  const straight = (a,z,ms)=>animateStep(ms,t=>move(a+(z-a)*t,300));
  // 四分之一圓銜接直線，倒車沿原路反向行駛。
  function turn(t) {
    const angle = Math.min(1,t*1.3)*Math.PI/2;
    move(x-105+105*Math.sin(angle),300+sign*(105*(1-Math.cos(angle))+51*Math.max(0,(t*1.3-1)/.3)),90+sign*angle*180/Math.PI);
  }
  if(leaving) {
    turn(1);
    await animateStep(1150,t=>turn(1-t));
    // 出口柵桿朝場內旋轉，停等時車頭需在旋轉半徑之外。
    await straight(x-105,855,450+(960-x)*1.2);
    await rotateGate(1,true);
    await straight(855,1290,1200);
    await rotateGate(1,false);
  } else {
    move(-90,300);
    await straight(-90,12,440);
    await rotateGate(0,true);
    await straight(12,x-105,460+x*1.2);
    await animateStep(1150,turn);
    await rotateGate(0,false);
  }
  b.remove();
}
