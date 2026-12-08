import { diagonal, geometry, other, win } from './catalog.mjs'

export function draughts(mode,{width,height}) {
  const international=mode==='draughts'
  const {x,y,at}=geometry(width,height)
  const crowned=(side,index)=>y(index)===(side==='r'?0:height-1)
  const key=(board,turn)=>board.map(piece=>piece||'.').join('')+turn

  function initial(){
    const board=Array(width*height).fill(null)
    const rows=international?4:3
    board.forEach((_,i)=>{
      if((x(i)+y(i))%2) board[i]=y(i)<rows?'bP':y(i)>=height-rows?'rP':null
    })
    return {board,turn:'r',quiet:0,seen:{[key(board,'r')]:1}}
  }

  function steps(board,index,piece,captured,capture){
    const side=piece[0], forward=side==='r'?-1:1
    const king=piece[1]==='K'
    const directions=diagonal.filter(([,dy])=>king||(capture&&international)||dy===forward)
    const found=[]
    for(const [dx,dy] of directions){
      let victim=null
      for(let distance=1;;distance++){
        const to=at(x(index)+distance*dx,y(index)+distance*dy)
        if(to<0||captured.has(to)) break
        const obstacle=board[to]
        if(obstacle){
          if(!capture||victim!==null||obstacle[0]===side) break
          victim=to
        } else if(!capture||victim!==null){
          found.push({to,victim})
          if(!king||!international) break
        } else if(!king||!international) break
        if((!king||!international)&&distance>=2) break
      }
    }
    return found
  }

  function sequences(board,from,piece){
    const paths=[]
    function search(index,path,victims,captured){
      const next=steps(board,index,piece,captured,true)
      if(!next.length&&victims.length) paths.push({kind:'path',path,victims})
      for(const {to,victim} of next){
        const original=board[victim]
        board[index]=null;board[to]=piece
        if(!international) board[victim]=null
        const nextPath=[...path,to], nextVictims=[...victims,victim]
        if(!international&&piece[1]==='P'&&crowned(piece[0],to)){
          paths.push({kind:'path',path:nextPath,victims:nextVictims})
        } else {
          search(to,nextPath,nextVictims,new Set([...captured,victim]))
        }
        board[index]=piece;board[to]=null;board[victim]=original
      }
    }
    search(from,[from],[],new Set())
    return paths
  }

  function actions(state){
    const own=state.board.flatMap((piece,i)=>piece?.[0]===state.turn?[i]:[])
    const captures=own.flatMap(i=>sequences(state.board.slice(),i,state.board[i]))
    if(captures.length){
      const maximum=Math.max(...captures.map(move=>move.victims.length))
      return international?captures.filter(move=>move.victims.length===maximum):captures
    }
    return own.flatMap(from=>steps(state.board,from,state.board[from],new Set(),false)
      .map(({to})=>({kind:'path',path:[from,to],victims:[]})))
  }

  function endgameLimit(board){
    const material = ['r','b'].map(side=>board.filter(piece=>piece?.[0]===side))
    const lonely = material.findIndex(pieces=>pieces.length===1&&pieces[0][1]==='K')
    if(lonely===-1) return null
    const opposing = material[1-lonely]
    if(!opposing.some(piece=>piece[1]==='K')) return null
    if(opposing.length<=2) return 10
    return opposing.length===3?32:null
  }

  function apply(state,action){
    if(action.kind!=='path'||!Array.isArray(action.path)||action.path.length<2||action.path.length>state.board.length) return null
    const selected=actions(state).find(move=>move.path.length===action.path.length&&move.path.every((i,k)=>i===action.path[k]))
    if(!selected) return null
    const [from]=selected.path,to=selected.path.at(-1)
    const board=state.board.slice(), side=state.turn, turn=other(side)
    const promotion=board[from][1]==='P'&&crowned(side,to)
    const quiet=selected.victims.length||board[from][1]==='P'?0:state.quiet+1
    const moving=board[from]
    board[from]=null
    board[to]=promotion?side+'K':moving
    for(const victim of selected.victims) board[victim]=null
    const position=key(board,turn)
    const repetitions=(state.seen[position]||0)+1
    const limit=international?endgameLimit(board):null
    const ending=limit?(state.ending?.limit===limit&&!selected.victims.length?state.ending.plies+1:0):0
    const next={board,turn,quiet,ending:limit?{limit,plies:ending}:null,seen:{...state.seen,[position]:repetitions}}
    const outcome=!actions(next).length?win(side,'no_moves','đối phương hết quân hoặc hết nước đi')
      : repetitions>=3?win('draw','repetition','thế cờ lặp lại ba lần')
        : limit&&ending>=limit?win('draw','endgame_limit','đạt giới hạn nước tàn cuộc')
          : quiet>=(international?50:80)?win('draw','quiet_limit','đạt giới hạn nước vua không bắt quân'):null
    return {state:next,outcome,note:selected.path.map(i=>Math.floor(i/2)+1).join(selected.victims.length?'×':'–'),
      capture:Boolean(selected.victims.length),promotion:promotion?'Vua':undefined}
  }
  return {initial,actions,apply}
}
