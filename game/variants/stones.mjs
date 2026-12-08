import { adjacent, directions, geometry, label, other, validIndex, win } from './catalog.mjs'

const axes = [[1,0],[0,1],[1,1],[1,-1]]
const hexSteps = [...directions,[-1,1],[1,-1]]
const blackWhite = { r:'Đen', b:'Trắng', draw:'Hòa' }
const stoneResult = (mode, side, reason, detail, scores) => ['hex','caro'].includes(mode) ? win(side,reason,detail,scores)
  : { winner:side, reason, label:blackWhite[side]+(side==='draw'?'':' thắng')+': '+detail+'.', ...(scores ? {scores} : {}) }

export function stones(mode, {width,height}) {
  const {x,y,at,near} = geometry(width,height)
  const positionKey = board => board.map(stone=>stone || '.').join('')

  function initial() {
    const board = Array(width*height).fill(null)
    if (mode==='othello') {
      board[at(3,3)]=board[at(4,4)]='b'
      board[at(4,3)]=board[at(3,4)]='r'
    }
    return {board,turn:'r',passes:0,captures:{r:0,b:0},seen:mode==='go'?[positionKey(board)]:[]}
  }

  function line(board, index, dx, dy) {
    const color=board[index]
    let count=1, open=0
    for (const sign of [-1,1]) {
      let row=y(index)+dy*sign, col=x(index)+dx*sign
      while (at(col,row)>=0 && board[at(col,row)]===color) {
        count++; row+=dy*sign; col+=dx*sign
      }
      if (at(col,row)<0 || board[at(col,row)]) open++
    }
    return {count,blocked:open}
  }

  function windows(point, dx, dy, length) {
    return Array.from({length}, (_,offset)=>Array.from({length},(_,i)=>
      at(x(point)+(i-offset)*dx,y(point)+(i-offset)*dy)))
      .filter(sequence=>sequence.every(index=>index>=0))
  }

  function fours(board, point, dx, dy) {
    const groups = new Map()
    for (const sequence of windows(point,dx,dy,5)) {
      const own=sequence.filter(i=>board[i]==='r'), gaps=sequence.filter(i=>!board[i])
      if (own.length!==4 || gaps.length!==1) continue
      const gap=gaps[0]
      board[gap]='r'
      const lengths=axes.map(([a,b])=>line(board,gap,a,b).count)
      board[gap]=null
      if (lengths.some(count=>count>5)) continue
      const id=own.join(',')
      if (!groups.has(id)) groups.set(id,new Set())
      groups.get(id).add(gap)
    }
    return groups
  }

  function forbidden(board, point) {
    const lengths=axes.map(([dx,dy])=>line(board,point,dx,dy).count)
    if (lengths.some(count=>count===5)) return false
    if (lengths.some(count=>count>5)) return true
    const fourCount=axes.reduce((sum,[dx,dy])=>sum+fours(board,point,dx,dy).size,0)
    if (fourCount>=2) return true
    const candidates = new Map()
    for (const [dx,dy] of axes) {
      for (const sequence of windows(point,dx,dy,4)) {
        const own=sequence.filter(i=>board[i]==='r'), gap=sequence.find(i=>!board[i])
        if (own.length!==3 || gap===undefined) continue
        const first=sequence[0], last=sequence.at(-1)
        const before=at(x(first)-dx,y(first)-dy), after=at(x(last)+dx,y(last)+dy)
        if (before<0 || after<0 || board[before] || board[after]) continue
        board[gap]='r'
        const extensionMakesFive=axes.some(([a,b])=>line(board,gap,a,b).count>=5)
        const possible = !extensionMakesFive && fours(board,gap,dx,dy).get(sequence.join(','))?.size===2
        board[gap]=null
        if (possible) {
          const id=own.join(',')
          if (!candidates.has(id)) candidates.set(id,new Set())
          candidates.get(id).add(gap)
        }
      }
    }
    if (candidates.size<2) return false
    let real=0
    for (const gaps of candidates.values()) {
      for (const gap of gaps) {
        board[gap]='r'
        const allowed=!forbidden(board,gap)
        board[gap]=null
        if (allowed) { real++;break }
      }
      if (real>=2) return true
    }
    return false
  }

  function flips(board, index, side) {
    return adjacent.flatMap(([dx,dy])=>{
      let row=y(index)+dy,col=x(index)+dx
      const chain=[]
      while (board[at(col,row)]===other(side)) {
        chain.push(at(col,row));col+=dx;row+=dy
      }
      return board[at(col,row)]===side ? chain : []
    })
  }

  function group(board, start) {
    const members=new Set([start]), edge=new Set()
    const color=board[start], queue=[start]
    for (let i=0;i<queue.length;i++) for (const next of near(queue[i],directions)) {
      if (board[next]!==color) edge.add(next)
      else if (!members.has(next)) {members.add(next);queue.push(next)}
    }
    return {members,edge}
  }

  function goMove(state, point) {
    const board=state.board.slice(), side=state.turn
    board[point]=side
    const removed=new Set()
    for (const neighbor of near(point,directions)) {
      if (board[neighbor]!==other(side) || removed.has(neighbor)) continue
      const enemy=group(board,neighbor)
      if (![...enemy.edge].some(index=>!board[index])) for (const index of enemy.members) removed.add(index)
    }
    for (const index of removed) board[index]=null
    if (![...group(board,point).edge].some(index=>!board[index])) return null
    const key=positionKey(board)
    if (state.seen.includes(key)) return null
    return {board,key,count:removed.size}
  }

  function area(board) {
    const scores={r:0,b:7.5}, counted=new Set()
    board.forEach((stone,index)=>{
      if(stone) {scores[stone]++;return}
      if(counted.has(index)) return
      const empty=group(board,index)
      for(const point of empty.members) counted.add(point)
      const edge=new Set([...empty.edge].map(point=>board[point]))
      if(edge.size===1) scores[[...edge][0]]+=empty.members.size
    })
    return scores
  }

  function connects(board, side) {
    const horizontal=side==='b'
    const goal=point=>horizontal ? x(point)===width-1 : y(point)===height-1
    const queue=board.flatMap((stone,index)=>stone===side&&(horizontal?x(index)===0:y(index)===0)?[index]:[])
    const seen=new Set(queue)
    for(let i=0;i<queue.length;i++){
      if(goal(queue[i])) return true
      for(const next of near(queue[i],hexSteps)) if(board[next]===side&&!seen.has(next)){
        seen.add(next);queue.push(next)
      }
    }
    return false
  }

  function apply(state, action) {
    const side=state.turn, next=other(side)
    if(mode==='go'&&state.phase==='score'){
      if(action.kind==='mark'&&validIndex(action.to,state.board)&&state.board[action.to]){
        const members=group(state.board,action.to).members
        const dead=new Set(state.dead)
        const remove=dead.has(action.to)
        for(const i of members) {
          if(remove) dead.delete(i)
          else dead.add(i)
        }
        return {state:{...state,dead:[...dead],approval:null},note:(remove?'Giữ lại ':'Đánh dấu quân chết ')+label(action.to,width)}
      }
      if(action.kind==='resume'){
        const {phase,dead,approval,resumeTurn,...rest}=state
        return {state:{...rest,passes:0,turn:resumeTurn},note:'Tiếp tục đánh'}
      }
      if(action.kind!=='score') return null
      if(state.approval!==next) return {state:{...state,turn:next,approval:side},note:'Đồng ý chấm điểm'}
      const dead=new Set(state.dead)
      const board=state.board.map((stone,i)=>dead.has(i)?null:stone)
      const scores=area(board)
      const outcome=stoneResult(mode,scores.r>scores.b?'r':'b','area_score',
        'Đen '+scores.r+' điểm, Trắng '+scores.b+' điểm',scores)
      return {state:{...state,board,phase:'finished',dead:[],scores},outcome,note:'Chốt kết quả đếm điểm'}
    }
    if(mode==='go'&&action.kind==='pass'){
      const passes=state.passes+1
      const scoring=passes===2?{phase:'score',dead:[],approval:null,resumeTurn:next}:{}
      return {state:{...state,...scoring,passes,turn:next},outcome:null,note:'Bỏ lượt'}
    }
    if(mode==='renju'&&action.kind==='pass'){
      const passes=state.passes+1
      const outcome=passes===2?stoneResult(mode,'draw','passes','hai bên bỏ lượt liên tiếp'):null
      return {state:{...state,turn:next,passes},outcome,note:'Bỏ lượt'}
    }
    const point=action.to
    if(action.kind!=='place'||!validIndex(point,state.board)||state.board[point]) return null
    let board=state.board.slice(), turn=next, outcome=null, capture=false
    let result={...state,passes:0}
    board[point]=side
    if(mode==='go'){
      const moved=goMove(state,point)
      if(!moved) return null
      board=moved.board;capture=moved.count>0
      result={...result,seen:[...state.seen,moved.key],captures:{...state.captures,[side]:state.captures[side]+moved.count}}
    } else if(mode==='othello'){
      const taken=flips(state.board,point,side)
      if(!taken.length) return null
      capture=true
      for(const i of taken) board[i]=side
      const canPlay=color=>board.some((stone,i)=>!stone&&flips(board,i,color).length)
      if(!canPlay(next)){
        if(canPlay(side)) turn=side
        else {
          const scores={r:board.filter(p=>p==='r').length,b:board.filter(p=>p==='b').length}
          outcome=stoneResult(mode,scores.r===scores.b?'draw':scores.r>scores.b?'r':'b','disc_count',
            'Đen '+scores.r+' quân, Trắng '+scores.b+' quân',scores)
        }
      }
    } else {
      if(mode==='renju'&&side==='r'&&forbidden(board,point)) return null
      const won=mode==='hex'?connects(board,side):axes.some(([dx,dy])=>{
        const {count,blocked}=line(board,point,dx,dy)
        return mode==='caro'?count===5&&blocked<2
          : mode==='renju'&&side==='r'?count===5:count>=5
      })
      if(won) outcome=stoneResult(mode,side,'connection',mode==='hex'?'đã nối hai cạnh':'đã nối đủ năm quân')
      else if(board.every(Boolean)) outcome=stoneResult(mode,'draw','board_full','bàn đã kín')
    }
    return {state:{...result,board,turn},outcome,note:(capture?'Ăn · ':'')+label(point,width),capture}
  }

  function actions(state) {
    if(mode==='go'&&state.phase==='finished') return []
    if(mode==='go'&&state.phase==='score'){
      return [...state.board.flatMap((stone,to)=>stone?[{kind:'mark',to}]:[]),{kind:'score'},{kind:'resume'}]
    }
    const options=[]
    state.board.forEach((stone,to)=>{
      if(stone) return
      if(mode==='othello'&&!flips(state.board,to,state.turn).length) return
      if(mode==='go'&&!goMove(state,to)) return
      if(mode==='renju'&&state.turn==='r'){
        const board=state.board.slice(); board[to]='r'
        if(forbidden(board,to)) return
      }
      options.push({kind:'place',to})
    })
    if(mode==='go'||mode==='renju') options.push({kind:'pass'})
    return options
  }
  return {initial,actions,apply}
}
