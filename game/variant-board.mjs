import { variants, label, names } from './variants/catalog.mjs'
import { variantRules } from './variants/index.mjs'

const shogi={K:'玉',R:'飛',B:'角',G:'金',S:'銀',N:'桂',L:'香',P:'歩','R+':'龍','B+':'馬','S+':'全','N+':'圭','L+':'杏','P+':'と'}
const janggi={K:'將',R:'車',E:'象',A:'士',C:'包',N:'馬',P:'卒'}
const thai={K:'♔',R:'♖',N:'♘',S:'♗',M:'♕',P:'♙'}
const royalNames={K:'Vua',R:'Xe',B:'Tượng',G:'Vàng',S:'Bạc',N:'Mã',L:'Hương',P:'Tốt',E:'Tượng',A:'Sĩ',C:'Pháo',M:'Tướng phụ'}
const control=(text,handler)=>{
  const button=document.createElement('button')
  button.type='button';button.textContent=text;button.onclick=handler
  return button
}

export function createVariantBoard(root, controls) {
  const toolbar=document.createElement('div'), board=document.createElement('div')
  const summary=document.createElement('div'), instruction=document.createElement('p')
  toolbar.className='variant-tools';board.className='variant-grid'
  summary.className='variant-summary';instruction.className='variant-instruction'
  root.replaceChildren(board)
  controls.replaceChildren(summary,toolbar,instruction)
  let selected=[], reserve=null, alternatives=[], previous, options=[], mode, config, state, enabled, perspective, submit
  let focusPoint=null
  board.addEventListener('focusin',event=>{
    if(event.target.dataset.point===undefined) return
    const current=board.querySelector('[tabindex="0"]')
    if(current) current.tabIndex=-1
    focusPoint=Number(event.target.dataset.point)
    event.target.tabIndex=0
  })
  board.addEventListener('keydown',event=>{
    const offset={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key]
    if(!offset||event.target.dataset.point===undefined) return
    const [x,y]=offset
    const origin=event.target.getBoundingClientRect()
    let nearest=null,best=Infinity
    for(const target of board.children){
      if(target===event.target) continue
      const rect=target.getBoundingClientRect()
      const dx=rect.left+rect.width/2-origin.left-origin.width/2
      const dy=rect.top+rect.height/2-origin.top-origin.height/2
      const along=dx*x+dy*y, across=dx*y-dy*x
      const distance=along*along+across*across*4
      if(along>1&&Math.abs(across)<=along&&distance<best){nearest=target;best=distance}
    }
    event.preventDefault()
    nearest?.focus()
  })
  function reset(){
    selected=[];reserve=null;alternatives=[]
  }
  function play(action){
    reset()
    submit(action)
  }
  function choose(actions){
    if(actions.length===1) return play(actions[0])
    alternatives=actions
    paint()
  }
  function pick(i){
    if(!enabled) return
    if(reserve){
      const candidates=options.filter(action=>action.piece===reserve&&action.to===i)
      if(candidates.length) return choose(candidates)
    }
    const placements=options.filter(action=>(['place','mark'].includes(action.kind)&&action.to===i)||(action.kind==='sow'&&action.from===i))
    if(placements.length) return choose(placements)
    if(selected.length){
      const index=selected.length
      const paths=options.filter(action=>action.path?.[index]===i&&selected.every((point,k)=>point===action.path[k]))
      if(paths.length){
        selected.push(i)
        const completed=paths.filter(action=>action.path.length===selected.length)
        if(completed.length===paths.length) return choose(completed)
        paint()
        return
      }
      const moves=options.filter(action=>action.from===selected[0]&&action.to===i)
      if(moves.length) return choose(moves)
    }
    alternatives=[];reserve=null
    selected=options.some(action=>action.from===i||action.path?.[0]===i)?[i]:[]
    paint()
  }
  function targets(){
    if(reserve) return options.filter(a=>a.piece===reserve).map(a=>a.to)
    if(!selected.length) return []
    return options.flatMap(a=>a.path
      ? selected.every((p,k)=>p===a.path[k])&&a.path[selected.length]!=null?[a.path[selected.length]]:[]
      : a.from===selected[0]&&a.to!=null?[a.to]:[])
  }
  function paint(){
    const focus=board.contains(document.activeElement)?document.activeElement.dataset.point:null
    const {width,height,family}=config
    board.className='variant-grid variant-'+family+' variant-'+mode
    board.style.setProperty('--columns',width)
    board.style.setProperty('--rows',height)
    board.setAttribute('role','group')
    board.setAttribute('aria-label','Bàn '+config.name)
    const legal=new Set(targets())
    const points=variantRules(mode).points
    let indices=state.board.map((_,i)=>i)
    if(family==='sowing'){
      if(mode==='bao') indices=[...indices.slice(24),...indices.slice(16,24).reverse(),...indices.slice(0,8),...indices.slice(8,16).reverse()]
      else if(mode==='kalah') indices=[13,12,11,10,9,8,7,0,1,2,3,4,5,6]
      else indices=[...indices.slice(6).reverse(),...indices.slice(0,6)]
    }
    if(perspective==='b') indices.reverse()
    if(!indices.includes(focusPoint)) focusPoint=indices[0]
    const cells=indices.map((i,visual)=>{
      const piece=state.board[i]
      const square=family==='sowing'?'Hố '+(i+1):points?'Điểm '+(i+1):label(i,width)
      const classifier = typeof piece==='string'?piece[0]:null
      const cell=control('',()=>pick(i))
      cell.className='variant-cell'
      cell.dataset.point=i
      cell.tabIndex=i===focusPoint?0:-1
      cell.classList.toggle('shade',(i%width+Math.floor(i/width))%2===1)
      cell.classList.toggle('selected',selected.includes(i))
      cell.classList.toggle('legal',legal.has(i))
      cell.classList.toggle('dead',state.dead?.includes(i)??false)
      if(!enabled) cell.setAttribute('aria-disabled','true')
      let description='trống'
      if(family==='sowing'){
        const isQuan=mode==='oaq'&&(i===5||i===11)
        const isStore=mode==='kalah'&&(i===6||i===13)
        cell.classList.toggle('store',isStore||isQuan)
        cell.textContent=piece+(state.queens?.[i]?' ◆':'')
        description=(isStore?'Kho, ':isQuan?'Ô quan, ':'')+piece+' hạt'+(state.queens?.[i]?', còn quan':'')
        if(isStore||isQuan||mode==='kalah'||mode==='oaq'){
          const half=mode==='kalah'?7:6, store=isStore||isQuan
          cell.style.gridRow=store?'1 / span 2':visual<half?1:2
          cell.style.gridColumn=store?(visual===0?1:half+1):visual<half?visual+1:visual-half+2
        }
      }else if(piece){
        const token=document.createElement('span')
        token.className='variant-token side-'+classifier
        if(family==='royal'){
          const symbol=piece.slice(1)
          token.textContent=(mode==='shogi'?shogi:mode==='janggi'?janggi:thai)[symbol]||symbol
          description=names[classifier]+' '+(royalNames[symbol[0]]||symbol)+(symbol.endsWith('+')?' đã phong cấp':'')
          if(symbol.endsWith('+')) token.classList.add('promoted')
        }else if(family==='draughts'){
          token.textContent=piece[1]==='K'?'♛':''
          description=names[classifier]+(piece[1]==='K'?' Vua':' Quân thường')
        }else if(mode==='caro') {
          token.textContent=classifier==='r'?'×':'○'
          description=token.textContent
        }else description=['go','gomoku','renju','othello'].includes(mode)?(classifier==='r'?'Đen':'Trắng'):names[classifier]
        cell.append(token)
      }
      if(mode==='hex'){
        const row=Math.floor(visual/width),col=visual%width
        cell.style.left=(col+row*.5)*100/(width+(height-1)*.5)+'%'
        cell.style.top=row*.75*100/(height*.75+.25)+'%'
        cell.classList.toggle('edge-r',row===0||row===height-1)
        cell.classList.toggle('edge-b',col===0||col===width-1)
      }
      if(mode==='janggi'){
        const col=i%width-3,row=Math.floor(i/width)
        const palaceRow=row<3?row:row>6?row-7:-1
        if(palaceRow>=0&&col===palaceRow) cell.classList.add('palace-down')
        if(palaceRow>=0&&col+palaceRow===2) cell.classList.add('palace-up')
      }
      if(mode==='sittuyin'&&(i%8===Math.floor(i/8)||i%8+Math.floor(i/8)===7)){
        cell.classList.add(i%8===Math.floor(i/8)?'down-mark':'up-mark')
      }
      if(points){
        const {q,r}=points[i], flip=perspective==='b'?-1:1
        cell.style.left=(50+flip*(q+r/2)*7.1)+'%'
        cell.style.top=(50+flip*r*5.6)+'%'
        if(!piece){
          const home=Object.keys(state.homes).find(side=>state.homes[side]===points[i].camp)
          if(home) cell.classList.add('home-'+home)
        }
      }
      cell.setAttribute('aria-label',square+' · '+description+(state.dead?.includes(i)?' · đã đánh dấu quân chết':'')+(legal.has(i)?' · nước hợp lệ':''))
      return cell
    })
    board.replaceChildren(...cells)
    if(focus!==null) board.querySelector('[data-point="'+focus+'"]')?.focus({preventScroll:true})
    const parts=[]
    if(state.phase==='deploy') parts.push('Bày quân '+names[state.turn])
    if(state.count) parts.push('Đếm nước '+state.count.value+' / '+state.count.limit)
    if(state.phase==='score') parts.push('Chấm điểm'+(state.approval?' · Một bên đã đồng ý':''))
    if(state.scores&&mode!=='bao') parts.push((mode==='go'?'Đen ':'Đỏ ')+state.scores.r+(mode==='go'?' · Trắng ':' · Lam ')+state.scores.b)
    if(state.captures&&mode==='go') parts.push('Quân bắt được · Đen '+state.captures.r+' · Trắng '+state.captures.b)
    if(state.order?.length>2) parts.push('Thứ tự · '+state.order.map(side=>names[side]).join(' → '))
    if(mode==='hex') parts.push('Đỏ nối hai cạnh trên và dưới · Lam nối hai cạnh trái và phải')
    summary.textContent=parts.join(' · ')
    summary.hidden=!parts.length
    const pockets=Object.entries(state.hand||{}).flatMap(([side,pieces])=>{
      const held=Object.entries(pieces).filter(([,count])=>count)
      if(!held.length) return []
      const group=document.createElement('div')
      const title=document.createElement('span')
      title.textContent=names[side]+(state.phase==='deploy'?' chưa bày':' đã bắt')
      group.append(title,...held.map(([piece,n])=>{
        const button=control((mode==='shogi'?shogi[piece]:thai[piece])+' ×'+n,()=>{
          reserve=reserve===piece?null:piece;selected=[];alternatives=[];paint()
        })
        button.setAttribute('aria-label',names[side]+' · '+(royalNames[piece]||piece)+' · '+n+' quân')
        button.setAttribute('aria-pressed',String(reserve===piece&&side===state.turn))
        button.disabled=!enabled||side!==state.turn||!options.some(a=>a.piece===piece)
        return button
      }))
      return [group]
    })
    const pass=options.find(action=>action.kind==='pass')
    const actions=alternatives.map(action=>control(action.kind==='sow'
      ?((action.direction===1)===(mode==='bao')?'Rải ↻':'Rải ↺'):(action.promote?'Phong cấp':'Giữ nguyên'),()=>play(action)))
    if(alternatives.length) actions.push(control('Hủy',()=>{reset();paint()}))
    else if(pass) actions.push(control('Bỏ lượt',()=>play(pass)))
    if(state.phase==='score'&&enabled){
      actions.push(control('Đồng ý chấm điểm',()=>play({kind:'score'})),control('Tiếp tục đánh',()=>play({kind:'resume'})))
    }
    toolbar.replaceChildren(...pockets,...actions)
    toolbar.hidden=!pockets.length&&!actions.length
    instruction.textContent=enabled?(alternatives.length?'Chọn cách thực hiện.'
      :state.phase==='score'?'Chạm một nhóm quân để đánh dấu quân chết hoặc giữ lại. Hai bên cùng đồng ý để chốt điểm.'
      :reserve?'Chọn một ô được đánh dấu.'
      :state.phase==='deploy'?'Chọn quân chưa bày, sau đó chọn ô.'
      :family==='sowing'?'Chọn hố của bạn để rải hạt.'
      :family==='stones'?'Chọn một điểm trống.'
      :selected.length?'Chọn điểm đến được đánh dấu.':'Chọn quân của bạn.'):''
    instruction.hidden=!instruction.textContent
  }
  return {
    reset,
    update(nextMode,nextState,{canPlay,view,onAction}){
      if(mode!==nextMode) focusPoint=null
      if(previous!==nextState||mode!==nextMode) reset()
      const refresh=previous!==nextState||mode!==nextMode||enabled!==canPlay||perspective!==view
      mode=nextMode;config=variants[mode];state=nextState;enabled=canPlay;perspective=view;submit=onAction
      if(refresh){
        options=enabled?variantRules(mode).actions(state):[]
        previous=state
        paint()
      }
    }
  }
}
