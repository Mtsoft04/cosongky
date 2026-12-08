import { variants } from './catalog.mjs'
import { stones } from './stones.mjs'
import { draughts } from './draughts.mjs'
import { star } from './star.mjs'
import { sowing } from './sowing.mjs'
import { royal } from './royal.mjs'

const factories={stones,draughts,star,sowing,royal}
const engines=Object.fromEntries(Object.entries(variants).map(([mode,config])=>[mode,factories[config.family](mode,config)]))
export const variantRules=mode=>Object.hasOwn(engines,mode)?engines[mode]:null

export function pickVariant(mode,state,level=1,random=Math.random){
  const rules=variantRules(mode), choices=rules.actions(state)
  if(!choices.length) return null
  if(state.phase==='score') return choices.find(action=>action.kind==='score')
  if(mode==='go'&&state.passes===1) return choices.find(action=>action.kind==='pass')
  if(choices.length===1) return choices[0]
  const {family,width,height}=variants[mode]
  const score=action=>{
    if(action.kind==='pass') return -1000
    if(action.victims) return action.victims.length*30
    if(action.kind==='sow') return (action.capture?25:0)+state.board[action.from]
    if(action.kind==='deploy') return 0
    const {to,from}=action
    const center=Math.abs(to%width-(width-1)/2)+Math.abs(Math.floor(to/width)-(height-1)/2)
    if(family==='stones'){
      const corner=(to%width===0||to%width===width-1)&&(Math.floor(to/width)===0||Math.floor(to/width)===height-1)
      if(mode==='othello') return corner?10:0
      const row=Math.floor(to/width),col=to%width
      return state.board.reduce((value,piece,index)=>piece&&Math.abs(index%width-col)<2
        &&Math.abs(Math.floor(index/width)-row)<2?value+1.5:value,-center/3)
    }
    if(family==='star'){
      const goal=rules.points.find(point=>point.camp===(state.homes[state.turn]+3)%6)
      const distance=i=>{
        const p=rules.points[i],dq=p.q-goal.q,dr=p.r-goal.r
        return Math.max(Math.abs(dq),Math.abs(dr),Math.abs(dq+dr))
      }
      return distance(from)-distance(to)
    }
    return (from!==to&&state.board[to]?15:0)+(action.promote?8:0)-center/3
  }
  const ranked=choices.map(action=>({action,value:score(action)+random()*Math.max(1,7-level)}))
  ranked.sort((a,b)=>b.value-a.value)
  if(['caro','gomoku','renju','hex','othello'].includes(mode)){
    for(const {action} of ranked){
      if(rules.apply(state,action)?.outcome?.winner===state.turn) return action
    }
  }
  return ranked[0].action
}
