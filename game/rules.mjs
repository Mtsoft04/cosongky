import { variants } from './variants/catalog.mjs'

export const games = Object.freeze({
  song: { name: 'Song Kỳ', symbol: '帥', detail: 'Cờ tướng đối đầu cờ vua' },
  sb: { name: 'Song Kỳ cân bằng', symbol: '俥', detail: 'Thế cờ cân bằng cho hai hệ quân' },
  xq: { name: 'Cờ tướng', symbol: '將', detail: 'Đấu cờ tướng trên bàn 9 × 10' },
  up: { name: 'Cờ úp', symbol: '暗', detail: 'Lật quân sau nước đi đầu tiên' },
  ch: { name: 'Cờ vua', symbol: '♞', detail: 'Đấu cờ vua trên bàn 8 × 8' },
  ...variants
})

export const sideName = { r: 'Đỏ', b: 'Lam' }
export const otherSide = side => side === 'r' ? 'b' : 'r'
const D4=[[1,0],[-1,0],[0,1],[0,-1]],DG=[[1,1],[1,-1],[-1,1],[-1,-1]],D8=D4.concat(DG);
export const X = i => i % 9, Y = i => Math.floor(i / 9)
export const square = i => 'ABCDEFGHI'[X(i)] + (Y(i) + 1)

export function createRules(mode) {
  const NX = mode === 'ch' ? 8 : 9
  const NY = mode === 'ch' ? 8 : 10
  const ok = (x, y) => x >= 0 && x < NX && y >= 0 && y < NY

  function initialBoard(random = Math.random) {
    const bd=Array(90).fill(null);
    const P=(s,x,y,sy,t)=>bd[(s=='r'?y:NY-1-y)*9+x]=s+sy+t;
    const XQ=s=>{'rneagaenr'.split('').forEach((t,i)=>P(s,i,0,'x',t));P(s,1,2,'x','c');P(s,7,2,'x','c');[0,2,4,6,8].forEach(x=>P(s,x,3,'x','p'))};
    const CH=s=>'RNBQKBNR'.split('').forEach((t,i)=>{P(s,i,0,'c',t);P(s,i,1,'c','P')});
    if(mode=='song'||mode=='sb'){XQ('r');const sb=mode=='sb';'RNBQKBNR'.split('').forEach((t,i)=>{const x=i<4?i:i+1;if(!(sb&&t=='Q'))P('b',x,0,'c',t);if(!(sb&&(x==1||x==7)))P('b',x,1,'c','P')});if(sb)P('r',4,2,'x','r')}
    else if(mode=='xq'||mode=='up'){XQ('r');XQ('b');if(mode=='up'){const ix=[];bd.forEach((p,i)=>{if(p&&p[2]!='g')ix.push(i)});const pl=ix.map(i=>bd[i][2]);for(let i=pl.length-1;i>0;i--){const j=random()*(i+1)|0;[pl[i],pl[j]]=[pl[j],pl[i]]}ix.forEach((i,k)=>{bd[i]+=pl[k]})}}
    else{CH('r');CH('b')}
    return bd
  }

  function gen(b,i){
    const p=b[i],s=p[0],sy=p[1],t=p[2],x=X(i),y=Y(i),d=s=='r'?1:-1,out=[];
    const add=(nx,ny)=>{if(ok(nx,ny)){const q=b[ny*9+nx];if(!q||q[0]!=s)out.push(ny*9+nx)}};
    const slide=ds=>{for(const[a,c]of ds){let nx=x+a,ny=y+c;while(ok(nx,ny)){const q=b[ny*9+nx];if(q){if(q[0]!=s)out.push(ny*9+nx);break}out.push(ny*9+nx);nx+=a;ny+=c}}};
    const pal=(nx,ny)=>nx>=3&&nx<=5&&(s=='r'?ny>=0&&ny<=2:ny>=7&&ny<=9);
    if(sy=='c'){
      if(t=='K')D8.forEach(([a,c])=>add(x+a,y+c));
      else if(t=='Q')slide(D8);
      else if(t=='R')slide(D4);
      else if(t=='B')slide(DG);
      else if(t=='N')[[1,2],[2,1],[-1,2],[-2,1],[1,-2],[2,-1],[-1,-2],[-2,-1]].forEach(([a,c])=>add(x+a,y+c));
      else{
        const ny=y+d;
        if(ok(x,ny)&&!b[ny*9+x]){out.push(ny*9+x);if(y==(s=='r'?1:NY-2)&&!b[(y+2*d)*9+x])out.push((y+2*d)*9+x)}
        [-1,1].forEach(a=>{const nx=x+a;if(ok(nx,ny)){const q=b[ny*9+nx];if(q&&q[0]!=s)out.push(ny*9+nx)}});
      }
    }else{
      if(t=='g')D4.forEach(([a,c])=>{if(pal(x+a,y+c))add(x+a,y+c)});
      else if(t=='a')DG.forEach(([a,c])=>{if(pal(x+a,y+c))add(x+a,y+c)});
      else if(t=='e')DG.forEach(([a,c])=>{const nx=x+2*a,ny=y+2*c;if(ok(nx,ny)&&!b[(y+c)*9+x+a]&&(s=='r'?ny<=4:ny>=5))add(nx,ny)});
      else if(t=='r')slide(D4);
      else if(t=='n')D4.forEach(([a,c])=>{const lx=x+a,ly=y+c;if(ok(lx,ly)&&!b[ly*9+lx]){if(a){add(x+2*a,y+1);add(x+2*a,y-1)}else{add(x+1,y+2*c);add(x-1,y+2*c)}}});
      else if(t=='c'){
        for(const[a,c]of D4){let nx=x+a,ny=y+c,scr=false;
          while(ok(nx,ny)){const q=b[ny*9+nx];
            if(!scr){if(q)scr=true;else out.push(ny*9+nx)}
            else if(q){if(q[0]!=s)out.push(ny*9+nx);break}
            nx+=a;ny+=c}}
      }else{
        add(x,y+d);
        if(s=='r'?y>=5:y<=4){add(x+1,y);add(x-1,y)}
      }
    }
    return out;
  }

  // bit 1: vua bị tấn công, bit 2: tướng bị tấn công (kể cả hai tướng đối mặt)
  function thr(b,s){
    const o=s=='r'?'b':'r',k=b.indexOf(s+'cK'),g=b.indexOf(s+'xg');let r=0;
    for(let i=0;i<90;i++){const p=b[i];if(p&&p[0]==o){const m=gen(b,i);if(k>=0&&m.includes(k))r|=1;if(g>=0&&m.includes(g))r|=2}}
    const og=b.indexOf(o+'xg');
    if(g>=0&&og>=0&&X(g)==X(og)){let c=1;for(let y=Math.min(Y(g),Y(og))+1;y<Math.max(Y(g),Y(og));y++)if(b[y*9+X(g)])c=0;if(c)r|=2}
    return r;
  }


  function legal(board, from) {
    const piece = board[from]
    if (!piece) return []
    return gen(board, from).filter(to => {
      const next = board.slice()
      next[to] = piece
      next[from] = null
      return !thr(next, piece[0])
    })
  }

  function needsPromotion(piece, to) {
    return piece?.[1] === 'c' && piece[2] === 'P'
      && Y(to) === (piece[0] === 'r' ? NY - 1 : 0)
  }

  function outcome(board, turn, positionCount) {
    const winner = otherSide(turn)
    const win = (reason, text) => ({ winner, reason, label: sideName[winner] + ' thắng: ' + text })
    const draw = (reason, text) => ({ winner: 'draw', reason, label: 'Hòa: ' + text })
    if (!board.includes(turn + 'cK') && !board.includes(turn + 'xg')) {
      return win('king_capture', 'đã bắt vua hoặc tướng.')
    }
    const any = board.some((piece, from) => piece?.[0] === turn && legal(board, from).length)
    if (!any) {
      const check = thr(board, turn)
      if (check) return win('checkmate', check & 1 ? 'chiếu hết vua.' : 'bắt tướng.')
      if (mode === 'xq' || mode === 'up') return win('stalemate', 'đối phương hết nước đi.')
      return draw('stalemate', 'bên đến lượt hết nước đi hợp lệ mà không bị chiếu.')
    }
    return positionCount >= 3 ? draw('threefold_repetition', 'thế cờ lặp lại ba lần.') : null
  }

  const LV=[{},{d:1,z:70},{d:2,z:25},{d:3,z:6},{d:4,ms:2500},{d:8,ms:3000}];
  const VC={K:20000,Q:900,R:500,B:330,N:320,P:100},VX={g:20000,a:120,e:120,n:270,r:600,c:285,p:70};
  const val=p=>p.length>3?250:p[1]=='c'?VC[p[2]]:VX[p[2]];
  const mv=(p,t)=>p[1]=='c'&&p[2]=='P'&&Y(t)==(p[0]=='r'?NY-1:0)?p[0]+'cQ':p;
  function ev(b,s){let v=0;for(let i=0;i<90;i++){const p=b[i];if(!p)continue;let q=val(p);
    if(p.length==3){if(p[1]=='c'&&p[2]=='P')q+=6*(p[0]=='r'?Y(i):NY-1-Y(i));else if(p[2]=='p')q+=(p[0]=='r'?Y(i)>=5:Y(i)<=4)?60:0}
    v+=p[0]==s?q:-q}return v}
  let nodes,tEnd,abort;
  function nm(b,s,d,a,be){
    if(abort)return 0;
    if(++nodes%512==0&&Date.now()>tEnd){abort=1;return 0}
    if(d==0)return ev(b,s);
    const L=[];
    for(let i=0;i<90;i++){const p=b[i];if(p&&p[0]==s)for(const t of gen(b,i))L.push([i,t,b[t]?val(b[t]):0])}
    L.sort((x,y)=>y[2]-x[2]);
    let best=-1e9;
    for(const[f,t,cv]of L){
      if(cv>=20000)return 19000+d;
      const p=b[f],c=b[t];b[t]=mv(p,t);b[f]=null;
      const v=-nm(b,s=='r'?'b':'r',d-1,-be,-a);
      b[f]=p;b[t]=c;
      if(v>best)best=v;if(v>a)a=v;if(a>=be)break;
    }
    return best==-1e9?-19000:best;
  }
  function pick(bd,s,lv){
    const lf = i => legal(bd, i)
    const L=[];for(let i=0;i<90;i++)if(bd[i]&&bd[i][0]==s)lf(i).forEach(t=>L.push([i,t,bd[t]?val(bd[t]):0]));
    if(!L.length)return null;
    const c=LV[lv];
    if(!c.d){const cp=L.filter(m=>m[2]),po=cp.length&&Math.random()<.5?cp:L;return po[Math.random()*po.length|0]}
    const o=s=='r'?'b':'r';tEnd=Date.now()+(c.ms||1500);abort=0;nodes=0;
    let Q=L.sort((a,b)=>b[2]-a[2]),best=Q[0];
    for(let d=1;d<=c.d;d++){
      const cur=[];let bs=-1e9,bm=null;
      for(const m of Q){
        const f=m[0],t=m[1],p=bd[f],cp=bd[t];bd[t]=mv(p,t);bd[f]=null;
        const v=-nm(bd,o,d-1,-1e9,c.z?1e9:-bs);
        bd[f]=p;bd[t]=cp;
        if(abort)break;
        const w=v+(c.z?(Math.random()-.5)*2*c.z:0);cur.push([m,w]);if(w>bs){bs=w;bm=m}
      }
      if(abort){if(d==1&&bm)best=bm;break}
      best=bm;Q=cur.sort((a,b)=>b[1]-a[1]).map(x=>x[0]);
    }
    return best;
  }

  const result = (board, turn, positionCount) => outcome(board, turn, positionCount)?.label ?? null
  return { NX, NY, initialBoard, legal, threat: thr, needsPromotion, outcome, result, pick, evaluate: ev }
}
