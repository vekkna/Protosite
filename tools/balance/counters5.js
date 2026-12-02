#!/usr/bin/env node
/*
 * Class-level counter tests: does an army with more of class A beat armies with more of class B, beyond the units' main
 * effects? Logistic regression with unit main effects plus I(A>B) = nA(p1)*nB(p2) - nA(p2)*nB(p1).
 *   node tools/balance/counters5.js runs5 <tag>[,tag2]
 * beta*25 = win-rate points per extra (A on my side x B on theirs) pair. The classes below are hard-coded unit lists:
 * edit them when the roster changes (names not in the data are ignored).
 */
const fs=require('fs'),path=require('path');
const [dir,tag]=process.argv.slice(2);
const games=tag.split(',').flatMap(t=>fs.readdirSync(dir).filter(f=>f.startsWith(t+'-')&&f.endsWith('.json')).flatMap(f=>{try{return JSON.parse(fs.readFileSync(path.join(dir,f)))}catch(e){return[]}})).filter(g=>g.winner);
const names=[...new Set(games.flatMap(g=>g.units.map(u=>u.name)))].sort();
const C={
 shooters:['Archers','Crossbows','Longbowmen','Mounted Archers','Volley Gun','Bombard','War Wagon'],
 bows:['Archers','Longbowmen','Mounted Archers'],
 foot:['Infantry','Spears','Halberds','Heavy Infantry','Pike Phalanx','Fanatics','Light Infantry'],
 cav:['Cavalry','Heavy Cavalry','Lancers','Light Cavalry','Chariots'],
 AP:['Halberds','Lancers','Fanatics','Crossbows','Bombard','War Wagon'],
 APmelee:['Halberds','Lancers','Fanatics'],
 highDef:['Infantry','Spears','Heavy Infantry','Heavy Cavalry','Pike Phalanx','War Wagon'],
 // Designer's two triangles (2026-12-02 roster): fast > missile > foot > fast; AP > high Def > normal Def > AP.
 // Heavies are exempt from the first (Drill 0 is their price); "H" variants add them back in.
 fast:['Cavalry','Lancers','Light Cavalry'],
 fastH:['Cavalry','Lancers','Light Cavalry','Heavy Cavalry'],
 missile:['Archers','Crossbows','Mounted Archers','Blunderbusses','Bombard','Volley Gun','War Wagon'],
 foot2:['Infantry','Spears','Halberds','Light Infantry','Fanatics'],
 foot2H:['Infantry','Spears','Halberds','Light Infantry','Fanatics','Heavy Infantry'],
 AP2:['Crossbows','Halberds','Lancers','Fanatics','Bombard','Volley Gun','War Wagon'],
 highDef2:['Infantry','Spears','Halberds','Heavy Infantry','Heavy Cavalry','War Wagon'],
 normalDef:['Cavalry','Archers','Light Infantry','Light Cavalry','Mounted Archers','Blunderbusses'],
 ...Object.fromEntries(['Archers','Infantry','Cavalry','Halberds','Spears','Heavy Infantry','Longbowmen','Light Cavalry','Lancers','Pike Phalanx','Crossbows','Mounted Archers','Blunderbusses','Volley Gun','Bombard','War Wagon','Fanatics','Heavy Cavalry','Light Infantry'].map(n=>[n,[n]])),
};
const sets=[['shooters','foot'],['cav','shooters'],['foot','cav'],['AP','highDef']];
const alt=[['CYCLE','x'],['shooters','foot'],['cav','shooters'],['foot','cav'],['AP','highDef'],['Archers','Spears'],['Archers','Heavy Infantry'],['Longbowmen','foot'],['Light Cavalry','shooters'],['Lancers','shooters'],['Spears','cav'],['Pike Phalanx','cav'],['Halberds','highDef'],['Crossbows','highDef'],['Lancers','highDef'],['Cavalry','missile'],['Lancers','missile'],['Light Cavalry','missile'],['Heavy Cavalry','missile'],['missile','Infantry'],['missile','Spears'],['missile','Halberds'],['missile','Heavy Infantry'],['Archers','foot2'],['Crossbows','foot2'],['Mounted Archers','foot2'],['Volley Gun','foot2'],['Bombard','foot2'],['Infantry','fast'],['Spears','fast'],['Halberds','fast'],['Halberds','highDef2'],['Lancers','highDef2'],['Crossbows','highDef2'],['Bombard','highDef2'],['Volley Gun','highDef2'],['Fanatics','highDef2'],['War Wagon','highDef2'],['highDef2','normalDef'],['normalDef','AP2']];
function run(pairs){
 const cnt=(g,s,list)=>g.units.filter(u=>u.owner===s&&list.includes(u.name)).length;
 const rows=games.map(g=>{const per=s=>names.map(n=>g.units.filter(u=>u.name===n&&u.owner===s).length);const a=per('p1'),b=per('p2');
  const one=([A,B])=>cnt(g,'p1',C[A])*cnt(g,'p2',C[B])-cnt(g,'p2',C[A])*cnt(g,'p1',C[B]);const inter=pairs.map(pr=>pr[0]==='CYCLE'?one(['shooters','foot'])+one(['cav','shooters'])+one(['foot','cav']):one(pr));
  return{x:[...a.map((v,i)=>v-b[i]),...inter],y:g.winner==='p1'?1:0};});
 const K=names.length+pairs.length;let w=Array(K+1).fill(0),H;
 for(let it=0;it<30;it++){const g=Array(K+1).fill(0);H=Array.from({length:K+1},()=>Array(K+1).fill(0));
  for(const{x,y}of rows){const xi=[1,...x];const z=xi.reduce((s,v,j)=>s+v*w[j],0),p=1/(1+Math.exp(-z));for(let a=0;a<=K;a++){if(!xi[a])continue;g[a]+=(y-p)*xi[a];for(let b=0;b<=K;b++)if(xi[b])H[a][b]+=p*(1-p)*xi[a]*xi[b];}}
  for(let a=1;a<=names.length;a++){g[a]-=w[a];H[a][a]+=1;}
  const n=K+1,M=H.map((r,i)=>[...r,g[i],...Array.from({length:n},(_,j)=>+(i===j))]);
  for(let c=0;c<n;c++){let pv=c;for(let r=c+1;r<n;r++)if(Math.abs(M[r][c])>Math.abs(M[pv][c]))pv=r;[M[c],M[pv]]=[M[pv],M[c]];const d=M[c][c];for(let k=0;k<M[c].length;k++)M[c][k]/=d;for(let r=0;r<n;r++)if(r!==c){const f=M[r][c];if(f)for(let k=0;k<M[c].length;k++)M[r][k]-=f*M[c][k];}}
  const d=M.map(r=>r[n]);w=w.map((v,i)=>v+d[i]);var inv=M.map(r=>r.slice(n+1));if(Math.max(...d.map(Math.abs))<1e-9)break;}
 pairs.forEach(([A,B],i)=>{const j=names.length+1+i,b=w[j],se=Math.sqrt(inv[j][j]);const xs=rows.map(r=>r.x[names.length+i]),m=xs.reduce((a,c)=>a+c,0)/xs.length,sd=Math.sqrt(xs.reduce((a,c)=>a+(c-m)**2,0)/xs.length);console.log(`     (term sd ${sd.toFixed(1)} pairs -> a 1-sd matchup is worth ${(b*25*sd).toFixed(1)} pts)`);console.log(`  ${(A+' > '+B).padEnd(24)} ${(b*25).toFixed(2).padStart(6)} pts per pair  (se ${(se*25).toFixed(2)}, z ${(b/se).toFixed(1)})`);});
}
console.log(`${games.length} decided games. Intended counters, fitted together:`);run(sets);
console.log('Triangle 1, fast > missile > foot > fast (heavies exempt), fitted together:');run([['fast','missile'],['missile','foot2'],['foot2','fast']]);
console.log('Triangle 1 with heavies counted in, fitted together:');run([['fastH','missile'],['missile','foot2H'],['foot2H','fastH']]);
console.log('Triangle 2, AP > high Def > normal Def > AP, fitted together:');run([['AP2','highDef2'],['highDef2','normalDef'],['normalDef','AP2']]);
console.log('Narrower versions, each fitted alone:');for(const p of alt)run([p]);
