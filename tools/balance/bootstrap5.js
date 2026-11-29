#!/usr/bin/env node
/*
 * Seed-cluster bootstrap of the lift table (checks the SEs analyse5.js prints).
 *   node tools/balance/bootstrap5.js runs5 <tag> [B=60]   (B = resamples; 300-500 for a report, about 1 s each per 1000 games)
 * Prints each unit's lift and its bootstrap SE.
 */
const fs=require('fs'),path=require('path');
const [dir,tag,B='60']=process.argv.slice(2);
const games=fs.readdirSync(dir).filter(f=>f.startsWith(tag+'-')&&f.endsWith('.json')).flatMap(f=>JSON.parse(fs.readFileSync(path.join(dir,f)))).filter(g=>g.winner);
const names=[...new Set(games.flatMap(g=>g.units.map(u=>u.name)))].sort();
const rowOf=g=>{const c=s=>names.map(n=>g.units.filter(u=>u.name===n&&u.owner===s).length);const a=c('p1'),b=c('p2');return{x:a.map((v,i)=>v-b[i]),y:g.winner==='p1'?1:0,f:a.map((v,i)=>v+b[i])};};
function fit(rows){const K=names.length;let w=Array(K+1).fill(0);for(let it=0;it<25;it++){const g=Array(K+1).fill(0),H=Array.from({length:K+1},()=>Array(K+1).fill(0));for(const{x,y}of rows){const xi=[1,...x];const z=xi.reduce((s,v,j)=>s+v*w[j],0),p=1/(1+Math.exp(-z));for(let a=0;a<=K;a++){if(!xi[a])continue;g[a]+=(y-p)*xi[a];for(let b=0;b<=K;b++)if(xi[b])H[a][b]+=p*(1-p)*xi[a]*xi[b];}}for(let a=1;a<=K;a++){g[a]-=w[a];H[a][a]+=1;}const n=K+1,M=H.map((r,i)=>[...r,g[i]]);for(let c=0;c<n;c++){let pv=c;for(let r=c+1;r<n;r++)if(Math.abs(M[r][c])>Math.abs(M[pv][c]))pv=r;[M[c],M[pv]]=[M[pv],M[c]];const d=M[c][c];for(let k=0;k<=n;k++)M[c][k]/=d;for(let r=0;r<n;r++)if(r!==c){const f=M[r][c];if(f)for(let k=0;k<=n;k++)M[r][k]-=f*M[c][k];}}w=w.map((v,i)=>v+M[i][n]);}
 const F=names.map((_,i)=>rows.reduce((s,r)=>s+r.f[i],0)),T=F.reduce((a,b)=>a+b,0),cen=names.reduce((s,_,i)=>s+w[i+1]*F[i],0)/T;return names.map((_,i)=>(w[i+1]-cen)*25);}
const bySeed={};for(const g of games)(bySeed[g.seed]||=[]).push(rowOf(g));const seeds=Object.keys(bySeed);
const base=fit(seeds.flatMap(s=>bySeed[s]));let rnd=12345;const r=()=>{rnd=(rnd*1103515245+12345)%2147483648;return rnd/2147483648;};
const draws=[];for(let b=0;b<+B;b++){const rows=[];for(let i=0;i<seeds.length;i++)rows.push(...bySeed[seeds[Math.floor(r()*seeds.length)]]);draws.push(fit(rows));}
names.map((n,i)=>{const l=draws.map(d=>d[i]),m=l.reduce((a,b)=>a+b,0)/l.length,sd=Math.sqrt(l.reduce((a,b)=>a+(b-m)**2,0)/(l.length-1));return[n,base[i],sd];}).sort((a,b)=>b[1]-a[1]).forEach(([n,b,sd])=>console.log(n.padEnd(16),b.toFixed(1).padStart(6),'boot se',sd.toFixed(1)));
