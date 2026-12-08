import { validIndex, win } from './catalog.mjs'

const axes = [[1,0],[0,1],[-1,1],[-1,0],[0,-1],[1,-1]]
const campSides = { 2:[0,3], 3:[0,2,1], 4:[0,4,3,1], 5:[0,4,2,3,1], 6:[0,4,2,3,1,5] }
const colors = ['r','b','g','y','p','c']
const points=[]
const coordinates=new Map()
for(let r=-8;r<=8;r++) for(let q=-8;q<=8;q++){
  const values=[r,q,-q-r,-r,-q,q+r], large=values.filter(value=>value>4).length
  if(large>1) continue
  const camp=large?values.findIndex(value=>value>4):-1
  const axes3=[q,r,-q-r]
  if(camp>=0&&axes3.filter(value=>Math.abs(value)<=4).length!==2) continue
  coordinates.set(q+','+r,points.length)
  points.push({q,r,camp})
}

export function star(){
  const key = (q,r)=>coordinates.get(q+','+r)
  function initial(players=2){
    const active=campSides[players]||campSides[2]
    const homes=Object.fromEntries(active.map((camp,i)=>[colors[i],camp]))
    const board=points.map(point=>colors[active.indexOf(point.camp)]||null)
    return {board,turn:'r',order:Object.keys(homes),homes}
  }
  function targets(state,from){
    const start=points[from]
    const options=new Set(), seen=new Set([from]), queue=[from]
    for(const [dq,dr] of axes){
      const i=key(start.q+dq,start.r+dr)
      if(i!==undefined&&!state.board[i]) options.add(i)
    }
    for (let index=0;index<queue.length;index++) {
      const {q,r}=points[queue[index]]
      for(const [dq,dr] of axes){
        const middle=key(q+dq,r+dr), to=key(q+2*dq,r+2*dr)
        if(middle===undefined||middle===from||!state.board[middle]||to===undefined||state.board[to]||seen.has(to)) continue
        options.add(to);seen.add(to);queue.push(to)
      }
    }
    return [...options]
  }
  function actions(state){
    return state.board.flatMap((piece,from)=>piece===state.turn?targets(state,from).map(to=>({kind:'move',from,to})):[])
  }
  function apply(state,action){
    const {from,to}=action
    if(action.kind!=='move'||!validIndex(from,state.board)||!validIndex(to,state.board)
      || state.board[from]!==state.turn || !targets(state,from).includes(to)) return null
    const board=state.board.slice(),side=state.turn
    board[from]=null;board[to]=side
    const camp=(state.homes[side]+3)%6
    const done=points.every((point,i)=>point.camp!==camp||board[i]===side)
    const turn=state.order[(state.order.indexOf(side)+1)%state.order.length]
    return {state:{...state,board,turn},note:(from+1)+'–'+(to+1),outcome:done?win(side,'destination','đã đưa đủ quân sang cánh đối diện'):null}
  }
  return {initial,actions,apply,points}
}
