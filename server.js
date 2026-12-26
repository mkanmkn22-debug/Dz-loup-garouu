const express=require('express'),fs=require('fs'),crypto=require('crypto');
const app=express(),http=require('http').createServer(app),io=require('socket.io')(http,{maxHttpBufferSize:1e5});
const MAX=+process.env.MAX_PLAYERS||300;
app.get('/manifest.json',(q,res)=>res.json({name:'DZ Loup Garou',short_name:'Loup DZ',start_url:'/',display:'standalone',orientation:'portrait',background_color:'#070b1f',theme_color:'#070b1f',icons:[{src:'/icon.svg',sizes:'any',type:'image/svg+xml'}]}));
app.get('/icon.svg',(q,res)=>res.type('svg').send('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#14213d"/><text x="50" y="68" font-size="54" text-anchor="middle">🐺</text></svg>'));
app.get('/ice',(q,res)=>{const ice=[{urls:'stun:stun.l.google.com:19302'}],e=process.env;
  if(e.TURN_URL)ice.push({urls:e.TURN_URL.split(','),username:e.TURN_USER,credential:e.TURN_PASS});res.json(ice)});
app.get('/',(q,res)=>res.sendFile(__dirname+'/index.html'));
let coins={};try{coins=JSON.parse(fs.readFileSync('coins.json'))}catch{}
let saving;const save=()=>{saving=saving||setTimeout(()=>{saving=null;
  fs.writeFile('coins.json',JSON.stringify(coins),()=>{});fs.writeFile('stats.json',JSON.stringify(stats),()=>{})},2000)};
let stats={};try{stats=JSON.parse(fs.readFileSync('stats.json'))}catch{}
const rooms={},COST=50,T={night:60,discuss:60,speech:60,vote:45};
const AR={wolf:'الذيب',seer:'الشوّافة',guard:'العسّاس',villager:'ولد الدشرة',hunter:'الصيّاد'};
const list=r=>Object.values(r.players),alive=r=>list(r).filter(p=>p.alive);
const say=(r,m)=>r.log.push(m);
function canSend(r,a,b){ // هل يسمع b صوت a؟
  if(r.phase==='lobby'||r.phase==='end')return true;
  if(!a.alive)return false;
  if(r.phase==='night')return a.role==='wolf'&&b.role==='wolf'&&b.alive;
  if(r.phase==='discuss')return true;
  return r.phase==='speech'&&r.speaker===a.id;
}
function push(r){
  const over=r.phase==='end';
  for(const me of list(r)){
    const sendTo=list(r).filter(p=>p!==me&&canSend(r,me,p)).map(p=>p.id);
    io.to(me.id).emit('state',{code:r.code,phase:r.phase,left:Math.max(0,r.until-Date.now()),total:(T[r.phase]||0)*1000,speaker:r.speaker,host:r.host,
      log:r.log.slice(-8),coins:coins[me.token]||0,cost:COST,sendTo,
      me:{id:me.id,role:AR[me.role],wolf:me.role==='wolf',seer:me.role==='seer',guard:me.role==='guard',hunter:me.role==='hunter',alive:me.alive,
        acted:me.target!=null,info:me.info,stats:stats[me.token]||{g:0,w:0},canReveal:!me.alive&&me.byWolves&&!me.revealed&&!over},
      players:list(r).map(p=>({id:p.id,name:p.name,alive:p.alive,votes:r.phase==='vote'||(r.phase==='night'&&me.role==='wolf')?alive(r).filter(x=>x.target===p.id&&(r.phase==='vote'||x.role==='wolf')).length:0,
        role:over||(p.role==='wolf'&&(me.role==='wolf'||me.revealed))?AR[p.role]:''}))});
  }
}
function go(r,phase,sec){
  clearTimeout(r.timer);r.phase=phase;r.until=Date.now()+sec*1000;
  list(r).forEach(p=>p.target=null);
  if(sec)r.timer=setTimeout(()=>next(r),sec*1000);
  push(r);
}
function start(r){
  const ps=list(r).sort(()=>crypto.randomInt(3)-1),w=Math.max(1,Math.floor(ps.length/4));
  for(let i=ps.length-1;i>0;i--){const j=crypto.randomInt(i+1);[ps[i],ps[j]]=[ps[j],ps[i]]}
  ps.forEach((p,i)=>Object.assign(p,{role:i<w?'wolf':i===w?'seer':i===w+1?'guard':i===w+2&&ps.length>=6?'hunter':'villager',alive:true,byWolves:false,revealed:false,info:'',mark:null,last:null}));
  r.log=['بدأت اللعبة. عدد الذئاب: '+w];night(r);
}
function night(r){say(r,'حلّ الليل، القرية تنام والذئاب تستيقظ.');r.speaker=null;go(r,'night',T.night)}
function top(votes){const c={};votes.filter(Boolean).forEach(v=>c[v]=(c[v]||0)+1);
  const s=Object.entries(c).sort((a,b)=>b[1]-a[1]);return s.length&&(!s[1]||s[0][1]>s[1][1])?s[0][0]:null}
function hunt(r){
  for(const h of list(r)){const t=r.players[h.mark];
    if(h.role==='hunter'&&!h.alive&&t?.alive){t.alive=false;h.mark=null;say(r,'الصيّاد دّا معاه '+t.name)}}
}
function ended(r){
  hunt(r);
  const w=alive(r).filter(p=>p.role==='wolf').length,v=alive(r).length-w;
  if(w&&w<v)return false;
  say(r,w?'فازت الذئاب!':'فازت القرية!');
  list(r).forEach(p=>coins[p.token]=(coins[p.token]||0)+10+((p.role==='wolf')===!!w?20:0));
  list(r).forEach(p=>{const t=stats[p.token]=stats[p.token]||{g:0,w:0};t.g++;if((p.role==='wolf')===!!w)t.w++});
  save();go(r,'end',20);return true;
}
function toLobby(r){
  list(r).forEach(p=>Object.assign(p,{alive:true,role:null,info:'',revealed:false,byWolves:false,mark:null,last:null}));
  r.speaker=null;r.log=['تقدرو تزيدو لاعبين وتعاودو تلعبو'];go(r,'lobby',0);
}
function next(r){
  if(r.phase==='end')return toLobby(r);
  if(r.phase==='night'){
    const a=alive(r),picks=a.filter(p=>p.role==='wolf').map(p=>p.target).filter(Boolean),
      n=x=>picks.filter(y=>y===x).length,best=picks.filter(x=>n(x)===Math.max(...picks.map(n))),
      v=best.length?best[crypto.randomInt(best.length)]:null;
    const guard=a.find(p=>p.role==='guard'),saved=guard?.target;if(guard)guard.last=saved;
    const dead=r.players[v];
    if(dead&&v!==saved){dead.alive=false;dead.byWolves=true;say(r,'طلع الصباح: الذئاب قتلت '+dead.name)}
    else say(r,'طلع الصباح: لم يمت أحد.');
    if(!ended(r)){say(r,'النقاش مفتوح لمدة دقيقة.');go(r,'discuss',T.discuss)}
  }else if(r.phase==='discuss'){r.queue=alive(r).map(p=>p.id);speech(r)}
  else if(r.phase==='speech')speech(r);
  else if(r.phase==='vote'){
    const out=r.players[top(alive(r).map(p=>p.target))];
    if(out){out.alive=false;say(r,'القرية أعدمت '+out.name)}else say(r,'تعادل، لم يُعدم أحد.');
    if(!ended(r))night(r);
  }
}
function speech(r){
  let id;while((id=r.queue.shift())&&!r.players[id]?.alive);
  if(!id){r.speaker=null;say(r,'حان وقت التصويت.');return go(r,'vote',T.vote)}
  r.speaker=id;say(r,'دور '+r.players[id].name+' للرأي والدفاع.');go(r,'speech',T.speech);
}
io.on('connection',s=>{
  let r,me;
  s.on('join',d=>{
    if(me||!d||![d.name,d.code,d.token].every(x=>typeof x==='string'))return;
    const name=String(d.name||'').trim().slice(0,16),code0=String(d.code||'').trim().toUpperCase().slice(0,8),token=String(d.token||'').slice(0,64);
    let code=code0;
    if(d.mode==='quick')code=Object.values(rooms).find(x=>x.pub&&x.phase==='lobby'&&list(x).length<20)?.code;
    const fresh=d.mode==='create'||(d.mode==='quick'&&!code);
    if(fresh)do code=crypto.randomBytes(3).toString('hex').toUpperCase();while(rooms['r:'+code]);
    if(!name||!code||!token)return s.emit('err','اكتب اسمك ورمز الغرفة');
    const k='r:'+code;
    if(io.engine.clientsCount>MAX&&!rooms[k]?.players)return s.emit('err','السيرفر عامر دروك، عاود من بعد');
    r=rooms[k]||(rooms[k]={code,players:{},phase:'lobby',until:0,log:[],host:s.id,pub:d.mode==='quick'});
    if(r.phase==='end')toLobby(r);
    const old=list(r).find(p=>p.off&&p.token===token);
    if(old){
      const o=old.id;clearTimeout(old.timer);old.off=false;delete r.players[o];
      s.emit('peers',list(r).filter(p=>!p.off).map(p=>p.id));
      old.id=s.id;r.players[s.id]=me=old;
      list(r).forEach(p=>{if(p.target===o)p.target=s.id;if(p.mark===o)p.mark=s.id;if(p.last===o)p.last=s.id});
      if(r.speaker===o)r.speaker=s.id;if(r.host===o)r.host=s.id;
      if(r.queue)r.queue=r.queue.map(x=>x===o?s.id:x);
      return push(r);
    }
    if(r.phase!=='lobby')return s.emit('err','اللعبة جارية في هذه الغرفة');
    if(list(r).length>=20)return s.emit('err','الغرفة ممتلئة (20 لاعبًا)');
    s.emit('peers',list(r).map(p=>p.id));
    me=r.players[s.id]={id:s.id,name,token,alive:true,info:''};push(r);
  });
  s.on('leave',()=>{if(!me)return;s.broadcast.emit('left',s.id);const p=me;me=null;remove(r,p)});
  s.on('signal',d=>{if(me&&d&&r.players[d.to])io.to(d.to).emit('signal',{from:s.id,data:d.data})});
  s.on('start',()=>{if(me&&r.host===s.id&&['lobby','end'].includes(r.phase)&&list(r).length>=5)start(r)});
  s.on('act',id=>{
    const t=me&&r.players[id];if(!t||!me.alive||!t.alive||me.target)return;
    if(r.phase==='vote'){if(t===me)return;me.target=id;if(alive(r).every(p=>p.target))return next(r)}
    else if(r.phase==='night'){
      if(me.role==='villager'||(me.role==='wolf'&&t.role==='wolf')||((me.role==='seer'||me.role==='hunter')&&t===me))return;
      if(me.role==='hunter'){me.mark=id;me.info='إذا متّ تدّي معاك '+t.name}
      if(me.role==='guard'&&me.last===id)return s.emit('err','ما تقدرش تحمي نفس اللاعب ليلتين');
      me.target=id;if(me.role==='seer')me.info=t.name+(t.role==='wolf'?' ذيب!':' ماشي ذيب.');
      if(alive(r).filter(p=>p.role!=='villager').every(p=>p.target))return next(r);
    }else return;
    push(r);
  });
  let lastReact=0;
  s.on('react',e=>{
    if(!me||!['😂','😱','🤔','👏','🐺'].includes(e)||Date.now()-lastReact<1500||(r.phase!=='lobby'&&r.phase!=='end'&&(!me.alive||r.phase==='night')))return;
    lastReact=Date.now();list(r).forEach(p=>io.to(p.id).emit('react',{id:s.id,e}));
  });
  let lastChat=0;
  s.on('chat',text=>{
    const m=(typeof text==='string'?text:'').trim().slice(0,150);if(!me||!m||Date.now()-lastChat<700)return;
    const to=list(r).filter(p=>p!==me&&canSend(r,me,p));
    const ok=['lobby','end'].includes(r.phase)||(me.alive&&(to.length||r.phase==='discuss'));
    if(!ok)return s.emit('err','ما تقدرش تهدر دروك');
    lastChat=Date.now();[...to,me].forEach(p=>io.to(p.id).emit('chat',{name:me.name,text:m}));
  });
  s.on('done',()=>{if(me&&r.phase==='speech'&&r.speaker===s.id)next(r)});
  s.on('reveal',()=>{
    if(!me||me.alive||!me.byWolves||me.revealed||r.phase==='end')return;
    if((coins[me.token]||0)<COST)return s.emit('err','عملاتك لا تكفي');
    coins[me.token]-=COST;save();me.revealed=true;push(r);
  });
  s.on('disconnect',()=>{
    if(!me||me.id!==s.id)return;s.broadcast.emit('left',s.id);
    if(['lobby','end'].includes(r.phase))return remove(r,me);
    const room=r,p=me;p.off=true;p.timer=setTimeout(()=>remove(room,p),45000);
  });
});
function remove(r,p){
  if(r.players[p.id]!==p)return;const playing=!['lobby','end'].includes(r.phase),id=p.id;
  say(r,'غادر '+p.name);delete r.players[id];
  if(!list(r).length){clearTimeout(r.timer);delete rooms['r:'+r.code];return}
  if(r.host===id)r.host=list(r)[0].id;
  if(playing){if(ended(r))return;if(r.speaker===id)return next(r)}
  push(r);
}
http.listen(process.env.PORT||3000,()=>console.log('http://localhost:'+(process.env.PORT||3000)));
