import { other, win } from './catalog.mjs'

const ring = (i, d, size) => (i+d+size)%size
const sum = values => values.reduce((a,b)=>a+b,0)
const range = (start, count) => Array.from({length:count},(_,i)=>i+start)

export function sowing(mode) {
  const size={kalah:14,oware:12,oaq:12,bao:32}[mode]
  const base=side=>side==='r'?0:size/2
  const pits=side=>range(base(side),{kalah:6,oware:6,oaq:5,bao:16}[mode])
  const score=(board,side)=>sum(pits(side).map(i=>board[i]))
  const store=side=>base(side)+6
  const quan=i=>i===5||i===11
  const format=(scores,reason)=>win(scores.r===scores.b?'draw':scores.r>scores.b?'r':'b',reason,
    'điểm Đỏ '+scores.r+' – Lam '+scores.b,scores)
  function initial(){
    const board=Array(size).fill({kalah:4,oware:4,oaq:5,bao:2}[mode])
    if(mode==='kalah') board[6]=board[13]=0
    if(mode==='oaq') board[5]=board[11]=0
    const state={board,turn:'r',scores:{r:0,b:0},seen:{}}
    if(mode==='oaq') state.queens={5:true,11:true}
    return state
  }
  function oware(board,from){
    let i=from, seeds=board[from]
    board[from]=0
    while(seeds){
      i=ring(i,1,size)
      if(i===from) continue
      board[i]++;seeds--
    }
    return i
  }
  function baoPlan(board,from,d){
    const start=from<16?0:16, enemy=16-start
    const offset=index=>index-start
    const next=index=>start+ring(offset(index),d,16)
    const opposite=index=>offset(index)<8?enemy+7-offset(index):-1
    const drop=(index,count)=>{
      for(let i=0;i<count;i++){index=next(index);board[index]++}
      return index
    }
    let count=board[from]
    const wraps=count>15
    board[from]=0
    let i=drop(from,count), capture=!wraps&&opposite(i)>=0&&board[i]>=2&&board[opposite(i)]>0
    const visited=new Set()
    while(board[i]>=2){
      const marker=board.join(',')+':'+i+':'+d
      if(visited.has(marker)) return null
      visited.add(marker)
      const target=opposite(i)
      if(capture&&target>=0&&board[target]){
        count=board[target]
        board[target]=0
        const col=offset(i)
        if(col<2) d=1
        else if(col>5) d=-1
        i=drop(d===1?start+15:start+8,count)
      }else{
        count=board[i];board[i]=0;i=drop(i,count)
      }
    }
    return {board,capture}
  }
  function actions(state){
    const own=pits(state.turn), enemy=other(state.turn)
    const result=own.flatMap(from=>{
      if(state.board[from]<(mode==='bao'?2:1)) return []
      if(mode==='oware'&&!score(state.board,enemy)){
        const trial=state.board.slice()
        oware(trial,from)
        if(!score(trial,enemy)) return []
      }
      return (mode==='bao'||mode==='oaq'?[1,-1]:[1]).map(direction=>({kind:'sow',from,direction}))
    })
    if(mode!=='bao') return result
    const supported=result.flatMap(action=>{
      const plan=baoPlan(state.board.slice(),action.from,action.direction)
      return plan?[{...action,capture:plan.capture}]:[]
    })
    const captures=supported.filter(action=>action.capture)
    if(captures.length) return captures
    const inner=supported.filter(action=>action.from-base(state.turn)<8)
    return inner.length?inner:supported
  }
  function apply(state,action){
    if(action.kind!=='sow') return null
    const selected=actions(state).find(move=>move.from===action.from&&move.direction===action.direction)
    if(!selected) return null
    const side=state.turn, enemy=other(side), {from,direction}=selected
    const board=state.board.slice(), scores={...state.scores}, queens=state.queens&&{...state.queens}
    let turn=enemy, outcome=null, captured=0
    if(mode==='kalah'){
      let i=from,count=board[i]
      board[i]=0
      while(count){
        i=ring(i,1,size)
        if(i!==store(enemy)){board[i]++;count--}
      }
      if(i===store(side)) turn=side
      else if(pits(side).includes(i)&&board[i]===1&&board[12-i]){
        captured=board[12-i]+1;board[i]=board[12-i]=0;board[store(side)]+=captured
      }
      if(!score(board,side)||!score(board,enemy)){
        for(const who of ['r','b']) for(const pit of pits(who)){board[store(who)]+=board[pit];board[pit]=0}
        outcome=format({r:board[6],b:board[13]},'score')
      }
      scores.r=board[6];scores.b=board[13]
    }else if(mode==='oware'){
      let i=oware(board,from)
      const prey=[]
      while(pits(enemy).includes(i)&&(board[i]===2||board[i]===3)){
        prey.push(i);i=ring(i,-1,size)
      }
      const harvest=sum(prey.map(index=>board[index]))
      if(harvest<score(board,enemy)){
        captured=harvest;scores[side]+=captured
        for(const index of prey) board[index]=0
      }
      if(Math.max(scores.r,scores.b)>24) outcome=format(scores,'score')
    }else if(mode==='oaq'){
      let i=from
      const visited=new Set()
      while(!visited.has(i+':'+board.join(','))){
        visited.add(i+':'+board.join(','))
        let count=board[i];board[i]=0
        while(count--){i=ring(i,direction,size);board[i]++}
        i=ring(i,direction,size)
        if(quan(i)&&(board[i]||queens[i])) break
        if(board[i]) continue
        while(!board[i]&&!queens[i]){
          const target=ring(i,direction,size)
          if(!board[target]&&!queens[target]) break
          captured+=board[target]+(queens[target]?10:0)
          board[target]=0
          if(queens[target]) queens[target]=false
          i=ring(target,direction,size)
        }
        break
      }
      scores[side]+=captured
      if(!queens[5]&&!queens[11]){
        scores.r+=score(board,'r');scores.b+=score(board,'b')
        board.fill(0);outcome=format(scores,'score')
      }else if(!score(board,enemy)){
        for(const pit of pits(enemy)) board[pit]=1
        scores[enemy]-=5
      }
    }else{
      const plan=baoPlan(board,from,direction)
      captured=score(state.board,enemy)-score(board,enemy)
      if(!board.slice(base(enemy),base(enemy)+8).some(Boolean)) outcome=win(side,'empty_front','đối phương hết hạt ở hàng trong')
      if(!outcome&&!board.slice(base(side),base(side)+8).some(Boolean)) outcome=win(enemy,'empty_front','hàng trong đã hết hạt')
      if(!plan) return null
    }
    const position=board.join(',')+':'+turn+':'+scores.r+':'+scores.b
    const repeats=(state.seen[position]||0)+1
    const next={...state,board,turn,scores,queens,seen:{...state.seen,[position]:repeats}}
    if(!outcome&&mode==='oware'&&(!actions(next).length||repeats>=3)){
      scores.r+=score(board,'r');scores.b+=score(board,'b');board.fill(0)
      outcome=format(scores,'score')
    }
    if(!outcome&&mode==='bao'&&!actions(next).length) outcome=win(side,'no_moves','đối phương không còn hố đi được')
    if(!outcome&&repeats>=3) outcome=win('draw','repetition','thế cờ lặp lại ba lần')
    return {state:next,outcome,capture:captured>0,note:'Hố '+(from-base(side)+1)+((direction===1)===(mode==='bao')?' ↻':' ↺')+(captured?' · thu '+captured:'')}
  }
  return {initial,actions,apply}
}
