import { adjacent, diagonal, directions, geometry, label, other, validIndex, win } from './catalog.mjs'

const knights=[[1,2],[2,1],[2,-1],[1,-2],[-1,-2],[-2,-1],[-2,1],[-1,2]]
const letters={K:'Vua',R:'Xe',N:'Mã',B:'Tượng',E:'Tượng',A:'Sĩ',P:'Tốt',S:'Bạc',G:'Vàng',L:'Hương',C:'Pháo',M:'Tướng phụ'}
const multiset = list => Object.fromEntries([...new Set(list)].map(k=>[k,list.filter(p=>p===k).length]))

export function royal(mode,{width,height}){
  const shogi=mode==='shogi', janggi=mode==='janggi', sit=mode==='sittuyin'
  const {x,y,at}=geometry(width,height)
  const forward=side=>side==='r'?-1:1
  const ownRank=(side,i)=>side==='r'?height-1-y(i):y(i)
  const far=(side,i)=>height-1-ownRank(side,i)
  const square=i=>label(i,width)
  const key=(board,turn,hand)=>JSON.stringify([board,turn,...['r','b'].map(side=>Object.entries(hand?.[side]||{}).filter(([,n])=>n).sort())])
  function initial(){
    const board=Array(width*height).fill(null)
    const row=(side,rank,pieces)=>{
      for(const [col,piece] of [...pieces].entries()) if(piece!=='.') board[at(col,side==='r'?height-1-rank:rank)]=side+piece
    }
    const hand={r:{},b:{}}
    for(const side of ['r','b']){
      if(shogi){
        row(side,0,'LNSGKGSNL');row(side,1,side==='r'?'.B.....R.':'.R.....B.')
        row(side,2,'PPPPPPPPP')
      }else if(janggi){
        row(side,0,'RNEA.AENR');row(side,1,'....K....');row(side,2,'.C.....C.');row(side,3,'P.P.P.P.P')
      }else if(sit){
        row(side,2,side==='r'?'PPPP....':'....PPPP')
        row(side,3,side==='r'?'....PPPP':'PPPP....')
        hand[side]=multiset('RRNNSSMK'.split(''))
      }else{
        row(side,0,side==='r'?'RNSKMSNR':'RNSMKSNR');row(side,2,'PPPPPPPP')
      }
    }
    const position=key(board,'r',hand)
    return {board,turn:'r',hand,phase:sit?'deploy':'play',passes:0,count:null,quiet:0,
      traces:shogi?[{position,side:null,check:false}]:[],seen:{[position]:1}}
  }
  function palace(index){
    if(x(index)<3||x(index)>5) return null
    const top=y(index)<3?0:y(index)>6?7:null
    return top===null?null:{top,col:x(index)-3,row:y(index)-top}
  }
  function palaceDiagonal(from,to){
    const a=palace(from),b=palace(to)
    return a&&b&&a.top===b.top&&((a.col===a.row&&b.col===b.row)||(a.col+a.row===2&&b.col+b.row===2))
  }
  function targets(board,from,attack=false){
    const piece=board[from], side=piece[0], k=piece[1], d=forward(side)
    const cx=x(from),cy=y(from), out=[]
    const push=(to,allowed=true)=>{
      if(to>=0&&allowed&&board[to]?.[0]!==side) out.push(to)
    }
    const step=(offsets,test=()=>true)=>{
      for(const [dx,dy] of offsets){
        const to=at(cx+dx,cy+dy)
        if(to>=0&&test(to,dx,dy)) push(to)
      }
    }
    const ray=(offsets,test=()=>true,cannon=false)=>{
      for(const [dx,dy] of offsets){
        let screen=false
        for(let n=1;;n++){
          const to=at(cx+dx*n,cy+dy*n)
          if(to<0||!test(to)) break
          const victim=board[to]
          if(!cannon){
            push(to)
            if(victim) break
          }else if(screen){
            push(to,victim?.[1]!=='C')
            if(victim) break
          }else if(victim){
            if(victim[1]==='C') break
            screen=true
          }
        }
      }
    }
    const gold=[[0,d],[-1,d],[1,d],[-1,0],[1,0],[0,-d]]
    if(shogi){
      if(k==='G'||(piece.endsWith('+')&&!['B','R'].includes(k))) step(gold)
      else if(k==='K') step(adjacent)
      else if(k==='S') step([[0,d],...diagonal])
      else if(k==='N') step([[-1,2*d],[1,2*d]])
      else if(k==='L') ray([[0,d]])
      else if(k==='P') step([[0,d]])
      else if(k==='B'||k==='R'){
        ray(k==='B'?diagonal:directions)
        if(piece.endsWith('+')) step(k==='B'?directions:diagonal)
      }
    }else if(janggi){
      if(k==='K'||k==='A') step(adjacent,(to,dx,dy)=>Boolean(palace(to)&&palace(to).top===(side==='r'?7:0)&&(!dx||!dy||palaceDiagonal(from,to))))
      if(k==='P'){
        step([[0,d],[-1,0],[1,0]])
        step([[-1,d],[1,d]],to=>Boolean(palaceDiagonal(from,to)))
      }
      if(k==='R'||k==='C'){
        ray(directions,()=>true,k==='C');ray(diagonal,to=>Boolean(palaceDiagonal(from,to)),k==='C')
      }
      if(k==='N'||k==='E'){
        for (const [dx,dy] of knights){
          const sx=Math.sign(dx),sy=Math.sign(dy), horizontal=Math.abs(dx)>1
          if(board[at(cx+(horizontal?sx:0),cy+(horizontal?0:sy))]) continue
          if(k==='E'&&board[at(cx+sx*(horizontal?2:1),cy+sy*(horizontal?1:2))]) continue
          push(at(cx+dx+(k==='E'?sx:0),cy+dy+(k==='E'?sy:0)))
        }
      }
    }else{
      if(k==='K') step(adjacent)
      if(k==='R') ray(directions)
      if(k==='N') step(knights)
      if(k==='M') step(diagonal)
      if(k==='S') step([[0,d],...diagonal])
      if(k==='P'){
        if(!attack) step([[0,d]],to=>!board[to])
        step([[-1,d],[1,d]],to=>attack||Boolean(board[to]))
      }
    }
    return out
  }
  function checked(board,side){
    const king=board.indexOf(side+'K')
    return king>=0&&board.some((p,from)=>p?.[0]===other(side)&&targets(board,from,true).includes(king))
  }
  function face(board){
    const a=board.indexOf('rK'),b=board.indexOf('bK')
    if(a<0||b<0||x(a)!==x(b)) return false
    for(let i=b+width;i<a;i+=width) if(board[i]) return false
    return true
  }
  function deployable(state,piece,to){
    return !state.board[to]&&ownRank(state.turn,to)<3&&(piece!=='R'||ownRank(state.turn,to)===0)
  }
  function place(board,action,side){
    const next=board.slice()
    if(action.kind==='move'){
      const moving=board[action.from]
      next[action.from]=null
      next[action.to]=action.promote?(shogi?moving+'+':side+'M'):moving
    }else next[action.to]=side+action.piece
    return next
  }
  function actions(state,checkPawnMate=true){
    const {board,turn:side,hand}=state
    const enemy=other(side), result=[]
    if(state.phase==='deploy'){
      for(const piece of Object.keys(hand[side]).filter(p=>hand[side][p])){
        board.forEach((_,to)=>{if(deployable(state,piece,to)) result.push({kind:'deploy',piece,to})})
      }
      return result
    }
    const add=action=>{
      const next=place(board,action,side)
      if(checked(next,side)) return
      if(sit&&action.promote&&(checked(next,enemy)||targets(next,action.to).some(i=>next[i]?.[0]===enemy))) return
      if(shogi&&checkPawnMate&&action.kind==='drop'&&action.piece==='P'&&checked(next,enemy)
        &&!actions({...state,board:next,turn:enemy},false).length) return
      result.push(action)
    }
    const lonePawn=sit&&board.filter(p=>p===side+'P').length===1
    board.forEach((piece,from)=>{
      if(piece?.[0]!==side) return
      const k=piece[1]
      for(const to of targets(board,from)){
        if(board[to]?.[1]==='K') continue
        const promotable=shogi&&!piece.endsWith('+')&&!['K','G'].includes(k)&&(far(side,from)<3||far(side,to)<3)
        const forced=promotable&&((['P','L'].includes(k)&&far(side,to)===0)||(k==='N'&&far(side,to)<2))
        const makrukPromotion=!shogi&&!janggi&&!sit&&k==='P'&&far(side,to)===2
        if(!forced&&!makrukPromotion) add({kind:'move',from,to})
        if(promotable||makrukPromotion) add({kind:'move',from,to,promote:true})
      }
      if(sit&&k==='P'&&!board.includes(side+'M')&&(lonePawn||(far(side,from)<4&&(x(from)===y(from)||x(from)+y(from)===7)))){
        for(const to of [from,...diagonal.map(([dx,dy])=>at(x(from)+dx,y(from)+dy))]){
          if(to<0||(to!==from&&board[to])) continue
          add({kind:'move',from,to,promote:true})
        }
      }
    })
    if(shogi){
      for(const piece of Object.keys(hand[side]).filter(p=>hand[side][p])){
        board.forEach((p,to)=>{
          if(p||(['P','L'].includes(piece)&&far(side,to)===0)||(piece==='N'&&far(side,to)<2)) return
          if(piece==='P'&&board.some((q,i)=>q===side+'P'&&x(i)===x(to))) return
          add({kind:'drop',piece,to})
        })
      }
    }
    if(janggi&&!checked(board,side)) result.push({kind:'pass'})
    return result
  }
  function advanceCount(state,board,side,turn){
    if(shogi||janggi||board.some(p=>p?.[1]==='P')) return null
    const counts=Object.fromEntries(['r','b'].map(who=>[who,board.filter(p=>p?.[0]===who&&p[1]!=='K').map(p=>p[1])]))
    const bare=['r','b'].find(who=>!counts[who].length)
    const forces=bare?multiset(counts[other(bare)]):{}
    const rook=forces.R||0, khon=forces.S||0, horse=forces.N||0
    if(sit&&!bare) return null
    const limit=sit?(rook?16:khon?44:64):rook>=2?8:rook?16:khon>=2?22:horse>=2?32:khon?44:64
    const subject=bare||'both'
    const prior=state.count
    if(!prior||prior.subject!==subject||prior.limit!==limit) return {subject,limit,value:bare&&!sit?board.filter(Boolean).length:0}
    return {...prior,value:prior.value+((bare?side===bare:turn==='r')?1:0)}
  }
  function apply(state,action){
    const selected=actions(state).find(a=>a.kind===action.kind&&a.from===action.from&&a.to===action.to
      &&a.piece===action.piece&&Boolean(a.promote)===Boolean(action.promote))
    if(!selected) return null
    const {kind,from,to,piece,promote}=selected
    const side=state.turn, enemy=other(side), victim=state.board[to]
    const board=kind==='pass'?state.board:place(state.board,selected,side)
    const hand={r:{...state.hand.r},b:{...state.hand.b}}
    let turn=enemy, phase=state.phase
    if(kind==='drop'||kind==='deploy') hand[side][piece]--
    if(kind==='deploy'){
      if(side==='b'&&!Object.values(hand.b).some(Boolean)) phase='play'
    }
    if(shogi&&victim) hand[side][victim[1]]=(hand[side][victim[1]]||0)+1
    const passes=kind==='pass'?state.passes+1:0
    const position=key(board,turn,hand), prior=state.seen[position]||0
    const count=phase==='play'&&kind!=='deploy'?advanceCount(state,board,side,turn):null
    const check=phase==='play'&&checked(board,turn)
    const quiet=sit&&kind==='move'&&!victim&&state.board[from][1]!=='P'?(state.quiet||0)+1:0
    const trace=shogi?[...(state.traces||[]),{position,side,check}]:[]
    const next={board,turn,hand,phase,passes,count,quiet,traces:trace,seen:{...state.seen,[position]:prior+1}}
    let outcome=null
    if(phase==='play'&&kind!=='deploy'){
      if(!actions(next).length){
        outcome=check||shogi?win(side,check?'checkmate':'no_moves',check?'chiếu hết':'đối phương hết nước đi')
          :win('draw','stalemate','hết nước đi')
      }else if(janggi&&face(state.board)&&face(board)) outcome=win('draw','bikjang','hai Tướng đối mặt')
      else if(passes>=2) outcome=win('draw','passes','hai bên bỏ lượt liên tiếp')
      else if(count?.value>=count?.limit||quiet>=100) outcome=win('draw','counting','đạt giới hạn đếm nước')
      else if(prior>=(shogi?3:2)){
        const start=shogi?trace.findIndex(move=>move.position===position):-1
        const repeated=trace.slice(start+1)
        const aggressor=start>=0&&['r','b'].find(who=>repeated.some(move=>move.side===who)
          &&repeated.every(move=>move.side!==who||move.check))
        outcome=aggressor?win(other(aggressor),'perpetual_check','đối phương chiếu liên tục khi lặp thế')
          :win('draw','repetition','thế cờ lặp lại')
      }
    }
    const note=kind==='pass'?'Bỏ lượt':kind==='deploy'||kind==='drop'
      ?(kind==='deploy'?'Bày ':'Thả ')+letters[piece]+' '+square(to)
      :square(from)+(victim&&from!==to?'×':'–')+square(to)+(promote?' ↑':'')+(check?'+':'')
    return {state:next,outcome,note,check,capture:Boolean(victim&&from!==to),promotion:promote?'Phong cấp':undefined}
  }
  return {initial,actions,apply,checked}
}
