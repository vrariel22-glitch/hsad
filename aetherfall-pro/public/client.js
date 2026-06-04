/* Aetherfall Forged client - vanilla JS/canvas */
(() => {
  const $ = (q) => document.querySelector(q);
  const $$ = (q) => [...document.querySelectorAll(q)];
  const clamp = (v,a,b)=>Math.max(a,Math.min(b,v));
  const lerp = (a,b,t)=>a+(b-a)*t;
  const now = ()=>performance.now();
  const socket = io({ transports:['websocket','polling'] });

  const app = {
    token: localStorage.getItem('aft_token') || '', profile:null, meta:{ maps:[], classes:[], races:[], regions:[] }, mode:'login', currentTab:'play',
    assets:{}, loaded:0, total:7, bootDone:false, rooms:[], friends:[], leaderboard:[], currentRoom:null, state:null, lastState:null,
    settings:{ quality:'ultra', scale:1, particles:1.3, foliage:1.2, shadows:'on', smooth:true, volume:.65, fps:144 },
    input:{ up:false,down:false,left:false,right:false,attack:false,skill:null,angle:0, mx:0,my:0 },
    camera:{ x:0,y:0,tx:0,ty:0,shake:0 }, smoothPlayers:new Map(), smoothEnemies:new Map(), smoothDrops:new Map(), decor:[], damageTexts:[], localPrediction:{x:0,y:0}, fps:0, minimap:true,
    audio:null, lastSound:0
  };

  const raceNames = { human:'Humano', elf:'Elfo', orc:'Orco', dwarf:'Enano', kitsune:'Kitsune', automaton:'Autómata' };
  const classNames = { ronin:'Ronin', guardian:'Guardián', mystic:'Místico', ranger:'Ranger', shadow:'Sombra', engineer:'Ingeniero' };
  const classDesc = {
    ronin:'Espadachín rápido con cortes amplios, ideal para entrar y salir del combate.', guardian:'Tanque pesado con armadura, escudos y control de zona.', mystic:'Mago de daño alto, proyectiles y explosiones arcanas.', ranger:'Arquero preciso, alto alcance y movilidad estable.', shadow:'Asesino veloz con golpes críticos y dashes oscuros.', engineer:'Tecnólogo táctico con disparos, drones y daño sostenido.'
  };

  const images = [
    ['terrain','assets/terrain_atlas.jpg'], ['characters','assets/character_atlas.png'], ['monsters','assets/monsters_atlas.png'],
    ['effects','assets/effects_atlas.png'], ['ui','assets/ui_atlas.jpg'], ['bosses','assets/bosses_atlas.png'], ['icons','assets/icons_atlas.png']
  ];
  function loadAssets(){
    const bar = $('#loadbar'), txt = $('#loadText');
    for (const [key,src] of images) {
      const img = new Image(); img.onload=()=>{ app.loaded++; app.assets[key]=img; bar.style.width = `${Math.round(app.loaded/app.total*100)}%`; txt.textContent = `Cargando ${key} (${app.loaded}/${app.total})`; if(app.loaded>=app.total) finishBoot(); };
      img.onerror=()=>{ app.loaded++; console.warn('Asset missing', src); if(app.loaded>=app.total) finishBoot(); };
      img.src = src;
    }
    setTimeout(()=>{ if(!app.bootDone && app.loaded>=3) finishBoot(); }, 3600);
  }
  function finishBoot(){ if(app.bootDone) return; app.bootDone=true; setTimeout(()=>{$('#boot').style.opacity='0'; setTimeout(()=>$('#boot').style.display='none',480);},280); }

  socket.on('meta', meta => { app.meta = meta; fillSelects(); if(app.token) socket.emit('auth:token',{token:app.token}, onAuthed); });
  socket.on('lobby:chat', msg => addLobbyMessage(msg));
  socket.on('room:roster', roster => renderRoster(roster));
  socket.on('room:started', room => { app.currentRoom = room; showGame(); playSound('start'); });
  socket.on('state', state => { app.lastState = app.state; app.state = state; if(app.currentRoom) app.currentRoom.wave = state.wave; updateHUD(); ingestParticles(state.particles || []); });

  function onAuthed(res){
    if(!res || !res.ok) { localStorage.removeItem('aft_token'); return; }
    app.profile = res.profile; app.leaderboard = res.leaderboard || []; app.friends = res.friends || [];
    showLobby(); renderAll();
  }
  function fillSelects(){
    const races = app.meta.races.length ? app.meta.races : ['human','elf','orc','dwarf','kitsune','automaton'];
    const classes = app.meta.classes.length ? app.meta.classes : ['ronin','guardian','mystic','ranger','shadow','engineer'];
    const regions = app.meta.regions.length ? app.meta.regions : ['SA-East','Brazil','US-East','EU-West'];
    for (const id of ['race','editRace']) fillOptions($('#'+id), races, raceNames);
    for (const id of ['className','editClass']) fillOptions($('#'+id), classes, classNames);
    for (const id of ['region','roomRegion']) fillOptions($('#'+id), regions);
    fillOptions($('#roomMap'), app.meta.maps.map(m=>m.id), Object.fromEntries(app.meta.maps.map(m=>[m.id,m.name])));
  }
  function fillOptions(sel, arr, labels={}){ if(!sel) return; sel.innerHTML = arr.map(v=>`<option value="${v}">${labels[v]||v}</option>`).join(''); }
  function getAuthCharacter(){
    return {
      race:$('#race').value||'human', className:$('#className').value||'ronin', skin:+$('#skin').value, hair:+$('#hair').value, face:+$('#face').value, armor:+$('#armor').value, aura:+$('#aura').value,
      primary:'#d8b88a', hairColor:'#2f2017', cloth:'#3457ff', metal:'#d6e7ff', eye:'#8ee7ff'
    };
  }
  function getEditorCharacter(){
    return {
      race:$('#editRace').value, className:$('#editClass').value, skin:+$('#editSkin').value, hair:+$('#editHair').value, face:+$('#editFace').value, armor:+$('#editArmor').value, aura:+$('#editAura').value,
      primary:$('#primary').value, hairColor:$('#hairColor').value, cloth:$('#cloth').value, metal:$('#metal').value, eye:$('#eye').value
    };
  }
  function setEditorCharacter(ch){
    if(!ch) return; $('#editRace').value=ch.race; $('#editClass').value=ch.className; $('#editSkin').value=ch.skin; $('#editHair').value=ch.hair; $('#editFace').value=ch.face; $('#editArmor').value=ch.armor; $('#editAura').value=ch.aura; $('#primary').value=ch.primary||'#d8b88a'; $('#hairColor').value=ch.hairColor||'#2f2017'; $('#cloth').value=ch.cloth||'#3457ff'; $('#metal').value=ch.metal||'#d6e7ff'; $('#eye').value=ch.eye||'#8ee7ff'; updateClassInfo();
  }
  function updateClassInfo(){ const ch=getEditorCharacter(); $('#classInfo').innerHTML=`<b>${raceNames[ch.race]} ${classNames[ch.className]}</b><br>${classDesc[ch.className]||''}<br><small>Raza, armadura, color de ojos, aura y clase se reflejan en el preview y en partida.</small>`; }

  $$('.auth-tabs button').forEach(b=>b.onclick=()=>{ app.mode=b.dataset.auth; $$('.auth-tabs button').forEach(x=>x.classList.toggle('active',x===b)); $('#registerConfig').classList.toggle('hidden',app.mode!=='register'); $('#authBtn').textContent= app.mode==='register'?'Crear cuenta y entrar':'Entrar al mundo'; });
  $('#authBtn').onclick = () => {
    const username=$('#username').value.trim(), password=$('#password').value;
    $('#authMsg').textContent=''; initAudio();
    if(app.mode==='register') socket.emit('auth:register',{username,password,character:getAuthCharacter(),region:$('#region').value}, res=>{ if(!res.ok) return $('#authMsg').textContent=res.error; app.token=res.token; localStorage.setItem('aft_token',app.token); onAuthed(res); playSound('ui'); });
    else socket.emit('auth:login',{username,password}, res=>{ if(!res.ok) return $('#authMsg').textContent=res.error; app.token=res.token; localStorage.setItem('aft_token',app.token); onAuthed(res); playSound('ui'); });
  };
  $('#logoutBtn').onclick=()=>{ localStorage.removeItem('aft_token'); location.reload(); };
  $$('.nav').forEach(btn=>btn.onclick=()=>{ app.currentTab=btn.dataset.tab; $$('.nav').forEach(b=>b.classList.toggle('active',b===btn)); $$('.tab').forEach(t=>t.classList.remove('active')); $(`#tab-${btn.dataset.tab}`).classList.add('active'); if(btn.dataset.tab==='friends') loadFriends(); if(btn.dataset.tab==='ranking') refreshRooms(); });

  function showLobby(){ $('#auth').classList.remove('active'); $('#game').classList.remove('active'); $('#lobby').classList.add('active'); setEditorCharacter(app.profile.character); refreshRooms(); renderProfile(); }
  function showGame(){ $('#lobby').classList.remove('active'); $('#auth').classList.remove('active'); $('#game').classList.add('active'); resizeCanvas(); buildDecor(app.currentRoom?.mapBiome||0); }
  function renderProfile(){ if(!app.profile) return; $('#playerName').textContent=app.profile.username; $('#playerStats').textContent=`Nv. ${app.profile.level} · ${app.profile.gold} oro · Pase ${app.profile.battlePass.level}`; $('#hudName').textContent=app.profile.username; drawPortrait($('#miniFace'), app.profile.character); drawPortrait($('#hudFace'), app.profile.character); }
  function renderAll(){ renderProfile(); renderPass(); renderShop(); renderRanking(); loadFriends(); }

  $('#refreshRooms').onclick=refreshRooms; $('#refreshRanking').onclick=refreshRooms;
  function refreshRooms(){ socket.emit('rooms:list',{}, res=>{ app.rooms=res.rooms||[]; app.leaderboard=res.leaderboard||app.leaderboard; renderRooms(); renderRanking(); }); }
  $('#createRoom').onclick=()=>{
    const options={ name:$('#roomName').value, region:$('#roomRegion').value, mapId:$('#roomMap').value, mode:$('#roomMode').value, difficulty:+$('#difficulty').value, password:$('#roomPass').value };
    socket.emit('room:create',{token:app.token,options}, res=>{ if(!res.ok) return alert(res.error); app.currentRoom=res.room; $('#currentCode').textContent=res.room.code; showGame(); renderRoster(res.roster); playSound('ui'); });
  };
  $('#joinRoom').onclick=()=>{ socket.emit('room:join',{token:app.token,code:$('#joinCode').value,password:$('#roomPass').value}, res=>{ if(!res.ok) return alert(res.error); app.currentRoom=res.room; $('#currentCode').textContent=res.room.code; showGame(); renderRoster(res.roster); }); };
  $('#startBattle').onclick=()=>socket.emit('room:start',{token:app.token},res=>{ if(!res.ok) alert('No se pudo iniciar'); });
  $('#backLobby').onclick=()=>{ socket.emit('room:leave'); app.currentRoom=null; app.state=null; showLobby(); };
  function renderRooms(){
    const el=$('#roomsList');
    el.innerHTML = app.rooms.length? app.rooms.map(r=>`<div class="room-card"><div><b>${esc(r.name)}</b><small>${esc(r.region)} · ${mapName(r.mapId)} · ${r.mode}</small><br><span class="pill">${r.players}/${r.maxPlayers} · Oleada ${r.wave} ${r.locked?'· 🔒':''}</span></div><button class="secondary small" data-join="${r.id}">Entrar</button></div>`).join('') : '<p class="muted">No hay salas. Creá una e invitá amigos con el código.</p>';
    $$('[data-join]').forEach(b=>b.onclick=()=>socket.emit('room:join',{token:app.token,roomId:b.dataset.join,password:$('#roomPass').value},res=>{if(!res.ok)return alert(res.error);app.currentRoom=res.room;$('#currentCode').textContent=res.room.code;showGame();renderRoster(res.roster);}));
  }
  function mapName(id){ return (app.meta.maps.find(m=>m.id===id)||{}).name || id; }
  function esc(s){ return String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }

  $('#lobbyChatForm').onsubmit=e=>{e.preventDefault(); const text=$('#lobbyChatInput').value.trim(); if(!text)return; socket.emit('lobby:chat',{token:app.token,text}); $('#lobbyChatInput').value='';};
  function addLobbyMessage(msg){ const el=$('#lobbyMessages'); const div=document.createElement('div'); div.className='chat-line'; div.innerHTML=`<b>${esc(msg.username)}</b>: ${esc(msg.text)}`; el.appendChild(div); el.scrollTop=el.scrollHeight; }

  $('#saveCharacter').onclick=()=>{ const character=getEditorCharacter(); socket.emit('profile:update',{token:app.token,character,region:app.profile.region},res=>{ if(res.ok){ app.profile=res.profile; renderProfile(); playSound('ui'); }}); };
  ['editRace','editClass','editSkin','editHair','editFace','editArmor','editAura','primary','hairColor','cloth','metal','eye'].forEach(id=>$('#'+id)?.addEventListener('input',updateClassInfo));
  ['race','className','skin','hair','face','armor','aura'].forEach(id=>$('#'+id)?.addEventListener('input',()=>{}));

  $('#refreshFriends').onclick=loadFriends;
  $('#searchFriend').onclick=()=>{ socket.emit('friends:search',{token:app.token,q:$('#friendQuery').value},res=>{ $('#friendResults').innerHTML=(res.results||[]).map(u=>`<div class="user-card"><div><b>${esc(u.username)}</b><small>Nv. ${u.level}</small></div><button class="secondary small" data-request="${u.id}">${u.already?'Amigo':u.requested?'Pedido':'Añadir'}</button></div>`).join('')||'<small>Sin resultados</small>'; $$('[data-request]').forEach(b=>b.onclick=()=>socket.emit('friends:request',{token:app.token,userId:b.dataset.request},()=>loadFriends())); }); };
  function loadFriends(){ socket.emit('friends:list',{token:app.token},res=>{ if(!res.ok)return; app.friends=res.friends||[]; $('#friendsList').innerHTML=app.friends.map(f=>`<div class="user-card"><div><b>${esc(f.username)}</b><small>${f.online?'🟢 Online':'⚫ Offline'} · Nv. ${f.level}</small></div><button class="ghost small" onclick="navigator.clipboard?.writeText('${f.username}')">Copiar</button></div>`).join('')||'<small>Todavía no tenés amigos.</small>'; $('#friendRequests').innerHTML=(res.requests||[]).map(f=>`<div class="user-card"><div><b>${esc(f.username)}</b><small>Nv. ${f.level}</small></div><button class="secondary small" data-accept="${f.id}">Aceptar</button></div>`).join('')||'<small>Sin solicitudes.</small>'; $$('[data-accept]').forEach(b=>b.onclick=()=>socket.emit('friends:accept',{token:app.token,userId:b.dataset.accept},r=>{ if(r.ok){ app.profile=r.profile; loadFriends(); }})); }); }

  function renderPass(){ const bp=app.profile?.battlePass||{level:1,xp:0}; $('#passTrack').innerHTML=Array.from({length:30},(_,i)=>`<div class="pass-node ${i<bp.level?'done':''}"><b>${i+1}</b><small>${i%5===4?'Skin épica':'Oro + XP'}</small></div>`).join(''); $('#missionsList').innerHTML=['Derrotá 25 enemigos','Completá 3 oleadas','Vencé a un jefe','Jugá con un amigo','Comprá un item'].map((m,i)=>`<div class="mission"><b>${m}</b><span>${i===0?'12/25':i===1?'1/3':'0/1'} · +${80+i*30} BP XP</span></div>`).join(''); }
  function renderShop(){ const items=[['potion','Poción de vida',120],['elixir','Elixir de energía',280],['aura-crystal','Aura cristalina',900],['skin-ember','Armadura brasa',1200],['bp-xp','XP de pase',260]]; $('#shopGrid').innerHTML=items.map(([id,n,p])=>`<div class="shop-card"><i></i><h3>${n}</h3><small>${p} oro</small><button class="primary small" data-buy="${id}">Comprar</button></div>`).join(''); $$('[data-buy]').forEach(b=>b.onclick=()=>socket.emit('shop:buy',{token:app.token,item:b.dataset.buy},res=>{ if(!res.ok)return alert(res.error); app.profile=res.profile; renderProfile(); renderPass(); playSound('loot'); })); }
  function renderRanking(){ $('#rankingList').innerHTML=(app.leaderboard||[]).map((u,i)=>`<div class="rank-row"><b>#${i+1}</b><span>${esc(u.username)}</span><span>Nv. ${u.level}</span><span>${u.rankScore} pts</span><span>Jefes ${u.bossesKilled}</span></div>`).join('')||'<small>Sin ranking todavía.</small>'; }
  function renderRoster(roster){ /* roster visible in room info through state */ }

  function initAudio(){
    if(app.audio) return; const AC=window.AudioContext||window.webkitAudioContext; if(!AC) return; app.audio=new AC();
    fetch('assets/ambient_pack.wav').then(r=>r.arrayBuffer()).then(b=>app.audio.decodeAudioData(b)).then(buf=>{ const src=app.audio.createBufferSource(); const gain=app.audio.createGain(); gain.gain.value=0.08*app.settings.volume; src.buffer=buf; src.loop=true; src.connect(gain).connect(app.audio.destination); src.start(); }).catch(()=>{});
  }
  function playSound(type){
    if(!app.audio || app.settings.volume<=0) return; const t=app.audio.currentTime; if(t-app.lastSound<0.035 && type!=='hit') return; app.lastSound=t;
    const o=app.audio.createOscillator(), g=app.audio.createGain(), f=app.audio.createBiquadFilter(); f.type='lowpass'; f.frequency.value=type==='slash'?1400:type==='loot'?2200:type==='boss'?300:1100;
    const vol=app.settings.volume*(type==='boss'?0.22:0.12); g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(vol,t+0.01); g.gain.exponentialRampToValueAtTime(0.0001,t+(type==='boss'?0.55:0.18));
    o.type= type==='magic'?'triangle': type==='boss'?'sawtooth': 'square'; o.frequency.setValueAtTime(type==='loot'?880:type==='hit'?160:type==='slash'?420:type==='start'?240:520,t); o.frequency.exponentialRampToValueAtTime(type==='boss'?70:type==='loot'?1240:120,t+(type==='boss'?0.5:0.16));
    o.connect(f).connect(g).connect(app.audio.destination); o.start(t); o.stop(t+(type==='boss'?0.6:0.22));
  }

  const canvas=$('#gameCanvas'), ctx=canvas.getContext('2d',{alpha:false}); let W=0,H=0,DPR=1;
  function resizeCanvas(){ DPR=Math.min(2,window.devicePixelRatio||1)*app.settings.scale; W=canvas.clientWidth; H=canvas.clientHeight; canvas.width=Math.floor(W*DPR); canvas.height=Math.floor(H*DPR); ctx.setTransform(DPR,0,0,DPR,0,0); }
  addEventListener('resize', resizeCanvas);
  $('#gScale').oninput=e=>{ app.settings.scale=+e.target.value; resizeCanvas(); };
  $('#gQuality').onchange=e=>app.settings.quality=e.target.value; $('#gParticles').oninput=e=>app.settings.particles=+e.target.value; $('#gFoliage').oninput=e=>{app.settings.foliage=+e.target.value; buildDecor(app.state?.mapBiome||0);}; $('#gShadows').onchange=e=>app.settings.shadows=e.target.value; $('#gSmooth').onchange=e=>app.settings.smooth=e.target.value==='on'; $('#gVolume').oninput=e=>app.settings.volume=+e.target.value; $('#gFps').onchange=e=>app.settings.fps=+e.target.value;

  const keys={}; addEventListener('keydown',e=>{ keys[e.key.toLowerCase()]=true; if(['q','e','r','f'].includes(e.key.toLowerCase())) app.input.skill=e.key.toLowerCase(); if(e.key===' ') app.input.attack=true; if(e.key.toLowerCase()==='m') app.minimap=!app.minimap; if(e.key==='Escape' && $('#game').classList.contains('active')) $('#backLobby').click(); }); addEventListener('keyup',e=>{ keys[e.key.toLowerCase()]=false; });
  canvas.addEventListener('mousemove',e=>{ const r=canvas.getBoundingClientRect(); app.input.mx=e.clientX-r.left; app.input.my=e.clientY-r.top; }); canvas.addEventListener('mousedown',()=>{ initAudio(); app.input.attack=true; });
  let lastInput=0; function sendInput(){ const x=(keys.a||keys.arrowleft?-1:0)+(keys.d||keys.arrowright?1:0), y=(keys.w||keys.arrowup?-1:0)+(keys.s||keys.arrowdown?1:0); app.input.angle=Math.atan2(app.input.my-H/2,app.input.mx-W/2); const t=now(); if(t-lastInput>33||app.input.attack||app.input.skill){ socket.emit('input',{x,y,angle:app.input.angle,attack:app.input.attack,skill:app.input.skill}); if(app.input.attack) playSound('slash'); if(app.input.skill) playSound(app.input.skill==='f'?'boss':'magic'); app.input.attack=false; app.input.skill=null; lastInput=t; } }

  function seedRand(seed){ let s=seed*9301+49297; return ()=>{ s=(s*9301+49297)%233280; return s/233280; }; }
  function buildDecor(biome=0){ const rand=seedRand(1000+biome*73); app.decor=[]; const amount=Math.floor(90*app.settings.foliage); for(let i=0;i<amount;i++){ const kind=rand()<.45?'tree':rand()<.72?'rock':rand()<.88?'grass':'prop'; app.decor.push({kind,x:rand()*3600,y:rand()*2400,s:.65+rand()*1.4,r:rand(),biome}); } }
  function terrainSlice(biome){ const cols=4, size=1024; return {sx:(biome%cols)*size, sy:Math.floor(biome/cols)*size, size}; }
  function drawWorldBackground(state){ const biome=state?.mapBiome||0; const slice=terrainSlice(biome); if(app.assets.terrain){ const patternSize=1024; const startX=Math.floor(app.camera.x/patternSize)*patternSize-patternSize; const startY=Math.floor(app.camera.y/patternSize)*patternSize-patternSize; for(let x=startX;x<app.camera.x+W+patternSize;x+=patternSize) for(let y=startY;y<app.camera.y+H+patternSize;y+=patternSize) ctx.drawImage(app.assets.terrain,slice.sx,slice.sy,slice.size,slice.size,Math.floor(x-app.camera.x),Math.floor(y-app.camera.y),patternSize,patternSize); } else { ctx.fillStyle='#1b2b2d'; ctx.fillRect(0,0,W,H); }
    ctx.save(); ctx.globalAlpha=.14; ctx.strokeStyle='#fff'; ctx.lineWidth=1; for(let x=-(app.camera.x%96);x<W;x+=96){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke()} for(let y=-(app.camera.y%96);y<H;y+=96){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke()} ctx.restore(); }
  function drawDecor(){ const cx=app.camera.x, cy=app.camera.y; for(const d of app.decor){ const x=d.x-cx,y=d.y-cy; if(x<-120||y<-160||x>W+120||y>H+120) continue; if(d.kind==='tree') drawTree(x,y,d.s,d.biome,d.r); else if(d.kind==='rock') drawRock(x,y,d.s,d.biome); else if(d.kind==='grass') drawGrass(x,y,d.s,d.biome); else drawProp(x,y,d.s,d.biome,d.r); } }
  function drawTree(x,y,s,biome,r){ ctx.save(); ctx.translate(x,y); ctx.scale(s,s); const snow=biome===2, lava=biome===3, sakura=biome===11, city=biome===1||biome===9; if(city){ ctx.fillStyle='rgba(20,28,45,.9)'; roundRect(-10,-58,20,58,4,true); ctx.fillStyle=r>.5?'#4df3ff':'#ff4faa'; ctx.fillRect(-8,-54,16,3); ctx.fillRect(-8,-35,16,3); ctx.restore(); return;} ctx.fillStyle=snow?'#e8d9c9':'#6b4226'; roundRect(-8,-42,16,50,7,true); for(let i=0;i<4;i++){ const yy=-62-i*22; ctx.fillStyle=sakura?`rgba(255,${150+i*18},210,.92)`:snow?`rgba(230,250,255,.93)`:lava?`rgba(${120+i*28},45,22,.9)`:i%2?'#2f7a42':'#215d37'; ctx.beginPath(); ctx.ellipse(0,yy,34-i*3,23,0,0,Math.PI*2); ctx.fill(); ctx.fillStyle='rgba(255,255,255,.18)'; ctx.beginPath(); ctx.ellipse(-8,yy-6,14,6,-.4,0,Math.PI*2); ctx.fill(); } ctx.restore(); }
  function drawRock(x,y,s,biome){ ctx.save(); ctx.translate(x,y); ctx.scale(s,s); const grad=ctx.createLinearGradient(-24,-18,22,18); grad.addColorStop(0,biome===7?'#78ddff':'#778190'); grad.addColorStop(1,biome===3?'#2b1514':'#2f3542'); ctx.fillStyle=grad; ctx.beginPath(); ctx.moveTo(-24,8);ctx.lineTo(-12,-18);ctx.lineTo(15,-20);ctx.lineTo(28,2);ctx.lineTo(12,18);ctx.lineTo(-18,17);ctx.closePath();ctx.fill(); ctx.strokeStyle='rgba(255,255,255,.16)';ctx.stroke(); ctx.restore(); }
  function drawGrass(x,y,s,biome){ ctx.save(); ctx.translate(x,y); ctx.scale(s,s); ctx.strokeStyle=biome===2?'rgba(235,250,255,.72)':biome===4?'rgba(255,218,140,.55)':'rgba(130,255,150,.48)'; ctx.lineWidth=2; for(let i=0;i<9;i++){ const a=-Math.PI/2+(i-4)*.18; ctx.beginPath(); ctx.moveTo(0,0); ctx.quadraticCurveTo(Math.cos(a)*8,Math.sin(a)*16,Math.cos(a)*14,Math.sin(a)*28); ctx.stroke(); } ctx.restore(); }
  function drawProp(x,y,s,biome,r){ ctx.save();ctx.translate(x,y);ctx.scale(s,s); if(biome===6||biome===8){ctx.fillStyle='#8a8175';roundRect(-18,-40,36,44,5,true);ctx.fillStyle='rgba(255,255,255,.18)';ctx.fillRect(-12,-32,24,4);} else {ctx.fillStyle=r>.5?'#ffd166':'#55e7ff';ctx.beginPath();ctx.arc(0,-10,12,0,Math.PI*2);ctx.fill();ctx.shadowColor=ctx.fillStyle;ctx.shadowBlur=18;ctx.fill();} ctx.restore(); }
  function roundRect(x,y,w,h,r,fill){ ctx.beginPath(); ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r); if(fill)ctx.fill(); else ctx.stroke(); }

  function colorRace(ch){ const skins=['#f0c7a2','#d9a477','#b87951','#8a5a3c','#6c8b5f','#cfc6be']; if(ch.race==='orc')return '#78a35b'; if(ch.race==='elf')return '#f0d2a8'; if(ch.race==='dwarf')return '#c88455'; if(ch.race==='kitsune')return '#f2b572'; if(ch.race==='automaton')return '#b8c6d9'; return ch.primary||skins[ch.skin%skins.length]; }
  function drawDetailedCharacter(c,ch,x,y,scale=1,t=0,opt={}){
    c.save(); c.translate(x,y); c.scale(scale,scale); const dir=opt.dir||1, moving=opt.moving; c.scale(dir,1); const walk=moving?Math.sin(t*9):Math.sin(t*2)*.1; const skin=colorRace(ch), cloth=ch.cloth||'#3457ff', metal=ch.metal||'#d6e7ff', hair=ch.hairColor||'#2f2017', eye=ch.eye||'#8ee7ff';
    if(opt.shadow!==false){ c.globalAlpha=.35; c.fillStyle='#000'; c.beginPath(); c.ellipse(0,32,36,14,0,0,Math.PI*2); c.fill(); c.globalAlpha=1; }
    if(ch.aura>0){ const auraColors=['transparent','#55e7ff','#ff6c3d','#a774ff','#72ff91','#ffd166','#ff5ebd']; c.save(); c.globalAlpha=.18+.05*Math.sin(t*4); c.strokeStyle=auraColors[ch.aura%auraColors.length]; c.lineWidth=8; c.shadowColor=c.strokeStyle; c.shadowBlur=24; c.beginPath(); c.ellipse(0,-34,42+Math.sin(t*3)*3,72+Math.cos(t*2)*5,0,0,Math.PI*2); c.stroke(); c.restore(); }
    // back cape / tail
    if(['ronin','mystic','shadow'].includes(ch.className)){ c.fillStyle=ch.className==='shadow'?'#1a1024':'#182b58'; c.globalAlpha=.88; c.beginPath(); c.moveTo(-18,-50); c.quadraticCurveTo(-52,-8,-24,42); c.quadraticCurveTo(0,30,18,-45); c.closePath(); c.fill(); c.globalAlpha=1; }
    if(ch.race==='kitsune'){ c.fillStyle='#d97c3c'; for(let i=-1;i<=1;i++){ c.beginPath(); c.ellipse(-25-i*5,5+i*9,10,44,.6+i*.25,0,Math.PI*2); c.fill(); c.fillStyle='#ffe3b5'; c.beginPath(); c.ellipse(-29-i*5,-25+i*9,6,15,.7,0,Math.PI*2); c.fill(); c.fillStyle='#d97c3c'; } }
    // legs
    c.lineCap='round'; c.lineJoin='round'; c.strokeStyle='#171b27'; c.lineWidth=15; c.beginPath(); c.moveTo(-12,0); c.lineTo(-18+walk*8,34); c.moveTo(12,0); c.lineTo(18-walk*8,34); c.stroke(); c.strokeStyle=metal; c.lineWidth=10; c.beginPath(); c.moveTo(-12,0); c.lineTo(-18+walk*8,31); c.moveTo(12,0); c.lineTo(18-walk*8,31); c.stroke(); c.fillStyle='#0c101c'; roundRect(-28+walk*8,27,22,10,5,true); roundRect(7-walk*8,27,22,10,5,true);
    // torso armor
    const grad=c.createLinearGradient(-28,-55,28,8); grad.addColorStop(0,cloth); grad.addColorStop(.55,metal); grad.addColorStop(1,'#101625'); c.fillStyle=grad; roundRect(-27,-58,54,62,16,true); c.strokeStyle='rgba(255,255,255,.22)'; c.lineWidth=2; c.stroke(); c.fillStyle='rgba(255,255,255,.18)'; c.fillRect(-18,-46,36,4); c.fillStyle='rgba(0,0,0,.22)'; c.fillRect(-20,-10,40,7);
    // arms and weapon
    const armSwing=walk*11; c.strokeStyle='#111827'; c.lineWidth=16; c.beginPath(); c.moveTo(-25,-42); c.lineTo(-42-armSwing,-10); c.moveTo(25,-42); c.lineTo(42+armSwing,-9); c.stroke(); c.strokeStyle=skin; c.lineWidth=11; c.beginPath(); c.moveTo(-25,-42); c.lineTo(-42-armSwing,-10); c.moveTo(25,-42); c.lineTo(42+armSwing,-9); c.stroke(); c.fillStyle=metal; c.beginPath(); c.ellipse(-43-armSwing,-8,9,8,0,0,Math.PI*2); c.ellipse(43+armSwing,-8,9,8,0,0,Math.PI*2); c.fill();
    c.save(); c.translate(43+armSwing,-11); c.rotate(opt.angle||-.2); if(ch.className==='ranger'){ c.strokeStyle='#9a5a2f'; c.lineWidth=5; c.beginPath(); c.arc(0,0,32,-1.1,1.1); c.stroke(); c.strokeStyle='#dff8ff'; c.lineWidth=1; c.beginPath(); c.moveTo(14,-28); c.lineTo(14,28); c.stroke(); } else if(ch.className==='mystic'){ c.fillStyle='#b285ff'; c.shadowColor='#b285ff'; c.shadowBlur=18; c.beginPath(); c.arc(15,0,12,0,Math.PI*2); c.fill(); c.fillStyle='#e9deff'; c.fillRect(0,-3,36,6); } else if(ch.className==='engineer'){ c.fillStyle='#30394a'; roundRect(0,-9,42,18,5,true); c.fillStyle='#55e7ff'; c.fillRect(28,-3,10,6); } else { c.strokeStyle=ch.className==='shadow'?'#d7b8ff':'#e9f4ff'; c.lineWidth=7; c.shadowColor=c.strokeStyle; c.shadowBlur=10; c.beginPath(); c.moveTo(0,0); c.lineTo(58,-8); c.stroke(); c.fillStyle='#ffd166'; c.fillRect(-3,-5,16,10); } c.restore();
    // neck head
    c.fillStyle=skin; roundRect(-10,-70,20,18,7,true); const headGrad=c.createRadialGradient(-8,-90,5,0,-90,28); headGrad.addColorStop(0,'#fff5e6'); headGrad.addColorStop(.45,skin); headGrad.addColorStop(1,ch.race==='automaton'?'#6f7c8f':'#9b664c'); c.fillStyle=headGrad; c.beginPath(); c.ellipse(0,-91,25,29,0,0,Math.PI*2); c.fill();
    if(ch.race==='elf'){ c.fillStyle=skin; c.beginPath(); c.moveTo(-20,-95); c.lineTo(-45,-108); c.lineTo(-23,-85); c.fill(); c.beginPath(); c.moveTo(20,-95); c.lineTo(45,-108); c.lineTo(23,-85); c.fill(); }
    if(ch.race==='orc'){ c.fillStyle='#e6efe0'; c.beginPath(); c.moveTo(-12,-75);c.lineTo(-5,-64);c.lineTo(-2,-77); c.fill(); c.beginPath(); c.moveTo(12,-75);c.lineTo(5,-64);c.lineTo(2,-77); c.fill(); }
    if(ch.race==='automaton'){ c.strokeStyle='#7ceeff'; c.lineWidth=2; c.beginPath(); c.moveTo(-18,-94); c.lineTo(18,-86); c.stroke(); c.fillStyle='#55e7ff'; c.fillRect(-12,-96,24,5); }
    // hair / helmet
    const hairStyle=ch.hair%8; c.fillStyle=hair; if(hairStyle<2){ c.beginPath(); c.ellipse(0,-112,25,17,0,0,Math.PI*2); c.fill(); } else if(hairStyle<5){ c.beginPath(); c.moveTo(-25,-104); c.quadraticCurveTo(-8,-130,20,-111); c.quadraticCurveTo(25,-98,18,-91); c.quadraticCurveTo(0,-105,-24,-89); c.fill(); } else { c.fillStyle=metal; roundRect(-24,-118,48,19,8,true); c.fillStyle='#ffd166'; c.fillRect(-14,-112,28,3); }
    // face eyes
    c.fillStyle='#07101d'; c.beginPath(); c.ellipse(-9,-91,4,5,0,0,Math.PI*2); c.ellipse(9,-91,4,5,0,0,Math.PI*2); c.fill(); c.fillStyle=eye; c.beginPath(); c.ellipse(-9,-92,2,2,0,0,Math.PI*2); c.ellipse(9,-92,2,2,0,0,Math.PI*2); c.fill(); c.strokeStyle='rgba(50,20,20,.65)'; c.lineWidth=2; c.beginPath(); c.moveTo(-7,-78); c.quadraticCurveTo(0,-75,8,-78); c.stroke();
    // armor details
    c.strokeStyle='rgba(255,255,255,.26)'; c.lineWidth=2; c.beginPath(); c.moveTo(-18,-32);c.lineTo(18,-32); c.moveTo(-16,-22);c.lineTo(16,-22); c.stroke(); c.fillStyle='#ffd166'; c.beginPath(); c.arc(0,-20,5,0,Math.PI*2); c.fill();
    c.restore();
  }
  function drawPortrait(can,ch){ const c=can.getContext('2d'); c.clearRect(0,0,can.width,can.height); c.save(); c.translate(can.width/2, can.height*.9); drawDetailedCharacter(c,ch,0,0,.34,now()/1000,{shadow:false,moving:false}); c.restore(); }

  function drawEnemy(e){ const x=e.x-app.camera.x,y=e.y-app.camera.y; if(x<-120||y<-160||x>W+120||y>H+120)return; ctx.save(); ctx.translate(x,y); const t=e.t||0; const hit=e.hit>0; ctx.globalAlpha=hit?.86:1; ctx.fillStyle='rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(0,28,34,13,0,0,Math.PI*2); ctx.fill(); const idx={wolf:0,goblin:1,specter:2,brute:3,spider:4,knight:5}[e.type]||0; if(app.assets.monsters){ const size=256, sx=(idx%4)*size, sy=Math.floor(idx/4)*size; ctx.drawImage(app.assets.monsters,sx,sy,size,size,-64,-122,128,128); } else { drawMonsterVector(e.type,t); } ctx.fillStyle='rgba(0,0,0,.55)'; roundRect(-32,-92,64,7,4,true); ctx.fillStyle=hit?'#fff':'#ff5470'; roundRect(-32,-92,64*(e.hp/e.maxHp),7,4,true); ctx.restore(); }
  function drawMonsterVector(type,t){ ctx.fillStyle= type==='specter'?'rgba(160,185,255,.72)': type==='brute'?'#a06b45':'#7d9d5c'; ctx.beginPath(); ctx.ellipse(0,-45,28,42,Math.sin(t)*.06,0,Math.PI*2); ctx.fill(); ctx.fillStyle='#111827'; ctx.beginPath(); ctx.ellipse(-9,-58,5,8,0,0,Math.PI*2); ctx.ellipse(9,-58,5,8,0,0,Math.PI*2); ctx.fill(); }
  function drawBoss(b){ const x=b.x-app.camera.x,y=b.y-app.camera.y; if(x<-280||y<-280||x>W+280||y>H+280)return; ctx.save(); ctx.translate(x,y); ctx.fillStyle='rgba(0,0,0,.45)'; ctx.beginPath(); ctx.ellipse(0,65,115,38,0,0,Math.PI*2); ctx.fill(); const idx={ancient_drake:0,obsidian_titan:1,void_queen:2}[b.type]||0; if(app.assets.bosses){ const size=512; ctx.drawImage(app.assets.bosses,idx*size,0,size,size,-155,-235,310,310); } else { ctx.fillStyle='#7b1f1f'; ctx.beginPath(); ctx.ellipse(0,-70,100,130,0,0,Math.PI*2); ctx.fill(); }
    ctx.fillStyle='rgba(0,0,0,.7)'; roundRect(-150,-218,300,16,7,true); ctx.fillStyle='#ff5470'; roundRect(-150,-218,300*(b.hp/b.maxHp),16,7,true); ctx.fillStyle='#fff'; ctx.font='900 18px Segoe UI'; ctx.textAlign='center'; ctx.fillText(b.name,0,-228); ctx.restore(); }
  function drawDrop(d){ const x=d.x-app.camera.x,y=d.y-app.camera.y; ctx.save(); ctx.translate(x,y); ctx.shadowBlur=20; ctx.shadowColor=d.kind==='chest'?'#ffd166':d.kind==='potion'?'#ff5470':'#ffd166'; ctx.fillStyle=ctx.shadowColor; if(d.kind==='chest'){ roundRect(-18,-22,36,26,6,true); ctx.fillStyle='#5b351b'; ctx.fillRect(-16,-10,32,15); } else { ctx.beginPath(); ctx.arc(0,-12,10,0,Math.PI*2); ctx.fill(); } ctx.restore(); }
  function drawParticles(state){
    for(const p of app.damageTexts){ p.ttl-=app.dt; p.y+=p.vy*app.dt; p.x+=p.vx*app.dt; ctx.save(); ctx.globalAlpha=clamp(p.ttl,0,1); ctx.font='900 22px Segoe UI'; ctx.textAlign='center'; ctx.fillStyle=p.kind==='loot'?'#ffd166':'#fff'; ctx.strokeStyle='rgba(0,0,0,.7)'; ctx.lineWidth=4; ctx.strokeText(p.text,p.x-app.camera.x,p.y-app.camera.y); ctx.fillText(p.text,p.x-app.camera.x,p.y-app.camera.y); ctx.restore(); }
    app.damageTexts=app.damageTexts.filter(p=>p.ttl>0);
    for(const p of state?.particles||[]){ const x=p.x-app.camera.x, y=p.y-app.camera.y; ctx.save(); if(p.type==='slash'){ ctx.globalAlpha=clamp(p.ttl*3,0,1); ctx.translate(x,y); ctx.rotate(p.a||0); const g=ctx.createRadialGradient(0,0,10,0,0,p.r||90); g.addColorStop(0,'rgba(255,255,255,.75)'); g.addColorStop(.45,p.skill==='boss'?'rgba(255,84,112,.5)':'rgba(85,231,255,.35)'); g.addColorStop(1,'rgba(0,0,0,0)'); ctx.fillStyle=g; ctx.beginPath(); ctx.moveTo(0,0); ctx.arc(0,0,p.r||90,-.55,.55); ctx.closePath(); ctx.fill(); }
      if(p.type==='bossnova'){ ctx.globalAlpha=clamp(p.ttl,0,1); ctx.strokeStyle='rgba(255,84,112,.65)'; ctx.lineWidth=8; ctx.shadowColor='#ff5470'; ctx.shadowBlur=30; ctx.beginPath(); ctx.arc(x,y,(p.r||300)*(1-p.ttl*.25),0,Math.PI*2); ctx.stroke(); }
      if(p.type==='loot'){ ctx.fillStyle='#ffd166'; ctx.font='900 16px Segoe UI'; ctx.fillText(p.text,x,y); }
      ctx.restore(); }
  }
  function ingestParticles(parts){ for(const p of parts){ if(p.type==='dmg' && !p.seen){ app.damageTexts.push({x:p.x,y:p.y,text:p.text,ttl:p.ttl||.8,vx:p.vx||0,vy:p.vy||-50,kind:'dmg'}); } } }
  function drawUIState(){ if(!app.state)return; $('#roomTitle').textContent=`${app.currentRoom?.name||'Sala'} · ${app.currentRoom?.code||''}`; $('#waveTag').textContent=`Oleada ${app.state.wave} · ${app.state.enemies.length} enemigos`; const feed=$('#eventFeed'); feed.innerHTML=(app.state.events||[]).slice(-5).map(e=>`<div class="event ${e.kind}">${esc(e.text)}</div>`).join(''); }
  function updateHUD(){ const p=(app.state?.players||[]).find(x=>x.id===app.profile?.id); if(p){ $('#hpBar').style.width=`${clamp(p.hp/p.maxHp*100,0,100)}%`; $('#enBar').style.width=`${clamp(p.energy/p.maxEnergy*100,0,100)}%`; } }
  function drawMinimap(state){ if(!app.minimap||!state)return; const m=$('#minimap'), c=m.getContext('2d'), w=m.width,h=m.height; c.clearRect(0,0,w,h); c.fillStyle='rgba(3,6,14,.78)'; c.fillRect(0,0,w,h); c.strokeStyle='rgba(255,255,255,.2)'; c.strokeRect(1,1,w-2,h-2); for(const e of state.enemies){ c.fillStyle='#ff5470'; c.fillRect(e.x/state.width*w-1,e.y/state.height*h-1,3,3); } if(state.boss){ c.fillStyle='#ffd166'; c.beginPath(); c.arc(state.boss.x/state.width*w,state.boss.y/state.height*h,4,0,Math.PI*2); c.fill(); } for(const p of state.players){ c.fillStyle=p.id===app.profile.id?'#55e7ff':'#7cffb2'; c.beginPath(); c.arc(p.x/state.width*w,p.y/state.height*h,3,0,Math.PI*2); c.fill(); } }
  function smoothList(list,map,alpha=.18){ const out=[]; for(const obj of list){ let s=map.get(obj.id); if(!s){ s={...obj}; map.set(obj.id,s); } else { for(const k of ['x','y','hp','energy']) if(obj[k]!=null) s[k]= app.settings.smooth?lerp(s[k],obj[k],alpha):obj[k]; Object.assign(s,{...obj,x:s.x,y:s.y,hp:s.hp,energy:s.energy}); } out.push(s); } for(const id of [...map.keys()]) if(!list.some(o=>o.id===id)) map.delete(id); return out; }
  function renderGame(t){
    requestAnimationFrame(renderGame); const start=now(); app.dt=Math.min(.033,(start-(app.lastFrame||start))/1000); app.lastFrame=start; if(start-(app.lastFpsTime||0)>500){ app.fps=Math.round(1/(app.dt||.016)); app.lastFpsTime=start; $('#fpsTag').textContent=`${app.fps} FPS`; }
    sendInput(); if(!$('#game').classList.contains('active')) return;
    const state=app.state; if(!state){ ctx.fillStyle='#060814'; ctx.fillRect(0,0,W,H); ctx.fillStyle='#eaf2ff'; ctx.font='900 22px Segoe UI'; ctx.fillText('Esperando sala... Tocá Iniciar para comenzar.',40,120); return; }
    const me=(state.players||[]).find(p=>p.id===app.profile.id) || state.players[0]; if(me){ app.camera.tx=clamp(me.x-W/2,0,state.width-W); app.camera.ty=clamp(me.y-H/2,0,state.height-H); app.camera.x=lerp(app.camera.x,app.camera.tx,.11); app.camera.y=lerp(app.camera.y,app.camera.ty,.11); }
    drawWorldBackground(state); drawDecor();
    const players=smoothList(state.players,app.smoothPlayers,.25), enemies=smoothList(state.enemies,app.smoothEnemies,.22); const entities=[...enemies.map(e=>({kind:'enemy',...e})), ...(state.drops||[]).map(d=>({kind:'drop',...d})), ...players.map(p=>({kind:'player',...p})), ...(state.boss?[{kind:'boss',...state.boss}]:[])].sort((a,b)=>a.y-b.y);
    for(const ent of entities){ if(ent.kind==='enemy')drawEnemy(ent); else if(ent.kind==='drop')drawDrop(ent); else if(ent.kind==='boss')drawBoss(ent); else { const x=ent.x-app.camera.x,y=ent.y-app.camera.y; if(x<-160||y<-220||x>W+160||y>H+160)continue; drawDetailedCharacter(ctx,ent.character,x,y,0.8,t/1000,{dir:ent.dir||1,moving:ent.moving,angle:ent.angle}); ctx.fillStyle='rgba(0,0,0,.55)'; roundRect(x-34,y-118,68,8,4,true); ctx.fillStyle=ent.id===app.profile.id?'#55e7ff':'#7cffb2'; roundRect(x-34,y-118,68*(ent.hp/ent.maxHp),8,4,true); ctx.fillStyle='#fff'; ctx.font='900 13px Segoe UI'; ctx.textAlign='center'; ctx.fillText(ent.username,x,y-126); } }
    drawParticles(state); drawUIState(); drawMinimap(state);
    const elapsed=now()-start; // soft frame limiter for very low settings happens naturally through canvas workload
  }

  function loopPreviews(t){ requestAnimationFrame(loopPreviews); const auth=$('#authPreview'), character=$('#characterPreview'); if(auth){ const c=auth.getContext('2d'); c.clearRect(0,0,auth.width,auth.height); c.save(); c.translate(auth.width/2,auth.height*.77); drawDetailedCharacter(c,getAuthCharacter(),0,0,1.62,t/1000,{moving:true,dir:1,angle:.1}); c.restore(); }
    if(character && app.profile){ const c=character.getContext('2d'); c.clearRect(0,0,character.width,character.height); c.save(); const g=c.createRadialGradient(310,310,10,310,310,300); g.addColorStop(0,'rgba(85,231,255,.12)'); g.addColorStop(1,'rgba(0,0,0,0)'); c.fillStyle=g; c.fillRect(0,0,620,620); c.translate(310,450); drawDetailedCharacter(c,getEditorCharacter(),0,0,1.8,t/1000,{moving:true,dir:1,angle:.05}); c.restore(); }
  }

  loadAssets(); requestAnimationFrame(loopPreviews); requestAnimationFrame(renderGame); setTimeout(resizeCanvas,100);
})();
